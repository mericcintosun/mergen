import { picturesOf } from "@mergenpay/core";
import { describe, expect, it } from "vitest";
import { markOfPictures, readMainnet, txUrl } from "./mainnet";

/** A transaction of 64 hex digits, one per step, so a mix-up shows. */
const tx = (digit: string) => digit.repeat(64);

/** The file as the launch tool leaves it after step 4: contracts up, one number linked. */
const LINKED = {
  network: "mainnet",
  directory: "C".padEnd(56, "A"),
  pay: "C".padEnd(56, "B"),
  deployedAt: "2026-12-19T23:36:34.024Z",
  sample: {
    number: "+447700900900",
    owner: "G".padEnd(56, "A"),
    tx: tx("1"),
    identifier: "f".repeat(64),
    pictures: "cake, cherry, cherry",
    linkedAt: "2026-12-19T23:36:45.000Z",
    expiresAt: "2027-03-19T23:36:43.000Z",
  },
  host: { domain: "mergenpay.vercel.app", checkedAt: "2026-12-19T23:37:31.520Z" },
  transactions: [
    { what: "create the pay contract", hash: tx("0"), at: "2026-12-19T23:36:33.581Z" },
    { what: "link +447700900900", hash: tx("1"), at: "2026-12-19T23:36:48.015Z" },
  ],
};

/** After step 6: an ordinary wallet paid the number. */
const PAID = {
  ...LINKED,
  walletPayment: { hash: tx("2"), amount: "5.0000000", asset: "XLM", at: "2026-12-20T00:05:00Z" },
};

/** After step 7: the proof with the second number. */
const PROVEN = {
  ...PAID,
  proof: {
    number: "+447700900901",
    identifier: "e".repeat(64),
    note: "Lunch, thanks",
    pictures: "fox, moon, lemon",
    worth: "$0.2500",
    link: tx("3"),
    paymentToFirst: tx("4"),
    move: tx("5"),
    refusedAfterMove: tx("6"),
    paymentToSecond: tx("7"),
    unlink: tx("8"),
    refusedAfterUnlink: tx("9"),
    at: "2026-12-20T00:20:00.000Z",
  },
  transactions: [
    ...LINKED.transactions,
    { what: "move +447700900901", hash: tx("5"), at: "2026-12-20T00:12:00.000Z" },
    { what: "payment signed before the move: refused", hash: tx("6"), at: "2026-12-20T00:13:00Z" },
    { what: "unlink +447700900901", hash: tx("8"), at: "2026-12-20T00:16:00.000Z" },
  ],
};

describe("the facts from the main network", () => {
  it("are nothing without the file, or without its first facts", () => {
    expect(readMainnet(undefined)).toBeNull();
    expect(readMainnet(null)).toBeNull();
    expect(readMainnet("mainnet")).toBeNull();
    expect(readMainnet({})).toBeNull();
    // The contracts are up, and no number is linked yet.
    expect(readMainnet({ ...LINKED, sample: undefined })).toBeNull();
    expect(readMainnet({ ...LINKED, deployedAt: undefined })).toBeNull();
    expect(readMainnet({ ...LINKED, deployedAt: "soon" })).toBeNull();
  });

  it("never show a number outside the range kept for fiction, or a link they cannot open", () => {
    const sample = (more: object) => ({ ...LINKED, sample: { ...LINKED.sample, ...more } });
    expect(readMainnet(sample({ number: "+442079460000" }))).toBeNull();
    expect(readMainnet(sample({ number: undefined }))).toBeNull();
    expect(readMainnet(sample({ tx: "not a transaction" }))).toBeNull();
    expect(readMainnet(sample({ tx: `${tx("1")}/../../x` }))).toBeNull();
    expect(readMainnet(sample({ linkedAt: "yesterday" }))).toBeNull();
  });

  it("with only the link: the number, since when, its pictures and one step", () => {
    const facts = readMainnet(LINKED);
    expect(facts).toEqual({
      number: "+447700900900",
      linkedAt: "2026-12-19T23:36:45.000Z",
      mark: expect.any(Number),
      // When the transaction was sent, as the launch tool noted it.
      steps: [{ kind: "linked", tx: tx("1"), at: "2026-12-19T23:36:48.015Z" }],
    });
    expect(picturesOf(facts!.mark!).map((picture) => picture.id)).toEqual([
      "cake",
      "cherry",
      "cherry",
    ]);
  });

  it("add the wallet's payment once it is there", () => {
    expect(readMainnet(PAID)?.steps.map(({ kind, tx }) => [kind, tx])).toEqual([
      ["linked", tx("1")],
      ["paid", tx("2")],
    ]);
    expect(readMainnet(PAID)?.steps[1]?.at).toBe("2026-12-20T00:05:00Z");
  });

  it("with every fact: six steps, oldest first, and both refusals", () => {
    expect(readMainnet(PROVEN)?.steps).toEqual([
      { kind: "linked", tx: tx("1"), at: "2026-12-19T23:36:48.015Z" },
      { kind: "paid", tx: tx("2"), at: "2026-12-20T00:05:00Z" },
      { kind: "moved", tx: tx("5"), at: "2026-12-20T00:12:00.000Z" },
      { kind: "refusedAfterMove", tx: tx("6"), at: "2026-12-20T00:13:00Z" },
      { kind: "turnedOff", tx: tx("8"), at: "2026-12-20T00:16:00.000Z" },
      // Not in the list of transactions: the time of the proof stands in.
      { kind: "refusedAfterTurnOff", tx: tx("9"), at: "2026-12-20T00:20:00.000Z" },
    ]);
  });

  it("leave out a step whose transaction is not one, and a refusal without what it follows", () => {
    const proof = (more: object) => ({ ...PROVEN, proof: { ...PROVEN.proof, ...more } });
    const kinds = (file: unknown) => readMainnet(file)?.steps.map((step) => step.kind);
    expect(kinds(proof({ move: "pending" }))).toEqual([
      "linked",
      "paid",
      "turnedOff",
      "refusedAfterTurnOff",
    ]);
    expect(kinds(proof({ refusedAfterUnlink: null }))).toEqual([
      "linked",
      "paid",
      "moved",
      "refusedAfterMove",
      "turnedOff",
    ]);
    expect(kinds({ ...PROVEN, walletPayment: { hash: "" } })).toEqual([
      "linked",
      "moved",
      "refusedAfterMove",
      "turnedOff",
      "refusedAfterTurnOff",
    ]);
  });

  it("write every transaction in small letters, for its address on Stellar", () => {
    const upper = { ...LINKED, sample: { ...LINKED.sample, tx: "AB".repeat(32) } };
    const link = readMainnet(upper)!.steps[0]!.tx;
    expect(link).toBe("ab".repeat(32));
    expect(txUrl(link)).toBe(`https://stellar.expert/explorer/public/tx/${"ab".repeat(32)}`);
  });
});

describe("the pictures, from their names", () => {
  it("are the same three, in the same order", () => {
    const mark = markOfPictures("fox, moon, lemon");
    expect(picturesOf(mark!).map((picture) => picture.en)).toEqual(["fox", "moon", "lemon"]);
  });

  it("are none unless all three are in the list", () => {
    expect(markOfPictures("cake, cherry")).toBeNull();
    expect(markOfPictures("cake, cherry, dragon")).toBeNull();
    expect(markOfPictures("cake, cherry, cherry, cake")).toBeNull();
    expect(markOfPictures(undefined)).toBeNull();
    expect(readMainnet({ ...LINKED, sample: { ...LINKED.sample, pictures: "" } })?.mark).toBeNull();
  });
});
