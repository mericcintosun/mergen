// Turns a cut into files: photographs the stage once for every picture of the film, several
// pages at a time, and hands the pictures to ffmpeg.

import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { settings } from "./settings.mjs";

const { chromium } = createRequire(import.meta.url)("@playwright/test");
const STAGE = new URL("../stage/", import.meta.url);

/** Opens a stage with a cut on it. `page` is the file in stage/ that draws it. */
async function openStage(browser, cut, page) {
  const tab = await browser.newPage({
    viewport: { width: cut.size[0], height: cut.size[1] },
    deviceScaleFactor: 1,
  });
  tab.on("pageerror", (error) => console.error("stage:", String(error).slice(0, 400)));
  tab.on("console", (line) => line.type() === "error" && console.error("stage:", line.text()));
  await tab.goto(new URL(page, STAGE).href);
  await tab.waitForFunction(() => typeof window.setup === "function");
  await tab.evaluate((next) => window.setup(next), cut);
  return tab;
}

// Pictures of a take are read from the disk by a page that was read from the disk.
const launch = () => chromium.launch({ args: ["--allow-file-access-from-files"] });

/**
 * Photographs the stage at some moments, to look at. Every look has a folder of its own: in a
 * shared one, a look that was broken off would leave pictures of two takes side by side.
 */
export async function stills(cut, moments, work, { page = "stage.html", type = "png" } = {}) {
  const dir = join(work, `look-${new Date().toISOString().slice(0, 19).replace(/\D/g, "")}`);
  await mkdir(dir, { recursive: true });
  const browser = await launch();
  const tab = await openStage(browser, cut, page);
  const files = [];
  for (const t of moments) {
    await tab.evaluate((s) => window.seek(s), t);
    const file = join(dir, `${t.toFixed(2).padStart(6, "0")}.${type}`);
    await tab.screenshot({ path: file, type, ...(type === "jpeg" ? { quality: 92 } : {}) });
    files.push(file);
  }
  await browser.close();
  return files;
}

/**
 * One moment as a picture file, `width` pixels wide: the one that stands in for the film until it
 * plays is asked for while the page itself is still loading, so it has to be light.
 */
export async function poster(cut, file, options = {}) {
  const { page = "stage.html", at = 0, quality = 80, width = cut.size[0] } = options;
  const format = file.endsWith(".jpg") ? "jpeg" : "webp";
  const browser = await launch();
  const tab = await openStage(browser, cut, page);
  await tab.evaluate((s) => window.seek(s), at);
  const cdp = await tab.context().newCDPSession(tab);
  const clip = { x: 0, y: 0, width: cut.size[0], height: cut.size[1], scale: width / cut.size[0] };
  const { data } = await cdp.send("Page.captureScreenshot", { format, quality, clip });
  await writeFile(file, Buffer.from(data, "base64"));
  await browser.close();
}

/** Photographs the whole film into `dir`, as 000000.png and so on. */
export async function shoot(cut, dir, { page = "stage.html", workers = 4 } = {}) {
  await mkdir(dir, { recursive: true });
  const total = count(cut);
  let next = 0;
  let done = 0;
  const started = Date.now();
  await Promise.all(
    Array.from({ length: workers }, async () => {
      const browser = await launch();
      const tab = await openStage(browser, cut, page);
      for (;;) {
        const i = next++;
        if (i >= total) break;
        await tab.evaluate((s) => window.seek(s), i / cut.fps);
        const path = join(dir, `${String(i).padStart(6, "0")}.png`);
        await tab.screenshot({ path, type: "png" });
        if (++done % 300 === 0) {
          const left = ((Date.now() - started) / done) * (total - done);
          console.log(`  ${done} of ${total} pictures, about ${Math.round(left / 1000)} s left`);
        }
      }
      await browser.close();
    }),
  );
  return total;
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    child.stderr.on("data", (chunk) => (said = (said + chunk).slice(-4_000)));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} ended with ${code}:\n${said}`)),
    );
  });
}

/**
 * How the film says what its colours are. The pictures are screenshots of a page, so their values
 * are sRGB, and on the landing page the film lies beside the page's own colours:
 *
 * - "page" says sRGB, which is what the pictures are. Chrome, Safari and Firefox then show the
 *   paper as the colour of the page around it. Said as BT.709, Safari shows it two or three steps
 *   lighter, and Chrome shows it greener when the pictures were JPEG or the film 10-bit.
 * - "upload" says BT.709, which is what video sites expect of a film that stands on its own.
 *
 * Both start from pictures without losses (PNG) and round with care. ffmpeg takes these words from
 * the pictures (setparams), not from -color_trc and the like.
 */
const TRANSFER = { page: "iec61966-2-1", upload: "bt709" };
const colours = (meant) => [
  "-vf",
  "scale=in_range=pc:out_color_matrix=bt709:out_range=tv" +
    ":flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p" +
    `,setparams=color_primaries=bt709:color_trc=${TRANSFER[meant]}:colorspace=bt709:range=tv`,
];

/** How many pictures a cut has. */
const count = ({ length, fps }) => Math.round(length * fps);
/** The pictures of one cut. A longer one may have left some behind it in the same folder. */
const input = (dir, cut) => [
  ...["-y", "-framerate", String(cut.fps), "-i", join(dir, "%06d.png")],
  ...["-frames:v", String(count(cut))],
];

/**
 * H.264, which everything plays. The file starts to play before all of it is there. `meant` is
 * "page" or "upload" (see TRANSFER).
 */
export async function mp4(dir, cut, out, { crf = 23, meant = "page" } = {}) {
  await run(settings().ffmpeg, [
    ...input(dir, cut),
    ...colours(meant),
    ...["-c:v", "libx264", "-preset", "veryslow", "-crf", String(crf), "-tune", "animation"],
    ...["-profile:v", "high", "-movflags", "+faststart", "-an", out],
  ]);
}

/** AV1 in WebM: a good deal smaller, for the browsers that know it. */
export async function webm(dir, cut, out, { crf = 33, meant = "page" } = {}) {
  await run(settings().ffmpeg, [
    ...input(dir, cut),
    ...colours(meant),
    ...["-c:v", "libsvtav1", "-preset", "4", "-crf", String(crf), "-g", String(cut.fps * 5)],
    ...["-svtav1-params", "tune=0:enable-overlays=1:scd=1", "-an", out],
  ]);
}
