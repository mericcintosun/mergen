//! Mergen directory contract.
//!
//! One public record per (identifier, attester): "according to this attester,
//! the phone number behind this blinded identifier belongs to this Stellar
//! address". The contract never sees a phone number. It holds no funds, has no
//! reverse lookup and no way to list records.
//!
//! What an attester's key can do: link a number that nobody has linked, if the
//! new owner signs too, and take any of its own numbers offline. What it cannot
//! do: move a live number to somebody else. If it deletes the record first, the
//! number stays reserved for the owner it had, for up to 7 days (`Hold`).
//!
//! Status: contracts/testnet.json names the contract on testnet, and
//! contracts/mainnet.json, once it is there, the one on the main network.
//! `pnpm chain:verify` says whether their code is this source. Not audited.
#![no_std]
// The public functions keep the argument lists of the product spec.
#![allow(clippy::too_many_arguments)]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::bls12_381::Bls12381G2Affine, panic_with_error, Address, BytesN, ContractExecutable,
    Env, Vec,
};

#[cfg(test)]
mod test;

/// Most attesters a reader may list in one `resolve` call.
pub const MAX_ATTESTERS: u32 = 8;
/// How old `issued_at` may be when `register` runs (5 minutes).
pub const MAX_ISSUED_AGE_SECS: u64 = 5 * 60;
/// How far ahead of the ledger clock `issued_at` may be (ledger close times
/// trail wall-clock time by a few seconds).
pub const MAX_CLOCK_SKEW_SECS: u64 = 60;
/// Longest validity a record may be given (180 days).
pub const MAX_VALIDITY_SECS: u64 = 180 * DAY_SECS;
const DAY_SECS: u64 = 86_400;
/// About one day of ledgers at 5 s each.
const DAY_LEDGERS: u32 = 17_280;
/// Storage lifetime a `register` gives its record (about 180 days of ledgers).
const RECORD_TTL_LEDGERS: u32 = 180 * DAY_LEDGERS;
/// Longest time a number stays reserved for its last owner after the attester,
/// and not the owner, deleted a live record (7 days).
pub const HOLD_SECS: u64 = 7 * DAY_SECS;
/// Storage lifetime of a reservation (30 days of ledgers at 5 s each). Storage is
/// counted in ledgers and `HOLD_SECS` in seconds, so this leaves room for a
/// network that closes its ledgers up to four times as fast.
const HOLD_TTL_LEDGERS: u32 = 30 * DAY_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Instance: Option<Address>, the only key that may upgrade the code.
    Admin,
    /// Instance: the lookup service's public key (BLS12-381 G2, uncompressed).
    LookupKey,
    /// Instance: version of the lookup key; stamped on every record.
    KeyVersion,
    /// Persistent: (identifier, attester) -> Record.
    Rec(BytesN<32>, Address),
    /// Temporary: (identifier, attester) -> Hold, in place of a live record that
    /// the attester deleted.
    Held(BytesN<32>, Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    /// G or C address that receives payments.
    pub owner: Address,
    /// Optional multiplexing id; a payer sends to (owner, muxed_id).
    pub muxed_id: Option<u64>,
    /// The owner agreed to be found through name lookups in any wallet.
    pub discoverable: bool,
    /// Ledger time of the latest `register` (set by the contract).
    pub verified_at: u64,
    /// Ledger time this recipient (owner and muxed id) first registered this
    /// identifier with this attester. A renewal keeps it, and so does coming
    /// back to a reserved number; a new recipient restarts it.
    pub owner_since: u64,
    /// The record is valid while the ledger time is before this.
    pub expires_at: u64,
    /// Lookup key version the identifier was derived with (set by the contract).
    pub key_version: u32,
}

/// A number that its attester took offline. Before `until`, only `owner` can
/// register it again with that attester. The other fields are those of the
/// deleted record.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Hold {
    pub owner: Address,
    pub muxed_id: Option<u64>,
    pub owner_since: u64,
    /// Ledger time at which the reservation ends.
    pub until: u64,
}

/// A successful `resolve`: the record and the attester that holds it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Resolved {
    pub attester: Address,
    pub record: Record,
}

/// Error codes start at 100 so they never collide with host or SDK codes.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No listed attester holds a record for this identifier.
    NotFound = 100,
    /// Records exist, but every one is past `expires_at` or older than `max_age`.
    Expired = 101,
    /// Listed attesters hold live records that point to different recipients.
    Conflict = 102,
    /// The attester list is empty or longer than `MAX_ATTESTERS`.
    BadAttesterList = 103,
    /// `expires_at` is not in the future or is more than 180 days away.
    InvalidExpiry = 104,
    /// `issued_at` is more than 5 minutes old.
    StaleIssuedAt = 105,
    /// `issued_at` is ahead of the ledger clock by more than the allowed skew.
    IssuedInFuture = 106,
    /// The caller is neither the record's owner nor its attester.
    NotAuthorized = 107,
    /// A live record of this attester already points to another owner.
    RecordTaken = 108,
    /// The constructor's lookup key is not a valid G2 point.
    InvalidLookupKey = 109,
    /// The contract was created without an admin, so it cannot be upgraded.
    NoAdmin = 110,
    /// An attester cannot register itself as the owner.
    SelfAttestation = 111,
    /// The attester took this number offline, and it is still reserved for
    /// another owner.
    OnHold = 112,
}

/// Events carry the identifier and addresses only.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Registered {
    #[topic]
    pub identifier: BytesN<32>,
    #[topic]
    pub attester: Address,
    pub owner: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Revoked {
    #[topic]
    pub identifier: BytesN<32>,
    #[topic]
    pub attester: Address,
    pub by: Address,
}

fn bump_record(env: &Env, key: &DataKey) {
    let to = RECORD_TTL_LEDGERS.min(env.storage().max_ttl());
    env.storage()
        .persistent()
        .extend_ttl(key, to.saturating_sub(DAY_LEDGERS), to);
}

fn now(env: &Env) -> u64 {
    env.ledger().timestamp()
}

fn not_expired(env: &Env, r: &Record) -> bool {
    now(env) < r.expires_at
}

fn fresh_enough(env: &Env, r: &Record, max_age: u64) -> bool {
    max_age == 0 || now(env).saturating_sub(r.verified_at) <= max_age
}

/// The reservation stored under `key`, unless it has ended.
fn active_hold(env: &Env, key: &DataKey) -> Option<Hold> {
    let hold: Option<Hold> = env.storage().temporary().get(key);
    hold.filter(|h| now(env) < h.until)
}

#[contract]
pub struct Directory;

#[contractimpl]
impl Directory {
    /// `admin`: the key allowed to upgrade the code (testnet); `None` makes the
    /// contract immutable. `lookup_key`: the lookup service's BLS12-381 G2
    /// public key, published here so readers can check it. `key_version`: the
    /// version stamped on every record.
    pub fn __constructor(
        env: Env,
        admin: Option<Address>,
        lookup_key: BytesN<192>,
        key_version: u32,
    ) {
        // Uncompressed encoding: bit 0x40 of the first byte flags the point at
        // infinity, which is never a valid public key.
        if lookup_key.get(0).unwrap_or(0) & 0x40 != 0 {
            panic_with_error!(&env, Error::InvalidLookupKey);
        }
        let bls = env.crypto().bls12_381();
        let point = Bls12381G2Affine::from_bytes(lookup_key.clone());
        if !bls.g2_is_on_curve(&point) || !bls.g2_is_in_subgroup(&point) {
            panic_with_error!(&env, Error::InvalidLookupKey);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::LookupKey, &lookup_key);
        s.set(&DataKey::KeyVersion, &key_version);
    }

    /// Create or renew the record for (identifier, attester).
    ///
    /// Needs the authorization of both the attester and the owner. The attester
    /// derives the identifier from a number it has checked; this contract only
    /// stores what both sides signed.
    ///
    /// Another owner can take neither a live record nor a reserved number. The
    /// same recipient (owner and muxed id) keeps its `owner_since`.
    pub fn register(
        env: Env,
        attester: Address,
        identifier: BytesN<32>,
        owner: Address,
        muxed_id: Option<u64>,
        discoverable: bool,
        expires_at: u64,
        issued_at: u64,
    ) -> Result<Record, Error> {
        if owner == attester {
            return Err(Error::SelfAttestation);
        }
        attester.require_auth();
        owner.require_auth();

        let t = now(&env);
        if issued_at > t.saturating_add(MAX_CLOCK_SKEW_SECS) {
            return Err(Error::IssuedInFuture);
        }
        if t.saturating_sub(issued_at) > MAX_ISSUED_AGE_SECS {
            return Err(Error::StaleIssuedAt);
        }
        if expires_at <= t || expires_at > t.saturating_add(MAX_VALIDITY_SECS) {
            return Err(Error::InvalidExpiry);
        }

        // Who had the number last, and since when: its record says so or, once
        // the attester has deleted that, the reservation. Never both, because
        // only deleting a record starts a reservation and returning ends it.
        let key = DataKey::Rec(identifier.clone(), attester.clone());
        let hold_key = DataKey::Held(identifier.clone(), attester.clone());
        let mut owner_since = t;
        if let Some(last) = env.storage().persistent().get::<_, Record>(&key) {
            if last.owner == owner {
                // Another customer inside the same account is a new recipient.
                if last.muxed_id == muxed_id {
                    owner_since = last.owner_since;
                }
            } else if not_expired(&env, &last) {
                return Err(Error::RecordTaken);
            }
        } else if let Some(last) = active_hold(&env, &hold_key) {
            if last.owner != owner {
                return Err(Error::OnHold);
            }
            if last.muxed_id == muxed_id {
                owner_since = last.owner_since;
            }
            env.storage().temporary().remove(&hold_key);
        }

        let key_version: u32 = env
            .storage()
            .instance()
            .get(&DataKey::KeyVersion)
            .unwrap_or(0);
        let rec = Record {
            owner: owner.clone(),
            muxed_id,
            discoverable,
            verified_at: t,
            owner_since,
            expires_at,
            key_version,
        };
        env.storage().persistent().set(&key, &rec);
        bump_record(&env, &key);

        Registered {
            identifier,
            attester,
            owner,
        }
        .publish(&env);
        Ok(rec)
    }

    /// Delete the record. `caller` must be its owner or its attester.
    ///
    /// The owner's own revoke leaves nothing behind: the number can be registered
    /// again at once. When the attester deletes a live record, the number stays
    /// reserved for its owner for as long as that owner had it, and at most 7
    /// days. A revoke by that owner ends the reservation early.
    pub fn revoke(
        env: Env,
        caller: Address,
        attester: Address,
        identifier: BytesN<32>,
    ) -> Result<(), Error> {
        caller.require_auth();
        let key = DataKey::Rec(identifier.clone(), attester.clone());
        let hold_key = DataKey::Held(identifier.clone(), attester.clone());
        if let Some(rec) = env.storage().persistent().get::<_, Record>(&key) {
            if caller != attester && caller != rec.owner {
                return Err(Error::NotAuthorized);
            }
            env.storage().persistent().remove(&key);
            if caller != rec.owner && not_expired(&env, &rec) {
                let t = now(&env);
                let held_for = t.saturating_sub(rec.owner_since);
                let hold = Hold {
                    owner: rec.owner,
                    muxed_id: rec.muxed_id,
                    owner_since: rec.owner_since,
                    until: t.saturating_add(held_for.min(HOLD_SECS)),
                };
                let to = HOLD_TTL_LEDGERS.min(env.storage().max_ttl());
                env.storage().temporary().set(&hold_key, &hold);
                env.storage().temporary().extend_ttl(&hold_key, to, to);
            }
        } else if active_hold(&env, &hold_key).is_some_and(|h| h.owner == caller) {
            env.storage().temporary().remove(&hold_key);
        } else {
            return Err(Error::NotFound);
        }
        Revoked {
            identifier,
            attester,
            by: caller,
        }
        .publish(&env);
        Ok(())
    }

    /// Read the record for `identifier` from the attesters the reader trusts.
    ///
    /// `max_age` is in seconds since `verified_at`; 0 means no age limit.
    /// Returns the record of the first listed attester with a usable record,
    /// or `NotFound` (no listed attester has one), `Expired` (every record is
    /// past its expiry or older than `max_age`) or `Conflict` (usable records
    /// point to different recipients). Attesters not in the list are ignored.
    pub fn resolve(
        env: Env,
        identifier: BytesN<32>,
        attesters: Vec<Address>,
        max_age: u64,
    ) -> Result<Resolved, Error> {
        if attesters.is_empty() || attesters.len() > MAX_ATTESTERS {
            return Err(Error::BadAttesterList);
        }
        let mut found: Option<Resolved> = None;
        let mut any = false;
        for attester in attesters.iter() {
            let key = DataKey::Rec(identifier.clone(), attester.clone());
            let Some(rec) = env.storage().persistent().get::<_, Record>(&key) else {
                continue;
            };
            any = true;
            if !not_expired(&env, &rec) || !fresh_enough(&env, &rec, max_age) {
                continue;
            }
            match &found {
                None => {
                    found = Some(Resolved {
                        attester,
                        record: rec,
                    })
                }
                Some(f) => {
                    if f.record.owner != rec.owner || f.record.muxed_id != rec.muxed_id {
                        return Err(Error::Conflict);
                    }
                }
            }
        }
        match found {
            Some(r) => Ok(r),
            None if any => Err(Error::Expired),
            None => Err(Error::NotFound),
        }
    }

    /// The raw stored record, expired or not.
    pub fn get(env: Env, identifier: BytesN<32>, attester: Address) -> Option<Record> {
        env.storage()
            .persistent()
            .get(&DataKey::Rec(identifier, attester))
    }

    /// Who the number is reserved for after its attester took it offline, or
    /// none when it is not reserved.
    pub fn hold(env: Env, identifier: BytesN<32>, attester: Address) -> Option<Hold> {
        active_hold(&env, &DataKey::Held(identifier, attester))
    }

    /// The lookup service's public key (BLS12-381 G2, uncompressed).
    pub fn lookup_key(env: Env) -> BytesN<192> {
        env.storage().instance().get(&DataKey::LookupKey).unwrap()
    }

    /// The version stamped on new records.
    pub fn key_version(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::KeyVersion)
            .unwrap_or(0)
    }

    /// Anyone: extend the contract instance and code lifetime. The caller pays
    /// the rent, so `register` never makes an end user pay it.
    pub fn keepalive(env: Env) {
        let max = env.storage().max_ttl();
        env.storage()
            .instance()
            .extend_ttl(max.saturating_sub(DAY_LEDGERS), max);
    }

    /// Anyone: extend the storage lifetime of an unexpired record.
    /// Validity is `expires_at`; this only keeps the entry readable.
    pub fn extend(env: Env, attester: Address, identifier: BytesN<32>) -> Result<(), Error> {
        let key = DataKey::Rec(identifier, attester);
        let rec: Record = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        if !not_expired(&env, &rec) {
            return Err(Error::Expired);
        }
        bump_record(&env, &key);
        Ok(())
    }

    /// Admin only: replace the contract code. No function lets the admin write
    /// records, but new code could, which is why a contract created without an
    /// admin can never be upgraded.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        let admin: Option<Address> = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .unwrap_or(None);
        let admin = admin.ok_or(Error::NoAdmin)?;
        admin.require_auth();
        env.deployer()
            .update_current_contract(ContractExecutable::Wasm(new_wasm_hash));
        Ok(())
    }
}
