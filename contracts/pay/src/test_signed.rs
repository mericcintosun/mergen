//! The calls as wallets make them. Every approval here is an ed25519 signature
//! by a classic account, and the host checks it: nothing is mocked.
extern crate std;

mod world;

use crate::*;
use mergen_directory::{Error as DirError, HOLD_SECS};
use mergen_testkit::{assert_not_approved, person, put_on, Outcome, Person, DAY, ONE, T0};
use soroban_sdk::{testutils::Address as _, InvokeError};
use std::slice::from_ref;
use world::{Link, Payment, World};

// ---------------------------------------------------------------- register

#[test]
fn a_link_takes_the_attesters_and_the_owners_signature() {
    let w = World::new();
    let link = w.link_of(&w.owner);
    let voucher = w.sign(&w.attester, w.register_call(&link));
    let approval = w.sign(&w.owner, w.register_call(&link));
    assert_not_approved(w.register(&link, &[]));
    assert_not_approved(w.register(&link, from_ref(&voucher)));
    assert_not_approved(w.register(&link, from_ref(&approval)));
    assert_eq!(w.record(), None);

    let both = [voucher, approval];
    assert!(w.register(&link, &both).is_ok());
    assert_eq!(w.record().unwrap().owner, w.owner.address);

    // Each signature works once. The owner unlinks, and they cannot bring it back.
    let unlink = w.sign(&w.owner, w.revoke_call(&w.owner));
    assert!(w.revoke(&w.owner, &[unlink]).is_ok());
    assert_not_approved(w.register(&link, &both));
    assert_eq!(w.record(), None);
}

#[test]
fn a_signature_on_a_link_covers_every_argument() {
    let w = World::new();
    let signed = w.link_of(&w.owner);
    let changed = [
        Link {
            identifier: BytesN::from_array(&w.env, &[4u8; 32]),
            ..signed.clone()
        },
        Link {
            muxed_id: Some(7),
            ..signed.clone()
        },
        Link {
            discoverable: false,
            ..signed.clone()
        },
        Link {
            expires_at: signed.expires_at + 1,
            ..signed.clone()
        },
        Link {
            issued_at: signed.issued_at - 1,
            ..signed.clone()
        },
    ];
    for sent in &changed {
        let call = w.register_call(sent);
        // One side signed what is sent, the other side signed something else.
        for (agrees, differs) in [(&w.attester, &w.owner), (&w.owner, &w.attester)] {
            let good = w.sign(agrees, call.clone());
            let other = w.sign(differs, w.register_call(&signed));
            assert_not_approved(w.register(sent, &[good.clone(), other.clone()]));
            assert_not_approved(w.register(sent, &[good, put_on(&call, other)]));
        }
        // With both signatures on it, the same call goes through.
        let both = [&w.attester, &w.owner].map(|who| w.sign(who, call.clone()));
        assert!(w.register(sent, &both).is_ok());
    }
}

#[test]
fn a_voucher_for_one_owner_is_no_use_to_another() {
    let w = World::new();
    let voucher = w.sign(&w.attester, w.register_call(&w.link_of(&w.owner)));
    let stolen = w.link_of(&w.thief);
    let call = w.register_call(&stolen);
    let approval = w.sign(&w.thief, call.clone());
    assert_not_approved(w.register(&stolen, &[voucher.clone(), approval.clone()]));
    assert_not_approved(w.register(&stolen, &[put_on(&call, voucher), approval]));
    assert_eq!(w.record(), None);
}

// ---------------------------------------------------------------- link

#[test]
fn one_approval_links_the_number_and_opens_a_dollar_line() {
    let w = World::new();
    w.give_dollars(&w.payer, 100 * ONE);
    let link = w.link_of(&w.owner);
    let lines = [w.dollar.clone()];
    // The voucher is the one a direct `register` takes.
    let voucher = w.sign(&w.attester, w.register_call(&link));
    let approval = w.sign(&w.owner, w.link_call(&link, &lines));
    assert_not_approved(w.link(&link, &lines, from_ref(&approval)));
    assert_not_approved(w.link(&link, &lines, from_ref(&voucher)));
    assert_eq!((w.record(), w.lines(&w.owner)), (None, 0));

    assert_eq!(w.link(&link, &lines, &[voucher, approval]), Ok(Ok(())));
    assert_eq!(w.record().unwrap().owner, w.owner.address);
    assert_eq!(w.lines(&w.owner), 1);

    let p = w.payment(&w.dollar, 25 * ONE);
    let signed = w.sign(&w.payer, w.pay_call(&p));
    assert_eq!(w.pay(&p, &[signed]), Ok(Ok(())));
    assert_eq!(w.balance(&w.dollar, &w.owner.address), 25 * ONE);
    assert_eq!(w.balance(&w.dollar, &w.payer.address), 75 * ONE);
}

#[test]
fn a_line_opens_only_with_the_owners_approval_of_that_line() {
    let w = World::new();
    let link = w.link_of(&w.owner);
    let lines = [w.dollar.clone()];
    let call = w.link_call(&link, &lines);
    let mut without_line = call.clone();
    without_line.sub_invocations = std::vec![w.register_call(&link)].try_into().unwrap();
    for approved in [
        // Linking without a line, a direct `register`, and `link` with the line left out below it.
        w.link_call(&link, &[]),
        w.register_call(&link),
        without_line,
    ] {
        let voucher = w.sign(&w.attester, w.register_call(&link));
        let approval = w.sign(&w.owner, approved);
        let forged = put_on(&call, approval.clone());
        assert_not_approved(w.link(&link, &lines, &[voucher.clone(), approval]));
        assert_not_approved(w.link(&link, &lines, &[voucher, forged]));
        // Nothing is kept of a link that failed halfway.
        assert_eq!((w.record(), w.lines(&w.owner)), (None, 0));
    }
}

#[test]
fn the_pay_contract_vouches_for_nobody() {
    // `link` calls the directory itself, and the directory takes the word of a
    // contract that calls it. Named as the attester, the pay contract would vouch
    // for whoever asks: here the thief, who is the only one to sign.
    let w = World::new();
    let l = w.link_of(&w.thief);
    let register = (
        w.pay.clone(),
        l.identifier.clone(),
        l.owner.clone(),
        l.muxed_id,
        l.discoverable,
        l.expires_at,
        l.issued_at,
    );
    let none = Vec::<Address>::new(&w.env);
    let link = (
        w.pay.clone(),
        l.identifier.clone(),
        l.owner.clone(),
        l.muxed_id,
        l.discoverable,
        l.expires_at,
        l.issued_at,
        none.clone(),
    );
    let nested = w.call(&w.dir, "register", register, std::vec![]);
    let call = w.call(&w.pay, "link", link, std::vec![nested]);
    w.env.set_auths(&[w.sign(&w.thief, call)]);
    let r = PayClient::new(&w.env, &w.pay).try_link(
        &w.pay,
        &l.identifier,
        &l.owner,
        &l.muxed_id,
        &l.discoverable,
        &l.expires_at,
        &l.issued_at,
        &none,
    );
    assert_eq!(r, Err(Ok(Error::SelfAttestation)));
    let dir = mergen_directory::DirectoryClient::new(&w.env, &w.dir);
    assert_eq!(dir.get(&l.identifier, &w.pay), None);
}

/// Both sign `link` for `who` with these lines, and it is sent.
fn link_with_lines(w: &World, who: &Person, lines: &[Address]) -> Outcome<(), Error> {
    let link = w.link_of(who);
    let voucher = w.sign(&w.attester, w.register_call(&link));
    let approval = w.sign(who, w.link_call(&link, lines));
    w.link(&link, lines, &[voucher, approval])
}

#[test]
fn a_link_that_cannot_open_its_line_is_not_made() {
    let w = World::new();
    // XLM needs no line, so nobody can open one. An app must leave XLM out.
    let xlm = [w.dollar.clone(), w.xlm.clone()];
    let r = link_with_lines(&w, &w.owner, &xlm);
    assert_eq!(r, Err(Err(InvokeError::Contract(2))));
    // A token this contract does not pay in.
    let stranger = [Address::generate(&w.env)];
    let r = link_with_lines(&w, &w.owner, &stranger);
    assert_eq!(r, Err(Ok(Error::WrongToken)));
    assert_eq!((w.record(), w.lines(&w.owner)), (None, 0));

    // An account needs 1 XLM to exist and 0.5 XLM for a line.
    let dollar = [w.dollar.clone()];
    let poor = person(&w.env, 9, ONE + ONE / 2 - 1);
    let r = link_with_lines(&w, &poor, &dollar);
    assert_eq!(r, Err(Err(InvokeError::Contract(14))));
    assert_eq!((w.record(), w.lines(&poor)), (None, 0));
    // It can link without the line, and with it once there is enough.
    assert_eq!(link_with_lines(&w, &poor, &[]), Ok(Ok(())));
    let unlink = w.sign(&poor, w.revoke_call(&poor));
    assert!(w.revoke(&poor, &[unlink]).is_ok());
    let enough = person(&w.env, 10, ONE + ONE / 2);
    assert_eq!(link_with_lines(&w, &enough, &dollar), Ok(Ok(())));
    assert_eq!(w.lines(&enough), 1);
}

#[test]
fn a_renewal_can_add_the_line_and_changes_nothing_else() {
    let w = World::new();
    w.link_the_owner();
    w.give_dollars(&w.payer, 100 * ONE);
    let p = w.payment(&w.dollar, 25 * ONE);

    // Linked without a line, the owner cannot receive dollars.
    let signed = w.sign(&w.payer, w.pay_call(&p));
    let r = w.pay(&p, from_ref(&signed));
    assert_eq!(r, Err(Err(InvokeError::Contract(13))));
    assert_eq!(w.balance(&w.dollar, &w.payer.address), 100 * ONE);

    w.wait(DAY);
    let dollar = [w.dollar.clone()];
    assert_eq!(link_with_lines(&w, &w.owner, &dollar), Ok(Ok(())));
    assert_eq!(w.record().unwrap().owner_since, T0);
    // The payment that failed changed nothing, so the payer's signature is still good.
    assert_eq!(w.pay(&p, &[signed]), Ok(Ok(())));
    assert_eq!(w.balance(&w.dollar, &w.owner.address), 25 * ONE);

    // A line that exists stays as it is.
    assert_eq!(link_with_lines(&w, &w.owner, &dollar), Ok(Ok(())));
    assert_eq!(w.lines(&w.owner), 1);
    assert_eq!(w.balance(&w.dollar, &w.owner.address), 25 * ONE);
}

#[test]
fn a_stolen_attester_key_cannot_point_a_linked_number_at_the_thief() {
    let w = World::new();
    w.link_the_owner();
    w.wait(8 * DAY);
    // The thief signs as the attester: first against the live record, then after
    // deleting it.
    let r = link_with_lines(&w, &w.thief, &[]);
    assert_eq!(r, Err(Ok(Error::RecordTaken)));
    let delete = w.sign(&w.attester, w.revoke_call(&w.attester));
    assert!(w.revoke(&w.attester, &[delete]).is_ok());
    w.wait(HOLD_SECS - 1);
    let r = link_with_lines(&w, &w.thief, &[]);
    assert_eq!(r, Err(Ok(Error::OnHold)));
    assert_eq!(w.record(), None);

    // The owner can come back all that time, and is no newcomer to payers.
    assert_eq!(link_with_lines(&w, &w.owner, &[]), Ok(Ok(())));
    assert_eq!(w.record().unwrap().owner_since, T0);
}

// ---------------------------------------------------------------- pay

#[test]
fn one_approval_pays_the_owner_and_works_once() {
    let w = World::new();
    w.link_the_owner();
    let p = w.payment(&w.xlm, 10 * ONE);
    assert_not_approved(w.pay(&p, &[]));
    // Somebody else's signature is not the payer's.
    let others = w.sign(&w.thief, w.pay_call(&p));
    assert_not_approved(w.pay(&p, &[others]));

    let signed = w.sign(&w.payer, w.pay_call(&p));
    assert_eq!(w.pay(&p, from_ref(&signed)), Ok(Ok(())));
    assert_not_approved(w.pay(&p, &[signed]));
    assert_eq!(w.balance(&w.xlm, &w.payer.address), 990 * ONE);
    assert_eq!(w.balance(&w.xlm, &w.owner.address), 20 * ONE);
}

#[test]
fn a_payer_cannot_spend_the_reserve() {
    let w = World::new();
    w.link_the_owner();
    // 1,000 XLM, of which the account has to keep 1.
    let p = w.payment(&w.xlm, 999 * ONE + 1);
    let signed = w.sign(&w.payer, w.pay_call(&p));
    assert_eq!(w.pay(&p, &[signed]), Err(Err(InvokeError::Contract(10))));
    assert_eq!(w.balance(&w.xlm, &w.payer.address), 1_000 * ONE);
    let p = w.payment(&w.xlm, 999 * ONE);
    let signed = w.sign(&w.payer, w.pay_call(&p));
    assert_eq!(w.pay(&p, &[signed]), Ok(Ok(())));
}

#[test]
fn a_signature_on_a_payment_covers_everything_the_payer_confirmed() {
    let w = World::new();
    w.link_the_owner();
    w.give_dollars(&w.payer, 100 * ONE);
    let signed = w.payment(&w.xlm, 10 * ONE);
    let changed = [
        Payment {
            amount: signed.amount * 10,
            ..signed.clone()
        },
        Payment {
            to: w.thief.address.clone(),
            ..signed.clone()
        },
        Payment {
            token: w.dollar.clone(),
            ..signed.clone()
        },
        Payment {
            note: None,
            ..signed.clone()
        },
        Payment {
            worth: Some(Worth {
                dollars: 1,
                max_off_bps: 500,
            }),
            ..signed.clone()
        },
    ];
    for sent in &changed {
        let approval = w.sign(&w.payer, w.pay_call(&signed));
        let forged = put_on(&w.pay_call(sent), approval.clone());
        assert_not_approved(w.pay(sent, &[approval]));
        assert_not_approved(w.pay(sent, &[forged]));
    }
    // Signing `pay` without the transfer under it is not enough either.
    let mut without_transfer = w.pay_call(&signed);
    without_transfer.sub_invocations = Default::default();
    let approval = w.sign(&w.payer, without_transfer);
    assert_not_approved(w.pay(&signed, &[approval]));

    assert_eq!(w.balance(&w.xlm, &w.payer.address), 1_000 * ONE);
    assert_eq!(w.balance(&w.dollar, &w.payer.address), 100 * ONE);
}

#[test]
fn a_payment_signed_before_the_unlink_fails_after_it() {
    let w = World::new();
    w.link_the_owner();
    let p = w.payment(&w.xlm, 10 * ONE);
    let signed = w.sign(&w.payer, w.pay_call(&p));

    // The owner unlinks. Nobody else signs, and a stranger could not do it.
    let stranger = w.sign(&w.thief, w.revoke_call(&w.thief));
    let r = w.revoke(&w.thief, &[stranger]);
    assert_eq!(r, Err(Ok(DirError::NotAuthorized)));
    let unlink = w.sign(&w.owner, w.revoke_call(&w.owner));
    assert!(w.revoke(&w.owner, &[unlink]).is_ok());

    assert_eq!(w.pay(&p, &[signed]), Err(Ok(Error::NotFound)));
    assert_eq!(w.balance(&w.xlm, &w.payer.address), 1_000 * ONE);
    assert_eq!(w.balance(&w.xlm, &w.owner.address), 10 * ONE);
}

// ---------------------------------------------------------------- move

#[test]
fn a_person_moves_the_number_and_the_new_wallet_takes_dollars() {
    let w = World::new();
    w.link_the_owner();
    w.give_dollars(&w.payer, 100 * ONE);
    let before = w.record().unwrap();
    let new = person(&w.env, 6, 10 * ONE);
    let lines = [w.dollar.clone()];
    // Signed by the payer while the number still leads to the old wallet.
    let stale = w.payment(&w.dollar, 25 * ONE);
    let stale_approval = w.sign(&w.payer, w.pay_call(&stale));

    w.wait(DAY);
    let leaves = w.sign(&w.owner, w.move_call(&new));
    let arrives = w.sign(&new, w.move_link_call(&new, &lines));
    assert_not_approved(w.move_link(&new, &lines, from_ref(&leaves)));
    assert_not_approved(w.move_link(&new, &lines, from_ref(&arrives)));
    assert_eq!(w.record(), Some(before.clone()));
    assert_eq!(w.move_link(&new, &lines, &[leaves, arrives]), Ok(Ok(())));

    let after = w.record().unwrap();
    assert_eq!(after.owner, new.address);
    assert_eq!((after.mark, after.mark_since), (before.mark, T0));
    assert_eq!(after.owner_since, T0 + DAY);
    assert_eq!(w.lines(&new), 1);

    let r = w.pay(&stale, &[stale_approval]);
    assert_eq!(r, Err(Ok(Error::RecipientMismatch)));
    let p = Payment {
        to: new.address.clone(),
        ..stale
    };
    let approval = w.sign(&w.payer, w.pay_call(&p));
    assert_eq!(w.pay(&p, &[approval]), Ok(Ok(())));
    assert_eq!(w.balance(&w.dollar, &new.address), 25 * ONE);
    assert_eq!(w.balance(&w.dollar, &w.payer.address), 75 * ONE);
}

#[test]
fn nobody_moves_a_number_for_its_owner() {
    let w = World::new();
    w.link_the_owner();
    // The thief wants the number, and has the attester's key as well.
    let call = w.move_link_call(&w.thief, &[]);
    let arrives = || w.sign(&w.thief, call.clone());
    for signer in [&w.thief, &w.attester] {
        let leaves = w.sign(signer, w.move_call(&w.thief));
        assert_not_approved(w.move_link(&w.thief, &[], &[leaves, arrives()]));
    }
    // The owner approved another move, or something else altogether.
    let friend = person(&w.env, 6, 10 * ONE);
    let wanted = w.move_call(&w.thief);
    for approved in [w.move_call(&friend), w.revoke_call(&w.owner)] {
        let signed = w.sign(&w.owner, approved);
        let forged = put_on(&wanted, signed.clone());
        assert_not_approved(w.move_link(&w.thief, &[], &[signed, arrives()]));
        assert_not_approved(w.move_link(&w.thief, &[], &[forged, arrives()]));
    }
    assert_eq!(w.record().unwrap().owner, w.owner.address);
}

#[test]
fn a_move_that_cannot_open_its_line_does_not_happen() {
    let w = World::new();
    w.link_the_owner();
    let poor = person(&w.env, 6, ONE + ONE / 2 - 1);
    let lines = [w.dollar.clone()];
    let leaves = w.sign(&w.owner, w.move_call(&poor));
    let arrives = w.sign(&poor, w.move_link_call(&poor, &lines));
    let r = w.move_link(&poor, &lines, &[leaves.clone(), arrives]);
    assert_eq!(r, Err(Err(InvokeError::Contract(14))));
    assert_eq!(w.record().unwrap().owner, w.owner.address);
    // Nothing happened, so the owner's approval is still good for a move without.
    let arrives = w.sign(&poor, w.move_link_call(&poor, &[]));
    assert_eq!(w.move_link(&poor, &[], &[leaves, arrives]), Ok(Ok(())));
}

#[test]
fn a_move_cannot_be_repeated_with_the_same_approval() {
    let w = World::new();
    w.link_the_owner();
    let friend = person(&w.env, 6, 10 * ONE);
    let there = w.sign(&w.owner, w.move_call(&friend));
    let arrives = w.sign(&friend, w.move_link_call(&friend, &[]));
    let both = [there, arrives];
    assert_eq!(w.move_link(&friend, &[], &both), Ok(Ok(())));
    let back = w.sign(&friend, w.move_call(&w.owner));
    let home = w.sign(&w.owner, w.move_link_call(&w.owner, &[]));
    assert_eq!(w.move_link(&w.owner, &[], &[back, home]), Ok(Ok(())));
    assert_not_approved(w.move_link(&friend, &[], &both));
    assert_eq!(w.record().unwrap().owner, w.owner.address);
}
