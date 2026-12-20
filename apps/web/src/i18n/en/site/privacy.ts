/**
 * The words of /privacy. Plain words, short sentences, and only what is true of the demo
 * today (see docs/ARCHITECTURE.md, "What is real, what is a stand-in"). Technical detail
 * lives in docs/, not here.
 */

export const privacy = {
  title: "Privacy, in plain words",
  lead: "What Mergen keeps, what it never keeps, and what is not real yet.",

  keeps: {
    title: "What Mergen keeps",
    body: "One link between your number and your wallet. Your number is scrambled before it is saved.",
    card: {
      label: "Lasts 7 days",
      number: "Your number, scrambled",
      wallet: "Which wallet it leads to",
    },
  },

  never: {
    title: "What Mergen never keeps",
    body: "Mergen does not ask for your name or your contacts. Your number never shows in the address bar.",
    card: {
      label: "Never kept",
      items: ["Your name", "Your contacts", "The number itself"],
    },
  },

  device: {
    title: "What stays on your device",
    body: "A wallet made here opens with your fingerprint or your face. Closing the page locks it, and opening it again brings it back.",
    note: "A few devices cannot do this yet. They get a wallet for one visit, gone when the page closes.",
    figure: {
      tab: "Mergen",
      wallet: "Your wallet",
      closed: "Tab closed",
      close: "Close this tab",
      locked: "Locked, not gone.",
      reopen: "Open it again",
      caption: "Try it: close the tab.",
    },
  },

  everyone: {
    title: "What everyone can see",
    body: "Stellar’s test network is public. Anyone can see which wallet paid which, how much, and the note. Phone numbers are never shown there.",
    note: "That record stays for good, even after a link has ended.",
  },

  notReal: {
    title: "What is not real yet",
    items: [
      "The money is test money. It has no value.",
      "The demo numbers are made up.",
      "The link is saved on the Stellar test network, not the real one.",
      "Hiding your number is new work. No outside expert has checked it yet.",
    ],
  },

  questions: {
    title: "Questions",
    body: "The common ones are answered on the How it works page.",
    link: "Read the answers",
  },
} as const;
