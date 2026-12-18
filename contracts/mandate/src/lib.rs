//! Mergen mandate contract: permission to pay a person later.
//!
//! Two kinds of rule:
//! - a standing order: "send Mum 50 dollars every month, six times". Anyone may
//!   trigger a payment that is due, and nothing else;
//! - an assistant's budget: "this assistant may pay these people, at most 20
//!   dollars in any seven days".
//!
//! A rule names people, not wallets: the identifier of a number and the mark of
//! the person who holds it. Every payment reads the directory again. If the
//! person has moved the number to another wallet, the money follows them. If the
//! number was unlinked, or somebody else has it now, nothing moves.
//!
//! The money stays in the payer's own wallet until it is paid. This contract
//! only holds an allowance on the payer's tokens, and its only use of it is the
//! rules the payer approved. The payer can stop a rule at any moment.
//!
//! When the directory or the token refuses, the whole call fails with that
//! contract's own error number, and nothing is kept.
//!
//! Doc comments (three slashes) on public items become part of the deployed
//! code, so they are one line long here. The reasons are in ordinary comments.
//!
//! Status: contracts/deployments/ names the deployed contracts. `pnpm
//! chain:verify` says whether their code is this source. Test network only. Not
//! audited.
#![no_std]
// The public functions keep the argument lists of the product spec.
#![allow(clippy::too_many_arguments)]

use mergen_interface::{keep_contract, DirectoryClient};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    vec, Address, BytesN, Env, String, Vec,
};

mod rules;

use rules::Rule;

#[cfg(test)]
mod test;
#[cfg(test)]
mod test_signed;

// The network keeps an allowance for 180 days at 5 seconds per ledger. A budget
// ends within 160 days and every payment of an order is due within 160, so they
// still work if ledgers close a little faster. A period is no longer either.
pub const MAX_LIFE_SECS: u64 = 160 * 86_400;
// The shortest period of an order. An order pays once in each period, so a
// payment that was triggered late can be followed directly by the next one.
pub const MIN_EVERY_SECS: u64 = 60;
// Most people one budget may name.
pub const MAX_PEOPLE: u32 = 10;
// Most rules one payer may have. Each new rule reads the others.
pub const MAX_RULES: u32 = 10;
// Most payments an assistant can make in one window.
pub const MAX_RECENT: u32 = 32;
// Longest note, in bytes. A note is public, like the rest of the transaction.
pub const MAX_NOTE_BYTES: u32 = 64;
// Most tokens one mandate contract accepts.
pub const MAX_TOKENS: u32 = 4;

/// Codes 100 to 113 are the directory's. Codes below 100 come from the token.
// From the token: 9 is an allowance that ended or is too small, 10 a balance
// that is too small, 13 a recipient without a trustline.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 100,
    Expired = 101,
    /// Somebody else has the number now.
    PersonChanged = 140,
    /// The number leads into a shared account, which cannot be paid from here.
    SharedAccount = 141,
    /// Not one of the tokens this contract pays in.
    WrongToken = 142,
    /// The amount is not positive, or too large to count.
    InvalidAmount = 143,
    /// The note is longer than 64 bytes.
    NoteTooLong = 144,
    /// The times do not fit: too often, never, or more than 160 days apart or ahead.
    InvalidSchedule = 145,
    /// There is no such rule, or not of this kind.
    NoRule = 146,
    /// The next payment is not due yet.
    NotDue = 147,
    /// The rule has ended.
    Ended = 148,
    /// This person is not in the rule.
    NotInRule = 149,
    /// More than the limit allows, in this window or in all.
    OverLimit = 150,
    /// More payments than one window can hold.
    TooManyPayments = 151,
    /// The list of people is empty or too long.
    BadPeopleList = 152,
    /// The payer has too many rules.
    TooManyRules = 153,
    /// The token list is empty or too long.
    BadTokenList = 154,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    // Instance: the directory contract.
    Directory,
    // Instance: the tokens this contract may move.
    Tokens,
    // Persistent: id -> Rule.
    Rule(u64),
    // Persistent: payer -> Payer, the ids of their rules.
    Payer(Address),
}

/// A standing order. Everybody can read it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub from: Address,
    pub attester: Address,
    pub identifier: BytesN<32>,
    pub mark: u32,
    pub token: Address,
    pub amount: i128,
    pub every_secs: u64,
    /// Payments still to come.
    pub left: u32,
    pub next_at: u64,
    pub note: Option<String>,
}

/// One number, and the person who has it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Person {
    pub identifier: BytesN<32>,
    pub mark: u32,
}

/// One payment an assistant made.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recent {
    pub at: u64,
    pub amount: i128,
}

/// What an assistant may spend. Everybody can read it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Allowance {
    pub from: Address,
    pub spender: Address,
    pub attester: Address,
    pub people: Vec<Person>,
    pub token: Address,
    /// The most in any `window_secs`.
    pub limit: i128,
    pub window_secs: u64,
    pub until: u64,
    /// The most in all.
    pub most: i128,
    pub spent: i128,
    /// The payments of the last window.
    pub recent: Vec<Recent>,
}

/// A standing order was made.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Ordered {
    #[topic]
    pub id: u64,
    #[topic]
    pub from: Address,
    pub identifier: BytesN<32>,
    pub attester: Address,
    pub mark: u32,
    pub token: Address,
    pub amount: i128,
}

/// A standing order paid.
// Like `Paid` of the pay contract, the events of a payment name the attester and
// the mark: the same identifier can lead somewhere else under another attester.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Ran {
    #[topic]
    pub id: u64,
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub identifier: BytesN<32>,
    pub attester: Address,
    pub mark: u32,
    pub token: Address,
    pub amount: i128,
    pub left: u32,
    pub note: Option<String>,
}

/// An assistant got a budget.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Allowed {
    #[topic]
    pub id: u64,
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub token: Address,
    pub limit: i128,
}

/// An assistant paid.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Spent {
    #[topic]
    pub id: u64,
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub identifier: BytesN<32>,
    pub attester: Address,
    pub mark: u32,
    pub token: Address,
    pub amount: i128,
    pub note: Option<String>,
}

/// The payer ended a rule.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Stopped {
    #[topic]
    pub id: u64,
    #[topic]
    pub from: Address,
}

#[contract]
pub struct Mandate;

#[contractimpl]
impl Mandate {
    /// Nothing given here can change later: there is no admin.
    pub fn __constructor(env: Env, directory: Address, tokens: Vec<Address>) {
        if tokens.is_empty() || tokens.len() > MAX_TOKENS {
            panic_with_error!(&env, Error::BadTokenList);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Directory, &directory);
        s.set(&DataKey::Tokens, &tokens);
    }

    /// Pay a person `amount`, `times` times, every `every_secs`. The payer approves once.
    // `mark` is the mark of the person the payer means: if somebody else has the
    // number by now, there is no order. `first_at` may be 0 for "right away"; the
    // first payment still needs a `run`.
    //
    // The approval covers the token's `approve` as well: this contract may then
    // take what the payer's rules in this token can still use, and nothing more.
    pub fn order(
        env: Env,
        from: Address,
        attester: Address,
        identifier: BytesN<32>,
        mark: u32,
        token: Address,
        amount: i128,
        every_secs: u64,
        times: u32,
        first_at: u64,
        note: Option<String>,
    ) -> Result<u64, Error> {
        from.require_auth();
        check_payment(&env, &token, amount, &note)?;
        let next_at = first_at.max(env.ledger().timestamp());
        check_schedule(&env, next_at, every_secs, times)?;
        wallet_of(&env, &attester, &identifier, mark)?;

        let order = Order {
            from,
            attester,
            identifier,
            mark,
            token,
            amount,
            every_secs,
            left: times,
            next_at,
            note,
        };
        let id = rules::add(&env, &Rule::Order(order.clone()))?;
        Ordered {
            id,
            from: order.from,
            identifier: order.identifier,
            attester: order.attester,
            mark,
            token: order.token,
            amount,
        }
        .publish(&env);
        Ok(id)
    }

    /// Anyone: make the payment of an order that is due.
    // It pays once, whatever the delay. Payments that were missed are skipped and
    // not made up for: after a pause nobody wants three months at once. Whoever
    // triggers it decides at which moment of a period it pays, and nothing else:
    // the payment of one period, made late, can be followed by the next one.
    pub fn run(env: Env, id: u64) -> Result<(), Error> {
        let Some(Rule::Order(mut order)) = rules::load(&env, id) else {
            return Err(Error::NoRule);
        };
        let now = env.ledger().timestamp();
        let late = now.checked_sub(order.next_at).ok_or(Error::NotDue)?;
        let skipped = late / order.every_secs;
        if skipped >= order.left.into() {
            return Err(Error::Ended);
        }
        let to = wallet_of(&env, &order.attester, &order.identifier, order.mark)?;

        // `skipped` is below `left` and a period is at most 160 days, so neither
        // line can overflow.
        order.left -= skipped as u32 + 1;
        order.next_at += order.every_secs * (skipped + 1);
        if order.left == 0 {
            rules::remove(&env, id, &order.from);
        } else {
            rules::save(&env, id, &Rule::Order(order.clone()));
        }
        move_money(&env, &order.token, &order.from, &to, order.amount);

        Ran {
            id,
            from: order.from,
            to,
            identifier: order.identifier,
            attester: order.attester,
            mark: order.mark,
            token: order.token,
            amount: order.amount,
            left: order.left,
            note: order.note,
        }
        .publish(&env);
        Ok(())
    }

    /// Let `spender` pay these people, at most `limit` in any `window_secs`, before `until`.
    // There is a limit on the whole as well: `limit` for each window that fits
    // before `until`. The payer signs that number under `approve`, so it must not
    // depend on the second in which a ledger closes. That is why the windows are
    // rounded, and not counted up: "eight weeks from now" is eight windows whether
    // the clock that said so was a little fast or a little slow.
    pub fn allow(
        env: Env,
        from: Address,
        spender: Address,
        attester: Address,
        people: Vec<Person>,
        token: Address,
        limit: i128,
        window_secs: u64,
        until: u64,
    ) -> Result<u64, Error> {
        from.require_auth();
        check_payment(&env, &token, limit, &None)?;
        let life = until.saturating_sub(env.ledger().timestamp());
        if life == 0 || life > MAX_LIFE_SECS || window_secs < MIN_EVERY_SECS {
            return Err(Error::InvalidSchedule);
        }
        if people.is_empty() || people.len() > MAX_PEOPLE {
            return Err(Error::BadPeopleList);
        }
        for person in people.iter() {
            wallet_of(&env, &attester, &person.identifier, person.mark)?;
        }
        let windows = (life.saturating_add(window_secs / 2) / window_secs).max(1);
        let most = limit
            .checked_mul(windows.into())
            .ok_or(Error::InvalidAmount)?;

        let rule = Allowance {
            from,
            spender,
            attester,
            people,
            token,
            limit,
            window_secs,
            until,
            most,
            spent: 0,
            recent: Vec::new(&env),
        };
        let id = rules::add(&env, &Rule::Allowance(rule.clone()))?;
        Allowed {
            id,
            from: rule.from,
            spender: rule.spender,
            token: rule.token,
            limit,
        }
        .publish(&env);
        Ok(id)
    }

    /// The assistant pays one of its people.
    pub fn spend(
        env: Env,
        id: u64,
        identifier: BytesN<32>,
        amount: i128,
        note: Option<String>,
    ) -> Result<(), Error> {
        let Some(Rule::Allowance(mut rule)) = rules::load(&env, id) else {
            return Err(Error::NoRule);
        };
        rule.spender.require_auth();
        let now = env.ledger().timestamp();
        if now >= rule.until {
            return Err(Error::Ended);
        }
        check_payment(&env, &rule.token, amount, &note)?;
        let person = rule.people.iter().find(|p| p.identifier == identifier);
        let person = person.ok_or(Error::NotInRule)?;
        let to = wallet_of(&env, &rule.attester, &identifier, person.mark)?;

        rule.recent = with_payment(&env, &rule, now, amount)?;
        rule.spent += amount;
        rules::save(&env, id, &Rule::Allowance(rule.clone()));
        move_money(&env, &rule.token, &rule.from, &to, amount);

        Spent {
            id,
            from: rule.from,
            to,
            identifier,
            attester: rule.attester,
            mark: person.mark,
            token: rule.token,
            amount,
            note,
        }
        .publish(&env);
        Ok(())
    }

    /// The payer ends an order or a budget, at any moment.
    // The rule is gone when this returns. The allowance is lowered with it when
    // the payer's approval covers that; see `rules::end`.
    pub fn stop(env: Env, id: u64) -> Result<(), Error> {
        let rule = rules::load(&env, id).ok_or(Error::NoRule)?;
        let from = rule.from().clone();
        from.require_auth();
        rules::end(&env, id, &rule);
        Stopped { id, from }.publish(&env);
        Ok(())
    }

    pub fn get_order(env: Env, id: u64) -> Option<Order> {
        match rules::load(&env, id) {
            Some(Rule::Order(order)) => Some(order),
            _ => None,
        }
    }

    pub fn get_allowance(env: Env, id: u64) -> Option<Allowance> {
        match rules::load(&env, id) {
            Some(Rule::Allowance(allowance)) => Some(allowance),
            _ => None,
        }
    }

    /// The ids of a payer's standing orders.
    pub fn orders_of(env: Env, from: Address) -> Vec<u64> {
        rules::ids_of(&env, &from, |rule| matches!(rule, Rule::Order(_)))
    }

    /// The ids of the budgets a payer gave.
    pub fn allowances_of(env: Env, from: Address) -> Vec<u64> {
        rules::ids_of(&env, &from, |rule| matches!(rule, Rule::Allowance(_)))
    }

    /// The directory this contract reads.
    pub fn directory(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Directory).unwrap()
    }

    /// The tokens this contract may move.
    pub fn tokens(env: Env) -> Vec<Address> {
        env.storage().instance().get(&DataKey::Tokens).unwrap()
    }

    /// Anyone: keep the contract stored for longer.
    pub fn keepalive(env: Env) {
        keep_contract(&env);
    }
}

fn check_payment(
    env: &Env,
    token: &Address,
    amount: i128,
    note: &Option<String>,
) -> Result<(), Error> {
    if !Mandate::tokens(env.clone()).contains(token) {
        return Err(Error::WrongToken);
    }
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    match note {
        Some(note) if note.len() > MAX_NOTE_BYTES => Err(Error::NoteTooLong),
        _ => Ok(()),
    }
}

// The last payment has to be due inside the life of the allowance. A period is
// no longer than that either, also for one payment: it says for how long a
// payment that is late can still be made.
fn check_schedule(env: &Env, next_at: u64, every_secs: u64, times: u32) -> Result<(), Error> {
    let ahead = next_at - env.ledger().timestamp();
    let length = every_secs.checked_mul(u64::from(times).saturating_sub(1));
    let period = (MIN_EVERY_SECS..=MAX_LIFE_SECS).contains(&every_secs);
    match length.and_then(|length| length.checked_add(ahead)) {
        Some(life) if life <= MAX_LIFE_SECS && times > 0 && period => Ok(()),
        _ => Err(Error::InvalidSchedule),
    }
}

// The wallet this person has now. Anybody else who has the number is refused.
fn wallet_of(
    env: &Env,
    attester: &Address,
    identifier: &BytesN<32>,
    mark: u32,
) -> Result<Address, Error> {
    let directory = DirectoryClient::new(env, &Mandate::directory(env.clone()));
    let record = directory
        .resolve(identifier, &vec![env, attester.clone()], &0)
        .record;
    if record.mark != mark {
        return Err(Error::PersonChanged);
    }
    // A token's `transfer_from` cannot name the customer of a shared account.
    if record.muxed_id.is_some() {
        return Err(Error::SharedAccount);
    }
    Ok(record.owner)
}

// The payments of the last window with this one added, if the limit allows it.
// A list, and not one number that shrinks with time, because such a number lets
// almost twice the limit through: all of it at once, and then what has grown back.
fn with_payment(env: &Env, rule: &Allowance, now: u64, amount: i128) -> Result<Vec<Recent>, Error> {
    let mut recent = Vec::new(env);
    let mut total = amount;
    for payment in rule.recent.iter() {
        if now.saturating_sub(payment.at) < rule.window_secs {
            total = total.checked_add(payment.amount).ok_or(Error::OverLimit)?;
            recent.push_back(payment);
        }
    }
    // `amount` is at most `limit` after the first test, so the second cannot overflow.
    if total > rule.limit || amount > rule.most - rule.spent {
        return Err(Error::OverLimit);
    }
    if recent.len() >= MAX_RECENT {
        return Err(Error::TooManyPayments);
    }
    recent.push_back(Recent { at: now, amount });
    Ok(recent)
}

fn move_money(env: &Env, token: &Address, from: &Address, to: &Address, amount: i128) {
    let this = env.current_contract_address();
    token::TokenClient::new(env, token).transfer_from(&this, from, to, &amount);
}
