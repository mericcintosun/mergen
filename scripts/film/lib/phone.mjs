// One phone on the desk: a browser of its own that opens the app, is pressed by hand-written
// steps, and is recorded while that happens.
//
// What is kept of a take: every picture Chromium drew, every press with its place, and named
// moments. Nothing is drawn into the pictures, so the cut can be made again without filming
// again.
//
// Drawing a page at three times its size is slow, and a film needs 60 pictures in a second. So
// the page is filmed in slow motion: while the camera runs, its clock and its animations go at a
// fifth of their speed. Every time below is in seconds of the film, as if nothing had been slowed
// down. The network is not slowed down, so a wait for Stellar looks five times shorter.

import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { wordsOf } from "./words.mjs";

const { chromium } = createRequire(import.meta.url)("@playwright/test");

/** A common phone, and how many pixels of the picture stand for one of the page. */
export const SCREEN = { width: 390, height: 872 };
const DENSITY = 3;
/** How fast time goes on the page while it is filmed. */
const RATE = 0.2;

const seconds = () => Date.now() / 1000;
const really = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits so many milliseconds of the film. */
export const rest = (ms) => really(ms / RATE);

/** Runs in the page before anything else: lets its clock be slowed down later. */
function slowableClock() {
  const realNow = Performance.prototype.now;
  const read = () => realNow.call(performance);
  let rate = 1;
  let real = read();
  let shown = real;
  const at = (moment) => shown + (moment - real) * rate;
  Object.defineProperty(Performance.prototype, "now", {
    value: () => at(read()),
    configurable: true,
    writable: true,
  });
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (draw) => frame((moment) => draw(at(moment)));
  for (const name of ["setTimeout", "setInterval"]) {
    const later = window[name].bind(window);
    window[name] = (run, ms = 0, ...values) => later(run, ms / rate, ...values);
  }
  window.__filmRate = (next) => {
    const moment = read();
    shown = at(moment);
    real = moment;
    rate = next;
  };
}

/**
 * Opens a phone. `name` is the folder of its pictures inside `dir`; an earlier take there is
 * written over. The browser has a fingerprint reader (Chromium's virtual one), which says yes
 * at once.
 */
export async function openPhone({ site, dir, name, locale }) {
  const folder = join(dir, name);
  await mkdir(folder, { recursive: true });
  // The keypad is found by its name, in the language of the phone.
  const t = await wordsOf(locale.slice(0, 2));

  // The density is set for the whole browser: pictures of an emulated density come out small.
  const browser = await chromium.launch({
    args: [
      `--force-device-scale-factor=${DENSITY}`,
      `--window-size=${SCREEN.width},${SCREEN.height}`,
      "--hide-scrollbars",
    ],
  });
  const context = await browser.newContext({ viewport: null, locale, baseURL: site });
  await context.addInitScript(slowableClock);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: true,
    },
  });
  const problems = [];
  page.on("pageerror", (error) => problems.push(String(error).slice(0, 300)));

  const frames = [];
  const touches = [];
  const marks = {};
  const writing = [];
  let filming = false;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
    if (!filming) return;
    const file = `${String(frames.length).padStart(5, "0")}.jpg`;
    frames.push({ t: metadata.timestamp, file });
    writing.push(writeFile(join(folder, file), Buffer.from(data, "base64")));
  });

  /** The middle of something, once it has stopped moving. */
  async function place(target) {
    let last = null;
    for (let i = 0; i < 160; i++) {
      const box = await target.boundingBox();
      if (box && last && Math.abs(box.y - last.y) < 0.5 && Math.abs(box.x - last.x) < 0.5) {
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }
      last = box;
      await really(filming ? 90 : 50);
    }
    throw new Error(`Not on the screen of ${name}: ${target}`);
  }

  /** A finger on one spot for a while. A mouse that stayed there would keep a button lit. */
  async function press({ x, y }, ms) {
    touches.push({ t: seconds(), x, y, down: true });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await (filming ? rest(ms) : really(ms));
    await page.mouse.up();
    touches.push({ t: seconds(), x, y, down: false });
    await page.mouse.move(2, 2);
  }

  async function pace(rate) {
    await page.evaluate((next) => window.__filmRate(next), rate);
    await cdp.send("Animation.setPlaybackRate", { playbackRate: rate });
  }

  return {
    name,
    page,
    problems,
    async film() {
      await page.mouse.move(2, 2);
      await cdp.send("Animation.enable");
      await pace(RATE);
      filming = true;
      await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 90,
        maxWidth: SCREEN.width * DENSITY,
        maxHeight: SCREEN.height * DENSITY,
        everyNthFrame: 1,
      });
    },
    /** Waits for a sentence that says that something worked, or stops with what is there instead. */
    async hears(sentence, { timeout = 120_000 } = {}) {
      const good = page.getByText(sentence).last();
      const bad = page.locator('main [role="alert"]').first();
      await good.or(bad).first().waitFor({ timeout });
      if (await bad.isVisible()) throw new Error(`${name}: ${await bad.textContent()}`);
    },
    /** Gives a moment its name. The cut is made between such moments. */
    mark(moment) {
      marks[moment] = seconds();
    },
    /** A press in the middle of something, short or held. */
    async tap(target, { hold = 90 } = {}) {
      await press(await place(target), hold);
    },
    /** Takes something by its middle and pulls it to the right, as far as `by`. */
    async drag(target, by, { over = 700 } = {}) {
      const { x, y } = await place(target);
      touches.push({ t: seconds(), x, y, by, down: true });
      await page.mouse.move(x, y);
      await page.mouse.down();
      const steps = 45;
      for (let i = 1; i <= steps; i++) {
        const p = i / steps;
        await page.mouse.move(x + by * (p * p * (3 - 2 * p)), y);
        await rest(over / steps);
      }
      await page.mouse.up();
      touches.push({ t: seconds(), x: x + by, y, down: false });
      await page.mouse.move(2, 2);
    },
    /** Types on the keypad of the page, key by key. */
    async type(digits, { pause = 110 } = {}) {
      const pad = page.getByRole("group", { name: t("pay.keypad.group"), exact: true });
      for (const digit of digits) {
        const key = pad.getByRole("button", { name: new RegExp(`^${digit}( |$)`) });
        await press(await place(key), 50);
        await (filming ? rest(pause) : really(20));
      }
    },
    /** Stops filming and writes what was kept. `zero` is the moment the film's time starts. */
    async close(zero) {
      if (filming) await cdp.send("Page.stopScreencast").catch(() => undefined);
      filming = false;
      await Promise.all(writing);
      const film = (moment) => Math.round((moment - zero) * RATE * 1000) / 1000;
      const take = {
        screen: SCREEN,
        frames: frames.map(({ t, file }) => ({ t: film(t), file })),
        touches: touches.map((touch) => ({ ...touch, t: film(touch.t) })),
        marks: Object.fromEntries(Object.entries(marks).map(([k, t]) => [k, film(t)])),
      };
      await writeFile(join(folder, "take.json"), JSON.stringify(take));
      await browser.close();
      return take;
    },
  };
}
