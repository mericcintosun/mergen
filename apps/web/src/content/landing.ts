/**
 * Landing page copy. Plain, short, warm English with no technical words: the
 * word test scans this file. Keep every sentence under about 14 words.
 */

export const landingMeta = {
  description: "Pay a phone number from the Stellar wallet you already have.",
} as const;

export const hero = {
  title: "Pay a phone number from the Stellar wallet you already have.",
  lead: "Link your number to your wallet once. Then anyone can pay you by number.",
  primary: "Try the demo",
  secondary: "How it works",
  note: "A free demo with test money. No sign-up.",
} as const;

export const heroDemo = {
  label: "Illustration",
  replay: "Replay",
  region: "Illustration: a phone number reaching a Stellar wallet",
  keypad: { group: "Keypad", backspace: "Delete digit", clear: "Clear" },
  prompt: "Type the last three digits.",
  linked: "Linked to a wallet",
  wallet: "Stellar wallet",
  walletShort: "Wallet",
} as const;

export const steps = {
  title: "Three steps. That is all.",
  items: [
    {
      title: "Link your number",
      body: "Your phone number now leads to your Stellar wallet.",
    },
    {
      title: "Get paid by number",
      body: "Anyone can send money to your number. It lands in your wallet.",
    },
    {
      title: "Turn it off anytime",
      body: "Slide to unlink. After that, no one can pay this number.",
    },
  ],
  figure: {
    wallet: "Your wallet",
    received: "Received",
    justNow: "just now",
    slide: "Slide to unlink",
    unlinked: "Unlinked",
  },
} as const;

export const noAddress = {
  title: "Pay without asking for an address.",
  lead: "No long addresses to copy. Just the number.",
  note: "The demo uses test money. Pay from our test wallet, or from your own.",
  figure: {
    send: "Send",
    to: "To",
    amount: "Amount",
    button: "Send",
    arrived: "Money arrived",
    from: "From a phone number",
  },
} as const;

/** The rest of what the app does, shown as four small pictures of the real screens. */
export const extras = {
  title: "Everything a payment needs.",
  lead: "The small things are here too.",
  tabs: "What else Mergen does",
  items: [
    {
      id: "wallet",
      title: "Your wallet or ours",
      body: "Pay from your own Stellar wallet, or from our free test wallet.",
      alt: "A choice between our test wallet and your own wallet.",
    },
    {
      id: "note",
      title: "Say what it is for",
      body: "Add a short note. It arrives with the money.",
      alt: "Two payments received, each with the note that came with it.",
    },
    {
      id: "country",
      title: "Any country",
      body: "Pick a country by its flag. Mergen checks the number as you type.",
      alt: "A list of countries, each with its flag and calling code.",
    },
    {
      id: "activity",
      title: "See what happened",
      body: "One list of what you sent, received, linked and unlinked.",
      alt: "A short list: money received, money sent, and a number linked.",
    },
  ],
  figure: {
    from: "Pay from",
    testWallet: "Our test wallet",
    testWalletHint: "Free test money",
    ownWallet: "My own wallet",
    ownWalletHint: "Any Stellar wallet",
    received: "Received",
    justNow: "just now",
    minutesAgo: "2 min ago",
    notes: ["Lunch, thanks", "Taxi home"],
    countrySearch: "Search",
    countries: [
      { code: "GB", name: "United Kingdom", dial: "+44" },
      { code: "CL", name: "Chile", dial: "+56" },
      { code: "TR", name: "Türkiye", dial: "+90" },
      { code: "US", name: "United States", dial: "+1" },
    ],
    activity: {
      received: "Received 10 XLM",
      sent: "Sent 5 XLM",
      linked: "Linked",
      to: "to",
    },
  },
} as const;

export const privacy = {
  title: "Private by design.",
  points: ["Your number is not shown to anyone.", "Turn the link off whenever you want."],
  note: "In the demo this protection is a preview.",
  more: "See what Mergen keeps",
  image: {
    src: "/assets/landing/privacy.webp",
    alt: "A phone number card with its digits hidden, joined to a wallet.",
  },
} as const;

export const closing = {
  title: "Get a demo number and get paid by it.",
  primary: "Try the demo",
  image: {
    src: "/assets/landing/closing.webp",
    alt: "A thin thread joining a phone number to a wallet.",
  },
} as const;

/** Demo numbers are fictional: +44 7700 900 000 to 999 only. */
export const DEMO_PREFIX = "7700900";
export const DEMO_NUMBER = "+447700900215";
export const DEMO_AMOUNT = 25;
