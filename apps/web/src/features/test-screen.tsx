/**
 * Draws one screen of the app for a test: the real provider and the real words, with fakes for
 * everything outside (see state/test-kit.ts). A test finds things the way a person does, by
 * what is written on them. It names the words by their key, so a better sentence breaks nothing.
 */
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import i18n from "@/i18n";
import { createEffects } from "@/state/effects";
import type { State } from "@/state/machine";
import { MergenProvider, useMergen } from "@/state/store";
import {
  config,
  fakePasskeys,
  fakeProver,
  fakeSdk,
  fakeWallets,
  keys,
  type World,
} from "@/state/test-kit";
import { clearGuestKeys, setGuestKeys } from "@/state/wallets/key-vault";

type Values = Record<string, unknown>;

let root: Root | null = null;

/** One line of text with ordinary spaces, however the page breaks it. */
export const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

/** What the app says for a key, in the language of the page. */
export const words = (key: string, values: Values = {}): string =>
  plain((i18n.t as (key: string, values: object) => string)(key, values));

/** The name a button, a link or a row has for somebody who cannot see it. */
const nameOf = (element: Element): string =>
  plain(element.getAttribute("aria-label") ?? element.textContent);

/**
 * Two things that real browsers have and the one in these tests has not: the custom element of
 * the rolling digits (the number itself is written next to it, for screen readers), and the
 * list of loaded fonts. They only have to be there.
 */
function fillIn(): void {
  if (!customElements.get("number-flow-react")) {
    customElements.define(
      "number-flow-react",
      class extends HTMLElement {
        willUpdate() {}
        didUpdate() {}
      },
    );
  }
  if (!("fonts" in document)) Object.assign(document, { fonts: new EventTarget() });
}

export async function show(screen: ReactNode, world: World = {}) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fillIn();
  await leave();
  vi.stubGlobal("fetch", vi.fn(world.fetch ?? (async () => Response.json({}))));
  // A state that says the test wallets are there needs their keys as well.
  if (world.state?.guest.phase === "ready") setGuestKeys(keys);

  const sdk = fakeSdk(world.sdk);
  const passkeys = fakePasskeys(world.passkeys);
  const kit = fakeWallets(world.wallets);
  const prover = fakeProver(world.prover);
  let state!: State;
  function Watch() {
    state = useMergen().state;
    return null;
  }
  const page = createRoot(document.body.appendChild(document.createElement("div")));
  root = page;
  await act(async () => {
    page.render(
      <MergenProvider
        config={{ ...config, ...world.config }}
        initialState={world.state}
        sdk={sdk}
        passkeys={passkeys}
        wallets={async () => kit}
        prover={async () => prover}
        makeEffects={createEffects}
      >
        {screen}
        <Watch />
      </MergenProvider>,
    );
  });

  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
  /** The button or link with these words on it, or null. */
  const find = (key: string, values?: Values) =>
    (all("button, a").find((element) => nameOf(element).startsWith(words(key, values))) ??
      null) as HTMLButtonElement | null;
  return {
    state: () => state,
    sdk,
    passkeys,
    kit,
    prover,
    all,
    find,
    /** Presses it, and waits for what follows. */
    press: async (key: string, values?: Values) => {
      const element = find(key, values);
      if (!element)
        throw new Error(
          `nothing says "${words(key, values)}": ${plain(document.body.textContent)}`,
        );
      if (element.disabled) throw new Error(`"${words(key, values)}" cannot be pressed`);
      await act(async () => element.click());
    },
    /** Types this into the only field of the page, in place of what is there. */
    type: async (value: string) => {
      const field = document.querySelector("input")!;
      // React notices only what goes through the browser's own setter, as typing does.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
      await act(async () => field.dispatchEvent(new Event("input", { bubbles: true })));
    },
    /** Whether these words are anywhere on the page. */
    says: (key: string, values?: Values) =>
      plain(document.body.textContent).includes(words(key, values)),
    text: () => plain(document.body.textContent),
  };
}

/**
 * A window as narrow as a phone: every question about a larger one is answered with no. The one
 * in these tests is 1024 px wide. `vi.restoreAllMocks()` puts it back.
 */
export const onPhone = () =>
  vi.spyOn(window, "matchMedia").mockImplementation(
    (media) =>
      ({
        media,
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );

/** Takes the page away again, and everything that was put in place for it. */
export async function leave(): Promise<void> {
  const page = root;
  root = null;
  if (page) await act(async () => page.unmount());
  document.body.replaceChildren();
  clearGuestKeys();
  vi.unstubAllGlobals();
}
