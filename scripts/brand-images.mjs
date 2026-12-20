// Renders every brand image that is drawn from code:
//
//   - the favicon PNG, favicon.ico and the app icons in apps/web/public
//   - the social card: apps/web/public/og.png, and og.jpg, the lighter copy link previews load,
//     with og-es.jpg and og-tr.jpg, the same card in Spanish and in Turkish
//   - the titled images in design/images/titled: the product name and the
//     promise, set in the brand type on the generated paper backgrounds
//
//   node scripts/brand-images.mjs            # everything
//   node scripts/brand-images.mjs icon       # only files whose name contains "icon"
//
// The logo here is the same drawing as apps/web/src/components/mergen/logo-mark.tsx
// and apps/web/public/favicon.svg. Change the three together.
//
// It needs the web app's dev dependencies installed (Playwright with
// Chromium), which is why it loads them from apps/web.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(`${root}apps/web/package.json`);
const { chromium } = require("@playwright/test");

const images = `${root}design/images/`;
const web = `${root}apps/web/public/`;
const modules = `${root}apps/web/node_modules/`;
const sansFile = `${modules}@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2`;
// The letters of Turkish that the first file lacks: ı, ğ, ş and İ.
const sansMoreFile = `${modules}@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-ext-wght-normal.woff2`;
const monoFile = `${modules}@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2`;

// The same words as the site: the hero's title in apps/web/src/i18n/en/site/landing.ts and the
// footer's line in site/shell.ts.
const PROMISE = "Pay a phone number from the Stellar wallet you already have.";
const SHORT = "Pay a phone number.";
const NOTE = "A demo on the Stellar test network";

// The social card says it in each language of the site, in the words of that language's own
// files in apps/web/src/i18n: the same two lines, the name of the number field (app.ts) and the
// wallet of the hero's drawing (site/landing.ts). Change them together with those files.
const SOCIAL = {
  en: { promise: PROMISE, note: NOTE, number: "Phone number", wallet: "Stellar wallet" },
  es: {
    promise: "Paga a un número de teléfono desde la billetera Stellar que ya tienes.",
    note: "Una demo en la red de prueba de Stellar",
    number: "Teléfono",
    wallet: "Billetera Stellar",
  },
  tr: {
    promise: "Stellar cüzdanından bir telefon numarasına para gönder.",
    note: "Stellar test ağında bir deneme",
    number: "Telefon numarası",
    wallet: "Stellar cüzdanı",
  },
};

// The colours of apps/web/src/index.css.
const INK = "#17181a";
const PAPER = "#f5f3ee";
const CLAY = "#a94a26";
const PINE = "#1e5a47";
const MUTED = "#5e5b55";

const dataUrl = async (file, type) =>
  `data:${type};base64,${(await readFile(file)).toString("base64")}`;

/** The logo's drawing, as it sits on its ink tile: grid, arc, clay dot, pine square. */
const glyph = `
  <g fill="${PAPER}" opacity="0.2">
    <circle cx="16" cy="9" r="1.3" /><circle cx="9" cy="16" r="1.3" /><circle cx="16" cy="16" r="1.3" />
    <circle cx="23" cy="16" r="1.3" /><circle cx="16" cy="23" r="1.3" /><circle cx="23" cy="23" r="1.3" />
  </g>
  <path d="M9 23 C9 14.5 14.5 9 23 9" fill="none" stroke="${PAPER}" stroke-width="2.25" stroke-linecap="round" />
  <circle cx="9" cy="23" r="3.6" fill="#e59a74" />
  <rect x="19.5" y="5.5" width="7" height="7" rx="2" fill="#7fc4a8" />`;

/** The logo: a rounded ink tile. */
const tile = (size) => `
  <svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true" style="display:block">
    <rect width="32" height="32" rx="9" fill="${INK}" />${glyph}
  </svg>`;

/** An app icon: ink to the edges (the system rounds it). `scale` shrinks the drawing for a safe zone. */
const bleed = (size, scale = 1) => `
  <svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true" style="display:block">
    <rect width="32" height="32" fill="${INK}" />
    <g transform="translate(16 16) scale(${scale}) translate(-16 -16)">${glyph}</g>
  </svg>`;

const brand = (markSize) =>
  `<div class="brand" style="font-size:${Math.round(markSize * 0.64)}px;gap:${Math.round(markSize * 0.32)}px">${tile(markSize)}<span>Mergen</span></div>`;

/** A faint paper grain, like the site's background. */
const grain = `
  <svg width="100%" height="100%" style="position:absolute;inset:0;opacity:0.018;mix-blend-mode:multiply" aria-hidden="true">
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" /><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" /></filter>
    <rect width="100%" height="100%" filter="url(#grain)" />
  </svg>`;

/** The social card's drawing: a number card joined by the arc to a wallet chip. */
const cardFigure = ({ number, wallet }) => `
  <div style="position:absolute;left:748px;top:342px;width:64px;height:14px;border-radius:7px 7px 0 0;background:${CLAY}"></div>
  <div style="position:absolute;left:712px;top:352px;width:416px;height:196px;border-radius:28px;background:#f9f8f5;box-shadow:0 1px 0 rgb(23 24 26 / 0.04), 0 10px 28px -12px rgb(23 24 26 / 0.22);overflow:hidden;background-image:repeating-linear-gradient(to bottom, transparent 0 41px, #ebe8e1 41px 42px)">
    <div style="position:absolute;right:36px;top:38px;font-size:18px;color:${MUTED}">${number}</div>
    <div style="position:absolute;left:28px;top:86px;height:60px;padding:0 24px;display:flex;align-items:center;border-radius:30px;background:#f3e1d7;color:#8a3a1c;font-family:'IBM Plex Mono', monospace;font-weight:500;font-size:29px">+44 7700 900 215</div>
  </div>
  <svg width="1200" height="630" viewBox="0 0 1200 630" style="position:absolute;inset:0" aria-hidden="true">
    <path d="M790 438 C790 262 800 126 880 126" fill="none" stroke="#a09d96" stroke-width="2.25" stroke-linecap="round" />
  </svg>
  <div style="position:absolute;left:880px;top:96px;height:60px;padding:0 24px 0 13px;display:flex;align-items:center;gap:16px;border-radius:30px;background:#dcebe4;color:${PINE};font-size:23px;font-weight:600;letter-spacing:-0.01em">
    <span style="width:34px;height:34px;border-radius:10px;background:${PINE};display:grid;place-items:center">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="${PAPER}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-6.5" /></svg>
    </span>
    ${wallet}
  </div>`;

/**
 * The social card in one language: og.jpg in English, og-es.jpg and og-tr.jpg. The JPEG is what
 * link previews load (apps/web/src/lib/seo.ts); English keeps a PNG as well.
 */
const socialCard = (language) => {
  const words = SOCIAL[language];
  const files =
    language === "en"
      ? { file: `${web}og.png`, jpeg: `${web}og.jpg` }
      : { file: `${web}og-${language}.jpg` };
  return {
    ...files,
    language,
    width: 1200,
    height: 630,
    paper: PAPER,
    body: `
      ${grain}
      <div style="position:absolute;left:72px;top:62px">${brand(46)}</div>
      <h1 style="position:absolute;left:72px;top:198px;width:620px;font-size:62px;line-height:1.08">${words.promise}</h1>
      <p class="note" style="position:absolute;left:72px;bottom:62px;font-size:21px">${words.note}</p>
      ${cardFigure(words)}`,
  };
};

const titled = (file) => `${images}titled/${file}`;

/** Icons: one drawing on a transparent page, the size of the file. */
const icons = [
  { file: `${web}favicon-32.png`, size: 32, svg: tile(32) },
  { file: `${web}icons/icon-180.png`, size: 180, svg: bleed(180) },
  { file: `${web}icons/icon-192.png`, size: 192, svg: bleed(192) },
  { file: `${web}icons/icon-512.png`, size: 512, svg: bleed(512) },
  { file: `${web}icons/icon-1024.png`, size: 1024, svg: bleed(1024) },
  // The drawing stays inside the central circle a launcher may crop to.
  { file: `${web}icons/icon-maskable-512.png`, size: 512, svg: bleed(512, 0.8) },
];

/**
 * favicon.ico, for the readers that ask for that address whatever the page declares: the tile
 * of favicon-32.png, at 16 and at 32 px.
 */
const ico = { file: `${web}favicon.ico`, sizes: [16, 32] };

/** An .ico file: a list of pictures, and then each one as the PNG it already is. */
function icoFile(pictures) {
  const list = Buffer.alloc(6 + 16 * pictures.length);
  list.writeUInt16LE(1, 2); // an icon, not a cursor
  list.writeUInt16LE(pictures.length, 4);
  let start = list.length;
  pictures.forEach(({ size, png }, index) => {
    const at = 6 + 16 * index;
    list.writeUInt8(size, at); // width
    list.writeUInt8(size, at + 1); // height
    list.writeUInt16LE(1, at + 4); // colour planes
    list.writeUInt16LE(32, at + 6); // bits per pixel
    list.writeUInt32LE(png.length, at + 8);
    list.writeUInt32LE(start, at + 12);
    start += png.length;
  });
  return Buffer.concat([list, ...pictures.map(({ png }) => png)]);
}

/** Cards: type and the logo on a background. `bg` is a file in design/images, or none for plain paper. */
const cards = [
  socialCard("en"),
  socialCard("es"),
  socialCard("tr"),
  {
    file: titled("mergen-cover-1920x1080.png"),
    bg: "cover-1920x1080.png",
    width: 1920,
    height: 1080,
    body: `
      <div style="position:absolute;left:150px;top:116px">${brand(72)}</div>
      <h1 style="position:absolute;left:150px;top:316px;width:800px;font-size:92px">${PROMISE}</h1>
      <p class="note" style="position:absolute;left:150px;bottom:112px;font-size:30px">${NOTE}</p>`,
  },
  {
    file: titled("mergen-thumbnail-1280x720.png"),
    bg: "video-thumbnail-1280x720.png",
    width: 1280,
    height: 720,
    body: `
      <div style="position:absolute;left:72px;top:58px">${brand(54)}</div>
      <h1 style="position:absolute;left:740px;bottom:72px;width:480px;font-size:76px">${SHORT}</h1>`,
  },
  {
    file: titled("mergen-banner-1500x500.png"),
    bg: "social-banner-1500x500.png",
    width: 1500,
    height: 500,
    body: `
      <div style="position:absolute;left:96px;top:106px">${brand(52)}</div>
      <h1 style="position:absolute;left:96px;top:190px;width:440px;font-size:40px;line-height:1.1">${PROMISE}</h1>`,
  },
  {
    file: titled("mergen-card-1200x630.png"),
    bg: "og-background.png",
    width: 1200,
    height: 630,
    body: `
      <div style="position:absolute;left:72px;top:60px">${brand(50)}</div>
      <h1 style="position:absolute;left:72px;top:190px;width:600px;font-size:62px">${PROMISE}</h1>
      <p class="note" style="position:absolute;left:72px;bottom:60px;font-size:22px">${NOTE}</p>`,
  },
];

/** How a card is saved as a JPEG. */
const JPEG = { type: "jpeg", quality: 88 };

const only = process.argv[2];
const wanted = (file) => !only || file.includes(only);
const shown = (file) => file.slice(root.length);

const sans = await dataUrl(sansFile, "font/woff2");
const sansMore = await dataUrl(sansMoreFile, "font/woff2");
const mono = await dataUrl(monoFile, "font/woff2");
await mkdir(`${images}titled`, { recursive: true });
await mkdir(`${web}icons`, { recursive: true });
const browser = await chromium.launch();

/** Draws an icon and gives its PNG. With `file`, it is written there too. */
async function drawIcon({ size, svg, file }) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<!doctype html><style>html, body { margin: 0; background: transparent; }</style><body>${svg}</body>`,
  );
  const png = await page.screenshot({ path: file, omitBackground: true });
  await page.close();
  return png;
}

try {
  for (const icon of icons) {
    if (!wanted(icon.file)) continue;
    await drawIcon(icon);
    console.log(shown(icon.file));
  }
  if (wanted(ico.file)) {
    const pictures = [];
    for (const size of ico.sizes)
      pictures.push({ size, png: await drawIcon({ size, svg: tile(size) }) });
    await writeFile(ico.file, icoFile(pictures));
    console.log(shown(ico.file));
  }
  for (const card of cards) {
    if (!wanted(card.file)) continue;
    const page = await browser.newPage({
      viewport: { width: card.width, height: card.height },
      deviceScaleFactor: 1,
    });
    const background = card.bg
      ? `#efece6 url(${await dataUrl(images + card.bg, "image/png")}) center / cover no-repeat`
      : card.paper;
    await page.setContent(`<!doctype html>
      <html lang="${card.language ?? "en"}">
      <style>
        @font-face { font-family: "Schibsted Grotesk"; src: url(${sans}) format("woff2"); font-weight: 400 900; }
        @font-face { font-family: "Schibsted Grotesk"; src: url(${sansMore}) format("woff2"); font-weight: 400 900; unicode-range: U+0100-024F; }
        @font-face { font-family: "IBM Plex Mono"; src: url(${mono}) format("woff2"); font-weight: 500; }
        * { box-sizing: border-box; margin: 0; }
        body {
          width: ${card.width}px; height: ${card.height}px; position: relative; overflow: hidden;
          background: ${background};
          font-family: "Schibsted Grotesk", sans-serif; color: ${INK};
          -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision;
        }
        .brand { display: flex; align-items: center; font-weight: 600; letter-spacing: -0.02em; line-height: 1; }
        h1 { font-weight: 600; letter-spacing: -0.025em; line-height: 1.04; text-wrap: balance; }
        .note { color: ${MUTED}; font-weight: 450; }
      </style>
      <body>${card.body}</body>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: card.file, ...(card.file.endsWith(".jpg") ? JPEG : {}) });
    if (card.jpeg) await page.screenshot({ path: card.jpeg, ...JPEG });
    await page.close();
    console.log(shown(card.file));
  }
} finally {
  await browser.close();
}
