/**
 * All app copy for Mergen. English only: there is no other language and no
 * language switch.
 *
 * Rules (checked by the word scan in src/i18n/*.test.ts and by the e2e):
 * - Plain words for an ordinary person. No technical words at all: the full
 *   list lives in the art direction and the word scan.
 * - Short sentences, sentence case, no exclamation marks.
 * - Every result says what happened, says "Nothing was sent." where true, and
 *   offers one next step.
 * - Honesty in plain words: "About this demo" in the menu says this is a demo
 *   with test money, and where the number link is kept in this build: on the
 *   Stellar test network (body), or by the demo service on this computer
 *   (bodyLocal). See lib/link-store.ts.
 *
 * Numbers, amounts and times come in through {{name}} interpolation.
 */
export const en = {
  shell: {
    wordmark: "Mergen",
    home: "Mergen home",
    theme: {
      toLight: "Switch to the light look",
      toDark: "Switch to the dark look",
    },
    about: {
      title: "About this demo",
      body: "This is a demo. It uses test money, not real money, and made-up demo numbers. Your link is saved on the Stellar test network and ends by itself after 24 hours.",
      bodyLocal:
        "This is a demo. It uses test money, not real money, and made-up demo numbers. Your link is kept by the Mergen demo service on this computer for 24 hours. It is not saved on Stellar.",
      close: "Got it",
    },
    stillLinked: {
      title: "Your number is still linked",
      body: "If you start over, you can’t unlink it here any more. It ends by itself after 24 hours.",
      unlink: "Unlink it first",
      anyway: "Start over anyway",
    },
    tabs: {
      label: "Mergen",
      mine: "My number",
      pay: "Pay",
    },
    menu: {
      label: "More",
      howItWorks: "How it works",
      privacy: "Privacy",
      about: "About this demo",
      startOver: "Start over",
    },
  },

  trail: {
    title: "Try it · {{current}} of {{total}}",
    step1: "Get a number",
    step2: "Get paid",
    step3: "Unlink it",
    step4: "Try paying again",
    hints: {
      step1: "Tap “Get a demo number”.",
      step2: "Tap “Pay it from our test wallet”.",
      step3: "Slide to unlink your number.",
      step4: "Pay the same number again.",
    },
    done: "All done. That is the whole idea.",
    hide: "Hide",
    restart: "Start again",
  },

  mine: {
    title: "My number",
    take: "Get a demo number",
    own: "Use my own wallet",
    helper: "Demo numbers are made up and last 24 hours.",
  },

  claiming: {
    wallet: "Creating your demo wallet…",
    money: "Adding test money…",
    linking: "Linking your number…",
    approve: "Approve it in {{wallet}}…",
    stop: "Cancel",
    back: "Back",
    errors: {
      money: "The test money did not arrive. Nothing was linked.",
      pool_exhausted: "Every demo number is taken right now. Try again later.",
      rate_limited: "Too many tries from here. Wait {{remaining}}.",
      bad_signature: "Something went wrong. Nothing was linked.",
      unavailable: "The demo service did not answer. Nothing was linked.",
      unconfirmed: "The connection dropped. We could not check if it worked.",
      no_money: "The test money did not arrive. Nothing was linked.",
      low_funds: "Your wallet does not have enough test money. Nothing was linked.",
      stopped: "You stopped before your wallet answered. Nothing was linked.",
      cancelled: "You said no in your wallet. Nothing was linked.",
      no_answer: "Your wallet did not answer. Open it, then try again. Nothing was linked.",
      wrong_network:
        "Your wallet is on a different network. Switch it to the test network, then try again. Nothing was linked.",
      other_account:
        "Your wallet answered with a different account. Switch back, then try again. Nothing was linked.",
      changed: "Your wallet sent back something else. Nothing was linked.",
      wallet_failed: "Your wallet could not approve the link. Nothing was linked.",
    },
    retry: "Try again",
  },

  getPaid: {
    wallet: "Your demo wallet",
    linkLabel: "This number is linked to your demo wallet",
    ownLinkLabel: "This number is linked to your own wallet, {{wallet}}",
    anyone: "Anyone with Mergen can now pay this number.",
    payWithTest: "Pay it from our test wallet",
    receivedTitle: "Received",
    noPayments: "Nothing yet.",
    amount: "+{{money}}",
    arrivedToast: "{{money}} arrived",
    offline: "Can’t check for payments right now.",
    expires: "Expires in {{hours}} hours",
    expiresHour: "Expires in 1 hour",
    expiresMinutes: "Expires in {{minutes}} min",
  },

  revoke: {
    slide: "Slide to unlink",
    revoking: "Unlinking…",
    approve: "Approve it in {{wallet}}…",
    stop: "Cancel",
    errors: {
      failed: "Unlinking did not work. Your number is still linked. Try again.",
      unknown: "The connection dropped. Your number may still be linked. Try again.",
      stopped: "You stopped before your wallet answered. Your number is still linked.",
      cancelled: "You said no in your wallet. Your number is still linked.",
      no_answer:
        "Your wallet did not answer. Open it, then try again. Your number is still linked.",
      wrong_network:
        "Your wallet is on a different network. Switch it to the test network, then try again.",
      other_account: "Your wallet answered with a different account. Switch back, then try again.",
      changed: "Your wallet sent back something else. Your number is still linked.",
      wallet_failed: "Your wallet could not approve it. Your number is still linked.",
    },
    keyboardTitle: "Unlink this number?",
    keyboardBody: "It will stop leading to your wallet. Money already sent stays sent.",
    confirm: "Unlink",
    cancel: "Cancel",
  },

  revoked: {
    title: "Unlinked. This number no longer leads to your wallet.",
    checking: "Checking…",
    checked: "Checked just now",
    stillFound: "It still shows as linked. Try again in a moment.",
    couldNotCheck: "Couldn’t check right now.",
    payAgain: "Try paying it again",
  },

  pay: {
    title: "Pay",
    to: "To",
    placeholder: "Phone number",
    prefilled: "A sample number to try",
    looking: "Checking…",
    linked: "Linked to a wallet",
    invalid: "This does not look like a phone number.",
    check: {
      short: "Keep typing.",
      long: "Too many digits for {{country}}.",
      wrong: "This is not a phone number in {{country}}.",
      noCountry: "No country uses this code.",
    },
    lookup: {
      none: "No one has linked this number.",
      expired: "This number’s link has expired.",
      conflict: "This number can’t be paid right now.",
      rateLimited: "Too many tries. Try again in {{remaining}}.",
      unavailable: "Couldn’t check this number. Try again.",
    },
    review: "Review",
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
    },
    currency: {
      USDC: "Dollars",
      XLM: "XLM",
      change: {
        USDC: "Paying in dollars. Change to XLM",
        XLM: "Paying in XLM. Change to dollars",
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
    own: "My own wallet",
    ownHint: "A Stellar wallet you use in this browser.",
    another: "Use another wallet",
    footnote: "Both use the test network. No real money moves.",
    walletsTitle: "Choose your wallet",
    looking: "Looking for wallets in this browser…",
    approveNote: {
      pay: "You approve each payment in your wallet.",
      link: "Set it to the test network first. You approve the link in your wallet.",
    },
    formerly: "Formerly Freighter",
    noneTitle: "No wallet found",
    none: "No wallet that works with Mergen was found in this browser.",
    noneNext: {
      pay: "You can pay from our test wallet instead.",
      link: "You can try it with a demo wallet instead.",
    },
    searchFailed: "Couldn’t look for wallets right now.",
    useOurs: { pay: "Use our test wallet", link: "Use a demo wallet" },
    lookAgain: "Look again",
    back: "Back",
    asking: {
      title: "Waiting for {{wallet}}",
      pay: "Allow Mergen in {{wallet}} to pay from it.",
      link: "Allow Mergen in {{wallet}} to link a number to it.",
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
    unconfirmed: "Couldn’t confirm {{money}} to {{number}}",
    linked: "Linked {{number}}",
    unlinked: "Unlinked {{number}}",
    viewLabel: "View on Stellar: {{what}}, {{when}}",
    empty: {
      title: "Nothing here yet.",
      body: "Money you send or receive and numbers you link show up here.",
    },
    footnote: "This list lives in this page only. It clears when you close the page.",
  },

  tray: {
    close: "Close",
    confirm: {
      title: "Send {{money}} to {{number}}",
      isNew: "This number was linked {{ago}}. Make sure it is the right person.",
      hold: "Hold to send",
      holding: "Keep holding…",
      holdDescription: "Press and hold to send {{money}}",
      cancel: "Cancel",
      fromTest: "From our test wallet.",
      fromOwn: "From your wallet, {{wallet}}.",
    },
    sending: {
      title: "Sending…",
      body: "Sending {{money}} to {{number}}.",
      approveTitle: "Waiting for your wallet",
      approve: "Approve the payment in your wallet.",
      stop: "Cancel",
    },
    receipt: {
      title: "Sent",
      sent: "{{money}} to {{number}}",
      view: "View on Stellar",
      done: "Done",
    },
    failed: {
      title: "Not sent",
      body: "The payment did not go through. Nothing was sent.",
      reasons: {
        cancelled: "You cancelled in your wallet. Nothing was sent.",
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
        no_line: "This person can’t receive dollars yet. Nothing was sent.",
        no_dollars: "Our test wallet has no test dollars right now. Nothing was sent.",
      },
      useTest: "Pay from our test wallet",
      useXlm: "Send XLM instead",
      unknownTitle: "Not sure it went through",
      unknown: "We couldn’t confirm this payment. Check before you try again.",
      retry: "Try again",
    },
    outcome: {
      none: {
        title: "Not linked",
        body: "No one has linked this number. Nothing was sent.",
        afterRevokeTitle: "Nothing was sent",
        afterRevoke: "You unlinked this number, so it leads to no wallet now.",
        action: "Done",
      },
      expired: {
        title: "Link expired",
        body: "This number’s link has expired. Nothing was sent.",
        action: "Pay a different number",
      },
      moved: {
        title: "Number changed",
        body: "This number was linked again since you checked it. Nothing was sent.",
        action: "Check it again",
      },
      conflict: {
        title: "Can’t pay this number",
        body: "This number can’t be paid right now. Nothing was sent.",
        action: "Pay a different number",
      },
      rateLimited: {
        title: "Too many tries",
        body: "Try again in {{remaining}}. Nothing was sent.",
        action: "Try again",
      },
      unavailable: {
        title: "Couldn’t check",
        body: "We couldn’t check this number. Nothing was sent.",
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
      take: "Get a demo number",
      paySample: "Pay the sample number",
      payMine: "Pay my number",
      revoke: "Unlink my number",
      showTrail: "Show the guide",
      restartTrail: "Start the guide again",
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

export type Copy = typeof en;
