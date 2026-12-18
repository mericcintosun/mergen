import { describe, expect, it } from "vitest";
import { checkPerson, isNewWallet } from "./people";

describe("recognising a person again", () => {
  const known = { mark: 7, owner: "GOLD" };

  it("goes by the mark, and only then by the wallet", () => {
    expect(checkPerson({ mark: 7, owner: "GOLD" }, null)).toBe("first_time");
    expect(checkPerson({ mark: 7, owner: "GOLD" }, known)).toBe("same");
    expect(checkPerson({ mark: 7, owner: "GNEW" }, known)).toBe("moved");
    expect(checkPerson({ mark: 8, owner: "GNEW" }, known)).toBe("someone_else");
    // The same wallet with another mark: the link was broken in between. Ask again.
    expect(checkPerson({ mark: 8, owner: "GOLD" }, known)).toBe("someone_else");
  });

  it("calls a wallet new for seven days", () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    expect(isNewWallet({ ownerSince: "2026-12-17T11:59:00Z" }, now)).toBe(true);
    expect(isNewWallet({ ownerSince: "2026-12-10T12:00:01Z" }, now)).toBe(true);
    expect(isNewWallet({ ownerSince: "2026-12-10T12:00:00Z" }, now)).toBe(false);
  });
});
