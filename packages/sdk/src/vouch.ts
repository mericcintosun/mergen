/**
 * Vouching for numbers yourself. An app that has checked its users' phone numbers can say so in
 * the same directory, with a key of its own. Nobody has to allow it: the directory keeps the
 * records of each key apart, and everybody who pays chooses whose word counts for them.
 *
 * Two steps, in two places. Your server signs a voucher for one number and one wallet, and the
 * user's own wallet writes the link with it. So neither side can link a number alone.
 */
import { toE164 } from "@mergenpay/core";
import type { Keypair } from "@stellar/stellar-sdk";
import { settlePlaces, type Places } from "./deployment";
import { latestLedger, signRegisterVoucher, type RegisterVoucher } from "./directory";
import { MergenError } from "./errors";
import { ownIdentifier } from "./identify";
import { linkWithVoucher, type ClaimResult, type OnNumber } from "./link";
import type { Owner } from "./owner";

/** How long the user has to link the number: 60 ledgers, about 5 minutes. */
const VOUCHER_LEDGERS = 60;

/**
 * Signs that `number` belongs to the wallet `owner`. Runs on your server, where your key is.
 * The lookup service does not learn the number, and nothing is sent to Stellar yet.
 *
 * Throws InvalidPhoneNumberError, or MergenError "unavailable" when a service or the network
 * could not be asked.
 */
export async function vouchForNumber(
  opts: Places & {
    /** Your key. It signs vouchers and holds no money, but its account has to exist. */
    attester: Keypair;
    /** A number that you have checked belongs to this user, with its country's calling code. */
    number: string;
    /** The user's wallet: an account (G...) or a contract account (C...). */
    owner: string;
    /** How long the link lasts before you have to vouch again: at most 180. */
    days: number;
    fetch?: typeof fetch;
  },
): Promise<RegisterVoucher> {
  const { directory, pepperUrl, lookupKey } = settlePlaces(opts);
  if (!directory) throw new TypeError("directory is missing.");
  const [found, ledger] = await Promise.all([
    ownIdentifier(toE164(opts.number), { pepperUrl, lookupKey, fetch: opts.fetch }),
    latestLedger({ rpcUrl: directory.rpcUrl, fetch: opts.fetch }),
  ]);
  if (found?.status !== "ok") throw new MergenError("unavailable");
  const issuedAt = Math.floor(Date.now() / 1000);
  return signRegisterVoucher({
    attesterSecret: opts.attester.secret(),
    contractId: directory.contractId,
    networkPassphrase: directory.networkPassphrase,
    identifier: found.identifier,
    owner: opts.owner,
    issuedAt,
    expiresAt: issuedAt + Math.round(opts.days * 86_400),
    validUntilLedger: ledger + VOUCHER_LEDGERS,
  });
}

/**
 * Links a number with a voucher. The user's wallet signs and pays the fee, and the same
 * approval lets it receive dollars. A voucher for another number, another wallet or another
 * service than the one named in the places is never used ("bad_voucher").
 */
export async function linkNumber(
  opts: Places & {
    number: string;
    voucher: RegisterVoucher;
    owner: Owner;
    onNumber?: OnNumber;
    fetch?: typeof fetch;
  },
): Promise<ClaimResult> {
  const places = settlePlaces(opts);
  if (!places.directory) throw new TypeError("directory is missing.");
  return linkWithVoucher({
    number: toE164(opts.number),
    voucher: opts.voucher,
    owner: opts.owner,
    directory: places.directory,
    pay: places.pay,
    identify: places,
    onNumber: opts.onNumber,
    fetch: opts.fetch,
  });
}
