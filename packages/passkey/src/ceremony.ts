/**
 * The two prompts a browser can show for a passkey: make one, and ask one. This file knows
 * the browser's side of it and nothing about wallets.
 *
 * No server takes part. A passkey normally proves to a server who somebody is. Here it makes a
 * secret on the device (the WebAuthn "prf" extension), and then the challenge is random and
 * nobody checks the signed answer. Or, for a smart wallet, the challenge is what is being
 * approved, and Stellar checks the signed answer.
 */
import { fromBase64Url, randomBytes, toBase64, utf8, type Bytes } from "./bytes";
import { PRF_INPUT } from "./derive";
import { PasskeyError, type PasskeyErrorReason } from "./errors";

export interface CeremonyOptions {
  /**
   * The address that owns the passkey, such as "app.example.com". The page's own host when left
   * out. A passkey answers to this address only, for good: see the README before choosing one.
   */
  rpId?: string;
  /** Ends the prompt. The call then fails with "cancelled". */
  signal?: AbortSignal;
  /** How long the prompt may stay open, in milliseconds. Two minutes when left out. */
  timeout?: number;
}

export interface Answer {
  credentialId: string;
  /** The passkey's 32 secret bytes, or null when the place it is kept in gives none. */
  prf: Bytes | null;
  /**
   * The random bytes the passkey was made with (its "user handle"). It hands them out only
   * with an answer, and some leave them out: then this is null.
   */
  handle: Bytes | null;
}

/** What is known about a passkey that was just made. */
export interface NewPasskey extends Answer {
  /** The passkey says that it will never give a secret, so there is no need to ask it. */
  neverGivesSecret: boolean;
  /** Its public key: a P-256 point of 65 bytes. Null for a passkey of another kind. */
  publicKey: Bytes | null;
}

/** The passkey's signature over a challenge, in the three parts a verifier needs. */
export interface Assertion {
  authenticatorData: Bytes;
  /** The browser's note about the request, as JSON. It names the challenge and the site. */
  clientData: Bytes;
  /** ECDSA in DER for a P-256 passkey. */
  signature: Bytes;
}

const TIMEOUT_MS = 120_000;
/** A browser that has not closed its prompt this long after its time is made to. */
const GRACE_MS = 5_000;
const ES256 = -7;
const RS256 = -257;
/** Nobody reads a prompt and closes it this fast, so a quicker "no" came from the browser. */
const FASTER_THAN_A_PERSON_MS = 350;

let promptIsOpen = false;

/** The browser allows one prompt at a time, so a second request fails here and not halfway. */
async function oneAtATime<T>(run: () => Promise<T>): Promise<T> {
  if (promptIsOpen) throw new PasskeyError("busy");
  promptIsOpen = true;
  try {
    return await run();
  } finally {
    promptIsOpen = false;
  }
}

/** What the browser's error most likely means. See PasskeyErrorReason for how sure that is. */
function reasonOf(error: unknown, asked: "create" | "get", elapsed: number): PasskeyErrorReason {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  switch (name) {
    case "AbortError":
      return "cancelled";
    case "NotSupportedError":
    case "ConstraintError":
      return "unsupported";
    case "InvalidStateError":
      return asked === "create" ? "exists" : "blocked";
    case "OperationError":
      return "busy";
    case "NotAllowedError": {
      if (elapsed >= FASTER_THAN_A_PERSON_MS) return "cancelled";
      const inFront = typeof document === "undefined" || document.hasFocus();
      return asked === "get" && inFront ? "not_found" : "blocked";
    }
    default:
      return "blocked";
  }
}

async function ask(
  asked: "create" | "get",
  request: () => Promise<Credential | null> | undefined,
): Promise<PublicKeyCredential> {
  if (globalThis.isSecureContext === false) throw new PasskeyError("blocked");
  return oneAtATime(async () => {
    const started = performance.now();
    let credential: Credential | null | undefined;
    try {
      const pending = request();
      // An old browser, or one where a setting has switched passkeys off.
      if (!pending) throw new PasskeyError("unsupported");
      credential = await pending;
    } catch (cause) {
      if (cause instanceof PasskeyError) throw cause;
      throw new PasskeyError(reasonOf(cause, asked, performance.now() - started), { cause });
    }
    if (!credential) throw new PasskeyError("not_found");
    return credential as PublicKeyCredential;
  });
}

/** Copies the secret out of the browser's answer and wipes the original. */
function takePrf(passkey: PublicKeyCredential): Bytes | null {
  const first = passkey.getClientExtensionResults().prf?.results?.first;
  if (!first) return null;
  const original =
    first instanceof ArrayBuffer
      ? new Uint8Array(first)
      : new Uint8Array(first.buffer, first.byteOffset, first.byteLength);
  const secret = new Uint8Array(original);
  original.fill(0);
  return secret.length === 32 ? secret : null;
}

/** What comes before the point in the DER of every P-256 public key. */
const P256_PREFIX = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgA";

/** The public key of a passkey that was just made. Browsers give it at no other time. */
function publicKeyOf(passkey: PublicKeyCredential): Bytes | null {
  const response = passkey.response as AuthenticatorAttestationResponse | undefined;
  if (response?.getPublicKeyAlgorithm?.() !== ES256) return null;
  const der = new Uint8Array(response.getPublicKey?.() ?? new ArrayBuffer(0));
  const fits = der.length === 91 && der[26] === 4 && toBase64(der).startsWith(P256_PREFIX);
  return fits ? der.slice(26) : null;
}

/**
 * The caller's signal, and one of our own in case the browser forgets the time limit: a prompt
 * that never ended would keep every later one from opening.
 */
function endOf(signal: AbortSignal | undefined, timeout: number): AbortSignal {
  const tooLate = AbortSignal.timeout(timeout + GRACE_MS);
  return signal ? AbortSignal.any([signal, tooLate]) : tooLate;
}

const prf = () => ({ prf: { eval: { first: utf8(PRF_INPUT) } } });
const passkeys = () => (typeof navigator === "undefined" ? undefined : navigator.credentials);

/**
 * Makes a passkey on this device. The person sees `name` in the prompt and later in their list
 * of passkeys.
 */
export async function makePasskey(
  options: CeremonyOptions & { name: string; exclude?: readonly string[] },
): Promise<NewPasskey> {
  const { name, rpId, signal, timeout = TIMEOUT_MS, exclude = [] } = options;
  // Random, as the standard asks: it must say nothing about the person.
  const handle = randomBytes(32);
  const publicKey: PublicKeyCredentialCreationOptions & { hints: string[] } = {
    rp: { name, ...(rpId ? { id: rpId } : {}) },
    user: { id: handle, name, displayName: name },
    challenge: randomBytes(32),
    // Between these two every passkey provider can make one. Stellar can check only the first.
    pubKeyCredParams: [ES256, RS256].map((alg) => ({ type: "public-key", alg })),
    authenticatorSelection: {
      // Discoverable, so that somebody who comes back needs nothing stored on the device.
      residentKey: "required",
      requireResidentKey: true,
      userVerification: "required",
    },
    excludeCredentials: exclude.map(descriptor),
    // This device first, before a security key or a phone. TypeScript does not know it yet.
    hints: ["client-device"],
    attestation: "none",
    timeout,
    extensions: prf(),
  };
  const made = await ask("create", () =>
    passkeys()?.create?.({ signal: endOf(signal, timeout), publicKey }),
  );
  return {
    credentialId: made.id,
    prf: takePrf(made),
    handle,
    neverGivesSecret: made.getClientExtensionResults().prf?.enabled === false,
    publicKey: publicKeyOf(made),
  };
}

/**
 * Asks for a passkey of this site: the one named, or whichever the person picks. With `sign` it
 * signs those bytes, and gives no secret; without, it signs random ones.
 */
export async function askPasskey(
  options: CeremonyOptions & { credentialId?: string; sign?: Uint8Array },
): Promise<Answer & { assertion: Assertion }> {
  const { rpId, signal, timeout = TIMEOUT_MS, credentialId, sign } = options;
  const publicKey: PublicKeyCredentialRequestOptions = {
    ...(rpId ? { rpId } : {}),
    challenge: sign ? new Uint8Array(sign) : randomBytes(32),
    allowCredentials: credentialId ? [descriptor(credentialId)] : [],
    userVerification: "required",
    timeout,
    ...(sign ? {} : { extensions: prf() }),
  };
  const asked = await ask("get", () =>
    passkeys()?.get?.({ signal: endOf(signal, timeout), publicKey }),
  );
  const response = asked.response as AuthenticatorAssertionResponse;
  return {
    credentialId: asked.id,
    prf: takePrf(asked),
    handle: response.userHandle?.byteLength ? new Uint8Array(response.userHandle) : null,
    assertion: {
      authenticatorData: new Uint8Array(response.authenticatorData),
      clientData: new Uint8Array(response.clientDataJSON),
      signature: new Uint8Array(response.signature),
    },
  };
}

function descriptor(credentialId: string): PublicKeyCredentialDescriptor {
  return { type: "public-key", id: fromBase64Url(credentialId) };
}

/**
 * Tells the place where passkeys are kept that this one is of no use, so that it can take it
 * off the person's list. Newer browsers only, and never a reason to fail.
 */
export async function discardPasskey(credentialId: string, rpId?: string): Promise<void> {
  try {
    await globalThis.PublicKeyCredential?.signalUnknownCredential?.({
      rpId: rpId ?? globalThis.location.hostname,
      credentialId,
    });
  } catch {
    // The passkey stays in the list. It opens nothing.
  }
}
