import {
  Asset,
  BASE_FEE,
  FeeBumpTransaction,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
  type Transaction,
} from "@stellar/stellar-sdk";

/**
 * A classic native XLM payment on testnet, built for Horizon. Nothing here goes
 * through a contract: the record is not re-checked inside this payment.
 */
export async function buildPayment(opts: {
  horizon: Horizon.Server;
  from: string;
  to: string;
  amountXlm: string;
  memoText?: string;
}): Promise<Transaction> {
  const source = await opts.horizon.loadAccount(opts.from);
  let builder = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  }).addOperation(
    Operation.payment({ destination: opts.to, asset: Asset.native(), amount: opts.amountXlm }),
  );
  if (opts.memoText) builder = builder.addMemo(Memo.text(opts.memoText));
  return builder.setTimeout(180).build();
}

/** A failed submission. codes holds Horizon result codes, or ["network"] if Horizon was not reached. */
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
    if (!res.successful) throw new PaymentError(["tx_failed"]);
    return { hash: res.hash, ledger: res.ledger };
  } catch (err) {
    if (err instanceof PaymentError) throw err;
    throw new PaymentError(resultCodesOf(err));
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
 * - "approved": the same payment, signed by the wallet's account for testnet;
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
 * hash on testnet, which covers the destination, the amount, the note and the fee.
 * Anything else is "changed". From a matching answer only a signature that `signer`
 * made over that testnet hash is added to `tx`. Nothing else from the wallet is used,
 * so the transaction that gets submitted is always the one built here, for testnet.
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
    answer = TransactionBuilder.fromXdr(signedXdr, Networks.TESTNET);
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

const STROOPS_PER_XLM = 10_000_000n;
/** The network holds back half an XLM for an account, and for each thing the account owns. */
const BASE_RESERVE_STROOPS = 5_000_000n;

/** "1.5" as 15000000n. Throws on anything that is not a plain positive amount. */
function xlmToStroops(amount: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!match) throw new Error("not an amount");
  return BigInt(match[1]!) * STROOPS_PER_XLM + BigInt((match[2] ?? "").padEnd(7, "0"));
}

export type PayerFunds = "ok" | "no_account" | "not_enough";

/**
 * Whether `account` can send `amountXlm` right now. The account has to exist on testnet,
 * and what it may spend has to cover the amount and the fee: its balance, less what the
 * network holds back for the account and less what is tied up in its open offers.
 * One request. Throws when Horizon cannot be reached.
 */
export async function checkPayerFunds(opts: {
  horizon: Horizon.Server;
  account: string;
  amountXlm: string;
}): Promise<PayerFunds> {
  let account: Awaited<ReturnType<Horizon.Server["loadAccount"]>>;
  try {
    account = await opts.horizon.loadAccount(opts.account);
  } catch (err) {
    if ((err as { response?: { status?: number } })?.response?.status === 404) return "no_account";
    throw err;
  }
  const native = account.balances.find((line) => line.asset_type === "native");
  if (!native) return "not_enough";
  const entries = 2 + account.subentry_count + account.num_sponsoring - account.num_sponsored;
  const heldBack = BigInt(Math.max(0, entries)) * BASE_RESERVE_STROOPS;
  const spendable =
    xlmToStroops(native.balance) - xlmToStroops(native.selling_liabilities ?? "0") - heldBack;
  return spendable >= xlmToStroops(opts.amountXlm) + BigInt(BASE_FEE) ? "ok" : "not_enough";
}

export type IncomingPayment = {
  id: string;
  hash: string;
  from: string;
  /** Horizon 7-decimal string, for example "1.0000000". */
  amount: string;
  asset: "XLM";
  /** ISO time. */
  at: string;
  /**
   * The payment's text memo, or null. A memo is public and written by the payer:
   * show it as plain text only, never as a link.
   */
  memo: string | null;
};

/** A payment as the payments list gives it. The memo sits on its transaction: see readPaymentMemo. */
export type IncomingPaymentSummary = Omit<IncomingPayment, "memo">;

type MemoFields = { memo_type?: string; memo?: string };

/** Only a text memo is a note. Id, hash and return memos are not words a person wrote. */
function textMemo(tx: MemoFields | undefined): string | null {
  if (!tx || tx.memo_type !== "text") return null;
  return typeof tx.memo === "string" && tx.memo.length > 0 ? tx.memo : null;
}

/** The successful native payment into account that a Horizon record describes, or null. */
function incomingOf(
  rec: Horizon.ServerApi.OperationRecord,
  account: string,
): IncomingPaymentSummary | null {
  if (rec.type !== Horizon.HorizonApi.OperationResponseType.payment) return null;
  const p = rec as Horizon.ServerApi.PaymentOperationRecord;
  if (p.to !== account || p.asset_type !== "native") return null;
  if (p.transaction_successful === false) return null;
  return {
    id: p.id,
    hash: p.transaction_hash,
    from: p.from,
    amount: p.amount,
    asset: "XLM",
    at: p.created_at,
  };
}

const POLL_MS = 4_000;

/**
 * Watches native XLM payments into account, starting from now. Uses the Horizon stream;
 * if the stream reports an error it also polls every 4 s, from the last payment it has seen
 * or, when the stream never opened, from the newest one there was when watching started.
 * Each payment is delivered once, with its text memo: both requests ask Horizon to
 * include the transaction (join=transactions), so no second request is made. Returns stop().
 */
export function watchPayments(opts: {
  horizon: Horizon.Server;
  account: string;
  onPayment: (p: IncomingPayment) => void;
  onError?: (e: unknown) => void;
}): () => void {
  const seen = new Set<string>();
  /** The last record seen, or null while none has been. */
  let cursor: string | null = null;
  let stopped = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;

  const payments = () => opts.horizon.payments().forAccount(opts.account).join("transactions");

  // Where "now" was when watching started. A poll cannot use the word: Horizon answers
  // cursor=now with an empty page every time, so a poll from there never sees anything.
  // "0" is the beginning: an account with no payments yet has none to skip.
  const start: Promise<string | null> = payments()
    .order("desc")
    .limit(1)
    .call()
    .then(
      (page) => page.records[0]?.paging_token ?? "0",
      () => null,
    );

  const handle = (rec: Horizon.ServerApi.OperationRecord) => {
    if (stopped) return;
    if (rec.paging_token) cursor = rec.paging_token;
    const payment = incomingOf(rec, opts.account);
    if (!payment || seen.has(payment.id)) return;
    seen.add(payment.id);
    // The Stellar SDK keeps the included transaction as it came under "transaction_attr".
    const tx = (rec as { transaction_attr?: MemoFields }).transaction_attr;
    opts.onPayment({ ...payment, memo: textMemo(tx) });
  };

  const poll = async () => {
    if (stopped) return;
    try {
      cursor ??= await start;
      if (cursor === null) {
        // Not even the starting point could be read: take it now.
        const newest = await payments().order("desc").limit(1).call();
        cursor = newest.records[0]?.paging_token ?? "0";
      }
      const page = await payments().cursor(cursor).order("asc").limit(50).call();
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
 * The latest native XLM payments into account, oldest first (the newest 20 by default).
 * Memos are not read here, which keeps a repeated call small: see readPaymentMemo.
 * Throws when Horizon cannot be reached.
 */
export async function recentIncomingPayments(opts: {
  horizon: Horizon.Server;
  account: string;
  limit?: number;
}): Promise<IncomingPaymentSummary[]> {
  const page = await opts.horizon
    .payments()
    .forAccount(opts.account)
    .order("desc")
    .limit(opts.limit ?? 20)
    .call();
  const found: IncomingPaymentSummary[] = [];
  for (const rec of [...page.records].reverse()) {
    const payment = incomingOf(rec as Horizon.ServerApi.OperationRecord, opts.account);
    if (payment) found.push(payment);
  }
  return found;
}

/**
 * The text memo of one transaction, or null when it has none or a memo of another kind.
 * One request. Throws when Horizon cannot be reached.
 */
export async function readPaymentMemo(
  horizon: Horizon.Server,
  hash: string,
): Promise<string | null> {
  const tx = await horizon.transactions().transaction(hash).call();
  return textMemo(tx);
}

/** stellar.expert links, for example explorerUrl("https://stellar.expert/explorer/testnet", "tx", hash). */
export function explorerUrl(base: string, kind: "tx" | "account", id: string): string {
  return `${base.replace(/\/+$/, "")}/${kind}/${encodeURIComponent(id)}`;
}
