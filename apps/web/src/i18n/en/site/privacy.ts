/**
 * The words of /privacy. Plain words, short sentences, and only what is true of the demo
 * today (see README.md, "What is real, simulated and planned", and docs/ARCHITECTURE.md,
 * "Proving a real number"). Technical detail lives in docs/, not here.
 */

export const privacy = {
  title: "Privacy, in plain words",
  lead: "What Mergen keeps, what it never keeps, and what is not real yet.",

  keeps: {
    title: "What Mergen keeps",
    body: "One link between your number and your wallet. Your number is scrambled before it is saved. A made-up number stays linked for 7 days, your own for 30. A practice number, or your own in a quick test wallet, stays for 1.",
    card: {
      label: "Lasts 1, 7 or 30 days",
      number: "Your number, scrambled",
      wallet: "Which wallet it leads to",
    },
  },

  never: {
    title: "What Mergen never keeps",
    body: "Mergen does not ask for your name or your contacts. Your number never shows in the address bar. When you link your own number, our servers do not get it.",
    card: {
      label: "Never kept",
      items: ["Your name", "Your contacts", "A list of numbers"],
    },
  },

  device: {
    title: "What stays on your device",
    body: "A wallet made here opens with your fingerprint or your face. Your number and whom you paid are kept with it, locked in the same way. Closing the page locks it, and opening it again brings it back.",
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
    body: "Stellar’s test network is public. Anyone can see which wallet paid which, how much, and the note. Phone numbers are never shown there. Someone who knows yours can still find your wallet.",
    note: "That record stays after a link has ended, until Stellar starts its test network afresh. If you link your own number, Telegram’s confirmation is in it, without the number. From that, Telegram could find out which wallet is yours. Mergen could too, by trying every possible number, or when another wallet asks us where yours leads.",
  },

  notReal: {
    title: "What is not real yet",
    items: [
      "The money is test money. It has no value.",
      "The demo numbers are made up.",
      "The link is saved on the Stellar test network, not the real one.",
      "Hiding your number, and proving that it is yours, is new work. No outside expert has checked it yet. It is a trial, not for real money.",
      "In December 2026, experts warned that the mathematics behind this check should now be treated as unsafe. No one has broken it in public. Whoever breaks it could link a number that is not theirs, unless it is linked already.",
    ],
  },

  questions: {
    title: "Questions",
    body: "What leaves your device? Whom do you have to trust? The answers are on the How it works page.",
    link: "Read the answers",
  },
} as const;
