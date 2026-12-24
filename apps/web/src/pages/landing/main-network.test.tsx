// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { showLanguage } from "@/i18n";
import * as en from "@/i18n/en";
import { phoneForSpeech } from "@/lib/format";
import { mainnet, readMainnet, type Mainnet } from "@/lib/mainnet";
import { MainNetwork } from "./main-network";

const words = en.site.landing.mainnet;
const tx = (digit: string) => digit.repeat(64);

const LINKED = {
  deployedAt: "2026-12-19T23:36:34.024Z",
  sample: {
    number: "+447700900900",
    owner: "G".padEnd(56, "A"),
    tx: tx("1"),
    identifier: "f".repeat(64),
    pictures: "cake, cherry, cherry",
    linkedAt: "2026-12-19T23:36:45.000Z",
  },
};
const PROVEN = {
  ...LINKED,
  walletPayment: { hash: tx("2"), amount: "5.0000000", asset: "XLM", at: "2026-12-20T00:05:00Z" },
  proof: {
    move: tx("5"),
    refusedAfterMove: tx("6"),
    unlink: tx("8"),
    refusedAfterUnlink: tx("9"),
    at: "2026-12-20T00:20:00.000Z",
  },
};

/** The section as the build writes it into the HTML of the page. */
function draw(facts: Mainnet | null): HTMLElement {
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(<MainNetwork facts={facts} />);
  return box;
}

const rows = (page: HTMLElement) => [...page.querySelectorAll("ol > li")];
const links = (page: HTMLElement) =>
  [...page.querySelectorAll("a")].map((a) => a.getAttribute("href"));
const text = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

afterEach(() => showLanguage("en"));

describe("the section about the main network", () => {
  it("is not there without facts", () => {
    expect(draw(null).innerHTML).toBe("");
    expect(draw(readMainnet(undefined)).innerHTML).toBe("");
  });

  it("with only the link: the number, its pictures, since when, and one step", () => {
    const page = draw(readMainnet(LINKED));
    expect(page.querySelector("section#main-network h2")?.textContent).toBe(words.title);
    // The card says the number to a screen reader; its digits roll in a custom element.
    expect(page.querySelector('[data-slot="number-card"] .sr-only')?.textContent).toBe(
      phoneForSpeech("+447700900900"),
    );
    expect(page.querySelector('[data-slot="pictures"]')?.getAttribute("aria-label")).toBe(
      "cake, cherry, cherry",
    );
    expect(page.querySelector("[data-slot=number-card] time")?.textContent).toBe(
      "December 19, 2026",
    );
    expect(rows(page)).toHaveLength(1);
    const [row] = rows(page);
    expect(text(row!.querySelector("p"))).toBe(words.steps.linked);
    expect(text(row!.querySelector("time"))).toBe("December 19, 2026");
    expect(row!.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-19T23:36:45.000Z");
    expect(text(row!.querySelector("a"))).toBe(`${words.steps.view}: ${words.steps.linked}`);
    expect(links(page)).toEqual([`https://stellar.expert/explorer/public/tx/${tx("1")}`]);
  });

  it("shows a row for each fact that is there, oldest first, each with its own link", () => {
    const page = draw(readMainnet(PROVEN));
    const said = rows(page).map((row) => text(row.querySelector("p")));
    expect(said).toEqual([
      words.steps.linked,
      words.steps.paid,
      words.steps.moved,
      `${words.steps.refusedAfterMove} ${words.steps.refused}`,
      words.steps.turnedOff,
      `${words.steps.refusedAfterTurnOff} ${words.steps.refused}`,
    ]);
    expect(links(page)).toEqual(
      ["1", "2", "5", "6", "8", "9"].map(
        (digit) => `https://stellar.expert/explorer/public/tx/${tx(digit)}`,
      ),
    );
    for (const link of page.querySelectorAll("a")) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(text(link)).toMatch(new RegExp(`^${words.steps.view}: `));
    }
  });

  it("has the facts for what its first lines say: a paid number, and a refused payment", () => {
    const kinds = mainnet?.steps.map(({ kind }) => kind);
    expect(words.lead).toContain("paid it");
    expect(words.lead).toContain("Stellar refused a payment to the old wallet");
    expect(kinds).toEqual(expect.arrayContaining(["paid", "moved", "refusedAfterMove"]));
  });

  it("shows no wallet, no transaction and no other code", () => {
    const page = draw(readMainnet(PROVEN));
    const shown = page.textContent ?? "";
    expect(shown).not.toMatch(/[0-9a-f]{16,}/i);
    expect(shown).not.toMatch(/\b[GC][A-Z2-7]{55}\b/);
    expect(shown).not.toContain("+447700900901");
  });

  it("speaks the language of the page, dates included", async () => {
    await showLanguage("tr");
    const page = draw(readMainnet(PROVEN));
    expect(page.querySelector("h2")?.textContent).toBe("Stellar’ın ana ağında, gerçek parayla.");
    expect(page.querySelector('[data-slot="pictures"]')?.getAttribute("aria-label")).toBe(
      "pasta, kiraz, kiraz",
    );
    expect(page.querySelector("[data-slot=number-card] time")?.textContent).toBe("19 Aralık 2026");
    expect(text(rows(page)[3]?.querySelector("p") ?? null)).toContain(
      "Stellar reddetti. Para gönderilmedi.",
    );
  });
});
