//! Mergen pay contract: pay the owner of a phone-number record, re-checking
//! the record inside the same transaction.
//!
//! `pay` reads the directory with a cross-contract `resolve` and moves the
//! money only if the record still points to the recipient the payer confirmed.
//! A payment signed before a revoke, or before the number moved to another
//! wallet, fails instead of paying. The contract never holds a balance: the
//! transfer goes straight from the payer to the recipient.
//!
//! A payment can also say what the payer was told it is worth (`Worth`). The
//! contract then asks a price feed and refuses when the rate has moved too far,
//! or when the app showed a rate that was never true.
//!
//! `link` registers a number and, in the same approval, opens the owner's
//! trustline for a token this contract pays in (CAP-73), so a person who has
//! just linked a number can also be paid in dollars. `move_link` does the same
//! for the new wallet when a person moves their number.
//!
//! When the directory or a token refuses, the whole call fails with that
//! contract's own error number, and nothing is kept.
//!
//! Doc comments (three slashes) on public items become part of the deployed code
//! and the network charges for every byte, so they are one line long here. The
//! reasons are in ordinary comments. contracts/README.md has the long version.
//!
//! Status: contracts/deployments/ names the deployed contracts. `pnpm
//! chain:verify` says whether their code is this source. Not audited.
#![no_std]
// The public functions keep the argument lists of the product spec.
#![allow(clippy::too_many_arguments)]

use mergen_interface::{keep_contract, DirectoryClient, Token, Worth};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, BytesN, Env, MuxedAddress, String, Vec,
};

mod rate;

#[cfg(test)]
mod test;
#[cfg(test)]
mod test_rate;
#[cfg(test)]
mod test_signed;

// A record whose owner changed less than 7 days ago needs `accept_new`.
pub const NEW_OWNER_SECS: u64 = 7 * 86_400;
// Longest note a payment may carry, in bytes. A note is public, like the rest
// of the transaction.
pub const MAX_NOTE_BYTES: u32 = 64;
// Most tokens one pay contract accepts.
pub const MAX_TOKENS: u32 = 4;

/// Codes 100 to 113 are the directory's. Codes below 100 come from the token.
// The directory's codes arrive unchanged, so they are repeated here for readers
// of this contract's interface. From the token: 2 asks for a trustline in XLM,
// which needs none, 10 is a balance that is too small, 13 a recipient without a
// trustline, 14 an account that cannot afford the reserve of a new one.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 100,
    Expired = 101,
    Conflict = 102,
    BadAttesterList = 103,
    InvalidExpiry = 104,
    StaleIssuedAt = 105,
    IssuedInFuture = 106,
    RecordTaken = 108,
    SelfAttestation = 111,
    OnHold = 112,
    SameRecipient = 113,
    /// Not one of the tokens this contract pays in.
    WrongToken = 120,
    /// The amount is zero or negative.
    InvalidAmount = 121,
    /// The number no longer leads to `to`.
    RecipientMismatch = 122,
    /// The wallet behind the number is less than 7 days old there.
    NewOwnerNotAccepted = 123,
    /// The note is longer than 64 bytes.
    NoteTooLong = 125,
    /// The token list is empty, too long or names a token twice.
    BadTokenList = 126,
    /// The price feed has no usable price for this token.
    NoPrice = 127,
    /// The last price is more than 15 minutes old.
    StalePrice = 128,
    /// The payment is not worth what the payer was told.
    UnfairRate = 129,
    /// `worth` is not a positive amount with a margin of at most 5%.
    InvalidWorth = 130,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Directory,
    Tokens,
    // The price feed, when there is one.
    Oracle,
}

/// What was paid, to whom, and through which record.
// A note is not repeated here. The mark lets the payer's apps remember whom they
// paid, from the payer's own history.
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
    pub mark: u32,
}

#[contract]
pub struct Pay;

#[contractimpl]
impl Pay {
    /// Nothing given here can change later: there is no admin.
    // `directory`: the directory contract to use. `tokens`: the Stellar Asset
    // Contracts this contract pays in (XLM and a dollar token). `oracle`: the
    // price feed (Reflector) for the tokens that have a `symbol`.
    pub fn __constructor(
        env: Env,
        directory: Address,
        tokens: Vec<Token>,
        oracle: Option<Address>,
    ) {
        let repeated = |i| {
            let address = tokens.get_unchecked(i).address;
            (0..i).any(|j| tokens.get_unchecked(j).address == address)
        };
        let count = tokens.len();
        if count == 0 || count > MAX_TOKENS || (1..count).any(repeated) {
            panic_with_error!(&env, Error::BadTokenList);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Directory, &directory);
        s.set(&DataKey::Tokens, &tokens);
        if let Some(oracle) = oracle {
            s.set(&DataKey::Oracle, &rate::Feed::at(&env, oracle));
        }
    }

    /// Link a number and open the owner's trustlines, in one approval by the owner.
    // The first seven arguments are the directory's `register` arguments, and the
    // attester's authorization is for exactly that call, so a voucher works here
    // and in a direct call alike.
    //
    // A trustline takes 0.5 XLM of the owner's own reserve. Opening one that
    // exists, or one for an owner that is a contract, does nothing. XLM needs no
    // trustline, and asking for one fails.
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
        // The directory takes the word of a contract that calls it. Named as the
        // attester, this contract would vouch for whoever asks.
        if attester == env.current_contract_address() {
            return Err(Error::SelfAttestation);
        }
        owner.require_auth();
        Self::directory_client(&env).register(
            &attester,
            &identifier,
            &owner,
            &muxed_id,
            &discoverable,
            &expires_at,
            &issued_at,
        );
        open_lines(&env, &owner, &lines)
    }

    /// Move a number to another wallet and open that wallet's trustlines.
    // The old owner's authorization is for the directory's `move_to` alone, so it
    // works here and in a direct call alike.
    pub fn move_link(
        env: Env,
        attester: Address,
        identifier: BytesN<32>,
        new_owner: Address,
        new_muxed_id: Option<u64>,
        lines: Vec<Address>,
    ) -> Result<(), Error> {
        new_owner.require_auth();
        Self::directory_client(&env).move_to(&attester, &identifier, &new_owner, &new_muxed_id);
        open_lines(&env, &new_owner, &lines)
    }

    /// Pay `amount` of `token` (in its smallest unit) to the owner of a number.
    // `to` is the recipient the payer confirmed. It must equal the record's owner
    // and muxed id at the moment of payment, or nothing moves. If the record's
    // owner changed less than 7 days ago, `accept_new` must be true. With
    // `worth`, the amount must also be worth what the payer was told.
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
        worth: Option<Worth>,
    ) -> Result<(), Error> {
        let priced = find_token(&env, &token)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if note.is_some_and(|n| n.len() > MAX_NOTE_BYTES) {
            return Err(Error::NoteTooLong);
        }
        from.require_auth();

        let resolved = Self::directory_client(&env).resolve(&identifier, &attesters, &max_age);
        let rec = resolved.record;
        if to.address() != rec.owner || to.id() != rec.muxed_id {
            return Err(Error::RecipientMismatch);
        }
        let age = env.ledger().timestamp().saturating_sub(rec.owner_since);
        if age < NEW_OWNER_SECS && !accept_new {
            return Err(Error::NewOwnerNotAccepted);
        }
        if let Some(worth) = worth {
            rate::check(&env, &priced, amount, &worth)?;
        }

        token::TokenClient::new(&env, &token).transfer(&from, &to, &amount);

        Paid {
            identifier,
            from,
            to: rec.owner,
            attester: resolved.attester,
            token,
            amount,
            mark: rec.mark,
        }
        .publish(&env);
        Ok(())
    }

    /// The directory this contract reads and registers in.
    pub fn directory(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Directory).unwrap()
    }

    /// The tokens this contract pays in.
    pub fn tokens(env: Env) -> Vec<Token> {
        env.storage().instance().get(&DataKey::Tokens).unwrap()
    }

    /// The price feed, if there is one.
    pub fn oracle(env: Env) -> Option<Address> {
        rate::feed(&env).map(|feed| feed.address)
    }

    /// Anyone: keep the contract stored for longer.
    pub fn keepalive(env: Env) {
        keep_contract(&env);
    }
}

impl Pay {
    fn directory_client(env: &Env) -> DirectoryClient<'_> {
        DirectoryClient::new(env, &Self::directory(env.clone()))
    }
}

fn find_token(env: &Env, address: &Address) -> Result<Token, Error> {
    let mut tokens = Pay::tokens(env.clone()).iter();
    tokens
        .find(|token| token.address == *address)
        .ok_or(Error::WrongToken)
}

fn open_lines(env: &Env, owner: &Address, lines: &Vec<Address>) -> Result<(), Error> {
    for line in lines.iter() {
        find_token(env, &line)?;
        token::StellarAssetClient::new(env, &line).trust(owner);
    }
    Ok(())
}
