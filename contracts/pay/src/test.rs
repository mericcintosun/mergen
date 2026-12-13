extern crate std;

use crate::*;
use mergen_directory::{Directory, DirectoryClient as DirClient};
use soroban_sdk::{
    testutils::{
        Address as _, AuthorizedFunction, AuthorizedInvocation, EnvTestConfig, Events as _,
        Ledger as _, MuxedAddress as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Bytes, Event as _, IntoVal, Symbol, Val,
};

const T0: u64 = 1_800_000_000;
const DAY: u64 = 86_400;
const START: i128 = 10_000_000_000; // 1,000 XLM in stroops
const AMOUNT: i128 = 100_000_000; // 10 XLM in stroops

struct Ctx {
    env: Env,
    dir: Address,
    pay: Address,
    native: Address,
    attester: Address,
    owner: Address,
    payer: Address,
    ident: BytesN<32>,
}

impl Ctx {
    /// Directory, a stand-in for the native XLM contract, the pay contract,
    /// a funded payer and one record registered at T0 for 30 days.
    fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(T0);

        let lookup_key = env
            .crypto()
            .bls12_381()
            .hash_to_g2(
                &Bytes::from_slice(&env, b"mergen contract tests"),
                &Bytes::from_slice(&env, b"MERGEN-TEST-ONLY-G2"),
            )
            .to_bytes();
        let dir = env.register(Directory, (None::<Address>, lookup_key, 1u32));

        // In tests a Stellar Asset Contract plays the native XLM contract.
        let native = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let pay = env.register(Pay, (dir.clone(), native.clone()));

        let attester = Address::generate(&env);
        let owner = Address::generate(&env);
        let payer = Address::generate(&env);
        StellarAssetClient::new(&env, &native)
            .mock_all_auths()
            .mint(&payer, &START);

        let ident = BytesN::from_array(&env, &[3u8; 32]);
        let c = Ctx {
            env,
            dir,
            pay,
            native,
            attester,
            owner,
            payer,
            ident,
        };
        c.register(&c.owner.clone(), None);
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

    fn client(&self) -> PayClient<'_> {
        PayClient::new(&self.env, &self.pay)
    }

    fn xlm(&self) -> TokenClient<'_> {
        TokenClient::new(&self.env, &self.native)
    }

    fn register(&self, owner: &Address, muxed_id: Option<u64>) {
        self.dir().mock_all_auths().register(
            &self.attester,
            &self.ident,
            owner,
            &muxed_id,
            &true,
            &(self.now() + 30 * DAY),
            &self.now(),
        );
    }

    fn revoke(&self) {
        self.dir()
            .mock_all_auths()
            .revoke(&self.attester, &self.attester, &self.ident);
    }

    fn attesters(&self) -> Vec<Address> {
        vec![&self.env, self.attester.clone()]
    }

    fn try_pay_full(
        &self,
        token: &Address,
        amount: i128,
        to: &MuxedAddress,
        accept_new: bool,
        attesters: &Vec<Address>,
        max_age: u64,
    ) -> Result<(), Error> {
        match self.client().mock_all_auths().try_pay(
            &self.payer,
            &self.ident,
            attesters,
            &max_age,
            token,
            &amount,
            to,
            &accept_new,
        ) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    fn try_pay(&self, to: &MuxedAddress, accept_new: bool) -> Result<(), Error> {
        self.try_pay_full(&self.native, AMOUNT, to, accept_new, &self.attesters(), 0)
    }

    fn to_owner(&self) -> MuxedAddress {
        self.owner.clone().into()
    }

    fn assert_nothing_moved(&self) {
        assert_eq!(self.xlm().balance(&self.payer), START);
        assert_eq!(self.xlm().balance(&self.owner), 0);
        assert_eq!(self.xlm().balance(&self.pay), 0);
    }

    fn paid_events(&self) -> usize {
        self.env
            .events()
            .all()
            .filter_by_contract(&self.pay)
            .events()
            .len()
    }
}

// ---------------------------------------------------------------- happy path

#[test]
fn pays_the_record_owner_directly() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    c.try_pay(&c.to_owner(), false).unwrap();
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.pay),
        [Paid {
            identifier: c.ident.clone(),
            from: c.payer.clone(),
            to: c.owner.clone(),
            attester: c.attester.clone(),
        }
        .to_xdr(&c.env, &c.pay)]
    );
    assert_eq!(c.xlm().balance(&c.payer), START - AMOUNT);
    assert_eq!(c.xlm().balance(&c.owner), AMOUNT);
    // The pay contract never holds a balance.
    assert_eq!(c.xlm().balance(&c.pay), 0);
}

#[test]
fn the_payer_signs_one_entry_that_covers_the_nested_transfer() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let to = c.to_owner();
    let attesters = c.attesters();
    c.client().mock_all_auths().pay(
        &c.payer, &c.ident, &attesters, &0, &c.native, &AMOUNT, &to, &false,
    );
    let pay_args: Vec<Val> = (
        c.payer.clone(),
        c.ident.clone(),
        attesters,
        0u64,
        c.native.clone(),
        AMOUNT,
        to.clone(),
        false,
    )
        .into_val(&c.env);
    let transfer_args: Vec<Val> = (c.payer.clone(), to, AMOUNT).into_val(&c.env);
    assert_eq!(
        c.env.auths(),
        std::vec![(
            c.payer.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    c.pay.clone(),
                    Symbol::new(&c.env, "pay"),
                    pay_args,
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        c.native.clone(),
                        Symbol::new(&c.env, "transfer"),
                        transfer_args,
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
}

#[test]
fn pay_needs_the_payers_signature() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    c.env.mock_auths(&[]);
    let r = c.client().try_pay(
        &c.payer,
        &c.ident,
        &c.attesters(),
        &0,
        &c.native,
        &AMOUNT,
        c.to_owner(),
        &false,
    );
    assert!(r.is_err());
    c.assert_nothing_moved();
}

// ---------------------------------------------------------------- token check

#[test]
fn a_token_other_than_xlm_is_rejected_with_no_paid_event() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let fake = c
        .env
        .register_stellar_asset_contract_v2(Address::generate(&c.env))
        .address();
    StellarAssetClient::new(&c.env, &fake)
        .mock_all_auths()
        .mint(&c.payer, &START);
    let r = c.try_pay_full(&fake, AMOUNT, &c.to_owner(), false, &c.attesters(), 0);
    assert_eq!(r, Err(Error::WrongToken));
    assert_eq!(c.paid_events(), 0);
    assert_eq!(TokenClient::new(&c.env, &fake).balance(&c.payer), START);
    assert_eq!(TokenClient::new(&c.env, &fake).balance(&c.owner), 0);
    c.assert_nothing_moved();
}

#[test]
fn zero_or_negative_amounts_are_rejected() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    for amount in [0, -1] {
        let r = c.try_pay_full(&c.native, amount, &c.to_owner(), false, &c.attesters(), 0);
        assert_eq!(r, Err(Error::InvalidAmount));
    }
    c.assert_nothing_moved();
}

// ---------------------------------------------------------------- record re-check

#[test]
fn a_revoke_between_confirm_and_pay_makes_the_payment_fail() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    // The payer has confirmed `to` from an earlier lookup; then the owner revokes.
    let to = c.to_owner();
    c.revoke();
    assert_eq!(c.try_pay(&to, true), Err(Error::NotFound));
    assert_eq!(c.paid_events(), 0);
    c.assert_nothing_moved();
}

#[test]
fn a_record_moved_to_someone_else_makes_the_payment_fail() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let to = c.to_owner();
    c.revoke();
    let newcomer = Address::generate(&c.env);
    c.register(&newcomer, None);
    // Even with accept_new, the confirmed recipient no longer matches.
    assert_eq!(c.try_pay(&to, true), Err(Error::RecipientMismatch));
    assert_eq!(c.xlm().balance(&newcomer), 0);
    c.assert_nothing_moved();
}

#[test]
fn the_recipient_is_pinned_to_the_record_owner() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let stranger: MuxedAddress = Address::generate(&c.env).into();
    assert_eq!(c.try_pay(&stranger, true), Err(Error::RecipientMismatch));
    c.assert_nothing_moved();
}

#[test]
fn a_muxed_record_is_paid_only_at_its_muxed_id() {
    let c = Ctx::new();
    c.revoke();
    c.register(&c.owner.clone(), Some(42));
    c.set_time(T0 + 8 * DAY);
    assert_eq!(
        c.try_pay(&c.to_owner(), false),
        Err(Error::RecipientMismatch)
    );
    assert_eq!(
        c.try_pay(&MuxedAddress::new(c.owner.clone(), 43), false),
        Err(Error::RecipientMismatch)
    );
    c.assert_nothing_moved();
    c.try_pay(&MuxedAddress::new(c.owner.clone(), 42), false)
        .unwrap();
    assert_eq!(c.xlm().balance(&c.owner), AMOUNT);
}

#[test]
fn directory_outcomes_pass_through() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    // max_age: the record was verified 8 days ago.
    let r = c.try_pay_full(
        &c.native,
        AMOUNT,
        &c.to_owner(),
        false,
        &c.attesters(),
        7 * DAY,
    );
    assert_eq!(r, Err(Error::Expired));
    // Listed attesters that disagree.
    let other = Address::generate(&c.env);
    c.dir().mock_all_auths().register(
        &other,
        &c.ident,
        &Address::generate(&c.env),
        &None,
        &true,
        &(c.now() + DAY),
        &c.now(),
    );
    let both = vec![&c.env, c.attester.clone(), other];
    let r = c.try_pay_full(&c.native, AMOUNT, &c.to_owner(), true, &both, 0);
    assert_eq!(r, Err(Error::Conflict));
    // An empty attester list.
    let r = c.try_pay_full(
        &c.native,
        AMOUNT,
        &c.to_owner(),
        false,
        &Vec::new(&c.env),
        0,
    );
    assert_eq!(r, Err(Error::BadAttesterList));
    // Past expires_at.
    c.set_time(T0 + 30 * DAY);
    assert_eq!(c.try_pay(&c.to_owner(), false), Err(Error::Expired));
    c.assert_nothing_moved();
}

// ---------------------------------------------------------------- 7-day rule

#[test]
fn an_owner_newer_than_seven_days_needs_accept_new() {
    let c = Ctx::new();
    c.set_time(T0 + NEW_OWNER_SECS - 1);
    assert_eq!(
        c.try_pay(&c.to_owner(), false),
        Err(Error::NewOwnerNotAccepted)
    );
    c.assert_nothing_moved();
    c.try_pay(&c.to_owner(), true).unwrap();
    assert_eq!(c.xlm().balance(&c.owner), AMOUNT);
}

#[test]
fn seven_days_exactly_is_no_longer_new() {
    let c = Ctx::new();
    c.set_time(T0 + NEW_OWNER_SECS);
    c.try_pay(&c.to_owner(), false).unwrap();
    assert_eq!(c.xlm().balance(&c.owner), AMOUNT);
}

#[test]
fn a_renewal_does_not_make_the_owner_new_again() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    c.register(&c.owner.clone(), None);
    c.try_pay(&c.to_owner(), false).unwrap();
}

#[test]
fn constructor_values_are_readable() {
    let c = Ctx::new();
    assert_eq!(c.client().directory(), c.dir);
    assert_eq!(c.client().native(), c.native);
    c.client().keepalive();
}
