/**
 * What search results, browser tabs and link previews say about each page. Plain words
 * only: the word test scans this file with the rest of src/content. Every sentence here
 * also has to be true of the running demo.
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
        "Pay a phone number from the Stellar wallet you already have. A free demo with test money, no sign-up.",
    },
    howItWorks: {
      title: "How it works · Mergen",
      description:
        "How Mergen links a phone number to a Stellar wallet, so people can pay you by number. Four steps, no long addresses.",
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
