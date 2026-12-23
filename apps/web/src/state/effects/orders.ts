/**
 * Payments that repeat. The person allows a fixed amount to one person, a number of times; the
 * money stays in their own wallet until each payment. Every one of them reads the number's
 * record again: it follows the person to a new wallet, and stops when they turn the number off
 * or when it has gone to somebody else.
 *
 * Something has to ask for each payment when it is due. This app does so while it is open, and
 * our service does it on request; neither can change the amount, the person or the time.
 */
import { vouchingFor, type Signer, type StandingOrder as ReadOrder } from "@mergenpay/sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import type { Payment, StandingOrder } from "../machine";
import type { Currency } from "../money";
import { getPayerKey } from "../wallets/key-vault";
import { isSmartAddress, type Wallet } from "../wallets/types";
import type { Shared } from "./context";
import type { HolderOf } from "./holder";
import type { WalletEffects } from "./wallets";

/** Once a month, for as long as one permission may last on the network: five payments. */
const EVERY_SECONDS = 30 * 86_400;
const TIMES = 5;
/** Asked for at most this often, so that an order the network refuses is not asked in a loop. */
const ASK_EVERY_MS = 60_000;

export function createOrderEffects(
  shared: Shared,
  { wallets, holderOf }: { wallets: WalletEffects; holderOf: HolderOf },
) {
  const { dispatch, getState, config, sdk, now, place } = shared;
  const target = { ...place, mandateContractId: config.mandateContractId };
  const askedAt = new Map<string, number>();

  /** The account that pays, and how it approves. Null when there is none right now. */
  async function payerOf(wallet: Wallet): Promise<{ address: string; signer: Signer } | null> {
    if (wallet.kind !== "test" && isSmartAddress(wallet.address)) {
      const holder = await holderOf(wallet, { current: () => true });
      const owner = holder?.owner;
      return owner && "feePayer" in owner ? { address: owner.address, signer: owner } : null;
    }
    if (wallet.kind === "test") {
      const key = getPayerKey();
      return (
        key && {
          address: key.publicKey(),
          signer: async (tx: Transaction) => sdk.keySigner(key)(tx),
        }
      );
    }
    return {
      address: wallet.address,
      signer: async (tx: Transaction) => {
        const refusal = await wallets.approve(wallet, tx);
        if (refusal) throw new Error(refusal);
        return tx;
      },
    };
  }

  function shown(order: ReadOrder, number: string | null): StandingOrder {
    const asset = config.pay.assets.find((a) => a.contractId === order.assetId);
    return {
      id: order.id,
      identifier: order.identifier,
      number,
      mark: order.mark,
      amount: order.amount,
      currency: (asset?.code ?? "USDC") as Currency,
      everySeconds: order.everySeconds,
      left: order.left,
      nextAt: new Date(order.nextAt * 1000).toISOString(),
      stopping: false,
    };
  }

  /** Makes the payment on the receipt repeat every month, starting a month from now. */
  async function repeat(): Promise<void> {
    const { tray } = getState().pay;
    if (tray.kind !== "receipt" || tray.repeat !== "asking") return;
    const { recipient, money, note, from }: Payment = tray;
    const payer = await payerOf(from);
    const asset = config.pay.assets.find((a) => a.code === money.currency);
    if (!payer || !asset) return dispatch({ type: "ORDER_FAILED" });
    await shared.turn.wait();
    const firstAt = Math.floor(now() / 1000) + EVERY_SECONDS;
    const { identifier, mark } = recipient.record;
    const order = {
      identifier,
      mark,
      assetId: asset.contractId,
      amount: money.amount,
      everySeconds: EVERY_SECONDS,
      note: note ?? undefined,
    };
    try {
      const { id } = await sdk.createOrder({
        ...target,
        ...order,
        // Every payment of the order reads the record again, by this word. As for a single
        // payment (pay.ts), it is worked out here, from the number: no answer of a server says it.
        attester: vouchingFor(recipient.e164, config.directory).attester,
        from: payer.address,
        signer: payer.signer,
        times: TIMES,
        firstAt,
      });
      const made = { id, ...order, note, left: TIMES, nextAt: firstAt };
      dispatch({ type: "ORDER_MADE", order: shown(made, recipient.e164) });
    } catch {
      dispatch({ type: "ORDER_FAILED" });
    }
  }

  /** Ends one. Nothing more is paid from then on. */
  async function stopOrder(id: string, wallet: Wallet): Promise<void> {
    dispatch({ type: "ORDER_STOP_REQUESTED", id });
    const payer = await payerOf(wallet);
    try {
      if (!payer) throw new Error("no wallet");
      await sdk.stopOrder({ ...target, id, from: payer.address, signer: payer.signer });
      dispatch({ type: "ORDER_STOPPED", id });
    } catch {
      dispatch({ type: "ORDER_STOP_FAILED", id });
    }
  }

  /** Reads the orders of the wallet opened here, and asks for the ones that are due. */
  async function readOrders(): Promise<void> {
    const { passkey } = getState().wallets;
    if (!passkey) return;
    try {
      const orders = await sdk.readOrders({ ...target, from: passkey.address });
      dispatch({ type: "ORDERS_READ", orders: orders.map((order) => shown(order, null)) });
      for (const order of orders) {
        const due = order.nextAt * 1000 <= now();
        const asked = askedAt.get(order.id) ?? 0;
        if (!due || now() - asked < ASK_EVERY_MS) continue;
        askedAt.set(order.id, now());
        void sdk.askToRunOrder({ attesterUrl: config.attesterUrl, id: order.id });
      }
    } catch {
      // The list stays as it was and is read again later.
    }
  }

  return { repeat, stopOrder, readOrders };
}
