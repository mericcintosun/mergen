//! Checks an RSA signature: 2048 bits, exponent 65537, PKCS #1 v1.5 with SHA-256 ("RS256").
//! That is how Telegram signs, and Stellar has no function of its own for it.
//!
//! Only public values pass through here, so nothing has to run in constant time.

/// 2048 bits, the smallest limb first.
const LIMBS: usize = 64;
pub const BYTES: usize = LIMBS * 4;
type Number = [u32; LIMBS];

/// What stands before a SHA-256 digest inside a signature (RFC 8017, section 9.2).
const DIGEST_INFO: [u8; 19] = [
    0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05,
    0x00, 0x04, 0x20,
];

fn read(bytes: &[u8; BYTES]) -> Number {
    core::array::from_fn(|i| {
        let end = BYTES - 4 * i;
        u32::from_be_bytes([
            bytes[end - 4],
            bytes[end - 3],
            bytes[end - 2],
            bytes[end - 1],
        ])
    })
}

fn write(number: &Number) -> [u8; BYTES] {
    let mut bytes = [0; BYTES];
    for (i, limb) in number.iter().enumerate() {
        let end = BYTES - 4 * i;
        bytes[end - 4..end].copy_from_slice(&limb.to_be_bytes());
    }
    bytes
}

fn less(a: &Number, b: &Number) -> bool {
    for i in (0..LIMBS).rev() {
        if a[i] != b[i] {
            return a[i] < b[i];
        }
    }
    false
}

/// a - b, and whether it went below zero. Then the result is 2^2048 too large.
fn minus(a: &Number, b: &Number) -> (Number, bool) {
    let mut out = [0; LIMBS];
    let mut below = false;
    for i in 0..LIMBS {
        let (x, first) = a[i].overflowing_sub(b[i]);
        let (y, second) = x.overflowing_sub(below as u32);
        out[i] = y;
        below = first | second;
    }
    (out, below)
}

/// -1 / n mod 2^32, for an odd n. Each step doubles how many bits are right.
fn negative_inverse(n: u32) -> u32 {
    let mut x: u32 = 1;
    for _ in 0..5 {
        x = x.wrapping_mul(2u32.wrapping_sub(n.wrapping_mul(x)));
    }
    x.wrapping_neg()
}

/// Montgomery's product: a * b / 2^2048 mod n. Both have to be smaller than n.
fn product(a: &Number, b: &Number, n: &Number, inverse: u32) -> Number {
    let mut t = [0u32; LIMBS];
    let mut top: u32 = 0;
    for &x in a {
        let mut carry: u64 = 0;
        for j in 0..LIMBS {
            let sum = t[j] as u64 + x as u64 * b[j] as u64 + carry;
            t[j] = sum as u32;
            carry = sum >> 32;
        }
        let high = top as u64 + carry;

        let m = t[0].wrapping_mul(inverse);
        let mut carry = (t[0] as u64 + m as u64 * n[0] as u64) >> 32;
        for j in 1..LIMBS {
            let sum = t[j] as u64 + m as u64 * n[j] as u64 + carry;
            t[j - 1] = sum as u32;
            carry = sum >> 32;
        }
        let sum = high + carry;
        t[LIMBS - 1] = sum as u32;
        top = (sum >> 32) as u32;
    }
    if top != 0 || !less(&t, n) {
        minus(&t, n).0
    } else {
        t
    }
}

/// 2^4096 mod n, which `verify` needs and which is the same for every signature. None when n
/// is not a 2048-bit odd number.
pub fn helper(modulus: &[u8; BYTES]) -> Option<[u8; BYTES]> {
    if modulus[0] < 0x80 || modulus[BYTES - 1].is_multiple_of(2) {
        return None;
    }
    let n = read(modulus);
    let inverse = negative_inverse(n[0]);
    // 2^2048 mod n is 2^2048 - n, because n has 2048 bits. Doubled once, it stands for 2.
    let one = minus(&[0; LIMBS], &n).0;
    let mut x = double(&one, &n);
    // Squared 11 times it stands for 2^2048.
    for _ in 0..11 {
        x = product(&x, &x, &n, inverse);
    }
    Some(write(&x))
}

fn double(a: &Number, n: &Number) -> Number {
    let mut out = [0; LIMBS];
    let mut carry = 0;
    for i in 0..LIMBS {
        out[i] = a[i] << 1 | carry;
        carry = a[i] >> 31;
    }
    if carry != 0 || !less(&out, n) {
        minus(&out, n).0
    } else {
        out
    }
}

/// Whether the owner of `modulus` signed the text with this SHA-256 digest.
pub fn verify(
    modulus: &[u8; BYTES],
    helper: &[u8; BYTES],
    digest: &[u8; 32],
    signature: &[u8; BYTES],
) -> bool {
    let n = read(modulus);
    let s = read(signature);
    if !less(&s, &n) {
        return false;
    }
    let inverse = negative_inverse(n[0]);
    let mut x = product(&s, &read(helper), &n, inverse);
    for _ in 0..16 {
        x = product(&x, &x, &n, inverse);
    }
    // s^65536 still carries Montgomery's factor. The last product takes it away.
    let opened = write(&product(&x, &s, &n, inverse));

    // The whole block is compared. Nothing in it is skipped or searched for.
    let info = BYTES - 32 - DIGEST_INFO.len();
    opened[0] == 0
        && opened[1] == 1
        && opened[2..info - 1].iter().all(|byte| *byte == 0xff)
        && opened[info - 1] == 0
        && opened[info..BYTES - 32] == DIGEST_INFO
        && opened[BYTES - 32..] == *digest
}

#[cfg(test)]
mod test;
