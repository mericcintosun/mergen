/**
 * Copy for the site shell: the header, the phone menu, the footer, the error
 * screens and the not-found page. Plain words only; the word test scans this
 * file with the rest of src/content.
 */
export const site = {
  skipLink: "Skip to content",
  homeLabel: "Mergen home",
  nav: {
    label: "Main",
    howItWorks: "How it works",
    privacy: "Privacy",
    tryDemo: "Try the demo",
  },
  menu: {
    open: "Open menu",
    close: "Close menu",
    title: "Menu",
    description: "Pages on this site",
  },
  footer: {
    label: "Footer",
    line: "A demo on the Stellar test network",
  },
  error: {
    title: "Something went wrong",
    body: "This page did not load. Reload to try again.",
    reload: "Reload",
    home: "Go to the home page",
  },
  notFound: {
    metaTitle: "Page not found",
    metaDescription: "This page does not exist.",
    title: "Nothing is linked to this page.",
    body: "The page may have moved, or the link has a typo.",
    home: "Back to the home page",
    demo: "Try the demo",
    /** Shown on a greyed-out number card. A made-up number from the demo range. */
    cardNumber: "+447700900404",
  },
} as const;
