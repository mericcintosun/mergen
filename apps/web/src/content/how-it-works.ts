/**
 * Copy for /how-it-works. Plain words only: an ordinary person should follow
 * every line in five seconds. Technical detail lives in docs/, not here.
 * Every sentence must stay true of the demo (see docs/ARCHITECTURE.md).
 */

import { byLinkStore } from "@/lib/link-store";

/** "What is not real yet", by where links are kept. Both wordings pass the word test. */
export const notRealYet = {
  stellar:
    "The money is test money and the numbers are made-up demo numbers. Your link is saved on the Stellar test network and ends by itself after 24 hours. Proving that a number is yours is coming later.",
  local:
    "The money is test money and the numbers are made-up demo numbers. Your link is kept by the Mergen demo service on this computer for 24 hours, not saved on Stellar. Proving that a number is yours is coming later.",
};

export interface HowStep {
  id: string;
  title: string;
  body: string;
  /** One quiet line under the body, only where the demo differs from the idea. */
  note?: string;
}

export interface FaqItem {
  q: string;
  a: string;
}

export const howItWorks = {
  meta: {
    title: "How it works",
    description:
      "Mergen links your phone number to your Stellar wallet, so people can pay you by number.",
  },

  title: "How Mergen works",
  lead: "Your phone number becomes a way to get paid. Four steps, no long addresses.",

  steps: [
    {
      id: "take",
      title: "Take a number",
      body: "Mergen links a phone number to your wallet.",
      note: "In the demo you get a made-up number and a test wallet.",
    },
    {
      id: "paid",
      title: "Get paid",
      body: "Anyone with Mergen can now pay that number. The money lands in your wallet.",
    },
    {
      id: "pay",
      title: "Pay someone",
      body: "Type their number, check the amount, and hold to send.",
      note: "In the demo you pay from our test wallet, or from your own.",
    },
    {
      id: "off",
      title: "Turn it off",
      body: "Slide to unlink. From then on, no one can pay that number.",
    },
  ] satisfies HowStep[],

  figures: {
    replay: "Play again",
    yourWallet: "Your wallet",
    received: "Received",
    justNow: "just now",
    send: "Send",
    to: "To",
    amount: "Amount",
    linked: "Linked to a wallet",
    holdToSend: "Hold to send",
    sent: "Sent",
    slideToUnlink: "Slide to unlink",
    unlinked: "Unlinked. No one can pay this number now.",
  },

  faqTitle: "Questions",

  faq: [
    {
      q: "Is this real money?",
      a: "No. The demo uses test money, which has no value. Nothing you do here costs anything.",
    },
    {
      q: "Do I need a new wallet?",
      a: "No. Mergen is made to link your number to the Stellar wallet you already have. In this demo, Mergen makes a test wallet for you instead.",
    },
    {
      q: "Who can see my number?",
      a: "Mergen never lists your number. Only people who already know your number can pay it. In the demo this protection is a preview.",
    },
    {
      q: "What happens when I turn it off?",
      a: "The link is gone. Anyone who tries to pay that number is told no one has linked it, and nothing is sent. Money you already received stays in your wallet.",
    },
    {
      q: "Can someone else link my number?",
      a: "Coming later: you will prove the number is yours first, for example through Telegram. In the demo you get a made-up demo number, so no real number is ever used.",
    },
    {
      q: "What is not real yet in this demo?",
      a: byLinkStore(notRealYet),
    },
  ] satisfies FaqItem[],

  closing: {
    title: "See it for yourself",
    body: "Take a demo number, get paid, then turn it off.",
    cta: "Try the demo",
  },
} as const;
