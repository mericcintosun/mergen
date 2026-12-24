// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { showLanguage } from "@/i18n";
import * as en from "@/i18n/en";
import * as es from "@/i18n/es";
import * as tr from "@/i18n/tr";
import { PartnerExamples } from "./partner-examples";
import { PARTNERS, type Partner } from "./partners";

const words = en.site.landing.partners;
const HASH = "ab".repeat(32);

/** The constants as they are, with a payment to show or none at all. */
const withTx = (tx: Partial<Record<Partner["id"], string>>): Partner[] =>
  PARTNERS.map((partner) => ({ ...partner, tx: tx[partner.id] ?? null }));

/** The section as the build writes it into the HTML of the page. */
function draw(partners?: readonly Partner[]): HTMLElement {
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(<PartnerExamples partners={partners} />);
  return box;
}

const text = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const linksSaying = (page: HTMLElement, start: string) =>
  [...page.querySelectorAll("a")].filter((a) => text(a).startsWith(`${start}: `));

afterEach(() => showLanguage("en"));

describe("the section about the three examples", () => {
  it("names the parts and the companies in words, with no picture of a logo", () => {
    const page = draw(withTx({}));
    expect(page.querySelector("section#examples h2")?.textContent).toBe(words.title);
    expect([...page.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
      words.approvals.title,
      words.gaian.title,
      words.fystack.title,
    ]);
    const shown = page.textContent ?? "";
    for (const said of [words.approvals.body, words.gaian.body, words.gaian.status]) {
      expect(shown).toContain(said);
    }
    expect(shown).toContain("Gaian");
    expect(shown).toContain("Fystack");
    expect(page.querySelector("img")).toBeNull();
  });

  it("links each part to its example on GitHub, in a new tab", () => {
    const examples = linksSaying(draw(), words.example);
    expect(examples.map((a) => a.getAttribute("href"))).toEqual([
      "https://github.com/mericcintosun/mergen/tree/main/examples/two-approvals",
      "https://github.com/mericcintosun/mergen/tree/main/examples/gaian-qr",
      "https://github.com/mericcintosun/mergen/tree/main/examples/fystack-payout",
    ]);
    expect(examples.map(text)).toEqual([
      `${words.example}: ${words.approvals.title}`,
      `${words.example}: ${words.gaian.title}`,
      `${words.example}: ${words.fystack.title}`,
    ]);
    for (const link of examples) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
  });

  it("shows no 'View on Stellar' while no payment is filled in", () => {
    const page = draw(withTx({}));
    expect(page.querySelectorAll("a")).toHaveLength(3);
    expect(page.textContent).not.toContain(words.view);
  });

  it("links the one payment that is filled in to the test network, and shows no code", () => {
    const page = draw(withTx({ fystack: HASH }));
    const view = linksSaying(page, words.view);
    expect(view.map((a) => a.getAttribute("href"))).toEqual([
      `https://stellar.expert/explorer/testnet/tx/${HASH}`,
    ]);
    expect(text(view[0]!)).toBe(`${words.view}: ${words.fystack.title}`);
    expect(view[0]!.getAttribute("target")).toBe("_blank");
    expect(view[0]!.getAttribute("rel")).toContain("noopener");
    expect(page.querySelectorAll("a")).toHaveLength(4);
    expect(page.textContent).not.toMatch(/[0-9a-f]{16,}/i);
  });

  it("keeps each payment to fill in as nothing or as 64 hex characters", () => {
    expect(PARTNERS.map((partner) => partner.id)).toEqual(["approvals", "gaian", "fystack"]);
    for (const { tx } of PARTNERS) expect(tx === null || /^[0-9a-f]{64}$/.test(tx)).toBe(true);
  });

  it("says that an example works only when there is a payment to show for it", () => {
    const works = /works today|ya funciona|çalışıyor/i;
    for (const { id, tx } of PARTNERS) {
      for (const { site } of [en, es, tr]) {
        const { status } = site.landing.partners[id];
        expect(works.test(status), `${id}: ${status}`).toBe(tx !== null);
      }
    }
  });

  it("speaks the language of the page", async () => {
    await showLanguage("tr");
    const page = draw(withTx({ gaian: HASH }));
    expect(page.querySelector("h2")?.textContent).toBe("Mergen’le daha neler yapılabilir?");
    expect(linksSaying(page, "Örneği incele")).toHaveLength(3);
    expect(linksSaying(page, "Stellar’da gör")).toHaveLength(1);
    await showLanguage("es");
    expect(draw().querySelector("h2")?.textContent).toBe("Adónde puede llegar Mergen.");
  });
});
