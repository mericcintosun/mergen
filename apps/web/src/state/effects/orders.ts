/**
 * Payments that repeat. The person allows a fixed amount to one person, a number of times; the
 * money stays in their own wallet until each payment. Every one of them reads the number's
 * record again: it follows the person to a new wallet, and stops when they turn the number off
 * or when it has gone to somebody else. While the link has ended it waits.
 *
 * Something has to ask for each payment when it is due. For the public site a job does that twice a
 * day (scripts/chain-orders.mjs), and this app asks our service for it while it is open. Neither
 * can change the amount, the person or the time.
 *
 * When one does not go out, the app looks at the number's record and not at the refusal: the
 * record also says beforehand that a payment will not go out as things are.
 */
import { vouchingFor, type Signer, type StandingOrder as ReadOrder } from "@mergenpay/sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import {
  REPEAT_EVERY_SECONDS,
  REPEAT_TIMES,
  type OrderLink,
  type Payment,
  type StandingOrder,
} from "../machine";
import type { Currency } from "../money";
import { getPayerKey } from "../wallets/key-vault";
import { isSmartAddress, type Wallet } from "../wallets/types";
import type { Shared } from "./context";
import type { HolderOf } from "./holder";
import type { WalletEffects } from "./wallets";

/** Asked for at most this often, so that an order the network refuses is not asked in a loop. */
const ASK_EVERY_MS = 60_000;

interface OrderDeps {
  wallets: WalletEffects;
  holderOf: HolderOf;
  readBalance: () => Promise<void>;
}

export function createOrderEffects(shared: Shared, { wallets, holderOf, readBalance }: OrderDeps) {
  const { dispatch, getState, config, sdk, now, place, txHref } = shared;
  const target = { ...place, mandateContractId: config.mandateContractId };
  const askedAt = new Map<string, number>();
  /** Who has a record of a number, by its identifier, once that was found out. */
  const attesters = new Map<string, string>();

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

  function shown(
    order: ReadOrder,
    { number = null, link = null }: { number?: string | null; link?: OrderLink | null } = {},
  ): StandingOrder {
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
      link,
      stopping: false,
      notStopped: false,
    };
  }

  /** What one attester's record of a number says about the person an order is for. */
  async function linkBy(
    attester: string,
    { identifier, mark }: ReadOrder,
  ): Promise<OrderLink | null> {
    const asked = { ...config.directory, attester, includeEnded: true };
    const read = await sdk.readDirectory(identifier, asked);
    switch (read.status) {
      case "found":
        return read.record.mark === mark
          ? { state: "linked", until: new Date(read.record.expiresAt * 1000).toISOString() }
          : { state: "someone-else" };
      case "expired":
        // Whoever had it last can link it again. When that is somebody else, nothing goes on.
        return read.was && read.was.mark !== mark ? { state: "someone-else" } : { state: "ended" };
      case "none":
        return { state: "off" };
      default:
        return null;
    }
  }

  /**
   * How the number of an order stands. An order that is read back says nothing about who vouched
   * for the number. Made-up numbers and people's own have different identifiers, so only one of
   * the two can have a record of it, and the other one answers "none".
   */
  async function linkOf(order: ReadOrder): Promise<OrderLink | null> {
    const { attester, telegram } = config.directory;
    const known = attesters.get(order.identifier);
    const all = known ? [known] : telegram ? [attester, telegram.contractId] : [attester];
    const links = await Promise.all(
      all.map((one) => linkBy(one, order).catch((): OrderLink | null => null)),
    );
    const found = links.findIndex((link) => link && link.state !== "off");
    if (found >= 0) {
      attesters.set(order.identifier, all[found]!);
      return links[found]!;
    }
    // Off only when everybody has said so.
    return links.every((link) => link?.state === "off") ? { state: "off" } : null;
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
    const firstAt = Math.floor(now() / 1000) + REPEAT_EVERY_SECONDS;
    const { identifier, mark } = recipient.record;
    const order = {
      identifier,
      mark,
      assetId: asset.contractId,
      amount: money.amount,
      everySeconds: REPEAT_EVERY_SECONDS,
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
        times: REPEAT_TIMES,
        firstAt,
      });
      const made = { id, ...order, note, left: REPEAT_TIMES, nextAt: firstAt };
      const link: OrderLink = { state: "linked", until: recipient.record.expiresAt };
      dispatch({ type: "ORDER_MADE", order: shown(made, { number: recipient.e164, link }) });
    } catch {
      dispatch({ type: "ORDER_FAILED" });
    }
  }

  /**
   * Ends one. Nothing more is paid from then on. Somebody can stop two right after each other, so
   * each one takes its place in the line of what the wallet sends.
   */
  function stopOrder(id: string, wallet: Wallet): Promise<void> {
    dispatch({ type: "ORDER_STOP_REQUESTED", id });
    const work = shared.turn.wait().then(() => end(id, wallet));
    shared.turn.take(() => work);
    return work;
  }

  async function end(id: string, wallet: Wallet): Promise<void> {
    const payer = await payerOf(wallet);
    try {
      if (!payer) throw new Error("no wallet");
      const from = { from: payer.address, signer: payer.signer };
      const { hash } = await sdk.stopOrder({ ...target, id, ...from });
      dispatch({ type: "ORDER_STOPPED", id, href: txHref(hash), at: now() });
    } catch {
      const gone = payer !== null && (await isGone(id, payer.address));
      dispatch(
        gone
          ? { type: "ORDER_STOPPED", id, href: null, at: now() }
          : { type: "ORDER_STOP_FAILED", id },
      );
    }
  }

  /** Whether Stellar has ended it although its answer never came back. */
  async function isGone(id: string, from: string): Promise<boolean> {
    const still = await sdk.readOrders({ ...target, from }).catch(() => null);
    return still !== null && still.every((order) => order.id !== id);
  }

  /**
   * Reads the orders of the wallet opened here, asks for the ones that are due, and then looks
   * how the numbers behind them stand. The list does not wait for that. While one is due, what
   * is in the wallet decides whether it can go out, so that is read again as well.
   */
  async function readOrders(): Promise<void> {
    const { passkey } = getState().wallets;
    if (!passkey) return;
    try {
      const orders = await sdk.readOrders({ ...target, from: passkey.address });
      dispatch({ type: "ORDERS_READ", orders: orders.map((order) => shown(order)) });
      const due = orders.filter((order) => order.nextAt * 1000 <= now());
      if (due.length > 0) void readBalance();
      for (const { id } of due) {
        if (now() - (askedAt.get(id) ?? 0) < ASK_EVERY_MS) continue;
        askedAt.set(id, now());
        void askFor(id);
      }
      const links: Record<string, OrderLink> = {};
      await Promise.all(
        orders.map(async (order) => {
          const link = await linkOf(order);
          if (link) links[order.id] = link;
        }),
      );
      dispatch({ type: "ORDER_LINKS_READ", links });
    } catch {
      // The list stays as it was and is read again later.
    }
  }

  /** Asks our service to make a payment that is due. Once it is made, the app shows that. */
  async function askFor(id: string): Promise<void> {
    if (!(await sdk.askToRunOrder({ attesterUrl: config.attesterUrl, id }).catch(() => false)))
      return;
    void readBalance();
    await readOrders();
  }

  return { repeat, stopOrder, readOrders };
}
