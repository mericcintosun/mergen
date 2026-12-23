//! An attester that nobody holds a key to.
//!
//! The directory lists a number when an attester vouches for it. Any other attester is a
//! company with a key, and its word has to be trusted. This one is a contract. It vouches for a
//! number when Telegram itself has signed that the number belongs to the person who is linking
//! it, and for nothing else. It has no owner, no key, no list to edit and no way to change.
//!
//! Who shows what:
//!
//! 1. Telegram signs an answer: this account has this phone number, for this app, at this time,
//!    for this word (the "nonce", which the app chooses before).
//! 2. The person's own device makes a zero-knowledge proof about that answer. It says that the
//!    answer names the number behind `identifier` and the wallet `owner`. It does not say which
//!    number that is.
//! 3. This contract checks Telegram's signature and the proof. So the ledger never sees the
//!    number, and neither does a server of ours.
//!
//! What it rests on: Telegram checks numbers, this circuit, its checker, and SHA-256. Nobody
//! has audited the circuit or this contract. The checker is a beta, and the audit of its older
//! version does not cover what is used here (see the README): test network only.
//!
//! What it does not say: that a number has one identifier only. A person who puts a wrong secret
//! into the proof gets another identifier for their own number, which nobody will ever look for.
//! That is harmless when somebody pays a number they know. A contract that gives something once
//! for each number must not take this contract's word for it.
//!
//! Doc comments (three slashes) on public items become part of the deployed code, and the
//! network charges for every byte, so they are one line long here.
#![no_std]

use mergen_interface::keep_contract;
use soroban_sdk::{
    auth::{Context, ContractContext, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    panic_with_error,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, Symbol, TryFromVal, Val, Vec,
};
use ultrahonk_soroban_verifier::{Flavour, UltraHonkVerifier};

pub mod rsa;

/// The circuit this contract checks proofs of: `circuits/telegram-number`. Built in, so a
/// contract with another circuit is another contract.
const CIRCUIT: &[u8] = include_bytes!("../circuit/vk.bin");
/// How long a proof of it is, in bytes: 82 numbers of 32 bytes, and 12 more for each of the 18
/// rounds that a circuit of 2^18 rows takes. The checker works out the same from the key.
pub const PROOF_BYTES: u32 = 32 * (82 + 12 * 18);

/// How old Telegram's answer may be. It is used right after the login.
pub const MAX_AGE_SECS: u64 = 15 * 60;
/// How far ahead of the ledger's clock it may be.
pub const MAX_CLOCK_SKEW_SECS: u64 = 60;
/// How long a link lasts at most, from Telegram's answer on. Then the person shows it again:
/// numbers change hands.
pub const MAX_LINK_SECS: u64 = 31 * 86_400;

/// The first word of everything that ties an answer to a wallet.
const TIE: &[u8] = b"mergen/telegram-link/v1";

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Not a 2048-bit RSA key.
    BadKey = 1,
    /// It approves one `register` of its own directory, and nothing else.
    NotALink = 2,
    /// Telegram's answer is too old, or from the future.
    NotFresh = 3,
    /// The link would last too long.
    TooLong = 4,
    /// Telegram did not sign this.
    BadSignature = 5,
    /// The proof is not for this number, this wallet, this app and this time.
    BadProof = 6,
}

/// What stands in place of a signature.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Evidence {
    /// SHA-256 of the answer that Telegram signed.
    pub digest: BytesN<32>,
    /// When Telegram made the answer, in seconds.
    pub made_at: u64,
    /// The zero-knowledge proof about the answer.
    pub proof: Bytes,
    /// Telegram's signature.
    pub signature: BytesN<256>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// The directory it vouches in.
    pub directory: Address,
    /// The app that people log in to: the number of its Telegram bot.
    pub app: u64,
    /// Telegram's public key (RSA, 2048 bits, exponent 65537).
    pub telegram_key: BytesN<256>,
}

#[contracttype]
enum DataKey {
    Config,
    /// A number made of Telegram's key, to check signatures faster.
    Helper,
}

#[contract]
pub struct TelegramAttester;

#[contractimpl]
impl TelegramAttester {
    /// Everything is fixed here, for good.
    // When Telegram changes its key, a new contract is needed.
    pub fn __constructor(env: Env, directory: Address, app: u64, telegram_key: BytesN<256>) {
        let Some(helper) = rsa::helper(&telegram_key.to_array()) else {
            panic_with_error!(&env, Error::BadKey);
        };
        let store = env.storage().instance();
        store.set(
            &DataKey::Config,
            &Config {
                directory,
                app,
                telegram_key,
            },
        );
        store.set(&DataKey::Helper, &BytesN::from_array(&env, &helper));
    }

    /// The directory, the app and Telegram's key.
    pub fn config(env: Env) -> Config {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    /// SHA-256 of the circuit's key: which proofs count.
    pub fn circuit(env: Env) -> BytesN<32> {
        let key = Bytes::from_slice(&env, CIRCUIT);
        env.crypto().sha256(&key).to_bytes()
    }

    /// Stands for one wallet, one network and this contract.
    // The nonce of the login has to be the SHA-256 of these bytes and a secret of 16 bytes, as
    // small hexadecimal letters. So an answer that was made for one wallet is of no use to
    // another one, on another network, or for another contract.
    pub fn tie(env: Env, owner: Address) -> BytesN<32> {
        let mut text = Bytes::from_slice(&env, TIE);
        text.append(&env.ledger().network_id().into());
        text.append(&env.current_contract_address().to_xdr(&env));
        text.append(&owner.to_xdr(&env));
        env.crypto().sha256(&text).to_bytes()
    }

    /// Whether the number behind `identifier` belongs to the holder of `owner`.
    // Anyone may ask. The answer does not depend on the time.
    pub fn check(
        env: Env,
        identifier: BytesN<32>,
        owner: Address,
        evidence: Evidence,
    ) -> Result<(), Error> {
        let config = Self::config(env.clone());
        let helper: BytesN<256> = env.storage().instance().get(&DataKey::Helper).unwrap();
        if !rsa::verify(
            &config.telegram_key.to_array(),
            &helper.to_array(),
            &evidence.digest.to_array(),
            &evidence.signature.to_array(),
        ) {
            return Err(Error::BadSignature);
        }

        // The order is that of the circuit's `main`.
        let mut public = Bytes::new(&env);
        push_halves(&mut public, &evidence.digest);
        push_halves(&mut public, &identifier);
        push_halves(&mut public, &Self::tie(env.clone(), owner));
        push_number(&mut public, config.app);
        push_number(&mut public, evidence.made_at);

        if evidence.proof.len() != PROOF_BYTES {
            return Err(Error::BadProof);
        }
        // Only a proof that hides the answer counts (`Zk`). The same key fits proofs that hide
        // nothing, and such a proof could give away something of the number.
        // The checker has a code of its own for each thing that can be wrong. Here they are one.
        UltraHonkVerifier::new(&env, Flavour::Zk, &Bytes::from_slice(&env, CIRCUIT))
            .map_err(|_| Error::BadProof)?
            .verify(&evidence.proof, &public)
            .map_err(|_| Error::BadProof)
    }

    /// Anyone: keep the contract stored for longer.
    pub fn keepalive(env: Env) {
        keep_contract(&env);
    }
}

#[contractimpl]
impl CustomAccountInterface for TelegramAttester {
    type Signature = Evidence;
    type Error = Error;

    /// The network asks this when the directory needs the attester's approval.
    // Everything else the contract could be asked to approve is refused: to take a number
    // offline (`revoke` by the attester), to move money, to call anything else. The wallet
    // approves the same call on its own, so nobody can link a number to a wallet that does not
    // want it, and evidence that somebody copies is worth nothing without that wallet.
    fn __check_auth(
        env: Env,
        _payload: Hash<32>,
        evidence: Evidence,
        contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let link = link_of(&env, &contexts).ok_or(Error::NotALink)?;

        let now = env.ledger().timestamp();
        if evidence.made_at > now.saturating_add(MAX_CLOCK_SKEW_SECS)
            || now.saturating_sub(evidence.made_at) > MAX_AGE_SECS
        {
            return Err(Error::NotFresh);
        }
        if link.expires_at > evidence.made_at.saturating_add(MAX_LINK_SECS) {
            return Err(Error::TooLong);
        }
        Self::check(env, link.identifier, link.owner, evidence)
    }
}

struct Link {
    identifier: BytesN<32>,
    owner: Address,
    expires_at: u64,
}

/// The one call that this contract approves:
/// `directory.register(attester, identifier, owner, muxed_id, discoverable, expires_at, issued_at)`.
fn link_of(env: &Env, contexts: &Vec<Context>) -> Option<Link> {
    if contexts.len() != 1 {
        return None;
    }
    let Context::Contract(ContractContext {
        contract,
        fn_name,
        args,
    }) = contexts.get(0)?
    else {
        return None;
    };
    let config: Config = env.storage().instance().get(&DataKey::Config)?;
    if contract != config.directory
        || fn_name != Symbol::new(env, "register")
        || args.len() != 7
        || arg::<Address>(env, &args, 0)? != env.current_contract_address()
    {
        return None;
    }
    Some(Link {
        identifier: arg(env, &args, 1)?,
        owner: arg(env, &args, 2)?,
        expires_at: arg(env, &args, 5)?,
    })
}

fn arg<T: TryFromVal<Env, Val>>(env: &Env, args: &Vec<Val>, index: u32) -> Option<T> {
    T::try_from_val(env, &args.get(index)?).ok()
}

/// 32 bytes as two numbers of 16 bytes: one alone could be larger than the proof's field.
fn push_halves(public: &mut Bytes, value: &BytesN<32>) {
    let bytes = value.to_array();
    for half in bytes.chunks(16) {
        public.extend_from_array(&[0; 16]);
        public.extend_from_slice(half);
    }
}

fn push_number(public: &mut Bytes, value: u64) {
    public.extend_from_array(&[0; 24]);
    public.extend_from_array(&value.to_be_bytes());
}

#[cfg(test)]
mod test;
