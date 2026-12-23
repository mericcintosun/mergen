/** What everybody who handles proofs of `circuits/telegram-number` has to agree on. */

/** A proof as the contract takes it: without the public values, which the contract knows. */
export const PROOF_BYTES = 16_224;

/**
 * SHA-256 of the circuit's key, contracts/telegram-attester/circuit/vk.bin. The contract has
 * that key built in and answers with this hash when it is asked for its `circuit`. A proof of
 * another circuit is worth nothing there.
 */
export const CIRCUIT_KEY_SHA256 =
  "4731199108ebebad089360713eaa18bb62f77e32d547efa802818234234aaf18";
