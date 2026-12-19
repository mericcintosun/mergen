/**
 * What search results, browser tabs and link previews say about each page, in Spanish.
 * ./en.ts has the same in English and explains the rules.
 */
import type { SeoWords } from "./en.ts";

export const seo: SeoWords = {
  siteName: "Mergen",
  tagline: "Paga a un número de teléfono desde la billetera Stellar que ya tienes.",
  imageAlt: "Mergen: paga a un número de teléfono desde la billetera Stellar que ya tienes.",
  pages: {
    home: {
      title: "Mergen: paga a un número de teléfono con Stellar",
      description:
        "Dale a la gente tu número, no una dirección, y consérvalo cuando cambies de billetera. Una demo gratis con dinero de prueba, sin registrarte.",
    },
    howItWorks: {
      title: "Cómo funciona · Mergen",
      description:
        "Crea una billetera o usa la tuya. Consigue un número y cobra con él. Consérvalo cuando cambies de billetera.",
    },
    privacy: {
      title: "Privacidad · Mergen",
      description:
        "Qué guarda Mergen, qué nunca guarda y qué no es real todavía. La privacidad, en palabras simples.",
    },
    app: {
      title: "Mergen",
      description: "Prueba Mergen con un número inventado y dinero de prueba. Sin registrarte.",
    },
    notFound: {
      title: "Página no encontrada · Mergen",
      description: "Esta página no existe.",
    },
  },
};
