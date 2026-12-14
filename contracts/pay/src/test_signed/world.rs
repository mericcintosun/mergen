//! A small Stellar for tests: classic accounts with ed25519 keys and XLM of
//! their own, the network's XLM contract, a dollar that needs a trustline, and
//! both Mergen contracts. People sign the way wallets do.
extern crate std;

use crate::*;
use core::cell::Cell;
use ed25519_dalek::{Signer as _, SigningKey};
use mergen_directory::{Directory, DirectoryClient as DirClient, Error as DirError};
use soroban_sdk::{
    testutils::{EnvTestConfig, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        AccountEntry, AccountEntryExt, AccountId, Asset, ContractExecutable, ContractIdPreimage,
        CreateContractArgs, Hash, HashIdPreimage, HashIdPreimageSorobanAuthorizationWithAddress,
        HostFunction, InvokeContractArgs, LedgerEntry, LedgerEntryData, LedgerEntryExt, LedgerKey,
        LedgerKeyAccount, Limits, PublicKey, ScAddress, ScBytes, ScMap, ScVal, ScVec,
        SequenceNumber, SorobanAddressCredentials, SorobanAuthorizationEntry as Signed,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation as Invocation, SorobanCredentials,
        Thresholds, Uint256, VecM, WriteXdr,
    },
    Bytes, ConversionError, IntoVal, InvokeError, TryFromVal, TryIntoVal, Val,
};
use std::rc::Rc;

pub const T0: u64 = 1_800_000_000;
pub const DAY: u64 = 86_400;
/// One XLM, or one dollar.
pub const ONE: i64 = 10_000_000;
/// What every entry of an account locks up: 0.5 XLM.
const RESERVE: u32 = 5_000_000;

/// The outcome of a call: a value, one of the contract's errors, or the host's refusal.
pub type Outcome<T, E> = Result<Result<T, ConversionError>, Result<E, InvokeError>>;

/// A classic account and the only key that controls it.
pub struct Person {
    key: SigningKey,
    id: AccountId,
    pub address: Address,
}

/// The arguments of one `register` call.
#[derive(Clone)]
pub struct Link {
    pub identifier: BytesN<32>,
    pub owner: Address,
    pub muxed_id: Option<u64>,
    pub discoverable: bool,
    pub expires_at: u64,
    pub issued_at: u64,
}

/// What a payer sees and confirms.
#[derive(Clone)]
pub struct Payment {
    pub token: Address,
    pub amount: i128,
    pub to: Address,
    pub note: Option<String>,
}

pub struct World {
    pub env: Env,
    pub dir: Address,
    pub pay: Address,
    pub xlm: Address,
    pub dollar: Address,
    pub attester: Person,
    pub owner: Person,
    pub payer: Person,
    /// Holds a key and some XLM, and is nobody's friend.
    pub thief: Person,
    /// May issue dollars.
    bank: Person,
    nonce: Cell<i64>,
}

impl World {
    /// Nobody has linked a number yet, and nobody has a trustline.
    pub fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        let passphrase = Bytes::from_slice(&env, b"Test SDF Network ; September 2015");
        let network_id = env.crypto().sha256(&passphrase).to_array();
        env.ledger().with_mut(|l| {
            l.timestamp = T0;
            l.network_id = network_id;
            l.base_reserve = RESERVE;
        });

        let lookup_key = env
            .crypto()
            .bls12_381()
            .hash_to_g2(
                &Bytes::from_slice(&env, b"mergen contract tests"),
                &Bytes::from_slice(&env, b"MERGEN-TEST-ONLY-G2"),
            )
            .to_bytes();
        let dir = env.register(Directory, (None::<Address>, lookup_key, 1u32));
        let xlm: Address = env
            .host()
            .invoke_function(HostFunction::CreateContract(CreateContractArgs {
                contract_id_preimage: ContractIdPreimage::Asset(Asset::Native),
                executable: ContractExecutable::StellarAsset,
            }))
            .unwrap()
            .try_into_val(&env)
            .unwrap();
        let bank = person(&env, 5, 10 * ONE);
        let dollar = env
            .register_stellar_asset_contract_v2(bank.address.clone())
            .address();
        let tokens = vec![&env, xlm.clone(), dollar.clone()];
        let pay = env.register(Pay, (dir.clone(), tokens));

        World {
            attester: person(&env, 1, 10 * ONE),
            owner: person(&env, 2, 10 * ONE),
            payer: person(&env, 3, 1_000 * ONE),
            thief: person(&env, 4, 10 * ONE),
            bank,
            env,
            dir,
            pay,
            xlm,
            dollar,
            nonce: Cell::new(0),
        }
    }

    pub fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    pub fn wait(&self, secs: u64) {
        self.env.ledger().set_timestamp(self.now() + secs);
    }

    /// The same number every time, for 30 days from now.
    pub fn link_of(&self, owner: &Person) -> Link {
        Link {
            identifier: BytesN::from_array(&self.env, &[3u8; 32]),
            owner: owner.address.clone(),
            muxed_id: None,
            discoverable: true,
            expires_at: self.now() + 30 * DAY,
            issued_at: self.now(),
        }
    }

    pub fn payment(&self, token: &Address, amount: i64) -> Payment {
        Payment {
            token: token.clone(),
            amount: amount.into(),
            to: self.owner.address.clone(),
            note: Some(String::from_str(&self.env, "Lunch")),
        }
    }
}

/// Puts an account on the ledger, the way a new wallet looks there.
pub fn person(env: &Env, seed: u8, xlm: i64) -> Person {
    let key = SigningKey::from_bytes(&[seed; 32]);
    let public_key = Uint256(key.verifying_key().to_bytes());
    let id = AccountId(PublicKey::PublicKeyTypeEd25519(public_key));
    let account = AccountEntry {
        account_id: id.clone(),
        balance: xlm,
        seq_num: SequenceNumber(0),
        num_sub_entries: 0,
        inflation_dest: None,
        flags: 0,
        home_domain: Default::default(),
        thresholds: Thresholds([1, 0, 0, 0]),
        signers: VecM::default(),
        ext: AccountEntryExt::V0,
    };
    let entry = LedgerEntry {
        last_modified_ledger_seq: 0,
        data: LedgerEntryData::Account(account),
        ext: LedgerEntryExt::V0,
    };
    env.host()
        .add_ledger_entry(&Rc::new(ledger_key(&id)), &Rc::new(entry), None)
        .unwrap();
    let address = ScAddress::Account(id.clone()).try_into_val(env).unwrap();
    Person { key, id, address }
}

fn ledger_key(id: &AccountId) -> LedgerKey {
    LedgerKey::Account(LedgerKeyAccount {
        account_id: id.clone(),
    })
}

// ---------------------------------------------------------------- what people sign

impl World {
    fn invocation(
        &self,
        contract: &Address,
        function: &str,
        args: impl IntoVal<Env, Vec<Val>>,
        nested: std::vec::Vec<Invocation>,
    ) -> Invocation {
        let args: Vec<Val> = args.into_val(&self.env);
        let args: std::vec::Vec<ScVal> = args
            .iter()
            .map(|arg| ScVal::try_from_val(&self.env, &arg).unwrap())
            .collect();
        Invocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: contract.into(),
                function_name: function.try_into().unwrap(),
                args: args.try_into().unwrap(),
            }),
            sub_invocations: nested.try_into().unwrap(),
        }
    }

    pub fn register_call(&self, l: &Link) -> Invocation {
        let args = (
            self.attester.address.clone(),
            l.identifier.clone(),
            l.owner.clone(),
            l.muxed_id,
            l.discoverable,
            l.expires_at,
            l.issued_at,
        );
        self.invocation(&self.dir, "register", args, std::vec![])
    }

    /// `link`, with the calls it makes in the owner's name.
    pub fn link_call(&self, l: &Link, lines: &[Address]) -> Invocation {
        let args = (
            self.attester.address.clone(),
            l.identifier.clone(),
            l.owner.clone(),
            l.muxed_id,
            l.discoverable,
            l.expires_at,
            l.issued_at,
            Vec::from_slice(&self.env, lines),
        );
        let mut nested = std::vec![self.register_call(l)];
        for line in lines {
            nested.push(self.invocation(line, "trust", (l.owner.clone(),), std::vec![]));
        }
        self.invocation(&self.pay, "link", args, nested)
    }

    pub fn revoke_call(&self, caller: &Person) -> Invocation {
        let identifier = self.link_of(caller).identifier;
        let args = (
            caller.address.clone(),
            self.attester.address.clone(),
            identifier,
        );
        self.invocation(&self.dir, "revoke", args, std::vec![])
    }

    /// `pay`, with the one transfer it makes in the payer's name.
    pub fn pay_call(&self, p: &Payment) -> Invocation {
        let args = (
            self.payer.address.clone(),
            self.link_of(&self.owner).identifier,
            vec![&self.env, self.attester.address.clone()],
            0u64,
            p.token.clone(),
            p.amount,
            p.to.clone(),
            true,
            p.note.clone(),
        );
        let transfer = (self.payer.address.clone(), p.to.clone(), p.amount);
        let transfer = self.invocation(&p.token, "transfer", transfer, std::vec![]);
        self.invocation(&self.pay, "pay", args, std::vec![transfer])
    }

    /// `who` approves one call with everything under it, once.
    pub fn sign(&self, who: &Person, call: Invocation) -> Signed {
        let nonce = self.nonce.replace(self.nonce.get() + 1);
        let address = ScAddress::Account(who.id.clone());
        let signature_expiration_ledger = self.env.ledger().sequence() + 100;
        let preimage = HashIdPreimage::SorobanAuthorizationWithAddress(
            HashIdPreimageSorobanAuthorizationWithAddress {
                network_id: Hash(self.env.ledger().get().network_id),
                nonce,
                signature_expiration_ledger,
                address: address.clone(),
                invocation: call.clone(),
            },
        );
        let preimage = Bytes::from_slice(&self.env, &preimage.to_xdr(Limits::none()).unwrap());
        let digest = self.env.crypto().sha256(&preimage).to_array();

        let field = |name: &str, value: &[u8]| {
            let value = ScBytes(value.to_vec().try_into().unwrap());
            (ScVal::Symbol(name.try_into().unwrap()), ScVal::Bytes(value))
        };
        let signature = ScMap::sorted_from([
            field("public_key", &who.key.verifying_key().to_bytes()),
            field("signature", &who.key.sign(&digest).to_bytes()),
        ]);
        let signatures = std::vec![ScVal::Map(Some(signature.unwrap()))];
        Signed {
            credentials: SorobanCredentials::AddressV2(SorobanAddressCredentials {
                address,
                nonce,
                signature_expiration_ledger,
                signature: ScVal::Vec(Some(ScVec(signatures.try_into().unwrap()))),
            }),
            root_invocation: call,
        }
    }
}

// ---------------------------------------------------------------- what is sent

impl World {
    pub fn register(
        &self,
        l: &Link,
        signed: &[Signed],
    ) -> Outcome<mergen_directory::Record, DirError> {
        self.env.set_auths(signed);
        DirClient::new(&self.env, &self.dir).try_register(
            &self.attester.address,
            &l.identifier,
            &l.owner,
            &l.muxed_id,
            &l.discoverable,
            &l.expires_at,
            &l.issued_at,
        )
    }

    pub fn link(&self, l: &Link, lines: &[Address], signed: &[Signed]) -> Outcome<(), Error> {
        self.env.set_auths(signed);
        PayClient::new(&self.env, &self.pay).try_link(
            &self.attester.address,
            &l.identifier,
            &l.owner,
            &l.muxed_id,
            &l.discoverable,
            &l.expires_at,
            &l.issued_at,
            &Vec::from_slice(&self.env, lines),
        )
    }

    pub fn revoke(&self, caller: &Person, signed: &[Signed]) -> Outcome<(), DirError> {
        self.env.set_auths(signed);
        DirClient::new(&self.env, &self.dir).try_revoke(
            &caller.address,
            &self.attester.address,
            &self.link_of(caller).identifier,
        )
    }

    pub fn pay(&self, p: &Payment, signed: &[Signed]) -> Outcome<(), Error> {
        self.env.set_auths(signed);
        PayClient::new(&self.env, &self.pay).try_pay(
            &self.payer.address,
            &self.link_of(&self.owner).identifier,
            &vec![&self.env, self.attester.address.clone()],
            &0,
            &p.token,
            &p.amount,
            &p.to,
            &true,
            &p.note,
        )
    }

    /// Links the number to the owner, with both signatures.
    pub fn link_the_owner(&self) {
        let link = self.link_of(&self.owner);
        let voucher = self.sign(&self.attester, self.register_call(&link));
        let approval = self.sign(&self.owner, self.register_call(&link));
        self.register(&link, &[voucher, approval]).unwrap().unwrap();
    }

    /// Opens a line for `who` and puts `amount` dollars on it.
    pub fn give_dollars(&self, who: &Person, amount: i64) {
        let amount = i128::from(amount);
        let client = StellarAssetClient::new(&self.env, &self.dollar);
        let trust = (who.address.clone(),);
        let trust = self.invocation(&self.dollar, "trust", trust, std::vec![]);
        self.env.set_auths(&[self.sign(who, trust)]);
        client.trust(&who.address);
        let mint = (who.address.clone(), amount);
        let mint = self.invocation(&self.dollar, "mint", mint, std::vec![]);
        self.env.set_auths(&[self.sign(&self.bank, mint)]);
        client.mint(&who.address, &amount);
    }
}

// ---------------------------------------------------------------- what the ledger says

impl World {
    /// The record of the one number in these tests.
    pub fn record(&self) -> Option<mergen_directory::Record> {
        let identifier = self.link_of(&self.owner).identifier;
        DirClient::new(&self.env, &self.dir).get(&identifier, &self.attester.address)
    }

    pub fn balance(&self, token: &Address, who: &Person) -> i64 {
        let balance = TokenClient::new(&self.env, token).balance(&who.address);
        balance.try_into().unwrap()
    }

    /// How many trustlines `who` has. Accounts hold nothing else in these tests.
    pub fn lines(&self, who: &Person) -> u32 {
        let entry = self
            .env
            .host()
            .get_ledger_entry(&Rc::new(ledger_key(&who.id)));
        match &entry.unwrap().unwrap().0.data {
            LedgerEntryData::Account(account) => account.num_sub_entries,
            other => panic!("not an account: {other:?}"),
        }
    }
}
