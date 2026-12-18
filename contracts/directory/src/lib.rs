//! Mergen directory contract.
//!
//! One public record per (identifier, attester): "according to this attester,
//! the phone number behind this blinded identifier belongs to this Stellar
//! address". The contract never sees a phone number. It holds no funds, has no
//! reverse lookup and no way to list records.
//!
//! A number belongs to a person, and the wallet behind it can change. When a
//! person first gets a number, the contract draws a **mark** for them. The mark
//! stays through renewals, and when the person moves the number to another wallet
//! with the approval of both wallets (`move_to`). Anybody else who ever gets the
//! number gets another mark. So a payer who knows the mark can tell "she changed
//! wallets" from "somebody else has her number now".
//!
//! What an attester's key can do: link a number that nobody has linked, if the
//! new owner signs too, and take any of its own numbers offline. What it cannot
//! do: move a live number to somebody else, or choose a mark. If it deletes the
//! record first, the number stays reserved for the owner it had, for up to 7
//! days (`Hold`).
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

use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, crypto::bls12_381::Bls12381G2Affine,
    panic_with_error, Address, Bytes, BytesN, ContractExecutable, Env, Vec,
};

use mergen_interface::{keep_contract, ledgers_until, DAY_LEDGERS};
pub use mergen_interface::{DirectoryError as Error, Hold, Record, Resolved};

#[cfg(test)]
mod test;
#[cfg(test)]
mod test_person;
#[cfg(test)]
mod test_walk;

// Most attesters a reader may list in one `resolve` call.
pub const MAX_ATTESTERS: u32 = 8;
// How old `issued_at` may be when `register` runs (5 minutes).
pub const MAX_ISSUED_AGE_SECS: u64 = 5 * 60;
// How far ahead of the ledger clock `issued_at` may be (ledger close times
// trail wall-clock time by a few seconds).
pub const MAX_CLOCK_SKEW_SECS: u64 = 60;
// Longest validity a record may be given (180 days).
pub const MAX_VALIDITY_SECS: u64 = 180 * DAY_SECS;
const DAY_SECS: u64 = 86_400;
// Longest time a number stays reserved for its last owner after the attester,
// and not the owner, deleted a live record (7 days).
pub const HOLD_SECS: u64 = 7 * DAY_SECS;
// Storage lifetime of a reservation (30 days of ledgers at 5 s each). Storage is
// counted in ledgers and `HOLD_SECS` in seconds, so this leaves room for a
// network that closes its ledgers up to four times as fast.
const HOLD_TTL_LEDGERS: u32 = 30 * DAY_LEDGERS;
// What one draw of a mark hashes. See `draw_mark`.
const DRAW_BYTES: u32 = 256 * 1024;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    // Instance: Option<Address>, the only key that may upgrade the code.
    Admin,
    // Instance: the lookup service's public key (BLS12-381 G2, uncompressed).
    LookupKey,
    // Instance: version of the lookup key; stamped on every record.
    KeyVersion,
    // Persistent: (identifier, attester) -> Record.
    Rec(BytesN<32>, Address),
    // Temporary: (identifier, attester) -> Hold, in place of a live record that
    // the attester deleted.
    Held(BytesN<32>, Address),
}

/// A number was linked or renewed.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Registered {
    #[topic]
    pub identifier: BytesN<32>,
    #[topic]
    pub attester: Address,
    pub owner: Address,
    pub mark: u32,
}

/// Its owner moved a number to another wallet.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Moved {
    #[topic]
    pub identifier: BytesN<32>,
    #[topic]
    pub attester: Address,
    pub from: Address,
    pub to: Address,
}

/// A number was unlinked.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Revoked {
    #[topic]
    pub identifier: BytesN<32>,
    #[topic]
    pub attester: Address,
    pub by: Address,
}

// What somebody who links a number brings along: nothing when they are new to
// it, their dates and their mark when it was theirs before.
struct Standing {
    owner_since: u64,
    mark: u32,
    mark_since: u64,
}

impl Standing {
    fn of_a_new_person(env: &Env, now: u64) -> Self {
        Standing {
            owner_since: now,
            mark: draw_mark(env),
            mark_since: now,
        }
    }
}

// The ledger draws the mark, so neither the person nor the attester picks it. If
// it were computed from the wallet's address, a thief could try addresses until
// one gives the same mark. The draw is no secret and does not have to be. It is
// never 0, so that 0 can mean "unknown" elsewhere.
//
// Drawing is slow on purpose. An attester that wants somebody's mark can wrap
// `register` in a contract of its own, undo it when the mark is wrong and try
// again, many times in one transaction. So a draw costs about 15 million
// instructions, the hash of `DRAW_BYTES` random bytes: next to nothing for one
// link, while a whole ledger has room for fewer than 40 of them. An app that
// shows 21 bits of the mark as three pictures is copied after about two million
// draws, which is days of everything Stellar can do. Contracts compare all 32.
fn draw_mark(env: &Env) -> u32 {
    let drawn: Bytes = env.prng().gen_len(DRAW_BYTES);
    let [a, b, c, d, ..] = env.crypto().sha256(&drawn).to_array();
    u32::from_be_bytes([a, b, c, d]).max(1)
}

// Keeps a record stored for as long as it counts.
fn keep_record(env: &Env, key: &DataKey, rec: &Record) {
    let to = ledgers_until(env, rec.expires_at);
    env.storage().persistent().extend_ttl(key, to, to);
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

// The reservation stored under `key`, unless it has ended.
fn active_hold(env: &Env, key: &DataKey) -> Option<Hold> {
    let hold: Option<Hold> = env.storage().temporary().get(key);
    hold.filter(|h| now(env) < h.until)
}

// Whether (owner, muxed_id) may link the number now, and with which standing:
// `None` for somebody who is new to it. Who had it last is in the record or,
// once the attester has deleted that, in the reservation. Never in both, because
// only deleting a record starts a reservation and coming back ends it.
fn standing_of(
    env: &Env,
    key: &DataKey,
    hold_key: &DataKey,
    owner: &Address,
    muxed_id: Option<u64>,
) -> Result<Option<Standing>, Error> {
    if let Some(last) = env.storage().persistent().get::<_, Record>(key) {
        if last.owner != *owner {
            return match not_expired(env, &last) {
                true => Err(Error::RecordTaken),
                false => Ok(None),
            };
        }
        // While a link was off, nobody saw who had the number. So after a gap the
        // wallet's own date starts again, and a payer is told about a new wallet.
        // The person is the same, and keeps the mark.
        let owner_since = match not_expired(env, &last) {
            true => last.owner_since,
            false => now(env),
        };
        // Another customer inside the same account is another person.
        return Ok((last.muxed_id == muxed_id).then_some(Standing {
            owner_since,
            mark: last.mark,
            mark_since: last.mark_since,
        }));
    }
    let Some(last) = active_hold(env, hold_key) else {
        return Ok(None);
    };
    if last.owner != *owner {
        return Err(Error::OnHold);
    }
    env.storage().temporary().remove(hold_key);
    Ok((last.muxed_id == muxed_id).then_some(Standing {
        owner_since: last.owner_since,
        mark: last.mark,
        mark_since: last.mark_since,
    }))
}

#[contract]
pub struct Directory;

#[contractimpl]
impl Directory {
    /// Without an admin the code can never change.
    // `admin`: the key allowed to upgrade the code (testnet); `None` makes the
    // contract immutable. `lookup_key`: the lookup service's BLS12-381 G2 public
    // key, published here so readers can check it. `key_version`: the version
    // stamped on every record.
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

    /// Link a number to a wallet, or renew the link. The attester and the owner approve.
    // The attester derives the identifier from a number it has checked; this
    // contract only stores what both sides signed.
    //
    // Another owner can take neither a live record nor a reserved number. The
    // same recipient (owner and muxed id) keeps its mark, and its dates as well
    // unless the link had run out: then the wallet's own date starts again.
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

        let key = DataKey::Rec(identifier.clone(), attester.clone());
        let hold_key = DataKey::Held(identifier.clone(), attester.clone());
        let standing = standing_of(&env, &key, &hold_key, &owner, muxed_id)?
            .unwrap_or_else(|| Standing::of_a_new_person(&env, t));

        let rec = Record {
            owner: owner.clone(),
            muxed_id,
            discoverable,
            verified_at: t,
            owner_since: standing.owner_since,
            expires_at,
            key_version: Self::key_version(env.clone()),
            mark: standing.mark,
            mark_since: standing.mark_since,
        };
        env.storage().persistent().set(&key, &rec);
        keep_record(&env, &key, &rec);

        Registered {
            identifier,
            attester,
            owner,
            mark: rec.mark,
        }
        .publish(&env);
        Ok(rec)
    }

    /// Move a live number to another wallet. The old and the new wallet approve.
    // The attester takes no part: the person who holds the number decides. The
    // mark stays, which is how everybody can see that the holder agreed. The
    // wallet's own date starts again, so a payer who does not know the mark still
    // gets the warning about a new wallet.
    //
    // Whoever controls the old wallet can move the number, a thief included. So
    // an app may say "moved by the wallet it had before" and never "safe".
    pub fn move_to(
        env: Env,
        attester: Address,
        identifier: BytesN<32>,
        new_owner: Address,
        new_muxed_id: Option<u64>,
    ) -> Result<Record, Error> {
        if new_owner == attester {
            return Err(Error::SelfAttestation);
        }
        let key = DataKey::Rec(identifier.clone(), attester.clone());
        let mut rec: Record = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        let from = rec.owner.clone();
        from.require_auth();
        // The same account may move the number from one customer to another, and
        // then one approval says it all.
        if new_owner != from {
            new_owner.require_auth();
        } else if new_muxed_id == rec.muxed_id {
            return Err(Error::SameRecipient);
        }
        if !not_expired(&env, &rec) {
            return Err(Error::Expired);
        }

        rec.owner = new_owner.clone();
        rec.muxed_id = new_muxed_id;
        rec.owner_since = now(&env);
        env.storage().persistent().set(&key, &rec);

        Moved {
            identifier,
            attester,
            from,
            to: new_owner,
        }
        .publish(&env);
        Ok(rec)
    }

    /// Unlink a number. Its owner or its attester approves.
    // The owner's own revoke leaves nothing behind: the number can be registered
    // again at once. When the attester deletes a live record, the number stays
    // reserved for its owner for as long as that owner had it, and at most 7
    // days. A revoke by that owner ends the reservation early.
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
                    mark: rec.mark,
                    mark_since: rec.mark_since,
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

    /// The record of a number, from the first attester of the list that has a usable one.
    // `max_age` is in seconds since `verified_at`; 0 means no age limit.
    // `NotFound`: no listed attester has a record. `Expired`: every record is
    // past its expiry or older than `max_age`. `Conflict`: usable records point
    // to different recipients. Attesters not in the list are ignored.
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

    /// The stored record, ended or not.
    pub fn get(env: Env, identifier: BytesN<32>, attester: Address) -> Option<Record> {
        env.storage()
            .persistent()
            .get(&DataKey::Rec(identifier, attester))
    }

    /// Who the number is reserved for after its attester took it offline.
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

    /// Anyone: keep the contract stored for longer.
    // The caller pays the rent, so `register` never makes an end user pay it.
    pub fn keepalive(env: Env) {
        keep_contract(&env);
    }

    /// Anyone: keep a live record stored for longer.
    // Validity is `expires_at`; this only keeps the entry readable.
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
        keep_record(&env, &key, &rec);
        Ok(())
    }

    /// Admin only: replace the contract code.
    // No function lets the admin write records, but new code could, which is why
    // a contract created without an admin can never be upgraded.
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
