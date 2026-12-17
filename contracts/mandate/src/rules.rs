//! Where the rules are kept, and the one allowance behind all of them.
//!
//! A token knows one allowance per payer and contract, so every rule of a payer
//! in one token shares it. It is never added to: each time the payer approves
//! something, it is set to the sum of what their rules can still use.
use crate::{Allowance, DataKey, Error, Order, MAX_RULES};
use mergen_interface::{ledgers_until, DAY_LEDGERS};
use soroban_sdk::{contracttype, token, xdr::ToXdr, Address, Env, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Rule {
    Order(Order),
    Allowance(Allowance),
}

impl Rule {
    pub fn from(&self) -> &Address {
        match self {
            Rule::Order(order) => &order.from,
            Rule::Allowance(allowance) => &allowance.from,
        }
    }

    pub fn token(&self) -> &Address {
        match self {
            Rule::Order(order) => &order.token,
            Rule::Allowance(allowance) => &allowance.token,
        }
    }

    // From this time on the rule pays nobody. The last payment of an order can be
    // made until the next one would have been due.
    fn ends(&self) -> u64 {
        match self {
            Rule::Order(order) => order
                .every_secs
                .saturating_mul(order.left.into())
                .saturating_add(order.next_at),
            Rule::Allowance(rule) => rule.until,
        }
    }

    // The most this rule can still take. None when the number is too large to
    // count. It does not depend on the time: the payer signs a sum of these, some
    // seconds before a ledger adds them up again, and any other sum is refused.
    fn open(&self) -> Option<i128> {
        match self {
            Rule::Order(order) => order.amount.checked_mul(order.left.into()),
            Rule::Allowance(rule) => Some(rule.most - rule.spent),
        }
    }
}

// What is kept for a payer: how many rules they ever made, and those there are.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payer {
    pub made: u32,
    pub ids: Vec<u64>,
}

fn payer(env: &Env, from: &Address) -> Payer {
    let key = DataKey::Payer(from.clone());
    env.storage().persistent().get(&key).unwrap_or(Payer {
        made: 0,
        ids: Vec::new(env),
    })
}

pub fn load(env: &Env, id: u64) -> Option<Rule> {
    env.storage().persistent().get(&DataKey::Rule(id))
}

pub fn save(env: &Env, id: u64, rule: &Rule) {
    env.storage().persistent().set(&DataKey::Rule(id), rule);
}

// Keeps an entry stored until `ends`, or longer if it was to be kept longer before.
fn keep(env: &Env, key: &DataKey, ends: u64) {
    let to = ledgers_until(env, ends);
    env.storage().persistent().extend_ttl(key, to, to);
}

// An id comes from the payer and the payer's own count. One counter for everybody
// would make two people who sign at the same moment fight for the same id, and
// one of their transactions would fail. An id that is taken is passed over, so
// nobody's rule can ever be written over.
fn new_id(env: &Env, from: &Address, made: &mut u32) -> u64 {
    loop {
        let hash = env.crypto().sha256(&(from.clone(), *made).to_xdr(env));
        *made += 1;
        let [a, b, c, d, e, f, g, h, ..] = hash.to_array();
        let id = u64::from_be_bytes([a, b, c, d, e, f, g, h]);
        if !env.storage().persistent().has(&DataKey::Rule(id)) {
            return id;
        }
    }
}

/// Stores a new rule and sets the allowance that covers all of the payer's.
pub fn add(env: &Env, rule: &Rule) -> Result<u64, Error> {
    let from = rule.from().clone();
    let now = env.ledger().timestamp();
    let mut book = payer(env, &from);
    // Rules that ran out make room, and take their part of the allowance along.
    for id in book.ids.clone().iter() {
        if load(env, id).is_some_and(|old| now >= old.ends()) {
            env.storage().persistent().remove(&DataKey::Rule(id));
            forget(&mut book.ids, id);
        }
    }
    if book.ids.len() >= MAX_RULES {
        return Err(Error::TooManyRules);
    }
    let id = new_id(env, &from, &mut book.made);
    book.ids.push_back(id);
    save(env, id, rule);
    keep(env, &DataKey::Rule(id), rule.ends());
    let key = DataKey::Payer(from.clone());
    env.storage().persistent().set(&key, &book);
    keep(env, &key, rule.ends());
    approve_sum(env, &from, rule.token(), &book.ids)?;
    Ok(id)
}

pub fn remove(env: &Env, id: u64, from: &Address) {
    env.storage().persistent().remove(&DataKey::Rule(id));
    let mut book = payer(env, from);
    forget(&mut book.ids, id);
    let key = DataKey::Payer(from.clone());
    env.storage().persistent().set(&key, &book);
}

fn forget(ids: &mut Vec<u64>, id: u64) {
    if let Some(i) = ids.first_index_of(id) {
        ids.remove(i);
    }
}

pub fn ids_of(env: &Env, from: &Address, wanted: fn(&Rule) -> bool) -> Vec<u64> {
    let mut found = Vec::new(env);
    for id in payer(env, from).ids.iter() {
        if load(env, id).is_some_and(|rule| wanted(&rule)) {
            found.push_back(id);
        }
    }
    found
}

/// Sets the allowance to what the payer's rules in `token` can still use.
pub fn approve(env: &Env, from: &Address, token: &Address) -> Result<(), Error> {
    approve_sum(env, from, token, &payer(env, from).ids)
}

fn approve_sum(env: &Env, from: &Address, token: &Address, ids: &Vec<u64>) -> Result<(), Error> {
    let (mut sum, mut ends) = (0i128, 0u64);
    for id in ids.iter() {
        let Some(rule) = load(env, id).filter(|rule| rule.token() == token) else {
            continue;
        };
        let open = rule.open().ok_or(Error::InvalidAmount)?;
        sum = sum.checked_add(open).ok_or(Error::InvalidAmount)?;
        ends = ends.max(rule.ends());
    }
    // Until the last of the rules ends, counted in whole days of ledgers: the payer
    // signs this number, and it must not change between signing and sending.
    let last = env.ledger().sequence() + ledgers_until(env, ends);
    let days = last
        .div_ceil(DAY_LEDGERS)
        .min(env.ledger().max_live_until_ledger() / DAY_LEDGERS);
    let until = days * DAY_LEDGERS;
    let this = env.current_contract_address();
    token::TokenClient::new(env, token).approve(from, &this, &sum, &until);
    Ok(())
}
