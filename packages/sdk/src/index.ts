import { StrKey } from "@stellar/stellar-sdk";

// ---- Pay a number: the one call most apps need.
export {
  payPhoneNumber,
  type PayFailure,
  type PayPhoneNumberOptions,
  type PayResult,
  type PaymentPreview,
} from "./pay-phone-number";
export {
  signWithKey,
  walletEntrySigner,
  walletSigner,
  type WalletSignAuthEntry,
  type WalletSignTransaction,
} from "./wallet";

// ---- Find the person behind a number, and recognise them again.
export {
  resolvePhone,
  toFederationAddress,
  type LookupPath,
  type ResolveOptions,
  type ResolveResult,
} from "./resolve";
export {
  NEW_WALLET_SECONDS,
  checkPerson,
  isNewWallet,
  type KnownPerson,
  type PersonCheck,
} from "./people";

// ---- Where everything is.
export {
  TESTNET_DEPLOYMENT,
  TESTNET_PRACTICE,
  directoryOf,
  settlePlaces,
  vouchingFor,
  type Deployment,
  type PayTarget,
  type Places,
  type SettledPlaces,
  type TelegramAttester,
} from "./deployment";
export { FundingError, MAINNET, TESTNET, createGuestKeys, fundAccount } from "./testnet";
export type { FundingSource, GuestKeysStep } from "./testnet";

// ---- Link a number, move it, unlink it.
export {
  claimDemoNumber,
  revokeNumber,
  revokeNumber as revokeDemoNumber,
  signMessage,
  verifyOwnerSignature,
  type RevokeResult,
} from "./claim";
export type { ClaimResult, OnNumber } from "./link";
export {
  claimProvenNumber,
  numberInToken,
  startNumberProof,
  type MakeProof,
  type NumberProof,
  type ProofRequest,
} from "./proof";
export { linkNumber, vouchForNumber } from "./vouch";
export { moveNumber, type MoveResult } from "./move";
export type { AuthEntrySigner, ContractOwner, FeePayer, Owner, WalletOwner } from "./owner";
export { approveForContract, sendAs } from "./contract-owner";

// ---- Payments that Stellar checks.
export {
  MAX_NOTE_BYTES,
  buildLinkOperation,
  buildPayOperation,
  linkInDirectory,
  noteFits,
  prepareCheckedPayment,
  type CheckedPaymentOptions,
  type PayAsset,
  type Worth,
} from "./checked-payment";
export { submitSigned, type NetworkTarget, type TransactionSigner } from "./contract-call";
export { freshAccount } from "./sequence";

// ---- Payments that happen later, and what an assistant may spend.
export {
  askToRunOrder,
  createOrder,
  readOrder,
  readOrders,
  runOrder,
  stopOrder,
  type StandingOrder,
} from "./orders";
export {
  allowAssistant,
  leftInBudget,
  readBudget,
  readBudgetIds,
  spendAsAssistant,
  stopAssistant,
  type AllowedPerson,
  type AssistantBudget,
} from "./assistant";
export type { MandatePlaces, Signer } from "./mandate";

// ---- Rates, balances and payments that arrive.
export { amountForDollars, fetchRates, readPrice, type Rates } from "./rates";
export { prepareTestDollars, readBalances } from "./balances";
export {
  readContractBalances,
  readContractPayments,
  sendToContract,
  type ContractPayments,
} from "./contract-account";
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

// ---- What can go wrong.
export {
  MergenError,
  MergenError as DirectoryError,
  contractErrorCode,
  explain,
  type MergenErrorReason,
  type MergenErrorReason as DirectoryErrorReason,
} from "./errors";

// ---- The directory contract itself, for services and tools.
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
  PICTURES,
  PRACTICE_RANGE,
  SAMPLE_NUMBER,
  formatGrouped,
  isDemoNumber,
  isPracticeNumber,
  picturesInWords,
  picturesOf,
  toE164,
  tryToE164,
  type CountryCode,
  type LookupResponse,
  type Picture,
  type PictureLanguage,
  type RecordView,
} from "@mergenpay/core";

/** True if address is a valid Stellar account ID (G...). */
export function isAccountId(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address);
}
