/**
 * The words of the practice login: a page of its own that opens in a small window beside the app
 * (src/practice-login.ts). They are not part of ./index.ts. Only that page needs them, and what
 * is in there comes with the first script of the whole site.
 *
 * `first` and `last` are the ends of the practice range. They are filled in, so that the range
 * is written down in one place.
 */
export const practice = {
  title: "Practice login · Mergen",
  heading: "Practice login",
  /** The first thing on the page, set apart from the rest. */
  notTelegram: "This is not Telegram.",
  what: "It is our own page, for trying Mergen without your own number.",
  label: "A made-up number",
  range: "Only made-up numbers work here: {{first}} to {{last}}. Nobody has one of these.",
  wrong: "That number does not work here. Use one from {{first}} to {{last}}, never your own.",
  use: "Use this number",
  cancel: "Cancel",
  private: "Nothing you type here is sent to anyone.",
  /** For somebody who has not come here from the app. */
  alone: "This page opens from the app, when you only want to look around.",
  open: "Go to the app",
} as const;
