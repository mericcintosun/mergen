import { afterEach, describe, expect, it, vi } from "vitest";
import { askPasskey, makePasskey } from "./ceremony";
import { PasskeyError, type PasskeyErrorReason } from "./errors";

afterEach(() => vi.unstubAllGlobals());

/** A browser whose two prompts end in this error after this many milliseconds. */
function browserSays(name: string, after = 0, options: { focused?: boolean } = {}): void {
  const fails = async () => {
    await new Promise((resolve) => setTimeout(resolve, after));
    throw new DOMException("said no", name);
  };
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { credentials: { create: fails, get: fails } });
  vi.stubGlobal("document", { hasFocus: () => options.focused ?? true });
}

const reasonOf = (call: Promise<unknown>): Promise<PasskeyErrorReason | null> =>
  call.then(
    () => null,
    (error: unknown) => (error instanceof PasskeyError ? error.reason : null),
  );
const create = () => reasonOf(makePasskey({ name: "Example wallet" }));
const get = () => reasonOf(askPasskey({}));

describe("what a browser's error means", () => {
  it.each<[string, PasskeyErrorReason, PasskeyErrorReason]>([
    ["AbortError", "cancelled", "cancelled"],
    ["NotSupportedError", "unsupported", "unsupported"],
    ["ConstraintError", "unsupported", "unsupported"],
    ["SecurityError", "blocked", "blocked"],
    ["InvalidStateError", "exists", "blocked"],
    ["OperationError", "busy", "busy"],
    ["UnknownError", "blocked", "blocked"],
  ])("%s", async (name, whenMaking, whenAsking) => {
    browserSays(name);
    expect(await create()).toBe(whenMaking);
    expect(await get()).toBe(whenAsking);
  });

  it("takes a quick no to a question as nothing found, and a slow one as the person's", async () => {
    browserSays("NotAllowedError");
    expect(await get()).toBe("not_found");
    browserSays("NotAllowedError", 400);
    expect(await get()).toBe("cancelled");
  });

  it("does not say that a passkey is missing when the page was not in front", async () => {
    browserSays("NotAllowedError", 0, { focused: false });
    expect(await get()).toBe("blocked");
  });

  it("takes a quick no to making one as the browser's", async () => {
    browserSays("NotAllowedError");
    expect(await create()).toBe("blocked");
  });

  it("keeps the browser's own error as the cause", async () => {
    browserSays("SecurityError");
    const error = await askPasskey({}).catch((caught: unknown) => caught as PasskeyError);
    expect((error as PasskeyError).cause).toBeInstanceOf(DOMException);
  });
});

describe("a prompt that never ends", () => {
  it("is ended after its time, so that the next one can open", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ended: string[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const own = new AbortController();
      setTimeout(() => own.abort(), ms);
      return own.signal;
    });
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", {
      credentials: {
        get: ({ signal }: CredentialRequestOptions) =>
          new Promise((_, reject) => {
            signal!.addEventListener("abort", () => {
              ended.push("ended");
              reject(new DOMException("aborted", "AbortError"));
            });
          }),
      },
    });
    const stuck = reasonOf(askPasskey({ timeout: 1_000 }));
    expect(await get()).toBe("busy");
    vi.advanceTimersByTime(6_000);
    expect(await stuck).toBe("cancelled");
    expect(ended).toEqual(["ended"]);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});

describe("a browser without passkeys", () => {
  it("is unsupported", async () => {
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", {});
    expect(await create()).toBe("unsupported");
    expect(await get()).toBe("unsupported");
    vi.stubGlobal("navigator", undefined);
    expect(await get()).toBe("unsupported");
  });

  it("is blocked on an address that is not secure", async () => {
    vi.stubGlobal("isSecureContext", false);
    expect(await create()).toBe("blocked");
  });

  it("may answer with nothing at all", async () => {
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("navigator", { credentials: { get: async () => null } });
    expect(await get()).toBe("not_found");
  });
});
