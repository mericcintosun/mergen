extern crate std;

use crate::*;
use mergen_directory::{Directory, DirectoryClient as RealDirectory};
use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig, Ledger as _},
    token::StellarAssetClient,
    Bytes, ConversionError, InvokeError,
};

const T0: u64 = 1_800_000_000;
const DAY: u64 = 86_400;

struct Ctx {
    env: Env,
    dir: Address,
    gift: Address,
    token: Address,
    attester: Address,
}

impl Ctx {
    /// A gift of 1 unit, and money for two of them.
    fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(T0);
        let text = |s: &str| Bytes::from_slice(&env, s.as_bytes());
        let bls = env.crypto().bls12_381();
        let key = bls.hash_to_g2(&text("one-per-number tests"), &text("MERGEN-TEST-ONLY-G2"));
        let dir = env.register(Directory, (None::<Address>, key.to_bytes(), 1u32));
        let attester = Address::generate(&env);
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let terms = (dir.clone(), attester.clone(), token.clone(), 1i128);
        let gift = env.register(OnePerNumber, terms);
        StellarAssetClient::new(&env, &token)
            .mock_all_auths()
            .mint(&gift, &2);
        Ctx {
            env,
            dir,
            gift,
            token,
            attester,
        }
    }

    fn number(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }

    fn link(&self, attester: &Address, n: u8, owner: &Address) {
        let now = self.env.ledger().timestamp();
        RealDirectory::new(&self.env, &self.dir)
            .mock_all_auths()
            .register(
                attester,
                &self.number(n),
                owner,
                &None,
                &true,
                &(now + DAY),
                &now,
            );
    }

    fn claim(
        &self,
        who: &Address,
        n: u8,
    ) -> Result<Result<(), ConversionError>, Result<Error, InvokeError>> {
        OnePerNumberClient::new(&self.env, &self.gift)
            .mock_all_auths()
            .try_claim(who, &self.number(n))
    }

    fn balance(&self, of: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(of)
    }
}

#[test]
fn one_gift_per_number_from_any_wallet() {
    let c = Ctx::new();
    let [ana, other_wallet] = [0; 2].map(|_| Address::generate(&c.env));
    c.link(&c.attester, 1, &ana);
    assert_eq!(c.claim(&ana, 1), Ok(Ok(())));
    assert_eq!(c.claim(&ana, 1), Err(Ok(Error::AlreadyClaimed)));
    // The same number in a new wallet is still the same number.
    let dir = RealDirectory::new(&c.env, &c.dir);
    dir.mock_all_auths()
        .move_to(&c.attester, &c.number(1), &other_wallet, &None);
    let again = c.claim(&other_wallet, 1);
    assert_eq!(again, Err(Ok(Error::AlreadyClaimed)));
    assert_eq!((c.balance(&ana), c.balance(&other_wallet)), (1, 0));
}

#[test]
fn a_number_is_claimed_by_the_wallet_it_leads_to() {
    let c = Ctx::new();
    let [ana, stranger] = [0; 2].map(|_| Address::generate(&c.env));
    c.link(&c.attester, 1, &ana);
    assert_eq!(c.claim(&stranger, 1), Err(Ok(Error::NotYours)));
    // Nobody has linked this one: the directory says so, with its own code.
    assert_eq!(c.claim(&ana, 2), Err(Err(InvokeError::Contract(100))));
    // A wallet that vouches for itself does not count.
    let friend = Address::generate(&c.env);
    c.link(&friend, 3, &stranger);
    assert_eq!(c.claim(&stranger, 3), Err(Err(InvokeError::Contract(100))));
    assert_eq!(c.balance(&stranger), 0);
}

#[test]
fn a_claim_needs_the_persons_signature() {
    let c = Ctx::new();
    let ana = Address::generate(&c.env);
    c.link(&c.attester, 1, &ana);
    c.env.set_auths(&[]);
    let r = OnePerNumberClient::new(&c.env, &c.gift).try_claim(&ana, &c.number(1));
    assert!(r.is_err());
    assert_eq!(c.balance(&ana), 0);
}

#[test]
fn an_empty_till_does_not_use_the_claim_up() {
    let c = Ctx::new();
    for n in 1..=3 {
        c.link(&c.attester, n, &Address::generate(&c.env));
    }
    let owner = |n| {
        let dir = RealDirectory::new(&c.env, &c.dir);
        dir.get(&c.number(n), &c.attester).unwrap().owner
    };
    assert!(c.claim(&owner(1), 1).is_ok());
    assert!(c.claim(&owner(2), 2).is_ok());
    assert_eq!(c.claim(&owner(3), 3), Err(Err(InvokeError::Contract(10))));
    StellarAssetClient::new(&c.env, &c.token)
        .mock_all_auths()
        .mint(&c.gift, &1);
    assert_eq!(c.claim(&owner(3), 3), Ok(Ok(())));
}
