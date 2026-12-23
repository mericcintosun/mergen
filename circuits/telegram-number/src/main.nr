//! "Telegram says that this phone number belongs to the person who links this wallet."
//!
//! Telegram signs an answer when somebody logs in with it. This circuit shows what stands in
//! such an answer without showing the answer: not the phone number, not the person's Telegram
//! id, not the secret behind the number's identifier.
//!
//! The contract `contracts/telegram-attester` checks Telegram's signature over `signed` and
//! gives every other public value itself. The five public values, and what is shown of them:
//!
//!   signed      SHA-256 of the answer, which is what Telegram signed
//!   identifier  the number is stored under this in the directory
//!   tie         stands for one wallet, one network and one contract: it was made for them
//!   app         the answer was made for this app (its Telegram bot)
//!   made_at     when Telegram made it, in seconds
//!
//! The three hashes are two numbers of 16 bytes each: 32 bytes can be larger than the field.
//!
//! Why looking for a claim by its text is safe. A claim is looked for as `"name":`, with both
//! quotes. Inside a text of JSON every quote has a backslash before it, so these letters in a
//! row are always a name and never a part of somebody's name or of the nonce. Where a claim
//! stands is told by the person who makes the proof, and is checked here.

use sha2::{digest, sha256_var};

/// The longest answer: header, dot and payload, as they are signed (base64url).
///
/// Telegram also puts the person's name into its answer, three times over, with a link to
/// their picture and their user name, and it writes every letter outside ASCII as six. One real
/// answer, for a short name, had 676 letters. With room for 768, a name of more than about six
/// such letters (Turkish, Cyrillic, Arabic, Chinese) did not fit, and its owner could not have
/// linked a number at all. 1,792 letters are a payload of up to 1,301 bytes behind Telegram's
/// header: a full name of about 70 such letters, or of about 420 of ASCII. They are 28 blocks
/// of SHA-256, and with them the circuit still fits into 2^18 steps, the size that the prover's
/// points and the proof are made for.
global TEXT: u32 = 1792;
/// The payload is read in groups of four letters, which are three bytes. There are as many
/// groups as the whole text has, so every letter behind the dot is read, wherever the dot is.
global GROUPS: u32 = TEXT / 4;
global BODY: u32 = GROUPS * 3;

global QUOTE: u8 = 34;
global PLUS: u8 = 43;
global COMMA: u8 = 44;
global DOT: u8 = 46;
global ZERO: u8 = 48;
global NINE: u8 = 57;
global CLOSING_BRACE: u8 = 125;

/// What a letter of base64url stands for. Other letters do not occur in a signed answer.
global VALUES: [Field; 256] = values();

comptime fn values() -> [Field; 256] {
    let mut table = [0; 256];
    for i in 0..26 {
        table[65 + i] = i as Field; // A to Z
        table[97 + i] = (26 + i) as Field; // a to z
    }
    for i in 0..10 {
        table[48 + i] = (52 + i) as Field; // 0 to 9
    }
    table[45] = 62; // -
    table[95] = 63; // _
    table
}

fn main(
    signed: pub [Field; 2],
    identifier: pub [Field; 2],
    tie: pub [Field; 2],
    app: pub Field,
    made_at: pub Field,
    // The answer, with zeros behind it.
    text: [u8; TEXT],
    length: u32,
    // Where the parts stand: the dot in the text, the claims in the payload.
    dot: u32,
    iss_at: u32,
    aud_at: u32,
    iat_at: u32,
    nonce_at: u32,
    phone_at: u32,
    // The secret in the nonce. Without it, everybody who sees `signed` could try all numbers.
    salt: [u8; 16],
    tie_bytes: [u8; 32],
    // The secret that the lookup service gives to everybody who knows the number.
    pepper: [u8; 32],
    key_version: [u8; 4],
) {
    assert(halves(sha256_var(text, length)) == signed, "not what was signed");
    // Behind the signed letters nothing may stand. Otherwise anybody could add a claim there.
    only_zeros_from(text, length);

    let body = payload(text, dot);

    // Telegram writes its own name with escaped slashes.
    expect(body, iss_at, "\"iss\":\"https:\\/\\/oauth.telegram.org\"");

    expect(body, aud_at, "\"aud\":\"");
    let (aud, _, after_aud) = number::<20>(body, aud_at + 7);
    assert(after_aud == QUOTE, "the app is not a number");
    assert(aud == app, "made for another app");

    expect(body, iat_at, "\"iat\":");
    let (iat, _, after_iat) = number::<12>(body, iat_at + 6);
    assert((after_iat == COMMA) | (after_iat == CLOSING_BRACE), "the time is not a number");
    assert(iat == made_at, "made at another time");

    assert(halves(tie_bytes) == tie, "not the bytes of the tie");
    expect_nonce(body, nonce_at, nonce_of(tie_bytes, salt));

    let phone = phone_number(body, phone_at);
    not_called_unverified(body);
    let own = identifier_of(phone, pepper, key_version);
    assert(halves(own) == identifier, "the identifier of another number");
}

/// 32 bytes as two numbers of 16 bytes.
fn halves(bytes: [u8; 32]) -> [Field; 2] {
    let mut out = [0; 2];
    for i in 0..16 {
        out[0] = out[0] * 256 + bytes[i] as Field;
        out[1] = out[1] * 256 + bytes[16 + i] as Field;
    }
    out
}

fn only_zeros_from(text: [u8; TEXT], length: u32) {
    for i in 0..TEXT {
        if i >= length {
            assert(text[i] == 0, "letters behind the signed text");
        }
    }
}

/// The part behind the dot, as the plain text it stands for. The signed text has one dot: the
/// letters of base64url do not include it. So the reading cannot start anywhere else.
fn payload(text: [u8; TEXT], dot: u32) -> [u8; BODY] {
    assert(text[dot] == DOT, "no dot there");
    // Room behind the text, so that every place the loop looks at exists.
    let mut letters = [0 as u8; TEXT + 4 * GROUPS];
    for i in 0..TEXT {
        letters[i] = text[i];
    }
    let mut body = [0 as u8; BODY];
    for group in 0..GROUPS {
        let mut bits: Field = 0;
        for i in 0..4 {
            bits = bits * 64 + VALUES[letters[dot + 1 + 4 * group + i] as u32];
        }
        let bytes: [u8; 3] = bits.to_be_bytes();
        for i in 0..3 {
            body[3 * group + i] = bytes[i];
        }
    }
    body
}

fn expect<let N: u32>(body: [u8; BODY], at: u32, text: str<N>) {
    let wanted = text.as_bytes();
    for i in 0..N {
        assert(body[at + i] == wanted[i], "a claim is not where it is said to be");
    }
}

/// The digits from `at` on: their value, how many there are, and the letter behind them.
fn number<let MOST: u32>(body: [u8; BODY], at: u32) -> (Field, u32, u8) {
    let mut value: Field = 0;
    let mut count: u32 = 0;
    let mut after: u8 = 0;
    let mut open = true;
    for i in 0..MOST + 1 {
        let letter = body[at + i];
        let digit = (letter >= ZERO) & (letter <= NINE);
        if open & digit {
            value = value * 10 + (letter - ZERO) as Field;
            count += 1;
        }
        if open & !digit {
            after = letter;
        }
        open = open & digit;
    }
    assert(!open, "too many digits");
    (value, count, after)
}

/// SHA-256 of the tie and the secret.
fn nonce_of(tie: [u8; 32], salt: [u8; 16]) -> [u8; 32] {
    let mut text = [0 as u8; 48];
    for i in 0..32 {
        text[i] = tie[i];
    }
    for i in 0..16 {
        text[32 + i] = salt[i];
    }
    digest(text)
}

/// The nonce is written as 64 small hexadecimal letters.
fn expect_nonce(body: [u8; BODY], at: u32, nonce: [u8; 32]) {
    expect(body, at, "\"nonce\":\"");
    for i in 0..32 {
        let high = hex(nonce[i] / 16);
        let low = hex(nonce[i] % 16);
        assert(body[at + 9 + 2 * i] == high, "made for another wallet");
        assert(body[at + 10 + 2 * i] == low, "made for another wallet");
    }
    assert(body[at + 73] == QUOTE, "the nonce is longer");
}

fn hex(value: u8) -> u8 {
    if value < 10 {
        ZERO + value
    } else {
        87 + value
    }
}

/// The phone number as a number, without the plus. It has 7 to 15 digits and does not begin
/// with a zero, so two different phone numbers are never the same number.
fn phone_number(body: [u8; BODY], at: u32) -> Field {
    expect(body, at, "\"phone_number\":\"");
    let start = at + 16 + (body[at + 16] == PLUS) as u32;
    assert(body[start] != ZERO, "a phone number does not begin with a zero");
    let (phone, digits, after) = number::<15>(body, start);
    assert(digits >= 7, "too short for a phone number");
    assert(after == QUOTE, "not a phone number");
    phone
}

/// Telegram's example has a claim of its own for a number that is not verified. Nobody has to
/// tell where it stands, so it is looked for at every place.
fn not_called_unverified(body: [u8; BODY]) {
    let claim = "\"phone_number_verified\":false".as_bytes();
    let mut wanted: Field = 0;
    let mut window: Field = 0;
    let mut top: Field = 1; // 256^28, the weight of the first letter
    for i in 0..29 {
        wanted = wanted * 256 + claim[i] as Field;
        window = window * 256 + body[i] as Field;
        if i < 28 {
            top *= 256;
        }
    }
    assert(window != wanted, "Telegram has not verified the number");
    for i in 29..BODY {
        window = (window - body[i - 29] as Field * top) * 256 + body[i] as Field;
        assert(window != wanted, "Telegram has not verified the number");
    }
}

/// The number itself is in the identifier. So a wrong `pepper` only makes an identifier that
/// nobody will ever look for. It can never make the identifier of another number, and nothing
/// has to be proved about where the pepper comes from.
fn identifier_of(phone: Field, pepper: [u8; 32], key_version: [u8; 4]) -> [u8; 32] {
    let name = "mergen/v2/id".as_bytes();
    let digits: [u8; 7] = phone.to_be_bytes();
    let mut text = [0 as u8; 55];
    for i in 0..12 {
        text[i] = name[i];
    }
    for i in 0..4 {
        text[12 + i] = key_version[i];
    }
    for i in 0..32 {
        text[16 + i] = pepper[i];
    }
    for i in 0..7 {
        text[48 + i] = digits[i];
    }
    digest(text)
}
