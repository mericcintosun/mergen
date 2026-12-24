/**
 * Somebody links their own phone number, on Stellar's test network. The number is a made-up one
 * from the United States (+1 212 555 01xx), which the app treats like any real number.
 *
 * In the sandbox the window is a pretend Telegram, which is a page of the app itself, and the
 * sandbox's contract takes what it signs. Everything else is real: the page makes the proof
 * itself, Stellar checks it, and another wallet pays the number afterwards.
 */
import { lookupPublicKeyFromHex } from "@mergenpay/core";
import { resolvePhone } from "@mergenpay/sdk";
import { pretendLogin } from "@mergenpay/telegram-proof/pretend";
import { expect, test, type Page } from "@playwright/test";
import demo from "../../../contracts/deployments/demo.json" with { type: "json" };
import sandbox from "../../../contracts/deployments/sandbox.json" with { type: "json" };
import {
  checkScreen,
  expectOff,
  expectPlainWords,
  holdToSend,
  keyboardOff,
  mentions,
  numberOn,
  picturesOn,
  stored,
  tab,
  withFingerprint,
} from "./kit";

/** A deployment is for everybody: it goes by the real Telegram. */
const isPublic = Boolean(process.env.E2E_BASE_URL);

const OWN = /^\+121255501\d\d$/;
const CONFIRMED = "Telegram has confirmed this number.";
/** The large files of the prover, by their names in development and in the finished site. */
const PROVER_FILES = /\/(barretenberg\.wasm|acvm_js_bg\.wasm|bn254_g1)[^/]*$/;

/** One that nobody has linked. A test that was stopped half way keeps its number for 30 days. */
async function freeNumber(baseURL: string): Promise<string> {
  const { rpcUrl, directory: contractId, attester, telegram } = sandbox;
  for (let attempt = 0; attempt < 20; attempt++) {
    const number = `+121255501${String(Math.floor(Math.random() * 100)).padStart(2, "0")}`;
    const { status } = await resolvePhone(number, {
      directory: { rpcUrl, contractId, attester, telegram: { ...telegram, insteadOf: attester } },
      attesterUrl: `${baseURL}/svc/attester`,
      pepperUrl: `${baseURL}/svc/pepper`,
      lookupKey: lookupPublicKeyFromHex(sandbox.lookupPublicKey, sandbox.lookupKeyVersion),
    });
    if (status === "none" || status === "expired") return number;
  }
  throw new Error("No free number was found.");
}

const askTelegram = (page: Page) => page.getByRole("button", { name: "Continue with Telegram" });

/** Chooses "my own number" and waits until Telegram can be asked. */
async function chooseOwn(page: Page): Promise<void> {
  await page.goto("/app");
  await page.getByRole("button", { name: "Use my own phone number" }).click();
  await expect(askTelegram(page)).toBeVisible({ timeout: 60_000 });
}

async function openTelegram(page: Page): Promise<Page> {
  const [popup] = await Promise.all([page.waitForEvent("popup"), askTelegram(page).click()]);
  return popup;
}

/** Says yes in the window of the pretend Telegram. It hands over its answer and closes. */
async function share(telegram: Page, number: string): Promise<void> {
  await expect(telegram.getByRole("heading", { name: "Pretend Telegram" })).toBeVisible();
  await telegram.getByRole("textbox", { name: "Phone number" }).fill(number);
  await telegram.getByRole("button", { name: "Share this number" }).click();
}

/** Everything a request says, also what is packed as base64 inside it, as Stellar's calls are. */
function saidBy(url: string, body: Buffer | null): string {
  const text = `${decodeURIComponent(url)}\n${body?.toString("latin1") ?? ""}`;
  const packed = [...text.matchAll(/[A-Za-z0-9+/_-]{16,}={0,2}/g)];
  return [text, ...packed.map(([part]) => Buffer.from(part, "base64").toString("latin1"))].join(
    "\n",
  );
}

test.describe("a number of one's own", () => {
  test.skip(isPublic, "The public site takes no answers of a pretend Telegram.");

  test("is linked with Telegram, is paid, is there again on the next visit, and is kept", async ({
    page,
    context,
    baseURL,
  }) => {
    const number = await freeNumber(baseURL!);
    const sent: string[] = [];
    context.on("request", (r) => sent.push(saidBy(r.url(), r.postDataBuffer())));
    const said: string[] = [];
    page.on("console", (m) => said.push(m.text()));
    page.on("pageerror", (e) => said.push(e.message));
    const main = page.locator("main");
    const dialog = page.getByRole("dialog");

    // 1. A wallet, and Telegram's window, straight from the press.
    await withFingerprint(page);
    await chooseOwn(page);
    await checkScreen(page, "before Telegram");
    const answer = page.evaluate(
      () =>
        new Promise<string>((resolve) =>
          window.addEventListener("message", ({ data }) => resolve(String(data)), { once: true }),
        ),
    );
    await share(await openTelegram(page), number);

    // 2. The device checks the answer, and says so while it does.
    await expect(page.getByText("Your device is checking Telegram’s answer…")).toBeVisible();
    await expect(page.getByRole("timer")).toBeVisible();
    await expectPlainWords(page, "while the device checks");

    // 3. The number is linked for a month, and the card says whose word that is.
    expect(await numberOn(page, OWN)).toBe(number);
    await expect(main.getByText(CONFIRMED)).toBeVisible();
    const ends = main.getByText(
      /^Ends in (29|30) days\. To keep it longer, say yes in Telegram again\.$/,
    );
    await expect(ends).toBeVisible();
    await expect(page.getByText("In your wallet")).toBeVisible({ timeout: 30_000 });
    await checkScreen(page, "the own number at work");
    const pictures = await picturesOn(main);

    // 4. Our test wallet pays it, by the number alone.
    await page.getByRole("button", { name: "Receive $1 from our test wallet" }).click();
    await expect(main.getByText("Their three pictures")).toBeVisible({ timeout: 30_000 });
    expect(await picturesOn(main)).toBe(pictures);
    await expect(main.getByText(CONFIRMED)).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(dialog.getByText(CONFIRMED)).toBeVisible();
    await checkScreen(page, "confirm a payment to the own number");
    await holdToSend(page);
    await expect(dialog.getByRole("heading", { name: "Sent", exact: true })).toBeVisible({
      timeout: 90_000,
    });
    await dialog.getByRole("button", { name: "Done" }).click();
    await tab(page, "My number").click();
    await expect(main.getByText(/^\+\$1$/)).toBeVisible({ timeout: 90_000 });
    // Kept in the browser: a sealed note, and nothing that somebody can read.
    await expect.poll(async () => (await stored(page)).includes("sealed")).toBe(true);
    const claims = (JSON.parse(await answer) as { result: string }).result.split(".")[1]!;
    const kept = await stored(page);

    // 5. The page is closed and opened again: the number is still there.
    await page.goto("about:blank");
    await page.goto("/app");
    await page.getByRole("button", { name: "Open my wallet" }).click();
    expect(await numberOn(page, OWN)).toBe(number);
    await expect(main.getByText(CONFIRMED)).toBeVisible();
    expect(await picturesOn(main)).toBe(pictures);

    // 6. Kept for longer: Telegram opens straight from the press again. The answer has to be
    // about this number, so one about another number changes nothing.
    const other = `${number.slice(0, -2)}${String((Number(number.slice(-2)) + 1) % 100).padStart(2, "0")}`;
    const keep = page.getByRole("button", { name: "Keep it longer" });
    const askAgain = async () => (await Promise.all([page.waitForEvent("popup"), keep.click()]))[0];
    await (await askAgain()).close();
    await expect(keep).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await share(await askAgain(), other);
    await expect(page.getByRole("alert")).toHaveText(
      /^Telegram answered with a different number\./,
    );
    await checkScreen(page, "another number at Telegram");
    await share(await askAgain(), number);
    await expect(page.getByText("Your device is checking Telegram’s answer…")).toBeVisible();
    await expect(page.getByText(/^Done\. Your number stays linked until \w+ \d+\.$/)).toBeVisible({
      timeout: 120_000,
    });
    await expect(ends).toBeVisible();
    expect(await numberOn(page, OWN)).toBe(number);
    expect(await picturesOn(main)).toBe(pictures);
    await checkScreen(page, "the own number, kept for longer");

    // 7. Turned off, it is off for everybody.
    await keyboardOff(page);
    await expectOff(page);
    await expect(page.getByTestId("off-check")).toHaveText("Checked just now", { timeout: 30_000 });

    // 8. Neither the numbers nor Telegram's answer have gone anywhere, or were kept.
    expect(claims.length).toBeGreaterThan(100);
    expect(sent.length).toBeGreaterThan(20);
    for (const text of [...sent, said.join("\n"), kept, await stored(page), page.url()]) {
      expect(mentions(text, number), "the number").toBe(false);
      expect(mentions(text, other), "the other number").toBe(false);
      expect(text.includes(claims), "Telegram's answer").toBe(false);
    }
  });

  test("keeps the next press in view on a small window, and says to press it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await withFingerprint(page);
    await chooseOwn(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(askTelegram(page)).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByText(/^Press the button below, then say yes in Telegram\./),
    ).toBeVisible();
  });

  test("needs one more press where the wallet asks every time", async ({ page, baseURL }) => {
    const number = await freeNumber(baseURL!);
    await withFingerprint(page, { secret: false });
    await chooseOwn(page);
    await share(await openTelegram(page), number);
    const link = page.getByRole("button", { name: /^Link with / });
    await expect(link).toBeVisible({ timeout: 120_000 });
    await checkScreen(page, "before the wallet is asked");
    await link.click();
    expect(await numberOn(page, OWN)).toBe(number);
    await keyboardOff(page);
    await expectOff(page);
  });

  test("can be left out when Telegram's window was closed, or somebody said no", async ({
    page,
  }) => {
    await withFingerprint(page);
    await chooseOwn(page);
    await (await openTelegram(page)).close();
    // Somebody who closed the window knows that they did. It opens again.
    await expect(askTelegram(page)).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await (await openTelegram(page)).getByRole("button", { name: "Do not share" }).click();
    await expect(page.getByRole("alert")).toHaveText(/^Telegram did not share your number\./);
    await page.getByRole("button", { name: "Use a made-up number instead" }).click();
    await numberOn(page);
    await expect(page.getByText(CONFIRMED)).toHaveCount(0);
  });

  test("is linked through a link where the browser opens no window for the page", async ({
    page,
    baseURL,
  }) => {
    const number = await freeNumber(baseURL!);
    // What a page blocker does to a site: its own function stands where the browser's was. It
    // opens nothing and gives nothing, whatever the browser's own settings say.
    await page.addInitScript(() => {
      window.open = () => null;
    });
    await withFingerprint(page);
    await chooseOwn(page);
    await askTelegram(page).click();
    await expect(page.getByRole("alert")).toHaveText(
      /^Your browser did not open Telegram’s window\./,
    );
    // The link stands where the button was, and whoever uses a keyboard is on it.
    const link = page.getByRole("link", { name: "Open Telegram in a new tab" });
    await expect(link).toBeFocused();
    await expect(askTelegram(page)).toHaveCount(0);
    await checkScreen(page, "Telegram behind a link");

    // The browser follows the link by itself, and the page behind it answers this one. A no
    // comes back the same way, and the link is there for another try.
    const follow = async () => (await Promise.all([page.waitForEvent("popup"), link.click()]))[0];
    await (await follow()).getByRole("button", { name: "Do not share" }).click();
    await expect(page.getByRole("alert")).toHaveText(/^Telegram did not share your number\./);
    await checkScreen(page, "Telegram said no behind a link");

    await share(await follow(), number);
    await expect(page.getByText("Your device is checking Telegram’s answer…")).toBeVisible();
    expect(await numberOn(page, OWN)).toBe(number);
    await expect(page.locator("main").getByText(CONFIRMED)).toBeVisible();
    await keyboardOff(page);
    await expectOff(page);
  });

  test("is not linked by a device that cannot finish the check, which says what helps", async ({
    page,
    context,
    baseURL,
  }) => {
    const number = await freeNumber(baseURL!);
    await context.route(PROVER_FILES, (route) => route.abort());
    await withFingerprint(page);
    await chooseOwn(page);
    await share(await openTelegram(page), number);
    await expect(page.getByRole("alert")).toHaveText(/^This device could not finish the check\./, {
      timeout: 60_000,
    });
    await checkScreen(page, "the check did not work");
    // An answer counts for one try: it starts with Telegram again.
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(askTelegram(page)).toBeVisible({ timeout: 60_000 });
  });
});

test("the public site asks Telegram itself, and takes nobody else's word", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(!isPublic, "The sandbox has a pretend Telegram of its own.");
  // A window at Telegram's address, with an answer that Telegram has not signed.
  await context.route("https://oauth.telegram.org/**", async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    expect(Object.fromEntries(asked)).toEqual({
      response_type: "post_message",
      client_id: demo.telegram.app,
      redirect_uri: `${new URL(baseURL!).origin}/app`,
      scope: "openid phone",
      nonce: expect.stringMatching(/^[0-9a-f]{64}$/),
      lang: "en",
    });
    const result = await pretendLogin({
      number: "+12125550100",
      nonce: asked.get("nonce")!,
      app: demo.telegram.app,
    });
    const message = JSON.stringify(JSON.stringify({ event: "auth_result", result }));
    await route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>opener.postMessage(${message}, "*"); close();</script>`,
    });
  });
  await withFingerprint(page);
  await chooseOwn(page);
  await openTelegram(page);
  await expect(page.getByRole("alert")).toHaveText(/^Telegram did not confirm the number,/, {
    timeout: 60_000,
  });
  const pretend = await page.request.get(new URL("/pretend-telegram", baseURL!).href);
  expect(await pretend.text()).not.toMatch(/pretend[- ]telegram/i);
});
