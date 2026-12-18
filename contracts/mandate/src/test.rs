//! The rules of orders and budgets. Every authorization is mocked here;
//! test_signed.rs has the calls as wallets sign them.
extern crate std;

use crate::*;
use mergen_directory::{Directory, DirectoryClient as DirClient};
use mergen_testkit::{lookup_key, DAY, T0};
use soroban_sdk::{
    testutils::{
        storage::Persistent as _, Address as _, AuthorizedInvocation, EnvTestConfig, Events as _,
        Ledger as _,
    },
    token::{StellarAssetClient, TokenClient},
    Event as _, InvokeError,
};

const START: i128 = 10_000_000_000; // 1,000 units of a token with 7 decimals
const UNIT: i128 = 10_000_000;
const WEEK: u64 = 7 * DAY;
const MONTH: u64 = 30 * DAY;

struct Ctx {
    env: Env,
    dir: Address,
    mandate: Address,
    xlm: Address,
    dollar: Address,
    attester: Address,
    mum: Address,
    payer: Address,
    assistant: Address,
}

/// What a test changes about the usual order: 50 dollars every month, six times.
#[derive(Clone)]
struct Plan {
    token: Address,
    amount: i128,
    every: u64,
    times: u32,
    first_at: u64,
}

impl Ctx {
    /// Directory, two tokens, the mandate contract, and Mum's number linked for
    /// 180 days.
    fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(T0);
        let dir = env.register(Directory, (None::<Address>, lookup_key(&env), 1u32));
        let [attester, mum, payer, assistant] = [0; 4].map(|_| Address::generate(&env));
        let (xlm, dollar) = (new_token(&env, &payer), new_token(&env, &payer));
        let tokens = vec![&env, xlm.clone(), dollar.clone()];
        let mandate = env.register(Mandate, (dir.clone(), tokens));
        let c = Ctx {
            env,
            dir,
            mandate,
            xlm,
            dollar,
            attester,
            mum,
            payer,
            assistant,
        };
        c.link(1, &c.mum, None, 180 * DAY);
        c
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    fn set_time(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }

    fn dir(&self) -> DirClient<'_> {
        DirClient::new(&self.env, &self.dir)
    }

    /// With every approval in place.
    fn client(&self) -> MandateClient<'_> {
        MandateClient::new(&self.env, &self.mandate).mock_all_auths()
    }

    fn number(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }

    fn link(&self, n: u8, owner: &Address, muxed_id: Option<u64>, ttl: u64) {
        self.dir().mock_all_auths().register(
            &self.attester,
            &self.number(n),
            owner,
            &muxed_id,
            &true,
            &(self.now() + ttl),
            &self.now(),
        );
    }

    fn unlink(&self, n: u8, caller: &Address) {
        let dir = self.dir();
        dir.mock_all_auths()
            .revoke(caller, &self.attester, &self.number(n));
    }

    fn mark(&self, n: u8) -> u32 {
        let record = self.dir().get(&self.number(n), &self.attester);
        record.unwrap().mark
    }

    fn person(&self, n: u8) -> Person {
        Person {
            identifier: self.number(n),
            mark: self.mark(n),
        }
    }

    fn balance(&self, of: &Address) -> i128 {
        TokenClient::new(&self.env, &self.dollar).balance(of)
    }

    /// What the mandate contract could take from the payer right now.
    fn allowance(&self, token: &Address) -> i128 {
        TokenClient::new(&self.env, token).allowance(&self.payer, &self.mandate)
    }

    fn plan(&self) -> Plan {
        Plan {
            token: self.dollar.clone(),
            amount: 50 * UNIT,
            every: MONTH,
            times: 6,
            first_at: 0,
        }
    }

    fn order_for(&self, who: &Person, p: &Plan) -> Result<u64, Error> {
        plain(self.client().try_order(
            &self.payer,
            &self.attester,
            &who.identifier,
            &who.mark,
            &p.token,
            &p.amount,
            &p.every,
            &p.times,
            &p.first_at,
            &None,
        ))
    }

    fn order(&self, p: &Plan) -> Result<u64, Error> {
        self.order_for(&self.person(1), p)
    }

    /// Somebody triggers the order. Nobody signs anything.
    fn run(&self, id: u64) -> Result<(), Error> {
        self.env.set_auths(&[]);
        plain(MandateClient::new(&self.env, &self.mandate).try_run(&id))
    }

    /// 20 dollars in any week, for 8 weeks, for the people with these numbers.
    fn allow(&self, people: &[u8]) -> Result<u64, Error> {
        self.allow_until(people, 20 * UNIT, WEEK, self.now() + 8 * WEEK)
    }

    fn allow_until(
        &self,
        people: &[u8],
        limit: i128,
        window: u64,
        until: u64,
    ) -> Result<u64, Error> {
        let mut list = Vec::new(&self.env);
        for n in people {
            list.push_back(self.person(*n));
        }
        plain(self.client().try_allow(
            &self.payer,
            &self.assistant,
            &self.attester,
            &list,
            &self.dollar,
            &limit,
            &window,
            &until,
        ))
    }

    fn spend(&self, id: u64, n: u8, amount: i128) -> Result<(), Error> {
        let number = self.number(n);
        plain(self.client().try_spend(&id, &number, &amount, &None))
    }
}

/// A contract's own answer. Anything else is a bug in the test.
fn plain<T: core::fmt::Debug, C: core::fmt::Debug>(
    r: Result<Result<T, C>, Result<Error, InvokeError>>,
) -> Result<T, Error> {
    match r {
        Ok(Ok(value)) => Ok(value),
        Err(Ok(error)) => Err(error),
        other => panic!("unexpected result: {other:?}"),
    }
}

fn new_token(env: &Env, holder: &Address) -> Address {
    let token = env.register_stellar_asset_contract_v2(Address::generate(env));
    StellarAssetClient::new(env, &token.address())
        .mock_all_auths()
        .mint(holder, &START);
    token.address()
}

// ---------------------------------------------------------------- standing orders

#[test]
fn an_order_pays_every_month_and_then_it_is_done() {
    let c = Ctx::new();
    let id = c.order(&c.plan()).unwrap();
    assert_eq!(c.allowance(&c.dollar), 300 * UNIT);
    for n in 1..=6 {
        assert_eq!(c.run(id), Ok(()));
        assert_eq!(c.balance(&c.mum), 50 * UNIT * i128::from(n));
        if n < 6 {
            assert_eq!(c.client().get_order(&id).unwrap().left, 6 - n);
            assert_eq!(c.run(id), Err(Error::NotDue));
            c.set_time(c.now() + MONTH - 1);
            assert_eq!(c.run(id), Err(Error::NotDue));
            c.set_time(c.now() + 1);
        }
    }
    // Nothing is left of it: no rule, no permission.
    assert_eq!(c.run(id), Err(Error::NoRule));
    assert_eq!(c.client().get_order(&id), None);
    assert!(c.client().orders_of(&c.payer).is_empty());
    assert_eq!(c.allowance(&c.dollar), 0);
    assert_eq!(c.balance(&c.payer), START - 300 * UNIT);
}

#[test]
fn an_order_can_start_later() {
    let c = Ctx::new();
    let first_at = T0 + 3 * DAY;
    let id = c
        .order(&Plan {
            first_at,
            ..c.plan()
        })
        .unwrap();
    assert_eq!(c.client().get_order(&id).unwrap().next_at, first_at);
    c.set_time(first_at - 1);
    assert_eq!(c.run(id), Err(Error::NotDue));
    c.set_time(first_at);
    assert_eq!(c.run(id), Ok(()));
    // A start in the past means right away.
    let past = Plan {
        first_at: T0,
        ..c.plan()
    };
    let id = c.order(&past).unwrap();
    assert_eq!(c.client().get_order(&id).unwrap().next_at, first_at);
}

#[test]
fn what_an_order_is_and_does_can_be_read() {
    let c = Ctx::new();
    let note = Some(String::from_str(&c.env, "For Mum"));
    let Person { identifier, mark } = c.person(1);
    let id = c.client().order(
        &c.payer,
        &c.attester,
        &identifier,
        &mark,
        &c.dollar,
        &(50 * UNIT),
        &MONTH,
        &6,
        &0,
        &note,
    );
    let mine = || c.env.events().all().filter_by_contract(&c.mandate);
    let ordered = Ordered {
        id,
        from: c.payer.clone(),
        identifier: identifier.clone(),
        attester: c.attester.clone(),
        mark,
        token: c.dollar.clone(),
        amount: 50 * UNIT,
    };
    assert_eq!(mine(), [ordered.to_xdr(&c.env, &c.mandate)]);
    assert_eq!(c.client().orders_of(&c.payer), vec![&c.env, id]);
    assert_eq!(
        c.client().get_order(&id),
        Some(Order {
            from: c.payer.clone(),
            attester: c.attester.clone(),
            identifier: identifier.clone(),
            mark,
            token: c.dollar.clone(),
            amount: 50 * UNIT,
            every_secs: MONTH,
            left: 6,
            next_at: T0,
            note: note.clone(),
        })
    );

    c.run(id).unwrap();
    let ran = Ran {
        id,
        from: c.payer.clone(),
        to: c.mum.clone(),
        identifier,
        attester: c.attester.clone(),
        mark,
        token: c.dollar.clone(),
        amount: 50 * UNIT,
        left: 5,
        note,
    };
    assert_eq!(mine(), [ran.to_xdr(&c.env, &c.mandate)]);

    c.client().stop(&id);
    let from = c.payer.clone();
    let stopped = Stopped { id, from };
    assert_eq!(mine(), [stopped.to_xdr(&c.env, &c.mandate)]);
}

#[test]
fn payments_that_were_missed_are_not_made_up_for() {
    let c = Ctx::new();
    let id = c.order(&c.plan()).unwrap();
    // Nobody triggers it for three months and a half: four payments were due.
    c.set_time(T0 + 3 * MONTH + 15 * DAY);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!(c.run(id), Err(Error::NotDue));
    assert_eq!(c.balance(&c.mum), 50 * UNIT);
    let order = c.client().get_order(&id).unwrap();
    assert_eq!((order.left, order.next_at), (2, T0 + 4 * MONTH));

    // The last one can be made until the next would have been due, and no later.
    let last = T0 + 5 * MONTH;
    c.set_time(last + MONTH);
    assert_eq!(c.run(id), Err(Error::Ended));
    c.set_time(last + MONTH - 1);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!(c.run(id), Err(Error::NoRule));
    assert_eq!(c.balance(&c.mum), 100 * UNIT);
}

#[test]
fn an_order_pays_once_in_each_period_and_not_a_period_apart() {
    // Triggered in the last second of the first month, and again as the second begins.
    let c = Ctx::new();
    let id = c.order(&c.plan()).unwrap();
    c.set_time(T0 + MONTH - 1);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!(c.run(id), Err(Error::NotDue));
    c.set_time(T0 + MONTH);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!(c.run(id), Err(Error::NotDue));
    assert_eq!(c.balance(&c.mum), 100 * UNIT);
    let order = c.client().get_order(&id).unwrap();
    assert_eq!((order.left, order.next_at), (4, T0 + 2 * MONTH));
}

#[test]
fn an_order_follows_the_person_to_another_wallet() {
    let c = Ctx::new();
    let id = c.order(&c.plan()).unwrap();
    c.run(id).unwrap();
    let new = Address::generate(&c.env);
    let dir = c.dir();
    dir.mock_all_auths()
        .move_to(&c.attester, &c.number(1), &new, &None);
    c.set_time(T0 + MONTH);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!((c.balance(&c.mum), c.balance(&new)), (50 * UNIT, 50 * UNIT));
}

#[test]
fn an_order_never_pays_whoever_gets_the_number_next() {
    let c = Ctx::new();
    let thief = Address::generate(&c.env);
    let id = c.order(&c.plan()).unwrap();
    c.run(id).unwrap();
    c.set_time(T0 + MONTH);

    // Unlinked: nothing to pay to.
    c.unlink(1, &c.mum);
    assert_eq!(c.run(id), Err(Error::NotFound));
    // The attester gives the number to itself, or to somebody who asks for it.
    c.link(1, &thief, None, 30 * DAY);
    assert_eq!(c.run(id), Err(Error::PersonChanged));
    // Mum links it again herself. Nobody can tell that it is her, so the payer
    // has to say so.
    c.unlink(1, &thief);
    c.link(1, &c.mum, None, 30 * DAY);
    assert_eq!(c.run(id), Err(Error::PersonChanged));
    assert_eq!((c.balance(&c.mum), c.balance(&thief)), (50 * UNIT, 0));
    let again = c.order(&c.plan()).unwrap();
    assert_eq!(c.run(again), Ok(()));
}

#[test]
fn a_dishonest_attester_cannot_redirect_an_order() {
    // The link runs out, and the attester vouches for a wallet of its own.
    let c = Ctx::new();
    let thief = Address::generate(&c.env);
    c.link(2, &c.mum, None, 10 * DAY);
    let person = c.person(2);
    let plan = Plan {
        every: WEEK,
        ..c.plan()
    };
    let id = c.order_for(&person, &plan).unwrap();
    c.run(id).unwrap();
    c.set_time(T0 + 14 * DAY);
    assert_eq!(c.run(id), Err(Error::Expired));
    c.link(2, &thief, None, 30 * DAY);
    assert_ne!(c.mark(2), person.mark);
    assert_eq!(c.run(id), Err(Error::PersonChanged));
    assert_eq!(c.balance(&thief), 0);
}

#[test]
fn an_order_is_made_for_the_person_the_payer_means() {
    let c = Ctx::new();
    let meant = c.person(1);
    let wrong = Person {
        mark: meant.mark ^ 1,
        ..meant.clone()
    };
    let r = c.order_for(&wrong, &c.plan());
    assert_eq!(r, Err(Error::PersonChanged));
    let nobody = Person {
        identifier: c.number(9),
        mark: 1,
    };
    assert_eq!(c.order_for(&nobody, &c.plan()), Err(Error::NotFound));
    // `transfer_from` cannot name a customer, so a shared account is refused, at
    // the start and later.
    c.link(2, &c.mum, Some(7), MONTH);
    let r = c.order_for(&c.person(2), &c.plan());
    assert_eq!(r, Err(Error::SharedAccount));
    let id = c.order(&c.plan()).unwrap();
    let dir = c.dir();
    dir.mock_all_auths()
        .move_to(&c.attester, &c.number(1), &c.mum, &Some(7));
    assert_eq!(c.run(id), Err(Error::SharedAccount));
    assert_eq!(c.balance(&c.mum), 0);
}

#[test]
fn a_schedule_has_to_fit_into_160_days() {
    let c = Ctx::new();
    let plan = |every, times, first_at| {
        let p = Plan {
            every,
            times,
            first_at,
            ..c.plan()
        };
        c.order(&p).map(|id| c.client().stop(&id))
    };
    let bad = Err(Error::InvalidSchedule);
    assert_eq!(plan(MONTH, 0, 0), bad);
    assert_eq!(plan(MIN_EVERY_SECS - 1, 1, 0), bad);
    assert_eq!(plan(MAX_LIFE_SECS / 2 + 1, 3, 0), bad);
    assert_eq!(plan(MONTH, 6, T0 + 10 * DAY + 1), bad);
    assert_eq!(plan(MIN_EVERY_SECS, 1, T0 + MAX_LIFE_SECS + 1), bad);
    assert_eq!(plan(u64::MAX, 3, 0), bad);
    assert_eq!(plan(u64::MAX, 2, u64::MAX), bad);
    assert_eq!(plan(MONTH, u32::MAX, 0), bad);
    // One payment has a period too: it says for how long a late one can be made.
    assert_eq!(plan(MAX_LIFE_SECS + 1, 1, 0), bad);
    assert_eq!(plan(u64::MAX, 1, 0), bad);

    assert_eq!(plan(MIN_EVERY_SECS, 1, 0), Ok(()));
    assert_eq!(plan(MAX_LIFE_SECS / 2, 3, 0), Ok(()));
    assert_eq!(plan(MONTH, 6, T0 + 10 * DAY), Ok(()));
    assert_eq!(plan(MAX_LIFE_SECS, 1, 0), Ok(()));
    assert_eq!(plan(MONTH, 1, T0 + MAX_LIFE_SECS), Ok(()));
}

#[test]
fn the_longest_order_there_is_pays_to_its_last_second() {
    // 160 days between two payments, and nobody triggers the second until the last
    // second in which it can be made.
    let c = Ctx::new();
    let longest = Plan {
        every: MAX_LIFE_SECS,
        times: 2,
        ..c.plan()
    };
    let id = c.order(&longest).unwrap();
    assert_eq!(c.run(id), Ok(()));
    c.set_time(T0 + 2 * MAX_LIFE_SECS - 1);
    c.link(1, &c.mum, None, 180 * DAY);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!(c.run(id), Err(Error::NoRule));
    assert_eq!(c.balance(&c.mum), 100 * UNIT);
}

#[test]
fn amounts_tokens_and_notes_are_checked() {
    let c = Ctx::new();
    for amount in [0, -1, i128::MIN, i128::MAX / 6 + 1, i128::MAX] {
        let r = c.order(&Plan { amount, ..c.plan() });
        assert_eq!(r, Err(Error::InvalidAmount));
    }
    let token = new_token(&c.env, &c.payer);
    let r = c.order(&Plan { token, ..c.plan() });
    assert_eq!(r, Err(Error::WrongToken));

    let id = c.allow(&[1]).unwrap();
    for (bytes, expected) in [(64, Ok(())), (65, Err(Error::NoteTooLong))] {
        let note = Some(String::from_str(&c.env, &"a".repeat(bytes)));
        let r = c.client().try_spend(&id, &c.number(1), &UNIT, &note);
        assert_eq!(plain(r), expected);
    }
    for amount in [0, -1, i128::MIN] {
        assert_eq!(c.spend(id, 1, amount), Err(Error::InvalidAmount));
    }
}

#[test]
fn an_order_waits_while_the_payer_has_too_little() {
    let c = Ctx::new();
    let id = c.order(&c.plan()).unwrap();
    let away = Address::generate(&c.env);
    let dollars = TokenClient::new(&c.env, &c.dollar).mock_all_auths();
    dollars.transfer(&c.payer, &away, &(START - 49 * UNIT));
    let run = || MandateClient::new(&c.env, &c.mandate).try_run(&id);
    assert_eq!(run(), Err(Err(InvokeError::Contract(10))));
    assert_eq!(c.client().get_order(&id).unwrap().left, 6);
    // The money is back within the month.
    c.set_time(T0 + 20 * DAY);
    dollars.transfer(&away, &c.payer, &UNIT);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!(c.balance(&c.mum), 50 * UNIT);
}

// ---------------------------------------------------------------- an assistant's budget

#[test]
fn an_assistant_pays_its_people_up_to_the_limit() {
    let c = Ctx::new();
    let friend = Address::generate(&c.env);
    c.link(2, &friend, None, 180 * DAY);
    c.link(3, &Address::generate(&c.env), None, 180 * DAY);
    let id = c.allow(&[1, 2]).unwrap();
    assert_eq!(c.client().allowances_of(&c.payer), vec![&c.env, id]);
    assert!(c.client().orders_of(&c.payer).is_empty());
    let mine = c.env.events().all().filter_by_contract(&c.mandate);
    assert!(mine.events().is_empty());

    let mark = c.mark(1);
    assert_eq!(c.spend(id, 1, 12 * UNIT), Ok(()));
    let spent = Spent {
        id,
        from: c.payer.clone(),
        to: c.mum.clone(),
        identifier: c.number(1),
        attester: c.attester.clone(),
        mark,
        token: c.dollar.clone(),
        amount: 12 * UNIT,
        note: None,
    };
    let mine = c.env.events().all().filter_by_contract(&c.mandate);
    assert_eq!(mine, [spent.to_xdr(&c.env, &c.mandate)]);
    assert_eq!(c.spend(id, 2, 8 * UNIT + 1), Err(Error::OverLimit));
    assert_eq!(c.spend(id, 2, 8 * UNIT), Ok(()));
    assert_eq!(c.spend(id, 1, 1), Err(Error::OverLimit));
    // A linked number that is not on the list.
    assert_eq!(c.spend(id, 3, 1), Err(Error::NotInRule));
    assert_eq!(c.balance(&c.mum), 12 * UNIT);
    assert_eq!(c.balance(&friend), 8 * UNIT);
}

#[test]
fn no_week_ever_sees_more_than_the_limit() {
    // All of it at once, and then bit by bit as time goes by.
    let c = Ctx::new();
    let id = c.allow(&[1]).unwrap();
    assert_eq!(c.spend(id, 1, 20 * UNIT), Ok(()));
    for days in 1..7 {
        c.set_time(T0 + days * DAY);
        assert_eq!(c.spend(id, 1, 1), Err(Error::OverLimit));
    }
    c.set_time(T0 + WEEK - 1);
    assert_eq!(c.spend(id, 1, 1), Err(Error::OverLimit));
    c.set_time(T0 + WEEK);
    assert_eq!(c.spend(id, 1, 20 * UNIT), Ok(()));
}

#[test]
fn random_spending_stays_under_the_limit_in_every_window() {
    let c = Ctx::new();
    c.env.cost_estimate().budget().reset_unlimited();
    let id = c.allow(&[1]).unwrap();
    let mut seed = 0x9e37_79b9_7f4a_7c15_u64;
    let mut roll = |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };
    let mut paid: std::vec::Vec<(u64, i128)> = std::vec![];
    let (mut yes, mut no) = (0, 0);
    while c.now() < T0 + 7 * WEEK {
        c.set_time(c.now() + roll(DAY));
        let amount = i128::from(roll(6) + 1) * UNIT;
        let week: i128 = paid
            .iter()
            .filter(|(at, _)| c.now() - at < WEEK)
            .map(|(_, amount)| amount)
            .sum();
        if week + amount <= 20 * UNIT {
            assert_eq!(c.spend(id, 1, amount), Ok(()));
            paid.push((c.now(), amount));
            yes += 1;
        } else {
            assert_eq!(c.spend(id, 1, amount), Err(Error::OverLimit));
            no += 1;
        }
    }
    assert!(yes > 20 && no > 20, "{yes} {no}");
    let total: i128 = paid.iter().map(|(_, amount)| amount).sum();
    assert_eq!(c.balance(&c.mum), total);
}

#[test]
fn a_budget_follows_its_people_and_drops_strangers() {
    let c = Ctx::new();
    let id = c.allow(&[1]).unwrap();
    let new = Address::generate(&c.env);
    let dir = c.dir();
    dir.mock_all_auths()
        .move_to(&c.attester, &c.number(1), &new, &None);
    assert_eq!(c.spend(id, 1, UNIT), Ok(()));
    assert_eq!((c.balance(&c.mum), c.balance(&new)), (0, UNIT));

    c.unlink(1, &new);
    assert_eq!(c.spend(id, 1, UNIT), Err(Error::NotFound));
    c.link(1, &Address::generate(&c.env), None, MONTH);
    assert_eq!(c.spend(id, 1, UNIT), Err(Error::PersonChanged));
}

#[test]
fn a_budget_ends_and_its_terms_are_checked() {
    let c = Ctx::new();
    let id = c.allow(&[1]).unwrap();
    c.set_time(T0 + 8 * WEEK - 1);
    assert_eq!(c.spend(id, 1, UNIT), Ok(()));
    c.set_time(T0 + 8 * WEEK);
    assert_eq!(c.spend(id, 1, UNIT), Err(Error::Ended));

    let now = c.now();
    let limit = 20 * UNIT;
    for (people, limit, window, until, error) in [
        (1, limit, WEEK, now, Error::InvalidSchedule),
        (1, limit, WEEK, 0, Error::InvalidSchedule),
        (
            1,
            limit,
            WEEK,
            now + MAX_LIFE_SECS + 1,
            Error::InvalidSchedule,
        ),
        (
            1,
            limit,
            MIN_EVERY_SECS - 1,
            now + DAY,
            Error::InvalidSchedule,
        ),
        (1, 0, WEEK, now + DAY, Error::InvalidAmount),
        (1, i128::MAX, DAY, now + 2 * DAY, Error::InvalidAmount),
        (0, limit, WEEK, now + DAY, Error::BadPeopleList),
        (11, limit, WEEK, now + DAY, Error::BadPeopleList),
    ] {
        let people = std::vec![1u8; people];
        let r = c.allow_until(&people, limit, window, until);
        assert_eq!(r, Err(error));
    }
    assert!(c
        .allow_until(&[1], limit, WEEK, now + MAX_LIFE_SECS)
        .is_ok());
    assert!(c.allow_until(&[1; 10], limit, WEEK, now + DAY).is_ok());
}

#[test]
fn one_window_holds_32_payments() {
    let c = Ctx::new();
    let id = c.allow(&[1]).unwrap();
    for _ in 0..MAX_RECENT {
        assert_eq!(c.spend(id, 1, 1), Ok(()));
    }
    assert_eq!(c.spend(id, 1, 1), Err(Error::TooManyPayments));
    c.set_time(T0 + WEEK);
    assert_eq!(c.spend(id, 1, 1), Ok(()));
}

// ---------------------------------------------------------------- one allowance for all rules

#[test]
fn the_contract_may_take_what_the_rules_can_use_and_no_more() {
    let c = Ctx::new();
    let order = c.order(&c.plan()).unwrap();
    assert_eq!(c.allowance(&c.dollar), 300 * UNIT);
    let budget = c.allow(&[1]).unwrap();
    assert_eq!(c.allowance(&c.dollar), (300 + 8 * 20) * UNIT);
    // Another token is another allowance.
    let token = c.xlm.clone();
    c.order(&Plan { token, ..c.plan() }).unwrap();
    assert_eq!(c.allowance(&c.xlm), 300 * UNIT);
    assert_eq!(c.allowance(&c.dollar), 460 * UNIT);

    c.run(order).unwrap();
    assert_eq!(c.allowance(&c.dollar), 410 * UNIT);
    c.client().stop(&budget);
    assert_eq!(c.allowance(&c.dollar), 250 * UNIT);
    assert_eq!(c.spend(budget, 1, 1), Err(Error::NoRule));
    c.client().stop(&order);
    assert_eq!(c.allowance(&c.dollar), 0);
    assert_eq!(c.allowance(&c.xlm), 300 * UNIT);
    assert_eq!(c.run(order), Err(Error::NoRule));
}

#[test]
fn nothing_stays_allowed_for_rules_that_ran_out() {
    // A budget ran out, and the payer stops the order they still have.
    let c = Ctx::new();
    let budget = c.allow(&[1]).unwrap();
    let order = c.order(&c.plan()).unwrap();
    c.set_time(T0 + 8 * WEEK);
    assert_eq!(c.spend(budget, 1, UNIT), Err(Error::Ended));
    assert_eq!(c.allowance(&c.dollar), 460 * UNIT);
    c.client().stop(&order);
    assert_eq!(c.allowance(&c.dollar), 0);
    assert_eq!(c.client().get_allowance(&budget), None);
    assert!(c.client().allowances_of(&c.payer).is_empty());

    // An order in XLM ran out, and a new one in dollars takes its place.
    let c = Ctx::new();
    let token = c.xlm.clone();
    let weekly = Plan {
        token,
        every: WEEK,
        times: 4,
        ..c.plan()
    };
    let old = c.order(&weekly).unwrap();
    c.set_time(T0 + 4 * WEEK);
    assert_eq!(c.run(old), Err(Error::Ended));
    assert_eq!(c.allowance(&c.xlm), 200 * UNIT);
    let new = c.order(&c.plan()).unwrap();
    assert_eq!(c.allowance(&c.xlm), 0);
    assert_eq!(c.allowance(&c.dollar), 300 * UNIT);
    assert_eq!(c.client().orders_of(&c.payer), vec![&c.env, new]);
}

#[test]
fn what_skipped_payments_leave_allowed_goes_with_the_next_approval() {
    // Nobody triggered the order for five months. Its last payment ends it, and the
    // payer, who alone can lower an allowance, signs nothing when an order pays.
    let c = Ctx::new();
    let id = c.order(&c.plan()).unwrap();
    c.set_time(T0 + 5 * MONTH);
    assert_eq!(c.run(id), Ok(()));
    assert_eq!(c.client().get_order(&id), None);
    assert_eq!(c.allowance(&c.dollar), 250 * UNIT);
    // No rule can use it, and the next thing the payer approves counts it out.
    let small = Plan {
        amount: UNIT,
        every: DAY,
        times: 1,
        ..c.plan()
    };
    c.order(&small).unwrap();
    assert_eq!(c.allowance(&c.dollar), UNIT);
}

#[test]
fn an_allowance_the_payer_lowered_ends_the_rules_that_needed_it() {
    // The payer tells the token directly that this contract gets less than its
    // rules need. What they approve next is for that alone.
    let c = Ctx::new();
    let order = c.order(&c.plan()).unwrap();
    let budget = c.allow(&[1]).unwrap();
    let token = c.xlm.clone();
    let other = c.order(&Plan { token, ..c.plan() }).unwrap();
    let dollars = TokenClient::new(&c.env, &c.dollar).mock_all_auths();
    dollars.approve(&c.payer, &c.mandate, &(460 * UNIT - 1), &1_000);
    let small = Plan {
        amount: UNIT,
        every: DAY,
        times: 1,
        ..c.plan()
    };
    let id = c.order(&small).unwrap();
    assert_eq!(c.allowance(&c.dollar), UNIT);
    assert_eq!(c.client().orders_of(&c.payer), vec![&c.env, other, id]);
    assert!(c.client().allowances_of(&c.payer).is_empty());
    assert_eq!(c.run(order), Err(Error::NoRule));
    assert_eq!(c.spend(budget, 1, UNIT), Err(Error::NoRule));
    // Another token is another allowance, and its rules go on.
    assert_eq!(c.allowance(&c.xlm), 300 * UNIT);
    assert_eq!(c.run(other), Ok(()));
}

#[test]
fn an_order_that_outlived_its_allowance_does_not_come_back() {
    // Ledgers as the network has them: five seconds apart, and an allowance is kept
    // for 180 days of them at most.
    let c = Ctx::new();
    let first = 6_289_504;
    c.env.ledger().with_mut(|l| {
        l.sequence_number = first;
        l.max_entry_ttl = 3_110_400;
        l.min_persistent_entry_ttl = 120_960;
        l.min_temp_entry_ttl = 720;
    });
    let day = |n: u64| {
        c.set_time(T0 + n * DAY);
        let ledgers = u32::try_from(n * DAY / 5).unwrap();
        c.env.ledger().set_sequence_number(first + ledgers);
        // Somebody keeps the contracts stored, and Mum renews her link.
        c.client().keepalive();
        c.dir().keepalive();
        c.link(1, &c.mum, None, 180 * DAY);
    };
    day(0);
    // "50 dollars now, and 50 in 150 days." Both dates are inside the 160 days.
    let twice = Plan {
        every: 150 * DAY,
        times: 2,
        ..c.plan()
    };
    let id = c.order(&twice).unwrap();
    assert_eq!(c.run(id), Ok(()));
    // Nobody triggers the second payment in time. On day 190 it could still be
    // made, but the network has let the allowance go.
    day(150);
    day(190);
    assert_eq!(c.allowance(&c.dollar), 0);
    let run = MandateClient::new(&c.env, &c.mandate).try_run(&id);
    assert_eq!(run, Err(Err(InvokeError::Contract(9))));

    // On day 250 the payer sets up one dollar for somebody else. The old order is
    // not in what they sign, and it is gone.
    day(250);
    c.link(2, &Address::generate(&c.env), None, 30 * DAY);
    let small = Plan {
        amount: UNIT,
        every: DAY,
        times: 1,
        ..c.plan()
    };
    c.order_for(&c.person(2), &small).unwrap();
    assert_eq!(c.allowance(&c.dollar), UNIT);
    assert_eq!(c.run(id), Err(Error::NoRule));
    assert_eq!(c.balance(&c.mum), 50 * UNIT);
}

#[test]
fn rules_are_of_one_kind() {
    let c = Ctx::new();
    let order = c.order(&c.plan()).unwrap();
    let budget = c.allow(&[1]).unwrap();
    assert_eq!(c.run(budget), Err(Error::NoRule));
    assert_eq!(c.spend(order, 1, 1), Err(Error::NoRule));
    assert_eq!(c.client().get_order(&budget), None);
    assert_eq!(c.client().get_allowance(&order), None);
    assert_eq!(c.client().get_allowance(&budget).unwrap().limit, 20 * UNIT);
    assert_eq!(c.run(12345), Err(Error::NoRule));
    assert_eq!(plain(c.client().try_stop(&12345)), Err(Error::NoRule));
}

#[test]
fn a_payer_has_at_most_ten_rules_and_ended_ones_make_room() {
    let c = Ctx::new();
    let short = Plan {
        every: DAY,
        times: 2,
        ..c.plan()
    };
    let mut ids = std::vec![];
    for n in 0..MAX_RULES {
        let plan = if n % 2 == 0 { c.plan() } else { short.clone() };
        ids.push(c.order(&plan).unwrap());
    }
    assert_eq!(c.order(&c.plan()), Err(Error::TooManyRules));
    assert_eq!(c.allow(&[1]), Err(Error::TooManyRules));
    // Nobody triggered the short ones. After two days they are over.
    c.set_time(T0 + 2 * DAY);
    assert_eq!(c.run(ids[1]), Err(Error::Ended));
    let id = c.order(&c.plan()).unwrap();
    assert_eq!(c.client().orders_of(&c.payer).len(), 6);
    assert_eq!(c.client().get_order(&ids[1]), None);
    assert_eq!(c.allowance(&c.dollar), 6 * 300 * UNIT);
    // Every id is another one, also of a payer who starts now.
    let other = Address::generate(&c.env);
    let Person { identifier, mark } = c.person(1);
    let theirs = c.client().order(
        &other,
        &c.attester,
        &identifier,
        &mark,
        &c.dollar,
        &UNIT,
        &DAY,
        &1,
        &0,
        &None,
    );
    ids.extend([id, theirs]);
    let distinct: std::collections::BTreeSet<_> = ids.iter().collect();
    assert_eq!(distinct.len(), ids.len());
}

/// What the payer's approval says to the token in the last call: how much, until when.
fn approved(c: &Ctx) -> std::vec::Vec<AuthorizedInvocation> {
    let nested = c.env.auths()[0].1.sub_invocations.clone();
    assert_eq!(nested.len(), 1);
    nested
}

#[test]
fn what_the_payer_signs_does_not_depend_on_the_second() {
    // "Eight weeks from now", by a clock that says T0. The call is simulated, the
    // payer signs, and a ledger runs it some seconds later.
    let c = Ctx::new();
    let sign = |t: u64| {
        c.set_time(t);
        let until = T0 + 8 * WEEK;
        let id = c.allow_until(&[1], 20 * UNIT, WEEK, until).unwrap();
        let signed = approved(&c);
        assert_eq!(c.allowance(&c.dollar), 160 * UNIT);
        c.client().stop(&id);
        signed
    };
    let first = sign(T0);
    for later in [1, 5, 10, 60, 600] {
        assert_eq!(sign(T0 + later), first);
    }
}

#[test]
fn no_window_and_no_midnight_changes_what_the_payer_signs() {
    // A payer with a budget makes an order, or stops one, in the second before a
    // window of the budget ends, and at midnight.
    let midnight = (T0 / DAY + 3) * DAY;
    for moment in [T0 + WEEK, T0 + 3 * WEEK, midnight] {
        let sums = [moment - 1, moment, moment + 5].map(|t| {
            let c = Ctx::new();
            c.allow(&[1]).unwrap();
            c.set_time(t);
            let id = c.order(&c.plan()).unwrap();
            let after_order = c.allowance(&c.dollar);
            c.client().stop(&id);
            (after_order, c.allowance(&c.dollar))
        });
        assert_eq!(sums, [(460 * UNIT, 160 * UNIT); 3]);
    }
}

#[test]
fn a_budget_has_a_limit_in_all() {
    // Two weeks and a bit: two windows, although a third one begins.
    let c = Ctx::new();
    let until = T0 + 2 * WEEK + 2 * DAY;
    let id = c.allow_until(&[1], 20 * UNIT, WEEK, until).unwrap();
    let rule = || c.client().get_allowance(&id).unwrap();
    assert_eq!((rule().most, rule().spent), (40 * UNIT, 0));
    for week in 0..2 {
        c.set_time(T0 + week * WEEK);
        assert_eq!(c.spend(id, 1, 20 * UNIT), Ok(()));
    }
    c.set_time(T0 + 2 * WEEK);
    assert_eq!(c.spend(id, 1, 1), Err(Error::OverLimit));
    assert_eq!(rule().spent, 40 * UNIT);
    assert_eq!(c.allowance(&c.dollar), 0);
    // However short, a budget has one window.
    let until = c.now() + DAY;
    let id = c.allow_until(&[1], 20 * UNIT, WEEK, until).unwrap();
    assert_eq!(c.spend(id, 1, 20 * UNIT), Ok(()));
}

#[test]
fn what_the_payer_signs_is_the_same_for_a_whole_day() {
    // `approve` names a ledger. Counted to the ledger it would change every five
    // seconds, and no signature would fit when it arrives.
    let c = Ctx::new();
    c.env.ledger().set_sequence_number(100);
    let named = || {
        let id = c.order(&c.plan()).unwrap();
        let signed = approved(&c);
        c.client().stop(&id);
        signed
    };
    let first = named();
    c.env.ledger().set_sequence_number(160);
    assert_eq!(named(), first);
}

#[test]
fn a_rule_is_stored_for_as_long_as_it_counts() {
    let c = Ctx::new();
    let days_of = |key: &DataKey| {
        let ttl = || c.env.storage().persistent().get_ttl(key);
        c.env.as_contract(&c.mandate, ttl) / 17_280
    };
    let payer = DataKey::Payer(c.payer.clone());
    // Three payments a day apart: a few days of storage, and not half a year.
    let short = Plan {
        every: DAY,
        times: 3,
        ..c.plan()
    };
    let id = c.order(&short).unwrap();
    assert!((4..=5).contains(&days_of(&DataKey::Rule(id))));
    // Six months: the last payment can be made until day 180.
    let id = c.order(&c.plan()).unwrap();
    assert!(days_of(&DataKey::Rule(id)) >= 179);
    assert!(days_of(&payer) >= 179);
    // A short rule afterwards does not shorten the life of the payer's list.
    c.order(&short).unwrap();
    assert!(days_of(&payer) >= 179);
}

#[test]
fn constructor_values_are_readable() {
    let c = Ctx::new();
    assert_eq!(c.client().directory(), c.dir);
    let tokens = vec![&c.env, c.xlm.clone(), c.dollar.clone()];
    assert_eq!(c.client().tokens(), tokens);
    c.client().keepalive();
}

#[test]
#[should_panic(expected = "Error(Contract, #154)")]
fn a_mandate_contract_needs_a_token() {
    let c = Ctx::new();
    let none: Vec<Address> = Vec::new(&c.env);
    c.env.register(Mandate, (c.dir.clone(), none));
}
