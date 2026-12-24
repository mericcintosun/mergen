/**
 * The words of /how-it-works. Plain words only: an ordinary person should follow every line
 * in five seconds. Technical detail lives in docs/, not here. Every sentence must stay true
 * of the demo (see docs/ARCHITECTURE.md).
 */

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
  title: "How Mergen works",
  lead: "Your phone number becomes a way to get paid, on Stellar, a public network for payments. Four steps, no long addresses.",

  steps: [
    {
      id: "wallet",
      title: "Start with a wallet",
      body: "Make one here with your fingerprint or your face. Or link the Stellar wallet you have, if it works with Mergen.",
      note: "There is nothing to write down. Your device opens the wallet for you.",
    },
    {
      id: "number",
      title: "Get a number",
      body: "Link a phone number to your wallet. Take a made-up one, or use your own.",
      note: "A made-up number stays linked for 7 days, and your own for 30, once Telegram confirms that it is yours. You can keep both for longer. A practice number lasts 1 day, and so does your own in a quick test wallet.",
    },
    {
      id: "paid",
      title: "Get paid",
      body: "People pay the number. Many can do it from the wallet they already use. The money lands in yours.",
    },
    {
      id: "change",
      title: "Change wallets, or turn it off",
      body: "Move the number to a new wallet, and people keep paying the same number. Or turn it off with one slide.",
    },
  ] satisfies HowStep[],

  figures: {
    replay: "Replay",
    yourWallet: "Your wallet",
    firstWallet: "First wallet",
    newWallet: "New wallet",
    makeWallet: "Make a wallet",
    touch: "Fingerprint or face",
    ready: "Your wallet is ready",
    received: "Received",
    justNow: "just now",
    choose: "What do you want to do?",
    change: "Change wallet",
    off: "Turn it off",
    moved: "Same number, new wallet.",
    unlinked: "Turned off. This number leads to no wallet now.",
  },

  faqTitle: "Questions",

  faq: [
    {
      q: "Is this real money?",
      a: "No. The demo uses test money, which has no value. Nothing you do here costs anything.",
    },
    {
      q: "Do I need a new wallet?",
      a: "Not if you have Varial, Rabet, Hana or OneKey in this browser: you can link that one. Otherwise, make a wallet here with your fingerprint or your face.",
    },
    {
      q: "Can I move the money to my bank?",
      a: "Not in this demo. The money is test money, and there is no way to a bank. What people send you is in your own wallet, and Mergen does not hold it.",
    },
    {
      q: "What are the three pictures?",
      a: "They stand for the person behind a number. You and whoever pays you with Mergen see the same three. They stay when you change wallets. They change when someone else gets the number.",
    },
    {
      q: "How is this different from a payment link or a username?",
      a: "A link carries one payment, even to someone without a wallet. A username works inside one app. A number works from many of the wallets people already have. It stays the same when you change yours. A name such as dani.xlm can lead to a new wallet too. But a payment approved before that still goes to the old one.",
    },
    {
      q: "I pay many people. Can I use it?",
      a: "The app pays one person at a time. For a list there is an example for developers, with test money. It reads the list and pays each number. If a number went to someone else since the last time, it does not pay that one.",
    },
    {
      q: "What happens if I lose my phone or delete the wallet?",
      a: "Your device keeps the wallet as a passkey. Many devices copy passkeys to your next phone by themselves. If you delete the passkey, the wallet is gone. No one can bring it back. The link to your number then ends by itself. That takes up to 7 days, or 30 for your own number. Until then, money sent to your number still goes to the lost wallet.",
    },
    {
      q: "Can I use my real number?",
      a: "Yes, as a trial on the test network. You log in with Telegram, which confirms that the number is yours. Your device then shows Stellar that this is true, without showing the number. The link lasts 30 days, or 1 in a quick test wallet, because numbers change hands. To keep your number for longer, you log in again. Just looking? The app has a practice login, with a made-up number.",
    },
    {
      q: "Do I have to trust Mergen?",
      a: "Partly. For your own number, Telegram confirms that it is yours. A program on Stellar checks that, and we cannot change what it decides. Once it is linked, no one can move it without you. But you link it on our page, and that page has to be honest. The check is new, and no outside expert has looked at it. In December 2026, experts warned that the mathematics behind it should now be treated as unsafe. So it is a trial, not for real money. For made-up numbers you take our word.",
    },
    {
      q: "What leaves my device when I link my own number?",
      a: "Telegram learns that you use Mergen. It has your number already. Our servers do not get the number. On Stellar, everyone can see your wallet, Telegram’s confirmation and a scrambled form of the number. From that, Telegram could find out which wallet is yours. Mergen could too, by trying every possible number, or when another wallet asks us where yours leads.",
    },
    {
      q: "Can someone else take my number?",
      a: "Not while it is linked to your wallet. After a link ends, the number can go to someone else. Then the pictures change, so a payer can tell, and monthly payments to you stop.",
    },
    {
      q: "Who can see my number?",
      a: "Mergen never lists numbers, and Stellar’s public record does not show them. It does show wallets, amounts and notes, to anyone. Someone who knows your number can find your wallet.",
    },
    {
      q: "What happens when I turn it off?",
      a: "The number leads to no wallet. Anyone who pays it with Mergen is told so, and nothing is sent. Money you already received stays in your wallet.",
    },
    {
      q: "What is not real yet in this demo?",
      a: "The money is test money and the demo numbers are made up. Your link is saved on the Stellar test network, not the real one. Your own number works there as a trial only.",
    },
  ] satisfies FaqItem[],

  closing: {
    title: "See it for yourself",
    body: "Get a number, get paid, then change wallets or turn it off.",
    cta: "Try the demo",
  },
} as const;
