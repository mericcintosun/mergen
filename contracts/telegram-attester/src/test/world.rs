//! What these tests take place in: the small Stellar of `mergen-testkit`, the real directory, the
//! contract under test, a person with a number and a thief. And what the pretend Telegram has
//! signed for that person, with the proofs about it.
extern crate std;

use crate::*;
use core::ops::Deref;
use mergen_directory::{Directory, DirectoryClient, Error as DirError, Record};
use mergen_testkit::{
    assert_not_approved, lookup_key, person, Chain, Invocation, Outcome, Person, Signed, DAY, ONE,
    T0,
};
use soroban_sdk::{
    xdr::{ContractId, Hash as Id, ScAddress},
    IntoVal, InvokeError, TryIntoVal,
};

// These values stand in scripts/telegram-fixtures.mjs as well, which makes the files. A proof is
// about all of them, so none can be changed here alone.

/// The app at the pretend Telegram, and its public key.
pub const APP: u64 = 1_234_567_890;
pub const TELEGRAM_KEY: [u8; 256] = *include_bytes!("../fixtures/telegram-key.bin");
/// Where the contract is. The proofs were made for this address.
pub const CONTRACT: [u8; 32] = [0x7e; 32];
/// The key of the person who logs in, as `person` takes it.
const OWNER: u8 = 2;
/// +1 212 555 0100, a number for fiction, and the secret behind its identifier.
pub const NUMBER: u64 = 12_125_550_100;
const PEPPER: [u8; 32] = [9; 32];
const KEY_VERSION: u32 = 1;

/// One login: what Telegram signed, and the proof about it.
pub struct Login {
    pub made_at: u64,
    /// SHA-256 of what Telegram signed (32 bytes), its signature (256) and the proof.
    file: &'static [u8],
}

pub const FIRST: Login = Login {
    made_at: T0,
    file: include_bytes!("../fixtures/link.bin"),
};
/// The same person and wallet, 25 days later.
pub const SECOND: Login = Login {
    made_at: T0 + 25 * DAY,
    file: include_bytes!("../fixtures/renewal.bin"),
};

/// The first login once more, with a proof that hides nothing: 8,480 bytes. Barretenberg makes
/// that kind for the same circuit and the same key when it is asked with `disableZk: true`
/// ("evm-no-zk" in bb.js), where packages/telegram-proof asks with `false`. Everything else is as
/// scripts/telegram-fixtures.mjs makes link.bin.
pub const FIRST_NOT_HIDING: Login = Login {
    made_at: T0,
    file: include_bytes!("../fixtures/link-not-hiding.bin"),
};

/// The arguments of one `register` call.
#[derive(Clone)]
pub struct Link {
    pub attester: Address,
    pub identifier: BytesN<32>,
    pub owner: Address,
    pub muxed_id: Option<u64>,
    pub discoverable: bool,
    pub expires_at: u64,
    pub issued_at: u64,
}

pub struct World {
    chain: Chain,
    pub dir: Address,
    /// The contract under test.
    pub telegram: Address,
    /// Has the number, and logged in with Telegram.
    pub owner: Person,
    pub thief: Person,
}

impl Deref for World {
    type Target = Chain;
    fn deref(&self) -> &Chain {
        &self.chain
    }
}

pub fn contract_at(env: &Env, id: [u8; 32]) -> Address {
    ScAddress::Contract(ContractId(Id(id)))
        .try_into_val(env)
        .unwrap()
}

/// What the number is stored under: SHA-256 of a name, the key's version, the secret and the
/// digits as a number of 7 bytes.
pub fn identifier_of(env: &Env, number: u64) -> BytesN<32> {
    let mut text = Bytes::from_slice(env, b"mergen/v2/id");
    text.extend_from_array(&KEY_VERSION.to_be_bytes());
    text.extend_from_array(&PEPPER);
    text.extend_from_slice(&number.to_be_bytes()[1..]);
    env.crypto().sha256(&text).to_bytes()
}

impl World {
    /// The first login has just happened, and nobody has linked a number yet.
    pub fn new() -> Self {
        Self::with_app(APP)
    }

    /// The same, but the contract was made for this app.
    pub fn with_app(app: u64) -> Self {
        let chain = Chain::new();
        let env = &chain.env;
        let dir = env.register(Directory, (None::<Address>, lookup_key(env), KEY_VERSION));
        let telegram = contract_at(env, CONTRACT);
        let key = BytesN::from_array(env, &TELEGRAM_KEY);
        env.register_at(&telegram, TelegramAttester, (dir.clone(), app, key));
        World {
            owner: person(env, OWNER, 10 * ONE),
            thief: person(env, 4, 10 * ONE),
            dir,
            telegram,
            chain,
        }
    }

    pub fn client(&self) -> TelegramAttesterClient<'_> {
        TelegramAttesterClient::new(&self.env, &self.telegram)
    }

    pub fn directory(&self) -> DirectoryClient<'_> {
        DirectoryClient::new(&self.env, &self.dir)
    }

    pub fn identifier(&self) -> BytesN<32> {
        identifier_of(&self.env, NUMBER)
    }

    /// The record of the number, if the contract has vouched for one.
    pub fn record(&self) -> Option<Record> {
        self.directory().get(&self.identifier(), &self.telegram)
    }

    /// The person's number and wallet, for 30 days from the login on, sent now.
    pub fn link_of(&self, login: &Login) -> Link {
        Link {
            attester: self.telegram.clone(),
            identifier: self.identifier(),
            owner: self.owner.address.clone(),
            muxed_id: None,
            discoverable: true,
            expires_at: login.made_at + 30 * DAY,
            issued_at: self.now(),
        }
    }

    pub fn evidence_of(&self, login: &Login) -> Evidence {
        let evidence = self.evidence_in(login);
        // The key and the proofs have to be of one making. With a key that the checker cannot
        // read, or a proof of another length, the contract refuses whatever a test asks, and no
        // refusal would show anything.
        let key = Bytes::from_slice(&self.env, CIRCUIT);
        assert!(
            UltraHonkVerifier::new(&self.env, Flavour::Zk, &key).is_ok(),
            "the checker cannot read circuit/vk.bin: `pnpm circuit:build` has to write it again"
        );
        assert_eq!(
            evidence.proof.len(),
            PROOF_BYTES,
            "a proof of another length: scripts/telegram-fixtures.mjs has to make the files again"
        );
        evidence
    }

    /// What is in a login's file, whatever its proof is like.
    pub fn evidence_in(&self, login: &Login) -> Evidence {
        let (digest, rest) = login.file.split_first_chunk().unwrap();
        let (signature, proof) = rest.split_first_chunk().unwrap();
        Evidence {
            digest: BytesN::from_array(&self.env, digest),
            made_at: login.made_at,
            proof: Bytes::from_slice(&self.env, proof),
            signature: BytesN::from_array(&self.env, signature),
        }
    }

    // ---- What is approved, and what is sent.

    pub fn register_args(&self, l: &Link) -> Vec<Val> {
        (
            l.attester.clone(),
            l.identifier.clone(),
            l.owner.clone(),
            l.muxed_id,
            l.discoverable,
            l.expires_at,
            l.issued_at,
        )
            .into_val(&self.env)
    }

    pub fn register_call(&self, l: &Link) -> Invocation {
        self.call(&self.dir, "register", self.register_args(l), std::vec![])
    }

    pub fn register(&self, l: &Link, approvals: &[Signed]) -> Outcome<Record, DirError> {
        self.env.set_auths(approvals);
        self.directory().try_register(
            &l.attester,
            &l.identifier,
            &l.owner,
            &l.muxed_id,
            &l.discoverable,
            &l.expires_at,
            &l.issued_at,
        )
    }

    /// The owner of the link signs it with a real key, the contract is shown the evidence, and
    /// the call is sent.
    pub fn link(&self, l: &Link, evidence: &Evidence) -> Outcome<Record, DirError> {
        let owner = [&self.owner, &self.thief]
            .into_iter()
            .find(|who| who.address == l.owner)
            .unwrap();
        let vouches = self.approve(&l.attester, evidence.clone(), self.register_call(l));
        let agrees = self.sign(owner, self.register_call(l));
        self.register(l, &[vouches, agrees])
    }

    /// Asks a contract for its approval, the way the network does. Inside `register` the network
    /// says only that somebody did not approve, and here the contract says why.
    pub fn ask(
        &self,
        contract: &Address,
        evidence: &Evidence,
        contexts: &[Context],
    ) -> Result<(), Result<Error, InvokeError>> {
        self.env.try_invoke_contract_check_auth(
            contract,
            &BytesN::from_array(&self.env, &[1; 32]),
            evidence.into_val(&self.env),
            &Vec::from_slice(&self.env, contexts),
        )
    }

    /// The contract refuses this link for this reason, and nothing is written.
    pub fn assert_refused(&self, l: &Link, evidence: &Evidence, why: Error) {
        let context = context(&self.env, &self.dir, "register", self.register_args(l));
        assert_eq!(self.ask(&l.attester, evidence, &[context]), Err(Ok(why)));
        let before = self.directory().get(&l.identifier, &l.attester);
        assert_not_approved(self.link(l, evidence));
        assert_eq!(self.directory().get(&l.identifier, &l.attester), before);
    }
}

/// One call, as the network describes it to a contract that has to approve it.
pub fn context(
    env: &Env,
    contract: &Address,
    function: &str,
    args: impl IntoVal<Env, Vec<Val>>,
) -> Context {
    Context::Contract(ContractContext {
        contract: contract.clone(),
        fn_name: Symbol::new(env, function),
        args: args.into_val(env),
    })
}
