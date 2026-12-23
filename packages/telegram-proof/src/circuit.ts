/** What everybody who handles proofs of `circuits/telegram-number` has to agree on. */

/**
 * A proof as the contract takes it: without the public values, which the contract knows. It is
 * 298 numbers of 32 bytes, for a circuit with room for 2^18 steps.
 */
export const PROOF_BYTES = 9_536;

/**
 * SHA-256 of the circuit's key, contracts/telegram-attester/circuit/vk.bin. The contract has
 * that key built in and answers with this hash when it is asked for its `circuit`. A proof of
 * another circuit is worth nothing there.
 */
export const CIRCUIT_KEY_SHA256 =
  "68d2cfbcfe17f17edc5ea0bd7e72a6d5de908fb3e06c60f2e060722e59aef20f";
