/**
 * The page the browser tests run on: the package as an app would use it, and nothing else.
 * Everything a test needs is on `window.app`. The open wallet lives in this page's memory, so
 * leaving the page loses it, as it should.
 */
import { xdr } from "@stellar/stellar-sdk";
import {
  PasskeyError,
  asStellarWallet,
  createPasskeyWallet,
  openPasskeyWallet,
  passkeySupport,
  type PasskeyWallet,
} from "../src";
import { createSmartWallet, openSmartWallet, type SmartWallet } from "../src/smart";

let wallet: PasskeyWallet | null = null;
let smart: SmartWallet | null = null;

function open(): PasskeyWallet {
  if (!wallet) throw new Error("no wallet is open in this page");
  return wallet;
}

/** What a test can read about a wallet. */
const facts = ({ address, credentialId }: PasskeyWallet | SmartWallet) => ({
  address,
  credentialId,
});

/** Errors do not survive the way back to the test, so they go as plain data. */
async function told<T>(call: () => Promise<T>) {
  try {
    return { ok: true as const, value: await call() };
  } catch (error) {
    const reason = error instanceof PasskeyError ? error.reason : String(error);
    const credentialId = error instanceof PasskeyError ? error.credentialId : null;
    return { ok: false as const, reason, credentialId };
  }
}

function openSmart(): SmartWallet {
  if (!smart) throw new Error("no smart wallet is open in this page");
  return smart;
}

const app = {
  support: passkeySupport,
  create: (sessionMs = 0) =>
    told(async () => {
      wallet = await createPasskeyWallet({ name: "Example wallet", sessionMs });
      return facts(wallet);
    }),
  reopen: (credentialId?: string) =>
    told(async () => {
      wallet = await openPasskeyWallet({ credentialId });
      return facts(wallet);
    }),
  isOpen: () => wallet !== null,
  signTransaction: (xdr: string) =>
    told(async () => (await asStellarWallet(open()).signTransaction(xdr)).signedTxXdr),
  signAuthEntry: (preimage: string) =>
    told(async () => (await asStellarWallet(open()).signAuthEntry(preimage)).signedAuthEntry),
  remember: async (text: string) => localStorage.setItem("note", await open().seal(text)),
  recall: () => told(async () => open().unseal(localStorage.getItem("note") ?? "")),

  /** As an app does it: the classic wallet first, and the smart one when there is no secret. */
  createEither: () =>
    told(async () => {
      try {
        wallet = await createPasskeyWallet({ name: "Example wallet", orSmart: true });
        return facts(wallet);
      } catch (error) {
        if (!(error instanceof PasskeyError) || error.reason !== "no_prf") throw error;
        smart = await createSmartWallet({
          name: "Example wallet",
          passkey: error.passkey ?? undefined,
          // The test sends it: a contract account has nobody who could.
          send: (creation) => window.send(creation.toXdr("base64")),
        });
        return facts(smart);
      }
    }),
  reopenSmart: () =>
    told(async () => {
      smart = await openSmartWallet();
      return facts(smart);
    }),
  approve: (entry: string, validUntilLedger: number) =>
    told(async () => {
      const asked = xdr.SorobanAuthorizationEntry.fromXdr(entry, "base64");
      return (await openSmart().signAuthEntry(asked, { validUntilLedger })).toXdr("base64");
    }),
  rememberSmart: async (text: string) => localStorage.setItem("note", await openSmart().seal(text)),
  recallSmart: () => told(async () => openSmart().unseal(localStorage.getItem("note") ?? "")),
};

export type App = typeof app;

declare global {
  interface Window {
    app: App;
    /** Sends one call from an account of the test's, and answers when a ledger has it. */
    send: (operationXdr: string) => Promise<void>;
  }
}
window.app = app;
document.title = "ready";
