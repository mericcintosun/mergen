import { afterEach, describe, expect, it, vi } from "vitest";
import { passkeySupport, unlockMethod } from "./support";
import source from "./support.ts?raw";

afterEach(() => vi.unstubAllGlobals());

function browser(options: {
  device?: boolean;
  prf?: boolean;
  /** Old browsers cannot list what they know. */
  lists?: boolean;
  credentials?: boolean;
  secure?: boolean;
}) {
  const { device = true, prf, lists = true, credentials = true, secure = true } = options;
  vi.stubGlobal("isSecureContext", secure);
  vi.stubGlobal("navigator", credentials ? { credentials: { create: () => null } } : {});
  vi.stubGlobal("PublicKeyCredential", {
    isUserVerifyingPlatformAuthenticatorAvailable: async () => device,
    ...(lists && {
      getClientCapabilities: async () => (prf === undefined ? {} : { "extension:prf": prf }),
    }),
  });
}

describe("passkeySupport", () => {
  it("is yes only when the device and the browser both say so", async () => {
    browser({ prf: true });
    expect(await passkeySupport()).toBe("yes");
  });

  it("is no when the browser knows no secrets, has no passkeys or is not on a secure address", async () => {
    browser({ prf: false });
    expect(await passkeySupport()).toBe("no");
    browser({ prf: true, credentials: false });
    expect(await passkeySupport()).toBe("no");
    browser({ prf: true, secure: false });
    expect(await passkeySupport()).toBe("no");
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(await passkeySupport()).toBe("no");
  });

  it("is not a no without secrets, for an app that has smart wallets as well", async () => {
    browser({ prf: false });
    expect(await passkeySupport({ orSmart: true })).toBe("unknown");
    browser({ prf: true });
    expect(await passkeySupport({ orSmart: true })).toBe("yes");
    browser({ prf: false, credentials: false });
    expect(await passkeySupport({ orSmart: true })).toBe("no");
  });

  it("is unknown when the browser does not say, or has no passkey device of its own", async () => {
    browser({});
    expect(await passkeySupport()).toBe("unknown");
    browser({ lists: false });
    expect(await passkeySupport()).toBe("unknown");
    browser({ prf: true, device: false });
    expect(await passkeySupport()).toBe("unknown");
  });

  it("is unknown, and never an error, when the browser's own questions fail", async () => {
    browser({ prf: true });
    const fails = async () => Promise.reject(new Error("no"));
    vi.stubGlobal("PublicKeyCredential", {
      isUserVerifyingPlatformAuthenticatorAvailable: fails,
      getClientCapabilities: fails,
    });
    expect(await passkeySupport()).toBe("unknown");
  });
});

describe("unlockMethod", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15";
  const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
  const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/160.0.0.0 Mobile";
  const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/160.0.0.0";
  const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/160.0.0.0";

  it("tells an iPhone with Face ID from one with a home button by the shape of its screen", () => {
    expect(unlockMethod({ userAgent: IPHONE, screen: { width: 402, height: 874 } })).toBe(
      "face-id",
    );
    expect(unlockMethod({ userAgent: IPHONE, screen: { width: 812, height: 375 } })).toBe(
      "face-id",
    );
    expect(unlockMethod({ userAgent: IPHONE, screen: { width: 375, height: 667 } })).toBe(
      "touch-id",
    );
    // The same phone with a larger display text size.
    expect(unlockMethod({ userAgent: IPHONE, screen: { width: 320, height: 568 } })).toBe(
      "touch-id",
    );
  });

  it("uses the name the system itself uses", () => {
    expect(unlockMethod({ userAgent: WINDOWS })).toBe("windows-hello");
    expect(unlockMethod({ userAgent: ANDROID })).toBe("screen-lock");
  });

  it("stays neutral when it cannot be told", () => {
    // A Mac may have Touch ID or ask for a password, and an iPad calls itself a Mac.
    expect(unlockMethod({ userAgent: MAC })).toBe("passkey");
    expect(unlockMethod({ userAgent: LINUX })).toBe("passkey");
    expect(unlockMethod({ userAgent: IPHONE })).toBe("passkey");
    expect(unlockMethod({ userAgent: "" })).toBe("passkey");
  });
});

it("imports nothing, so a page can load it without the wallet", () => {
  expect(source).not.toMatch(/^\s*(import|export [^;]* from)\b/m);
});
