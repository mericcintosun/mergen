//! TEMPORARY. Remove this file, the folder `sample` next to it and the line `mod checker_sample;`
//! in test.rs when `circuit/vk.bin` and `fixtures/*.bin` are made with the new tools, and take
//! its three tests off the two counts in contracts/README.md. From then on test.rs shows all of
//! this with proofs of our own circuit.
//!
//! The contract has a new checker of proofs (`ultrahonk_soroban_verifier` 0.2.0-beta.1), and the
//! proofs of our own circuit are still being made again for it. Until they are here, this shows
//! that the checker works where the contract uses it: in the test host of this workspace, called
//! from a contract the way `TelegramAttester::check` calls it. The keys, the public values and
//! the proofs are the checker's own samples (see sample/README.md). None of them is about a
//! number, about Telegram or about our circuit.
//!
//! It also measures what one check costs: `cargo test -p mergen-telegram-attester sample --
//! --nocapture` prints it.
extern crate std;

use crate::*;
use mergen_testkit::Chain;
use soroban_sdk::testutils::cost_estimate::{
    InvocationResourceLimits, NetworkInvocationResourceLimits,
};

/// One circuit of the checker's repository: its key, its public values and a proof that hides
/// its private values.
struct Sample {
    name: &'static str,
    /// How many rounds a proof of it has: it has 2^rounds rows. Ours has 18.
    rounds: usize,
    key: &'static [u8],
    public: &'static [u8],
    proof: &'static [u8],
}

macro_rules! sample {
    ($name:literal, $rounds:literal) => {
        Sample {
            name: $name,
            rounds: $rounds,
            key: include_bytes!(concat!("sample/", $name, "/vk")),
            public: include_bytes!(concat!("sample/", $name, "/public_inputs")),
            proof: include_bytes!(concat!("sample/", $name, "/zk.proof")),
        }
    };
}

/// A small circuit, and the two whose sizes are nearest to ours: one below and one above. The
/// last one checks another proof inside itself, which ours does not, so it costs a little more
/// than its size alone.
const SAMPLES: [Sample; 3] = [
    sample!("simple_circuit", 5),
    sample!("coverage", 16),
    sample!("recursive", 20),
];

/// What `TelegramAttester::check` does with a proof, for a key that comes from outside.
#[contract]
struct Checker;

#[contractimpl]
impl Checker {
    pub fn verify(env: Env, key: Bytes, proof: Bytes, public: Bytes) -> Result<(), Error> {
        UltraHonkVerifier::new(&env, Flavour::Zk, &key)
            .map_err(|_| Error::BadProof)?
            .verify(&proof, &public)
            .map_err(|_| Error::BadProof)
    }
}

struct Check<'a> {
    chain: Chain,
    sample: &'a Sample,
}

impl Check<'_> {
    fn ask(&self, proof: &[u8], public: &[u8]) -> Result<(), Error> {
        let env = &self.chain.env;
        let checker = CheckerClient::new(env, &env.register(Checker, ()));
        let bytes = |slice| Bytes::from_slice(env, slice);
        let answer = checker.try_verify(&bytes(self.sample.key), &bytes(proof), &bytes(public));
        answer.map(|ok| ok.unwrap()).map_err(|error| error.unwrap())
    }
}

#[test]
fn the_new_checker_takes_its_own_sample_proofs() {
    for sample in &SAMPLES {
        let check = Check {
            chain: Chain::new(),
            sample,
        };
        // The length that the contract asks of a proof of our circuit, for this one's size.
        assert_eq!(sample.proof.len(), 32 * (82 + 12 * sample.rounds));
        assert_eq!(
            check.ask(sample.proof, sample.public),
            Ok(()),
            "{}",
            sample.name
        );

        // The test host has stopped the call if it went over what the main network allows.
        let cost = check.chain.env.cost_estimate().resources();
        let limits = InvocationResourceLimits::mainnet();
        assert!(cost.instructions < limits.instructions && cost.mem_bytes < limits.mem_bytes);
        std::println!(
            "{}: 2^{} rows, a proof of {} bytes: {} instructions, {} bytes of memory",
            sample.name,
            sample.rounds,
            sample.proof.len(),
            cost.instructions,
            cost.mem_bytes
        );
    }
}

#[test]
fn the_new_checker_refuses_a_sample_with_anything_changed() {
    for sample in &SAMPLES {
        let check = Check {
            chain: Chain::new(),
            sample,
        };
        let turned = |bytes: &[u8], at: usize| {
            let mut bytes = bytes.to_vec();
            bytes[at] ^= 1;
            bytes
        };
        let refused = Err(Error::BadProof);
        let last = sample.proof.len() - 1;
        // A number in the middle of the proof, and its last point.
        for at in [sample.proof.len() / 2 + 31, last] {
            let changed = turned(sample.proof, at);
            assert_eq!(check.ask(&changed, sample.public), refused, "byte {at}");
        }
        // A proof for other public values.
        let other = turned(sample.public, sample.public.len() - 1);
        assert_eq!(check.ask(sample.proof, &other), refused);
        // Another length: a byte less, a number less, a byte more.
        let mut longer = sample.proof.to_vec();
        longer.push(0);
        for proof in [&sample.proof[..last], &sample.proof[32..], &longer[..]] {
            assert_eq!(check.ask(proof, sample.public), refused);
        }
        // More or fewer public values than the circuit has.
        let twice = [sample.public, sample.public].concat();
        assert_eq!(check.ask(sample.proof, &twice), refused);
        assert_eq!(check.ask(sample.proof, &sample.public[32..]), refused);
    }
}

#[test]
fn a_sample_proof_counts_for_its_own_circuit_only() {
    // Two circuits of the same size, so the proofs have the same length.
    let other: &[u8] = include_bytes!("sample/fib_chain/vk");
    let sample = &SAMPLES[0];
    assert_eq!(other.len(), sample.key.len());
    let check = Check {
        chain: Chain::new(),
        sample: &Sample {
            key: other,
            ..*sample
        },
    };
    assert_eq!(check.ask(sample.proof, sample.public), Err(Error::BadProof));
}
