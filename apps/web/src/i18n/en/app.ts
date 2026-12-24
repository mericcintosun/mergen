/**
 * The words of the app, in English. ../es/app.ts and ../tr/app.ts have the same in Spanish and
 * in Turkish.
 *
 * Rules (src/i18n/copy.test.ts checks them in every language):
 * - Plain words for an ordinary person, and no technical word at all.
 * - Short sentences, sentence case, no exclamation marks.
 * - Every result says what happened, says "Nothing was sent." where that is true, and offers
 *   one next step.
 * - Only what the running app does.
 *
 * Numbers, amounts and times come in through {{name}}. A sentence never depends on the ending
 * of what is filled in, so that it can be said in any language.
 */
export const en = {
  shell: {
    home: "Mergen home",
    language: "Language",
    theme: {
      toLight: "Switch to the light look",
      toDark: "Switch to the dark look",
    },
    about: {
      title: "About this demo",
      body: "This is a demo on the test network of Stellar, a public network for sending money. The money here is test money, not real money. Your link is saved there and ends by itself after {{days}} days.",
      /** The same for a practice number, which is linked for a day. */
      bodyDay:
        "This is a demo on the test network of Stellar, a public network for sending money. The money here is test money, not real money. Your link is saved there and ends by itself after 1 day.",
      /** Where real numbers can be linked. What is known and not solved is in SECURITY.md. */
      real: "Real phone numbers work too, as a trial. How they are checked is new, and no outside expert has looked at it. Use them to try things out, never for real money.",
      close: "Got it",
    },
    stillLinked: {
      title: "Your number is still on",
      body: "Starting over does not turn it off. It goes on leading to your wallet until its link ends.",
      unlink: "Turn it off first",
      anyway: "Start over anyway",
    },
    tabs: {
      label: "Mergen",
      mine: "My number",
      pay: "Pay",
      activity: "Activity",
    },
    menu: {
      label: "More",
      howItWorks: "How it works",
      privacy: "Privacy",
      about: "About this demo",
      guide: "Show the guide",
      startOver: "Start over",
    },
  },

  /** How the device asks for its owner. */
  method: {
    "face-id": "Face ID",
    "touch-id": "Touch ID",
    "windows-hello": "Windows Hello",
    "screen-lock": "your screen lock",
    passkey: "your fingerprint or face",
  },

  /** What the person's wallets are called. Their own goes by the name its maker gave it. */
  wallet: {
    passkey: "Your wallet",
    test: "Your test wallet",
    second: "Second test wallet",
  },

  setup: {
    title: "Get paid by phone number",
    lead: "You do the first step. The other two come right after it.",
    leadOwn: "Three steps. The second is with Telegram.",
    /** Somebody came back to their wallet, and it has no number. */
    leadBack: "Your wallet is ready. The number comes next.",
    leadPractice: "Three steps. The second is a practice login.",
    /** For somebody who comes back, when their number was turned off or went to somebody else. */
    leadLost: "Your earlier number does not lead to this wallet any more. You can get a new one.",
    steps: {
      wallet: {
        title: "Make your wallet",
        passkey: "It opens with {{method}}. No password.",
        test: "A quick test wallet. It is gone when you close this page.",
        own: "The one you already have, {{wallet}}.",
        making: "Confirm with {{method}}. You may be asked twice.",
        makingTest: "Making a test wallet…",
        money: "Adding free test money…",
        /** The kind of wallet that is made on Stellar itself takes longer. */
        makingSmart: "Making your wallet. This takes about 20 seconds.",
        done: "Ready.",
      },
      number: {
        title: "Get a number",
        titleOwn: "Use your own number",
        titlePractice: "Use a practice number",
        idle: "A made-up phone number for this demo.",
        idleOwn: "Telegram confirms that it is yours.",
        idlePractice: "A made-up one, from a pretend login.",
        finding: "Finding a free number…",
        prove:
          "Telegram confirms that it is yours, once you say yes there. We do not get your number.",
        provePractice: "Press the button below. It opens a page of ours, not Telegram.",
        checking: "Your device is checking Telegram’s answer…",
        checkingPractice: "Your device is checking the answer…",
        done: "Ready.",
      },
      link: {
        title: "Link the two",
        idle: "Money sent to the number lands in your wallet.",
        linking: "Saving it on Stellar, the payment network…",
        approve: "Approve it in {{wallet}}…",
        done: "Ready.",
      },
    },
    start: "Start",
    own: "I already have a Stellar wallet",
    ownNumber: "Use my own phone number",
    quick: "Use a quick test wallet",
    payOnly: "I only want to pay someone",
    before: "I made a wallet here before",
    note: "Free, with test money.",
    telegram: "Continue with Telegram",
    /** In place of the button, once the browser has opened no window for it. */
    telegramLink: "Open Telegram in a new tab",
    /** Over the buttons, for as long as that window is there. It can be behind this page. */
    open: {
      telegram: "Telegram’s window is open. Say yes there.",
      practice: "The practice window is open. Go on there.",
    },
    telegramErrors: {
      blocked: "Your browser did not open Telegram’s window. Open it in a new tab instead.",
      /**
       * Back from that tab, and nothing has come. Here the advice to allow windows still helps:
       * what stopped the window may stop the answer too.
       */
      no_answer:
        "Telegram has not answered yet. Say yes there, or open it again. If nothing comes back, allow windows for this page, then reload it.",
      inside_telegram: "Open this page in a browser outside Telegram, then try again.",
      refused: "Telegram did not share your number. You can try again.",
    },
    /**
     * For somebody who only wants to see how a number of one's own works. The login is a page of
     * ours (practice.ts), and everything after it is the real thing.
     */
    practice: {
      /** Under the button for Telegram. */
      offer: "Just looking? Practise with a pretend login",
      /** The button itself, once the person has chosen it. */
      open: "Open the practice login",
      /** In place of either, once the browser has opened no window for it. */
      link: "Open the practice login in a new tab",
      errors: {
        blocked: "Your browser did not open the window. Open it in a new tab instead.",
        no_answer:
          "Nothing has come back yet. Go on in the other tab, or open it again. If nothing comes back, allow windows for this page, then reload it.",
        refused: "You left the practice login. You can try again.",
        taken:
          "That number is in use for practice right now. Nothing was linked. Try again and pick another one.",
        not_proven:
          "The answer does not fit here, or it is too old by now. Nothing was linked. Try again. If it goes on like this, look whether the clock of this device is right.",
      },
    },
    madeUp: "Use a made-up number instead",
    /**
     * While the device works. The time that has gone by stands beside it. Only one new laptop
     * has been timed, in two browsers (packages/telegram-proof/README.md), so no time is named
     * for a phone. The 23 MB are what the built site holds for this step.
     */
    checking: {
      body: "On a new laptop this takes 5 to 10 seconds. The first time it also fetches about 23 MB. A phone takes longer and may not manage.",
      keep: "Your number stays with you. Keep this page open.",
      elapsed: "Time so far",
    },
    confirm: "Link with {{method}}",
    stop: "Cancel",
    retry: "Try again",
    back: "Back",
    picture: "Your number and your wallet, being linked",
    errors: {
      passkey_cancelled: "It was not confirmed. Nothing was made.",
      passkey_unfinished: "One more press finishes your wallet.",
      passkey_unsupported: "This browser cannot keep a wallet. A quick test wallet works here.",
      passkey_not_found: "That wallet is not on this device any more.",
      passkey_failed: "The wallet could not be made. Try again.",
      no_money: "The test money did not arrive. Nothing was linked.",
      pool_exhausted: "Every demo number is taken right now. Try again later.",
      rate_limited: "Too many tries from here. Wait {{remaining}}.",
      taken:
        "This number already leads to another wallet. Turn it off there first, or wait until that link ends.",
      not_proven:
        "Telegram did not confirm the number, or its answer is too old by now. Nothing was linked. Try again.",
      not_a_phone:
        "Telegram named a number that works only in Telegram. Nobody could pay it, so nothing was linked. Log in there with an account that has a phone number.",
      no_proof:
        "This device could not finish the check. Nothing was linked. Try again. A computer may manage where a phone cannot.",
      no_prover:
        "The connection dropped before this device had all it needs for the check. Nothing was linked. Try again.",
      name_too_long:
        "Your name on Telegram is too long for this check. Nothing was linked. Shorten it there, then try again.",
      bad_signature: "Something went wrong. Nothing was linked.",
      unavailable: "Mergen did not answer. Nothing was linked.",
      unconfirmed: "The connection dropped. We could not check if it worked.",
      low_funds: "Your wallet does not have enough test money. Nothing was linked.",
      stopped: "You stopped. Nothing was linked.",
      cancelled: "You said no in your wallet. Nothing was linked.",
      no_answer: "Your wallet did not answer. Open it, then try again. Nothing was linked.",
      wrong_network:
        "Your wallet is on a different network. Switch it to the test network, then try again. Nothing was linked.",
      other_account:
        "Your wallet answered with a different account. Switch back, then try again. Nothing was linked.",
      changed: "Your wallet sent back something else. Nothing was linked.",
      wallet_failed: "Your wallet could not approve it. Nothing was linked.",
    },
  },

  open: {
    title: "Welcome back",
    body: "Your wallet is on this device. It opens with {{method}}.",
    pick: "Your device shows the wallets you made here. Pick yours.",
    action: "Open my wallet",
    opening: "Opening…",
    without: "Start again without it",
    withoutHint: "A new wallet then takes its place on this device.",
    errors: {
      cancelled: "It was not confirmed. Try again.",
      unsupported: "This browser cannot open it.",
      not_found: "The wallet is not on this device any more.",
      failed: "It did not open. Check your connection, then try again.",
      none: "We found no wallet of yours on this device.",
    },
  },

  recall: {
    title: "Which number is yours?",
    body: "Your wallet is open. Type your number once, to see that it leads here.",
    label: "Your phone number",
    action: "Continue",
    checking: "Checking…",
    skip: "I do not remember it",
    skipHint: "You then get a new number for the same wallet.",
    errors: {
      invalid: "This does not look like a phone number.",
      elsewhere: "That number does not lead to this wallet.",
      failed: "We could not check it. Try again.",
    },
  },

  pictures: {
    mine: "Your three pictures",
    mineHint: "Whoever pays you with Mergen sees the same three. That is how they know it is you.",
    /** The person looks at their own number, as somebody who pays it sees it. */
    mineSeen: "Whoever pays you sees the same three here.",
    theirs: "Their three pictures",
    theirsHint: "They see the same three on their own screen.",
  },

  number: {
    title: "My number",
    ready: "Anyone can now pay this number.",
    leadsTo: "This number leads to: {{wallet}}",
    /** The balance names its wallet: after a change of wallets it is another amount. */
    inWallet: {
      passkey: "In your wallet",
      test: "In your test wallet",
      second: "In your second test wallet",
      own: "In {{wallet}}",
    },
    testMoney: "test money",
    /** In a wallet that was made here, which starts with some. */
    freeMoney: "free test money to start with",
    /** In its place after a change of wallets, into one of the person's own. */
    stayed: "What you had before is still in your old wallet.",
    /** And into one that was made here: it began with free test money of its own. */
    stayedFree: "Free test money to start with. What you had before is still in your old wallet.",
    receivedTitle: "Received",
    nothingYet: "Nothing yet.",
    plus: "+{{money}}",
    arrived: "{{money}} arrived",
    /** Up at the card, for a while after it did. */
    arrivedHere: "{{money}} arrived. It is in your wallet.",
    offline: "Cannot check for payments right now.",
    ends: {
      days: "The link of this number ends in {{days}} days",
      day: "The link of this number ends in 1 day",
      hours: "The link of this number ends in {{hours}} hours",
      soon: "The link of this number ends in less than two hours",
    },
    /** On a person's own number: whose word it is. */
    confirmed: "Telegram has confirmed this number.",
    /** In its place under a practice number. Whoever looks the number up reads the same. */
    practice: "This is a practice number. The login was a pretend one.",
    share: "Share",
    /** The link leads to Pay. It never carries the number: that stands in the words. */
    shareText:
      "You can pay me by phone number: {{number}}. Open {{page}}, or send to {{address}} from a wallet on Stellar’s test network.",
    shareNumber: "You can pay me by phone number: {{number}}. Open {{page}}",
    shared: "Copied. Send it to whoever pays you.",
    move: "Change wallet",
    off: "Turn off",
  },

  /** When the link ends, and making it last longer. All of it stands under the three buttons. */
  keep: {
    action: "Keep it longer",
    /** The same button, once the link has ended. */
    again: "Link it again",
    /** For a made-up number: what it means that its link ends. */
    after: "{{ends}}. After that nobody can pay you on it until you link it again.",
    /** For a person's own number: what the button is about to ask of them. */
    renew: "{{ends}}. To keep it longer, say yes in Telegram again.",
    /** For a person's own number that leads to the test wallet. */
    passing:
      "{{ends}}. This test wallet is gone when you close the page. Turn your number off before that, or wait for the end to link it again.",
    ended: "The link has ended.",
    endedOwn: "The link has ended. To link the number again, say yes in Telegram.",
    /** Up at the card, in place of "Anyone can now pay this number." */
    nobody: "Nobody can pay this number right now.",
    working: "Linking it again…",
    done: "Done. Your number stays linked until {{date}}.",
    errors: {
      failed: "That did not work. Nothing was changed. Try again.",
      unknown: "The connection dropped. It may have worked. Try again to be sure.",
      no_money: "The test money did not arrive. Nothing was changed. Try again.",
      low_funds: "Your wallet does not have enough test money. Nothing was changed.",
      stopped: "You stopped. Nothing was changed.",
      cancelled: "It was not approved. Nothing was changed.",
      no_answer: "Your wallet did not answer. Open it, then try again. Nothing was changed.",
      wrong_network:
        "Your wallet is on a different network. Switch it to the test network, then try again.",
      other_account: "Your wallet answered with a different account. Switch back, then try again.",
      changed: "Your wallet sent back something else. Nothing was changed.",
      wallet_failed: "Your wallet could not approve it. Nothing was changed.",
      other_number:
        "Telegram answered with a different number. Nothing was changed. Log in there with the account of this number.",
      taken: "This number leads to another wallet now. You can get a new one.",
      not_proven:
        "Telegram did not confirm the number, or its answer is too old by now. Nothing was changed. Try again.",
      no_proof:
        "This device could not finish the check. Nothing was changed. Try again. A computer may manage where a phone cannot.",
      no_prover:
        "The connection dropped before this device had all it needs for the check. Nothing was changed. Try again.",
      name_too_long:
        "Your name on Telegram is too long for this check. Nothing was changed. Shorten it there, then try again.",
      rate_limited: "Too many tries from here. Wait {{remaining}}.",
    },
  },

  move: {
    title: "Change wallet, keep your number",
    lead: "Your number and your three pictures stay. New money goes to the new wallet. What is in the old one stays there.",
    to: {
      passkey: "A new wallet here",
      passkeyBack: "Your Mergen wallet",
      passkeyHint: "Opens with {{method}}.",
      own: "A wallet I already have",
      ownHint: "A Stellar wallet in this browser.",
      test: "A test wallet",
      testHint:
        "Just to see it work. Only this test wallet is gone when you close the page. You can get a new number then.",
      /** For a person's own number, which they cannot simply get anew. */
      testHintOwn:
        "Just to see it work. It is gone when you close this page. Move your number back before that, or it leads to a wallet that nobody can open.",
      second: "A second test wallet",
      first: "The first test wallet",
      alsoTestHint: "Just to see it work. Like this one, it is gone when you close the page.",
    },
    moving: "Moving your number…",
    approve: "Approve it in {{wallet}}…",
    money: "Getting the new wallet ready…",
    done: "Moved. Same number, new wallet.",
    errors: {
      failed: "Moving did not work. Your number still leads to the old wallet.",
      unknown: "The connection dropped. Your number may have moved. Check again in a moment.",
      no_money: "The test money did not arrive. Nothing was changed.",
      low_funds: "The new wallet does not have enough test money. Nothing was changed.",
      stopped: "You stopped before your wallet answered. Nothing was changed.",
      cancelled: "It was not approved. Nothing was changed.",
      no_answer: "The wallet did not answer. Open it, then try again. Nothing was changed.",
      wrong_network:
        "The wallet is on a different network. Switch it to the test network, then try again.",
      other_account: "The wallet answered with a different account. Switch back, then try again.",
      changed: "The wallet sent back something else. Nothing was changed.",
      wallet_failed: "The wallet could not approve it. Nothing was changed.",
    },
  },

  off: {
    title: "Turn off this number?",
    body: "It stops leading to your wallet at once. Money you already have stays yours.",
    slide: "Slide to turn off",
    working: "Turning it off…",
    stop: "Cancel",
    keyboard: "Turn it off",
    keep: "Keep it on",
    errors: {
      failed: "That did not work. Your number is still on. Try again.",
      unknown: "The connection dropped. Your number may still be on. Try again.",
      no_money: "That did not work. Your number is still on.",
      low_funds: "Your wallet does not have enough test money. Your number is still on.",
      stopped: "You stopped before your wallet answered. Your number is still on.",
      cancelled: "It was not approved. Your number is still on.",
      no_answer: "Your wallet did not answer. Open it, then try again. Your number is still on.",
      wrong_network:
        "Your wallet is on a different network. Switch it to the test network, then try again.",
      other_account: "Your wallet answered with a different account. Switch back, then try again.",
      changed: "Your wallet sent back something else. Your number is still on.",
      wallet_failed: "Your wallet could not approve it. Your number is still on.",
    },
    doneTitle: "Your number is off.",
    doneBody: "It leads to no wallet now.",
    checking: "Checking…",
    checked: "Checked just now",
    stillFound: "It still shows as on. Look again in a moment.",
    couldNotCheck: "Could not check right now.",
    payAgain: "Try to pay it",
    again: "Get a new number",
  },

  guide: {
    title: "See what it can do",
    progress: "{{done}} of {{total}} done",
    steps: {
      link: "Link a number to a wallet",
      receive: "Get paid",
      move: "Change wallet, keep the number",
      again: "A payment to the old wallet is stopped",
      unlink: "Turn the number off",
      blocked: "Try to pay the number that is off",
    },
    actions: {
      /** It leads to Pay, where they play the payer. */
      receive: "Send {{money}} to your number",
      move: "Change wallet",
      again: "Send both payments",
      unlink: "Turn it off",
      blocked: "Try to pay it",
    },
    /** What turning it off means, before the button for it. */
    unlinkHint: "Nobody can pay you on it after that.",
    /** Two payments after a change of wallets. The first one was approved before it. */
    afterMove: {
      lead: "Before you changed wallets, our test wallet approved a payment to the old one. It goes out only now. Your number has moved since, so the payment should be stopped. A new payment to your number should arrive.",
      /** In its place, once the first one has been stopped. */
      why: "You had moved your number, so the Stellar network stopped the first one. Without Mergen, that money would be in your old wallet now.",
      old: "{{money}} for your old wallet",
      fresh: "{{money}} for your number",
      waiting: { old: "Approved before the change", fresh: "A new payment" },
      sending: "Sending…",
      stopped: "Stopped, as it should be. The payer keeps the money.",
      arrived: "It is in your new wallet.",
      failed: "That did not work. Try again.",
      /** When there is no payment from before the change: only a new one, with its own title. */
      onlyNewTitle: "Get paid in the new wallet",
      onlyNew:
        "Our test wallet pays your number once more. Nobody has to be told about the change.",
      sendNew: "Receive {{money}} in the new wallet",
    },
    /** On a phone the card shows one step at a time. */
    next: "Next step",
    /** With the number off, while a step was skipped. */
    rest: "Get a new number for the rest.",
    done: "All six steps are done.",
    again: "Repeat the steps",
    hide: "Hide",
  },

  pay: {
    title: "Pay",
    to: "To",
    placeholder: "Phone number",
    prefilled: { sample: "A sample number to try", own: "Your own number" },
    change: "Change",
    changeNumber: "Change the number",
    looking: "Checking…",
    invalid: "This does not look like a phone number.",
    check: {
      short: "Keep typing.",
      long: "Too many digits for {{country}}.",
      wrong: "This is not a phone number in {{country}}.",
      noCountry: "No country uses this code.",
    },
    lookup: {
      none: "Nobody has linked this number.",
      expired: "This number’s link has ended.",
      conflict: "This number cannot be paid right now.",
      rateLimited: "Too many tries. Try again in {{remaining}}.",
      unavailable: "Could not check this number.",
    },
    familiar: {
      same: "The same person as last time.",
      moved: "The same person, with a new wallet.",
      "someone-else": "This number may belong to someone else now.",
    },
    /** Over the page, when the person pays their own number to see what a payer sees. */
    asPayer: "You play the payer here. The money comes from our test wallet.",
    review: "Continue",
    keypad: {
      group: "Number pad",
      backspace: "Delete last digit",
      clearShort: "Clear",
    },
    country: {
      label: "Country: {{country}}, {{code}}. Change country",
      title: "Choose a country",
      search: "Search countries",
      empty: "No country found.",
      suggested: "Suggested",
      all: "All countries",
      current: "Current country",
    },
    amount: {
      label: "Amount",
      inc: "Add 1",
      dec: "Take away 1",
      /** After somebody typed more than that. The field then has the most there can be. */
      most: "At most {{money}} in this demo.",
      about: "about {{money}}",
    },
    currency: {
      USDC: "in dollars",
      XLM: "in XLM",
      change: {
        USDC: "Paid in dollars. Change to XLM",
        XLM: "Paid in XLM. Change to dollars",
      },
    },
  },

  note: {
    add: "Add a note",
    label: "Note",
    placeholder: "What is it for?",
    helper: "Anyone can see this note. Keep private details out.",
    remove: "Remove note",
    left: "{{left}} left",
    full: "No room left",
  },

  source: {
    from: "From:",
    title: "Pay from",
    test: "Our test wallet",
    testHint: "Free test money. Nothing to set up.",
    passkeyHint: "The wallet you made here.",
    own: "A wallet I already have",
    ownHint: "A Stellar wallet in this browser.",
    another: "Use another wallet",
    footnote: "All of them use the test network. No real money moves.",
    walletsTitle: "Choose your wallet",
    looking: "Looking for wallets in this browser…",
    approveNote: {
      pay: "You approve each payment in your wallet.",
      link: "Set it to the test network first. You approve the link in your wallet.",
      move: "Set it to the test network first. You approve the move in your wallet.",
    },
    formerly: "Formerly Freighter",
    noneTitle: "No wallet found",
    none: "No wallet that works with Mergen was found in this browser.",
    noneNext: {
      pay: "You can pay from our test wallet instead.",
      link: "You can make one here instead.",
      move: "You can move to a wallet made here instead.",
    },
    searchFailed: "Could not look for wallets right now.",
    useOurs: { pay: "Use our test wallet", link: "Make one here", move: "Back" },
    lookAgain: "Look again",
    back: "Back",
    asking: {
      title: "Waiting for {{wallet}}",
      pay: "Allow Mergen in {{wallet}} to pay from it.",
      link: "Allow Mergen in {{wallet}} to link a number to it.",
      move: "Allow Mergen in {{wallet}} to move your number to it.",
      cancel: "Cancel",
    },
    askFailed: {
      title: "Not connected",
      cancelled: "You said no in {{wallet}}. Nothing changed.",
      no_answer: "{{wallet}} did not answer. Open it, then try again.",
      failed: "{{wallet}} could not connect. Try again.",
      retry: "Try again",
    },
  },

  activity: {
    title: "Activity",
    received: "Received {{money}}",
    sent: "Sent {{money}} to {{number}}",
    unconfirmed: "Could not confirm {{money}} to {{number}}",
    linked: "Linked {{number}}",
    kept: "Linked {{number}} for longer",
    moved: "Moved {{number}} to another wallet",
    /** The first of the two payments after a change of wallets. */
    refused: "A payment of {{money}} to your old wallet was stopped",
    unlinked: "Turned off {{number}}",
    stopped: "Stopped the monthly payment of {{money}}",
    viewLabel: "View on Stellar: {{what}}, {{when}}",
    empty: {
      title: "Nothing here yet.",
      body: "Money you send or receive and numbers you link show up here.",
      /** A wallet of this device that is not open yet: with the button of "Welcome back". */
      locked: "Open your wallet to go on.",
    },
    footnote: "This list clears when you close the page. The payments stay on Stellar.",
  },

  orders: {
    title: "Every month",
    to: "{{money}} to {{number}}",
    toSomeone: "{{money}} to the person with these pictures",
    next: "Next: {{date}}",
    due: "Due since {{date}}",
    left: "{{left}} to go",
    stop: "Stop",
    stopping: "Stopping…",
    /** The wallet was not opened, or Stellar did not answer. */
    notStopped: "It may still go on. Try again.",
    note: "Each goes out within a day of its date, if the number is linked. It follows the person to a new wallet.",
    /** What stands in the way of the next one, or will. Said on the receipt and in the list. */
    outlook: {
      goes: "It goes out within a day, if your wallet has enough money.",
      endsBefore:
        "The link of this number ends on {{date}}, before this payment goes out. They can keep it longer in Mergen, as often as they need.",
      /** It ends within the day that a payment may take to go out. */
      mayEnd:
        "The link of this number ends on {{date}}, maybe before this payment goes out. They can keep it longer in Mergen.",
      ended: "The link of this number has ended. This payment goes out only if they link it again.",
      waits:
        "The link of this number has ended. The payment waits until they link it again, but not past {{date}}.",
      noMoney:
        "Your wallet does not have enough money for this payment. It waits until there is enough, but not past {{date}}.",
      off: "This number is off, so nothing goes out.",
      someoneElse: "This number may be somebody else’s now, so nothing goes out.",
      over: "This has ended. Nothing more goes out.",
    },
  },

  tray: {
    close: "Close",
    confirm: {
      title: "Send {{money}} to {{number}}",
      first: "First time? Ask them for their three pictures.",
      isNew: "This number was linked {{ago}}. Ask them which three pictures they see.",
      mine: "Whoever pays you with Mergen sees these three, and can ask if they are yours.",
      moved: "They moved their number to a new wallet {{ago}}. Their old wallet approved it.",
      changedTitle: "This number may have a new owner",
      changed:
        "The pictures are not the ones from last time. Ask the person you want to pay for theirs.",
      sure: "The pictures match",
      dont: "Don’t send",
      rate: "That is {{money}} right now. If the rate jumps, nothing is sent.",
      hold: "Hold to send",
      holding: "Keep holding…",
      holdDescription: "Press and hold to send {{money}}",
      passkey: "Send with {{method}}",
      cancel: "Cancel",
      fromTest: "From our test wallet.",
      fromPasskey: "From your wallet.",
      fromOwn: "From your wallet, {{wallet}}.",
    },
    sending: {
      title: "Sending…",
      body: "Sending {{money}} to {{number}}.",
      approveTitle: "Waiting for your wallet",
      approve: "Approve the payment in your wallet.",
      approvePasskey: "Confirm with {{method}}.",
      stop: "Cancel",
    },
    receipt: {
      title: "Sent",
      sent: "{{money}} to {{number}}",
      /** After a payment to the person's own number. */
      own: "It was sent to your number and landed in your wallet.",
      view: "View on Stellar",
      done: "Done",
      repeat: "Repeat every month",
      /** Under that button, before anybody presses it. */
      repeatHint:
        "Every 30 days, up to {{times}} more times. The next one is on {{date}}. You can stop it whenever you want.",
      /** For somebody who pays from the test wallet. */
      repeatFrom: "A wallet that opens with {{method}} can repeat a payment every month.",
      repeating: "Setting it up…",
      repeats: "It repeats every 30 days, up to {{times}} more times. You can stop it in Activity.",
      repeatsNext:
        "The next one is due on {{date}}. It goes out by the day after, if the number is linked then.",
      repeatFailed: "That did not work. Look in Activity before you try again.",
    },
    failed: {
      title: "Not sent",
      body: "The payment did not go through. Nothing was sent.",
      reasons: {
        cancelled: "You did not approve it. Nothing was sent.",
        stopped: "You stopped before your wallet answered. Nothing was sent.",
        wrong_network:
          "Your wallet is on a different network. Switch it to the test network, then try again. Nothing was sent.",
        other_account:
          "Your wallet answered with a different account. Switch back, then try again. Nothing was sent.",
        no_funds: "Your wallet has no test money yet. Nothing was sent.",
        not_enough: "Your wallet does not have enough test money. Nothing was sent.",
        no_answer: "Your wallet did not answer. Open it, then try again. Nothing was sent.",
        changed: "Your wallet sent back a different payment. Nothing was sent.",
        wallet_failed: "Your wallet could not approve the payment. Nothing was sent.",
        no_line: "This person cannot receive dollars yet. Nothing was sent.",
        no_dollars: "Our test wallet has no test dollars right now. Nothing was sent.",
        rate_moved: "The rate of XLM just moved. Nothing was sent.",
      },
      useTest: "Pay from our test wallet",
      useXlm: "Send XLM instead",
      unknownTitle: "Not sure it went through",
      unknown: "We could not confirm this payment. Check before you try again.",
      retry: "Try again",
    },
    outcome: {
      none: {
        title: "Not linked",
        body: "Nobody has linked this number. Nothing was sent.",
        afterOffTitle: "Nothing was sent",
        afterOff: "You turned this number off, so it leads to no wallet now.",
        action: "Done",
      },
      expired: {
        title: "Link ended",
        body: "This number’s link has ended. Nothing was sent.",
        action: "Pay a different number",
      },
      moved: {
        title: "New wallet",
        body: "The wallet behind this number changed since you checked it. Nothing was sent.",
        action: "Check it again",
      },
      conflict: {
        title: "Cannot pay this number",
        body: "This number cannot be paid right now. Nothing was sent.",
        action: "Pay a different number",
      },
      rateLimited: {
        title: "Too many tries",
        body: "Try again in {{remaining}}. Nothing was sent.",
        action: "Try again",
      },
      unavailable: {
        title: "Could not check",
        body: "We could not check this number. Nothing was sent.",
        action: "Try again",
      },
    },
  },

  command: {
    title: "Commands",
    placeholder: "Type a command…",
    empty: "No matches.",
    groups: {
      actions: "Actions",
      help: "Help",
      appearance: "Appearance",
    },
    actions: {
      start: "Get a number",
      paySample: "Pay the sample number",
      payMine: "Pay my number",
      guide: "Show the guide",
      startOver: "Start over",
      activity: "See my activity",
      howItWorks: "How it works",
      privacy: "Privacy",
      themeSystem: "Match my device",
      themeLight: "Light look",
      themeDark: "Dark look",
    },
  },

  time: {
    justNow: "just now",
    remainingSeconds: "{{minutes}}:{{seconds}}",
  },
} as const;
