import { describe, expect, it } from "vitest";
import interfaceSource from "../../../contracts/interface/src/lib.rs?raw";
import mandateSource from "../../../contracts/mandate/src/lib.rs?raw";
import paySource from "../../../contracts/pay/src/lib.rs?raw";
import {
  MergenError,
  asMergenError,
  contractErrorCode,
  errorFromRpc,
  explain,
  reasonForCode,
} from "./errors";

/** Every `Name = 123,` of the error lists in the contracts' source. */
function codesIn(source: string): Map<number, string> {
  const found = [...source.matchAll(/^\s+([A-Z]\w+) = (1[0-9]{2}),$/gm)];
  return new Map(found.map(([, name, code]) => [Number(code), name!]));
}
const CONTRACT_CODES = new Map([
  ...codesIn(interfaceSource),
  ...codesIn(paySource),
  ...codesIn(mandateSource),
]);

/**
 * Refusals that mean the caller built the call wrongly. The SDK checks these things before it
 * sends anything, so all they say is "rejected", with the number.
 */
const BUILT_WRONGLY = [
  "BadAttesterList",
  "InvalidExpiry",
  "StaleIssuedAt",
  "IssuedInFuture",
  "InvalidLookupKey",
  "NoAdmin",
  "SelfAttestation",
  "WrongToken",
  "InvalidAmount",
  "NoteTooLong",
  "BadTokenList",
  "InvalidWorth",
  "BadPeopleList",
];

describe("the contracts' error numbers", () => {
  it("are all known here: each has a reason, or is on the short list of a wrong call", () => {
    expect(CONTRACT_CODES.size).toBeGreaterThan(30);
    const unexplained = [...CONTRACT_CODES]
      .filter(([code]) => reasonForCode(code) === "rejected")
      .map(([, name]) => name);
    expect([...new Set(unexplained)].sort()).toEqual([...BUILT_WRONGLY].sort());
  });

  it("keep their meaning", () => {
    const reasonOf = (name: string) =>
      reasonForCode([...CONTRACT_CODES].find(([, n]) => n === name)![0]);
    expect(reasonOf("RecipientMismatch")).toBe("recipient_changed");
    expect(reasonOf("PersonChanged")).toBe("person_changed");
    expect(reasonOf("UnfairRate")).toBe("rate_moved");
    expect(reasonOf("StalePrice")).toBe("no_rate");
    expect(reasonOf("OverLimit")).toBe("over_limit");
    expect(reasonOf("OnHold")).toBe("taken");
    expect(reasonForCode(null)).toBe("rejected");
  });

  it("are read out of an RPC error text", () => {
    expect(contractErrorCode("HostError: Error(Contract, #140)\n\nEvent log")).toBe(140);
    expect(contractErrorCode("HostError: Error(WasmVm, InvalidAction)")).toBeNull();
    expect(contractErrorCode(undefined)).toBeNull();
  });
});

describe("what an RPC server answers", () => {
  it("is told apart: refused by a contract, refused by the network, or no answer", () => {
    const reason = (text: string) => errorFromRpc(new Error(text)).reason;
    expect(reason("HostError: Error(Contract, #123)\nEvent log")).toBe("new_owner");
    expect(reason("HostError: Error(Auth, InvalidAction)\nEvent log")).toBe("declined");
    expect(reason("HostError: Error(Budget, ExceededLimit)")).toBe("rejected");
    expect(reason("Account not found: GABC")).toBe("no_account");
    expect(reason("fetch failed")).toBe("unavailable");
  });
});

describe("MergenError", () => {
  it("says what happened, what to do, and which transaction to look at", () => {
    const error = new MergenError("recipient_changed", 122, "ab".repeat(32));
    expect(error).toMatchObject({ name: "MergenError", reason: "recipient_changed", code: 122 });
    expect(error.message).toContain("another wallet than the payer confirmed");
    expect(error.message).toContain("#122");
    expect(error.message).toContain("ab".repeat(32));
    expect(error.hint).toBe(explain("recipient_changed").hint);
  });

  it("keeps what was thrown underneath", () => {
    const cause = new TypeError("fetch failed");
    expect(asMergenError(cause)).toMatchObject({ reason: "unavailable", cause });
    const own = new MergenError("declined");
    expect(asMergenError(own)).toBe(own);
  });
});
