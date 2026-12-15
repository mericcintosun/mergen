import { StrKey } from "@stellar/stellar-sdk";

export {
  resolvePhone,
  toFederationAddress,
  type LookupPath,
  type ResolveOptions,
  type ResolveResult,
} from "./resolve";

export {
  claimDemoNumber,
  revokeDemoNumber,
  signMessage,
  verifyOwnerSignature,
  type ClaimResult,
  type Owner,
  type PayTarget,
  type RevokeResult,
  type WalletOwner,
} from "./claim";

export {
  PaymentError,
  acceptWalletSignature,
  buildPayment,
  checkPayerFunds,
  explorerUrl,
  keySigner,
  readPaymentMemo,
  recentIncomingPayments,
  submitPayment,
  watchPayments,
  type IncomingOptions,
  type IncomingPayment,
  type IncomingPaymentSummary,
  type PayerFunds,
  type WalletApproval,
} from "./payments";

export {
  MAX_NOTE_BYTES,
  buildLinkOperation,
  linkInDirectory,
  noteFits,
  prepareCheckedPayment,
  type CheckedPayment,
  type PayAsset,
} from "./checked-payment";

export {
  FundingError,
  MAINNET,
  TESTNET,
  createGuestKeys,
  fundAccount,
  type FundingSource,
  type GuestKeysStep,
} from "./testnet";

export {
  DirectoryError,
  contractErrorCode,
  submitSigned,
  type DirectoryErrorReason,
  type NetworkTarget,
  type TransactionSigner,
} from "./contract-call";

export {
  buildRegisterOperation,
  latestLedger,
  readDirectory,
  registerArgs,
  registerInDirectory,
  registerInvocation,
  revokeInDirectory,
  signRegisterVoucher,
  toRecordView,
  type DirectoryConfig,
  type DirectoryRead,
  type DirectoryRecord,
  type DirectoryTarget,
  type RegisterVoucher,
} from "./directory";

// Convenience re-exports so an app needs only one import.
export {
  DEMO_RANGE,
  SAMPLE_NUMBER,
  formatGrouped,
  isDemoNumber,
  toE164,
  tryToE164,
  type CountryCode,
  type LookupResponse,
  type RecordView,
} from "@mergen/core";

/** True if address is a valid Stellar account ID (G...). */
export function isAccountId(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address);
}
