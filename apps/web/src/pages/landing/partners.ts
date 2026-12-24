/**
 * The three examples that the landing page shows under "Where Mergen can go next", on Stellar's
 * test network. The first is ours alone: a payment that two people approve on different days.
 * Each of the other two takes a payment further with another company's service. The words are in
 * src/i18n/{en,es,tr}/site/landing.ts (`partners`); only these values belong here.
 *
 * `tx` is one real payment that the example made on Stellar's test network. The page shows it as
 * "View on Stellar" (https://stellar.expert/explorer/testnet/tx/<hash>); while it is null, that
 * link is not on the page. To fill it, run the example and copy the 64-character hash of its
 * Stellar payment, in lowercase:
 * - approvals: the payment that Stellar refused, because the number had moved after the first
 *   signature (examples/two-approvals);
 * - gaian: the payment from the wallet to Gaian for the shop's QR code (examples/gaian-qr);
 * - fystack: the payment from the Fystack wallet to the wallet behind a number
 *   (examples/fystack-payout).
 * Open the link above first to check that it is the right payment. The test beside the section
 * (partner-examples.test.tsx) accepts only null or 64 hex characters here, and lets a part say
 * "Works today" only with a payment. Stellar resets the test network from time to time: then set
 * `tx` to null and change that sentence until the example has run again.
 */
export interface Partner {
  readonly id: "approvals" | "gaian" | "fystack";
  /** The example's folder on GitHub. */
  readonly example: string;
  /** The hash of one payment that the example made on Stellar's test network, or null. */
  readonly tx: string | null;
}

const EXAMPLES = "https://github.com/mericcintosun/mergen/tree/main/examples";

/** The first one has a row of its own on the page, and the others stand side by side below it. */
export const PARTNERS: readonly Partner[] = [
  {
    id: "approvals",
    example: `${EXAMPLES}/two-approvals`,
    tx: "f2b92d9c5760c91c9334b2b191508ecf481e3de7f8e312f944535c0fdaeb4cc4",
  },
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
