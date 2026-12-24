/**
 * The words of the landing page. Plain, short and warm, with no technical words
 * (src/i18n/copy.test.ts checks them). At most about 14 words a sentence, and every
 * sentence has to be true of the running demo.
 */

export const hero = {
  title: "Get paid by phone number, even after you change wallets.",
  lead: "Give people your number, not an address. Once you move it, payments with Mergen cannot go to your old wallet.",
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

/** The short film of the app. It has no sound. */
export const film = {
  label: "A short film of the app in use",
  play: "Play the film",
  pause: "Pause the film",
  caption: "The app in use, with a made-up number and test money.",
  longer: "Watch the whole story (2:38)",
} as const;

export const wallets = {
  title: "Change wallets. Keep your number.",
  lead: "An address always leads to the same wallet. Your number can move to the next one.",
  note: "People who pay you have nothing to update.",
  figure: {
    label: "Illustration",
    first: "First wallet",
    next: "New wallet",
    received: "Received",
    lastMonth: "last month",
    justNow: "just now",
    change: "Change wallet",
    back: "Change back",
    before: "Payments arrive in the first wallet.",
    after: "Same number. Payments now arrive in the new wallet.",
  },
} as const;

export const pictures = {
  title: "Same person, same pictures.",
  lead: "Three small pictures stand for you. Whoever pays you with Mergen sees the same three.",
  body: "Change wallets, and they stay. If someone else gets the number, the pictures change. Mergen can then warn someone who paid you before.",
  note: "Stellar, the payment network, draws them at random. Nobody picks them, not even us.",
  figure: {
    label: "Illustration",
    /** The choice above the two phones, and its two answers. */
    question: "Who has the number?",
    you: "You have the number",
    other: "Someone else gets the number",
    payerPhone: "The payer’s phone",
    yourPhone: "Your phone",
    otherPhone: "Someone else’s phone",
    to: "To",
    lastTime: "Last time",
    now: "Now",
    same: "The same person",
    different: "Not the same person",
    sent: "Sent",
    received: "Received",
    nothingSent: "Nothing was sent.",
    nothingArrived: "Nothing arrived.",
  },
} as const;

/**
 * A number of one's own. The person logs in with Telegram, the device shows a program on Stellar
 * that Telegram's answer is real, and our servers are not asked. The note says what is left to
 * trust: the same as "Do I have to trust Mergen?" on the How it works page, in one line.
 */
export const ownNumber = {
  title: "Use your own number.",
  lead: "Telegram says that it is yours. A program on Stellar that nobody can change checks that.",
  body: "So you do not have to take our word for it.",
  note: "New, and a trial on the test network. You still trust Telegram, and our page while you link. No outside expert has checked it yet.",
  figure: {
    title: "Who gets your number when you link it?",
    yours: "Your number",
    parties: {
      telegram: {
        name: "Telegram",
        does: "Says that the number is yours.",
        number: "Has it already",
      },
      device: {
        name: "Your device",
        does: "Shows Stellar that this is true.",
        number: "Keeps it",
      },
      stellar: {
        name: "Stellar",
        does: "Checks that, and links the number to your wallet.",
        number: "Does not get it",
      },
      mergen: {
        name: "Mergen",
        does: "Is not asked whose number it is.",
        number: "Does not get it",
      },
    },
  },
} as const;

export const monthly = {
  title: "Set it once.",
  lead: "Send the same amount every month, up to five more times. It follows the person to their new wallet.",
  body: "We start each payment within a day of its date. If the number is not linked then, it waits for up to a month. If they turn the number off, it stops.",
  note: "The money stays in your wallet until each payment.",
  figure: {
    title: "Every month",
    month: "Month",
    first: "First wallet",
    next: "New wallet",
    months: ["January", "February", "March", "April", "May"],
    moved: "They change wallets",
    off: "They turn the number off",
    nothingSent: "Nothing is sent",
  },
} as const;

export const compare = {
  title: "How it is different.",
  lead: "Every way to be paid is good at something.",
  choose: "Compare with",
  ways: [
    { id: "address", name: "A wallet address" },
    { id: "username", name: "A username in one app" },
    { id: "link", name: "A payment link" },
  ],
  mergen: "A number with Mergen",
  rows: [
    {
      id: "payer",
      question: "Who can pay it",
      address: "Any Stellar wallet",
      username: "People in the same app",
      link: "One sender, from the app that made it",
      mergen: "Many Stellar wallets",
    },
    {
      id: "change",
      question: "After you change wallets",
      address: "People may still pay the old one",
      username: "It stays with that app",
      link: "Each link is one payment",
      mergen: "It stays the same",
    },
    {
      id: "approved",
      question: "A payment approved before the change",
      address: "Goes to the old wallet",
      username: "It depends on the app",
      link: "You open it with the new wallet",
      mergen: "A Mergen payment is stopped, once you move the number",
    },
    {
      id: "off",
      question: "Can you turn it off?",
      address: "No",
      username: "It depends on the app",
      link: "Only until it is opened",
      mergen: "Yes, at any moment",
    },
    {
      id: "needs",
      question: "What you need to be paid",
      address: "A wallet",
      username: "The same app as the payer",
      link: "Only a browser",
      mergen: "A Stellar wallet",
    },
    {
      id: "best",
      question: "Best for",
      address: "Moving your own money",
      username: "Friends who all use one app",
      link: "One payment to someone without a wallet",
      mergen: "Being paid again and again",
    },
  ],
} as const;

/**
 * Mergen on Stellar's main network. Every sentence is a fact from the launch's public record
 * (src/lib/mainnet.ts), and a step that has not happened is not shown. The demo still uses test
 * money, and the lead says so.
 */
export const mainnet = {
  /** The line under the hero button that leads to this section. */
  heroLink: "Also on Stellar’s main network",
  title: "On Stellar’s main network, with real money.",
  lead: "There we linked a made-up number and paid it. With a second one, Stellar refused a payment to the old wallet. Everything above is on the test network, with test money.",
  note: "The number belongs to nobody. Anyone can check each step on Stellar.",
  figure: {
    label: "A real link on Stellar’s main network",
    linkedSince: "Linked since",
    pictures: "Its three pictures",
    picturesHint: "Stellar drew them for its owner. A payer sees the same three.",
  },
  steps: {
    title: "What happened there",
    linked: "The number was linked to a wallet.",
    paid: "An ordinary Stellar wallet paid it.",
    moved: "A second made-up number moved to another wallet.",
    refusedAfterMove: "A payment approved before the move tried to go through.",
    turnedOff: "Then that number was turned off.",
    refusedAfterTurnOff: "A payment approved before that tried to go through.",
    refused: "Stellar refused it. Nothing was sent.",
    view: "View on Stellar",
  },
} as const;

/**
 * Three examples for people who build apps, on Stellar's test network
 * (src/pages/landing/partners.ts). The first is ours alone, and the other two use another
 * company's service. None is in the app, and each part says so. A part says "Works today" only
 * when it has a payment to show. The companies are named in words only: there is no permission to
 * show their logos.
 */
export const partners = {
  title: "Where Mergen can go next.",
  lead: "Three examples for people who build apps. Two of them use another company’s service.",
  approvals: {
    title: "A payment that two people approve",
    body: "One person approves a payment on Monday, another on Wednesday. On Tuesday the supplier changes wallets and takes the number along. An ordinary payment would go to the old wallet. This one is stopped, and the company keeps its money.",
    status:
      "Works today on Stellar’s test network, with test money. The days pass at once in the example. Not in the app yet.",
    figure: {
      title: "One payment, three days",
      monday: "Monday",
      tuesday: "Tuesday",
      wednesday: "Wednesday",
      first: "One person approves it.",
      moved: "The supplier changes wallets.",
      second: "A second person approves it.",
      stopped: "Stopped. The company keeps its money.",
    },
  },
  gaian: {
    title: "Spend it at a shop’s QR code",
    body: "Money that comes to your number can pay a shop’s QR code in Brazil. Gaian checks who you are and pays the shop in local money.",
    status:
      "Works today in Gaian’s test setup. The money and the shop are not real. Not in the app yet.",
  },
  fystack: {
    title: "Pay a team from a company wallet",
    body: "A business keeps its money with Fystack, where a person approves each payment. Mergen finds the wallet behind each number, and Fystack sends it an ordinary payment. After the approval, nobody looks the number up again.",
    status: "Works today in Fystack’s test setup, with test money. Not in the app yet.",
  },
  example: "See the example",
  view: "View on Stellar",
} as const;

export const privacy = {
  title: "Private, and yours to turn off.",
  points: [
    "Stellar’s public record shows amounts and notes, but never your number.",
    "When you link your own number, Telegram confirms it. Our servers do not get it.",
    "With your wallet, you can turn the link off at any moment.",
  ],
  more: "See what Mergen keeps",
  image: {
    src: "/assets/landing/privacy.webp",
    alt: "A blank number card, joined to a wallet by a thin thread.",
  },
} as const;

export const developers = {
  line: "Building an app? It can pay phone numbers too.",
  link: "Read the guide",
} as const;

export const closing = {
  title: "Get a number and get paid by it.",
  primary: "Try the demo",
  image: {
    src: "/assets/landing/closing.webp",
    alt: "A thin thread joining a phone number to a wallet.",
  },
} as const;
