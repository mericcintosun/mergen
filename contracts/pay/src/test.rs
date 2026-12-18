extern crate std;

use crate::test_rate::FakeFeed;
use crate::*;
use mergen_directory::{Directory, DirectoryClient as DirClient};
use mergen_testkit::{lookup_key, DAY, T0};
use soroban_sdk::{
    testutils::{
        Address as _, AuthorizedFunction, AuthorizedInvocation, EnvTestConfig, Events as _,
        Ledger as _, MuxedAddress as _,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Event as _, IntoVal, InvokeError, Symbol, Val,
};

pub const START: i128 = 10_000_000_000; // 1,000 units of a token with 7 decimals
const AMOUNT: i128 = 100_000_000; // 10 units

pub struct Ctx {
    pub env: Env,
    dir: Address,
    pay: Address,
    pub xlm: Address,
    pub dollar: Address,
    pub feed: Address,
    attester: Address,
    owner: Address,
    payer: Address,
    ident: BytesN<32>,
}

impl Ctx {
    /// Directory, two tokens, a price feed, the pay contract, a payer with some
    /// of each token and one record registered at T0 for 30 days. Every
    /// authorization is mocked here; test_signed.rs has the same calls with real
    /// signatures.
    pub fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(T0);

        let dir = env.register(Directory, (None::<Address>, lookup_key(&env), 1u32));

        let payer = Address::generate(&env);
        let (xlm, dollar) = (new_token(&env, &payer), new_token(&env, &payer));
        let feed = env.register(FakeFeed, ());
        let tokens = vec![&env, priced(&xlm, "XLM"), dollar_token(&dollar)];
        let pay = env.register(Pay, (dir.clone(), tokens, Some(feed.clone())));

        let attester = Address::generate(&env);
        let owner = Address::generate(&env);

        let ident = BytesN::from_array(&env, &[3u8; 32]);
        let c = Ctx {
            env,
            dir,
            pay,
            xlm,
            dollar,
            feed,
            attester,
            owner,
            payer,
            ident,
        };
        c.register(&c.owner, None);
        c
    }

    pub fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    pub fn set_time(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }

    fn dir(&self) -> DirClient<'_> {
        DirClient::new(&self.env, &self.dir)
    }

    pub fn client(&self) -> PayClient<'_> {
        PayClient::new(&self.env, &self.pay)
    }

    fn balance(&self, token: &Address, of: &Address) -> i128 {
        TokenClient::new(&self.env, token).balance(of)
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

    fn revoke(&self, caller: &Address) {
        self.dir()
            .mock_all_auths()
            .revoke(caller, &self.attester, &self.ident);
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
            &None,
            &None,
        ) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    fn try_pay(&self, to: &MuxedAddress, accept_new: bool) -> Result<(), Error> {
        self.try_pay_full(&self.xlm, AMOUNT, to, accept_new, &self.attesters(), 0)
    }

    /// Pays the record's owner in XLM, with a note.
    fn try_pay_with_note(&self, note: &str) -> Result<(), Error> {
        match self.client().mock_all_auths().try_pay(
            &self.payer,
            &self.ident,
            &self.attesters(),
            &0,
            &self.xlm,
            &AMOUNT,
            self.to_owner(),
            &true,
            &Some(String::from_str(&self.env, note)),
            &None,
        ) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    /// Pays the record's owner and says what it should be worth.
    pub fn try_pay_worth(&self, token: &Address, amount: i128, worth: Worth) -> Result<(), Error> {
        match self.client().mock_all_auths().try_pay(
            &self.payer,
            &self.ident,
            &self.attesters(),
            &0,
            token,
            &amount,
            self.to_owner(),
            &true,
            &None,
            &Some(worth),
        ) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    fn to_owner(&self) -> MuxedAddress {
        self.owner.clone().into()
    }

    pub fn assert_nothing_moved(&self) {
        for token in [&self.xlm, &self.dollar] {
            assert_eq!(self.balance(token, &self.payer), START);
            assert_eq!(self.balance(token, &self.owner), 0);
            assert_eq!(self.balance(token, &self.pay), 0);
        }
    }
}

/// A token the feed has a price for.
pub fn priced(address: &Address, symbol: &str) -> Token {
    Token {
        address: address.clone(),
        symbol: Some(Symbol::new(address.env(), symbol)),
    }
}

/// A token that counts as a dollar.
pub fn dollar_token(address: &Address) -> Token {
    Token {
        address: address.clone(),
        symbol: None,
    }
}

/// A Stellar Asset Contract for a new asset, with `START` of it for `holder`.
fn new_token(env: &Env, holder: &Address) -> Address {
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(env))
        .address();
    StellarAssetClient::new(env, &token)
        .mock_all_auths()
        .mint(holder, &START);
    token
}

// ---------------------------------------------------------------- happy path

#[test]
fn pays_the_record_owner_directly_in_each_token() {
    for (paid, untouched) in [(0, 1), (1, 0)] {
        let c = Ctx::new();
        let tokens = [&c.xlm, &c.dollar];
        let (token, other) = (tokens[paid], tokens[untouched]);
        c.set_time(T0 + 8 * DAY);
        c.try_pay_full(token, AMOUNT, &c.to_owner(), false, &c.attesters(), 0)
            .unwrap();
        assert_eq!(
            c.env.events().all().filter_by_contract(&c.pay),
            [Paid {
                identifier: c.ident.clone(),
                from: c.payer.clone(),
                to: c.owner.clone(),
                attester: c.attester.clone(),
                token: token.clone(),
                amount: AMOUNT,
                mark: c.dir().get(&c.ident, &c.attester).unwrap().mark,
            }
            .to_xdr(&c.env, &c.pay)]
        );
        assert_eq!(c.balance(token, &c.payer), START - AMOUNT);
        assert_eq!(c.balance(token, &c.owner), AMOUNT);
        // The pay contract never holds a balance.
        assert_eq!(c.balance(token, &c.pay), 0);
        assert_eq!(c.balance(other, &c.payer), START);
        assert_eq!(c.balance(other, &c.owner), 0);
    }
}

#[test]
fn the_payer_signs_one_entry_that_covers_the_nested_transfer() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let to = c.to_owner();
    let attesters = c.attesters();
    let note = Some(String::from_str(&c.env, "Lunch"));
    c.client().mock_all_auths().pay(
        &c.payer, &c.ident, &attesters, &0, &c.xlm, &AMOUNT, &to, &false, &note, &None,
    );
    let pay_args: Vec<Val> = (
        c.payer.clone(),
        c.ident.clone(),
        attesters,
        0u64,
        c.xlm.clone(),
        AMOUNT,
        to.clone(),
        false,
        note,
        None::<Worth>,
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
                        c.xlm.clone(),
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
        &c.xlm,
        &AMOUNT,
        c.to_owner(),
        &false,
        &None,
        &None,
    );
    assert!(r.is_err());
    c.assert_nothing_moved();
}

// ---------------------------------------------------------------- token check

#[test]
fn a_token_outside_the_list_is_rejected() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let fake = new_token(&c.env, &c.payer);
    let r = c.try_pay_full(&fake, AMOUNT, &c.to_owner(), false, &c.attesters(), 0);
    assert_eq!(r, Err(Error::WrongToken));
    assert_eq!(c.balance(&fake, &c.payer), START);
    assert_eq!(c.balance(&fake, &c.owner), 0);
    c.assert_nothing_moved();
}

#[test]
fn zero_or_negative_amounts_are_rejected() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    for amount in [0, -1, i128::MIN] {
        let r = c.try_pay_full(&c.xlm, amount, &c.to_owner(), false, &c.attesters(), 0);
        assert_eq!(r, Err(Error::InvalidAmount));
    }
    c.assert_nothing_moved();
}

#[test]
fn more_than_the_payer_has_comes_back_with_the_tokens_own_error() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let r = c.client().mock_all_auths().try_pay(
        &c.payer,
        &c.ident,
        &c.attesters(),
        &0,
        &c.xlm,
        &(START + 1),
        c.to_owner(),
        &false,
        &None,
        &None,
    );
    assert_eq!(r, Err(Err(InvokeError::Contract(10))));
    c.assert_nothing_moved();
}

// ---------------------------------------------------------------- note

#[test]
fn a_note_may_be_64_bytes_long() {
    // Bytes, not letters: an accented letter takes two.
    for note in ["", "Lunch", &"a".repeat(64), &"é".repeat(32)] {
        let c = Ctx::new();
        assert_eq!(c.try_pay_with_note(note), Ok(()));
        assert_eq!(c.balance(&c.xlm, &c.owner), AMOUNT);
    }
    for note in ["a".repeat(65), "é".repeat(33)] {
        let c = Ctx::new();
        assert_eq!(c.try_pay_with_note(&note), Err(Error::NoteTooLong));
        c.assert_nothing_moved();
    }
}

// ---------------------------------------------------------------- record re-check

#[test]
fn a_revoke_between_confirm_and_pay_makes_the_payment_fail() {
    for by_owner in [true, false] {
        let c = Ctx::new();
        c.set_time(T0 + 8 * DAY);
        // The payer has confirmed `to` from an earlier lookup; then the record goes.
        let to = c.to_owner();
        c.revoke(if by_owner { &c.owner } else { &c.attester });
        assert_eq!(c.try_pay(&to, true), Err(Error::NotFound));
        c.assert_nothing_moved();
    }
}

#[test]
fn a_record_moved_to_someone_else_makes_the_payment_fail() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let to = c.to_owner();
    c.revoke(&c.owner);
    let newcomer = Address::generate(&c.env);
    c.register(&newcomer, None);
    // Even with accept_new, the confirmed recipient no longer matches.
    assert_eq!(c.try_pay(&to, true), Err(Error::RecipientMismatch));
    assert_eq!(c.balance(&c.xlm, &newcomer), 0);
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
    c.revoke(&c.owner);
    c.register(&c.owner, Some(42));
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
    assert_eq!(c.balance(&c.xlm, &c.owner), AMOUNT);
}

#[test]
fn directory_outcomes_pass_through() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    // max_age: the record was verified 8 days ago.
    let r = c.try_pay_full(
        &c.xlm,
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
    let r = c.try_pay_full(&c.xlm, AMOUNT, &c.to_owner(), true, &both, 0);
    assert_eq!(r, Err(Error::Conflict));
    // An empty attester list.
    let r = c.try_pay_full(&c.xlm, AMOUNT, &c.to_owner(), false, &Vec::new(&c.env), 0);
    assert_eq!(r, Err(Error::BadAttesterList));
    // Past expires_at.
    c.set_time(T0 + 30 * DAY);
    assert_eq!(c.try_pay(&c.to_owner(), false), Err(Error::Expired));
    c.assert_nothing_moved();
}

#[test]
fn after_a_move_only_the_new_wallet_can_be_paid() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    let old = c.to_owner();
    let new = Address::generate(&c.env);
    c.dir()
        .mock_all_auths()
        .move_to(&c.attester, &c.ident, &new, &None);
    // Approved for the old wallet, sent after the move.
    assert_eq!(c.try_pay(&old, true), Err(Error::RecipientMismatch));
    // The wallet is new behind this number, and the payer is told so.
    let to = new.clone().into();
    assert_eq!(c.try_pay(&to, false), Err(Error::NewOwnerNotAccepted));
    c.assert_nothing_moved();
    c.try_pay(&to, true).unwrap();
    assert_eq!(c.balance(&c.xlm, &new), AMOUNT);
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
    assert_eq!(c.balance(&c.xlm, &c.owner), AMOUNT);
}

#[test]
fn seven_days_exactly_is_no_longer_new() {
    let c = Ctx::new();
    c.set_time(T0 + NEW_OWNER_SECS);
    c.try_pay(&c.to_owner(), false).unwrap();
    assert_eq!(c.balance(&c.xlm, &c.owner), AMOUNT);
}

#[test]
fn a_renewal_does_not_make_the_owner_new_again() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    c.register(&c.owner, None);
    c.try_pay(&c.to_owner(), false).unwrap();
}

#[test]
fn an_owner_back_after_the_link_ran_out_is_new_again() {
    // Nobody could see who had the number in between.
    let c = Ctx::new();
    c.set_time(T0 + 30 * DAY);
    assert_eq!(c.try_pay(&c.to_owner(), false), Err(Error::Expired));
    c.register(&c.owner, None);
    assert_eq!(
        c.try_pay(&c.to_owner(), false),
        Err(Error::NewOwnerNotAccepted)
    );
    c.assert_nothing_moved();
    c.set_time(c.now() + NEW_OWNER_SECS);
    c.try_pay(&c.to_owner(), false).unwrap();
}

#[test]
fn an_owner_back_after_the_attesters_revoke_is_not_new() {
    let c = Ctx::new();
    c.set_time(T0 + 8 * DAY);
    c.revoke(&c.attester);
    assert_eq!(c.try_pay(&c.to_owner(), false), Err(Error::NotFound));
    c.register(&c.owner, None);
    c.try_pay(&c.to_owner(), false).unwrap();
    // After the owner's own revoke a new period starts.
    c.revoke(&c.owner);
    c.register(&c.owner, None);
    assert_eq!(
        c.try_pay(&c.to_owner(), false),
        Err(Error::NewOwnerNotAccepted)
    );
}

// ---------------------------------------------------------------- link

#[test]
fn an_owner_that_is_a_contract_needs_no_line() {
    let c = Ctx::new();
    let lines = vec![&c.env, c.dollar.clone()];
    let expires_at = c.now() + 30 * DAY;
    let client = c.client();
    client.mock_all_auths_allowing_non_root_auth().link(
        &c.attester,
        &c.ident,
        &c.owner,
        &None,
        &true,
        &expires_at,
        &c.now(),
        &lines,
    );
    c.try_pay_full(&c.dollar, AMOUNT, &c.to_owner(), true, &c.attesters(), 0)
        .unwrap();
    assert_eq!(c.balance(&c.dollar, &c.owner), AMOUNT);
}

// ---------------------------------------------------------------- constructor

#[test]
fn constructor_values_are_readable() {
    let c = Ctx::new();
    assert_eq!(c.client().directory(), c.dir);
    assert_eq!(
        c.client().tokens(),
        vec![&c.env, priced(&c.xlm, "XLM"), dollar_token(&c.dollar)]
    );
    assert_eq!(c.client().oracle(), Some(c.feed.clone()));
    c.client().keepalive();
}

/// A pay contract without a price feed, for `distinct` different tokens, with
/// the first one named again at the end (under another symbol) when `repeat` is
/// set.
fn construct(distinct: u32, repeat: bool) -> Vec<Token> {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    let mut tokens = Vec::new(&env);
    for _ in 0..distinct {
        tokens.push_back(dollar_token(&Address::generate(&env)));
    }
    if repeat {
        let Token { address, .. } = tokens.get_unchecked(0);
        tokens.push_back(priced(&address, "XLM"));
    }
    let pay = env.register(Pay, (Address::generate(&env), tokens, None::<Address>));
    let client = PayClient::new(&env, &pay);
    assert_eq!(client.oracle(), None);
    client.tokens()
}

#[test]
fn one_to_four_tokens_are_accepted() {
    for n in 1..=MAX_TOKENS {
        assert_eq!(construct(n, false).len(), n);
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #126)")]
fn a_pay_contract_without_tokens_cannot_be_made() {
    construct(0, false);
}

#[test]
#[should_panic(expected = "Error(Contract, #126)")]
fn five_tokens_are_too_many() {
    construct(MAX_TOKENS + 1, false);
}

#[test]
#[should_panic(expected = "Error(Contract, #126)")]
fn a_token_cannot_be_named_twice() {
    construct(2, true);
}
