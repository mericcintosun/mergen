//! A random walk over one number, against the rules written down a second time.
extern crate std;

use crate::test::{g_account, id, Ctx, DAY};
use crate::*;
use soroban_sdk::testutils::Address as _;

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Free,
    Linked,
    Reserved,
}

/// The rules for one number as plain values: what happened last, to whom, since
/// when, and when that link or reservation ends. `person` counts the people who
/// have had the number: whoever is new to it is the next one.
#[derive(Clone, Copy)]
struct Rules {
    phase: Phase,
    who: usize,
    mux: Option<u64>,
    since: u64,
    ends: u64,
    person: usize,
}

impl Rules {
    fn running(&self, t: u64) -> bool {
        t < self.ends
    }

    fn register(&mut self, who: usize, mux: Option<u64>, t: u64, ends: u64) -> Result<(), Error> {
        let running = self.running(t);
        match self.phase {
            Phase::Linked if running && who != self.who => return Err(Error::RecordTaken),
            Phase::Reserved if running && who != self.who => return Err(Error::OnHold),
            _ => {}
        }
        // A link that ran out still knows its person. A reservation that ran out does not.
        let known = self.phase == Phase::Linked || (self.phase == Phase::Reserved && running);
        if !known || (who, mux) != (self.who, self.mux) {
            self.since = t;
            self.person += 1;
        } else if self.phase == Phase::Linked && !running {
            // The same person after a gap: the wallet's own date starts again.
            self.since = t;
        }
        (self.phase, self.who, self.mux, self.ends) = (Phase::Linked, who, mux, ends);
        Ok(())
    }

    fn move_to(&mut self, who: usize, mux: Option<u64>, t: u64) -> Result<(), Error> {
        if self.phase != Phase::Linked {
            return Err(Error::NotFound);
        }
        if (who, mux) == (self.who, self.mux) {
            return Err(Error::SameRecipient);
        }
        if !self.running(t) {
            return Err(Error::Expired);
        }
        (self.who, self.mux, self.since) = (who, mux, t);
        Ok(())
    }

    /// `by` is one of the owners, or the attester when it is none.
    fn revoke(&mut self, by: Option<usize>, t: u64) -> Result<(), Error> {
        let running = self.running(t);
        self.phase = match (self.phase, by) {
            (Phase::Linked, Some(who)) if who != self.who => return Err(Error::NotAuthorized),
            (Phase::Linked, None) if running => {
                self.ends = t + (t - self.since).min(7 * DAY);
                Phase::Reserved
            }
            (Phase::Linked, _) => Phase::Free,
            (Phase::Reserved, Some(who)) if running && who == self.who => Phase::Free,
            _ => return Err(Error::NotFound),
        };
        Ok(())
    }
}

/// xorshift: the same walk every time.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, n: u64) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n) as usize
    }
}

#[test]
fn random_steps_follow_the_rules() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let owners = [g_account(&c.env), Address::generate(&c.env)];
    let mut rules = Rules {
        phase: Phase::Free,
        who: 0,
        mux: None,
        since: 0,
        ends: 0,
        person: 0,
    };
    let mut dice = Dice(0x2545_f491_4f6c_dd1d);
    // The mark and the date of every person so far, by the count in `rules`.
    let mut people = std::vec![(0u32, 0u64)];
    let mut met = std::collections::BTreeMap::new();
    let mut meet = |what: &'static str, yes: bool| *met.entry(what).or_insert(0) += yes as u32;

    for _ in 0..1_000 {
        let t = c.now() + [0, 60, 3_600, DAY, 3 * DAY, 8 * DAY][dice.roll(6)];
        c.set_time(t);
        let before = rules;
        let (who, mux) = (dice.roll(2), [None, None, Some(1)][dice.roll(3)]);
        let expected = match dice.roll(4) {
            0 | 1 => {
                let ends = t + [60, 30 * DAY, 180 * DAY][dice.roll(3)];
                let expected = rules.register(who, mux, t, ends);
                let owner = &owners[who];
                let call = c.client();
                let got = call.mock_all_auths().try_register(
                    &c.attester,
                    &i,
                    owner,
                    &mux,
                    &true,
                    &ends,
                    &t,
                );
                assert_eq!(
                    got.map(|r| drop(r.unwrap())).map_err(|e| e.unwrap()),
                    expected
                );
                meet("live", expected == Err(Error::RecordTaken));
                meet("reserved", expected == Err(Error::OnHold));
                let same = expected.is_ok() && rules.person == before.person;
                meet("back", same && before.phase == Phase::Reserved);
                meet("after a gap", same && rules.since == t && before.since != t);
                meet("new", expected.is_ok() && !same);
                expected
            }
            2 => {
                let expected = rules.move_to(who, mux, t);
                let call = c.client();
                let got = call
                    .mock_all_auths()
                    .try_move_to(&c.attester, &i, &owners[who], &mux);
                assert_eq!(
                    got.map(|r| drop(r.unwrap())).map_err(|e| e.unwrap()),
                    expected
                );
                meet("moved", expected.is_ok());
                expected
            }
            _ => {
                let by = [None, None, Some(0), Some(1)][dice.roll(4)];
                let caller = by.map_or(&c.attester, |who| &owners[who]);
                let expected = rules.revoke(by, t);
                assert_eq!(c.revoke(&i, caller), expected);
                expected
            }
        };

        // What a reader sees follows from the same state.
        let linked = rules.phase == Phase::Linked;
        if linked && expected.is_ok() {
            let r = c.client().get(&i, &c.attester).unwrap();
            if rules.person == people.len() {
                assert!(people.iter().all(|(mark, _)| *mark != r.mark));
                people.push((r.mark, t));
            }
            assert_eq!((r.mark, r.mark_since), people[rules.person]);
            assert_eq!((r.owner_since, r.muxed_id), (rules.since, rules.mux));
            assert_eq!(r.owner, owners[rules.who]);
        }
        let running = rules.running(t);
        let found = c.resolve(&i, &[&c.attester], 0);
        assert_eq!(found.is_ok(), linked && running);
        let reserved = rules.phase == Phase::Reserved && running;
        assert_eq!(c.hold(&i).is_some(), reserved);
    }
    // The walk met every one of these many times.
    assert!(met.values().all(|&n| n >= 8), "{met:?}");
}
