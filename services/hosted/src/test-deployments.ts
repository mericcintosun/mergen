import { TEST_KEY, lookupKeyFromHex, newLookupSecret, publicKeyHex } from "@mergenpay/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

/** For tests only: deployment files as the deploy script writes them, for no real contract. */

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));

const file = (byte: number) => ({
  network: "testnet",
  rpcUrl: "https://soroban-testnet.stellar.org",
  directory: contract(byte),
  pay: contract(byte + 1),
  mandate: contract(byte + 2),
  attester: Keypair.random().publicKey(),
  telegram: { contractId: contract(byte + 3), app: "1234567890" },
  deployedAt: "2026-12-17T00:00:00.000Z",
});

export const SANDBOX = {
  ...file(20),
  lookupKeyVersion: TEST_KEY.keyVersion,
  lookupPublicKey: TEST_KEY.publicKeyHex,
};

/** The secret of the demo's lookup key. A real host has it in its secret settings. */
export const DEMO_LOOKUP_SECRET = newLookupSecret();
export const DEMO_KEY = lookupKeyFromHex(DEMO_LOOKUP_SECRET, 1);
export const DEMO = {
  ...file(30),
  // Only the demo has one. The sandbox believes the pretend Telegram for every real number.
  practice: { contractId: contract(34), app: "1234567890" },
  lookupKeyVersion: 1,
  lookupPublicKey: publicKeyHex(DEMO_KEY),
};

export const deploymentFiles = { demo: DEMO, sandbox: SANDBOX };
