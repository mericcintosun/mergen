/**
 * The two examples that the landing page shows under "Where Mergen can go next": each takes
 * a payment further with another company's service, on Stellar's test network. The words are in
 * src/i18n/{en,es,tr}/site/landing.ts (`partners`); only these values belong here.
 *
 * `tx` is one real payment that the example made on Stellar's test network. The page shows it as
 * "View on Stellar" (https://stellar.expert/explorer/testnet/tx/<hash>); while it is null, that
 * link is not on the page. To fill it, run the example and copy the 64-character hash of its
 * Stellar payment, in lowercase:
 * - gaian: the payment from the wallet to Gaian for the shop's QR code (examples/gaian-qr);
 * - fystack: the payment from the Fystack wallet to the wallet behind a number
 *   (examples/fystack-payout).
 * Open the link above first to check that it is the right payment. The test beside the section
 * (partner-examples.test.tsx) accepts only null or 64 hex characters here, and lets a part say
 * "Works today" only with a payment. Stellar resets the test network from time to time: then set
 * `tx` to null and change that sentence until the example has run again.
 */
export interface Partner {
  readonly id: "gaian" | "fystack";
  /** The example's folder on GitHub. */
  readonly example: string;
  /** The hash of one payment that the example made on Stellar's test network, or null. */
  readonly tx: string | null;
}

const EXAMPLES = "https://github.com/mericcintosun/mergen/tree/main/examples";

export const PARTNERS: readonly Partner[] = [
  {
    id: "gaian",
    example: `${EXAMPLES}/gaian-qr`,
    tx: "77cab984363b3534a7506dc375cd5e9b5053af15b2c125b3cdbb8c010585e7f5",
  },
  {
    id: "fystack",
    example: `${EXAMPLES}/fystack-payout`,
    tx: "49152c6ed7d349309d31e244c368e7b99a5d1fac79abfde413500d95b6375907",
  },
];

/** Where Stellar's public explorer shows a transaction of the test network. */
export const testnetTxUrl = (hash: string): string =>
  `https://stellar.expert/explorer/testnet/tx/${hash}`;
