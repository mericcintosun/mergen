//! A small Stellar for tests: classic accounts with ed25519 keys and XLM of
//! their own, the network's XLM contract, and a dollar that needs a trustline.
//! People sign the way wallets do and the host checks every signature: nothing
//! is mocked.
use core::cell::Cell;
use ed25519_dalek::{Signer as _, SigningKey};
use soroban_sdk::{
    testutils::{EnvTestConfig, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    xdr::{
        AccountEntry, AccountEntryExt, AccountId, Asset, ContractExecutable, ContractIdPreimage,
        CreateContractArgs, Hash, HashIdPreimage, HashIdPreimageSorobanAuthorizationWithAddress,
        HostFunction, InvokeContractArgs, LedgerEntry, LedgerEntryData, LedgerEntryExt, LedgerKey,
        LedgerKeyAccount, Limits, PublicKey, ScAddress, ScBytes, ScMap, ScVal, ScVec,
        SequenceNumber, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, Thresholds,
        Uint256, VecM, WriteXdr,
    },
    Address, Bytes, BytesN, ConversionError, Env, IntoVal, InvokeError, TryFromVal, TryIntoVal,
    Val, Vec,
};
use std::rc::Rc;

pub use soroban_sdk::xdr::{
    SorobanAuthorizationEntry as Signed, SorobanAuthorizedInvocation as Invocation,
};

pub const T0: u64 = 1_800_000_000;
pub const DAY: u64 = 86_400;
/// One XLM, or one dollar.
pub const ONE: i64 = 10_000_000;
/// What every entry of an account locks up: 0.5 XLM.
const RESERVE: u32 = 5_000_000;

/// The outcome of a call: a value, one of the contract's errors, or the host's refusal.
pub type Outcome<T, E> = Result<Result<T, ConversionError>, Result<E, InvokeError>>;

/// The host refused a signature, so no rule of a contract had its say.
pub fn assert_not_approved<T: core::fmt::Debug, E: core::fmt::Debug>(r: Outcome<T, E>) {
    assert!(matches!(r, Err(Err(InvokeError::Abort))), "{r:?}");
}

/// The same signature, on another call.
pub fn put_on(call: &Invocation, mut signed: Signed) -> Signed {
    signed.root_invocation = call.clone();
    signed
}

/// A valid G2 point for tests only. Not a real lookup key.
pub fn lookup_key(env: &Env) -> BytesN<192> {
    env.crypto()
        .bls12_381()
        .hash_to_g2(
            &Bytes::from_slice(env, b"mergen contract tests"),
            &Bytes::from_slice(env, b"MERGEN-TEST-ONLY-G2"),
        )
        .to_bytes()
}

/// A classic account and the only key that controls it.
pub struct Person {
    key: SigningKey,
    id: AccountId,
    pub address: Address,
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

/// The network, its XLM, and a dollar that a bank issues.
pub struct Chain {
    pub env: Env,
    pub xlm: Address,
    pub dollar: Address,
    bank: Person,
    nonce: Cell<i64>,
}

impl Default for Chain {
    fn default() -> Self {
        Self::new()
    }
}

impl Chain {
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
        Chain {
            env,
            xlm,
            dollar,
            bank,
            nonce: Cell::new(0),
        }
    }

    pub fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    pub fn wait(&self, secs: u64) {
        self.env.ledger().set_timestamp(self.now() + secs);
    }

    /// One call with everything it does in the signer's name, as a wallet shows it.
    pub fn call(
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
        SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: contract.into(),
                function_name: function.try_into().unwrap(),
                args: args.try_into().unwrap(),
            }),
            sub_invocations: nested.try_into().unwrap(),
        }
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
        SorobanAuthorizationEntry {
            credentials: SorobanCredentials::AddressV2(SorobanAddressCredentials {
                address,
                nonce,
                signature_expiration_ledger,
                signature: ScVal::Vec(Some(ScVec(signatures.try_into().unwrap()))),
            }),
            root_invocation: call,
        }
    }

    /// A contract approves one call with everything under it, once. It has no key: what stands
    /// in place of a signature is whatever its own `__check_auth` wants to see.
    pub fn approve(
        &self,
        contract: &Address,
        evidence: impl IntoVal<Env, Val>,
        call: Invocation,
    ) -> Signed {
        let evidence: Val = evidence.into_val(&self.env);
        SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: contract.into(),
                nonce: self.nonce.replace(self.nonce.get() + 1),
                signature_expiration_ledger: self.env.ledger().sequence() + 100,
                signature: ScVal::try_from_val(&self.env, &evidence).unwrap(),
            }),
            root_invocation: call,
        }
    }

    /// `who` opens a line for dollars.
    pub fn open_line(&self, who: &Person) {
        let trust = self.call(&self.dollar, "trust", (who.address.clone(),), std::vec![]);
        self.env.set_auths(&[self.sign(who, trust)]);
        StellarAssetClient::new(&self.env, &self.dollar).trust(&who.address);
    }

    /// Opens a line for `who` and puts `amount` dollars on it.
    pub fn give_dollars(&self, who: &Person, amount: i64) {
        self.open_line(who);
        let amount = i128::from(amount);
        let mint = (who.address.clone(), amount);
        let mint = self.call(&self.dollar, "mint", mint, std::vec![]);
        self.env.set_auths(&[self.sign(&self.bank, mint)]);
        StellarAssetClient::new(&self.env, &self.dollar).mint(&who.address, &amount);
    }

    pub fn balance(&self, token: &Address, of: &Address) -> i64 {
        let balance = TokenClient::new(&self.env, token).balance(of);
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
