// The loop of the landing page as a moving picture for the README: the wide English film, made
// smaller, as an animated WebP that GitHub shows in place.
//
//   node scripts/film/readme-loop.mjs [out.webp]      docs/media/mergen-loop.webp by default
//
// It starts from the film itself (apps/web/public/video/mergen-loop-en.mp4), so make that first
// (loop.mjs en wide). ffmpeg makes the pictures smaller and fewer; img2webp, from libwebp, makes
// the file, at the best quality that stays under the limit.

import { execFile } from "node:child_process";
import { mkdir, readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { settings } from "./lib/settings.mjs";

const WIDTH = 960;
/**
 * Pictures a second. libwebp leaves a square of the picture before wherever a change is smaller
 * than the quality allows, and the film fades a lot: within this size, twelve a second need a
 * quality low enough to leave a pattern of squares, while eight keep every picture clean.
 */
const FPS = 8;
/** A whole picture every one or two seconds, which clears whatever small changes left behind. */
const KEYS = ["-kmin", String(FPS), "-kmax", String(2 * FPS)];
const LIMIT = 600_000;
/** From the best quality down, until the file fits. */
const QUALITIES = [80, 78, 76, 74, 72, 70, 66, 62];

const run = promisify(execFile);
const root = fileURLToPath(new URL("../..", import.meta.url));
const { work, ffmpeg, img2webp } = settings();
const film = join(root, "apps/web/public/video/mergen-loop-en.mp4");
const out = process.argv[2] ?? join(root, "docs/media/mergen-loop.webp");
// A folder of its own every time, so no picture of an earlier film is left in it.
const pictures = join(
  work,
  `readme-loop-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`,
);

await mkdir(pictures, { recursive: true });
// The film says its colours are sRGB in BT.709's YUV: read back the same way, nothing shifts.
await run(ffmpeg, [
  ...["-v", "error", "-y", "-i", film],
  "-vf",
  `fps=${FPS},scale=${WIDTH}:-2:in_range=tv:in_color_matrix=bt709:out_range=pc` +
    ":flags=lanczos+accurate_rnd+full_chroma_int,format=rgb24",
  join(pictures, "%04d.png"),
]);
const files = (await readdir(pictures)).sort().map((name) => join(pictures, name));

for (const quality of QUALITIES) {
  await run(img2webp, [
    ...["-loop", "0", ...KEYS, "-lossy", "-q", String(quality), "-m", "6", "-sharp_yuv"],
    ...["-d", String(Math.round(1000 / FPS)), ...files, "-o", out],
  ]);
  const { size } = await stat(out);
  console.log(`quality ${quality}: ${Math.round(size / 1000)} KB`);
  if (size <= LIMIT) {
    console.log(`${relative(root, out)}: ${files.length} pictures, ${Math.round(size / 1000)} KB`);
    process.exit(0);
  }
}
throw new Error(`Even at quality ${QUALITIES.at(-1)} it is over ${LIMIT / 1000} KB.`);
