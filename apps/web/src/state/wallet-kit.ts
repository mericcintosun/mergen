/**
 * The one file that talks to Stellar wallets, through the wallet modules of
 * Stellar Wallets Kit. It is imported only with a dynamic import (see
 * effects.ts), so none of it is downloaded until the person opens the wallet
 * list.
 *
 * What is used from the kit, and what is not:
 * - Only its wallet modules: each one knows how to find one wallet in this
 *   browser, ask it for access and ask it to sign. The list and the dialogs are
 *   our own.
 * - Not its `StellarWalletsKit` object or its built-in window. Those keep the
 *   connected address and the chosen wallet in localStorage, and the window can
 *   show the address. Nothing here stores anything: the connected wallet lives
 *   in the app state, in memory.
 *
 * Which wallets: the ones the kit can detect as installed in this browser and
 * that need no set-up of ours. Web wallets that the kit always reports as
 * available (xBull, Albedo) are left out, because "found in this browser" would
 * not be true for them. LOBSTR is left out as well: it has no test network.
 *
 * Testnet only: the wallet is always asked to sign for the test network, and
 * what it returns is checked by the caller before anything is submitted.
 */
import { Networks, StrKey } from "@stellar/stellar-sdk";
import { BitgetModule } from "@creit.tech/stellar-wallets-kit/modules/bitget";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
import { KleverModule } from "@creit.tech/stellar-wallets-kit/modules/klever";
import { OneKeyModule } from "@creit.tech/stellar-wallets-kit/modules/onekey";
import { RabetModule } from "@creit.tech/stellar-wallets-kit/modules/rabet";
import { VarialModule } from "@creit.tech/stellar-wallets-kit/modules/varial";
import type { ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";
import { withTimeout, type WalletKit, type WalletOption } from "./wallets";

/** The kit's own limit: a wallet that takes longer to say it is there counts as not there. */
const DETECT_MS = 1_000;
/** Asking a wallet which network it is on must not hold a payment up. */
const NETWORK_MS = 5_000;

/** Fresh modules for every search, so a wallet installed a moment ago is found. */
function modules(): ModuleInterface[] {
  return [
    new VarialModule(),
    new RabetModule(),
    new HanaModule(),
    new KleverModule(),
    new OneKeyModule(),
    new BitgetModule(),
  ];
}

/** The modules of the wallets found by the last search, by id. */
let found = new Map<string, ModuleInterface>();

async function isHere(module: ModuleInterface): Promise<boolean> {
  try {
    return (await withTimeout(module.isAvailable(), DETECT_MS)) === true;
  } catch {
    return false;
  }
}

function moduleOf(id: string): ModuleInterface {
  const module = found.get(id);
  if (!module) throw new Error("wallet not found");
  return module;
}

export const walletKit: WalletKit = {
  async findWallets(): Promise<WalletOption[]> {
    const all = modules();
    const here = await Promise.all(all.map(isHere));
    const present = all.filter((_, i) => here[i]);
    found = new Map(present.map((module) => [module.productId, module]));
    return present.map((module) => ({ id: module.productId, name: module.productName }));
  },

  async connect(id) {
    const { address } = await moduleOf(id).getAddress();
    if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address))
      throw new Error("the wallet gave no usable address");
    return { address };
  },

  async network(id) {
    try {
      const { networkPassphrase } = await withTimeout(moduleOf(id).getNetwork(), NETWORK_MS);
      return typeof networkPassphrase === "string" && networkPassphrase ? networkPassphrase : null;
    } catch {
      // Several wallets cannot say which network they are on. The signature check
      // after signing catches a wallet that signed for another one.
      return null;
    }
  },

  async sign(id, xdr, address) {
    const { signedTxXdr } = await moduleOf(id).signTransaction(xdr, {
      address,
      networkPassphrase: Networks.TESTNET,
    });
    if (typeof signedTxXdr !== "string") throw new Error("the wallet returned nothing");
    return signedTxXdr;
  },
};
