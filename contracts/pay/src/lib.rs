//! Mergen pay contract: pay the owner of a phone-number record, re-checking
//! the record inside the same transaction.
//!
//! `pay` reads the directory with a cross-contract `resolve` and moves the
//! money only if the record still points to the recipient the payer confirmed.
//! A payment signed before a revoke, or before the record moved to someone
//! else, fails instead of paying. The contract never holds a balance: the
//! transfer goes straight from the payer to the recipient.
//!
//! `link` registers a number and, in the same approval, opens the owner's
//! trustline for a token this contract pays in (CAP-73), so a person who has
//! just linked a number can also be paid in dollars.
//!
//! When the directory or a token refuses, the whole call fails with that
//! contract's own error number, and nothing is kept.
//!
//! Status: contracts/testnet.json names the contract on testnet, and
//! contracts/mainnet.json, once it is there, the one on the main network.
//! `pnpm chain:verify` says whether their code is this source. Not audited.
#![no_std]
// The public functions keep the argument lists of the product spec.
#![allow(clippy::too_many_arguments)]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token, Address, BytesN, Env, MuxedAddress, String, Vec,
};

#[cfg(test)]
mod test;
#[cfg(test)]
mod test_signed;

/// A record whose owner changed less than 7 days ago needs `accept_new`.
pub const NEW_OWNER_SECS: u64 = 7 * 86_400;
/// Longest note a payment may carry, in bytes. A note is public, like the rest
/// of the transaction.
pub const MAX_NOTE_BYTES: u32 = 64;
/// Most tokens one pay contract accepts.
pub const MAX_TOKENS: u32 = 4;
const DAY_LEDGERS: u32 = 17_280;

/// Mirror of the directory's `Record`. Contract types are encoded as maps
/// keyed by field name, so these names must match the directory exactly.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub owner: Address,
    pub muxed_id: Option<u64>,
    pub discoverable: bool,
    pub verified_at: u64,
    pub owner_since: u64,
    pub expires_at: u64,
    pub key_version: u32,
}

/// Mirror of the directory's `Resolved`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Resolved {
    pub attester: Address,
    pub record: Record,
}

/// Codes 100 to 112 are the directory's and arrive unchanged. Codes from 120 are
/// this contract's own. Codes below 100 come from the token: 2 asks for a
/// trustline in XLM, which needs none, 10 is a balance that is too small, 13 a
/// recipient without a trustline, 14 an account that cannot afford the reserve
/// of a new one.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No listed attester holds a record for this identifier.
    NotFound = 100,
    /// Every record is past its expiry or older than `max_age`.
    Expired = 101,
    /// Listed attesters point to different recipients.
    Conflict = 102,
    /// The attester list is empty or longer than 8.
    BadAttesterList = 103,
    /// `expires_at` is not in the future or is more than 180 days away.
    InvalidExpiry = 104,
    /// `issued_at` is more than 5 minutes old.
    StaleIssuedAt = 105,
    /// `issued_at` is ahead of the ledger clock by more than the allowed skew.
    IssuedInFuture = 106,
    /// A live record of this attester already points to another owner.
    RecordTaken = 108,
    /// An attester cannot register itself as the owner.
    SelfAttestation = 111,
    /// The attester took this number offline, and it is still reserved for
    /// another owner.
    OnHold = 112,
    /// `token` is not one of the tokens this pay contract was built for.
    WrongToken = 120,
    /// `amount` is zero or negative.
    InvalidAmount = 121,
    /// The record no longer points to `to` (owner or muxed id differ).
    RecipientMismatch = 122,
    /// The record's owner changed less than 7 days ago and `accept_new` is false.
    NewOwnerNotAccepted = 123,
    /// The note is longer than `MAX_NOTE_BYTES`.
    NoteTooLong = 125,
    /// The constructor's token list is empty, too long or names a token twice.
    BadTokenList = 126,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Directory,
    Tokens,
}

/// What was paid, to whom, and through which record. A note is not repeated here.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub identifier: BytesN<32>,
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub attester: Address,
    pub token: Address,
    pub amount: i128,
}

/// The directory functions this contract calls.
#[contractclient(name = "DirectoryClient")]
pub trait DirectoryInterface {
    fn register(
        env: Env,
        attester: Address,
        identifier: BytesN<32>,
        owner: Address,
        muxed_id: Option<u64>,
        discoverable: bool,
        expires_at: u64,
        issued_at: u64,
    ) -> Result<Record, Error>;

    fn resolve(
        env: Env,
        identifier: BytesN<32>,
        attesters: Vec<Address>,
        max_age: u64,
    ) -> Result<Resolved, Error>;
}

#[contract]
pub struct Pay;

#[contractimpl]
impl Pay {
    /// `directory`: the directory contract to use. `tokens`: the Stellar Asset
    /// Contracts this contract pays in (XLM and a dollar token). Neither can
    /// change later; there is no admin.
    pub fn __constructor(env: Env, directory: Address, tokens: Vec<Address>) {
        let distinct = (0..tokens.len()).all(|i| {
            let token = tokens.get_unchecked(i);
            tokens.first_index_of(&token) == Some(i)
        });
        if tokens.is_empty() || tokens.len() > MAX_TOKENS || !distinct {
            panic_with_error!(&env, Error::BadTokenList);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Directory, &directory);
        s.set(&DataKey::Tokens, &tokens);
    }

    /// Register a number in the directory and open the owner's trustline for
    /// each token in `lines`, in one approval by the owner.
    ///
    /// The first seven arguments are the directory's `register` arguments, and
    /// the attester's authorization is for exactly that call, so a voucher
    /// works here and in a direct call alike.
    ///
    /// A trustline takes 0.5 XLM of the owner's own reserve. Opening one that
    /// exists, or one for an owner that is a contract, does nothing. XLM needs
    /// no trustline, and asking for one fails.
    pub fn link(
        env: Env,
        attester: Address,
        identifier: BytesN<32>,
        owner: Address,
        muxed_id: Option<u64>,
        discoverable: bool,
        expires_at: u64,
        issued_at: u64,
        lines: Vec<Address>,
    ) -> Result<(), Error> {
        owner.require_auth();
        let tokens = Self::tokens(env.clone());
        if lines.iter().any(|line| !tokens.contains(&line)) {
            return Err(Error::WrongToken);
        }
        DirectoryClient::new(&env, &Self::directory(env.clone())).register(
            &attester,
            &identifier,
            &owner,
            &muxed_id,
            &discoverable,
            &expires_at,
            &issued_at,
        );
        for line in lines.iter() {
            token::StellarAssetClient::new(&env, &line).trust(&owner);
        }
        Ok(())
    }

    /// Pay `amount` of `token` (in its smallest unit) from `from` to the owner
    /// of `identifier`.
    ///
    /// `to` is the recipient the payer confirmed. It must equal the record's
    /// owner and muxed id at the moment of payment, or nothing moves. If the
    /// record's owner changed less than 7 days ago, `accept_new` must be true.
    pub fn pay(
        env: Env,
        from: Address,
        identifier: BytesN<32>,
        attesters: Vec<Address>,
        max_age: u64,
        token: Address,
        amount: i128,
        to: MuxedAddress,
        accept_new: bool,
        note: Option<String>,
    ) -> Result<(), Error> {
        if !Self::tokens(env.clone()).contains(&token) {
            return Err(Error::WrongToken);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if note.is_some_and(|n| n.len() > MAX_NOTE_BYTES) {
            return Err(Error::NoteTooLong);
        }
        from.require_auth();

        let directory = DirectoryClient::new(&env, &Self::directory(env.clone()));
        let resolved = directory.resolve(&identifier, &attesters, &max_age);
        let rec = resolved.record;
        if to.address() != rec.owner || to.id() != rec.muxed_id {
            return Err(Error::RecipientMismatch);
        }
        let now = env.ledger().timestamp();
        if now.saturating_sub(rec.owner_since) < NEW_OWNER_SECS && !accept_new {
            return Err(Error::NewOwnerNotAccepted);
        }

        token::TokenClient::new(&env, &token).transfer(&from, &to, &amount);

        Paid {
            identifier,
            from,
            to: rec.owner,
            attester: resolved.attester,
            token,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// The directory this contract reads and registers in.
    pub fn directory(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Directory).unwrap()
    }

    /// The tokens this contract pays in.
    pub fn tokens(env: Env) -> Vec<Address> {
        env.storage().instance().get(&DataKey::Tokens).unwrap()
    }

    /// Anyone: extend the contract instance and code lifetime.
    pub fn keepalive(env: Env) {
        let max = env.storage().max_ttl();
        env.storage()
            .instance()
            .extend_ttl(max.saturating_sub(DAY_LEDGERS), max);
    }
}
