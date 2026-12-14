/**
 * The whole trail on Stellar testnet, through the app routes /app and
 * /app/pay: get a demo number, pay it from the test wallet, see the payment
 * arrive, unlink the number, and pay it again to see "Nothing was sent". The
 * payment carries a note, which has to show on
 * the confirm, on the receipt and next to the money that arrives. At the end
 * the Activity tab (/app/activity) lists what really happened, newest first.
 *
 * Along the way it checks that:
 * - the number never reaches the URL, the page title, any storage, a cookie
 *   or the console, and no secret key is logged;
 * - every screen has exactly one primary button, and every primary looks the
 *   same at rest;
 * - no word from the frontend word list appears in the visible text;
 * - on phones the arrival toast never covers the header or the tabs, it takes
 *   no press anywhere, and the guide pill never covers a button.
 * Every key here is a throwaway testnet key made by the page.
 *
 * Two short tests need no test money. One opens /app/pay directly and
 * reloads it: the route decides the first tab, so a link to Pay and a reload
 * on Pay both show Pay. The other sets the device to dark and checks that the
 * site still opens as paper, and that the command menu opens from the
 * keyboard and can change the look.
 */
import { expect, test, type Page } from "@playwright/test";

const SECRET_KEY = /S[A-Z2-7]{55}/;

/** The frontend word list (art direction, rule one). Mirrors src/i18n/copy.test.ts. */
const FORBIDDEN: [string, RegExp][] = [
  ["blockchain", /\bblock ?chains?\b/i],
  ["on-chain", /\bon[- ]?chain\b/i],
  ["ledger", /\bledgers?\b/i],
  ["hash", /\bhash(es|ed)?\b/i],
  ["transaction ID", /\btransaction ids?\b/i],
  ["contract", /\bcontracts?\b/i],
  ["Soroban", /\bsoroban\b/i],
  ["SEP", /\bSEP(-?\d+)?\b/],
  ["federation", /\bfederat(ion|ed)\b/i],
  ["protocol", /\bprotocols?\b/i],
  ["identifier", /\bidentifiers?\b/i],
  ["blind", /\bblind(ed|ing)?\b/i],
  ["BLS", /\bBLS\b/i],
  ["key", /\bkeys?\b/i],
  ["keypair", /\bkey ?pairs?\b/i],
  ["secret", /\bsecrets?\b/i],
  ["signature", /\bsignatures?\b/i],
  ["attester or attested", /\battest(er|ers|ed|ation)?\b/i],
  ["pepper", /\bpepper\b/i],
  ["bridge", /\bbridges?\b/i],
  ["record store", /\brecord stores?\b/i],
  ["stand-in", /\bstand-?ins?\b/i],
  ["Horizon", /\bhorizon\b/i],
  ["Friendbot", /\bfriendbot\b/i],
  ["testnet", /\btest-?net\b/i],
  ["lookup service", /\blookup services?\b/i],
  ["USDC", /\bUSDC\b/i],
  ["API", /\bAPIs?\b/],
  ["SDK", /\bSDKs?\b/i],
  ["CLI", /\bCLI\b/i],
  ["Simulated", /\bsimulated\b/i],
  ["verified on its own", /\bverified\b(?! by telegram)/i],
];

/** Every visible default-variant button in the top dialog, or in main. */
async function visiblePrimaries(page: Page) {
  return page.evaluate(() => {
    const top =
      [...document.querySelectorAll('[role="dialog"]')].pop() ?? document.querySelector("main");
    if (!top) return [];
    return [...top.querySelectorAll<HTMLElement>('[data-slot="button"][data-variant="default"]')]
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => {
        const s = getComputedStyle(b);
        const disabled = b.matches(":disabled, [aria-disabled='true']");
        return { look: `${s.backgroundColor} ${s.color} ${s.height} ${s.borderRadius}`, disabled };
      });
  });
}

/** The look of the first enabled primary seen; every later one must match it. */
let primaryLook: string | null = null;

async function expectOnePrimary(page: Page, where: string) {
  // The cursor stays where the last action left it: a primary that appears under a
  // resting cursor must look the same as any other.
  await expect
    .poll(async () => (await visiblePrimaries(page)).length, { message: where, timeout: 5_000 })
    .toBe(1);
  const [primary] = await visiblePrimaries(page);
  if (primary && !primary.disabled) {
    await page.waitForTimeout(250); // let a colour transition settle
    const [settled] = await visiblePrimaries(page);
    primaryLook ??= settled!.look;
    expect(settled!.look, `primary look at rest on ${where}`).toBe(primaryLook);
  }
}

/** No frontend word-list term in the visible text of the page (dialogs included). */
async function expectPlainWords(page: Page, where: string) {
  const text = await page.evaluate(() => document.body.innerText);
  for (const [name, re] of FORBIDDEN) {
    expect(re.test(text), `"${name}" is visible on ${where}`).toBe(false);
  }
}

/** The guide pill never covers a visible button, link or slider. */
async function expectTrailClear(page: Page, where: string) {
  const overlaps = await page.evaluate(() => {
    const pill = document.querySelector('[data-slot="trail-pill"]');
    if (!pill) return [];
    const p = pill.getBoundingClientRect();
    return [
      ...document.querySelectorAll<HTMLElement>(
        'main button, main a, main [data-slot="slide-to-confirm"]',
      ),
    ]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        return r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top;
      })
      .map((el) => el.textContent?.trim() || el.getAttribute("aria-label") || el.tagName);
  });
  expect(overlaps, `the guide pill covers something on ${where}`).toEqual([]);
}

async function checkScreen(page: Page, where: string) {
  await expectOnePrimary(page, where);
  await expectPlainWords(page, where);
  await expectTrailClear(page, where);
}

type ToastWindow = {
  __arrivalToast?: {
    top: number;
    headerBottom: number;
    tabsBottom: number;
    pointerEvents: string;
    /** Tabs whose centre is under something else while the toast shows. */
    coveredTabs: string[];
  };
};

/**
 * Records where the "$1 arrived" toast settles (400 ms after it appears), where
 * the header and the tabs end at that moment, and whether the toast is in the way
 * of a press on a tab.
 */
async function recordArrivalToast(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as ToastWindow;
    const seen = new WeakSet<Element>();
    new MutationObserver(() => {
      for (const el of document.querySelectorAll("[data-sonner-toast]")) {
        if (seen.has(el) || !/\$1 arrived/.test(el.textContent ?? "")) continue;
        seen.add(el);
        setTimeout(() => {
          const header = document.querySelector('[data-slot="header-bar"]');
          const tabs = document.querySelector('nav[aria-label="Mergen"]');
          const coveredTabs = [...(tabs?.querySelectorAll("a") ?? [])]
            .filter((a) => {
              const box = a.getBoundingClientRect();
              const y = box.top + box.height / 2;
              // Only the toast counts. The money can arrive while the "Sent" tray is still
              // open, and then the tray's own backdrop is over the tabs, as it should be.
              const at = document.elementFromPoint(box.left + box.width / 2, y);
              return !!at?.closest("[data-sonner-toaster]");
            })
            .map((a) => a.textContent?.trim() ?? "");
          w.__arrivalToast = {
            top: el.getBoundingClientRect().top,
            headerBottom: header?.getBoundingClientRect().bottom ?? 0,
            tabsBottom: tabs?.getBoundingClientRect().bottom ?? 0,
            pointerEvents: getComputedStyle(el).pointerEvents,
            coveredTabs,
          };
        }, 400);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

/** Holds the pointer on the "Hold to send" button until the send starts. */
async function holdToSend(page: Page) {
  const button = page.getByRole("dialog").getByRole("button", { name: /Hold to send/ });
  await expect(button).toBeEnabled();
  const box = await button.boundingBox();
  if (!box) throw new Error("Hold to send is not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1_300);
  await page.mouse.up();
}

/** Drags the handle to the end of the track. */
async function slideToUnlink(page: Page) {
  const handle = page.getByRole("button", { name: "Slide to unlink" });
  await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await handle.boundingBox();
  const track = await page.locator('[data-slot="slide-to-confirm"]').boundingBox();
  if (!box || !track) throw new Error("Slide to unlink is not on screen");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(box.x + box.width / 2 + ((track.width - box.width) * i) / 20, y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
}

test("a link straight to /app/pay opens Pay, and a reload keeps it", async ({ page }) => {
  const tab = (name: string) =>
    page.getByRole("navigation", { name: "Mergen" }).getByRole("link", { name, exact: true });
  const expectPay = async (where: string) => {
    await expect(page.getByRole("button", { name: "Review" }), where).toBeVisible();
    await expect(tab("Pay"), where).toHaveAttribute("aria-current", "page");
    // Give the route and the state time to settle: neither may pull the other back.
    await page.waitForTimeout(600);
    await expect(page, where).toHaveURL(/\/app\/pay$/);
    await expect(tab("Pay"), where).toHaveAttribute("aria-current", "page");
    await expect(tab("My number"), where).not.toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "Get a demo number" }), where).toHaveCount(0);
  };

  // On first mount the route decides the tab.
  await page.goto("/app/pay");
  await expectPay("a direct load of /app/pay");
  await page.reload();
  await expectPay("a reload on /app/pay");

  // After that the tabs still move the route, and back returns to Pay.
  await tab("My number").click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(tab("My number")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Get a demo number" })).toBeVisible();
  await page.goBack();
  await expectPay("back to /app/pay");
  expect(await page.title(), "the title").toBe("Mergen");
});

test("a device in dark mode still gets paper, and the command menu changes the look", async ({
  page,
}) => {
  const PAPER = "rgb(245, 243, 238)";
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/", "/how-it-works", "/app"]) {
    await page.goto(path);
    await expect(page.locator("html"), path).not.toHaveClass(/\bdark\b/);
    await expect(page.locator("body"), path).toHaveCSS("background-color", PAPER);
  }

  // The menu opens from the keyboard and stays open: one key press, one listener.
  await expect(page.getByRole("button", { name: "Get a demo number" })).toBeVisible();
  const menu = page.getByRole("dialog");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu.getByRole("option", { name: "Dark look" })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(menu.getByRole("option", { name: "Dark look" })).toBeVisible();
  await menu.getByRole("option", { name: "Dark look" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  // The choice is the visitor's: it survives a reload, and paper is one choice away.
  await page.reload();
  await expect(page.getByRole("button", { name: "Get a demo number" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.keyboard.press("ControlOrMeta+k");
  await menu.getByRole("option", { name: "Light look" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect(page.locator("body")).toHaveCSS("background-color", PAPER);
});

test("the switch in the header changes the look, on the site and in the app", async ({ page }) => {
  const PAPER = "rgb(245, 243, 238)";
  const GRAPHITE = "rgb(18, 19, 20)";
  await page.goto("/");
  await expect(page.locator("body")).toHaveCSS("background-color", PAPER);
  await page.getByRole("button", { name: "Switch to the dark look" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(page.locator("body")).toHaveCSS("background-color", GRAPHITE);

  // The choice follows the visitor into the app and survives a reload.
  await page.goto("/app");
  await expect(page.getByRole("button", { name: "Get a demo number" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Get a demo number" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.getByRole("button", { name: "Switch to the light look" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect(page.locator("body")).toHaveCSS("background-color", PAPER);
});

test("the whole trail on testnet, with no number or key leaking", async ({
  page,
  context,
  request,
}, testInfo) => {
  primaryLook = null;
  const consoleLines: string[] = [];
  page.on("console", (m) => consoleLines.push(m.text()));
  page.on("pageerror", (e) => consoleLines.push(e.message));

  const tab = (name: string) =>
    page.getByRole("navigation", { name: "Mergen" }).getByRole("link", { name, exact: true });
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const dialog = page.getByRole("dialog");
  const isPhone = testInfo.project.name === "phone";

  await page.goto("/app");
  await expect(tab("My number")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Demo numbers are made up and last 24 hours.")).toBeVisible();
  await checkScreen(page, "get a number");

  // "About this demo" in the menu explains the demo in plain words.
  await button("More").click();
  await page.getByRole("menuitem", { name: "About this demo" }).click();
  await expect(page.getByText(/^This is a demo\. It uses test money/)).toBeVisible();
  await expectPlainWords(page, "about this demo");
  await button("Got it").click();
  await expect(page.getByText(/^This is a demo\. It uses test money/)).toBeHidden();

  // 1. Get a demo number. One line changes while it links; then the card.
  await button("Get a demo number").click();
  await expect(page.getByRole("status").getByText(/…$/).first()).toBeVisible();
  await expectPlainWords(page, "claiming");
  await expect(button("Pay it from our test wallet")).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText("Anyone with Mergen can now pay this number.")).toBeVisible();
  await expect(page.getByText("Your demo wallet", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Expires in/)).toBeVisible();
  await checkScreen(page, "claimed");

  // The number, read from the card's screen-reader text ("+ 4 4, 7 7 0 0, 9 0 0, 2 1 5").
  const spoken = await page.locator('[data-slot="number-card"] .sr-only').first().textContent();
  const digits = (spoken ?? "").replace(/\D/g, "");
  expect(digits, "a demo number in +44 7700 900 000-999").toMatch(/^447700900\d{3}$/);
  const last3 = digits.slice(-3);
  const national = `7700900${last3}`;
  // The number with any or no separators between its groups.
  const numberPattern = new RegExp(`7700[\\s\\u00a0.\\-]?900[\\s\\u00a0.\\-]?${last3}`);
  const hasNumber = (s: string) => numberPattern.test(s) || s.replace(/\D/g, "").includes(national);

  // 2. Pay your own number from the test wallet: the route moves to /app/pay.
  await page.evaluate(() => window.scrollTo(0, 0));
  await button("Pay it from our test wallet").click();
  await expect(page).toHaveURL(/\/app\/pay$/);
  await expect(tab("Pay")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Linked to a wallet").first()).toBeVisible({ timeout: 30_000 });
  await checkScreen(page, "pay");

  // Payments are in dollars unless the person changes that.
  await expect(page.getByRole("spinbutton")).toHaveAttribute("aria-valuetext", "$1");
  await expect(button("Paying in dollars. Change to XLM")).toBeVisible();

  // A note for the payment. It has a digit in it: typed into the note, it must
  // not also land in the phone number.
  const NOTE = "Lunch for 2 on Friday, thanks a lot";
  await button("Add a note").click();
  const noteField = page.getByRole("textbox", { name: "Note" });
  await expect(noteField).toBeFocused();
  await page.keyboard.type(NOTE);
  await expect(noteField).toHaveValue(NOTE);
  await expect(page.getByText("Anyone can see this note. Keep private details out.")).toBeVisible();
  await checkScreen(page, "pay with a note");
  await button("Review").click();

  // 3. Confirm: one sentence, the amber line for a new link, the note, and Hold to send.
  await expect(
    dialog.getByRole("heading", {
      name: new RegExp(`^Send \\$1 to \\+44\\s7700\\s900\\s${last3}$`),
    }),
  ).toBeVisible();
  await expect(dialog.getByText(NOTE, { exact: true })).toBeVisible();
  await expect(
    dialog.getByText(/^This number was linked .*Make sure it is the right person\./),
  ).toBeVisible();
  await checkScreen(page, "confirm tray");
  await recordArrivalToast(page);
  await holdToSend(page);

  // 4. Sent, with a real "View on Stellar" link.
  await expect(dialog.getByRole("heading", { name: "Sent" })).toBeVisible({ timeout: 90_000 });
  await expect(dialog.getByText(/^\$1 to \+44/)).toBeVisible();
  await expect(dialog.getByText(NOTE, { exact: true })).toBeVisible();
  await checkScreen(page, "sent");
  const explorer = dialog.getByRole("link", { name: /View on Stellar/ });
  const href = await explorer.getAttribute("href");
  expect(href).toMatch(/^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/);
  await expect(explorer).toHaveAttribute("target", "_blank");
  const explorerPage = await request.get(href!);
  expect(explorerPage.status()).toBe(200);
  testInfo.annotations.push({ type: "testnet tx", description: href! });
  console.log(`[${testInfo.project.name}] testnet tx: ${href}`);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
  // The payment is done, so the note is gone from Pay.
  await expect(noteField).toHaveCount(0);
  await expect(button("Add a note")).toBeVisible();

  // 5. Back on My number (state survived the switch), the payment arrives with a toast.
  await tab("My number").click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(button("Pay it from our test wallet")).toBeVisible();
  // The toast may come and go while the tray is still open, so the recorder set up
  // before sending (see step 3) has its settled position.
  const readToast = () =>
    page.evaluate(() => (window as unknown as ToastWindow).__arrivalToast ?? null);
  await expect.poll(readToast, { timeout: 90_000 }).not.toBeNull();
  const toastRect = (await readToast())!;
  if (isPhone) {
    expect(toastRect.top, "the toast starts below the header").toBeGreaterThanOrEqual(
      toastRect.headerBottom,
    );
    // It used to sit exactly on the tabs and take every tap on them for four seconds.
    expect(toastRect.top, "the toast starts below the tabs").toBeGreaterThanOrEqual(
      toastRect.tabsBottom,
    );
  }
  expect(toastRect.coveredTabs, "tabs under the toast").toEqual([]);
  expect(toastRect.pointerEvents, "a toast takes no press").toBe("none");
  await expect(page.locator("main").getByText(/^\+\$1$/)).toBeVisible();
  // The note came with the money, read back from the network.
  await expect(page.locator("main").getByText(NOTE, { exact: true })).toBeVisible();
  await expect(page.getByText(/Try it · 3 of 4/)).toBeVisible();
  await checkScreen(page, "received");

  // 6. Unlink. The reduced-motion run uses the keyboard path; the others drag.
  if (testInfo.project.name === "reduced-motion") {
    const handle = button("Slide to unlink");
    await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await handle.focus();
    await page.keyboard.press("Enter");
    await expect(dialog.getByText(/^It will stop leading to your wallet/)).toBeVisible();
    await dialog.getByRole("button", { name: "Unlink", exact: true }).click();
  } else {
    await slideToUnlink(page);
  }
  await expect(page.getByText("Unlinked. This number no longer leads to your wallet.")).toBeVisible(
    {
      timeout: 60_000,
    },
  );
  // "Checked just now" appears only when every real lookup after unlinking found nothing.
  await expect(page.getByTestId("unlink-check")).toHaveText("Checked just now", {
    timeout: 30_000,
  });
  await checkScreen(page, "unlinked");

  // 7. Pay it again: nothing to send to.
  await page.evaluate(() => window.scrollTo(0, 0));
  await button("Try paying it again").click();
  await expect(page).toHaveURL(/\/app\/pay$/);
  await expect(page.getByText("No one has linked this number.").first()).toBeVisible({
    timeout: 30_000,
  });
  await button("Review").click();
  await expect(dialog.getByRole("heading", { name: "Nothing was sent" })).toBeVisible();
  await expect(
    dialog.getByText("You unlinked this number, so it leads to no wallet now."),
  ).toBeVisible();
  await checkScreen(page, "not linked tray");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Try it · 4 of 4/)).toBeVisible();
  await expectPlainWords(page, "trail done");

  // 8. Activity lists what really happened in this visit, newest first. The payment that
  // found no one sent nothing, so it left no row.
  await tab("Activity").click();
  await expect(page).toHaveURL(/\/app\/activity$/);
  await expect(tab("Activity")).toHaveAttribute("aria-current", "page");
  const rows = page.getByRole("list", { name: "Activity" }).getByRole("listitem");
  await expect(rows).toHaveCount(4);
  const shownNumber = `\\+44\\s7700\\s900\\s${last3}`;
  await expect(rows.first()).toContainText(new RegExp(`Unlinked ${shownNumber}`));
  await expect(rows.last()).toContainText(new RegExp(`Linked ${shownNumber}`));
  const sentRow = rows.filter({ hasText: new RegExp(`Sent \\$1 to ${shownNumber}`) });
  const receivedRow = rows.filter({ hasText: "Received $1" });
  for (const row of [sentRow, receivedRow]) {
    await expect(row).toHaveCount(1);
    await expect(row.getByText(NOTE, { exact: true })).toBeVisible();
    // Both rows are the same payment, so both open the page the receipt linked to.
    const link = row.getByRole("link", { name: /^View on Stellar: (Sent|Received) \$1/ });
    await expect(link).toHaveAttribute("href", href!);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noreferrer noopener");
  }
  await expect(
    page.getByText("This list lives in this page only. It clears when you close the page."),
  ).toBeVisible();
  await expect(page.getByText(/Try it · 4 of 4/)).toBeVisible();
  await expectPlainWords(page, "activity");
  await expectTrailClear(page, "activity");

  // 9. The number is in memory only.
  expect(hasNumber(page.url()), "number in the URL").toBe(false);
  expect(await page.title(), "the title").toBe("Mergen");
  const stored = await page.evaluate(async () => {
    const dump = (s: Storage) =>
      Array.from({ length: s.length }, (_, i) => {
        const k = s.key(i) ?? "";
        return `${k}=${s.getItem(k) ?? ""}`;
      }).join("\n");
    const dbs = "databases" in indexedDB ? await indexedDB.databases() : [];
    return {
      local: dump(localStorage),
      session: dump(sessionStorage),
      indexedDb: dbs.map((d) => d.name ?? "").join("\n"),
    };
  });
  expect(hasNumber(stored.local), "number in localStorage").toBe(false);
  expect(hasNumber(stored.session), "number in sessionStorage").toBe(false);
  expect(hasNumber(stored.indexedDb), "number in IndexedDB names").toBe(false);
  const cookies = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("\n");
  expect(hasNumber(cookies), "number in a cookie").toBe(false);
  for (const s of [stored.local, stored.session, cookies]) {
    expect(SECRET_KEY.test(s), "secret key in storage").toBe(false);
  }

  // 10. Nothing logged the number or a secret key.
  const logged = consoleLines.join("\n");
  expect(SECRET_KEY.test(logged), "secret key in the console").toBe(false);
  expect(hasNumber(logged), "number in the console").toBe(false);
});

test("an unlink in one browser stops a payment confirmed in another", async ({
  browser,
}, testInfo) => {
  // Two people: each has a browser of their own, and nothing but Stellar joins them.
  const viewport = testInfo.project.use.viewport ?? undefined;
  const baseURL = testInfo.project.use.baseURL;
  const ownerSide = await browser.newContext({ baseURL, viewport });
  const payerSide = await browser.newContext({ baseURL, viewport });
  try {
    const owner = await ownerSide.newPage();
    await owner.goto("/app");
    await owner.getByRole("button", { name: "Get a demo number" }).click();
    await expect(owner.getByText("Anyone with Mergen can now pay this number.")).toBeVisible({
      timeout: 120_000,
    });
    const spoken = await owner.locator('[data-slot="number-card"] .sr-only').first().textContent();
    const digits = (spoken ?? "").replace(/\D/g, "");
    expect(digits, "the demo number on the owner's card").toMatch(/^447700900\d{3}$/);

    // The other person types the number, sees that it is linked, and opens the confirm step.
    const payer = await payerSide.newPage();
    await payer.goto("/app/pay");
    await payer.getByRole("button", { name: "Clear" }).click();
    await payer.keyboard.type(digits.slice(2));
    await expect(payer.getByText("Linked to a wallet").first()).toBeVisible({ timeout: 30_000 });
    await payer.getByRole("button", { name: "Review" }).click();
    const tray = payer.getByRole("dialog");
    const send = tray.getByRole("button", { name: /Hold to send/ });
    await expect(send).toBeVisible();

    // Now the owner unlinks, and is told that the number no longer leads to them.
    await owner.getByRole("button", { name: "Slide to unlink" }).focus();
    await owner.keyboard.press("Enter");
    const confirm = owner.getByRole("dialog");
    await confirm.getByRole("button", { name: "Unlink", exact: true }).click();
    await expect(
      owner.getByText("Unlinked. This number no longer leads to your wallet."),
    ).toBeVisible({
      timeout: 90_000,
    });

    // The confirm step is still open on the other side. It must not pay any more.
    await holdToSend(payer);
    await expect(tray.getByText("No one has linked this number. Nothing was sent.")).toBeVisible({
      timeout: 90_000,
    });
    await expect(payer.getByText("Sent", { exact: true })).toHaveCount(0);
  } finally {
    await ownerSide.close();
    await payerSide.close();
  }
});
