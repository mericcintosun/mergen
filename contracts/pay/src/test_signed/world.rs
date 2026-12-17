//! The people of these tests and both contracts, on the small Stellar of
//! `mergen-testkit`: what each call looks like to the one who signs it, and how it
//! is sent.
extern crate std;

use crate::test::{dollar_token, priced};
use crate::test_rate::FakeFeed;
use crate::*;
use core::ops::Deref;
use mergen_directory::{Directory, DirectoryClient as DirClient, Error as DirError};
use mergen_testkit::{lookup_key, person, Chain, Invocation, Outcome, Person, Signed, DAY, ONE};
use soroban_sdk::vec;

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
    pub worth: Option<Worth>,
}

pub struct World {
    chain: Chain,
    pub dir: Address,
    pub pay: Address,
    pub attester: Person,
    pub owner: Person,
    pub payer: Person,
    /// Holds a key and some XLM, and is nobody's friend.
    pub thief: Person,
}

impl Deref for World {
    type Target = Chain;
    fn deref(&self) -> &Chain {
        &self.chain
    }
}

impl World {
    /// Nobody has linked a number yet, and nobody has a trustline.
    pub fn new() -> Self {
        let chain = Chain::new();
        let env = &chain.env;
        let dir = env.register(Directory, (None::<Address>, lookup_key(env), 1u32));
        let feed = env.register(FakeFeed, ());
        let tokens = vec![env, priced(&chain.xlm, "XLM"), dollar_token(&chain.dollar)];
        let pay = env.register(Pay, (dir.clone(), tokens, Some(feed)));
        World {
            attester: person(env, 1, 10 * ONE),
            owner: person(env, 2, 10 * ONE),
            payer: person(env, 3, 1_000 * ONE),
            thief: person(env, 4, 10 * ONE),
            dir,
            pay,
            chain,
        }
    }

    /// The same number every time.
    pub fn identifier(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &[3u8; 32])
    }

    /// A link for 30 days from now.
    pub fn link_of(&self, owner: &Person) -> Link {
        Link {
            identifier: self.identifier(),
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
            worth: None,
        }
    }
}

// ---------------------------------------------------------------- what people sign

impl World {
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
        self.call(&self.dir, "register", args, std::vec![])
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
        let nested = self.with_lines(self.register_call(l), &l.owner, lines);
        self.call(&self.pay, "link", args, nested)
    }

    pub fn move_call(&self, to: &Person) -> Invocation {
        let args = (
            self.attester.address.clone(),
            self.identifier(),
            to.address.clone(),
            None::<u64>,
        );
        self.call(&self.dir, "move_to", args, std::vec![])
    }

    /// `move_link`, with the calls it makes in the new owner's name.
    pub fn move_link_call(&self, to: &Person, lines: &[Address]) -> Invocation {
        let args = (
            self.attester.address.clone(),
            self.identifier(),
            to.address.clone(),
            None::<u64>,
            Vec::from_slice(&self.env, lines),
        );
        let nested = self.with_lines(self.move_call(to), &to.address, lines);
        self.call(&self.pay, "move_link", args, nested)
    }

    fn with_lines(
        &self,
        first: Invocation,
        owner: &Address,
        lines: &[Address],
    ) -> std::vec::Vec<Invocation> {
        let mut nested = std::vec![first];
        for line in lines {
            nested.push(self.call(line, "trust", (owner.clone(),), std::vec![]));
        }
        nested
    }

    pub fn revoke_call(&self, caller: &Person) -> Invocation {
        let args = (
            caller.address.clone(),
            self.attester.address.clone(),
            self.identifier(),
        );
        self.call(&self.dir, "revoke", args, std::vec![])
    }

    /// `pay`, with the one transfer it makes in the payer's name.
    pub fn pay_call(&self, p: &Payment) -> Invocation {
        let args = (
            self.payer.address.clone(),
            self.identifier(),
            vec![&self.env, self.attester.address.clone()],
            0u64,
            p.token.clone(),
            p.amount,
            p.to.clone(),
            true,
            p.note.clone(),
            p.worth.clone(),
        );
        let transfer = (self.payer.address.clone(), p.to.clone(), p.amount);
        let transfer = self.call(&p.token, "transfer", transfer, std::vec![]);
        self.call(&self.pay, "pay", args, std::vec![transfer])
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

    pub fn move_link(
        &self,
        to: &Person,
        lines: &[Address],
        signed: &[Signed],
    ) -> Outcome<(), Error> {
        self.env.set_auths(signed);
        PayClient::new(&self.env, &self.pay).try_move_link(
            &self.attester.address,
            &self.identifier(),
            &to.address,
            &None,
            &Vec::from_slice(&self.env, lines),
        )
    }

    pub fn revoke(&self, caller: &Person, signed: &[Signed]) -> Outcome<(), DirError> {
        self.env.set_auths(signed);
        DirClient::new(&self.env, &self.dir).try_revoke(
            &caller.address,
            &self.attester.address,
            &self.identifier(),
        )
    }

    pub fn pay(&self, p: &Payment, signed: &[Signed]) -> Outcome<(), Error> {
        self.env.set_auths(signed);
        PayClient::new(&self.env, &self.pay).try_pay(
            &self.payer.address,
            &self.identifier(),
            &vec![&self.env, self.attester.address.clone()],
            &0,
            &p.token,
            &p.amount,
            &p.to,
            &true,
            &p.note,
            &p.worth,
        )
    }

    /// Links the number to the owner, with both signatures.
    pub fn link_the_owner(&self) {
        let link = self.link_of(&self.owner);
        let voucher = self.sign(&self.attester, self.register_call(&link));
        let approval = self.sign(&self.owner, self.register_call(&link));
        self.register(&link, &[voucher, approval]).unwrap().unwrap();
    }

    /// The record of the one number in these tests.
    pub fn record(&self) -> Option<mergen_directory::Record> {
        DirClient::new(&self.env, &self.dir).get(&self.identifier(), &self.attester.address)
    }
}
