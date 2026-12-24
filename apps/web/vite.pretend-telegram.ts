/**
 * A pretend Telegram for the sandbox. The contract of the sandbox does not go by Telegram's key,
 * but by one that everybody knows, so that anybody with a copy of this repository can link a
 * number of "their own" without an account and without a bot. This page signs with that key. It
 * opens where the public site opens Telegram's window (src/lib/deployment.ts).
 *
 * The public site is built without it, and vite.complete.ts looks once more. The contract for
 * real numbers there holds the key of the real Telegram, so what this page signs would be worth
 * nothing. Whoever wants to practise there gets a page that says what it is, and has a contract
 * of its own: vite.practice-login.ts.
 */
import type { Plugin } from "vite";
import { ownPage } from "./vite.own-page.ts";

export const pretendTelegram = (): Plugin =>
  ownPage({
    path: "/pretend-telegram",
    script: "src/pretend-telegram.ts",
    title: "Pretend Telegram",
  });
