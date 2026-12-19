// Cuts the long film (about two and a half minutes) from the take of record-demo.mjs, with the
// drawn scenes of stage/demo.js in between, and writes it with its subtitles.
//
//   node scripts/film/demo.mjs <folder for the result>     the film, its subtitles, its picture
//   node scripts/film/demo.mjs --look                      only pictures of it, to look at
//
// The sentences are said twice on purpose: short on the picture, for somebody who watches
// without sound, and whole in the subtitles, for a voice.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mp4, poster, shoot, stills } from "./lib/render.mjs";
import { settings } from "./lib/settings.mjs";

const { work } = settings();
const source = join(work, "demo");
const root = fileURLToPath(new URL("../..", import.meta.url));
const takeOf = async (name) => JSON.parse(await readFile(join(source, name, "take.json"), "utf8"));
const take = { dani: await takeOf("dani"), client: await takeOf("client") };
const d = take.dani.marks;
const c = take.client.marks;

/* ------------------------------------------------------------------ the cut */

const { width: screen, height: screenHeight } = take.dani.screen;
/** The window that shows a part of a phone's screen, as large as it can be read. */
const BOX = { x: 1090, y: 112, width: 660, radius: 58 };
const zoom = BOX.width / screen;
const seen = (1080 - BOX.y) / zoom;
/** Where the window stands: just under the header, or at the very bottom, where the sheets are. */
const TOP = 62;
const BOTTOM = screenHeight - seen;

const clips = { dani: [], client: [] };
const pan = { dani: [{ at: 0, y: TOP }], client: [{ at: 0, y: TOP }] };
const focus = [{ at: 0, who: "nobody" }];
const captions = [];
const spoken = [];
const scenes = {};
let t = 0;

/** How long a calm voice takes to say something: a little over two and a half words a second. */
const wordsTake = (text) => Math.max(1.7, text.split(/\s+/).length / 2.65 + 0.35);

/** Shows a piece of a take next, and moves on by as long as it lasts. */
function show(name, from, to, { speed = 1, stay = 0 } = {}) {
  clips[name].push({ at: t, from, to, speed });
  t += (to - from) / speed + stay;
}
/** Turns to a phone, or to none. The other one is gone before it is there. */
function look(who, y) {
  focus.push({ at: t, who });
  t += who === "nobody" ? 0.25 : 0.2;
  if (y !== undefined) pan[who].push({ at: t, y, over: 0.01 });
}
/** The same phone a while later: it goes for a moment and comes back. */
function later(who, y) {
  look("nobody");
  look(who, y);
}
/** Moves the window to another part of the screen. */
const move = (name, y, { after = 0, over = 0.55 } = {}) =>
  pan[name].push({ at: t + after, y, over });
/** A sentence on the picture, short enough to read while something happens. */
const say = (text, more, after = 0, place) => captions.push({ at: t + after, text, more, place });
/** The same in whole words, for the subtitles and the voice. */
const tell = (text, after = 0) => {
  const last = spoken.at(-1);
  const at = Math.max(t + after, last ? last.to + 0.2 : 0);
  spoken.push({ at, to: at + wordsTake(text), text });
};
/** Stays on the picture until what was told has been said. */
const hear = (rest = 0.35) => {
  t = Math.max(t, spoken.at(-1).to + rest);
};

// 1. The problem.
say("Dani edits video in Medellín.", "Clients abroad pay them in digital dollars.");
tell(
  "This is Dani. They edit video in Medellín, and clients abroad pay them in digital dollars.",
  0.4,
);
hear();
const changed = t;
say("In March, Dani changed wallets.", "One client still had the old address.");
tell("In March, Dani changed wallets. One client still had the old address.", 0.1);
hear(0);
const astray = t - 0.9;
t += 0.2;
say("The payment went there.", "An address always leads to the same wallet.");
tell("So the next payment went to the old wallet.", 0.1);
hear(0.9);
scenes.problem = { from: 0, to: t, changed, astray };

// 2. A number in place of an address.
say("Give people your number, not an address.", "One press and a fingerprint.", 0.1);
tell("With Mergen, Dani gives people a number, not an address.", 0.3);
t += 0.1;
look("dani", BOTTOM);
show("dani", d.start - 0.5, d.start - 0.05, { stay: 1.5 });
show("dani", d.start - 0.05, d.start + 0.3, { speed: 0.7 });
tell("One press and one fingerprint make a wallet, find a free number, and link the two.", -0.4);
/** From the card at the top of the first screen to the last of its three steps. */
move("dani", 114, { after: -0.1 });
show("dani", d.start + 0.3, d.hasWallet + 0.05, { speed: 0.5 });
show("dani", d.hasWallet + 0.05, d.hasNumber, { speed: 0.3 });
// The digits roll as fast as they do in the app, and then there is time to read them.
show("dani", d.hasNumber, d.hasNumber + 0.72, { speed: 0.9, stay: 1.1 });
move("dani", TOP, { after: -0.15 });
say("The number now leads to Dani.", "The link is on Stellar. The number itself is not.", 0.15);
tell("The link is kept on Stellar. The phone number itself is not.", 0.4);
show("dani", d.linked - 0.05, d.seen - 0.1, { speed: 0.9 });
hear(0.5);

// 3. A client pays it.
say("A client types the number.", "Three pictures show who it is. Dani sees the same three.", 0.1);
tell("A client types the number, and sees three pictures. Dani has the same three.", 0.3);
look("client", TOP);
show("client", c.type1 - 0.5, c.found1 + 1.6, { speed: 0.9 });
hear(0.5);
say(
  "The client pays from their own wallet.",
  "Stellar checks the number again, inside the payment.",
  0.15,
);
tell(
  "The client pays from their own wallet. Stellar checks the number again, inside the payment.",
  0.3,
);
move("client", BOTTOM, { after: 0.12 });
show("client", c.review1 - 0.05, c.send1 - 0.02, { speed: 0.85, stay: 1.7 });
show("client", c.send1 - 0.02, c.send1 + 0.9, { speed: 0.9 });
show("client", c.sent1 - 0.15, c.sent1 + 1.2);
hear(0.2);
say("The money is in Dani’s wallet.", undefined, 0.25);
tell("A moment later, the money is in Dani’s wallet.", 0.3);
look("dani", TOP);
show("dani", d.arrived1 - 0.25, d.arrived1 + 1.2);
move("dani", 262, { over: 0.7 });
show("dani", d.arrived1 + 1.2, d.arrived1 + 2.4, { stay: 0.9 });
hear();

// 4. Dani changes wallets.
say("Dani changes wallets again.", undefined, 0.1);
tell("Then Dani changes wallets again. The number stays, and so do the pictures.", 0.2);
later("dani", TOP);
move("dani", BOTTOM, { after: 0.3 });
show("dani", d.change - 0.25, d.choose + 0.3, { speed: 0.8 });
move("dani", TOP, { after: -0.3 });
show("dani", d.choose + 0.3, d.moved - 0.1, { speed: Math.max(0.75, (d.moved - d.choose) / 2.2) });
say("The number stays. So do the pictures.", undefined, 0.15);
show("dani", d.moved - 0.1, d.moved + 2.3, { speed: 0.9, stay: 1.2 });
hear();
say("The client pays the same number.", "The app tells them who it is.", 0.1);
tell("The client pays the same number. The app says: the same person, with a new wallet.", 0.3);
look("client", TOP);
show("client", c.type2 - 0.4, c.found2 + 1.5, { speed: 1.15 });
hear(0.4);
move("client", BOTTOM, { after: 0.12 });
show("client", c.review2 - 0.05, c.send2 - 0.02, { speed: 0.95, stay: 0.6 });
show("client", c.send2 - 0.02, c.send2 + 0.5);
show("client", c.sent2 - 0.15, c.sent2 + 0.8);
say("It arrives in the new wallet.", "Nobody had to send a new address.", 0.25);
tell("It arrives in the new wallet. Nobody had to send a new address.", 0.3);
look("dani", TOP);
show("dani", d.arrived2 - 0.25, d.arrived2 + 2.2);
hear();

// 5. Every month.
say(
  "Make it monthly, with one press.",
  "The money stays in the payer’s wallet until each payment.",
  0.1,
);
tell(
  "The client can make it monthly. The money stays in their own wallet until each payment.",
  0.3,
);
look("client", BOTTOM);
show("client", c.repeat - 0.6, c.repeat + 0.8, { speed: 0.6 });
show("client", c.repeats - 0.15, c.repeats + 1.6);
hear(0.2);
say("It follows the person.", "It pays the wallet Dani has that day, and it can be stopped.", 0.15);
tell("It follows Dani to any wallet, and it can be stopped at any time.", 0.3);
later("client", TOP);
show("client", c.activity + 0.45, c.activity + 2.2);
hear(0.6);

// 6. Dani turns the number off while a payment is waiting.
say("Dani can turn the number off.", "Here a payment is already waiting.", 0.1);
tell("Dani can turn the number off at any time. Here, a payment is already waiting.", 0.3);
later("client", BOTTOM);
show("client", c.waiting - 0.4, c.waiting, { stay: 2.6 });
look("dani", BOTTOM);
show("dani", d.off + 0.6, d.slide + 0.95, { speed: 0.75 });
move("dani", TOP, { after: -0.1 });
show("dani", d.isOff - 0.6, d.isOff + 1.4, { stay: 0.5 });
hear(0.2);
say("The payment pays nobody.", "Nothing was sent.", 0.5);
tell("Now that payment pays nobody. Nothing was sent.", 0.5);
look("client", BOTTOM);
show("client", c.send3 - 0.5, c.send3 + 0.35, { speed: 0.8 });
show("client", c.nothing - 0.2, c.nothing + 1.8);
hear(0.5);

// 7. Somebody else gets the number.
say("Later, somebody else gets the number.", "The pictures change.", 0.1);
tell("Later, somebody else may get that number. Then the pictures change.", 0.2);
later("client", TOP);
show("client", c.type4 - 0.4, c.found4 + 1.5, { speed: 1.05 });
hear(0.5);
move("client", BOTTOM, { after: 0.1 });
say("The app stops and asks.", undefined, 0.2);
tell("The app stops, and asks before any money moves.", 0.3);
show("client", c.review4 - 0.05, c.stopped + 2.2, { speed: 0.9 });
hear(0.7);

// 8. For somebody who builds an app. The call is read from the example, as it runs there.
/** The name of the packages on npm. */
const SCOPE = "@mergenpay";
const pay = await readFile(join(root, "examples/quickstart/pay.mjs"), "utf8");
const lines = pay.trimEnd().split("\n");
const call = lines.slice(lines.findIndex((line) => line.includes("await payPhoneNumber(")));
const beside = { width: 640 };
say(
  "Any app can do this.",
  "One function finds the person, checks the price and pays.",
  0.2,
  beside,
);
tell("Any app can do this. One function finds the person, checks the price, and pays.", 0.4);
look("nobody");
const code = t;
t += 8.6;
scenes.code = {
  from: code,
  to: t,
  types: 3.6,
  answers: 4.6,
  lines: [`import { payPhoneNumber } from "${SCOPE}/sdk";`, "", ...call],
  command: "node pay.mjs",
  output: [
    "8.5064578 XLM to turtle, balloon, clover",
    "paid https://stellar.expert/explorer/testnet/tx/693ed22900fd011952706bc18647831c9189b2c5ec0c996f7572bbf6900906a0",
  ],
};
say(
  "Or look a number up in a terminal.",
  "Nobody is told which number you asked for.",
  0.1,
  beside,
);
tell("And one command shows who is behind a number.", 0.3);
const find = t + 0.2;
t += 6.6;
scenes.find = {
  from: find,
  to: t,
  types: 0.5,
  answers: 2.1,
  command: `npx ${SCOPE}/cli find +447700900100`,
  output: [
    "Linked to a wallet.",
    "  Pictures  🐢 🎈 🍀  turtle, balloon, clover",
    "  Person    has had this number since 18 December 2026",
    "  Wallet    GCJDXJQD6QJZWE2HU65BKW7GA45W35FZUQX27VZIH3AAJP63MD4H2DU6",
    "            behind this number since 18 December 2026",
    "  Ends      18 March 2027, unless its owner renews it",
  ],
};

// 9. How it is built.
const stellar = t;
captions.push({
  at: t + 0.1,
  text: "Built on Stellar.",
  more: "Three contracts on the test network. None of them holds the money.",
  place: { x: 120, y: 138, width: 1680, anchor: "top" },
});
tell("It runs on Stellar’s test network. One contract says which wallet a number leads to.", 0.3);
/** When the voice gets to each of the cards, and to the two lines under them. */
const heard = [0];
const next = () => heard.push(spoken.at(-1).to + 0.2 - stellar);
next();
tell("One pays, and checks the number and the price inside the payment.");
next();
tell("One makes the monthly payments.");
next();
tell("And a wallet that takes standard Stellar addresses can pay a number as it is.");
hear(0.7);
scenes.stellar = { from: stellar, to: t, heard };

// 10. The last card.
captions.push({ at: t, text: "" });
tell("Mergen. Pay a phone number from the Stellar wallet you already have.", 0.7);
scenes.last = { from: t, to: t + 60, stays: true };
hear(2.4);
const length = Math.ceil(t * 60) / 60;

/* --------------------------------------------------------------- the stage */

const phone = (name, label) => ({
  box: { ...BOX, height: 1080 - BOX.y + 80 },
  zoom,
  label,
  folder: pathToFileURL(join(source, name)).href,
  take: take[name],
  clips: clips[name],
  pan: pan[name],
});
const cut = {
  size: [1920, 1080],
  fps: 60,
  length,
  mode: "swap",
  phones: {
    dani: phone("dani", "Dani’s phone"),
    client: phone("client", "The client’s phone"),
  },
  focus,
  captions: captions.sort((a, b) => a.at - b.at),
  caption: { x: 120, y: 560, width: 800, size: 74, line: 84, anchor: "middle" },
  scenes,
};

/** The picture that a video site shows before the film: the promise, and the moment it is about. */
const thumbnail = {
  ...cut,
  phones: {
    ...cut.phones,
    dani: {
      ...cut.phones.dani,
      label: undefined,
      clips: [{ at: 0, from: d.moved + 2.2, to: d.moved + 2.2 }],
      pan: [{ at: 0, y: TOP }],
    },
  },
  focus: [{ at: 0, who: "dani" }],
  captions: [{ at: 0, text: "Pay a phone number, not an address." }],
  caption: { ...cut.caption, size: 112, line: 122, width: 900 },
  scenes: Object.fromEntries(Object.entries(scenes).map(([k, v]) => [k, { ...v, from: 9e9 }])),
};

/* ----------------------------------------------------------- the subtitles */

const stamp = (s) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const two = (n) => String(n).padStart(2, "0");
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, "0")}`;
};
const subtitles = spoken.map(({ at, to, text }) => ({ from: at, to: Math.min(to, length), text }));
const srt = subtitles
  .map(({ from, to, text }, i) => `${i + 1}\n${stamp(from)} --> ${stamp(to)}\n${text}\n`)
  .join("\n");

const minutes = `${Math.floor(length / 60)}:${String(Math.round(length % 60)).padStart(2, "0")}`;
console.log(`The long film: ${minutes}`);
await writeFile(join(work, "demo.json"), JSON.stringify({ length, subtitles }, null, 2));

if (process.argv.includes("--look")) {
  const step = Number(process.argv[process.argv.indexOf("--look") + 1]) || 2.5;
  const moments = [];
  for (let at = 0.8; at < length; at += step) moments.push(at);
  const files = await stills(cut, moments, work, { page: "demo.html", type: "jpeg" });
  console.log(`${files.length} pictures in ${dirname(files[0])}`);
} else {
  const out = process.argv[2] ?? work;
  await mkdir(out, { recursive: true });
  const shots = join(work, "shots-demo");
  await shoot(cut, shots, { page: "demo.html" });
  // It stands on its own, on a video site.
  await mp4(shots, cut, join(out, "mergen-demo-en.mp4"), { crf: 19, meant: "upload" });
  await writeFile(join(out, "mergen-demo-en.srt"), srt);
  await poster(thumbnail, join(out, "mergen-demo-en.jpg"), {
    page: "demo.html",
    at: 1,
    width: 1280,
    quality: 92,
  });
  console.log(`Written to ${out}`);
}
