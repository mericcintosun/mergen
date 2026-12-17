//! What another contract needs to work with Mergen: the records, the errors and
//! a client for each contract.
//!
//! A number is stored as an `identifier`, 32 bytes that do not show the number.
//! To find out which wallet it leads to, name the attester you trust:
//!
//! ```ignore
//! let found = DirectoryClient::new(&env, &directory).resolve(&identifier, &vec![&env, attester], &0);
//! token.transfer(&from, &found.record.owner, &amount);
//! ```
//!
//! A record with a `muxed_id` leads into a shared account, for example an
//! exchange's. Pay (owner, muxed_id) there, or refuse: the owner alone does not
//! say whose money it is. A contract cannot put the two together, so the caller
//! has to name the recipient, as `pay` does with `to`.
//!
//! `record.mark` stands for the person who holds the number. It stays the same
//! when that person moves the number to another wallet, and it changes when
//! anybody else gets the number. Remember the mark to pay a person again, and
//! refuse when it differs.
//!
//! Doc comments on the types below become part of every contract that uses them,
//! and the network charges for each byte, so they are one line long. Longer
//! reasons are ordinary comments.
#![no_std]
#![allow(clippy::too_many_arguments)]

use soroban_sdk::{
    contractclient, contracterror, contracttype, Address, BytesN, Env, MuxedAddress, String,
    Symbol, Vec,
};

/// One number, as one attester vouches for it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    /// Receives the payments (G or C address).
    pub owner: Address,
    /// Customer inside a shared account: pay (owner, muxed_id).
    pub muxed_id: Option<u64>,
    /// The owner agreed to be found by name lookups.
    pub discoverable: bool,
    /// When the attester last vouched for it.
    pub verified_at: u64,
    /// Since when this wallet has the number.
    pub owner_since: u64,
    /// The record counts until this time.
    pub expires_at: u64,
    /// Version of the lookup key behind the identifier.
    pub key_version: u32,
    /// Stands for the person: kept by a move, new for anybody else.
    pub mark: u32,
    /// Since when this person has the number.
    pub mark_since: u64,
}

/// What `resolve` found, and who vouches for it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Resolved {
    pub attester: Address,
    pub record: Record,
}

/// A number its attester took offline. Only `owner` may link it again until `until`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Hold {
    pub owner: Address,
    pub muxed_id: Option<u64>,
    pub owner_since: u64,
    pub mark: u32,
    pub mark_since: u64,
    pub until: u64,
}

/// A token the pay contract moves, and how it is priced.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Token {
    pub address: Address,
    /// Its name in the price feed, or none for a token that is a dollar.
    pub symbol: Option<Symbol>,
}

/// What the payer was told a payment is worth.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Worth {
    /// Dollars, with 7 decimals.
    pub dollars: i128,
    /// How far off the real value may be, in hundredths of a percent (at most 500).
    pub max_off_bps: u32,
}

/// Errors of the directory, codes 100 to 113.
// Codes start at 100 so they never collide with host or SDK codes. A contract
// that calls the directory fails with the same number, so give these codes the
// same meaning in your own error list.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum DirectoryError {
    /// No listed attester has a record of this number.
    NotFound = 100,
    /// There are records, and every one has ended or is too old.
    Expired = 101,
    /// Listed attesters name different recipients.
    Conflict = 102,
    /// The list of attesters is empty or too long.
    BadAttesterList = 103,
    /// `expires_at` is in the past or more than 180 days away.
    InvalidExpiry = 104,
    /// The voucher is more than 5 minutes old.
    StaleIssuedAt = 105,
    /// The voucher is from the future.
    IssuedInFuture = 106,
    /// The caller is neither the owner nor the attester.
    NotAuthorized = 107,
    /// The number is linked to somebody else.
    RecordTaken = 108,
    /// The lookup key is not a valid G2 point.
    InvalidLookupKey = 109,
    /// The contract has no admin, so its code cannot change.
    NoAdmin = 110,
    /// An attester cannot own a number it vouches for.
    SelfAttestation = 111,
    /// The number is reserved for the owner it had.
    OnHold = 112,
    /// The number already leads to this recipient.
    SameRecipient = 113,
}

/// About one day of ledgers, at 5 seconds each.
pub const DAY_LEDGERS: u32 = 17_280;

/// How many ledgers an entry has to be stored for when it counts until `ends`.
///
/// The network charges rent for storage by the ledger, so an entry is kept for
/// as long as it is needed, and not for the longest time there is. A fifth more
/// and a day leave room for a network that closes its ledgers faster than every
/// 5 seconds.
pub fn ledgers_until(env: &Env, ends: u64) -> u32 {
    let secs = ends.saturating_sub(env.ledger().timestamp());
    let ledgers = u32::try_from(secs / 5).unwrap_or(u32::MAX);
    ledgers
        .saturating_add(ledgers / 5)
        .saturating_add(DAY_LEDGERS)
        .min(env.storage().max_ttl())
}

/// Keeps the calling contract and its code stored for as long as the network allows.
pub fn keep_contract(env: &Env) {
    let max = env.storage().max_ttl();
    let instance = env.storage().instance();
    instance.extend_ttl(max.saturating_sub(DAY_LEDGERS), max);
}

/// The directory, for other contracts.
#[contractclient(name = "DirectoryClient")]
pub trait Directory {
    fn register(
        env: Env,
        attester: Address,
        identifier: BytesN<32>,
        owner: Address,
        muxed_id: Option<u64>,
        discoverable: bool,
        expires_at: u64,
        issued_at: u64,
    ) -> Result<Record, DirectoryError>;

    fn move_to(
        env: Env,
        attester: Address,
        identifier: BytesN<32>,
        new_owner: Address,
        new_muxed_id: Option<u64>,
    ) -> Result<Record, DirectoryError>;

    fn revoke(
        env: Env,
        caller: Address,
        attester: Address,
        identifier: BytesN<32>,
    ) -> Result<(), DirectoryError>;

    fn resolve(
        env: Env,
        identifier: BytesN<32>,
        attesters: Vec<Address>,
        max_age: u64,
    ) -> Result<Resolved, DirectoryError>;
}

/// The pay contract, for other contracts.
// Its errors are its own from 120 up and the directory's below that. They arrive
// as plain codes here, so that this crate does not have to repeat the list.
#[contractclient(name = "PayClient")]
pub trait Pay {
    fn pay(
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
        worth: Option<Worth>,
    );
}
