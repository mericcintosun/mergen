/**
 * What search results, browser tabs and link previews say about each page, in English.
 * ./es.ts and ./tr.ts have the same in Spanish and in Turkish. Plain words only
 * (src/i18n/copy.test.ts checks them), and every sentence has to be true of the running demo.
 *
 * The tags themselves, the address of the site and the list of pages are built in
 * src/lib/seo.ts, which the build (vite.seo.ts) and the router both read.
 */
export const seo = {
  siteName: "Mergen",

  /** One line for places that show the site as a whole, such as the web manifest. */
  tagline: "Pay a phone number from the Stellar wallet you already have.",

  /** The picture in a link preview, described for people who cannot see it. */
  imageAlt: "Mergen: pay a phone number from the Stellar wallet you already have.",

  pages: {
    home: {
      title: "Mergen: pay a phone number from your Stellar wallet",
      description:
        "Give people your number, not an address, and keep it when you change wallets. A free demo with test money, no sign-up.",
    },
    howItWorks: {
      title: "How it works · Mergen",
      description:
        "Make a wallet or use your own. Get a number and get paid by it. Keep it when you change wallets.",
    },
    privacy: {
      title: "Privacy · Mergen",
      description:
        "What Mergen keeps, what it never keeps, and what is not real yet. Privacy in plain words.",
    },
    /** The three app tabs share one entry. The tab title never carries a number. */
    app: {
      title: "Mergen",
      description: "Try Mergen with a made-up demo number and test money. No sign-up.",
    },
    notFound: {
      title: "Page not found · Mergen",
      description: "This page does not exist.",
    },
  },
} as const;

export type SeoPageKey = keyof typeof seo.pages;

/** The shape another language has to fill in. */
export interface SeoWords {
  siteName: string;
  tagline: string;
  imageAlt: string;
  pages: Record<SeoPageKey, { title: string; description: string }>;
}
