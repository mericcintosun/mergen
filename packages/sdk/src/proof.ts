/**
 * Linking a real phone number without anybody's word for it.
 *
 * The person logs in with Telegram, and Telegram signs an answer that says which number their
 * account has. Their own device then makes a zero-knowledge proof about that answer, and a
 * contract on Stellar (contracts/telegram-attester) checks the signature and the proof. The
 * number reaches no server of Mergen's and no ledger, and no key of Mergen's takes part.
 *
 * 1. `startNumberProof` makes the word for the login (its "nonce"). It stands for one wallet,
 *    one network and one contract, so the answer is worth nothing to anybody else.
 * 2. The app opens Telegram's own window with it and gets an `idToken` back.
 * 3. `claimProvenNumber` checks the answer on this device, has the proof made and links.
 *
 * Only on the test network. Making the proof takes a prover, which is large, so the caller
 * brings it along (`makeProof`).
 *
 * With `practice`, both functions do the same with the practice contract. Its login is a pretend
 * one, with a key that everybody knows, for the numbers +1 212 555 0100 to 0199. All the rest is
 * the real thing: the proof, what Stellar checks, and the record. It shows how this works and
 * says nothing about anybody.
 */
import { bytesToHex, concatBytes, isDemoNumber, tryToE164, utf8ToBytes } from "@mergenpay/core";
import { Address, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { passphraseOf, simulate } from "./contract-call";
import {
  practiceOf,
  settlePlaces,
  telegramOf,
  vouchingFor,
  type Places,
  type TelegramAttester,
} from "./deployment";
import {
  ledgerClock,
  readDirectory,
  registerInvocation,
  type DirectoryTarget,
  type RegisterVoucher,
} from "./directory";
import { isObject } from "./http";
import { identifierOf, ownPepper } from "./identify";
import { linkWithVoucher, type ClaimResult, type OnNumber } from "./link";
import { addressOf, type Owner } from "./owner";

/** The first word of what ties an answer to a wallet. The contract has the same one. */
const TIE = "mergen/telegram-link/v1";
const SALT_BYTES = 16;
const PROOF_BYTES = 9_536;
/** The contract takes an answer for 15 minutes, and none from more than a minute ahead. */
const FRESH_SECONDS = 15 * 60;
const AHEAD_SECONDS = 60;
const DAY_SECONDS = 86_400;
/** A real number stays linked for a month at most. Then the person shows it again. */
const LINK_DAYS = 30;
/** A practice number for a day: there are a hundred of them, for everybody who wants to try. */
const PRACTICE_DAYS = 1;
/** How long the wallet has to send the link: 60 ledgers, about 5 minutes. */
const APPROVAL_LEDGERS = 60;

/** What the login window needs, and the secret that goes into the proof afterwards. */
export type NumberProof = {
  /** The Telegram bot that people log in to. */
  clientId: string;
  nonce: string;
  /** Keep it on this device: with it, the number could be guessed from what is public. */
  salt: Uint8Array;
};

/** What the device shows in its proof, without telling anybody. */
export type ProofRequest = {
  /** What Telegram signed: the first two parts of its answer, with the dot between them. */
  signed: string;
  /** The secret behind the number's identifier. */
  pepper: Uint8Array;
  keyVersion: number;
  /** Stands for the wallet, the network and the contract. */
  tie: Uint8Array;
  salt: Uint8Array;
};

/**
 * Makes the zero-knowledge proof of `circuits/telegram-number`: its 9,536 bytes, without the
 * public values. It should throw when this device cannot do it.
 */
export type MakeProof = (request: ProofRequest) => Promise<Uint8Array>;

const E164 = /^\+[1-9][0-9]{6,14}$/;

/** The same bytes as the contract's `tie(owner)`. */
function tieOf(
  directory: DirectoryTarget,
  { contractId }: TelegramAttester,
  owner: string,
): Uint8Array {
  const network = hash(utf8ToBytes(passphraseOf(directory)));
  const [contract, wallet] = [contractId, owner].map((a) => new Address(a).toScVal());
  return hash(concatBytes(utf8ToBytes(TIE), network, contract!.toXdr(), wallet!.toXdr()));
}

const nonceOf = (tie: Uint8Array, salt: Uint8Array) => bytesToHex(hash(concatBytes(tie, salt)));

/** The contract that has to approve the link, or null when these places name none. */
const contractFor = (directory: DirectoryTarget, practice = false): TelegramAttester | null =>
  practice ? practiceOf(directory) : telegramOf(directory);

/** Which of the two logins it is. */
type WhichLogin = {
  /**
   * The practice login, for a practice number, in place of Telegram's for a real one. The places
   * have to name the practice contract (`Deployment.practice`).
   */
  practice?: boolean;
};

/**
 * Begins a proof for the wallet `owner`. Nobody is asked: the word for the login is made on
 * this device. Null when this deployment has no contract that vouches for real numbers (or, with
 * `practice`, for practice numbers), and when places that are given one by one name no
 * `lookupKey` (see `claimProvenNumber`).
 */
export function startNumberProof(
  opts: Pick<Places, "deployment" | "attesterUrl" | "directory" | "lookupKey"> &
    WhichLogin & { owner: string },
): NumberProof | null {
  const { directory, lookupKey } = settlePlaces(opts);
  const contract = directory && contractFor(directory, opts.practice);
  if (!contract || !lookupKey) return null;
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const nonce = nonceOf(tieOf(directory, contract, opts.owner), salt);
  return { clientId: contract.app, nonce, salt };
}

/* ------------------------------------------------------------ Telegram's answer */

type Answer = {
  signed: string;
  signature: Uint8Array;
  number: string;
  app: string;
  nonce: string;
  /** Unix seconds. */
  madeAt: number;
};

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** The answer in parts, as this device reads it. Null when it names no phone number. */
function readAnswer(idToken: string): Answer | null {
  try {
    const [header = "", payload = "", signature = "", ...more] = idToken.split(".");
    if (more.length > 0) return null;
    const claims: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    if (!isObject(claims)) return null;
    const { phone_number: digits, aud, nonce, iat } = claims;
    const number = typeof digits === "string" ? `+${digits.replace(/^\+/, "")}` : "";
    if (!E164.test(number) || claims.phone_number_verified === false) return null;
    return {
      signed: `${header}.${payload}`,
      signature: fromBase64Url(signature),
      number,
      app: typeof aud === "string" ? aud : "",
      nonce: typeof nonce === "string" ? nonce : "",
      madeAt: typeof iat === "number" ? iat : NaN,
    };
  } catch {
    return null;
  }
}

/** The number inside an id token, as the person's own device reads it. Null when there is none. */
export function numberInToken(idToken: string): string | null {
  return readAnswer(idToken)?.number ?? null;
}

/** Telegram's public key as the contract holds it, or null when it cannot be read. */
async function keyInContract(
  directory: DirectoryTarget & { fetch?: typeof fetch },
  contract: TelegramAttester,
): Promise<Uint8Array | null> {
  const answer = await simulate({ ...directory, contractId: contract.contractId }, "config", []);
  if (answer.kind !== "value" || !isObject(answer.value)) return null;
  const { directory: vouchesIn, app, telegram_key: key } = answer.value;
  const ours = vouchesIn === directory.contractId && String(app) === contract.app;
  return ours && key instanceof Uint8Array ? key : null;
}

/**
 * Whether Telegram signed it. The contract looks again, so this only saves a useless proof. A
 * device that cannot tell, such as one on a page without https, leaves it to the contract.
 */
async function isSigned({ signed, signature }: Answer, modulus: Uint8Array): Promise<boolean> {
  const n = btoa(String.fromCharCode(...modulus))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const scheme = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const publicKey = { kty: "RSA", alg: "RS256", n, e: "AQAB" };
  const [proof, text] = [Uint8Array.from(signature), Uint8Array.from(utf8ToBytes(signed))];
  try {
    const key = await crypto.subtle.importKey("jwk", publicKey, scheme, false, ["verify"]);
    return await crypto.subtle.verify(scheme, key, proof, text);
  } catch {
    return true;
  }
}

/* ------------------------------------------------------------------- the link */

/**
 * The contract's approval of one `register` call. A contract has no key to sign with. What
 * stands in place of its signature is what it looks at: Telegram's signature and the proof.
 */
function approvalOf(
  link: Omit<RegisterVoucher, "authEntry">,
  answer: Answer,
  proof: Uint8Array,
  validUntilLedger: number,
): RegisterVoucher {
  const evidence = nativeToScVal(
    {
      digest: hash(utf8ToBytes(answer.signed)),
      made_at: BigInt(answer.madeAt),
      proof,
      signature: answer.signature,
    },
    {
      type: {
        digest: ["symbol", "bytes"],
        made_at: ["symbol", "u64"],
        proof: ["symbol", "bytes"],
        signature: ["symbol", "bytes"],
      },
    },
  );
  const [nonce = 0n] = crypto.getRandomValues(new BigInt64Array(1));
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(link.attester).toScAddress(),
        nonce,
        signatureExpirationLedger: validUntilLedger,
        signature: evidence,
      }),
    ),
    rootInvocation: registerInvocation(link),
  });
  return { ...link, authEntry: entry.toXdr("base64") };
}

/**
 * Links the number that Telegram's answer names to `owner`, or links it for another month.
 * Everything about the answer is looked at here first, so a proof is made only when the link
 * can work.
 *
 * "not_proven": the answer is not Telegram's, not for this wallet, too old, or names no number
 * that this login can link. "not_a_phone": it names one of Telegram's own (+888…), which works
 * nowhere else. "taken": the number leads to another wallet. "no_proof": this device could not
 * make the proof.
 *
 * With `practice` the answer is one of the pretend Telegram's, and it can name a practice number
 * only. That link lasts a day.
 *
 * Places that are given one by one have to name the `lookupKey`: without it the answer is
 * "unavailable". Everywhere else a missing key means the published test key, which hides
 * nothing. An identifier made with that one stays on the ledger for good, and everybody could
 * try all phone numbers against it. A deployment as a whole brings its own key.
 */
export async function claimProvenNumber(
  opts: Places &
    WhichLogin & {
      owner: Owner;
      /** From `startNumberProof`. */
      salt: Uint8Array;
      idToken: string;
      makeProof: MakeProof;
      /**
       * For how many days, counted from the login. 30 when it is left out, which is also the
       * most, and always one for a practice number. Until a link ends, only its wallet can move
       * it or turn it off. So a wallet that will be gone soon should not get a whole month.
       */
      days?: number;
      /** Called before the proof is made, so that a screen can show the number meanwhile. */
      onNumber?: OnNumber;
      fetch?: typeof fetch;
    },
): Promise<ClaimResult> {
  const { directory: named, pay, pepperUrl, lookupKey } = settlePlaces(opts);
  const contract = named && contractFor(named, opts.practice);
  if (!contract || !lookupKey) return { ok: false, error: "unavailable" };
  // Every record that the contract vouches for has the contract as its attester.
  const directory = { ...named, attester: contract.contractId };
  const reader = { ...directory, fetch: opts.fetch };

  const { salt } = opts;
  const owner = addressOf(opts.owner);
  const tie = tieOf(directory, contract, owner);
  const answer = readAnswer(opts.idToken);
  if (
    !answer ||
    !Number.isSafeInteger(answer.madeAt) ||
    answer.app !== contract.app ||
    answer.nonce !== nonceOf(tie, salt) ||
    isDemoNumber(answer.number) ||
    // The contract would approve any number here. A link counts for a reader only when the
    // contract is the one that the rule names for the number, so no other is ever made.
    vouchingFor(answer.number, named).attester !== contract.contractId
  ) {
    return { ok: false, error: "not_proven" };
  }
  const { number, madeAt } = answer;
  // Telegram has numbers of its own. No look-up takes one, so nobody could ever pay it.
  if (tryToE164(number) !== number) return { ok: false, error: "not_a_phone" };

  const askForTime = () => ledgerClock(reader).catch(() => null);
  const [key, found, clock] = await Promise.all([
    keyInContract(reader, contract),
    ownPepper(number, { pepperUrl, lookupKey, fetch: opts.fetch }),
    askForTime(),
  ]);
  if (found?.status === "rate_limited") {
    return { ok: false, error: "rate_limited", retryAfter: found.retryAfter };
  }
  if (!key || !clock || found?.status !== "ok") return { ok: false, error: "unavailable" };
  const isFresh = clock.now - madeAt <= FRESH_SECONDS && madeAt - clock.now <= AHEAD_SECONDS;
  if (!isFresh || !(await isSigned(answer, key))) return { ok: false, error: "not_proven" };

  const { pepper, keyVersion } = found;
  const identifier = identifierOf(number, found, 2);
  const held = await readDirectory(identifier, reader);
  if (held.status === "unavailable") return { ok: false, error: "unavailable" };
  if (held.status === "conflict" || (held.status === "found" && held.record.owner !== owner)) {
    return { ok: false, error: "taken" };
  }

  opts.onNumber?.(number);
  let proof: Uint8Array;
  try {
    proof = await opts.makeProof({ signed: answer.signed, pepper, keyVersion, tie, salt });
    if (proof.length !== PROOF_BYTES) throw new RangeError("This is not a proof.");
  } catch {
    return { ok: false, error: "no_proof" };
  }

  // The directory takes a link for five minutes after `issuedAt`. A proof can take a while, so
  // the time is asked for again.
  const later = await askForTime();
  if (!later) return { ok: false, error: "unavailable" };
  const longest = opts.practice ? PRACTICE_DAYS : LINK_DAYS;
  const days = Math.min(opts.days ?? longest, longest);
  const link = {
    contractId: directory.contractId,
    attester: directory.attester,
    identifier,
    owner,
    issuedAt: later.now,
    expiresAt: madeAt + Math.floor(days * DAY_SECONDS),
  };
  return linkWithVoucher({
    number,
    voucher: approvalOf(link, answer, proof, later.sequence + APPROVAL_LEDGERS),
    owner: opts.owner,
    directory,
    pay,
    identifier,
    fetch: opts.fetch,
  });
}
