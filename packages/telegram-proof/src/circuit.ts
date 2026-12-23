/** What everybody who handles a proof of `circuits/telegram-number` has to agree on. */

/** The public values, 32 bytes each: signed (2), identifier (2), tie (2), app, made_at. */
export const PUBLIC_BYTES = 8 * 32;

/** The proof as the contract takes it: without the public values, which it knows itself. */
export const PROOF_BYTES = 16_224;

/**
 * SHA-256 of the circuit's key. The contract has the key built in and answers with this
 * (`circuit()` of contracts/telegram-attester), so a proof counts only when they are the same.
 */
export const CIRCUIT_KEY_SHA256 =
  "4731199108ebebad089360713eaa18bb62f77e32d547efa802818234234aaf18";
