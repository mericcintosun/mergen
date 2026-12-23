/**
 * The proof that a phone number is somebody's, made on their own device from what Telegram has
 * signed. This entry is small and has no prover in it: `./browser` and `./node` have one each.
 */
export type { MakeProof, ProofRequest } from "@mergenpay/sdk";
export { CIRCUIT_KEY_SHA256, PROOF_BYTES } from "./circuit.ts";
export { proofInputs, publicValues, type CircuitInputs } from "./inputs.ts";
