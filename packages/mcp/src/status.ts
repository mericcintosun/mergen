import { rpc } from "@stellar/stellar-sdk";

/** Without an end, a question that is never answered would keep the assistant waiting for good. */
const RPC_TIMEOUT_MS = 15_000;

/**
 * How a transaction ended, as the network tells it, and the time of the last ledger the server
 * has seen (unix seconds). A server that is behind answers "unknown" for a payment that went
 * through, so "unknown" means "never taken" only once that time is past the payment's end.
 */
export async function paymentStatus(
  rpcUrl: string,
  hash: string,
): Promise<{ status: "paid" | "failed" | "unknown"; ledgerTime: number }> {
  const server = new rpc.Server(rpcUrl, { timeout: RPC_TIMEOUT_MS });
  const seen = await server.getTransaction(hash);
  const ledgerTime = Number(seen.latestLedgerCloseTime ?? 0);
  if (seen.status === rpc.Api.GetTransactionStatus.SUCCESS) return { status: "paid", ledgerTime };
  if (seen.status === rpc.Api.GetTransactionStatus.FAILED) return { status: "failed", ledgerTime };
  return { status: "unknown", ledgerTime };
}
