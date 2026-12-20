// Cuts the loop of the landing page from a take (record-loop.mjs) and writes the files that the
// site shows.
//
//   node scripts/film/loop.mjs en|tr|es wide|tall         the film, its two files and its picture
//   node scripts/film/loop.mjs en|tr|es wide|tall --look  only pictures of it, to look at
//
// The first and the last moment are the same, so it can run round and round. Nothing of the app
// is changed here: waiting is cut out, and some of the typing runs faster.

import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mp4, poster, shoot, stills, webm } from "./lib/render.mjs";
import { settings } from "./lib/settings.mjs";
import { LANGUAGES } from "./lib/words.mjs";

const language = LANGUAGES.includes(process.argv[2]) ? process.argv[2] : "en";
const shape = process.argv[3] === "tall" ? "tall" : "wide";
const onlyLook = process.argv.includes("--look");
const root = fileURLToPath(new URL("../..", import.meta.url));
const { work } = settings();
const source = join(work, `loop-${language}`);

const { pictures } = await import(
  pathToFileURL(join(root, `apps/web/src/i18n/${language}/site/landing.ts`)).href
);
const CAPTIONS = {
  en: [
    "Someone pays your phone number.",
    "The pictures show it is you.",
    "It arrives in your wallet.",
    "You change wallets.",
    "Your number stays.",
    "The next payment goes to the new wallet.",
  ],
  tr: [
    "Biri numarana para gönderiyor.",
    "Resimler sen olduğunu gösteriyor.",
    "Para cüzdanına geliyor.",
    "Cüzdanını değiştiriyorsun.",
    "Numaran kalıyor.",
    "Sonraki para yeni cüzdanına gidiyor.",
  ],
  es: [
    "Alguien le paga a tu número.",
    "Las imágenes muestran que eres tú.",
    "Llega a tu billetera.",
    "Cambias de billetera.",
    "Tu número se queda.",
    "El próximo pago va a la billetera nueva.",
  ],
}[language];

const takeOf = async (name) => JSON.parse(await readFile(join(source, name, "take.json"), "utf8"));
const take = { payer: await takeOf("payer"), owner: await takeOf("owner") };
const p = take.payer.marks;
const o = take.owner.marks;

/* ------------------------------------------------------------------ the cut */

const clips = { payer: [], owner: [] };
const captions = [{ at: 0, text: CAPTIONS[0] }];
const focus = [{ at: 0, who: null }];
const threads = [];
/** Shows a piece of a take from `at` on, and answers when it has been shown. */
function show(name, at, from, to, { speed = 1, fade = 0, letGo } = {}) {
  clips[name].push({ at, from, to, speed, fade, letGo });
  return at + (to - from) / speed;
}
const say = (at, n, more) => captions.push({ at, text: CAPTIONS[n], ...more });
const look = (at, who) => focus.push({ at, who });

const START = { payer: p.type1 - 0.35, owner: 0.2 };
show("owner", 0, START.owner, START.owner);

// Someone types the number. The pictures of the person come up.
look(0.35, "payer");
let t = show("payer", 0, START.payer, p.found1 + 0.35, { speed: 1.4 });
say(t - 0.2, 1);
// They look, go on, and hold to send.
t = show("payer", t + 0.45, p.review1 - 0.05, p.sending1 + 0.45, {
  speed: 1.25,
  letGo: p.sending1 - 0.25,
});
say(t + 0.12, 2);
t = show("payer", t, p.sent1 - 0.1, p.sent1 + 0.7);

// The money arrives on the other phone.
threads.push({ at: t - 0.1 });
look(t, "owner");
t = show("owner", t + 0.65, o.arrived1 - 0.08, o.arrived1 + 1.4);

// The person who is paid changes wallets. This is the moment the film is about, so it is the
// slowest one: the old wallet, then the new one, while the number and the pictures stand still.
say(t + 0.1, 3);
const opened = t + 0.15;
t = show("owner", opened, o.change - 0.05, o.choose + 0.3, { speed: 1.15 });
const chosen = t;
// The move waits for the network, longer on some days than on others: however long it took,
// the film gives the wait a second at most, so the loop stays under twenty.
const waited = o.moved - 0.1 - (o.choose + 0.3);
t = show("owner", t, o.choose + 0.3, o.moved - 0.1, { speed: Math.max(0.8, waited) });
say(t + 0.2, 4);
t = show("owner", t, o.moved - 0.1, o.moved + 1.85, { speed: 0.95 });

// The next payment finds them in the new wallet.
look(t, "payer");
t = show("payer", t + 0.05, p.type2 - 0.7, p.found2 + 0.5, { speed: 2.4, fade: 0.28 });
say(t - 0.25, 5);
t = show("payer", t + 0.75, p.review2 - 0.05, p.sending2 + 0.2, {
  speed: 1.75,
  letGo: p.sending2 - 0.3,
});
t = show("payer", t, p.sent2 - 0.1, p.sent2 + 0.55);
threads.push({ at: t - 0.1 });
look(t, "owner");
t = show("owner", t + 0.65, o.arrived2 - 0.08, o.arrived2 + 1.15);

// Back to the first picture.
const END = 0.5;
look(t, null);
show("payer", t, START.payer, START.payer, { fade: END });
show("owner", t, START.owner, START.owner, { fade: END });
say(t - 0.05, 0, { fade: true });
const length = Math.ceil((t + END + 0.1) * 60) / 60;

/* ---------------------------------------------------------------- the stage */

const folderOf = (name) => pathToFileURL(join(source, name)).href;
// Half as many pictures are enough for a small screen, and a quarter less to load on the way.
const base = { length, fps: shape === "tall" ? 30 : 60, captions, focus };

/** Two phones beside the words. */
function wide() {
  const { width: screen, height: screenHeight } = take.payer.screen;
  const height = 1004;
  const zoom = height / screenHeight;
  const width = Math.round(screen * zoom);
  const top = 148;
  const left = { payer: 842, owner: 1346 };
  const phone = (name, label) => ({
    box: { x: left[name], y: top, width, height, radius: 54 },
    zoom,
    label,
    folder: folderOf(name),
    take: take[name],
    clips: clips[name],
  });
  const middle = (name) => left[name] + width / 2;
  const arc = { from: [middle("payer"), 80], to: [middle("owner"), 80], top: 24 };
  return {
    ...base,
    mode: "beside",
    size: [1920, 1200],
    phones: {
      payer: phone("payer", pictures.figure.payerPhone),
      owner: phone("owner", pictures.figure.yourPhone),
    },
    threads: threads.map((thread) => ({ ...thread, ...arc })),
    caption: { x: 104, y: 630, width: 650, size: 84, line: 92, anchor: "middle" },
  };
}

/** One phone at a time, close enough to read on a phone. */
function tall() {
  const width = 900;
  const { width: screen, height: screenHeight } = take.payer.screen;
  const zoom = width / screen;
  const y = 316;
  const seen = 1350 - y;
  /** How far down the screen the window starts, so that a sheet at the bottom is in it. */
  const sheet = screenHeight - seen / zoom;
  const card = 62;
  const pan = { payer: [], owner: [] };
  const at = (name, when, where, over = 0.5) => pan[name].push({ at: when, y: where, over });
  at("payer", 0, card);
  at("payer", clips.payer[1].at + 0.05, sheet);
  at("payer", clips.payer[3].at, card, 0.01);
  at("payer", clips.payer[4].at + 0.05, sheet);
  at("payer", clips.payer.at(-1).at, card, 0.01);
  // Money arrives at the bottom of the screen: the wallet, the list and the toast are there. The
  // window moves while the phone is still out of the picture, so it comes in at that part.
  at("owner", 0, card);
  at("owner", clips.owner[1].at - 0.7, sheet, 0.01);
  at("owner", opened + 0.05, sheet);
  at("owner", chosen - 0.25, card);
  at("owner", clips.owner[5].at - 0.7, sheet, 0.01);
  const phone = (name, side) => ({
    box: { x: 90, y, width, height: seen + 80, radius: 72 },
    zoom,
    side,
    folder: folderOf(name),
    take: take[name],
    clips: clips[name],
    pan: pan[name],
  });
  return {
    ...base,
    size: [1080, 1350],
    mode: "slide",
    // There is room for one phone, so somebody is always in the picture.
    focus: focus.map((entry) => ({ ...entry, who: entry.who ?? "payer" })),
    phones: { payer: phone("payer", -1), owner: phone("owner", 1) },
    caption: { x: 90, y: 268, width: 900, size: 76, line: 84, anchor: "bottom" },
  };
}

const cut = shape === "tall" ? tall() : wide();
const name = `mergen-loop-${language}${shape === "tall" ? "-tall" : ""}`;
console.log(`${name}: ${length.toFixed(1)} s`);

if (onlyLook) {
  const moments = Array.from({ length: 24 }, (_, i) => (i * (length - 0.05)) / 23);
  const files = await stills(cut, moments, work, { type: "jpeg" });
  console.log(`${files.length} pictures in ${dirname(files[0])}`);
} else {
  const shots = join(work, `shots-${name}`);
  await shoot(cut, shots);
  const out = join(root, "apps/web/public/video");
  await mkdir(out, { recursive: true });
  await webm(shots, cut, join(out, `${name}.webm`));
  await mp4(shots, cut, join(out, `${name}.mp4`));
  await poster(cut, join(out, `${name}.webp`), { width: shape === "tall" ? 780 : 1600 });
  console.log(`Written to ${dirname(join(out, name))}`);
}
