//! Is a payment worth what the payer was told?
//!
//! The price comes from Reflector (SEP-40): dollars for one unit of an asset,
//! with a fixed number of decimals and a new value every 5 minutes. The payer
//! signs a fixed amount, and this only says yes or no. A price that jumps can
//! stop a payment, and never make it cost more.
//!
//! The sums are done by the host in 256 bits: they cannot overflow for any amount
//! that exists, and the contract stays small.
use crate::{DataKey, Error};
use mergen_interface::{Token, Worth};
use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol, I256};

// Three updates of the feed.
pub const MAX_PRICE_AGE_SECS: u64 = 900;
// A feed may be a few seconds ahead of the ledger's clock.
pub const MAX_AHEAD_SECS: u64 = 60;
// The widest margin a payer may accept: 5%.
pub const MAX_OFF_BPS: u32 = 500;
// Hundredths of a percent in the whole.
const WHOLE_BPS: u32 = 10_000;

/// The price feed, and what it writes for one dollar.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Feed {
    pub address: Address,
    pub one: I256,
}

impl Feed {
    // The decimals are read once, when the contract is made: a feed cannot change
    // the meaning of its prices later.
    pub fn at(env: &Env, address: Address) -> Self {
        let decimals = OracleClient::new(env, &address).decimals();
        let one = I256::from_i32(env, 10).pow(decimals);
        Feed { address, one }
    }
}

pub fn feed(env: &Env) -> Option<Feed> {
    env.storage().instance().get(&DataKey::Oracle)
}

// The part of Reflector's interface that is used here. There is no official
// crate; its documentation says to copy these definitions.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

// Only the client made from it is used.
#[allow(dead_code)]
#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

/// Refuses an amount that is not worth `worth`, in either direction.
// Too little would cheat the person who is paid, too much the payer. The amount
// and `dollars` both have 7 decimals, like every Stellar asset, so they cancel
// out: amount * price is compared with dollars * one.
pub fn check(env: &Env, token: &Token, amount: i128, worth: &Worth) -> Result<(), Error> {
    if worth.dollars <= 0 || worth.max_off_bps > MAX_OFF_BPS {
        return Err(Error::InvalidWorth);
    }
    let mut real = I256::from_i128(env, amount);
    let mut told = I256::from_i128(env, worth.dollars);
    // A token without a symbol is a dollar.
    if let Some(symbol) = &token.symbol {
        let feed = feed(env).ok_or(Error::NoPrice)?;
        real = real.mul(&last_price(env, &feed, symbol)?);
        told = told.mul(&feed.one);
    }
    let times = |x: &I256, bps: u32| x.mul(&I256::from_i32(env, bps as i32));
    let real = times(&real, WHOLE_BPS);
    let least = times(&told, WHOLE_BPS - worth.max_off_bps);
    let most = times(&told, WHOLE_BPS + worth.max_off_bps);
    if least <= real && real <= most {
        Ok(())
    } else {
        Err(Error::UnfairRate)
    }
}

// The latest price, unless it is old or makes no sense.
fn last_price(env: &Env, feed: &Feed, symbol: &Symbol) -> Result<I256, Error> {
    let last = OracleClient::new(env, &feed.address)
        .lastprice(&Asset::Other(symbol.clone()))
        .ok_or(Error::NoPrice)?;
    let now = env.ledger().timestamp();
    if last.price <= 0 || last.timestamp > now.saturating_add(MAX_AHEAD_SECS) {
        return Err(Error::NoPrice);
    }
    if now.saturating_sub(last.timestamp) > MAX_PRICE_AGE_SECS {
        return Err(Error::StalePrice);
    }
    Ok(I256::from_i128(env, last.price))
}
