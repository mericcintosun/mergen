/**
 * Three pieces that have never met: the word that the SDK makes for the login, the answer that
 * the (pretend) Telegram gives to it, and the circuit. What ties an answer to a wallet is put
 * together here once more, by hand, from what contracts/telegram-attester says about it.
 */
import { TEST_LOOKUP_KEY, hmacDevPepper, identifierForNumber, u32be } from "@mergenpay/core";
import { TESTNET_DEPLOYMENT, startNumberProof, type Deployment } from "@mergenpay/sdk";
import { Noir } from "@noir-lang/noir_js";
import { describe, expect, it } from "vitest";
import sandbox from "../../../contracts/deployments/sandbox.json" with { type: "json" };
import { halves, sha256 } from "./fake-answers.ts";
import { proofInputs } from "./inputs.ts";
import { circuit } from "./node.ts";
import { PRETEND_APP, pretendLogin } from "./pretend-telegram.ts";

const NUMBER = "+12125550123";
/** A made-up wallet: a G address and nothing more. */
const OWNER = "GAHB4NJZPQZ4N74SNJHGTJPOD7LAHBGTEWYDVQEHTTNDB6NFYXJHKPZB";

/** The deployment that takes the word of the pretend Telegram. */
const deployment: Deployment = {
  ...TESTNET_DEPLOYMENT,
  directory: sandbox.directory,
  attester: sandbox.attester,
  telegram: { ...sandbox.telegram, insteadOf: sandbox.attester },
};

/** The 32 bytes in a Stellar address, between its first byte and its checksum. */
function bytesIn(address: string): Buffer {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...address].map((l) => letters.indexOf(l).toString(2).padStart(5, "0")).join("");
  const bytes = Array.from({ length: 35 }, (_, i) => parseInt(bits.slice(8 * i, 8 * i + 8), 2));
  return Buffer.from(bytes.slice(1, 33));
}

/** An address as a contract writes it down (XDR): what it is, which kind, and its bytes. */
const [ADDRESS, ACCOUNT, CONTRACT, ED25519] = [18, 0, 1, 0].map(u32be) as Uint8Array[];
const written = (address: string) =>
  address.startsWith("C")
    ? Buffer.concat([ADDRESS!, CONTRACT!, bytesIn(address)])
    : Buffer.concat([ADDRESS!, ACCOUNT!, ED25519!, bytesIn(address)]);

describe("the SDK, Telegram's answer and the circuit", () => {
  it("fit together", async () => {
    const started = startNumberProof({ deployment, owner: OWNER })!;
    expect(started.clientId).toBe(PRETEND_APP);

    const tie = sha256(
      "mergen/telegram-link/v1",
      sha256(deployment.networkPassphrase),
      written(sandbox.telegram.contractId),
      written(OWNER),
    );
    expect(started.nonce).toBe(sha256(tie, started.salt).toString("hex"));

    const token = await pretendLogin({
      number: NUMBER,
      nonce: started.nonce,
      app: started.clientId,
    });
    const signed = token.slice(0, token.lastIndexOf("."));
    const { secretKey, keyVersion } = TEST_LOOKUP_KEY;
    const inputs = await proofInputs({
      signed,
      pepper: hmacDevPepper(NUMBER, keyVersion),
      keyVersion,
      tie,
      salt: started.salt,
    });
    // The identifier under which everybody else looks for this number.
    const stored = identifierForNumber(NUMBER, secretKey, keyVersion, "hmac-dev", 2);
    expect(inputs.identifier).toEqual(halves(Buffer.from(stored, "hex")));
    await expect(new Noir(circuit).execute(inputs)).resolves.toBeDefined();
  });
});
