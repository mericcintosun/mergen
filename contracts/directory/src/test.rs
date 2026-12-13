extern crate std;

use crate::*;
use soroban_sdk::{
    testutils::{
        Address as _, AuthorizedFunction, AuthorizedInvocation, EnvTestConfig, Events as _,
        Ledger as _, MockAuth, MockAuthInvoke, MuxedAddress as _,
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
fn a_new_owner_can_register_right_after_a_revoke() {
    let c = Ctx::new();
    let i = id(&c.env, 1);
    c.register(&c.attester, &i, &c.owner, DAY);
    c.set_time(T0 + 60);
    c.client()
        .mock_all_auths()
        .revoke(&c.attester, &c.attester, &i);
    let other = g_account(&c.env);
    let r = c.register(&c.attester, &i, &other, DAY);
    assert_eq!(r.owner, other);
    assert_eq!(r.owner_since, T0 + 60);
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
