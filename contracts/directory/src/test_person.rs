//! The person behind a number: the mark that stands for them, and moving the
//! number to another wallet.
extern crate std;

use crate::test::{g_account, id, Ctx, DAY, T0};
use crate::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::{
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, MockAuth,
        MockAuthInvoke,
    },
    Event as _, IntoVal, Symbol, Val,
};

impl Ctx {
    fn record(&self, ident: &BytesN<32>) -> Record {
        self.client().get(ident, &self.attester).unwrap()
    }

    /// Moves the number with every approval in place.
    fn move_to(
        &self,
        ident: &BytesN<32>,
        new_owner: &Address,
        muxed_id: Option<u64>,
    ) -> Result<Record, Error> {
        match self.client().mock_all_auths().try_move_to(
            &self.attester,
            ident,
            new_owner,
            &muxed_id,
        ) {
            Ok(Ok(r)) => Ok(r),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }
}

// ---------------------------------------------------------------- the mark

#[test]
fn a_renewal_keeps_the_mark() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let first = c.link(&i, &c.owner, None).unwrap();
    assert_ne!(first.mark, 0);
    assert_eq!(first.mark_since, T0);
    // In time, and also after the link has run out: nobody else had it in between.
    for later in [T0 + 10 * DAY, T0 + 400 * DAY] {
        c.set_time(later);
        let again = c.link(&i, &c.owner, None).unwrap();
        assert_eq!((again.mark, again.mark_since), (first.mark, T0));
    }
}

#[test]
fn every_new_holder_of_a_number_gets_a_new_mark() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let mut marks = std::vec![c.link(&i, &c.owner, None).unwrap().mark];
    let mut expect_new = |r: Record| {
        assert!(!marks.contains(&r.mark));
        assert_eq!(r.mark_since, r.verified_at);
        marks.push(r.mark);
    };

    // After the last link ran out.
    c.set_time(T0 + 200 * DAY);
    expect_new(c.link(&i, &g_account(&c.env), None).unwrap());
    // After the owner unlinked: for somebody else, and for that owner again.
    let owner = c.record(&i).owner;
    c.revoke(&i, &owner).unwrap();
    expect_new(c.link(&i, &owner, None).unwrap());
    // After the attester deleted the link and the reservation ended.
    c.set_time(c.now() + DAY);
    c.revoke(&i, &c.attester).unwrap();
    c.set_time(c.now() + HOLD_SECS);
    expect_new(c.link(&i, &c.owner, None).unwrap());
    // Another customer inside the same account is another person.
    expect_new(c.link(&i, &c.owner, Some(1)).unwrap());
    expect_new(c.link(&i, &c.owner, Some(2)).unwrap());
}

#[test]
fn one_person_has_a_different_mark_on_every_number() {
    // The mark says nothing about the wallet, so it cannot be worked out from one.
    let c = Ctx::new();
    let marks: std::vec::Vec<u32> = (1..=20)
        .map(|n| c.link(&id(&c.env, n), &c.owner, None).unwrap().mark)
        .collect();
    let distinct: std::collections::BTreeSet<_> = marks.iter().collect();
    assert_eq!(distinct.len(), marks.len());
}

#[test]
fn coming_back_to_a_reserved_number_keeps_the_mark() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let first = c.link(&i, &c.owner, None).unwrap();
    c.set_time(T0 + 30 * DAY);
    c.revoke(&i, &c.attester).unwrap();
    let hold = c.hold(&i).unwrap();
    assert_eq!((hold.mark, hold.mark_since), (first.mark, T0));
    c.set_time(T0 + 31 * DAY);
    let back = c.link(&i, &c.owner, None).unwrap();
    assert_eq!((back.mark, back.mark_since), (first.mark, T0));
}

#[test]
fn an_attester_that_links_again_and_again_does_not_get_the_mark_back() {
    // A dishonest attester wants the number, and payers who check the mark.
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let mark = c.link(&i, &c.owner, None).unwrap().mark;
    c.revoke(&i, &c.owner).unwrap();
    let thief = g_account(&c.env);
    for _ in 0..50 {
        assert_ne!(c.link(&i, &thief, None).unwrap().mark, mark);
        c.revoke(&i, &thief).unwrap();
    }
}

/// Links the number and undoes it again, unless the mark is `wanted`.
#[contract]
struct Retry;

#[contractimpl]
impl Retry {
    pub fn link(env: Env, dir: Address, attester: Address, thief: Address, wanted: u32) {
        let now = env.ledger().timestamp();
        let (i, ends) = (id(&env, 1), now + DAY);
        let r = DirectoryClient::new(&env, &dir)
            .register(&attester, &i, &thief, &None, &true, &ends, &now);
        assert_eq!(r.mark, wanted);
    }
}

#[test]
fn trying_for_a_mark_is_slow_and_linking_is_not() {
    let c = Ctx::new();
    let cost = |call: &dyn Fn()| {
        call();
        c.env.cost_estimate().budget().cpu_instruction_cost()
    };
    let i = id(&c.env, 1);
    let first = cost(&|| drop(c.link(&i, &c.owner, None).unwrap()));
    let renewal = cost(&|| drop(c.link(&i, &c.owner, None).unwrap()));
    assert!(renewal < 2_000_000, "{renewal}");

    // The dishonest attester undoes a link that drew the wrong mark. It has paid
    // for the draw all the same.
    let retry = RetryClient::new(&c.env, &c.env.register(Retry, ()));
    let wanted = c.client().get(&i, &c.attester).unwrap().mark;
    c.revoke(&i, &c.owner).unwrap();
    let thief = Address::generate(&c.env);
    let undone = cost(&|| {
        let call = retry.mock_all_auths_allowing_non_root_auth();
        assert!(call.try_link(&c.dir, &c.attester, &thief, &wanted).is_err());
    });
    assert_eq!(c.client().get(&i, &c.attester), None);

    // A ledger fits 580 million instructions (both networks, December 2026).
    for draw in [first, undone] {
        assert!((580_000_000 / 40..30_000_000).contains(&draw), "{draw}");
    }
}

// ---------------------------------------------------------------- moving

#[test]
fn a_move_changes_the_wallet_and_keeps_the_person() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let before = c.link(&i, &c.owner, Some(7)).unwrap();
    let new = g_account(&c.env);
    c.set_time(T0 + 30 * DAY);
    let after = c.move_to(&i, &new, None).unwrap();
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.dir),
        [Moved {
            identifier: i.clone(),
            attester: c.attester.clone(),
            from: c.owner.clone(),
            to: new.clone(),
        }
        .to_xdr(&c.env, &c.dir)]
    );
    assert_eq!(
        after,
        Record {
            owner: new,
            muxed_id: None,
            owner_since: T0 + 30 * DAY,
            ..before
        }
    );
    assert_eq!(c.record(&i), after);
    assert_eq!(c.resolve(&i, &[&c.attester], 0).unwrap().record, after);
}

#[test]
fn a_move_takes_both_wallets_and_not_the_attester() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    // Approvals can be withheld here from contracts only. The signed tests of the
    // pay contract do the same with the keys of classic accounts.
    let [old, new] = [0, 1].map(|_| Address::generate(&c.env));
    c.link(&i, &old, None).unwrap();
    let args: Vec<Val> = (c.attester.clone(), i.clone(), new.clone(), None::<u64>).into_val(&c.env);
    let invoke = MockAuthInvoke {
        contract: &c.dir,
        fn_name: "move_to",
        args: args.clone(),
        sub_invokes: &[],
    };
    let approve = |who| MockAuth {
        address: who,
        invoke: &invoke,
    };
    let client = c.client();
    for approvals in [
        std::vec![],
        std::vec![approve(&old)],
        std::vec![approve(&new)],
        std::vec![approve(&c.attester), approve(&new)],
    ] {
        let r = client
            .mock_auths(&approvals)
            .try_move_to(&c.attester, &i, &new, &None);
        assert!(r.is_err());
        assert_eq!(c.record(&i).owner, old);
    }
    client
        .mock_auths(&[approve(&old), approve(&new)])
        .move_to(&c.attester, &i, &new, &None);
    let call = AuthorizedInvocation {
        function: AuthorizedFunction::Contract((
            c.dir.clone(),
            Symbol::new(&c.env, "move_to"),
            args,
        )),
        sub_invocations: std::vec![],
    };
    assert_eq!(
        c.env.auths(),
        std::vec![(old, call.clone()), (new.clone(), call)]
    );
    assert_eq!(c.record(&i).owner, new);
}

#[test]
fn only_a_live_link_can_be_moved() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let new = g_account(&c.env);
    assert_eq!(c.move_to(&i, &new, None), Err(Error::NotFound));
    c.register(&c.attester, &i, &c.owner, DAY);
    c.set_time(T0 + DAY);
    assert_eq!(c.move_to(&i, &new, None), Err(Error::Expired));
    // A reserved number has no link to move.
    c.link(&i, &c.owner, None).unwrap();
    c.set_time(T0 + 2 * DAY);
    c.revoke(&i, &c.attester).unwrap();
    assert_eq!(c.move_to(&i, &new, None), Err(Error::NotFound));
}

#[test]
fn a_number_moves_to_another_recipient_and_never_to_its_attester() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.link(&i, &c.owner, Some(1)).unwrap();
    let same = c.move_to(&i, &c.owner, Some(1));
    assert_eq!(same, Err(Error::SameRecipient));
    let attester = c.move_to(&i, &c.attester, None);
    assert_eq!(attester, Err(Error::SelfAttestation));
}

#[test]
fn inside_one_account_one_approval_is_enough() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let before = c.link(&i, &c.owner, Some(1)).unwrap();
    c.set_time(T0 + DAY);
    let after = c.move_to(&i, &c.owner, Some(2)).unwrap();
    assert_eq!(c.env.auths().len(), 1);
    assert_eq!((after.muxed_id, after.mark), (Some(2), before.mark));
    assert_eq!(after.owner_since, T0 + DAY);
}

#[test]
fn after_a_move_the_old_wallet_has_no_say() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let new = g_account(&c.env);
    let mark = c.link(&i, &c.owner, None).unwrap().mark;
    c.move_to(&i, &new, None).unwrap();
    assert_eq!(c.revoke(&i, &c.owner), Err(Error::NotAuthorized));
    assert_eq!(c.link(&i, &c.owner, None), Err(Error::RecordTaken));
    // The new one renews, moves and unlinks like any owner, as the same person.
    c.set_time(T0 + DAY);
    assert_eq!(c.link(&i, &new, None).unwrap().mark, mark);
    assert_eq!(c.move_to(&i, &c.owner, None).unwrap().mark, mark);
    assert_eq!(c.revoke(&i, &new), Err(Error::NotAuthorized));
    c.revoke(&i, &c.owner).unwrap();
}

#[test]
fn a_thief_with_the_old_wallet_gets_no_long_reservation() {
    // The thief moves the number with the stolen wallet. The attester takes it
    // offline an hour later, and an hour after that the person can have it back.
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let thief = g_account(&c.env);
    let mark = c.link(&i, &c.owner, None).unwrap().mark;
    c.set_time(T0 + 30 * DAY);
    c.move_to(&i, &thief, None).unwrap();
    c.set_time(T0 + 30 * DAY + 3_600);
    c.revoke(&i, &c.attester).unwrap();
    assert_eq!(c.hold(&i).unwrap().until, c.now() + 3_600);
    c.set_time(c.now() + 3_600);
    // With a new mark: payers who knew the old one ask again, and they should.
    let back = c.link(&i, &g_account(&c.env), None).unwrap();
    assert_ne!(back.mark, mark);
}
