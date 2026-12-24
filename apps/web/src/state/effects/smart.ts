/**
 * What only a smart wallet needs: the kind the app makes when a passkey can sign and gives no
 * secret (wallets/passkey.ts). It is a contract account, so it approves and somebody else sends:
 * here, always our test wallet, which pays the small fee and has no say in what is approved.
 *
 * Horizon does not know such accounts, so their balance and payments are read from the contracts.
 */
import type { xdr } from "@stellar/stellar-sdk";
import type { IncomingPayment } from "@mergenpay/sdk";
import type { Currency } from "../money";
import { getOwnerKey, getPayerKey } from "../wallets/key-vault";
import type { Shared } from "./context";

/** Test money for a new one, out of what our two test wallets have. */
const START = { XLM: "1000", USDC: "100" } satisfies Record<Currency, string>;

export function createSmartEffects(
  { config, sdk }: Shared,
  ensureGuestKeys: () => Promise<boolean>,
) {
  const { directory, pay, mandateContractId } = config;
  const assetOf = (currency: Currency) => pay.assets.find((asset) => asset.code === currency);
  /** How far the payments into an account have been read. */
  const read = new Map<string, string>();

  /** Creates one: our test wallet sends the call and pays for it. No money goes in here. */
  async function create(creation: xdr.Operation): Promise<void> {
    const ready = await ensureGuestKeys();
    const payer = getPayerKey();
    if (!ready || !payer) throw new Error("no test money");
    await sdk.sendAs(directory, payer, creation);
  }

  /**
   * Test money for a new one, from the other account of ours. It is sent only when the wallet
   * is there and is the person's: money that goes out beside the creation also arrives when the
   * creation fails, and the address may be somebody else's by then. A wallet without it is
   * there all the same, and can be paid, so this never fails.
   */
  async function giveMoney(address: string): Promise<void> {
    if (!(await ensureGuestKeys())) return;
    const [giver, asset] = [getOwnerKey(), assetOf("XLM")];
    if (!giver || !asset) return;
    const gift = { to: address, asset, amount: START.XLM };
    await sdk.sendToContract(directory, giver, gift).catch(() => undefined);
  }

  /** Some test dollars, when our test wallet has any. */
  async function giveDollars(address: string): Promise<void> {
    const [payer, asset] = [getPayerKey(), assetOf("USDC")];
    if (!payer || !asset) return;
    await sdk.sendToContract(directory, payer, { to: address, asset, amount: START.USDC });
  }

  /** What it holds. Throws when Stellar cannot be asked. */
  async function balance(account: string): Promise<Record<Currency, number>> {
    const { assets } = pay;
    const held = await sdk.readContractBalances({ ...directory, account, assets });
    return { USDC: Number(held.USDC ?? 0), XLM: Number(held.XLM ?? 0) };
  }

  /** What arrived since the last time this was asked, or since `since`. */
  async function payments(account: string, since: string): Promise<IncomingPayment[]> {
    const { payments: arrived, cursor } = await sdk.readContractPayments({
      ...directory,
      ...pay,
      mandateContractId,
      account,
      since,
      cursor: read.get(account),
    });
    read.set(account, cursor);
    return arrived;
  }

  /** The next time, they are read from the beginning again: the list that had them is gone. */
  function forget(account: string): void {
    read.delete(account);
  }

  return { create, giveMoney, giveDollars, balance, payments, forget };
}

export type SmartEffects = ReturnType<typeof createSmartEffects>;
