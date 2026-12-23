#!/usr/bin/env node
// Makes the files that the tests of contracts/telegram-attester read. Rust cannot make a proof
// of this circuit, so they are made here once and kept in the repository.
//
//   node scripts/telegram-fixtures.mjs
//     Somebody with a made-up number logs in at the pretend Telegram, and again 25 days later.
//     Writes src/fixtures/{link,renewal}.bin, 9,824 bytes each: the SHA-256 of what Telegram
//     signed (bytes 0 to 31), its signature (32 to 287) and the proof as the contract takes it
//     (288 to 9,823). And telegram-key.bin, its public key (256 bytes).
//
//   node scripts/telegram-fixtures.mjs wycheproof <rsa_signature_2048_sha256_test.json>
//     The RSA cases of Project Wycheproof in a small form. Where to get the file, and what is
//     in the small one, is in contracts/telegram-attester/src/rsa/wycheproof/README.md.
//
// Run the first one again when the circuit changes, or one of the values below. They stand in
// contracts/telegram-attester/src/test/world.rs as well, and the tests fail when the two differ.
// There is chance in every proof, so each run writes other bytes. The proofs are for the key in
// contracts/telegram-attester/circuit/vk.bin, which `pnpm circuit:build` writes.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { at } from "./lib/contracts.mjs";
import { TESTNET } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const { Address, Keypair } = stellar;

const SOURCE = "contracts/telegram-attester/src";

/** The contract and the wallet of the tests. */
const CONTRACT = Address.contract(Buffer.alloc(32, 0x7e));
const OWNER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
/** The number, and the secret behind its identifier. */
const NUMBER = "+12125550100";
const PEPPER = Buffer.alloc(32, 9);
const KEY_VERSION = 1;
/** When the tests begin (T0 in contracts/testkit), and the two logins. */
const T0 = 1_800_000_000;
const LOGINS = {
  link: { madeAt: T0, salt: Buffer.alloc(16, 5) },
  renewal: { madeAt: T0 + 25 * 86_400, salt: Buffer.alloc(16, 6) },
};

const sha256 = (...parts) =>
  createHash("sha256")
    .update(Buffer.concat(parts.map((part) => Buffer.from(part))))
    .digest();

async function write(file, bytes) {
  await writeFile(at(SOURCE, file), bytes);
  console.log(`  ${SOURCE}/${file}  ${bytes.length} bytes`);
}

async function logins() {
  const { PRETEND_KEY, pretendLogin } =
    await import("../packages/telegram-proof/src/pretend-telegram.ts");
  const { proveInNode } = await import("../packages/telegram-proof/src/node.ts");

  await mkdir(at(SOURCE, "fixtures"), { recursive: true });
  await write("fixtures/telegram-key.bin", PRETEND_KEY);
  // What the contract's `tie` answers for this wallet.
  const tie = sha256(
    "mergen/telegram-link/v1",
    sha256(TESTNET.passphrase),
    CONTRACT.toScVal().toXdr(),
    new Address(OWNER.publicKey()).toScVal().toXdr(),
  );
  for (const [name, { madeAt, salt }] of Object.entries(LOGINS)) {
    const nonce = sha256(tie, salt).toString("hex");
    const token = await pretendLogin({ number: NUMBER, nonce, madeAt });
    const dot = token.lastIndexOf(".");
    const [signed, signature] = [token.slice(0, dot), token.slice(dot + 1)];
    const request = { signed, pepper: PEPPER, keyVersion: KEY_VERSION, tie, salt };
    const proof = await proveInNode(request);
    const parts = [sha256(signed), Buffer.from(signature, "base64url"), proof];
    await write(`fixtures/${name}.bin`, Buffer.concat(parts));
  }
}

/**
 * The public key, then each case with exponent 65537 as one byte for the verdict (1: valid), one
 * for the length of the message, the message, and the signature as a number of 256 bytes.
 */
async function wycheproof(path) {
  const { testGroups } = JSON.parse(await readFile(path, "utf8"));
  const [group, ...more] = testGroups.filter(
    ({ sha, publicKey }) => sha === "SHA-256" && Number(`0x${publicKey.publicExponent}`) === 65_537,
  );
  if (!group || more.length > 0) throw new Error("that file does not have one key with 65537.");
  const wide = (hex) => Buffer.from(hex.replace(/^(00)+(?=.{512})/, "").padStart(512, "0"), "hex");
  const cases = group.tests.map(({ msg, sig, result }) =>
    Buffer.concat([
      Buffer.from([result === "valid" ? 1 : 0, msg.length / 2]),
      Buffer.from(msg, "hex"),
      wide(sig),
    ]),
  );
  await mkdir(at(SOURCE, "rsa/wycheproof"), { recursive: true });
  const small = Buffer.concat([wide(group.publicKey.modulus), ...cases]);
  await write("rsa/wycheproof/cases.bin", small);
  console.log(
    `  ${cases.length} cases, numbered as in the source: ${group.tests[0].tcId} is first`,
  );
}

const [what, file] = process.argv.slice(2);
console.log("Writing…");
await (what === "wycheproof" ? wycheproof(file) : logins());
