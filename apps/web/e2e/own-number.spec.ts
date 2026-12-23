/**
 * Somebody links their own phone number, on Stellar's test network. The number is a made-up one
 * from the United States (+1 212 555 01xx), which the app treats like any real number.
 *
 * Telegram is a pretend one: its window opens as always, and this file answers in its place. The
 * contract of the sandbox takes those answers. Everything else is real: the page makes the proof
 * itself, Stellar checks it, and another wallet pays the number afterwards.
 */
import { lookupPublicKeyFromHex } from "@mergenpay/core";
import { resolvePhone } from "@mergenpay/sdk";
import { pretendLogin } from "@mergenpay/telegram-proof/pretend";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import sandbox from "../../../contracts/deployments/sandbox.json" with { type: "json" };
import {
  checkScreen,
  expectOff,
  expectPlainWords,
  holdToSend,
  keyboardOff,
  mentions,
  numberOn,
  stored,
  tab,
  withFingerprint,
} from "./kit";

test.skip(
  Boolean(process.env.E2E_BASE_URL),
  "A deployment goes by the real Telegram, and takes no answers from here.",
);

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

/**
 * Answers in place of Telegram's window, as Telegram does: the person presses, the window hands
 * its answer to the page that opened it, and closes. Gives back what was handed over.
 */
async function pretendTelegram(context: BrowserContext, number: string): Promise<string[]> {
  const answers: string[] = [];
  await context.route("https://oauth.telegram.org/**", async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const nonce = asked.get("nonce") ?? "";
    const idToken = await pretendLogin({ number, nonce, app: asked.get("client_id") ?? "" });
    answers.push(idToken);
    const message = JSON.stringify(JSON.stringify({ event: "auth_result", result: idToken }));
    const page = JSON.stringify(new URL(asked.get("redirect_uri") ?? "").origin);
    await route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>Pretend Telegram</title><button>Share my number</button>
        <script>
          document.querySelector("button").onclick = () => {
            opener.postMessage(${message}, ${page});
            close();
          };
        </script>`,
    });
  });
  return answers;
}

/** Chooses "my own number" and waits until Telegram can be asked. */
async function chooseOwn(page: Page): Promise<void> {
  await page.goto("/app");
  await page.getByRole("button", { name: "Use my own phone number" }).click();
  await expect(askTelegram(page)).toBeVisible({ timeout: 60_000 });
}

const askTelegram = (page: Page) => page.getByRole("button", { name: "Continue with Telegram" });

async function openTelegram(page: Page): Promise<Page> {
  const [popup] = await Promise.all([page.waitForEvent("popup"), askTelegram(page).click()]);
  return popup;
}

const agree = (telegram: Page) => telegram.getByRole("button", { name: "Share my number" }).click();

/** Everything a request says, also what is packed as base64 inside it, as Stellar's calls are. */
function saidBy(url: string, body: Buffer | null): string {
  const text = `${decodeURIComponent(url)}\n${body?.toString("latin1") ?? ""}`;
  const packed = [...text.matchAll(/[A-Za-z0-9+/_-]{16,}={0,2}/g)];
  return [text, ...packed.map(([part]) => Buffer.from(part, "base64").toString("latin1"))].join(
    "\n",
  );
}

test("a person links their own number with Telegram, and is paid by it", async ({
  page,
  context,
  baseURL,
}) => {
  const number = await freeNumber(baseURL!);
  const answers = await pretendTelegram(context, number);
  const sent: string[] = [];
  context.on("request", (r) => sent.push(saidBy(r.url(), r.postDataBuffer())));
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  page.on("pageerror", (e) => said.push(e.message));
  const main = page.locator("main");
  const dialog = page.getByRole("dialog");

  // 1. A wallet, and Telegram's own window, straight from the press.
  await withFingerprint(page);
  await chooseOwn(page);
  await checkScreen(page, "before Telegram");
  const telegram = await openTelegram(page);
  const address = new URL(telegram.url());
  expect(address.origin).toBe("https://oauth.telegram.org");
  expect(address.searchParams.get("scope")).toBe("openid phone");
  await agree(telegram);

  // 2. The device checks the answer, and says so while it does.
  await expect(page.getByText("Your device is checking Telegram’s answer…")).toBeVisible();
  await expect(page.getByRole("timer")).toBeVisible();
  await expectPlainWords(page, "while the device checks");

  // 3. The number is linked for a month, and the card says whose word that is.
  expect(await numberOn(page, OWN)).toBe(number);
  await expect(main.getByText(CONFIRMED)).toBeVisible();
  await expect(main.getByText(/^Ends in (29|30) days\. After that, log in/)).toBeVisible();
  await expect(page.getByText("In your wallet")).toBeVisible({ timeout: 30_000 });
  await checkScreen(page, "the own number at work");

  // 4. Our test wallet pays it, by the number alone.
  await page.getByRole("button", { name: "Receive $1 from our test wallet" }).click();
  await expect(main.getByText("Their three pictures")).toBeVisible({ timeout: 30_000 });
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

  // 5. Turned off, it is off for everybody.
  await keyboardOff(page);
  await expectOff(page);
  await expect(page.getByTestId("off-check")).toHaveText("Checked just now", { timeout: 30_000 });

  // 6. Neither the number nor Telegram's answer has gone anywhere, or was kept.
  expect(answers).toHaveLength(1);
  const claims = answers[0]!.split(".")[1]!;
  expect(sent.length).toBeGreaterThan(20);
  for (const text of [...sent, said.join("\n"), await stored(page), page.url()]) {
    expect(mentions(text, number), "the number").toBe(false);
    expect(text.includes(claims), "Telegram's answer").toBe(false);
  }
});

test("a wallet that asks every time asks once more, after the check", async ({
  page,
  context,
  baseURL,
}) => {
  const number = await freeNumber(baseURL!);
  await pretendTelegram(context, number);
  await withFingerprint(page, { secret: false });
  await chooseOwn(page);
  await agree(await openTelegram(page));
  const link = page.getByRole("button", { name: /^Link with / });
  await expect(link).toBeVisible({ timeout: 120_000 });
  await checkScreen(page, "before the wallet is asked");
  await link.click();
  expect(await numberOn(page, OWN)).toBe(number);
  await keyboardOff(page);
  await expectOff(page);
});

test("whoever closes Telegram's window can open it again, or take a made-up number", async ({
  page,
  context,
}) => {
  await pretendTelegram(context, "+12125550100");
  await withFingerprint(page);
  await chooseOwn(page);
  await (await openTelegram(page)).close();
  await expect(askTelegram(page)).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await (await openTelegram(page)).close();
  await page.getByRole("button", { name: "Use a made-up number instead" }).click();
  await numberOn(page);
  await expect(page.getByText(CONFIRMED)).toHaveCount(0);
});

test("a device that cannot finish the check says so, and what helps", async ({
  page,
  context,
  baseURL,
}) => {
  await pretendTelegram(context, await freeNumber(baseURL!));
  await context.route(PROVER_FILES, (route) => route.abort());
  await withFingerprint(page);
  await chooseOwn(page);
  await agree(await openTelegram(page));
  await expect(page.getByRole("alert")).toHaveText(/^This device could not finish the check\./, {
    timeout: 60_000,
  });
  await checkScreen(page, "the check did not work");
  // An answer counts for one try: it starts with Telegram again.
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(askTelegram(page)).toBeVisible({ timeout: 60_000 });
});
