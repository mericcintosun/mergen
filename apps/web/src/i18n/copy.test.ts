import { describe, expect, it } from "vitest";
import * as en from "./en";
import { practice as practiceEn } from "./en/practice";
import * as es from "./es";
import { practice as practiceEs } from "./es/practice";
import { LANGUAGES, type Language } from "./languages";
import { seo as seoEn } from "./seo/en";
import { seo as seoEs } from "./seo/es";
import { seo as seoTr } from "./seo/tr";
import * as tr from "./tr";
import { practice as practiceTr } from "./tr/practice";

/**
 * The word test. Every string a visitor can read is in src/i18n, once per language, and every
 * one of them is checked here: an ordinary person must never meet a technical word. Technical
 * depth belongs in the repository docs.
 */

/** Every string in a value, with its dotted path. Functions and numbers are skipped. */
function entries(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (Array.isArray(node)) return node.flatMap((v, i) => entries(v, `${prefix}[${i}]`));
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => entries(v, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

/** Modules are not plain objects to Object.entries in every runtime, so they are spread. */
const WORDS: Record<Language, { app: [string, string][]; all: [string, string][] }> = {
  en: gather({ ...en }, seoEn, practiceEn),
  es: gather({ ...es }, seoEs, practiceEs),
  tr: gather({ ...tr }, seoTr, practiceTr),
};

/** The practice login is a page of its own, with words that the app never loads. */
function gather(words: { app: unknown; site: object }, seo: unknown, practice: unknown) {
  const app = entries(words.app);
  const site = entries({ ...words.site }, "site");
  return {
    app,
    all: [...app, ...site, ...entries(seo, "seo"), ...entries(practice, "practiceLogin")],
  };
}

type WordList = readonly (readonly [string, RegExp])[];

/** Never in the copy, in the words of the art direction. The same list guards the e2e trail. */
const FORBIDDEN: Record<Language, WordList> = {
  en: [
    ["blockchain", /\bblock ?chains?\b/i],
    ["on-chain", /\bon[- ]?chain\b/i],
    ["ledger", /\bledgers?\b/i],
    ["hash", /\bhash(es|ed)?\b/i],
    ["transaction ID", /\btransaction ids?\b/i],
    ["contract", /\bcontracts?\b/i],
    ["Soroban", /\bsoroban\b/i],
    ["SEP", /\bSEP(-?\d+)?\b/],
    ["federation", /\bfederat(ion|ed)\b/i],
    ["protocol", /\bprotocols?\b/i],
    ["identifier", /\bidentifiers?\b/i],
    ["blind", /\bblind(ed|ing)?\b/i],
    ["BLS", /\bBLS\b/i],
    ["key", /\bkeys?\b/i],
    ["keypair", /\bkey ?pairs?\b/i],
    ["seed phrase", /\bseed phrases?\b/i],
    ["secret", /\bsecrets?\b/i],
    ["signature", /\bsignatures?\b/i],
    ["proof", /\bproofs?\b/i],
    ["zero-knowledge", /\bzero[- ]knowledge\b/i],
    ["circuit", /\bcircuits?\b/i],
    ["attester or attested", /\battest(er|ers|ed|ation)?\b/i],
    ["pepper", /\bpepper\b/i],
    ["bridge", /\bbridges?\b/i],
    ["record store", /\brecord stores?\b/i],
    ["stand-in", /\bstand-?ins?\b/i],
    ["oracle", /\boracles?\b/i],
    ["Horizon", /\bhorizon\b/i],
    ["Friendbot", /\bfriendbot\b/i],
    ["testnet", /\btest-?net\b/i],
    ["lookup service", /\blookup services?\b/i],
    ["USDC", /\bUSDC\b/i],
    ["API", /\bAPIs?\b/],
    ["SDK", /\bSDKs?\b/i],
    ["CLI", /\bCLI\b/i],
  ],
  // The English list in Spanish, and the English words themselves: people borrow them.
  es: [
    ["cadena de bloques", /cadenas? de bloques|block ?chain/iu],
    ["en cadena", /(^|[^\p{L}])en (la )?cadena([^\p{L}]|$)|on[- ]?chain/iu],
    ["libro mayor", /libro (mayor|contable)|(^|[^\p{L}])ledger/iu],
    ["hash", /\bhash(es)?\b/i],
    ["ID de transacción", /(id|identificador|número|código) de (la )?transacci[oó]n/iu],
    ["contrato", /(^|[^\p{L}])contratos?([^\p{L}]|$)|\bcontracts?\b/iu],
    ["Soroban", /soroban/i],
    ["SEP", /\bSEP(-?\d+)?\b/],
    ["federación", /federaci[oó]n|federad/iu],
    ["protocolo", /protocolo|\bprotocols?\b/iu],
    ["identificador", /identificador/iu],
    ["ciego", /(^|[^\p{L}])(cieg[oa]s?|cegad[oa]s?)([^\p{L}]|$)|\bblind/iu],
    ["BLS", /\bBLS\b/i],
    ["clave", /(^|[^\p{L}])claves?([^\p{L}]|$)/iu],
    ["llave", /(^|[^\p{L}])llaves?([^\p{L}]|$)|\bkeys?\b/iu],
    ["frase semilla", /(frases?|palabras?) (semilla|de recuperaci[oó]n)|seed phrase/iu],
    ["secreto", /(^|[^\p{L}])secret[oa]s?([^\p{L}]|$)|\bsecrets?\b/iu],
    // Not "confirma" or "afirma": the word has to start there.
    ["firma", /(^|[^\p{L}])firm[aáeéoó]\p{L}*|\bsignatures?\b/iu],
    // "La prueba" is a proof. "Dinero de prueba" is test money and "Prueba Mergen" says "try":
    // everyday words, which stay.
    [
      "la prueba",
      /(^|[^\p{L}])(la|las|una|unas|esta|estas|esa|esas|tu|tus|su|sus) pruebas?([^\p{L}]|$)|\bproofs?\b/iu,
    ],
    ["conocimiento cero", /conocimiento[- ]cero|zero[- ]knowledge/iu],
    ["circuito", /(^|[^\p{L}])circuitos?([^\p{L}]|$)|\bcircuits?\b/iu],
    ["atestiguador", /atestigu|atestaci[oó]n|\battest/iu],
    ["pepper", /\bpepper\b/i],
    ["puente", /(^|[^\p{L}])puentes?([^\p{L}]|$)|\bbridges?\b/iu],
    ["oráculo", /or[aá]culo|\boracles?\b/iu],
    ["Horizon", /horizon/i],
    ["Friendbot", /friendbot/i],
    ["testnet", /test-?net|red de test/iu],
    ["servicio de búsqueda", /servicio de (búsqueda|consulta)/iu],
    ["USDC", /usdc/i],
    ["API", /\bAPIs?\b/],
    ["SDK", /\bSDKs?\b/i],
    ["CLI", /\bCLI\b/i],
    ["verificado", /verificad/iu],
  ],
  tr: [
    ["blokzincir", /blok ?zincir|blockchain/i],
    ["zincir üstü", /zincir ?üst/i],
    ["defter", /(^|[^\p{L}])defter/iu],
    ["hash", /\bhash\b/i],
    ["işlem kimliği", /işlem (kimliği|no|numarası)/iu],
    ["sözleşme", /sözleşme|kontrat/iu],
    ["Soroban", /soroban/i],
    ["SEP", /\bSEP(-?\d+)?\b/],
    ["federasyon", /federasyon/iu],
    ["protokol", /protokol/iu],
    ["tanımlayıcı", /tanımlayıcı/iu],
    ["kör", /(^|[^\p{L}])kör(le|\s)/iu],
    ["BLS", /\bBLS\b/i],
    ["anahtar", /anahtar/iu],
    ["kurtarma kelimeleri", /kurtarma (kelime|ifade)/iu],
    ["gizli anahtar", /gizli anahtar/iu],
    ["imza", /(^|[^\p{L}])imza/iu],
    // The thing, not the deed: "kanıtlar" also says "it proves", in everyday words.
    ["kanıt", /(^|[^\p{L}])(kanıt|[iİ]spat)(?!l)|\bproofs?\b/iu],
    ["sıfır bilgi", /sıfır[- ]bilgi|zero[- ]knowledge/iu],
    // Not "devre dışı" or "devreye": switched off and switched on.
    ["devre", /(^|[^\p{L}])devre(?!ye)(?! dışı)|\bcircuits?\b/iu],
    ["onaylayıcı", /onaylayıcı|tasdik/iu],
    ["köprü", /köprü/iu],
    ["kâhin", /(^|[^\p{L}])(kâhin|kahin|oracle)/iu],
    ["Horizon", /horizon/i],
    ["Friendbot", /friendbot/i],
    ["testnet", /test-?net/i],
    ["USDC", /usdc/i],
    ["API", /\bAPI\b/],
    ["SDK", /\bSDK\b/i],
    ["CLI", /\bCLI\b/i],
  ],
};

/** Words that make copy read like a generated landing page. */
const CLICHES: Record<Language, WordList> = {
  en: [
    ["revolutionary", /\brevolutionary\b/i],
    ["seamless", /\bseamless(ly)?\b/i],
    ["unlock", /\bunlock(s|ed|ing)?\b/i],
    ["empower", /\bempower(s|ed|ing)?\b/i],
    ["supercharge", /\bsupercharge[sd]?\b/i],
    ["next-gen", /\bnext[- ]gen\b/i],
    ["web3", /\bweb ?3\b/i],
    ["cutting-edge", /\bcutting[- ]edge\b/i],
    ["effortless", /\beffortless(ly)?\b/i],
    ["magic", /\bmagic(al)?\b/i],
  ],
  es: [
    ["revolucionario", /revolucion/iu],
    ["sin fisuras", /sin (fisuras|fricci[oó]n|costuras)/iu],
    ["desbloquea", /desbloque/iu],
    ["empodera", /empoder/iu],
    ["potencia al máximo", /potencia al máximo|supercarga|turbo/iu],
    ["nueva generación", /(nueva|pr[oó]xima|[uú]ltima) generaci[oó]n/iu],
    ["web3", /web ?3/i],
    ["de vanguardia", /vanguardia|tecnolog[ií]a de punta/iu],
    ["sin esfuerzo", /sin esfuerzo/iu],
    ["magia", /(^|[^\p{L}])m[aá]gi/iu],
  ],
  tr: [
    ["devrim", /devrim/iu],
    ["kusursuz", /kusursuz/iu],
    ["sorunsuz", /sorunsuz/iu],
    ["yeni nesil", /yeni nesil/iu],
    ["web3", /web ?3/i],
    ["son teknoloji", /son teknoloji/iu],
    ["zahmetsiz", /zahmetsiz/iu],
    ["sihir", /sihir/iu],
  ],
};

/** The sentence every refused payment says. */
const NOTHING_SENT: Record<Language, string> = {
  en: "Nothing was sent.",
  es: "No se envió nada.",
  tr: "Para gönderilmedi.",
};

it("finds the words of the app and of the site", () => {
  for (const language of LANGUAGES) {
    expect(WORDS[language].app.length).toBeGreaterThan(50);
    expect(WORDS[language].all.some(([key]) => key.startsWith("site.landing."))).toBe(true);
    expect(WORDS[language].all.some(([key]) => key.startsWith("seo.pages."))).toBe(true);
    expect(WORDS[language].all.some(([key]) => key.startsWith("practiceLogin."))).toBe(true);
  }
});

describe.each(LANGUAGES)("the copy in %s", (language) => {
  const { app, all } = WORDS[language];
  const hits = (pattern: RegExp) => all.filter(([, text]) => pattern.test(text));

  it.each(FORBIDDEN[language])("never says '%s'", (_word, pattern) => {
    expect(hits(pattern)).toEqual([]);
  });

  it.each(CLICHES[language])("never says '%s'", (_word, pattern) => {
    expect(hits(pattern)).toEqual([]);
  });

  it("calls nothing open source", () => {
    expect(hits(/\bopen[- ]source\b|açık kaynak|c[oó]digo abierto/iu)).toEqual([]);
  });

  it("says that nothing was sent on every payment outcome", () => {
    const bodies = app.filter(([k]) => /^tray\.outcome\.\w+\.body$/.test(k));
    expect(bodies.length).toBeGreaterThan(0);
    for (const [, text] of bodies) expect(text).toContain(NOTHING_SENT[language]);
  });

  it("has no exclamation marks", () => {
    expect(hits(/[!¡]/)).toEqual([]);
  });

  it("contains no phone number outside the fiction range", () => {
    for (const [, text] of all) {
      const digits = text.match(/\+?\d[\d ]{7,}\d/g) ?? [];
      for (const d of digits) expect(d.replace(/\D/g, "")).toMatch(/^447700900\d{0,3}$/);
    }
  });

  it("interpolates with {{name}} placeholders only", () => {
    const filled = [...app, ...all.filter(([key]) => key.startsWith("practiceLogin."))];
    expect(filled.filter(([, v]) => /\{[^{}]*\}/.test(v.replace(/\{\{\w+\}\}/g, "")))).toEqual([]);
  });
});

it("uses 'verified' only in 'verified by Telegram'", () => {
  const bare = WORDS.en.all.filter(([, text]) =>
    /\bverified\b/i.test(text.replace(/verified by telegram/gi, "")),
  );
  expect(bare).toEqual([]);
});

const TRANSLATIONS = LANGUAGES.filter((language) => language !== "en");

describe.each(TRANSLATIONS)("the translation into %s", (language) => {
  const english = new Map(WORDS.en.all);
  const translated = WORDS[language].all;
  const names = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

  it("has the same entries as English, with the same names to fill in", () => {
    expect(translated.map(([key]) => key).sort()).toEqual([...english.keys()].sort());
    const different = translated.filter(
      ([key, text]) => names(text).join() !== names(english.get(key) ?? "").join(),
    );
    expect(different).toEqual([]);
  });

  it("leaves no sentence in English", () => {
    // What the makers of the devices call their own buttons. The same word in every language.
    const brands = ["Face ID", "Touch ID", "Windows Hello"];
    const same = translated.filter(
      ([key, text]) =>
        /\p{L}{2,} \p{L}{2,}/u.test(text) && english.get(key) === text && !brands.includes(text),
    );
    expect(same).toEqual([]);
  });
});

describe("the Spanish", () => {
  const count = (text: string, mark: string) => text.split(mark).length - 1;

  it("opens every question with its own mark", () => {
    const uneven = WORDS.es.all.filter(([, text]) => count(text, "¿") !== count(text, "?"));
    expect(uneven).toEqual([]);
  });

  it("says 'tú', and never 'usted' or 'vos'", () => {
    const formal = /(^|[^\p{L}])(usted(es)?|vos|vosotr[oa]s|podés|tenés|querés)([^\p{L}]|$)/iu;
    expect(WORDS.es.all.filter(([, text]) => formal.test(text))).toEqual([]);
  });
});
