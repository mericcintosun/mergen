//! Where the rules are kept, and the one allowance behind all of them.
//!
//! A token knows one allowance per payer and contract, so every rule of a payer
//! in one token shares it. It is never added to. When the payer approves a new
//! rule, it is set to the sum of what their rules in that token can still use.
//! When a rule goes, it is lowered to that sum if the payer's approval covers
//! it. It is never raised for a rule that is already there: rules that lost
//! their allowance do not get it back.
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

/// Stores a new rule and sets the allowance that covers the payer's rules in its token.
pub fn add(env: &Env, rule: &Rule) -> Result<u64, Error> {
    let (from, token) = (rule.from().clone(), rule.token());
    let now = env.ledger().timestamp();
    let mut book = payer(env, &from);
    // Rules that ran out make room, and take their part of the allowance along.
    let left_open = drop_rules(env, &mut book.ids, &|old| now >= old.ends());
    // The token allows less than the payer's older rules need: the payer took the
    // allowance back there, or the network let it go. Those rules are over, and
    // the approval for this one must not bring them back.
    if allowed(env, &from, token) < open_sum(env, token, &book.ids)?.0 {
        drop_rules(env, &mut book.ids, &|old| old.token() == token);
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

    // The payer signs this sum under the new rule. Any other sum is refused.
    let (sum, ends) = open_sum(env, token, &book.ids)?;
    let this = env.current_contract_address();
    token::TokenClient::new(env, token).approve(&from, &this, &sum, &expiry(env, ends));
    for other in left_open.iter().filter(|other| other != token) {
        lower(env, &from, &other, &book.ids);
    }
    Ok(id)
}

/// Removes a rule its payer ended, and lowers the allowance if the payer's approval covers it.
// The rule is gone whatever happens to the allowance. If the end of a rule
// depended on the sum the payer signed, any payment of another rule in the
// seconds between signing and sending would undo it, and an assistant could keep
// a budget for as long as it liked.
pub fn end(env: &Env, id: u64, rule: &Rule) {
    let (from, now) = (rule.from(), env.ledger().timestamp());
    let mut book = payer(env, from);
    env.storage().persistent().remove(&DataKey::Rule(id));
    forget(&mut book.ids, id);
    let mut tokens = drop_rules(env, &mut book.ids, &|old| now >= old.ends());
    if !tokens.contains(rule.token()) {
        tokens.push_back(rule.token().clone());
    }
    let key = DataKey::Payer(from.clone());
    env.storage().persistent().set(&key, &book);
    for token in tokens.iter() {
        lower(env, from, &token, &book.ids);
    }
}

// Removes the rules that `gone` names, and says in which tokens they were.
fn drop_rules(env: &Env, ids: &mut Vec<u64>, gone: &dyn Fn(&Rule) -> bool) -> Vec<Address> {
    let mut tokens = Vec::new(env);
    for id in ids.clone().iter() {
        let Some(old) = load(env, id).filter(gone) else {
            continue;
        };
        env.storage().persistent().remove(&DataKey::Rule(id));
        forget(ids, id);
        if !tokens.contains(old.token()) {
            tokens.push_back(old.token().clone());
        }
    }
    tokens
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

// What the payer's rules in `token` can still use, and when the last of them ends.
fn open_sum(env: &Env, token: &Address, ids: &Vec<u64>) -> Result<(i128, u64), Error> {
    let (mut sum, mut ends) = (0i128, 0u64);
    for id in ids.iter() {
        let Some(rule) = load(env, id).filter(|rule| rule.token() == token) else {
            continue;
        };
        let open = rule.open().ok_or(Error::InvalidAmount)?;
        sum = sum.checked_add(open).ok_or(Error::InvalidAmount)?;
        ends = ends.max(rule.ends());
    }
    Ok((sum, ends))
}

// The ledger an allowance is approved until when the last of its rules ends at
// `ends`, counted in whole days of ledgers: the payer signs this number, and it
// must not change between signing and sending.
fn expiry(env: &Env, ends: u64) -> u32 {
    let last = env.ledger().sequence() + ledgers_until(env, ends);
    let days = last
        .div_ceil(DAY_LEDGERS)
        .min(env.ledger().max_live_until_ledger() / DAY_LEDGERS);
    days * DAY_LEDGERS
}

// What the token lets this contract take from the payer right now. Nothing, for
// a token that does not say.
fn allowed(env: &Env, from: &Address, token: &Address) -> i128 {
    let this = env.current_contract_address();
    let said = token::TokenClient::new(env, token).try_allowance(from, &this);
    said.ok().and_then(Result::ok).unwrap_or(0)
}

// Lowers the allowance to what the payer's rules in `token` can still use. It
// never raises it, and it never fails. When the payer's approval is for another
// sum, because a rule paid after they signed, or when they approved nothing here,
// the allowance stays as it is until they next approve something. No rule can
// take more than its own limit in the meantime.
fn lower(env: &Env, from: &Address, token: &Address, ids: &Vec<u64>) {
    let Ok((sum, ends)) = open_sum(env, token, ids) else {
        return;
    };
    if sum < allowed(env, from, token) {
        let this = env.current_contract_address();
        let token = token::TokenClient::new(env, token);
        let _ = token.try_approve(from, &this, &sum, &expiry(env, ends));
    }
}
