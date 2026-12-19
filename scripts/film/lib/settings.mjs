// Where the app runs, and where pictures and half-finished films are kept.

import { tmpdir } from "node:os";
import { join } from "node:path";

export function settings() {
  return {
    /** Any running copy of the app: `pnpm dev`, a local build, or the public site. */
    site: process.env.FILM_SITE ?? "http://localhost:5173",
    /** Outside the repository: a take is a few hundred megabytes of pictures. */
    work: process.env.FILM_WORK ?? join(tmpdir(), "mergen-film"),
    ffmpeg: process.env.FFMPEG ?? "ffmpeg",
    /** From libwebp, for the moving picture of the README (readme-loop.mjs). */
    img2webp: process.env.IMG2WEBP ?? "img2webp",
  };
}
