/**
 * Everything a screen can ask for, in the words of the person who presses the button. An
 * action puts an event into the state and, where something has to happen outside, starts the
 * effect that does it.
 */
import type { Effects } from "./effects";
import {
  MAX_AMOUNT,
  MIN_AMOUNT,
  type GuideStep,
  type Login,
  type NumberSource,
  type ProofRequest,
  type Tab,
} from "./machine";
import type { Currency } from "./money";
import { parsePasted, type CountryCode } from "./phone";
import type { MergenStore } from "./store";
import type { Wallet, WalletKind, WalletOption } from "./wallets/types";

export function createActions({ dispatch, getState }: MergenStore, effects: Effects) {
  const start = (how: WalletKind, source?: NumberSource, wallet?: Wallet) => {
    dispatch({ type: "SETUP_STARTED", how, source, wallet });
    void effects.setUp();
  };
  const move = (how: WalletKind, to: Wallet | null) => {
    dispatch({ type: "MOVE_REQUESTED", to });
    void effects.move(how);
  };
  return {
    /** Makes the test wallets ahead of time. Says nothing when it does not work. */
    prepareWallets: () => void effects.ensureGuestKeys(),

    /* ----- my number */
    /** A wallet, a number and the link between them, with one press. */
    start,
    /** The same with a wallet the person already has. It is asked for access first. */
    startWithOwnWallet: (option: WalletOption) => {
      void effects.connectWallet(option, "link").then((wallet) => {
        if (wallet) start("own", "demo", { kind: "own", ...wallet });
      });
    },
    retrySetup: () => {
      dispatch({ type: "SETUP_RETRY" });
      void effects.setUp();
    },
    leaveSetup: () => dispatch({ type: "SETUP_LEFT" }),
    /** Which login the person wants, when the screen has to put it in front of the other. */
    chooseLogin: (login: Login) => dispatch({ type: "LOGIN_CHOSEN", login }),
    /** What that login answered, or null to go on without it. */
    answerProof: (idToken: string | null, login?: Login) => effects.answerProof(idToken, login),
    /** Opens the wallet for the last step. False when the person did not confirm it. */
    confirmLink: async (): Promise<boolean> => effects.confirmLink(),
    openWallet: () => {
      dispatch({ type: "OPEN_REQUESTED" });
      void effects.open();
    },
    /** A wallet that this device does not know of: the browser shows the passkeys it has. */
    findWallet: () => {
      dispatch({ type: "OPEN_REQUESTED", pick: true });
      void effects.open();
    },
    startWithoutSaved: () => dispatch({ type: "OPEN_SKIPPED" }),
    /** The number that leads to the wallet that is open, as the person typed it. */
    recallNumber: (e164: string) => {
      dispatch({ type: "RECALL_REQUESTED" });
      void effects.recall(e164);
    },
    /**
     * Makes the link last longer. For a person's own number it gives back what Telegram has to be
     * asked, in the same moment: a browser opens a window only from within the press.
     */
    keepNumber: (): ProofRequest | null => {
      dispatch({ type: "KEEP_REQUESTED" });
      void effects.keep();
      const { mine } = getState();
      return mine.kind === "keeping" ? mine.proof : null;
    },
    moveTo: (how: "passkey" | "test") => {
      const { passkey } = getState().wallets;
      move(how, how === "passkey" && passkey ? { kind: "passkey", ...passkey } : null);
    },
    moveToOwnWallet: (option: WalletOption) => {
      void effects.connectWallet(option, "move").then((wallet) => {
        if (wallet) move("own", { kind: "own", ...wallet });
      });
    },
    unlink: () => {
      dispatch({ type: "UNLINK_REQUESTED" });
      void effects.unlink();
    },
    /** Stops waiting: for a wallet that was asked to approve a change, or for the proof. */
    stopChange: () => effects.stopChange(),
    /** Back to the first screen with a fresh state. */
    startOver: () => dispatch({ type: "START_OVER" }),

    /* ----- getting around */
    changeTab: (tab: Tab) => dispatch({ type: "TAB_CHANGED", tab }),
    payOwnNumber: () => dispatch({ type: "PAY_OWN" }),
    payAgain: () => dispatch({ type: "PAY_AGAIN" }),
    paySample: () => dispatch({ type: "PAY_SAMPLE" }),

    /* ----- the number to pay */
    keypadDigit: (digit: string) => dispatch({ type: "KEYPAD_DIGIT", digit }),
    backspace: () => dispatch({ type: "KEYPAD_BACKSPACE" }),
    clear: () => dispatch({ type: "KEYPAD_CLEAR" }),
    paste: (text: string) => {
      const parsed = parsePasted(text, getState().pay.country);
      if (parsed) dispatch({ type: "ENTRY_PASTED", ...parsed });
    },
    setCountry: (country: CountryCode) => dispatch({ type: "COUNTRY_CHANGED", country }),

    /* ----- how much, in what, from where */
    setAmount: (amount: number) => dispatch({ type: "AMOUNT_CHANGED", amount }),
    incrementAmount: () =>
      dispatch({ type: "AMOUNT_CHANGED", amount: Math.min(MAX_AMOUNT, getState().pay.amount + 1) }),
    decrementAmount: () =>
      dispatch({ type: "AMOUNT_CHANGED", amount: Math.max(MIN_AMOUNT, getState().pay.amount - 1) }),
    setCurrency: (currency: Currency) => dispatch({ type: "CURRENCY_CHOSEN", currency }),
    setNote: (note: string) => dispatch({ type: "NOTE_CHANGED", note }),
    chooseSource: (source: WalletKind) => dispatch({ type: "SOURCE_CHOSEN", source }),
    findWallets: () => void effects.findWallets(),
    connectWallet: (wallet: WalletOption) => void effects.connectWallet(wallet, "pay"),
    leaveWalletAsk: () => effects.leaveWalletAsk(),

    /* ----- the payment */
    review: () => dispatch({ type: "REVIEW", now: Date.now() }),
    confirmPerson: () => dispatch({ type: "PERSON_CONFIRMED" }),
    confirmSend: () => {
      dispatch({ type: "SEND_CONFIRMED" });
      void effects.send();
    },
    retrySend: () => {
      dispatch({ type: "SEND_RETRY" });
      void effects.send();
    },
    /** Stops waiting for the person's wallet to approve. Nothing is sent. */
    stopWaiting: () => effects.stopWaiting(),
    /** After the person's wallet could not pay: the same payment from our test wallet. */
    payFromTestWallet: () => dispatch({ type: "SEND_FROM_TEST", now: Date.now() }),
    /** After dollars could not be sent: the same payment in XLM. */
    payInXlm: () => dispatch({ type: "SEND_IN_XLM" }),
    closeTray: () => dispatch({ type: "TRAY_CLOSED" }),
    /** "Done". Somebody who paid their own number goes on where the money arrives. */
    finishPayment: () => {
      dispatch({ type: "TRAY_CLOSED" });
      if (getState().pay.prefill === "own") dispatch({ type: "TAB_CHANGED", tab: "mine" });
    },
    payDifferentNumber: () => dispatch({ type: "DIFFERENT_NUMBER" }),
    retryLookup: () => dispatch({ type: "LOOKUP_RETRY" }),

    /* ----- payments that repeat */
    repeatMonthly: () => {
      dispatch({ type: "REPEAT_REQUESTED" });
      void effects.repeat();
    },
    stopOrder: (id: string) => {
      const { passkey } = getState().wallets;
      void effects.stopOrder(id, passkey ? { kind: "passkey", ...passkey } : { kind: "test" });
    },

    /* ----- the guide */
    /** The two payments after a change of wallets. */
    sendAfterMove: () => {
      dispatch({ type: "AFTER_MOVE_REQUESTED" });
      void effects.sendAfterMove();
    },
    /** This step was on the screen. Only another one comes into view by itself after it. */
    guideSeen: (step: GuideStep) => dispatch({ type: "GUIDE_SEEN", step }),
    hideGuide: () => dispatch({ type: "GUIDE_HIDDEN" }),
    showGuide: () => dispatch({ type: "GUIDE_SHOWN" }),
    restartGuide: () => dispatch({ type: "GUIDE_RESTARTED" }),
  };
}

export type MergenActions = ReturnType<typeof createActions>;
