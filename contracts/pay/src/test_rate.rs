//! `worth`: what the payer was told a payment is worth, against the price feed.
extern crate std;

use crate::rate::{Asset, PriceData, MAX_AHEAD_SECS, MAX_OFF_BPS, MAX_PRICE_AGE_SECS};
use crate::test::{dollar_token, priced, Ctx};
use crate::*;
use soroban_sdk::{contractimpl, symbol_short, testutils::Address as _, vec, Symbol};

/// A price feed with Reflector's interface. It knows XLM and nothing else.
#[contract]
pub struct FakeFeed;

const LAST: Symbol = symbol_short!("last");

#[contractimpl]
impl FakeFeed {
    /// Reflector's feeds have 14.
    pub fn decimals(_env: Env) -> u32 {
        14
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        match asset == Asset::Other(Symbol::new(&env, "XLM")) {
            true => env.storage().instance().get(&LAST),
            false => None,
        }
    }

    pub fn set(env: Env, last: PriceData) {
        env.storage().instance().set(&LAST, &last);
    }
}

/// One dollar, or one XLM.
const ONE: i128 = 10_000_000;

impl Ctx {
    /// The price of one XLM in hundred-thousandths of a dollar, and its age.
    fn price(&self, price: i128, age: i64) {
        FakeFeedClient::new(&self.env, &self.feed).set(&PriceData {
            price: price * 1_000_000_000,
            timestamp: self.now().checked_add_signed(-age).unwrap(),
        });
    }

    fn pays(&self, amount: i128, dollars: i128, max_off_bps: u32) -> Result<(), Error> {
        let worth = Worth {
            dollars,
            max_off_bps,
        };
        self.try_pay_worth(&self.xlm, amount, worth)
    }
}

#[test]
fn a_fair_rate_pays_and_an_unfair_one_does_not() {
    // 1 XLM = $0.11. The payer was told $5, and accepts 1% more or less.
    let exact = 5 * ONE * 100 / 11;
    for (amount, fair) in [
        (exact, true),
        (exact * 1_009 / 1_000, true),
        (exact * 991 / 1_000, true),
        // Somebody would have paid too much, or received too little.
        (exact * 1_011 / 1_000, false),
        (exact * 989 / 1_000, false),
        (exact * 10, false),
        (1, false),
    ] {
        let c = Ctx::new();
        c.price(11_000, 0);
        let r = c.pays(amount, 5 * ONE, 100);
        assert_eq!(r, if fair { Ok(()) } else { Err(Error::UnfairRate) });
        if !fair {
            c.assert_nothing_moved();
        }
    }
}

#[test]
fn the_margin_is_counted_to_the_last_unit() {
    // At a price of exactly one dollar the numbers are easy to follow.
    for (amount, fair) in [
        (100 * ONE + ONE, true),
        (100 * ONE + ONE + 1, false),
        (100 * ONE - ONE, true),
        (100 * ONE - ONE - 1, false),
    ] {
        let c = Ctx::new();
        c.price(100_000, 0);
        assert_eq!(c.pays(amount, 100 * ONE, 100).is_ok(), fair, "{amount}");
        // The same sum for a token that counts as a dollar, without the feed.
        let c = Ctx::new();
        let worth = Worth {
            dollars: 100 * ONE,
            max_off_bps: 100,
        };
        let r = c.try_pay_worth(&c.dollar, amount, worth);
        assert_eq!(r.is_ok(), fair, "{amount}");
    }
}

#[test]
fn a_price_that_moves_after_the_quote_stops_the_payment() {
    let c = Ctx::new();
    c.price(11_000, 0);
    let amount = 5 * ONE * 100 / 11;
    c.price(11_300, 0);
    assert_eq!(c.pays(amount, 5 * ONE, 200), Err(Error::UnfairRate));
    c.assert_nothing_moved();
    c.price(11_200, 0);
    assert_eq!(c.pays(amount, 5 * ONE, 200), Ok(()));
}

#[test]
fn an_old_price_is_not_used() {
    let c = Ctx::new();
    let at = |age: i64| {
        c.price(100_000, age);
        c.pays(ONE, ONE, 100)
    };
    let max = MAX_PRICE_AGE_SECS as i64;
    assert_eq!(at(max + 1), Err(Error::StalePrice));
    assert_eq!(at(86_400), Err(Error::StalePrice));
    // A feed a few seconds ahead of the ledger is fine, one from tomorrow is not.
    let ahead = MAX_AHEAD_SECS as i64;
    assert_eq!(at(-ahead - 1), Err(Error::NoPrice));
    c.assert_nothing_moved();
    assert_eq!(at(max), Ok(()));
    assert_eq!(at(-ahead), Ok(()));
}

#[test]
fn a_missing_or_senseless_price_is_not_used() {
    let c = Ctx::new();
    assert_eq!(c.pays(ONE, ONE, 100), Err(Error::NoPrice));
    for price in [0, -1, -100_000] {
        c.price(price, 0);
        assert_eq!(c.pays(ONE, ONE, 100), Err(Error::NoPrice));
    }
    c.assert_nothing_moved();
}

#[test]
fn a_worth_that_says_nothing_is_refused() {
    let c = Ctx::new();
    c.price(100_000, 0);
    for (dollars, bps) in [
        (0, 100),
        (-ONE, 100),
        (i128::MIN, 100),
        (ONE, MAX_OFF_BPS + 1),
        (ONE, u32::MAX),
    ] {
        assert_eq!(c.pays(ONE, dollars, bps), Err(Error::InvalidWorth));
    }
    c.assert_nothing_moved();
    // No margin at all is allowed, and hard to meet with a price that moves.
    assert_eq!(c.pays(ONE, ONE, 0), Ok(()));
}

#[test]
fn the_largest_numbers_do_not_overflow() {
    let c = Ctx::new();
    c.price(100_000, 0);
    for (amount, dollars) in [
        (i64::MAX.into(), 1),
        (1, i64::MAX.into()),
        (1, i128::MAX),
        (ONE, i128::MAX),
    ] {
        assert_eq!(c.pays(amount, dollars, 100), Err(Error::UnfairRate));
    }
    c.assert_nothing_moved();
}

#[test]
fn without_a_feed_only_dollars_can_be_checked() {
    let c = Ctx::new();
    let tokens = vec![&c.env, priced(&c.xlm, "XLM"), dollar_token(&c.dollar)];
    let here = c.client().directory();
    let pay = c.env.register(Pay, (here, tokens, None::<Address>));
    let check = |token: Token| {
        let worth = Worth {
            dollars: ONE,
            max_off_bps: 0,
        };
        c.env
            .as_contract(&pay, || rate::check(&c.env, &token, ONE, &worth))
    };
    assert_eq!(check(priced(&c.xlm, "XLM")), Err(Error::NoPrice));
    assert_eq!(check(dollar_token(&c.dollar)), Ok(()));
}

#[test]
fn a_symbol_the_feed_does_not_know_has_no_price() {
    let c = Ctx::new();
    c.price(100_000, 0);
    let worth = Worth {
        dollars: ONE,
        max_off_bps: 0,
    };
    let unknown = priced(&Address::generate(&c.env), "NOPE");
    let r = c.env.as_contract(&c.client().address, || {
        rate::check(&c.env, &unknown, ONE, &worth)
    });
    assert_eq!(r, Err(Error::NoPrice));
}
