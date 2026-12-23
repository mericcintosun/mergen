//! The arithmetic against a second one that is slow and simple, and the whole against the cases
//! of Project Wycheproof (rsa/wycheproof/README.md).
extern crate std;

use super::*;
use num_bigint::BigUint;
use soroban_sdk::{Bytes, Env};
use std::vec::Vec;

fn big(number: &Number) -> BigUint {
    BigUint::from_bytes_be(&write(number))
}

fn small(value: &BigUint) -> Number {
    let bytes = value.to_bytes_be();
    let mut wide = [0; BYTES];
    wide[BYTES - bytes.len()..].copy_from_slice(&bytes);
    read(&wide)
}

/// Numbers that look random and are the same in every run.
struct Dice(u64);

impl Dice {
    fn roll(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    /// Many limbs are all zeros or all ones: that is where a carry gets lost.
    fn number(&mut self) -> Number {
        core::array::from_fn(|_| match self.roll() % 4 {
            0 => 0,
            1 => u32::MAX,
            _ => self.roll() as u32,
        })
    }

    fn modulus(&mut self) -> Number {
        let mut n = self.number();
        n[0] |= 1;
        n[LIMBS - 1] |= 1 << 31;
        n
    }
}

/// Keys as uneven as they can be: the smallest, the largest, and some with long rows of zeros
/// or ones. Then random ones.
fn moduli(dice: &mut Dice) -> Vec<Number> {
    let one = BigUint::from(1u32);
    let mut all: Vec<Number> = [
        (&one << 2047) + 1u32,
        (&one << 2048) - 1u32,
        (&one << 2048) - (&one << 1024) + 1u32,
        (&one << 2048) - (&one << 32) + 1u32,
        (&one << 2047) + (&one << 32) - 1u32,
    ]
    .iter()
    .map(small)
    .collect();
    all.extend((0..60).map(|_| dice.modulus()));
    all
}

#[test]
fn numbers_are_read_and_written_the_same_way() {
    let mut dice = Dice(0x9e37_79b9_7f4a_7c15);
    for _ in 0..50 {
        let n = dice.number();
        let bytes = write(&n);
        assert_eq!(read(&bytes), n);
        let sum = (0..LIMBS)
            .rev()
            .fold(BigUint::from(0u32), |sum, i| (sum << 32) + n[i]);
        assert_eq!(BigUint::from_bytes_be(&bytes), sum);
    }
}

#[test]
fn subtraction_and_order_agree_with_ordinary_arithmetic() {
    let mut dice = Dice(0x2545_f491_4f6c_dd1d);
    let wrap = BigUint::from(1u32) << 2048;
    let mut pairs: Vec<(Number, Number)> =
        (0..500).map(|_| (dice.number(), dice.number())).collect();
    let equal = dice.number();
    pairs.push((equal, equal));
    pairs.push(([0; LIMBS], [u32::MAX; LIMBS]));
    // Two that differ in one limb only.
    pairs.extend((0..LIMBS).map(|i| {
        let mut other = equal;
        other[i] = other[i].wrapping_add(1);
        (equal, other)
    }));
    for (a, b) in &pairs {
        let (x, y) = (big(a), big(b));
        assert_eq!(less(a, b), x < y);
        let (difference, below) = minus(a, b);
        assert_eq!(below, x < y);
        assert_eq!(big(&difference), (&wrap + x - y) % &wrap);
    }
}

#[test]
fn products_agree_with_ordinary_arithmetic() {
    let mut dice = Dice(0xd1b5_4a32_d192_ed03);
    for n in moduli(&mut dice) {
        let modulus = big(&n);
        let inverse = negative_inverse(n[0]);
        assert_eq!(n[0].wrapping_mul(inverse), u32::MAX);

        let mut values: Vec<BigUint> = (0..6).map(|_| big(&dice.number()) % &modulus).collect();
        values.extend([0u32, 1, 2].map(BigUint::from));
        values.extend([1u32, 2].map(|less| &modulus - less));
        for a in &values {
            assert_eq!(big(&double(&small(a), &n)), (a * 2u32) % &modulus);
            for b in &values {
                // Montgomery's product carries a factor of 2^-2048. So it is multiplied by
                // 2^2048 here, and has to be the ordinary product then.
                let p = big(&product(&small(a), &small(b), &n, inverse));
                assert!(p < modulus);
                assert_eq!((p << 2048) % &modulus, (a * b) % &modulus);
            }
        }
    }
}

#[test]
fn the_helper_is_two_to_the_4096th() {
    let mut dice = Dice(0xaaaa_5555_1234_5678);
    let power = BigUint::from(1u32) << 4096;
    for n in moduli(&mut dice) {
        let helper = helper(&write(&n)).unwrap();
        assert_eq!(BigUint::from_bytes_be(&helper), &power % big(&n));
    }
}

#[test]
fn a_key_has_2048_bits_and_is_odd() {
    let mut key = [0xff; BYTES];
    assert!(helper(&key).is_some());
    key[BYTES - 1] = 0xfe;
    assert_eq!(helper(&key), None);
    key[BYTES - 1] = 0xff;
    key[0] = 0x7f;
    assert_eq!(helper(&key), None);
    assert_eq!(helper(&[0; BYTES]), None);
}

/// One case of Project Wycheproof.
struct Case {
    /// Its number in the source.
    id: usize,
    valid: bool,
    digest: [u8; 32],
    signature: [u8; BYTES],
}

/// The key, and every case that uses it. rsa/wycheproof/README.md says how they are written.
fn wycheproof() -> ([u8; BYTES], Vec<Case>) {
    let env = Env::default();
    let (key, mut rest) = include_bytes!("wycheproof/cases.bin")
        .split_first_chunk()
        .unwrap();
    let mut cases = Vec::new();
    while let [valid, length, more @ ..] = rest {
        let (message, more) = more.split_at(usize::from(*length));
        let (signature, more) = more.split_first_chunk().unwrap();
        let digest = env.crypto().sha256(&Bytes::from_slice(&env, message));
        cases.push(Case {
            id: cases.len() + 1,
            valid: *valid == 1,
            digest: digest.to_array(),
            signature: *signature,
        });
        rest = more;
    }
    assert!(rest.is_empty());
    (*key, cases)
}

#[test]
fn every_case_of_wycheproof_gets_the_right_answer() {
    let (key, cases) = wycheproof();
    let helper = helper(&key).unwrap();
    let wrong: Vec<usize> = cases
        .iter()
        .filter(|case| verify(&key, &helper, &case.digest, &case.signature) != case.valid)
        .map(|case| case.id)
        .collect();
    assert!(wrong.is_empty(), "{wrong:?}");
    let valid = cases.iter().filter(|case| case.valid).count();
    assert_eq!((valid, cases.len() - valid), (7, 250));
}

#[test]
fn a_good_signature_with_one_bit_turned_is_refused() {
    let (key, cases) = wycheproof();
    let helper = helper(&key).unwrap();
    let good = &cases[2];
    assert!(verify(&key, &helper, &good.digest, &good.signature));
    for i in 0..8 * BYTES {
        let mut signature = good.signature;
        signature[i / 8] ^= 1 << (i % 8);
        assert!(!verify(&key, &helper, &good.digest, &signature), "{i}");
    }
    for i in 0..256 {
        let mut digest = good.digest;
        digest[i / 8] ^= 1 << (i % 8);
        assert!(!verify(&key, &helper, &digest, &good.signature), "{i}");
    }
}

/// A prime of 2048 bits (RFC 3526, group 14). With a prime in place of a key, everybody can work
/// out what undoes 65537. So a test can sign whatever it likes.
const PRIME: &str = "\
    ffffffffffffffffc90fdaa22168c234c4c6628b80dc1cd129024e088a67cc74020bbea63b139b22514a0879\
    8e3404ddef9519b3cd3a431b302b0a6df25f14374fe1356d6d51c245e485b576625e7ec6f44c42e9a637ed6b\
    0bff5cb6f406b7edee386bfb5a899fa5ae9f24117c4b1fe649286651ece45b3dc2007cb8a163bf0598da4836\
    1c55d39a69163fa8fd24cf5f83655d23dca3ad961c62f356208552bb9ed529077096966d670c354e4abc9804\
    f1746c08ca18217c32905e462e36ce3be39e772c180e86039b2783a2ec07a28fb5c55df06f4c52c9de2bcbf6\
    955817183995497cea956ae515d2261898fa051015728e5a8aacaa68ffffffffffffffff";

#[test]
fn every_byte_around_the_digest_counts() {
    // Wycheproof has many wrong blocks, and none in which only the first byte is wrong, or only
    // the second, or only the zero behind the padding.
    let prime = BigUint::parse_bytes(PRIME.as_bytes(), 16).unwrap();
    let undo = BigUint::from(65_537u32).modinv(&(&prime - 1u32)).unwrap();
    let key = write(&small(&prime));
    let helper = helper(&key).unwrap();
    let digest = [0x5a; 32];
    let is_signed = |block: &[u8; BYTES]| {
        let signature = BigUint::from_bytes_be(block).modpow(&undo, &prime);
        verify(&key, &helper, &digest, &write(&small(&signature)))
    };

    let (info, end) = (BYTES - 32 - DIGEST_INFO.len(), BYTES - 32);
    let mut block = [0xff; BYTES];
    block[..2].copy_from_slice(&[0, 1]);
    block[info - 1] = 0;
    block[info..end].copy_from_slice(&DIGEST_INFO);
    block[end..].copy_from_slice(&digest);
    assert!(is_signed(&block));
    // Some of the padding, and all from its last byte to the first one of the digest.
    let places = [0, 1, 2, 100, BYTES - 1].into_iter().chain(info - 2..=end);
    for at in places {
        let mut other = block;
        other[at] ^= 1;
        assert!(!is_signed(&other), "{at}");
    }
}

#[test]
fn a_signature_counts_for_its_own_key_only() {
    let (key, cases) = wycheproof();
    let good = &cases[2];
    let mut dice = Dice(0x0123_4567_89ab_cdef);
    for other in moduli(&mut dice) {
        let other = write(&other);
        assert_ne!(other, key);
        let helper = helper(&other).unwrap();
        assert!(!verify(&other, &helper, &good.digest, &good.signature));
    }
}
