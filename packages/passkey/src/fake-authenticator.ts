/**
 * A stand-in for the browser and the app that keeps passkeys. Tests only; it is not part of
 * the published package.
 *
 * It answers the way the standard says (WebAuthn Level 3, "prf"): the browser hashes the
 * question, and the passkey answers with an HMAC under a secret of its own. Each way in which
 * a real provider was seen to misbehave is a switch.
 */
import { randomBytes, toBase64Url, utf8, type Bytes } from "./bytes";

export interface Behaviour {
  /** Gives the secret while the passkey is made. Windows Hello and others do not. */
  prfAtCreation: boolean;
  /** Gives the secret when the passkey is asked. Chrome's own store on a Mac never does. */
  prfWhenAsked: boolean;
  /** Makes a passkey and then refuses every question about it, as Microsoft's manager did. */
  refusesWhenAsked: boolean;
  /** Gives one secret while the passkey is made and another one when it is asked. */
  changesItsMind: boolean;
  /** Says while the passkey is made that it will never give a secret. */
  saysItHasNoSecret: boolean;
  /** Makes the older kind of passkey (RSA), which Stellar cannot check. */
  makesRsa: boolean;
  /** Answers without the random bytes the passkey was made with. */
  keepsTheHandle: boolean;
  /** The person takes this long to answer, in milliseconds. */
  answersAfter: number;
  /** The person closes the prompt. */
  closes: boolean;
}

interface StoredPasskey {
  id: string;
  secret: Bytes;
  /** The user handle. */
  handle: Bytes;
  keys: CryptoKeyPair;
}

const NORMAL: Behaviour = {
  prfAtCreation: true,
  prfWhenAsked: true,
  refusesWhenAsked: false,
  changesItsMind: false,
  saysItHasNoSecret: false,
  makesRsa: false,
  keepsTheHandle: false,
  answersAfter: 0,
  closes: false,
};

export class FakeAuthenticator {
  behaviour: Behaviour;
  readonly passkeys: StoredPasskey[] = [];
  /** Every prompt a person would have seen, in order. */
  readonly prompts: ("create" | "get")[] = [];
  readonly createRequests: PublicKeyCredentialCreationOptions[] = [];
  readonly getRequests: PublicKeyCredentialRequestOptions[] = [];
  /** Every secret handed out, as the same buffers the package received. */
  readonly handedOut: Uint8Array[] = [];
  readonly discarded: string[] = [];

  constructor(behaviour: Partial<Behaviour> = {}) {
    this.behaviour = { ...NORMAL, ...behaviour };
  }

  /** What goes in the place of navigator.credentials. */
  readonly credentials = {
    create: async ({ publicKey, signal }: CredentialCreationOptions) => {
      const request = publicKey!;
      this.prompts.push("create");
      this.createRequests.push(request);
      await this.person(signal);
      const known = request.excludeCredentials?.map((d) => idOf(d.id)) ?? [];
      if (this.passkeys.some((p) => known.includes(p.id))) {
        throw new DOMException("already registered", "InvalidStateError");
      }
      const passkey: StoredPasskey = {
        id: toBase64Url(randomBytes(32)),
        secret: randomBytes(32),
        handle: new Uint8Array(request.user.id as ArrayBuffer),
        keys: (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
          "sign",
          "verify",
        ])) as CryptoKeyPair,
      };
      this.passkeys.push(passkey);
      const spki = await crypto.subtle.exportKey("spki", passkey.keys.publicKey);
      const { prfAtCreation, makesRsa } = this.behaviour;
      return this.answer(passkey, request.extensions, prfAtCreation, {
        getPublicKeyAlgorithm: () => (makesRsa ? -257 : -7),
        getPublicKey: () => spki,
      });
    },
    get: async ({ publicKey, signal }: CredentialRequestOptions) => {
      const request = publicKey!;
      this.prompts.push("get");
      this.getRequests.push(request);
      await this.person(signal);
      const wanted = request.allowCredentials?.map((d) => idOf(d.id)) ?? [];
      const passkey = wanted.length
        ? this.passkeys.find((p) => wanted.includes(p.id))
        : this.passkeys.at(-1);
      if (!passkey || this.behaviour.refusesWhenAsked) throw notAllowed();
      if (this.behaviour.changesItsMind) passkey.secret = randomBytes(32);
      const { prfWhenAsked, keepsTheHandle } = this.behaviour;
      return this.answer(passkey, request.extensions, prfWhenAsked, {
        ...(await assertionOf(passkey, new Uint8Array(request.challenge as ArrayBuffer))),
        userHandle: keepsTheHandle ? null : passkey.handle.slice().buffer,
      });
    },
  };

  /** What goes in the place of window.PublicKeyCredential. */
  readonly PublicKeyCredential = {
    signalUnknownCredential: async ({ credentialId }: UnknownCredentialOptions) => {
      this.discarded.push(credentialId);
    },
  };

  private async person(signal?: AbortSignal): Promise<void> {
    const { answersAfter, closes } = this.behaviour;
    await new Promise<void>((resolve, reject) => {
      const aborted = () => reject(new DOMException("aborted", "AbortError"));
      if (signal?.aborted) return aborted();
      signal?.addEventListener("abort", aborted);
      if (answersAfter > 0) setTimeout(resolve, answersAfter);
      else resolve();
    });
    if (closes) throw notAllowed();
  }

  private async answer(
    passkey: StoredPasskey,
    extensions: AuthenticationExtensionsClientInputs | undefined,
    givesPrf: boolean,
    response: object,
  ) {
    const question = extensions?.prf?.eval?.first as Bytes | undefined;
    const first = givesPrf && question ? await prfOf(passkey.secret, question) : null;
    if (first) this.handedOut.push(new Uint8Array(first));
    const enabled = this.behaviour.saysItHasNoSecret ? { enabled: false } : {};
    const results = { prf: first ? { results: { first } } : enabled };
    return {
      id: passkey.id,
      type: "public-key",
      response,
      getClientExtensionResults: () => results,
    } as unknown as PublicKeyCredential;
  }
}

/** Browsers give this one error for "closed", "timed out" and "nothing found" alike. */
const notAllowed = () =>
  new DOMException("The operation either timed out or was not allowed.", "NotAllowedError");

function idOf(id: BufferSource): string {
  return toBase64Url(id instanceof ArrayBuffer ? new Uint8Array(id) : (id as Uint8Array));
}

/** What a browser hands back when a passkey has signed a challenge. */
async function assertionOf(passkey: StoredPasskey, challenge: Bytes) {
  const note = {
    type: "webauthn.get",
    challenge: toBase64Url(challenge),
    origin: "https://app.example",
  };
  const clientData = utf8(JSON.stringify(note));
  // The site's hash, the flags "present" and "recognised", and a counter.
  const site = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8("app.example")));
  const authenticatorData = new Uint8Array([...site, 0x05, 0, 0, 0, 1]);
  const hashed = new Uint8Array(await crypto.subtle.digest("SHA-256", clientData));
  const compact = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    passkey.keys.privateKey,
    new Uint8Array([...authenticatorData, ...hashed]),
  );
  return {
    authenticatorData: authenticatorData.buffer,
    clientDataJSON: clientData.buffer,
    signature: derOf(new Uint8Array(compact)).buffer,
  };
}

/** Passkeys sign in DER, and the browser's crypto in two plain numbers. */
export function derOf(compact: Uint8Array): Bytes {
  const integer = (bytes: Uint8Array): number[] => {
    const start = bytes.findIndex((byte) => byte !== 0);
    const digits = [...bytes.subarray(start)];
    // A leading bit would mean a negative number.
    const value = digits[0]! & 0x80 ? [0, ...digits] : digits;
    return [0x02, value.length, ...value];
  };
  const body = [...integer(compact.subarray(0, 32)), ...integer(compact.subarray(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

async function prfOf(secret: Bytes, question: Bytes): Promise<ArrayBuffer> {
  const label = utf8("WebAuthn PRF");
  const salted = new Uint8Array([...label, 0, ...question]);
  const asked = await crypto.subtle.digest("SHA-256", salted);
  const key = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, asked);
}
