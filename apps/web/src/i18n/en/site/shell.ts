/**
 * The words around every site page: the header, the phone menu, the footer, the
 * error screens and the not-found page. Plain words only; src/i18n/copy.test.ts
 * checks them in every language.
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
    x: "Mergen on X",
  },
  error: {
    title: "Something went wrong",
    body: "This page did not load. Reload to try again.",
    reload: "Reload",
    home: "Go to the home page",
  },
  notFound: {
    title: "Nothing is linked to this page.",
    body: "The page may have moved, or the link has a typo.",
    home: "Back to the home page",
    demo: "Try the demo",
  },
} as const;
