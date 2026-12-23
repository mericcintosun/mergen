extern crate std;
use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
use std::{fs, string::String, vec::Vec as Std};

fn hex(s: &str) -> Std<u8> {
    (0..s.len() / 2)
        .map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap())
        .collect()
}
fn field(json: &str, key: &str) -> String {
    let at = json.find(&std::format!("\"{key}\":")).unwrap() + key.len() + 3;
    json[at..]
        .trim_start_matches('"')
        .split(|c| c == '"' || c == ',' || c == '}')
        .next()
        .unwrap()
        .into()
}

#[test]
fn spike_cost() {
    let dir = std::env::var("FIXTURE").unwrap();
    let json = fs::read_to_string(std::format!("{dir}/sample.json")).unwrap();
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    let n: [u8; 256] = hex(&field(&json, "n")).try_into().unwrap();
    let sig: [u8; 256] = hex(&field(&json, "signature")).try_into().unwrap();
    let proof = fs::read(std::format!("{dir}/proof.bin")).unwrap();
    let public = fs::read(std::format!("{dir}/public.bin")).unwrap();
    let text = field(&json, "text");
    let digest = env
        .crypto()
        .sha256(&Bytes::from_slice(&env, text.as_bytes()))
        .to_array();

    let helper = rsa::helper(&n).unwrap();
    assert!(rsa::verify(&n, &helper, &digest, &sig));
    let mut bad = sig;
    bad[200] ^= 1;
    assert!(!rsa::verify(&n, &helper, &digest, &bad));

    let v = UltraHonkZkVerifier::new(&env, &Bytes::from_slice(&env, CIRCUIT))
        .ok()
        .unwrap();
    env.cost_estimate().budget().reset_unlimited();
    assert!(v
        .verify(
            &Bytes::from_slice(&env, &proof),
            &Bytes::from_slice(&env, &public)
        )
        .is_ok());
    std::println!(
        "native verify: {} instructions",
        env.cost_estimate().budget().cpu_instruction_cost()
    );
    let mut worse = proof.clone();
    worse[9000] ^= 1;
    assert!(v
        .verify(
            &Bytes::from_slice(&env, &worse),
            &Bytes::from_slice(&env, &public)
        )
        .is_err());
    let _ = (Address::generate(&env), env.ledger().timestamp());
}
