import { rpc, xdr, Contract, Keypair, StrKey } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import interfaceSource from "../../../contracts/interface/src/lib.rs?raw";
import mandateSource from "../../../contracts/mandate/src/lib.rs?raw";
import paySource from "../../../contracts/pay/src/lib.rs?raw";
import { prepare, refusalIn } from "./contract-call";
import {
  MergenError,
  asMergenError,
  contractErrorCode,
  errorFromRpc,
  explain,
  reasonForCode,
} from "./errors";
import { accountAt } from "./fake-account";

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
    // A server's error object is thrown as it came. This one cannot even be turned into text.
    expect(errorFromRpc({ toString: null }).reason).toBe("unavailable");
    expect(reason("fetch failed")).toBe("unavailable");
  });
});

/**
 * What the test network answered on 2026-12-23 to four `register` calls whose approval did not
 * count: the event of each in which the network says whose approval it was, and why. The error
 * text was the same for all four.
 */
const TELEGRAM = "CAOZWYWSYCFBKKRDCLAYENOL45MIOMY63YKZUT22RNLO2X4VCEZGDQ2I";
const NUMBER_SERVICE = "GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25";
const NOBODYS_ACCOUNT = "GA3RHZZCIKZIYJC6THCU6SXYA7C6RKDYH5X5QNTSUXNGOGAWNCOUWSGU";
const REFUSED = "HostError: Error(Auth, InvalidAction)";
const EVENTS = {
  /** The contract looked at a proof and gave its error 6, BadProof. */
  badProof:
    "AAAAAAAAAAAAAAABonyKmRWtsbZWkMFniTd+D0kJdnZEaD+1qoFGKYARrBgAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAkAAAAGAAAAEAAAAAEAAAADAAAADgAAAChmYWlsZWQgYWNjb3VudCBhdXRoZW50aWNhdGlvbiB3aXRoIGVycm9yAAAAEgAAAAEdm2LSwIoVKiMSwYI1y+dYhzMe3hWaT1qLVu1flREyYQAAAAIAAAAAAAAABg==",
  /** The approval was not there at all. */
  notThere:
    "AAAAAAAAAAAAAAABonyKmRWtsbZWkMFniTd+D0kJdnZEaD+1qoFGKYARrBgAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAkAAAAGAAAAEAAAAAEAAAACAAAADgAAACZVbmF1dGhvcml6ZWQgZnVuY3Rpb24gY2FsbCBmb3IgYWRkcmVzcwAAAAAAEgAAAAEdm2LSwIoVKiMSwYI1y+dYhzMe3hWaT1qLVu1flREyYQ==",
  /** Signed with another key than the account's. */
  wrongKey:
    "AAAAAAAAAAAAAAABonyKmRWtsbZWkMFniTd+D0kJdnZEaD+1qoFGKYARrBgAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAkAAAAGAAAAEAAAAAEAAAADAAAADgAAAChmYWlsZWQgYWNjb3VudCBhdXRoZW50aWNhdGlvbiB3aXRoIGVycm9yAAAAEgAAAAAAAAAA2ttws71rebyjn1KZvu8RmP9T0DOlGAHbvgUJ5BJfsW4AAAACAAAABQAAAAI=",
  /** Signed for an account that the server does not know. */
  noAccount:
    "AAAAAAAAAAAAAAABonyKmRWtsbZWkMFniTd+D0kJdnZEaD+1qoFGKYARrBgAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAkAAAAGAAAAEAAAAAEAAAADAAAADgAAAChmYWlsZWQgYWNjb3VudCBhdXRoZW50aWNhdGlvbiB3aXRoIGVycm9yAAAAEgAAAAAAAAAANxPnIkKyjCRemcVPSvgHxeioeD9v2DZypdpnGBZonUsAAAACAAAAAwAAAAM=",
  /** What follows each of them, and names nobody. */
  after:
    "AAAAAAAAAAAAAAABonyKmRWtsbZWkMFniTd+D0kJdnZEaD+1qoFGKYARrBgAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAkAAAAGAAAADgAAAEhlc2NhbGF0aW5nIGVycm9yIHRvIFZNIHRyYXAgZnJvbSBmYWlsZWQgaG9zdCBmdW5jdGlvbiBjYWxsOiByZXF1aXJlX2F1dGg=",
};
const log = (...names: (keyof typeof EVENTS)[]) =>
  names.map((name) => xdr.DiagnosticEvent.fromXDR(EVENTS[name], "base64"));

describe("an approval that is not accepted", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("says whose it was, and the number that its contract gave", () => {
    const refusal = (...names: (keyof typeof EVENTS)[]) => refusalIn(log(...names, "after"));
    expect(refusal("badProof")).toEqual({ by: TELEGRAM, code: 6, isMissing: false });
    expect(refusal("notThere")).toEqual({ by: TELEGRAM, code: null, isMissing: false });
    expect(refusal("wrongKey")).toEqual({ by: NUMBER_SERVICE, code: null, isMissing: false });
    expect(refusal("noAccount")).toEqual({ by: NOBODYS_ACCOUNT, code: null, isMissing: true });
    // An account that asked another one on the way: the last one is the one that was asked first.
    expect(refusal("wrongKey", "badProof")?.by).toBe(TELEGRAM);
    expect(refusalIn(log("after"))).toBeNull();
    expect(refusalIn([])).toBeNull();
  });

  it("is never taken for one of the contracts' own errors, whatever the log says", () => {
    // Some servers add the log to the text. The 6 in it is not "no account" here.
    const text = `${REFUSED}\n\nEvent log (newest first):\n   0: data:["failed", ${TELEGRAM}, Error(Contract, #6)]`;
    expect(errorFromRpc(new Error(text))).toMatchObject({
      reason: "declined",
      code: null,
      refusedBy: null,
    });
    const [refusal] = [refusalIn(log("badProof"))];
    expect(errorFromRpc(new Error(text), refusal)).toMatchObject({
      reason: "declined",
      code: 6,
      refusedBy: TELEGRAM,
    });
  });

  /** Prepares a call that a server refuses, with every pause run out, and counts the questions. */
  async function refusedCall(...names: (keyof typeof EVENTS)[]) {
    vi.useFakeTimers();
    const payer = Keypair.random().publicKey();
    vi.spyOn(rpc.Server.prototype, "getLedgerEntries").mockResolvedValue(accountAt(7));
    const simulate = vi
      .spyOn(rpc.Server.prototype, "simulateTransaction")
      .mockReset()
      .mockResolvedValue({
        _parsed: true,
        id: "1",
        latestLedger: 1000,
        error: REFUSED,
        events: log(...names, "after"),
      });
    const call = new Contract(StrKey.encodeContract(new Uint8Array(32))).call("register");
    const prepared = prepare({ rpcUrl: "https://rpc.example" }, payer, call).catch(
      (err: unknown) => err as MergenError,
    );
    await vi.runAllTimersAsync();
    return { error: (await prepared) as MergenError, questions: simulate.mock.calls.length };
  }

  it("is final: nobody is asked the same thing again", async () => {
    const byContract = await refusedCall("badProof");
    expect(byContract.error).toMatchObject({ reason: "declined", code: 6, refusedBy: TELEGRAM });
    expect(byContract.error.message).toContain("#6");
    expect(byContract.questions).toBe(1);
    expect((await refusedCall("wrongKey")).questions).toBe(1);
  });

  it("is asked for again when a server may only not have seen the account yet", async () => {
    const { error, questions } = await refusedCall("noAccount");
    expect(error).toMatchObject({ reason: "no_account", refusedBy: NOBODYS_ACCOUNT });
    expect(questions).toBe(4);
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
