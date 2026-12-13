/**
 * Copy for /privacy. Plain words, short sentences, and only what is true of
 * the demo today (see docs/ARCHITECTURE.md, "What is real, what is a
 * stand-in"). Technical detail lives in docs/, not here.
 */

import { byLinkStore } from "@/lib/link-store";

/** Where the link is kept, by build. Both wordings pass the word test. */
export const linkKept = {
  stellar: "The link is saved on the Stellar test network, not the real one.",
  local: "The link is kept by the demo service on this computer, not saved on Stellar.",
};

export const privacy = {
  meta: {
    title: "Privacy",
    description: "What Mergen keeps, what it never keeps, and what is not real yet.",
  },

  title: "Privacy, in plain words",
  lead: "What Mergen keeps, what it never keeps, and what is not real yet.",

  keeps: {
    title: "What Mergen keeps",
    body: "Only a link between your number and your wallet. In the demo, the link lasts 24 hours, then it ends.",
    card: {
      label: "Kept for 24 hours",
      items: ["Your demo number", "Which wallet it pays"],
    },
  },

  never: {
    title: "What Mergen never keeps",
    body: "Mergen does not ask for your name or your contacts. Your number never shows in the address bar.",
    card: {
      label: "Never kept",
      items: ["Your name", "Your contacts", "Your number in a web address"],
    },
  },

  device: {
    title: "What stays on your device",
    body: "Your demo wallet lives only in this browser tab. Close the tab and it is gone for good.",
    figure: {
      tab: "This tab",
      wallet: "Your demo wallet",
      closed: "Tab closed",
      close: "Close this tab",
      gone: "The demo wallet is gone. No one can bring it back.",
      reopen: "Start again",
      caption: "Try it: close the tab.",
    },
  },

  notReal: {
    title: "What is not real yet",
    items: [
      "The money is test money. It has no value.",
      byLinkStore(linkKept),
      "Hiding your number from others is a preview.",
    ],
  },

  questions: {
    title: "Questions",
    body: "The common ones are answered on the How it works page.",
    link: "Read the answers",
  },
} as const;
