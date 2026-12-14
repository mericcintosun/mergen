extern crate std;

use crate::*;
use soroban_sdk::{
    testutils::{
        storage::Temporary as _, Address as _, AuthorizedFunction, AuthorizedInvocation,
        EnvTestConfig, Events as _, Ledger as _, MockAuth, MockAuthInvoke, MuxedAddress as _,
    },
    Bytes, Event as _, IntoVal, MuxedAddress, Symbol, Val,
};

const T0: u64 = 1_800_000_000;
const DAY: u64 = 86_400;
const KEY_VERSION: u32 = 1;

/// A valid G2 point for tests only, derived in the test itself. Not a real
/// lookup key.
fn test_lookup_key(env: &Env) -> BytesN<192> {
    env.crypto()
        .bls12_381()
        .hash_to_g2(
            &Bytes::from_slice(env, b"mergen contract tests"),
            &Bytes::from_slice(env, b"MERGEN-TEST-ONLY-G2"),
        )
        .to_bytes()
}

fn new_env() -> Env {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.ledger().set_timestamp(T0);
    env
}

fn deploy(env: &Env, admin: Option<Address>) -> Address {
    env.register(Directory, (admin, test_lookup_key(env), KEY_VERSION))
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

/// A classic (G) account address.
fn g_account(env: &Env) -> Address {
    MuxedAddress::generate(env).address()
}

struct Ctx {
    env: Env,
    dir: Address,
    attester: Address,
    owner: Address,
}

impl Ctx {
    fn new() -> Self {
        let env = new_env();
        let dir = deploy(&env, None);
        let attester = Address::generate(&env);
        let owner = g_account(&env);
        Ctx {
            env,
            dir,
            attester,
            owner,
        }
    }

    fn client(&self) -> DirectoryClient<'_> {
        DirectoryClient::new(&self.env, &self.dir)
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    fn set_time(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }

    /// Register with every authorization mocked; `issued_at` = now.
    fn register(
        &self,
        attester: &Address,
        ident: &BytesN<32>,
        owner: &Address,
        ttl: u64,
    ) -> Record {
        self.client().mock_all_auths().register(
            attester,
            ident,
            owner,
            &None,
            &true,
            &(self.now() + ttl),
            &self.now(),
        )
    }

    /// Register for one recipient (an owner, and a customer inside its account)
    /// for 180 days, and return what the contract says.
    fn link(
        &self,
        ident: &BytesN<32>,
        owner: &Address,
        muxed_id: Option<u64>,
    ) -> Result<Record, Error> {
        match self.client().mock_all_auths().try_register(
            &self.attester,
            ident,
            owner,
            &muxed_id,
            &true,
            &(self.now() + MAX_VALIDITY_SECS),
            &self.now(),
        ) {
            Ok(Ok(r)) => Ok(r),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    fn revoke(&self, ident: &BytesN<32>, caller: &Address) -> Result<(), Error> {
        match self
            .client()
            .mock_all_auths()
            .try_revoke(caller, &self.attester, ident)
        {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    fn hold(&self, ident: &BytesN<32>) -> Option<Hold> {
        self.client().hold(ident, &self.attester)
    }

    fn try_register_at(
        &self,
        ident: &BytesN<32>,
        expires_at: u64,
        issued_at: u64,
    ) -> Result<Record, Error> {
        match self.client().mock_all_auths().try_register(
            &self.attester,
            ident,
            &self.owner,
            &None,
            &true,
            &expires_at,
            &issued_at,
        ) {
            Ok(Ok(r)) => Ok(r),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    fn resolve(
        &self,
        ident: &BytesN<32>,
        attesters: &[&Address],
        max_age: u64,
    ) -> Result<Resolved, Error> {
        let mut list = Vec::new(&self.env);
        for a in attesters {
            list.push_back((*a).clone());
        }
        match self.client().try_resolve(ident, &list, &max_age) {
            Ok(Ok(r)) => Ok(r),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }
}

// ---------------------------------------------------------------- constructor

#[test]
fn constructor_publishes_lookup_key_and_version() {
    let c = Ctx::new();
    assert_eq!(c.client().lookup_key(), test_lookup_key(&c.env));
    assert_eq!(c.client().key_version(), KEY_VERSION);
}

#[test]
#[should_panic(expected = "Error(Contract, #109)")]
fn constructor_rejects_a_point_off_the_curve() {
    let env = new_env();
    env.register(
        Directory,
        (None::<Address>, BytesN::from_array(&env, &[1u8; 192]), 1u32),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #109)")]
fn constructor_rejects_the_point_at_infinity() {
    let env = new_env();
    let mut inf = [0u8; 192];
    inf[0] = 0x40;
    env.register(
        Directory,
        (None::<Address>, BytesN::from_array(&env, &inf), 1u32),
    );
}

/// The lookup service's published test key (packages/core/src/test-key.ts), in the
/// uncompressed form the constructor takes. scripts/chain-deploy.mjs passes these bytes.
const PUBLISHED_TEST_KEY_HEX: &str = "1631cd0775ef14c412eaefd45e2c575102bed12995041cabeaacfca07186fdd14544948a8f2680289be3323f11f4952017a0dda55f114d004525810dcdc248d5ab80effad9b192d0209866dabd0709abbd546c1947f3c90f6a9c8d4e620c151c13ae6147a7116bebe381e6d286ff0c5694c00df62b47a99e2f96d670a56367a9e31ab5b35b8a131b107e99c40086fe8e05dec0bbb2956e773fb1c540a1a9f42e7a85fb2b8f697ec9e2e07faf1b8ca7ed0dbe4774b6786dcbe22de1ec920ddd48";

#[test]
fn constructor_accepts_the_published_test_key() {
    let env = new_env();
    let mut key = [0u8; 192];
    for (i, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&PUBLISHED_TEST_KEY_HEX[2 * i..2 * i + 2], 16).unwrap();
    }
    let key = BytesN::from_array(&env, &key);
    let dir = env.register(Directory, (None::<Address>, key.clone(), 0u32));
    let client = DirectoryClient::new(&env, &dir);
    assert_eq!(client.lookup_key(), key);
    assert_eq!(client.key_version(), 0);
}

// ---------------------------------------------------------------- register

#[test]
fn register_requires_both_authorizations() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let exp = c.now() + DAY;
    c.client().mock_all_auths().register(
        &c.attester,
        &i,
        &c.owner,
        &Some(7),
        &true,
        &exp,
        &c.now(),
    );
    let args: Vec<Val> = (
        c.attester.clone(),
        i.clone(),
        c.owner.clone(),
        Some(7u64),
        true,
        exp,
        c.now(),
    )
        .into_val(&c.env);
    let invocation = AuthorizedInvocation {
        function: AuthorizedFunction::Contract((
            c.dir.clone(),
            Symbol::new(&c.env, "register"),
            args,
        )),
        sub_invocations: std::vec![],
    };
    assert_eq!(
        c.env.auths(),
        std::vec![
            (c.attester.clone(), invocation.clone()),
            (c.owner.clone(), invocation),
        ]
    );
}

fn register_invoke<'a>(dir: &'a Address, args: &Vec<Val>) -> MockAuthInvoke<'a> {
    MockAuthInvoke {
        contract: dir,
        fn_name: "register",
        args: args.clone(),
        sub_invokes: &[],
    }
}

#[test]
fn register_fails_without_the_owner() {
    let env = new_env();
    let dir = deploy(&env, None);
    let attester = Address::generate(&env);
    let owner = Address::generate(&env);
    let i = id(&env, 1);
    let exp = T0 + DAY;
    let args: Vec<Val> = (
        attester.clone(),
        i.clone(),
        owner.clone(),
        None::<u64>,
        true,
        exp,
        T0,
    )
        .into_val(&env);
    let client = DirectoryClient::new(&env, &dir);
    let r = client
        .mock_auths(&[MockAuth {
            address: &attester,
            invoke: &register_invoke(&dir, &args),
        }])
        .try_register(&attester, &i, &owner, &None, &true, &exp, &T0);
    assert!(r.is_err());
    assert_eq!(client.get(&i, &attester), None);
}

#[test]
fn register_fails_without_the_attester() {
    let env = new_env();
    let dir = deploy(&env, None);
    let attester = Address::generate(&env);
    let owner = Address::generate(&env);
    let i = id(&env, 1);
    let exp = T0 + DAY;
    let args: Vec<Val> = (
        attester.clone(),
        i.clone(),
        owner.clone(),
        None::<u64>,
        true,
        exp,
        T0,
    )
        .into_val(&env);
    let client = DirectoryClient::new(&env, &dir);
    let r = client
        .mock_auths(&[MockAuth {
            address: &owner,
            invoke: &register_invoke(&dir, &args),
        }])
        .try_register(&attester, &i, &owner, &None, &true, &exp, &T0);
    assert!(r.is_err());
    assert_eq!(client.get(&i, &attester), None);
}

#[test]
fn register_succeeds_with_exactly_the_two_signatures() {
    let env = new_env();
    let dir = deploy(&env, None);
    let attester = Address::generate(&env);
    let owner = Address::generate(&env);
    let i = id(&env, 1);
    let exp = T0 + DAY;
    let args: Vec<Val> = (
        attester.clone(),
        i.clone(),
        owner.clone(),
        None::<u64>,
        true,
        exp,
        T0,
    )
        .into_val(&env);
    let client = DirectoryClient::new(&env, &dir);
    client
        .mock_auths(&[
            MockAuth {
                address: &attester,
                invoke: &register_invoke(&dir, &args),
            },
            MockAuth {
                address: &owner,
                invoke: &register_invoke(&dir, &args),
            },
        ])
        .register(&attester, &i, &owner, &None, &true, &exp, &T0);
    assert_eq!(client.get(&i, &attester).unwrap().owner, owner);
}

#[test]
fn contract_account_can_own_a_record() {
    let c = Ctx::new();
    let contract_owner = Address::generate(&c.env);
    let i = id(&c.env, 2);
    c.register(&c.attester, &i, &contract_owner, DAY);
    assert_eq!(
        c.resolve(&i, &[&c.attester], 0).unwrap().record.owner,
        contract_owner
    );
}

#[test]
fn attester_cannot_register_itself() {
    let c = Ctx::new();
    let r = c.client().mock_all_auths().try_register(
        &c.attester,
        &id(&c.env, 1),
        &c.attester,
        &None,
        &true,
        &(T0 + DAY),
        &T0,
    );
    assert_eq!(r, Err(Ok(Error::SelfAttestation)));
}

#[test]
fn register_stamps_verified_at_and_key_version() {
    let c = Ctx::new();
    let r = c.register(&c.attester, &id(&c.env, 1), &c.owner, DAY);
    assert_eq!(r.verified_at, T0);
    assert_eq!(r.owner_since, T0);
    assert_eq!(r.key_version, KEY_VERSION);
    assert_eq!(r.expires_at, T0 + DAY);
    assert!(r.discoverable);
}

#[test]
fn register_publishes_identifier_and_addresses_only() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.dir),
        [Registered {
            identifier: i,
            attester: c.attester.clone(),
            owner: c.owner.clone(),
        }
        .to_xdr(&c.env, &c.dir)]
    );
}

#[test]
fn stale_issued_at_is_rejected() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let exp = T0 + DAY;
    assert_eq!(
        c.try_register_at(&i, exp, T0 - MAX_ISSUED_AGE_SECS - 1),
        Err(Error::StaleIssuedAt)
    );
    assert!(c.try_register_at(&i, exp, T0 - MAX_ISSUED_AGE_SECS).is_ok());
}

#[test]
fn issued_at_from_the_future_is_rejected() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let exp = T0 + DAY;
    assert_eq!(
        c.try_register_at(&i, exp, T0 + MAX_CLOCK_SKEW_SECS + 1),
        Err(Error::IssuedInFuture)
    );
    assert!(c.try_register_at(&i, exp, T0 + MAX_CLOCK_SKEW_SECS).is_ok());
}

#[test]
fn expiry_boundary() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    assert_eq!(c.try_register_at(&i, T0, T0), Err(Error::InvalidExpiry));
    assert_eq!(
        c.try_register_at(&i, T0 + MAX_VALIDITY_SECS + 1, T0),
        Err(Error::InvalidExpiry)
    );
    assert!(c.try_register_at(&i, T0 + MAX_VALIDITY_SECS, T0).is_ok());

    // Valid until the last second before expires_at, expired at expires_at.
    c.set_time(T0 + MAX_VALIDITY_SECS - 1);
    assert!(c.resolve(&i, &[&c.attester], 0).is_ok());
    c.set_time(T0 + MAX_VALIDITY_SECS);
    assert_eq!(c.resolve(&i, &[&c.attester], 0), Err(Error::Expired));
}

#[test]
fn renewal_keeps_owner_since() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, 30 * DAY);
    c.set_time(T0 + 10 * DAY);
    let r = c.register(&c.attester, &i, &c.owner, 30 * DAY);
    assert_eq!(r.owner_since, T0);
    assert_eq!(r.verified_at, T0 + 10 * DAY);
    assert_eq!(r.expires_at, T0 + 40 * DAY);
}

#[test]
fn another_customer_of_the_same_account_starts_a_new_period() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let register = |muxed_id: Option<u64>| {
        c.client().mock_all_auths().register(
            &c.attester,
            &i,
            &c.owner,
            &muxed_id,
            &true,
            &(c.now() + 30 * DAY),
            &c.now(),
        )
    };
    register(Some(1));
    c.set_time(T0 + 10 * DAY);
    // The same customer again: a renewal.
    assert_eq!(register(Some(1)).owner_since, T0);
    // Another customer of the account is another recipient, one second old, and a payer who
    // does not accept a new owner must be able to see that.
    assert_eq!(register(Some(2)).owner_since, T0 + 10 * DAY);
    c.set_time(T0 + 11 * DAY);
    assert_eq!(register(None).owner_since, T0 + 11 * DAY);
}

#[test]
fn another_owner_is_rejected_while_the_record_is_live() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    let other = g_account(&c.env);
    let r = c.client().mock_all_auths().try_register(
        &c.attester,
        &i,
        &other,
        &None,
        &true,
        &(T0 + DAY),
        &T0,
    );
    assert_eq!(r, Err(Ok(Error::RecordTaken)));
    assert_eq!(c.client().get(&i, &c.attester).unwrap().owner, c.owner);
}

#[test]
fn owner_since_restarts_for_a_new_owner_after_expiry() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.set_time(T0 + DAY);
    let other = g_account(&c.env);
    let r = c.register(&c.attester, &i, &other, DAY);
    assert_eq!(r.owner, other);
    assert_eq!(r.owner_since, T0 + DAY);
}

// ---------------------------------------------------------------- revoke

#[test]
fn owner_can_revoke_and_nothing_is_left() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.client()
        .mock_all_auths()
        .revoke(&c.owner, &c.attester, &i);
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.dir),
        [Revoked {
            identifier: i.clone(),
            attester: c.attester.clone(),
            by: c.owner.clone(),
        }
        .to_xdr(&c.env, &c.dir)]
    );
    assert_eq!(c.client().get(&i, &c.attester), None);
    assert_eq!(c.resolve(&i, &[&c.attester], 0), Err(Error::NotFound));
}

#[test]
fn attester_can_revoke() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.client()
        .mock_all_auths()
        .revoke(&c.attester, &c.attester, &i);
    assert_eq!(c.client().get(&i, &c.attester), None);
}

#[test]
fn a_stranger_cannot_revoke() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    let stranger = Address::generate(&c.env);
    let r = c
        .client()
        .mock_all_auths()
        .try_revoke(&stranger, &c.attester, &i);
    assert_eq!(r, Err(Ok(Error::NotAuthorized)));
    // Another attester is a stranger to this attester's record.
    let other_attester = Address::generate(&c.env);
    let r = c
        .client()
        .mock_all_auths()
        .try_revoke(&other_attester, &c.attester, &i);
    assert_eq!(r, Err(Ok(Error::NotAuthorized)));
    assert!(c.client().get(&i, &c.attester).is_some());
}

#[test]
fn revoke_needs_the_callers_signature() {
    let env = new_env();
    let dir = deploy(&env, None);
    let attester = Address::generate(&env);
    let owner = Address::generate(&env);
    let i = id(&env, 1);
    let client = DirectoryClient::new(&env, &dir);
    client
        .mock_all_auths()
        .register(&attester, &i, &owner, &None, &true, &(T0 + DAY), &T0);
    // No authorization mocked for the owner.
    env.mock_auths(&[]);
    assert!(client.try_revoke(&owner, &attester, &i).is_err());
    assert!(client.get(&i, &attester).is_some());
}

#[test]
fn revoking_a_missing_record_is_not_found() {
    let c = Ctx::new();
    let r = c
        .client()
        .mock_all_auths()
        .try_revoke(&c.owner, &c.attester, &id(&c.env, 9));
    assert_eq!(r, Err(Ok(Error::NotFound)));
}

#[test]
fn a_new_owner_can_register_right_after_the_owners_own_revoke() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.set_time(T0 + 60);
    c.client()
        .mock_all_auths()
        .revoke(&c.owner, &c.attester, &i);
    assert_eq!(c.client().hold(&i, &c.attester), None);
    let other = g_account(&c.env);
    let r = c.register(&c.attester, &i, &other, DAY);
    assert_eq!(r.owner, other);
    assert_eq!(r.owner_since, T0 + 60);
}

// ---------------------------------------------------------------- reservation

#[test]
fn an_attester_cannot_move_a_live_number_to_somebody_else() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let thief = g_account(&c.env);
    c.link(&i, &c.owner, None).unwrap();
    let off = T0 + 30 * DAY;
    c.set_time(off);
    assert_eq!(c.link(&i, &thief, None), Err(Error::RecordTaken));
    c.revoke(&i, &c.attester).unwrap();

    // The number is off at once, and reserved for the owner it had.
    assert_eq!(c.resolve(&i, &[&c.attester], 0), Err(Error::NotFound));
    let until = off + HOLD_SECS;
    assert_eq!(
        c.hold(&i),
        Some(Hold {
            owner: c.owner.clone(),
            muxed_id: None,
            owner_since: T0,
            until,
        })
    );
    for at in [off, off + 11, off + DAY, until - 1] {
        c.set_time(at);
        assert_eq!(c.link(&i, &thief, None), Err(Error::OnHold));
    }
    // With no record to delete, the attester cannot touch the reservation.
    assert_eq!(c.revoke(&i, &c.attester), Err(Error::NotFound));
    assert_eq!(c.hold(&i).unwrap().until, until);

    // When it ends, the number is free, and whoever takes it is a new owner.
    c.set_time(until);
    assert_eq!(c.hold(&i), None);
    assert_eq!(c.link(&i, &thief, None).unwrap().owner_since, until);
}

#[test]
fn a_reservation_is_never_longer_than_the_link_it_replaces() {
    let c = Ctx::new();
    let real_owner = g_account(&c.env);
    for (n, held_for) in [(1, 1), (2, 3_600), (3, HOLD_SECS - 1)] {
        // A link that should not have been there, found and deleted after `held_for`.
        let i = id(&c.env, n);
        let start = c.now();
        c.link(&i, &c.owner, None).unwrap();
        c.set_time(start + held_for);
        c.revoke(&i, &c.attester).unwrap();
        let until = start + 2 * held_for;
        assert_eq!(c.hold(&i).unwrap().until, until);
        c.set_time(until - 1);
        assert_eq!(c.link(&i, &real_owner, None), Err(Error::OnHold));
        c.set_time(until);
        assert_eq!(c.link(&i, &real_owner, None).unwrap().owner, real_owner);
    }
}

#[test]
fn a_link_deleted_in_the_second_it_was_made_reserves_nothing() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.link(&i, &c.owner, None).unwrap();
    c.revoke(&i, &c.attester).unwrap();
    assert_eq!(c.hold(&i), None);
    assert!(c.link(&i, &g_account(&c.env), None).is_ok());
}

#[test]
fn the_last_owner_can_come_back_and_keeps_the_date() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.link(&i, &c.owner, Some(7)).unwrap();
    c.set_time(T0 + 30 * DAY);
    c.revoke(&i, &c.attester).unwrap();
    c.set_time(T0 + 31 * DAY);
    let r = c.link(&i, &c.owner, Some(7)).unwrap();
    assert_eq!(r.owner_since, T0);
    assert_eq!(r.verified_at, T0 + 31 * DAY);
    assert!(c.resolve(&i, &[&c.attester], 0).is_ok());

    // Coming back used the reservation up, so the owner's own revoke frees the
    // number at once, even for somebody else.
    assert_eq!(c.hold(&i), None);
    c.revoke(&i, &c.owner).unwrap();
    assert!(c.link(&i, &g_account(&c.env), None).is_ok());
}

#[test]
fn a_second_delete_reserves_the_number_again() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let thief = g_account(&c.env);
    c.link(&i, &c.owner, None).unwrap();
    c.set_time(T0 + 30 * DAY);
    for _ in 0..3 {
        c.revoke(&i, &c.attester).unwrap();
        assert_eq!(c.hold(&i).unwrap().until, c.now() + HOLD_SECS);
        assert_eq!(c.link(&i, &thief, None), Err(Error::OnHold));
        // The owner is back a minute later and loses the link again after another.
        c.set_time(c.now() + 60);
        c.link(&i, &c.owner, None).unwrap();
        c.set_time(c.now() + 60);
    }
}

#[test]
fn another_customer_of_the_reserved_account_starts_a_new_period() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.link(&i, &c.owner, Some(1)).unwrap();
    c.set_time(T0 + 30 * DAY);
    c.revoke(&i, &c.attester).unwrap();
    // The account may register, as it may while its record is live. A payer can
    // see that the number now belongs to somebody else inside it.
    let r = c.link(&i, &c.owner, Some(2)).unwrap();
    assert_eq!(r.muxed_id, Some(2));
    assert_eq!(r.owner_since, T0 + 30 * DAY);
}

#[test]
fn only_the_owner_can_end_a_reservation_early() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let other = g_account(&c.env);
    c.link(&i, &c.owner, None).unwrap();
    c.set_time(T0 + 30 * DAY);
    c.revoke(&i, &c.attester).unwrap();
    for caller in [&other, &c.attester, &Address::generate(&c.env)] {
        assert_eq!(c.revoke(&i, caller), Err(Error::NotFound));
    }
    // Naming the owner is not enough: the owner has to sign.
    c.env.mock_auths(&[]);
    assert!(c
        .client()
        .try_revoke(&c.owner, &c.attester, &i)
        .is_err_and(|e| e.is_err()));
    assert_eq!(c.link(&i, &other, None), Err(Error::OnHold));

    c.revoke(&i, &c.owner).unwrap();
    assert_eq!(
        c.env.events().all().filter_by_contract(&c.dir),
        [Revoked {
            identifier: i.clone(),
            attester: c.attester.clone(),
            by: c.owner.clone(),
        }
        .to_xdr(&c.env, &c.dir)]
    );
    assert_eq!(c.hold(&i), None);
    assert_eq!(c.revoke(&i, &c.owner), Err(Error::NotFound));
    assert_eq!(c.link(&i, &other, None).unwrap().owner, other);
}

#[test]
fn an_ended_reservation_gives_nothing_back() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.link(&i, &c.owner, None).unwrap();
    c.set_time(T0 + 30 * DAY);
    c.revoke(&i, &c.attester).unwrap();
    let end = T0 + 30 * DAY + HOLD_SECS;
    c.set_time(end);
    assert_eq!(c.revoke(&i, &c.owner), Err(Error::NotFound));
    assert_eq!(c.link(&i, &c.owner, None).unwrap().owner_since, end);
    // The old reservation is still stored, and means nothing to the new link.
    assert_eq!(c.hold(&i), None);
    c.revoke(&i, &c.owner).unwrap();
    assert!(c.link(&i, &g_account(&c.env), None).is_ok());
}

#[test]
fn a_reservation_counts_for_one_attester_only() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.link(&i, &c.owner, None).unwrap();
    c.set_time(T0 + DAY);
    c.revoke(&i, &c.attester).unwrap();
    let other_attester = Address::generate(&c.env);
    let other = g_account(&c.env);
    assert_eq!(c.client().hold(&i, &other_attester), None);
    assert_eq!(c.register(&other_attester, &i, &other, DAY).owner, other);
}

#[test]
fn deleting_an_ended_record_reserves_nothing() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.set_time(T0 + DAY);
    c.revoke(&i, &c.attester).unwrap();
    assert_eq!(c.hold(&i), None);
    assert!(c.link(&i, &g_account(&c.env), None).is_ok());
}

#[test]
fn a_reservation_is_stored_for_longer_than_it_counts() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let key = DataKey::Held(i.clone(), c.attester.clone());
    c.link(&i, &c.owner, None).unwrap();
    c.set_time(T0 + 30 * DAY);
    c.revoke(&i, &c.attester).unwrap();
    let ledgers = c
        .env
        .as_contract(&c.dir, || c.env.storage().temporary().get_ttl(&key));
    // Seven days fit even if a ledger closes every 1.25 seconds instead of every 5.
    assert!(u64::from(ledgers) * 5 >= 4 * HOLD_SECS);

    // The last second of the seven days, at that pace.
    c.client().keepalive();
    c.env
        .ledger()
        .set_sequence_number(u32::try_from(HOLD_SECS * 4 / 5).unwrap());
    c.set_time(T0 + 30 * DAY + HOLD_SECS - 1);
    assert_eq!(c.link(&i, &g_account(&c.env), None), Err(Error::OnHold));
}

// ---------------------------------------------------------------- resolve

#[test]
fn unknown_identifier_is_not_found() {
    let c = Ctx::new();
    assert_eq!(
        c.resolve(&id(&c.env, 5), &[&c.attester], 0),
        Err(Error::NotFound)
    );
}

#[test]
fn unlisted_attester_is_invisible() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let listed = Address::generate(&c.env);
    c.register(&c.attester, &i, &c.owner, DAY);
    assert_eq!(c.resolve(&i, &[&listed], 0), Err(Error::NotFound));
    assert_eq!(
        c.resolve(&i, &[&listed, &c.attester], 0).unwrap().attester,
        c.attester
    );
}

#[test]
fn attester_list_must_hold_one_to_eight() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    assert_eq!(c.resolve(&i, &[], 0), Err(Error::BadAttesterList));
    let many: std::vec::Vec<Address> = (0..9).map(|_| Address::generate(&c.env)).collect();
    let refs: std::vec::Vec<&Address> = many.iter().collect();
    assert_eq!(c.resolve(&i, &refs, 0), Err(Error::BadAttesterList));
    assert_eq!(c.resolve(&i, &refs[..8], 0), Err(Error::NotFound));
}

#[test]
fn listed_attesters_that_disagree_are_a_conflict() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let b = Address::generate(&c.env);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.register(&b, &i, &g_account(&c.env), DAY);
    assert_eq!(c.resolve(&i, &[&c.attester, &b], 0), Err(Error::Conflict));
    // Each one alone still resolves.
    assert!(c.resolve(&i, &[&c.attester], 0).is_ok());
    assert!(c.resolve(&i, &[&b], 0).is_ok());
}

#[test]
fn a_different_muxed_id_is_a_conflict() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let b = Address::generate(&c.env);
    let exp = T0 + DAY;
    c.client()
        .mock_all_auths()
        .register(&c.attester, &i, &c.owner, &Some(1), &true, &exp, &T0);
    c.client()
        .mock_all_auths()
        .register(&b, &i, &c.owner, &Some(2), &true, &exp, &T0);
    assert_eq!(c.resolve(&i, &[&c.attester, &b], 0), Err(Error::Conflict));
}

#[test]
fn listed_attesters_that_agree_return_the_first() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let b = Address::generate(&c.env);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.register(&b, &i, &c.owner, DAY);
    let r = c.resolve(&i, &[&b, &c.attester], 0).unwrap();
    assert_eq!(r.attester, b);
    assert_eq!(r.record.owner, c.owner);
}

#[test]
fn an_expired_record_does_not_cause_a_conflict() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let b = Address::generate(&c.env);
    c.register(&c.attester, &i, &g_account(&c.env), DAY);
    c.register(&b, &i, &c.owner, 3 * DAY);
    c.set_time(T0 + 2 * DAY);
    let r = c.resolve(&i, &[&c.attester, &b], 0).unwrap();
    assert_eq!(r.attester, b);
    assert_eq!(r.record.owner, c.owner);
}

#[test]
fn max_age_limits_how_old_a_record_may_be() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, 30 * DAY);
    c.set_time(T0 + 10 * DAY);
    assert_eq!(
        c.resolve(&i, &[&c.attester], 10 * DAY - 1),
        Err(Error::Expired)
    );
    assert!(c.resolve(&i, &[&c.attester], 10 * DAY).is_ok());
    assert!(c.resolve(&i, &[&c.attester], 0).is_ok());
    // A renewal refreshes verified_at.
    c.register(&c.attester, &i, &c.owner, 30 * DAY);
    assert!(c.resolve(&i, &[&c.attester], 1).is_ok());
}

#[test]
fn get_returns_the_raw_record_even_when_expired() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.set_time(T0 + 2 * DAY);
    assert_eq!(c.resolve(&i, &[&c.attester], 0), Err(Error::Expired));
    assert_eq!(c.client().get(&i, &c.attester).unwrap().owner, c.owner);
}

// ---------------------------------------------------------------- upkeep

#[test]
fn extend_works_for_live_records_only() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    assert_eq!(
        c.client().try_extend(&c.attester, &i),
        Err(Ok(Error::NotFound))
    );
    c.register(&c.attester, &i, &c.owner, DAY);
    c.client().extend(&c.attester, &i);
    c.set_time(T0 + DAY);
    assert_eq!(
        c.client().try_extend(&c.attester, &i),
        Err(Ok(Error::Expired))
    );
    c.client().keepalive();
}

#[test]
fn upgrade_without_an_admin_fails() {
    let c = Ctx::new();
    let r = c
        .client()
        .mock_all_auths()
        .try_upgrade(&BytesN::from_array(&c.env, &[0u8; 32]));
    assert_eq!(r, Err(Ok(Error::NoAdmin)));
}

#[test]
fn upgrade_needs_the_admins_signature() {
    let env = new_env();
    let admin = Address::generate(&env);
    let dir = deploy(&env, Some(admin));
    let client = DirectoryClient::new(&env, &dir);
    assert!(client
        .try_upgrade(&BytesN::from_array(&env, &[0u8; 32]))
        .is_err());
}

// ---------------------------------------------------------------- random walk

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Free,
    Linked,
    Reserved,
}

/// The rules for one number, written down a second time as plain values: what
/// happened last, to whom, since when, and when that link or reservation ends.
#[derive(Clone, Copy)]
struct Rules {
    phase: Phase,
    who: usize,
    mux: Option<u64>,
    since: u64,
    ends: u64,
}

impl Rules {
    /// The `owner_since` the new record must carry, or why there is none.
    fn register(&mut self, who: usize, mux: Option<u64>, t: u64, ends: u64) -> Result<u64, Error> {
        let running = t < self.ends;
        match self.phase {
            Phase::Linked if running && who != self.who => return Err(Error::RecordTaken),
            Phase::Reserved if running && who != self.who => return Err(Error::OnHold),
            _ => {}
        }
        // A link that ran out still knows its date. A reservation that ran out does not.
        let dated = self.phase == Phase::Linked || (self.phase == Phase::Reserved && running);
        let since = if dated && (who, mux) == (self.who, self.mux) {
            self.since
        } else {
            t
        };
        *self = Rules {
            phase: Phase::Linked,
            who,
            mux,
            since,
            ends,
        };
        Ok(since)
    }

    /// `by` is one of the owners, or the attester when it is none.
    fn revoke(&mut self, by: Option<usize>, t: u64) -> Result<(), Error> {
        let running = t < self.ends;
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

#[test]
fn a_thousand_random_steps_follow_the_rules() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    let owners = [g_account(&c.env), Address::generate(&c.env)];
    let mut rules = Rules {
        phase: Phase::Free,
        who: 0,
        mux: None,
        since: 0,
        ends: 0,
    };
    // xorshift: the same walk every time.
    let mut seed = 0x2545_f491_4f6c_dd1d_u64;
    let mut roll = |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % n) as usize
    };
    let (mut refused_live, mut refused_reserved, mut came_back) = (0, 0, 0);
    for _ in 0..1_000 {
        let t = c.now() + [0, 60, 3_600, DAY, 3 * DAY, 8 * DAY][roll(6)];
        c.set_time(t);
        if roll(2) == 0 {
            let (who, mux) = (roll(2), [None, None, Some(1)][roll(3)]);
            let ends = t + [60, 30 * DAY, 180 * DAY][roll(3)];
            let before = rules.phase;
            let expected = rules.register(who, mux, t, ends);
            let result = c.client().mock_all_auths().try_register(
                &c.attester,
                &i,
                &owners[who],
                &mux,
                &true,
                &ends,
                &t,
            );
            match expected {
                Ok(since) => {
                    let r = result.unwrap().unwrap();
                    assert_eq!((r.owner_since, r.verified_at), (since, t));
                    came_back += u32::from(before == Phase::Reserved && since < t);
                }
                Err(e) => {
                    assert_eq!(result, Err(Ok(e)));
                    refused_live += u32::from(e == Error::RecordTaken);
                    refused_reserved += u32::from(e == Error::OnHold);
                }
            }
        } else {
            let by = [None, None, Some(0), Some(1)][roll(4)];
            let caller = by.map_or(&c.attester, |who| &owners[who]);
            assert_eq!(c.revoke(&i, caller), rules.revoke(by, t));
        }
        // What a reader sees follows from the same state.
        let running = t < rules.ends;
        assert_eq!(
            c.resolve(&i, &[&c.attester], 0).is_ok(),
            rules.phase == Phase::Linked && running
        );
        assert_eq!(
            c.hold(&i).is_some(),
            rules.phase == Phase::Reserved && running
        );
    }
    // The walk met every one of these rules at least ten times.
    let met = [refused_live, refused_reserved, came_back];
    assert!(met.iter().all(|&n| n >= 10), "{met:?}");
}
