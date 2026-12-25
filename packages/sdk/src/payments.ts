import {
  Asset,
  FeeBumpTransaction,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import type { PayAsset } from "./checked-payment";
import { INCLUSION_FEE } from "./contract-call";
import { isMissing, soonest } from "./rpc";
import { freshAccount, markUsed } from "./sequence";

/**
 * A plain XLM payment on testnet, built for Horizon. Nothing here goes through a contract, so
 * the record is not checked again inside this payment: `prepareCheckedPayment` does that.
 */
export async function buildPayment(opts: {
  horizon: Horizon.Server;
  from: string;
  to: string;
  amountXlm: string;
  memoText?: string;
}): Promise<Transaction> {
  const read = () => soonest(() => opts.horizon.loadAccount(opts.from));
  const source = await freshAccount(read, Networks.TESTNET, opts.from);
  let builder = new TransactionBuilder(source, {
    fee: INCLUSION_FEE,
    networkPassphrase: Networks.TESTNET,
  }).addOperation(
    Operation.payment({ destination: opts.to, asset: Asset.native(), amount: opts.amountXlm }),
  );
  if (opts.memoText) builder = builder.addMemo(Memo.text(opts.memoText));
  return builder.setTimeout(180).build();
}

/**
 * A payment that Horizon did not confirm. A refusal has Horizon's result codes in `codes`, such as
 * "tx_failed" and "op_no_trust". Without one, as in ["network"] or ["http_504"], no answer came
 * back, and the payment may have gone through all the same: look its hash up before you pay again.
 */
export class PaymentError extends Error {
  override readonly name = "PaymentError";
  readonly codes: string[];
  constructor(codes: string[]) {
    super(`Payment failed: ${codes.join(", ") || "unknown"}`);
    this.codes = codes;
  }
}

function resultCodesOf(err: unknown): string[] {
  const e = err as {
    response?: {
      data?: { extras?: { result_codes?: { transaction?: string; operations?: string[] } } };
      status?: number;
    };
  };
  const rc = e?.response?.data?.extras?.result_codes;
  if (rc)
    return [rc.transaction, ...(rc.operations ?? [])].filter(
      (c): c is string => typeof c === "string",
    );
  if (e?.response?.status) return [`http_${e.response.status}`];
  return ["network"];
}

/** Submits to Horizon and waits for the ledger. Throws PaymentError on failure. */
export async function submitPayment(
  horizon: Horizon.Server,
  tx: Transaction,
): Promise<{ hash: string; ledger: number }> {
  try {
    const res = await horizon.submitTransaction(tx);
    markUsed(tx, res.ledger);
    if (!res.successful) throw new PaymentError(["tx_failed"]);
    return { hash: res.hash, ledger: res.ledger };
  } catch (err) {
    if (err instanceof PaymentError) throw err;
    const codes = resultCodesOf(err);
    // A ledger took it, and the payment inside failed: its number is used up all the same.
    if (codes[0] === "tx_failed") markUsed(tx);
    throw new PaymentError(codes);
  }
}

/** Signs in memory with a key that never leaves this module's caller. */
export function keySigner(kp: Keypair): (tx: Transaction) => Transaction {
  return (tx) => {
    tx.sign(kp);
    return tx;
  };
}

/**
 * What a wallet's answer to "approve this payment" turned out to be:
 * - "approved": the same payment, signed by the wallet's account for the same network;
 * - "changed": not the payment it was asked to approve;
 * - "other_network": the wallet's account signed it, but for another network;
 * - "other_account": it was signed, but not by the account that was asked;
 * - "unsigned": it came back with no signature at all.
 */
export type WalletApproval =
  "approved" | "changed" | "other_network" | "other_account" | "unsigned";

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/**
 * Checks what a wallet sent back for a payment it was asked to approve, and takes only
 * its signature.
 *
 * The answer counts only when it is the very transaction that was built: the same
 * hash on its network, which covers the destination, the amount, the note and the fee.
 * Anything else is "changed". From a matching answer only a signature that `signer`
 * made over that hash is added to `tx`. Nothing else from the wallet is used, so the
 * transaction that gets submitted is always the one built here, for the network it names.
 *
 * When no signature counts, the reason is read from the signatures' hints (the last
 * bytes of the key that made each one): one from `signer` that does not fit this hash
 * was made for another network; none from `signer` means another account answered.
 */
export function acceptWalletSignature(
  tx: Transaction,
  signedXdr: string,
  signer: string,
): WalletApproval {
  let answer: ReturnType<typeof TransactionBuilder.fromXdr>;
  try {
    answer = TransactionBuilder.fromXdr(signedXdr, tx.networkPassphrase);
  } catch {
    return "changed";
  }
  if (answer instanceof FeeBumpTransaction) return "changed";
  const hash = tx.hash();
  if (!sameBytes(answer.hash(), hash)) return "changed";

  const key = Keypair.fromPublicKey(signer);
  const hint = key.signatureHint();
  let fromSigner = false;
  for (const signature of answer.signatures) {
    if (!sameBytes(signature.hint.toBytes(), hint)) continue;
    fromSigner = true;
    if (!key.verify(hash, signature.signature)) continue;
    tx.addDecoratedSignature(signature);
    return "approved";
  }
  if (fromSigner) return "other_network";
  return answer.signatures.length > 0 ? "other_account" : "unsigned";
}

const UNITS = 10_000_000n;
/** The network holds back half an XLM for an account, and for each thing the account owns. */
const BASE_RESERVE_STROOPS = 5_000_000n;

/** "1.5" as 15000000n. Throws on anything that is not a plain positive amount. */
function toUnits(amount: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!match) throw new Error("not an amount");
  return BigInt(match[1]!) * UNITS + BigInt((match[2] ?? "").padEnd(7, "0"));
}

export type PayerFunds = "ok" | "no_account" | "not_enough";

/**
 * Whether `account` can send `amount` right now. The account has to exist on testnet, and
 * what it may spend has to cover the amount and the fee: its balance, less what the network
 * holds back for the account and less what is tied up in its open offers. For an issued asset
 * the amount comes from that balance, and only the fee from the XLM.
 * One request. Throws when Horizon cannot be reached.
 */
export async function checkPayerFunds(opts: {
  horizon: Horizon.Server;
  account: string;
  /** Decimal, for example "1.5". */
  amount: string;
  /** XLM when left out. */
  asset?: Pick<PayAsset, "code" | "issuer">;
  /** What the payment may cost, in stroops. A contract call costs more than a plain payment. */
  feeStroops?: bigint;
}): Promise<PayerFunds> {
  let account: Awaited<ReturnType<Horizon.Server["loadAccount"]>>;
  try {
    account = await soonest(() => opts.horizon.loadAccount(opts.account));
  } catch (err) {
    if (isMissing(err)) return "no_account";
    throw err;
  }
  const native = account.balances.find((line) => line.asset_type === "native");
  if (!native) return "not_enough";
  const fee = opts.feeStroops ?? BigInt(INCLUSION_FEE);
  const amount = toUnits(opts.amount);
  const entries = 2 + account.subentry_count + account.num_sponsoring - account.num_sponsored;
  const heldBack = BigInt(Math.max(0, entries)) * BASE_RESERVE_STROOPS;
  const xlm = toUnits(native.balance) - toUnits(native.selling_liabilities ?? "0") - heldBack;

  const { asset } = opts;
  if (!asset || asset.issuer === null) return xlm >= amount + fee ? "ok" : "not_enough";

  const line = account.balances.find(
    (l) => "asset_code" in l && l.asset_code === asset.code && l.asset_issuer === asset.issuer,
  );
  if (!line || !("selling_liabilities" in line)) return "not_enough";
  const held = toUnits(line.balance) - toUnits(line.selling_liabilities ?? "0");
  return held >= amount && xlm >= fee ? "ok" : "not_enough";
}

export type IncomingPayment = {
  id: string;
  hash: string;
  from: string;
  /** Horizon 7-decimal string, for example "1.0000000". */
  amount: string;
  /** "XLM", or the code of one of the assets that were asked for. */
  asset: string;
  /** ISO time. */
  at: string;
  /**
   * The words that came with the payment, or null: the note of a payment through the pay
   * contract, or the text memo of a plain one. They are public and written by the payer: show
   * them as plain text only, never as a link.
   */
  memo: string | null;
};

/**
 * A payment as the payments list gives it. `memo` is left out when the list does not say: a
 * plain payment keeps its memo on the transaction, see readPaymentMemo.
 */
export type IncomingPaymentSummary = Omit<IncomingPayment, "memo"> & { memo?: string | null };

/** What to report besides XLM, and whose notes to read. */
export type IncomingOptions = {
  /** Issued assets to report as well. Anything else that arrives is left out. */
  assets?: readonly PayAsset[];
  /** The pay contract (C...): its payments carry their note with them. */
  payContractId?: string;
};

type MemoFields = { memo_type?: string; memo?: string };

/** Only a text memo is a note. Id, hash and return memos are not words a person wrote. */
function textMemo(tx: MemoFields | undefined): string | null {
  if (!tx || tx.memo_type !== "text") return null;
  return typeof tx.memo === "string" && tx.memo.length > 0 ? tx.memo : null;
}

type AssetFields = { asset_type: string; asset_code?: string; asset_issuer?: string };

/** "XLM", the code of an asset that was asked for, or null for any other. */
function assetCodeOf(rec: AssetFields, opts: IncomingOptions): string | null {
  if (rec.asset_type === "native") return "XLM";
  const known = opts.assets?.some(
    (a) => a.issuer !== null && a.code === rec.asset_code && a.issuer === rec.asset_issuer,
  );
  return known && rec.asset_code ? rec.asset_code : null;
}

/** Where `note` is in a call to `pay`: after the contract, the function and eight arguments. */
const NOTE_PARAMETER = 10;

/** The note in a direct call to `pay` on the pay contract, or null. */
function noteOf(
  parameters: ReadonlyArray<{ value: string }> | undefined,
  payContractId: string | undefined,
): string | null {
  const read = (i: number): unknown => {
    const parameter = parameters?.[i];
    return parameter ? scValToNative(xdr.ScVal.fromXDR(parameter.value, "base64")) : null;
  };
  try {
    if (!payContractId || read(0) !== payContractId || read(1) !== "pay") return null;
    const note = read(NOTE_PARAMETER);
    return typeof note === "string" && note.length > 0 ? note : null;
  } catch {
    return null;
  }
}

/**
 * The successful payments into account that a Horizon record describes. Most describe none.
 * Money that comes from the account itself, as when it trades one asset for another, is not one.
 */
function incomingOf(
  rec: Horizon.ServerApi.OperationRecord,
  account: string,
  opts: IncomingOptions,
): IncomingPaymentSummary[] {
  if (rec.transaction_successful === false) return [];
  const { OperationResponseType: Type } = Horizon.HorizonApi;
  const common = { hash: rec.transaction_hash, at: rec.created_at };

  if (
    rec.type === Type.payment ||
    rec.type === Type.pathPayment ||
    rec.type === Type.pathPaymentStrictSend
  ) {
    const p = rec as Horizon.ServerApi.PaymentOperationRecord;
    const asset = assetCodeOf(p, opts);
    if (p.to !== account || p.from === account || asset === null) return [];
    return [{ id: p.id, ...common, from: p.from, amount: p.amount, asset }];
  }

  if (rec.type === Type.invokeHostFunction) {
    // A contract moved the money. Horizon lists each movement the call made.
    const call = rec as Horizon.ServerApi.InvokeHostFunctionOperationRecord;
    const memo = noteOf(call.parameters, opts.payContractId);
    return (call.asset_balance_changes ?? []).flatMap((change, i) => {
      const asset = assetCodeOf(change, opts);
      if (change.type !== "transfer" || change.to !== account || change.from === account) return [];
      if (asset === null) return [];
      const id = i === 0 ? call.id : `${call.id}-${i}`;
      return [{ id, ...common, from: change.from, amount: change.amount, asset, memo }];
    });
  }
  return [];
}

const POLL_MS = 4_000;

/**
 * Watches payments into account, starting from now: XLM, and the issued assets in `assets`,
 * whether they were sent plainly or through a contract. Uses the Horizon stream;
 * if the stream reports an error it also polls every 4 s, from the last payment it has seen
 * or, when the stream never opened, from the newest one there was when watching started.
 * Each payment is delivered once, with the words that came with it: both requests ask Horizon
 * to include the transaction (join=transactions), so no second request is made. Returns stop().
 */
export function watchPayments(
  opts: {
    horizon: Horizon.Server;
    account: string;
    onPayment: (p: IncomingPayment) => void;
    onError?: (e: unknown) => void;
  } & IncomingOptions,
): () => void {
  const seen = new Set<string>();
  /** The last record seen, or null while none has been. */
  let cursor: string | null = null;
  let stopped = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;

  const payments = () => opts.horizon.payments().forAccount(opts.account).join("transactions");

  // Where "now" was when watching started. A poll cannot use the word: Horizon answers
  // cursor=now with an empty page every time, so a poll from there never sees anything.
  // "0" is the beginning: an account with no payments yet has none to skip.
  const newest = () => soonest(() => payments().order("desc").limit(1).call());
  const start: Promise<string | null> = newest().then(
    (page) => page.records[0]?.paging_token ?? "0",
    () => null,
  );

  const handle = (rec: Horizon.ServerApi.OperationRecord) => {
    if (stopped) return;
    if (rec.paging_token) cursor = rec.paging_token;
    for (const payment of incomingOf(rec, opts.account, opts)) {
      if (seen.has(payment.id)) continue;
      seen.add(payment.id);
      // The Stellar SDK keeps the included transaction as it came under "transaction_attr".
      const tx = (rec as { transaction_attr?: MemoFields }).transaction_attr;
      opts.onPayment({ ...payment, memo: payment.memo ?? textMemo(tx) });
    }
  };

  const poll = async () => {
    if (stopped) return;
    try {
      cursor ??= await start;
      if (cursor === null) {
        // Not even the starting point could be read: take it now.
        cursor = (await newest()).records[0]?.paging_token ?? "0";
      }
      const from = cursor;
      const page = await soonest(() => payments().cursor(from).order("asc").limit(50).call());
      for (const rec of page.records) handle(rec as Horizon.ServerApi.OperationRecord);
    } catch (e) {
      opts.onError?.(e);
    }
    if (!stopped) pollTimer = setTimeout(() => void poll(), POLL_MS);
  };

  const closeStream = payments()
    .cursor("now")
    .stream({
      onmessage: (rec) => handle(rec as unknown as Horizon.ServerApi.OperationRecord),
      onerror: (e) => {
        opts.onError?.(e);
        if (!stopped && pollTimer === undefined) pollTimer = setTimeout(() => void poll(), POLL_MS);
      },
    });

  return () => {
    stopped = true;
    closeStream();
    if (pollTimer !== undefined) clearTimeout(pollTimer);
  };
}

/**
 * The latest payments into account, oldest first (the newest 20 records by default): XLM, and
 * the issued assets in `assets`. The memo of a plain payment is not read here, which keeps a
 * repeated call small: see readPaymentMemo. Throws when Horizon cannot be reached.
 */
export async function recentIncomingPayments(
  opts: { horizon: Horizon.Server; account: string; limit?: number } & IncomingOptions,
): Promise<IncomingPaymentSummary[]> {
  const { horizon, account, limit = 20 } = opts;
  const page = await soonest(() =>
    horizon.payments().forAccount(account).order("desc").limit(limit).call(),
  );
  return [...page.records]
    .reverse()
    .flatMap((rec) => incomingOf(rec as Horizon.ServerApi.OperationRecord, opts.account, opts));
}

/**
 * The text memo of one transaction, or null when it has none or a memo of another kind.
 * One request. Throws when Horizon cannot be reached.
 */
export async function readPaymentMemo(
  horizon: Horizon.Server,
  hash: string,
): Promise<string | null> {
  return textMemo(await soonest(() => horizon.transactions().transaction(hash).call()));
}

/** stellar.expert links, for example explorerUrl("https://stellar.expert/explorer/testnet", "tx", hash). */
export function explorerUrl(base: string, kind: "tx" | "account", id: string): string {
  return `${base.replace(/\/+$/, "")}/${kind}/${encodeURIComponent(id)}`;
}
