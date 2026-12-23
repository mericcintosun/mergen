//! The contract as the network uses it. The directory asks it for its approval, it looks at
//! Telegram's signature and at the proof, and the wallet approves with a real ed25519 key:
//! nothing is mocked. The proofs were made by scripts/telegram-fixtures.mjs.
extern crate std;

mod world;

use crate::*;
use mergen_directory::Directory;
use mergen_testkit::{assert_not_approved, lookup_key, DAY, ONE, T0};
use soroban_sdk::{
    auth::{
        ContractExecutable, CreateContractHostFnContext, CreateContractWithConstructorHostFnContext,
    },
    map,
    testutils::{storage::Instance as _, Ledger as _},
    token::TokenClient,
    vec,
    xdr::{
        AccountId, HostFunction, InvokeHostFunctionOp, Limits, PublicKey, ScAddress,
        SorobanAuthorizedFunction, WriteXdr,
    },
    IntoVal,
};
use std::slice::from_ref;
use world::{
    context, contract_at, identifier_of, Link, World, APP, CONTRACT, FIRST, FIRST_NOT_HIDING,
    NUMBER, SECOND, TELEGRAM_KEY,
};

/// The same bytes with one bit of them turned.
fn turned<const N: usize>(bytes: &BytesN<N>, at: usize) -> BytesN<N> {
    let mut array = bytes.to_array();
    array[at] ^= 1;
    BytesN::from_array(&bytes.env().clone(), &array)
}

// ---------------------------------------------------------------- the whole way

#[test]
fn telegrams_signature_and_a_proof_link_a_number() {
    let w = World::new();
    // The person has logged in, and the proof takes their device a moment.
    w.wait(15);
    let record = w.link(&w.link_of(&FIRST), &w.evidence_of(&FIRST));
    let record = record.unwrap().unwrap();
    assert_eq!(record.owner, w.owner.address);
    assert_eq!((record.owner_since, record.mark_since), (T0 + 15, T0 + 15));
    assert_eq!(record.expires_at, T0 + 30 * DAY);

    // Anybody who knows the number finds the wallet, and who vouches for it.
    let attesters = vec![&w.env, w.telegram.clone()];
    let found = w.directory().resolve(&w.identifier(), &attesters, &0);
    assert_eq!((found.attester, found.record), (w.telegram.clone(), record));
}

#[test]
fn a_renewal_by_the_same_owner_keeps_the_mark() {
    let w = World::new();
    let first = w.link(&w.link_of(&FIRST), &w.evidence_of(&FIRST));
    let first = first.unwrap().unwrap();
    // A link lasts a month, so the person logs in again before that.
    w.wait(25 * DAY + 20);
    w.assert_refused(&w.link_of(&FIRST), &w.evidence_of(&FIRST), Error::NotFresh);
    let again = w.link(&w.link_of(&SECOND), &w.evidence_of(&SECOND));
    let again = again.unwrap().unwrap();
    assert_eq!((again.mark, again.mark_since), (first.mark, T0));
    assert_eq!((again.owner_since, again.verified_at), (T0, w.now()));
    assert_eq!(again.expires_at, T0 + 55 * DAY);
}

#[test]
fn a_link_takes_the_evidence_and_the_owners_signature() {
    let w = World::new();
    let link = w.link_of(&FIRST);
    let call = || w.register_call(&link);
    let vouches = w.approve(&w.telegram, w.evidence_of(&FIRST), call());
    let agrees = w.sign(&w.owner, call());
    assert_not_approved(w.register(&link, &[]));
    assert_not_approved(w.register(&link, from_ref(&agrees)));
    // Everybody can read the evidence of others. It links nothing without their wallet.
    assert_not_approved(w.register(&link, from_ref(&vouches)));
    let thief = w.sign(&w.thief, call());
    assert_not_approved(w.register(&link, &[vouches.clone(), thief]));
    assert_eq!(w.record(), None);

    let both = [vouches, agrees];
    assert!(w.register(&link, &both).is_ok());
    // Each approval works once.
    assert_not_approved(w.register(&link, &both));
}

#[test]
fn the_owner_alone_decides_what_the_evidence_does_not_say() {
    // The contract looks at the number, the wallet and the end of the link. The rest of the
    // call is the owner's business, and the owner's signature covers it.
    let w = World::new();
    let evidence = w.evidence_of(&FIRST);
    let link = w.link_of(&FIRST);
    let other = Link {
        muxed_id: Some(7),
        discoverable: false,
        expires_at: T0 + DAY,
        ..link.clone()
    };
    let vouches = w.approve(&w.telegram, evidence.clone(), w.register_call(&other));
    let agrees = w.sign(&w.owner, w.register_call(&link));
    assert_not_approved(w.register(&other, &[vouches, agrees]));
    let record = w.link(&other, &evidence).unwrap().unwrap();
    assert_eq!((record.muxed_id, record.discoverable), (Some(7), false));
}

// ---------------------------------------------------------------- whose evidence it is

#[test]
fn evidence_for_one_wallet_is_worth_nothing_to_another() {
    let w = World::new();
    let stolen = Link {
        owner: w.thief.address.clone(),
        ..w.link_of(&FIRST)
    };
    w.assert_refused(&stolen, &w.evidence_of(&FIRST), Error::BadProof);
}

#[test]
fn evidence_for_one_number_is_worth_nothing_for_another() {
    let w = World::new();
    for identifier in [
        identifier_of(&w.env, NUMBER + 1),
        turned(&w.identifier(), 0),
        turned(&w.identifier(), 31),
    ] {
        let link = Link {
            identifier,
            ..w.link_of(&FIRST)
        };
        w.assert_refused(&link, &w.evidence_of(&FIRST), Error::BadProof);
    }
}

#[test]
fn an_answer_for_another_app_is_refused() {
    let w = World::with_app(APP + 1);
    w.assert_refused(&w.link_of(&FIRST), &w.evidence_of(&FIRST), Error::BadProof);
}

#[test]
fn evidence_for_one_contract_is_worth_nothing_at_another() {
    let w = World::new();
    let copy = w.env.register(
        TelegramAttester,
        (w.dir.clone(), APP, w.client().config().telegram_key),
    );
    let link = Link {
        attester: copy,
        ..w.link_of(&FIRST)
    };
    w.assert_refused(&link, &w.evidence_of(&FIRST), Error::BadProof);
}

#[test]
fn evidence_for_one_network_is_worth_nothing_on_another() {
    let w = World::new();
    w.env.ledger().with_mut(|l| l.network_id = [1; 32]);
    w.assert_refused(&w.link_of(&FIRST), &w.evidence_of(&FIRST), Error::BadProof);
}

#[test]
fn it_vouches_in_its_own_directory_only() {
    let mut w = World::new();
    let key = lookup_key(&w.env);
    w.dir = w.env.register(Directory, (None::<Address>, key, 1u32));
    w.assert_refused(&w.link_of(&FIRST), &w.evidence_of(&FIRST), Error::NotALink);
}

// ---------------------------------------------------------------- time

#[test]
fn an_answer_counts_for_fifteen_minutes() {
    let w = World::new();
    let evidence = w.evidence_of(&FIRST);
    let at = |time| {
        w.env.ledger().set_timestamp(time);
        w.link_of(&FIRST)
    };
    // The ledger's clock can be behind Telegram's, by a minute at most.
    w.assert_refused(&at(T0 - 61), &evidence, Error::NotFresh);
    assert!(w.link(&at(T0 - 60), &evidence).is_ok());
    assert!(w.link(&at(T0 + 15 * 60), &evidence).is_ok());
    w.assert_refused(&at(T0 + 15 * 60 + 1), &evidence, Error::NotFresh);
}

#[test]
fn nobody_can_say_that_an_old_answer_is_new() {
    let w = World::new();
    w.wait(DAY);
    for made_at in [w.now(), 0, u64::MAX] {
        let evidence = Evidence {
            made_at,
            ..w.evidence_of(&FIRST)
        };
        // The time stands in what Telegram signed, and the proof is about that.
        let why = match made_at == w.now() {
            true => Error::BadProof,
            false => Error::NotFresh,
        };
        w.assert_refused(&w.link_of(&FIRST), &evidence, why);
    }
}

#[test]
fn a_link_ends_at_most_31_days_after_the_answer() {
    let w = World::new();
    let evidence = w.evidence_of(&FIRST);
    // The days count from the answer on, not from the moment the link is sent.
    w.wait(10 * 60);
    let until = |expires_at| Link {
        expires_at,
        ..w.link_of(&FIRST)
    };
    for too_long in [T0 + 31 * DAY + 1, T0 + 90 * DAY, u64::MAX] {
        w.assert_refused(&until(too_long), &evidence, Error::TooLong);
    }
    assert!(w.link(&until(T0 + 31 * DAY), &evidence).is_ok());
}

// ---------------------------------------------------------------- changed evidence

#[test]
fn telegram_has_to_have_signed_exactly_this_answer() {
    let w = World::new();
    let (good, other) = (w.evidence_of(&FIRST), w.evidence_of(&SECOND));
    let mut changed = std::vec![
        Evidence {
            digest: other.digest,
            ..good.clone()
        },
        Evidence {
            signature: other.signature,
            ..good.clone()
        },
    ];
    changed.extend([0, 31].map(|at| Evidence {
        digest: turned(&good.digest, at),
        ..good.clone()
    }));
    changed.extend([0, 100, 255].map(|at| Evidence {
        signature: turned(&good.signature, at),
        ..good.clone()
    }));
    for evidence in &changed {
        w.assert_refused(&w.link_of(&FIRST), evidence, Error::BadSignature);
    }
}

#[test]
fn the_proof_has_to_be_about_this_answer() {
    let w = World::new();
    let (good, other) = (w.evidence_of(&FIRST), w.evidence_of(&SECOND));
    let changed = [
        // Telegram signed both answers. Each has a proof of its own.
        Evidence {
            proof: other.proof,
            ..good.clone()
        },
        Evidence {
            digest: other.digest,
            signature: other.signature,
            ..good.clone()
        },
        Evidence {
            made_at: good.made_at + 1,
            ..good.clone()
        },
    ];
    w.wait(1);
    for evidence in &changed {
        w.assert_refused(&w.link_of(&FIRST), evidence, Error::BadProof);
    }
}

/// The parts of a proof, in fields of 32 bytes: the first field of each, how many there are, and
/// whether they are points (2 fields each) or numbers. The checker reads them in this order
/// (`load_proof` in its src/proof.rs). How many rounds there are depends on the circuit: ours has
/// 2^18 rows, so 18.
const PARTS: [(usize, usize, bool); 14] = [
    (0, 8, false),  // the pairing object: nothing but zeros, as the circuit checks no proof
    (8, 2, true),   // the point of the masking
    (10, 18, true), // what the prover fixes first, and the first of the hiding part
    (28, 1, false), // the sum of the hiding part
    (29, 162, false), // 18 rounds of 9 values
    (191, 1, false), // the masking value
    (192, 41, false), // what the polynomials are at the end of the rounds
    (233, 1, false), // the same for the hiding part
    (234, 4, true), // two more points of the hiding part
    (238, 34, true), // 17 folded polynomials
    (272, 18, false), // their values
    (290, 4, false), // four values of the hiding part
    (294, 2, true), // the last two points
    (296, 2, true),
];

#[test]
fn a_proof_with_anything_changed_in_it_is_refused() {
    let w = World::new();
    let good = w.evidence_of(&FIRST);
    let bytes: std::vec::Vec<u8> = good.proof.iter().collect();
    // The parts lie one after the other, and together they are the whole proof.
    let end = PARTS.iter().fold(0, |end, (first, count, _)| {
        assert_eq!(*first, end);
        end + count
    });
    assert_eq!(end * 32, bytes.len());
    let check = |proof: &[u8]| {
        let proof = Bytes::from_slice(&w.env, proof);
        let evidence = Evidence {
            proof,
            ..good.clone()
        };
        w.client()
            .try_check(&w.identifier(), &w.owner.address, &evidence)
    };
    assert_eq!(check(&bytes), Ok(Ok(())));
    for (first, count, points) in PARTS {
        for field in [first, first + count - 1] {
            // One bit. A number becomes the one next to it, and a point is none any more.
            let mut turned = bytes.clone();
            turned[32 * field + 31] ^= 1;
            assert_eq!(check(&turned), Err(Ok(Error::BadProof)), "bit in {field}");
        }
        if points {
            // Another good point in its place, so that it is not refused for being none.
            let at = |field: usize| 32 * field..32 * (field + 2);
            let from = if first == 8 { 10 } else { 8 };
            let mut swapped = bytes.clone();
            swapped.copy_within(at(from), 32 * first);
            assert_eq!(check(&swapped), Err(Ok(Error::BadProof)), "point {first}");
            swapped.clone_from(&bytes);
            swapped.copy_within(at(from), 32 * (first + count - 2));
            assert_eq!(check(&swapped), Err(Ok(Error::BadProof)), "last of {first}");
        }
    }
}

#[test]
fn a_proof_of_another_length_is_refused() {
    let w = World::new();
    let good = w.evidence_of(&FIRST);
    let mut longer = good.proof.clone();
    longer.push_back(0);
    for proof in [
        good.proof.slice(..good.proof.len() - 1),
        good.proof.slice(32..),
        longer,
        Bytes::new(&w.env),
    ] {
        let evidence = Evidence {
            proof,
            ..good.clone()
        };
        w.assert_refused(&w.link_of(&FIRST), &evidence, Error::BadProof);
    }
}

#[test]
fn a_proof_that_hides_nothing_is_refused() {
    let w = World::new();
    let good = w.evidence_of(&FIRST);
    let open = w.evidence_in(&FIRST_NOT_HIDING);
    // The same answer of Telegram's with the same signature: the proof alone is another.
    assert_eq!(
        (&open.digest, &open.signature, open.made_at),
        (&good.digest, &good.signature, good.made_at)
    );
    assert_eq!(open.proof.len(), 32 * 265);

    // It is a real proof of this circuit, for this number and this wallet. The checker takes it
    // with the contract's own key and the values that the contract gives, when it is asked
    // for the kind that hides nothing. Only that makes the refusal below show anything: a proof
    // of another circuit, or an old file, would be refused whatever the contract is like.
    let mut public = Bytes::new(&w.env);
    push_halves(&mut public, &open.digest);
    push_halves(&mut public, &w.identifier());
    push_halves(&mut public, &w.client().tie(&w.owner.address));
    push_number(&mut public, APP);
    push_number(&mut public, open.made_at);
    let key = Bytes::from_slice(&w.env, CIRCUIT);
    let checker = |kind| UltraHonkVerifier::new(&w.env, kind, &key).unwrap();
    assert_eq!(checker(Flavour::NonZk).verify(&open.proof, &public), Ok(()));
    assert_eq!(checker(Flavour::Zk).verify(&good.proof, &public), Ok(()));

    // The contract does not: such a proof could give away something of the number, on a ledger
    // that everybody reads.
    let (identifier, owner) = (w.identifier(), w.owner.address.clone());
    let asked = w.client().try_check(&identifier, &owner, &open);
    assert_eq!(asked, Err(Ok(Error::BadProof)));
    w.assert_refused(&w.link_of(&FIRST), &open, Error::BadProof);
    assert_eq!(w.record(), None);
    // And the one that hides it links the number, as before.
    assert!(w.link(&w.link_of(&FIRST), &good).is_ok());
}

#[test]
fn nothing_else_stands_in_place_of_the_evidence() {
    let w = World::new();
    let link = w.link_of(&FIRST);
    let good = w.evidence_of(&FIRST);
    let named = |signature: Bytes| {
        let name = |text| Symbol::new(&w.env, text);
        map![
            &w.env,
            (name("digest"), good.digest.to_val()),
            (name("made_at"), good.made_at.into_val(&w.env)),
            (name("proof"), good.proof.to_val()),
            (name("signature"), signature.to_val()),
        ]
    };
    let whole = Bytes::from(good.signature.clone());
    let agrees = || w.sign(&w.owner, w.register_call(&link));
    for wrong in [
        ().into_val(&w.env),
        good.proof.to_val(),
        // A signature has 256 bytes. RSA would take a shorter one for a smaller number.
        named(whole.slice(1..)).to_val(),
        named(whole.slice(..0)).to_val(),
    ] {
        let vouches = w.approve(&w.telegram, wrong, w.register_call(&link));
        assert_not_approved(w.register(&link, &[vouches, agrees()]));
    }
    let vouches = w.approve(&w.telegram, named(whole), w.register_call(&link));
    assert!(w.register(&link, &[vouches, agrees()]).is_ok());
}

// ---------------------------------------------------------------- nothing but a link

#[test]
fn it_approves_one_link_and_nothing_else() {
    let w = World::new();
    let env = &w.env;
    let evidence = w.evidence_of(&FIRST);
    let (me, thief) = (w.telegram.clone(), w.thief.address.clone());
    let args = w.register_args(&w.link_of(&FIRST));
    let link = |args: &Vec<Val>| context(env, &w.dir, "register", args.clone());
    let with = |at: u32, value: Val| {
        let mut args = args.clone();
        args.set(at, value);
        link(&args)
    };
    let mut longer = args.clone();
    longer.push_back(().into_val(env));

    let revoke = context(
        env,
        &w.dir,
        "revoke",
        (me.clone(), me.clone(), w.identifier()),
    );
    let move_to = (me.clone(), w.identifier(), thief.clone(), None::<u64>);
    let move_to = context(env, &w.dir, "move_to", move_to);
    let transfer = context(env, &w.xlm, "transfer", (me, thief.clone(), 1i128));
    let executable = ContractExecutable::Wasm(BytesN::from_array(env, &[1; 32]));
    let salt = BytesN::from_array(env, &[2; 32]);
    let deploy = Context::CreateContractHostFn(CreateContractHostFnContext {
        executable: executable.clone(),
        salt: salt.clone(),
    });
    let deploy_with_arguments =
        Context::CreateContractWithCtorHostFn(CreateContractWithConstructorHostFnContext {
            executable,
            salt,
            constructor_args: args.clone(),
        });

    let refused: [(&str, &[Context]); 17] = [
        ("no call at all", &[]),
        ("the same link twice", &[link(&args), link(&args)]),
        ("a link and more", &[link(&args), transfer.clone()]),
        ("more and a link", &[revoke.clone(), link(&args)]),
        ("to take a number offline", &[revoke]),
        ("to move a number", &[move_to]),
        ("to move money", &[transfer]),
        (
            "another contract",
            &[context(env, &w.xlm, "register", args.clone())],
        ),
        // The arguments of a good link, and only the name is another one.
        (
            "another function",
            &[context(env, &w.dir, "revoke", args.clone())],
        ),
        ("another attester", &[with(0, thief.to_val())]),
        ("no attester", &[with(0, ().into_val(env))]),
        ("no identifier", &[with(1, ().into_val(env))]),
        ("an end that is not a time", &[with(5, 1u32.into_val(env))]),
        ("too few arguments", &[link(&args.slice(..6))]),
        ("too many arguments", &[link(&longer)]),
        ("a new contract", &[deploy]),
        ("a new contract with arguments", &[deploy_with_arguments]),
    ];
    for (what, contexts) in refused {
        let answer = w.ask(&w.telegram, &evidence, contexts);
        assert_eq!(answer, Err(Ok(Error::NotALink)), "{what}");
    }
    assert_eq!(w.ask(&w.telegram, &evidence, &[link(&args)]), Ok(()));
}

#[test]
fn nobody_can_unlink_a_number_in_its_name() {
    let w = World::new();
    let link = w.link_of(&FIRST);
    w.link(&link, &w.evidence_of(&FIRST)).unwrap().unwrap();
    let revoke = |caller: &Address| {
        let args = (caller.clone(), w.telegram.clone(), w.identifier());
        w.call(&w.dir, "revoke", args, std::vec![])
    };
    let send = |caller: &Address| {
        w.directory()
            .try_revoke(caller, &w.telegram, &w.identifier())
    };
    // An attester may take its numbers offline, and this one has nobody who could tell it to.
    for approved in [revoke(&w.telegram), w.register_call(&link)] {
        let vouches = w.approve(&w.telegram, w.evidence_of(&FIRST), approved);
        w.env.set_auths(&[vouches]);
        assert_not_approved(send(&w.telegram));
    }
    assert!(w.record().is_some());

    // The owner can, and needs nobody for it.
    w.env
        .set_auths(&[w.sign(&w.owner, revoke(&w.owner.address))]);
    assert_eq!(send(&w.owner.address), Ok(Ok(())));
    assert_eq!(w.record(), None);
}

#[test]
fn nobody_can_hide_another_call_under_a_link() {
    let w = World::new();
    let link = w.link_of(&FIRST);
    // Money that somebody sent here by mistake stays here.
    let xlm = TokenClient::new(&w.env, &w.xlm);
    let (owner, thief) = (w.owner.address.clone(), w.thief.address.clone());
    let transfer = |from: &Address, to: &Address| {
        let args = (from.clone(), to.clone(), i128::from(ONE));
        w.call(&w.xlm, "transfer", args, std::vec![])
    };
    let sent = w.sign(&w.owner, transfer(&owner, &w.telegram));
    w.env.set_auths(&[sent]);
    xlm.transfer(&owner, &w.telegram, &ONE.into());
    let take = transfer(&w.telegram, &thief);
    let mut both = w.register_call(&link);
    both.sub_invocations = std::vec![take.clone()].try_into().unwrap();

    let vouches = w.approve(&w.telegram, w.evidence_of(&FIRST), take);
    w.env.set_auths(&[vouches]);
    assert!(xlm.try_transfer(&w.telegram, &thief, &ONE.into()).is_err());
    let vouches = w.approve(&w.telegram, w.evidence_of(&FIRST), both);
    let agrees = w.sign(&w.owner, w.register_call(&link));
    assert_not_approved(w.register(&link, &[vouches, agrees]));
    assert_eq!(w.balance(&w.xlm, &w.telegram), ONE);
    assert_eq!(w.record(), None);
}

#[test]
fn nobody_can_give_it_a_number() {
    // Somebody with a key vouches that a number is this contract's. The directory asks the
    // contract as well then, as the owner.
    let w = World::new();
    let link = Link {
        attester: w.thief.address.clone(),
        owner: w.telegram.clone(),
        ..w.link_of(&FIRST)
    };
    let vouches = w.sign(&w.thief, w.register_call(&link));
    let agrees = w.approve(&w.telegram, w.evidence_of(&FIRST), w.register_call(&link));
    assert_not_approved(w.register(&link, &[vouches, agrees]));
    assert_eq!(w.directory().get(&link.identifier, &link.attester), None);
}

// ---------------------------------------------------------------- what it costs

#[test]
fn a_link_fits_into_a_transaction_with_room_to_spare() {
    let w = World::new();
    let link = w.link_of(&FIRST);
    let call = w.register_call(&link);
    let approvals = [
        w.approve(&w.telegram, w.evidence_of(&FIRST), call.clone()),
        w.sign(&w.owner, call.clone()),
    ];
    let linked = w.register(&link, &approvals);
    let cost = w.env.cost_estimate().resources();
    assert!(linked.is_ok());
    // What the network does for the contract: hashes, and the arithmetic and the points of the
    // proof. Here that is 97 million instructions: 81 for the proof, and 15 for drawing the mark
    // of somebody new. A test does not count the contract's own work, the RSA among it. Testnet
    // counted 158 million for a link (scripts/chain-telegram.mjs makes one), and a transaction
    // may take 400 million.
    let instructions = 90_000_000..110_000_000;
    assert!(instructions.contains(&cost.instructions), "{cost:?}");
    // 3.9 MB of memory here, and 7 on testnet. A transaction may take 41.9.
    assert!(cost.mem_bytes < 5_000_000, "{cost:?}");
    // The number's record and the two approvals, which work once. The proof is stored nowhere.
    assert_eq!(cost.write_entries, 3);
    assert!(cost.write_bytes < 1_500, "{cost:?}");
    // The owner's account. All else is in the network's memory.
    assert!(cost.disk_read_bytes < 500, "{cost:?}");

    // What is sent: the call with its two approvals, 10,884 bytes here. The proof is 9,536 of
    // them. On testnet the whole transaction had 12,092 bytes, and it may have 132,096.
    let SorobanAuthorizedFunction::ContractFn(function) = call.function else {
        panic!("not a call to a contract");
    };
    let sent = InvokeHostFunctionOp {
        host_function: HostFunction::InvokeContract(function),
        auth: approvals.to_vec().try_into().unwrap(),
    };
    let bytes = sent.to_xdr(Limits::none()).unwrap().len();
    assert!(bytes < 11_500, "{bytes}");
}

// ---------------------------------------------------------------- the contract itself

/// Makes the contract with a key that differs from Telegram's.
fn make_with(change: impl Fn(&mut [u8; 256])) {
    let w = World::new();
    let mut key = TELEGRAM_KEY;
    change(&mut key);
    let key = BytesN::from_array(&w.env, &key);
    w.env.register(TelegramAttester, (w.dir.clone(), APP, key));
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn an_even_key_is_refused() {
    make_with(|key| key[255] ^= 1);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn a_key_of_2047_bits_is_refused() {
    make_with(|key| key[0] &= 0x7f);
}

#[test]
fn it_says_what_it_was_made_with() {
    let w = World::new();
    assert_eq!(
        w.client().config(),
        Config {
            directory: w.dir.clone(),
            app: APP,
            telegram_key: BytesN::from_array(&w.env, &TELEGRAM_KEY),
        }
    );
    // `CIRCUIT_KEY_SHA256` in packages/telegram-proof is the same.
    let circuit = [
        0x68, 0xd2, 0xcf, 0xbc, 0xfe, 0x17, 0xf1, 0x7e, 0xdc, 0x5e, 0xa0, 0xbd, 0x7e, 0x72, 0xa6,
        0xd5, 0xde, 0x90, 0x8f, 0xb3, 0xe0, 0x6c, 0x60, 0xf2, 0xe0, 0x60, 0x72, 0x2e, 0x59, 0xae,
        0xf2, 0x0f,
    ];
    assert_eq!(w.client().circuit().to_array(), circuit);
}

#[test]
fn the_key_is_of_a_circuit_with_2_18_rows_and_8_public_values() {
    // A key of the new tools: three numbers of 32 bytes, then 28 points. The first number is how
    // many rounds a proof has, and the second how many public values.
    assert_eq!(CIRCUIT.len(), 3 * 32 + 28 * 64);
    let number = |at: usize| {
        let (rest, last) = CIRCUIT[32 * at..32 * (at + 1)].split_last_chunk().unwrap();
        assert!(rest.iter().all(|byte| *byte == 0));
        u64::from_be_bytes(*last)
    };
    // `PROOF_BYTES` counts on the rounds, and `check` names 8 public values. The key counts 8
    // more, which every proof brings along: its pairing object.
    assert_eq!((number(0), number(1)), (18, 8 + 8));
}

#[test]
fn the_tie_is_made_of_the_network_the_contract_and_the_wallet() {
    let w = World::new();
    let sha256 = |bytes: &[u8]| w.env.crypto().sha256(&Bytes::from_slice(&w.env, bytes));
    let ScAddress::Account(AccountId(PublicKey::PublicKeyTypeEd25519(key))) =
        ScAddress::from(&w.owner.address)
    else {
        panic!("not an account");
    };
    let wallet = [&[0, 0, 0, 18, 0, 0, 0, 0, 0, 0, 0, 0][..], &key.0].concat();
    let smart_wallet = [&[0, 0, 0, 18, 0, 0, 0, 1][..], &[8; 32]].concat();
    for (address, owner) in [
        (w.owner.address.clone(), wallet),
        (contract_at(&w.env, [8; 32]), smart_wallet),
    ] {
        let network = sha256(b"Test SDF Network ; September 2015").to_array();
        let contract = [&[0, 0, 0, 18, 0, 0, 0, 1][..], &CONTRACT].concat();
        let text = [
            &b"mergen/telegram-link/v1"[..],
            &network,
            &contract,
            &owner[..],
        ]
        .concat();
        assert_eq!(w.client().tie(&address), sha256(&text).to_bytes());
    }
}

#[test]
fn anybody_can_look_at_the_evidence_again_at_any_time() {
    let w = World::new();
    let evidence = w.evidence_of(&FIRST);
    w.wait(400 * DAY);
    w.env.set_auths(&[]);
    let check = |owner: &Address| w.client().try_check(&w.identifier(), owner, &evidence);
    assert_eq!(check(&w.owner.address), Ok(Ok(())));
    assert_eq!(check(&w.thief.address), Err(Ok(Error::BadProof)));
}

#[test]
fn anybody_can_keep_it_stored() {
    let w = World::new();
    let left = || {
        let instance = || w.env.storage().instance().get_ttl();
        w.env.as_contract(&w.telegram, instance)
    };
    let before = left();
    w.env.set_auths(&[]);
    w.client().keepalive();
    let most = w.env.as_contract(&w.telegram, || w.env.storage().max_ttl());
    assert!(before < most);
    assert_eq!(left(), most);
}
