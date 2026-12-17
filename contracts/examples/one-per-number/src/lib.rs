//! One gift per phone number: an example of a contract that builds on the
//! Mergen directory. It uses `mergen-interface` and nothing else of Mergen, as
//! an app of yours would.
//!
//! The person signs with the wallet their number leads to. The contract looks
//! the number up, checks that it is theirs, and remembers the identifier. A
//! second claim for the same number fails, from any wallet. Nobody has to show a
//! phone number: an identifier does not reveal it.
//!
//! What it counts is numbers, not people, and only as well as the attester
//! checks them. That is why the attester is fixed here and not named by the
//! caller: anybody can vouch for themselves.
#![no_std]

use mergen_interface::DirectoryClient;
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token::TokenClient, vec, Address, BytesN,
    Env,
};

#[cfg(test)]
mod test;

/// Codes from 100 to 113 are the directory's, for example 100: the number is not linked.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The number leads to another wallet, or into a shared account.
    NotYours = 1,
    /// This number has had its gift.
    AlreadyClaimed = 2,
}

#[contracttype]
pub struct Terms {
    pub directory: Address,
    pub attester: Address,
    pub token: Address,
    pub amount: i128,
}

#[contracttype]
pub enum DataKey {
    Terms,
    Claimed(BytesN<32>),
}

#[contract]
pub struct OnePerNumber;

#[contractimpl]
impl OnePerNumber {
    /// Send the contract some of `token` afterwards: the gifts come out of its own balance.
    pub fn __constructor(
        env: Env,
        directory: Address,
        attester: Address,
        token: Address,
        amount: i128,
    ) {
        let terms = Terms {
            directory,
            attester,
            token,
            amount,
        };
        env.storage().instance().set(&DataKey::Terms, &terms);
    }

    /// One gift for `who`, if this number is theirs and has not had one.
    pub fn claim(env: Env, who: Address, identifier: BytesN<32>) -> Result<(), Error> {
        who.require_auth();
        let terms = Self::terms(env.clone());
        let directory = DirectoryClient::new(&env, &terms.directory);
        let found = directory.resolve(&identifier, &vec![&env, terms.attester], &0);
        // A number in a shared account (an exchange's) is the exchange's to sign for.
        if found.record.owner != who || found.record.muxed_id.is_some() {
            return Err(Error::NotYours);
        }

        let claimed = DataKey::Claimed(identifier);
        let store = env.storage().persistent();
        if store.has(&claimed) {
            return Err(Error::AlreadyClaimed);
        }
        store.set(&claimed, &());

        let this = env.current_contract_address();
        TokenClient::new(&env, &terms.token).transfer(&this, &who, &terms.amount);
        Ok(())
    }

    pub fn terms(env: Env) -> Terms {
        env.storage().instance().get(&DataKey::Terms).unwrap()
    }
}
