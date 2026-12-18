//! The calls as wallets make them: classic accounts, ed25519 signatures that the
//! host checks, and a dollar that needs a trustline. Nothing is mocked.
extern crate std;

use crate::*;
use mergen_directory::{Directory, DirectoryClient as DirClient};
use mergen_testkit::{
    assert_not_approved, lookup_key, person as account, put_on, Chain, Invocation, Outcome,
    Person as Account, Signed, DAY, ONE, T0,
};
use soroban_sdk::{testutils::Ledger as _, InvokeError};
use std::slice::from_ref;

const WEEK: u64 = 7 * DAY;
const MONTH: u64 = 30 * DAY;

struct World {
    chain: Chain,
    dir: Address,
    mandate: Address,
    attester: Account,
    mum: Account,
    payer: Account,
    assistant: Account,
    thief: Account,
}

impl core::ops::Deref for World {
    type Target = Chain;
    fn deref(&self) -> &Chain {
        &self.chain
    }
}

impl World {
    /// Mum's number is linked and she can receive dollars. The payer has 1,000.
    fn new() -> Self {
        let chain = Chain::new();
        let env = &chain.env;
        // A ledger like any other: the first day of ledgers is behind us.
        env.ledger().set_sequence_number(1_000_000);
        let dir = env.register(Directory, (None::<Address>, lookup_key(env), 1u32));
        let tokens = vec![env, chain.xlm.clone(), chain.dollar.clone()];
        let mandate = env.register(Mandate, (dir.clone(), tokens));
        let w = World {
            attester: account(env, 1, 10 * ONE),
            mum: account(env, 2, 10 * ONE),
            payer: account(env, 3, 10 * ONE),
            assistant: account(env, 4, 10 * ONE),
            thief: account(env, 6, 10 * ONE),
            dir,
            mandate,
            chain,
        };
        w.give_dollars(&w.payer, 1_000 * ONE);
        w.open_line(&w.mum);
        w.link(&w.mum);
        w
    }

    fn client(&self) -> MandateClient<'_> {
        MandateClient::new(&self.env, &self.mandate)
    }

    fn number(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &[3u8; 32])
    }

    fn link(&self, owner: &Account) {
        let (expires_at, issued_at) = (self.now() + 180 * DAY, self.now());
        let args = (
            self.attester.address.clone(),
            self.number(),
            owner.address.clone(),
            None::<u64>,
            true,
            expires_at,
            issued_at,
        );
        let call = self.call(&self.dir, "register", args, std::vec![]);
        let both = [&self.attester, owner].map(|who| self.sign(who, call.clone()));
        self.env.set_auths(&both);
        DirClient::new(&self.env, &self.dir).register(
            &self.attester.address,
            &self.number(),
            &owner.address,
            &None,
            &true,
            &expires_at,
            &issued_at,
        );
    }

    fn mark(&self) -> u32 {
        let dir = DirClient::new(&self.env, &self.dir);
        let record = dir.get(&self.number(), &self.attester.address);
        record.unwrap().mark
    }

    /// What the token is asked for in the payer's name: this much, until a ledger a
    /// fifth and a day after `life`, rounded up to a whole day of ledgers.
    fn approve_call(&self, sum: i64, life: u64) -> Invocation {
        const DAY_LEDGERS: u32 = 17_280;
        let ledgers = u32::try_from(life / 5 * 6 / 5).unwrap() + DAY_LEDGERS;
        let now = self.env.ledger().sequence();
        let most = now + self.env.ledger().get().max_entry_ttl - 1;
        let days = (now + ledgers)
            .div_ceil(DAY_LEDGERS)
            .min(most / DAY_LEDGERS);
        let args = (
            self.payer.address.clone(),
            self.mandate.clone(),
            i128::from(sum),
            days * DAY_LEDGERS,
        );
        self.call(&self.dollar, "approve", args, std::vec![])
    }

    /// 50 dollars every month, six times, as the payer's wallet shows it.
    fn order_call(&self) -> Invocation {
        let args = (
            self.payer.address.clone(),
            self.attester.address.clone(),
            self.number(),
            self.mark(),
            self.dollar.clone(),
            i128::from(50 * ONE),
            MONTH,
            6u32,
            0u64,
            None::<String>,
        );
        let approve = self.approve_call(300 * ONE, 6 * MONTH);
        self.call(&self.mandate, "order", args, std::vec![approve])
    }

    fn order(&self, signed: &[Signed]) -> Outcome<u64, Error> {
        let mark = self.mark();
        self.env.set_auths(signed);
        let r = self.client().try_order(
            &self.payer.address,
            &self.attester.address,
            &self.number(),
            &mark,
            &self.dollar,
            &i128::from(50 * ONE),
            &MONTH,
            &6,
            &0,
            &None,
        );
        r.map(|id| Ok(id.unwrap()))
    }

    fn make_order(&self) -> u64 {
        let signed = self.sign(&self.payer, self.order_call());
        self.order(&[signed]).unwrap().unwrap()
    }

    /// Anybody sends this, and nobody has signed anything.
    fn run(&self, id: u64) -> Outcome<(), Error> {
        self.env.set_auths(&[]);
        self.client().try_run(&id)
    }

    /// The assistant gets 20 dollars a week for eight weeks.
    fn make_budget(&self) -> u64 {
        self.budget(self.approve_call(160 * ONE, 8 * WEEK))
    }

    /// The same budget, with what the payer signs under it: the sum of all their
    /// rules, until the last of them ends.
    fn budget(&self, approve: Invocation) -> u64 {
        let people = vec![
            &self.env,
            Person {
                identifier: self.number(),
                mark: self.mark(),
            },
        ];
        let (limit, week) = (i128::from(20 * ONE), WEEK);
        let until = self.now() + 8 * week;
        let args = (
            self.payer.address.clone(),
            self.assistant.address.clone(),
            self.attester.address.clone(),
            people.clone(),
            self.dollar.clone(),
            limit,
            week,
            until,
        );
        let call = self.call(&self.mandate, "allow", args, std::vec![approve]);
        let signed = self.sign(&self.payer, call);
        // Signed now, and in a ledger five seconds later.
        self.wait(5);
        self.env.set_auths(&[signed]);
        self.client().allow(
            &self.payer.address,
            &self.assistant.address,
            &self.attester.address,
            &people,
            &self.dollar,
            &limit,
            &week,
            &until,
        )
    }

    fn spend_call(&self, id: u64, amount: i64) -> Invocation {
        let args = (id, self.number(), i128::from(amount), None::<String>);
        self.call(&self.mandate, "spend", args, std::vec![])
    }

    fn spend(&self, id: u64, amount: i64, signed: &[Signed]) -> Outcome<(), Error> {
        self.env.set_auths(signed);
        let amount = i128::from(amount);
        self.client().try_spend(&id, &self.number(), &amount, &None)
    }

    fn stop_call(&self, id: u64) -> Invocation {
        let approve = self.approve_call(0, 0);
        self.call(&self.mandate, "stop", (id,), std::vec![approve])
    }

    fn stop(&self, id: u64, signed: &[Signed]) -> Outcome<(), Error> {
        self.env.set_auths(signed);
        self.client().try_stop(&id)
    }

    fn dollars(&self, who: &Account) -> i64 {
        self.balance(&self.dollar, &who.address)
    }

    /// One dollar for Mum, once, with what the payer signs under it.
    fn one_dollar(&self, approve: Invocation) -> Outcome<u64, Error> {
        let args = (
            self.payer.address.clone(),
            self.attester.address.clone(),
            self.number(),
            self.mark(),
            self.dollar.clone(),
            i128::from(ONE),
            DAY,
            1u32,
            0u64,
            None::<String>,
        );
        let call = self.call(&self.mandate, "order", args.clone(), std::vec![approve]);
        self.env.set_auths(&[self.sign(&self.payer, call)]);
        let r = self.client().try_order(
            &args.0, &args.1, &args.2, &args.3, &args.4, &args.5, &args.6, &args.7, &args.8,
            &args.9,
        );
        r.map(|id| Ok(id.unwrap()))
    }

    /// The assistant takes `amount` from a budget, and signs for it.
    fn take(&self, id: u64, amount: i64) -> Outcome<(), Error> {
        let signed = self.sign(&self.assistant, self.spend_call(id, amount));
        self.spend(id, amount, &[signed])
    }

    /// What the token lets the mandate contract take from the payer.
    fn allowed(&self) -> i64 {
        let dollar = token::TokenClient::new(&self.env, &self.dollar);
        let allowed = dollar.allowance(&self.payer.address, &self.mandate);
        allowed.try_into().unwrap()
    }

    /// The payer tells the token directly: nothing more for this contract.
    fn take_back(&self) {
        let args = (
            self.payer.address.clone(),
            self.mandate.clone(),
            0i128,
            0u32,
        );
        let call = self.call(&self.dollar, "approve", args, std::vec![]);
        self.env.set_auths(&[self.sign(&self.payer, call)]);
        let dollar = token::TokenClient::new(&self.env, &self.dollar);
        dollar.approve(&self.payer.address, &self.mandate, &0, &0);
    }
}

#[test]
fn one_approval_makes_the_order_and_nobody_signs_again() {
    let w = World::new();
    let call = w.order_call();
    assert_not_approved(w.order(&[]));
    assert_not_approved(w.order(&[w.sign(&w.thief, call.clone())]));
    // `order` without the allowance under it is half an approval.
    let mut half = call.clone();
    half.sub_invocations = Default::default();
    assert_not_approved(w.order(&[w.sign(&w.payer, half)]));

    let signed = w.sign(&w.payer, call);
    let id = w.order(from_ref(&signed)).unwrap().unwrap();
    assert_not_approved(w.order(&[signed]));
    for month in 1..=6 {
        assert_eq!(w.run(id), Ok(Ok(())));
        assert_eq!(w.dollars(&w.mum), month * 50 * ONE);
        w.wait(MONTH);
    }
    assert_eq!(w.run(id), Err(Ok(Error::NoRule)));
    assert_eq!(w.dollars(&w.payer), 700 * ONE);
}

#[test]
fn an_approval_covers_one_order_to_the_word() {
    let w = World::new();
    // Signed for a smaller allowance, and sent as if it were for this one.
    let wanted = w.order_call();
    let mut smaller = wanted.clone();
    smaller.sub_invocations = std::vec![w.approve_call(50 * ONE, 6 * MONTH)]
        .try_into()
        .unwrap();
    let signed = w.sign(&w.payer, smaller);
    assert_not_approved(w.order(from_ref(&signed)));
    assert_not_approved(w.order(&[put_on(&wanted, signed)]));
    assert_eq!(w.client().orders_of(&w.payer.address).len(), 0);
}

#[test]
fn only_the_payer_stops_an_order() {
    let w = World::new();
    let id = w.make_order();
    assert_eq!(w.run(id), Ok(Ok(())));
    for other in [&w.thief, &w.mum, &w.attester] {
        let signed = w.sign(other, w.stop_call(id));
        assert_not_approved(w.stop(id, &[signed]));
    }
    assert_eq!(w.allowed(), 250 * ONE);
    let signed = w.sign(&w.payer, w.stop_call(id));
    assert_eq!(w.stop(id, &[signed]), Ok(Ok(())));
    assert_eq!(w.allowed(), 0);
    w.wait(MONTH);
    assert_eq!(w.run(id), Err(Ok(Error::NoRule)));
    assert_eq!(w.dollars(&w.mum), 50 * ONE);
}

#[test]
fn an_order_follows_mum_and_not_the_number() {
    let w = World::new();
    let id = w.make_order();
    assert_eq!(w.run(id), Ok(Ok(())));
    // She moves to a new wallet. Until it can hold dollars, the payment waits.
    let new = account(&w.env, 7, 10 * ONE);
    let args = (
        w.attester.address.clone(),
        w.number(),
        new.address.clone(),
        None::<u64>,
    );
    let call = w.call(&w.dir, "move_to", args, std::vec![]);
    let both = [&w.mum, &new].map(|who| w.sign(who, call.clone()));
    w.env.set_auths(&both);
    let dir = DirClient::new(&w.env, &w.dir);
    dir.move_to(&w.attester.address, &w.number(), &new.address, &None);
    w.wait(MONTH);
    assert_eq!(w.run(id), Err(Err(InvokeError::Contract(13))));
    w.open_line(&new);
    assert_eq!(w.run(id), Ok(Ok(())));
    assert_eq!((w.dollars(&w.mum), w.dollars(&new)), (50 * ONE, 50 * ONE));

    // She unlinks, and a dishonest attester vouches for the thief.
    let args = (new.address.clone(), w.attester.address.clone(), w.number());
    let unlink = w.call(&w.dir, "revoke", args, std::vec![]);
    w.env.set_auths(&[w.sign(&new, unlink)]);
    dir.revoke(&new.address, &w.attester.address, &w.number());
    w.open_line(&w.thief);
    w.link(&w.thief);
    w.wait(MONTH);
    assert_eq!(w.run(id), Err(Ok(Error::PersonChanged)));
    assert_eq!(w.dollars(&w.thief), 0);
}

#[test]
fn only_the_assistant_spends_its_budget() {
    let w = World::new();
    let id = w.make_budget();
    let call = w.spend_call(id, 5 * ONE);
    assert_not_approved(w.spend(id, 5 * ONE, &[]));
    for other in [&w.thief, &w.mum, &w.payer] {
        assert_not_approved(w.spend(id, 5 * ONE, &[w.sign(other, call.clone())]));
    }
    // The assistant signs five dollars, and somebody makes it fifteen.
    let signed = w.sign(&w.assistant, call);
    let forged = put_on(&w.spend_call(id, 15 * ONE), signed.clone());
    assert_not_approved(w.spend(id, 15 * ONE, &[forged]));

    assert_eq!(w.spend(id, 5 * ONE, from_ref(&signed)), Ok(Ok(())));
    assert_not_approved(w.spend(id, 5 * ONE, &[signed]));
    assert_eq!(w.dollars(&w.mum), 5 * ONE);
    let signed = w.sign(&w.assistant, w.spend_call(id, 16 * ONE));
    let r = w.spend(id, 16 * ONE, &[signed]);
    assert_eq!(r, Err(Ok(Error::OverLimit)));
    assert_eq!(w.dollars(&w.payer), 995 * ONE);
}

#[test]
fn an_allowance_taken_back_at_the_token_stops_every_rule() {
    // The payer can also do without this contract: the token is told directly.
    let w = World::new();
    let id = w.make_order();
    w.take_back();
    assert_eq!(w.run(id), Err(Err(InvokeError::Contract(9))));
    assert_eq!(w.dollars(&w.mum), 0);
}

#[test]
fn an_allowance_taken_back_at_the_token_does_not_come_back() {
    let w = World::new();
    let budget = w.make_budget();
    w.take_back();
    assert_eq!(w.take(budget, ONE), Err(Err(InvokeError::Contract(9))));

    // Ten days later the payer sets up one dollar for Mum, and signs for that dollar.
    // The budget is not in the sum, and it is gone.
    w.wait(10 * DAY);
    let id = w.one_dollar(w.approve_call(ONE, DAY)).unwrap().unwrap();
    assert_eq!(w.allowed(), ONE);
    assert_eq!(w.client().get_allowance(&budget), None);
    assert_eq!(w.take(budget, ONE), Err(Ok(Error::NoRule)));
    assert_eq!(w.run(id), Ok(Ok(())));
    assert_eq!((w.dollars(&w.mum), w.allowed()), (ONE, 0));
}

#[test]
fn a_stop_never_gives_an_allowance_back() {
    // Two budgets. The payer takes the allowance back at the token, and tidies up later.
    let w = World::new();
    let large = w.make_budget();
    let small = w.budget(w.approve_call(320 * ONE, 8 * WEEK));
    w.take_back();
    // There is nothing to lower, so the stop is all the payer signs.
    let stop = w.call(&w.mandate, "stop", (small,), std::vec![]);
    assert_eq!(w.stop(small, &[w.sign(&w.payer, stop)]), Ok(Ok(())));
    assert_eq!(w.allowed(), 0);
    assert_eq!(w.take(large, ONE), Err(Err(InvokeError::Contract(9))));
    assert_eq!(w.dollars(&w.mum), 0);
}

#[test]
fn a_stop_goes_through_whatever_the_assistant_pays_meanwhile() {
    // The assistant has two budgets and wants to keep the first. Each time the payer
    // signs its end, a ten-millionth of a dollar leaves the second before the
    // signature arrives, and the sum under the signature is no longer what is left.
    let w = World::new();
    let first = w.make_budget();
    let second = w.budget(w.approve_call(320 * ONE, 8 * WEEK));
    let approve = w.approve_call(160 * ONE, 8 * WEEK);
    let stop = w.call(&w.mandate, "stop", (first,), std::vec![approve]);
    let signed = w.sign(&w.payer, stop);
    w.wait(5);
    assert_eq!(w.take(second, 1), Ok(Ok(())));

    assert_eq!(w.stop(first, &[signed]), Ok(Ok(())));
    assert_eq!(w.client().get_allowance(&first), None);
    assert_eq!(w.take(first, ONE), Err(Ok(Error::NoRule)));
    // The token was not told the new sum, because the payer did not sign it. What
    // the second budget can take is its own limit, as before.
    assert_eq!(w.allowed(), 320 * ONE - 1);
    assert_eq!(w.take(second, 20 * ONE), Err(Ok(Error::OverLimit)));
    assert_eq!(w.take(second, 20 * ONE - 1), Ok(Ok(())));
    // The next thing the payer signs brings the allowance down to what is left.
    let signed = w.sign(&w.payer, w.stop_call(second));
    assert_eq!(w.stop(second, &[signed]), Ok(Ok(())));
    assert_eq!(w.allowed(), 0);
}

#[test]
fn nobody_keeps_a_rule_alive_by_triggering_another() {
    // An order is due. The payer signs the end of a budget for the 300 dollars the
    // order can still use, and before that arrives somebody triggers the order.
    let w = World::new();
    let order = w.make_order();
    let budget = w.budget(w.approve_call(460 * ONE, 6 * MONTH));
    let approve = w.approve_call(300 * ONE, 6 * MONTH);
    let stop = w.call(&w.mandate, "stop", (budget,), std::vec![approve]);
    let signed = w.sign(&w.payer, stop);
    assert_eq!(w.run(order), Ok(Ok(())));

    assert_eq!(w.stop(budget, &[signed]), Ok(Ok(())));
    assert_eq!(w.client().get_allowance(&budget), None);
    assert_eq!(w.take(budget, ONE), Err(Ok(Error::NoRule)));
    assert_eq!((w.dollars(&w.mum), w.allowed()), (50 * ONE, 410 * ONE));
}

#[test]
fn an_order_works_to_the_end_of_its_life() {
    // 160 days later, in ledgers of 5 seconds, the allowance is still there.
    let w = World::new();
    let id = w.make_order();
    let start = w.env.ledger().sequence();
    let last = T0 + 5 * MONTH;
    // Keep everything else on the ledger alive, as the network would.
    w.client().keepalive();
    DirClient::new(&w.env, &w.dir).keepalive();
    w.wait(last - w.now());
    let ledgers = u32::try_from(5 * MONTH / 5).unwrap();
    w.env.ledger().set_sequence_number(start + ledgers);
    assert_eq!(w.run(id), Ok(Ok(())));
}
