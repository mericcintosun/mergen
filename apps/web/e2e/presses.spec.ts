/**
 * Presses that used to be lost. None of these needs test money.
 *
 * A control seemed to need a second press when the first one came while
 * something was changing: the look, the page, a menu or a sheet on its way
 * out. Each test here presses at a point of the screen with raw input
 * (`page.mouse.click`, `page.touchscreen.tap`) and never with Playwright's
 * `click()`: a `click()` waits until the control is ready to take it, which is
 * exactly what kept these bugs out of sight of the trail test.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

type CountingWindow = { __pageTransitions?: number };

const lookSwitch = (page: Page) => page.locator('header button[aria-label*="look" i]').first();
const isDark = (page: Page) =>
  page.evaluate(() => document.documentElement.classList.contains("dark"));
const tab = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Mergen" }).getByRole("link", { name, exact: true });

/** The centre of a control, in screen points. */
async function centre(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("the control is not on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** One raw press at the centre of a control: no waiting for it to be ready. */
async function press(page: Page, target: Locator) {
  const { x, y } = await centre(target);
  await page.mouse.click(x, y);
}

/** Pay is the app page that always has the tabs: the first screen of My number has none. */
async function openApp(page: Page, path = "/app/pay") {
  await page.goto(path);
  await expect(lookSwitch(page)).toBeVisible();
  await expect(tab(page, "My number")).toBeVisible();
  // Let the page settle: fonts, the first lookup, the header.
  await page.waitForTimeout(400);
}

test("the first page of a visit opens at once, with no page transition", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as CountingWindow;
    w.__pageTransitions = 0;
    const native = document.startViewTransition?.bind(document);
    if (!native) return;
    document.startViewTransition = ((...args: Parameters<typeof native>) => {
      w.__pageTransitions = (w.__pageTransitions ?? 0) + 1;
      return native(...args);
    }) as typeof document.startViewTransition;
  });
  for (const path of ["/", "/how-it-works", "/privacy", "/app", "/app/pay"]) {
    await page.goto(path);
    await expect(lookSwitch(page), path).toBeVisible();
    await page.waitForTimeout(500);
    const started = await page.evaluate(
      () => (window as unknown as CountingWindow).__pageTransitions,
    );
    // A transition here faded the page in, and for that long the page took no presses.
    expect(started, `transitions started while ${path} opened`).toBe(0);
  }
});

test("a second press on the look switch counts, however soon it comes", async ({ page }) => {
  for (const path of ["/app", "/"]) {
    await page.goto(path);
    await expect(lookSwitch(page)).toBeVisible();
    await page.waitForTimeout(400);
    for (const gap of [120, 250, 400]) {
      const before = await isDark(page);
      await press(page, lookSwitch(page));
      await page.waitForTimeout(gap);
      await press(page, lookSwitch(page));
      await page.waitForTimeout(900);
      expect(await isDark(page), `${path}: two presses ${gap} ms apart`).toBe(before);
    }
    // Three in a row: the look ends up changed, and stays tidy for the next change.
    const before = await isDark(page);
    for (let i = 0; i < 3; i++) {
      await press(page, lookSwitch(page));
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(900);
    expect(await isDark(page), `${path}: three presses 150 ms apart`).toBe(!before);
    await expect(page.locator("html")).not.toHaveClass(/\btheme-switch\b/);
    await press(page, lookSwitch(page));
    await page.waitForTimeout(900);
    expect(await isDark(page), `${path}: one more press`).toBe(before);
  }
});

test("two quick taps on a touch screen both count", async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 390, height: 664 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  try {
    await openApp(page);
    const { x, y } = await centre(lookSwitch(page));
    for (const gap of [150, 350]) {
      const before = await isDark(page);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(gap);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(900);
      expect(await isDark(page), `two taps ${gap} ms apart`).toBe(before);
    }
    // A tap on a tab right after the look changes.
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(100);
    const activity = await centre(tab(page, "Activity"));
    await page.touchscreen.tap(activity.x, activity.y);
    await expect(page).toHaveURL(/\/app\/activity$/);
  } finally {
    await context.close();
  }
});

test("a press on another control counts while the look is still changing", async ({ page }) => {
  await openApp(page);
  const before = await isDark(page);
  await press(page, lookSwitch(page));
  await page.waitForTimeout(100);
  await press(page, tab(page, "Activity"));
  await expect(page).toHaveURL(/\/app\/activity$/);
  expect(await isDark(page)).toBe(!before);
  // Put the look back for whatever runs next in this browser.
  await page.waitForTimeout(700);
  await press(page, lookSwitch(page));
  await page.waitForTimeout(700);
  expect(await isDark(page)).toBe(before);
});

test("a press counts while one page is still giving way to the next", async ({ page }) => {
  await page.goto("/how-it-works");
  await expect(lookSwitch(page)).toBeVisible();
  await page.waitForTimeout(400);
  const before = await isDark(page);
  // The logo goes home; the page changes with a short transition.
  await press(page, page.getByRole("link", { name: "Mergen home" }).first());
  await page.waitForTimeout(80);
  await press(page, lookSwitch(page));
  await expect(page).toHaveURL(/\/$/);
  await page.waitForTimeout(900);
  expect(await isDark(page), "the press during the move to the home page").toBe(!before);
  await press(page, lookSwitch(page));
  await page.waitForTimeout(900);
  expect(await isDark(page)).toBe(before);
});

test("an open menu does not take a press meant for something else", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.waitForTimeout(300);
  // One press on a tab closes the menu and opens the tab.
  await press(page, tab(page, "My number"));
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("a dialog on its way out gives the next press to the page", async ({ page }) => {
  await openApp(page);
  // Measured first: while the dialog is open, the page behind it is hidden from roles.
  const target = await centre(tab(page, "Activity"));
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "About this demo" }).click();
  const gotIt = page.getByRole("button", { name: "Got it" });
  await expect(gotIt).toBeVisible();
  await page.waitForTimeout(400);
  await press(page, gotIt);
  // As soon as a hand can get there: the dialog is still fading.
  await page.waitForTimeout(60);
  await page.mouse.click(target.x, target.y);
  await expect(page).toHaveURL(/\/app\/activity$/);
});

test("the payment tray on its way out gives the next press to the page", async ({ page }) => {
  await openApp(page);
  // The sample number is linked, so Continue opens the confirm step. Nothing is sent here.
  await expect(page.locator('main [data-slot="pictures"]')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const target = await centre(tab(page, "My number"));
  await page.getByRole("button", { name: "Continue" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: /Hold to send/ })).toBeVisible();
  await page.waitForTimeout(600);
  await page.evaluate(() => window.scrollTo(0, 0));
  await press(page, dialog.getByRole("button", { name: "Cancel" }));
  // The tray is still sliding away.
  await page.waitForTimeout(120);
  await page.mouse.click(target.x, target.y);
  await expect(page).toHaveURL(/\/app$/);
});

test("a tray that is opened again while the last one slides away stays open", async ({ page }) => {
  await openApp(page);
  await expect(page.locator('main [data-slot="pictures"]')).toBeVisible({ timeout: 30_000 });
  const again = page.getByRole("button", { name: "Continue" });
  await again.scrollIntoViewIfNeeded();
  const target = await centre(again);
  const dialog = page.getByRole("dialog");
  await page.mouse.click(target.x, target.y);
  await expect(dialog.getByRole("button", { name: /Hold to send/ })).toBeVisible();
  await page.waitForTimeout(700);
  await press(page, dialog.getByRole("button", { name: "Cancel" }));
  // On a phone the drawer takes half a second to leave. On a large screen the tray shrinks back
  // into the button, which is there to press after a fifth of a second.
  await page.waitForTimeout(260);
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(900);
  await expect(dialog.getByRole("button", { name: /Hold to send/ })).toBeVisible();
});

test("on a phone, the menu on its way out gives the next press to the page", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "the menu sheet exists on narrow screens only");
  await page.goto("/");
  await expect(lookSwitch(page)).toBeVisible();
  await page.waitForTimeout(400);
  const target = await centre(lookSwitch(page));
  for (const gap of [0, 80]) {
    const before = await isDark(page);
    await page.getByRole("button", { name: "Open menu" }).click();
    const close = page.getByRole("button", { name: "Close menu" });
    await expect(close).toBeVisible();
    await page.waitForTimeout(500);
    await press(page, close);
    if (gap) await page.waitForTimeout(gap);
    await page.mouse.click(target.x, target.y);
    await page.waitForTimeout(900);
    expect(await isDark(page), `a press ${gap} ms after closing the menu`).toBe(!before);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("Replay on the landing page answers the press at once", async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name === "reduced-motion",
    "without motion there is nothing to replay",
  );
  await page.goto("/");
  const demo = page.getByRole("group", { name: /^Illustration/ });
  await demo.scrollIntoViewIfNeeded();
  // The first run, by itself.
  await expect(demo.getByText("+44 7700 900 215")).toBeVisible();
  await press(page, demo.getByRole("button", { name: "Replay" }));
  await expect(demo.getByText("+44 7700 900 215")).toHaveCount(0);
  // Three digits from an empty field take half a second. It used to wait 0.7 s before the
  // first one, so the press looked lost.
  await expect(demo.getByText("+44 7700 900 215")).toBeVisible({ timeout: 900 });
});

test("whatever the browser scrolls into view stops below the header bar", async ({ page }) => {
  for (const path of ["/", "/how-it-works", "/privacy", "/app/pay"]) {
    await page.goto(path);
    await expect(lookSwitch(page), path).toBeVisible();
    await page.waitForTimeout(400);
    // Bring every control into view the way the Tab key and a link do, from above and
    // from below, and ask what is at its centre. Before, it was the header bar.
    const covered = await page.evaluate(async () => {
      const frame = () =>
        new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const controls = [
        ...document.querySelectorAll<HTMLElement>(
          'a[href], button, input, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return (
          box.width > 0 &&
          style.visibility !== "hidden" &&
          style.pointerEvents !== "none" &&
          !el.closest("[inert]") &&
          !el.matches(":disabled")
        );
      });
      const out = new Set<string>();
      for (const el of controls) {
        for (const block of ["nearest", "start"] as const) {
          for (const from of [0, document.documentElement.scrollHeight]) {
            window.scrollTo(0, from);
            await frame();
            el.scrollIntoView({ block, behavior: "instant" });
            await frame();
            const box = el.getBoundingClientRect();
            const y = box.top + box.height / 2;
            if (y < 0 || y > innerHeight) continue;
            const at = document.elementFromPoint(box.left + box.width / 2, y);
            if (!at || el.contains(at) || at.contains(el)) continue;
            if (at.closest('[data-slot="header-bar"]')) {
              out.add((el.getAttribute("aria-label") || el.textContent || el.tagName).trim());
            }
          }
        }
      }
      return [...out];
    });
    expect(covered, `controls left under the header bar on ${path}`).toEqual([]);
  }
});
