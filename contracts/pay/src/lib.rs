//! Mergen pay contract: pay the owner of a phone-number record, re-checking
//! the record inside the same transaction.
//!
//! `pay` reads the directory with a cross-contract `resolve` and moves XLM
//! only if the record still points to the recipient the payer confirmed. A
//! payment signed before a revoke, or before the record moved to someone else,
//! fails instead of paying. The contract never holds a balance: the transfer
//! goes straight from the payer to the recipient.
//!
//! Status: deployed on Stellar testnet (contracts/testnet.json) and exercised by
//! scripts/chain-proof.mjs. The web app still sends plain XLM payments, not `pay`.
#![no_std]
// The public functions keep the argument lists of the product spec.
#![allow(clippy::too_many_arguments)]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token,
    Address, BytesN, Env, MuxedAddress, Vec,
};

#[cfg(test)]
mod test;

/// A record whose owner changed less than 7 days ago needs `accept_new`.
pub const NEW_OWNER_SECS: u64 = 7 * 86_400;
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

/// Codes 100 to 103 are the directory's `resolve` errors, passed through with
/// the same numbers. Codes from 120 are this contract's own.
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
    /// `token` is not the native XLM contract this pay contract was built for.
    WrongToken = 120,
    /// `amount` is zero or negative.
    InvalidAmount = 121,
    /// The record no longer points to `to` (owner or muxed id differ).
    RecipientMismatch = 122,
    /// The record's owner changed less than 7 days ago and `accept_new` is false.
    NewOwnerNotAccepted = 123,
    /// The directory call failed in a way this contract does not recognise.
    DirectoryFailed = 124,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Directory,
    Native,
}

/// Events carry the identifier and addresses only.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paid {
    #[topic]
    pub identifier: BytesN<32>,
    #[topic]
    pub from: Address,
    pub to: Address,
    pub attester: Address,
}

/// The one directory function this contract calls.
#[contractclient(name = "DirectoryClient")]
pub trait DirectoryInterface {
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
    /// `directory`: the directory contract to read. `native`: the XLM Stellar
    /// Asset Contract of this network. Neither can change later; there is no
    /// admin.
    pub fn __constructor(env: Env, directory: Address, native: Address) {
        let s = env.storage().instance();
        s.set(&DataKey::Directory, &directory);
        s.set(&DataKey::Native, &native);
    }

    /// Pay `amount` stroops of XLM from `from` to the owner of `identifier`.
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
    ) -> Result<(), Error> {
        let native: Address = env.storage().instance().get(&DataKey::Native).unwrap();
        if token != native {
            return Err(Error::WrongToken);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        from.require_auth();

        let directory: Address = env.storage().instance().get(&DataKey::Directory).unwrap();
        let resolved = match DirectoryClient::new(&env, &directory).try_resolve(
            &identifier,
            &attesters,
            &max_age,
        ) {
            Ok(Ok(r)) => r,
            Err(Ok(e)) => return Err(e),
            _ => return Err(Error::DirectoryFailed),
        };

        let rec = resolved.record;
        if to.address() != rec.owner || to.id() != rec.muxed_id {
            return Err(Error::RecipientMismatch);
        }
        let now = env.ledger().timestamp();
        if now.saturating_sub(rec.owner_since) < NEW_OWNER_SECS && !accept_new {
            return Err(Error::NewOwnerNotAccepted);
        }

        token::TokenClient::new(&env, &native).transfer(&from, &to, &amount);

        Paid {
            identifier,
            from,
            to: rec.owner,
            attester: resolved.attester,
        }
        .publish(&env);
        Ok(())
    }

    pub fn directory(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Directory).unwrap()
    }

    pub fn native(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Native).unwrap()
    }

    /// Anyone: extend the contract instance and code lifetime.
    pub fn keepalive(env: Env) {
        let max = env.storage().max_ttl();
        env.storage()
            .instance()
            .extend_ttl(max.saturating_sub(DAY_LEDGERS), max);
    }
}
