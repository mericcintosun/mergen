/**
 * The scenes of the long film that are drawn and not filmed. They sit on the same stage as the
 * phones (stage.js) and follow the same rule: everything is worked out from the time, so any
 * moment can be drawn on its own.
 *
 * `cut.scenes` says when each one is there: { problem, code, find, stellar, last }, each with
 * `from`, `to` and what it shows.
 */

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, p) => a + (b - a) * p;
const ease = (p) => {
  const q = clamp(p);
  return 1 - (1 - q) ** 3;
};
/** From 0 to 1, starting at `at` and lasting `over` seconds. */
const since = (t, at, over = 0.5) => ease((t - at) / over);

const stage = document.getElementById("stage");
const el = (html, parent) => {
  const holder = document.createElement("div");
  holder.innerHTML = html.trim();
  const node = holder.firstElementChild;
  parent.append(node);
  return node;
};

const WALLET = `<span class="sign"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg></span>`;

/** The mark of the product, as in components/brand/logo-mark.tsx. */
const MARK = `<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#17181a"/>
  <g fill="#f5f3ee" opacity="0.2"><circle cx="16" cy="9" r="1.3"/><circle cx="9" cy="16" r="1.3"/>
  <circle cx="16" cy="16" r="1.3"/><circle cx="23" cy="16" r="1.3"/><circle cx="16" cy="23" r="1.3"/>
  <circle cx="23" cy="23" r="1.3"/></g>
  <path d="M9 23C9 14.5 14.5 9 23 9" fill="none" stroke="#f5f3ee" stroke-width="2.25" stroke-linecap="round"/>
  <circle cx="9" cy="23" r="3.6" fill="#e59a74"/><rect x="19.5" y="5.5" width="7" height="7" rx="2" fill="#7fc4a8"/></svg>`;

const scenes = {};
let cut = null;

/** A curve between two points, with a bead on it that turns from clay to pine. */
function thread(parent) {
  const svg = el(
    `<svg class="thread" viewBox="0 0 1920 1080"><path fill="none" stroke="#17181a"
      stroke-width="3" stroke-linecap="round"/><circle r="12"/></svg>`,
    parent,
  );
  const [path, bead] = svg.children;
  return (from, to, top, age) => {
    const shown = age > 0 && age < 99;
    svg.style.opacity = shown ? String(clamp(age / 0.1)) : "0";
    if (!shown) return;
    const point = (p) => {
      const q = 1 - p;
      const cx = (from[0] + to[0]) / 2;
      const cy = 2 * top - (from[1] + to[1]) / 2;
      return [
        q * q * from[0] + 2 * q * p * cx + p * p * to[0],
        q * q * from[1] + 2 * q * p * cy + p * p * to[1],
      ];
    };
    const drawn = ease(age / 0.6);
    const points = Array.from({ length: 61 }, (_, i) => point((i / 60) * drawn));
    path.setAttribute("d", `M${points.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L")}`);
    path.style.opacity = "0.35";
    const ride = clamp((age - 0.35) / 1.0);
    const smooth = ride * ride * (3 - 2 * ride);
    const [x, y] = point(Math.min(smooth, drawn));
    bead.setAttribute("cx", x.toFixed(1));
    bead.setAttribute("cy", y.toFixed(1));
    const turned = clamp((smooth - 0.7) / 0.3);
    const channel = (a, b) => Math.round(mix(a, b, turned));
    bead.setAttribute("fill", `rgb(${channel(169, 30)} ${channel(74, 90)} ${channel(38, 71)})`);
    bead.style.opacity = age > 0.25 ? "1" : "0";
  };
}

/* ------------------------------------------------------------- the problem */

function buildProblem(root) {
  const client = el(
    `<div class="card" style="left:960px;top:520px;width:400px;height:232px;padding:34px 38px">
      <h3>Client</h3><p style="margin-top:14px;font-size:24px">Dani’s address</p>
      <p class="mono" style="color:#17181a;font-size:29px">GBQ7…X4KD</p></div>`,
    root,
  );
  const dani = el(
    `<div class="card" style="left:1460px;top:460px;width:372px;height:292px;padding:34px 38px">
      <h3>Dani</h3></div>`,
    root,
  );
  const first = el(
    `<div class="chip" style="left:1498px;top:560px">${WALLET}<span class="label">Wallet</span></div>`,
    root,
  );
  const second = el(
    `<div class="chip" style="left:1498px;top:560px">${WALLET}<span>New wallet</span></div>`,
    root,
  );
  const good = el(
    `<div class="money" style="left:1512px;top:654px;color:#174a3a">+$400</div>`,
    root,
  );
  const none = el(`<div class="money" style="left:1512px;top:654px;color:#5e5b55">$0</div>`, root);
  const lost = el(
    `<div class="money" style="left:1512px;top:250px;color:#b42318">$400</div>`,
    root,
  );
  const [pays, misses] = [thread(root), thread(root)];
  const label = first.querySelector(".label");

  // In the scene's own seconds: paid, then a new wallet, then the payment that went astray.
  const { changed, astray } = cut.scenes.problem;
  return (s) => {
    client.style.opacity = String(since(s, 0.35));
    dani.style.opacity = String(since(s, 0.6));
    pays([1360, 600], [1490, 594], 520, s < changed ? s - 1.4 : 99);
    good.style.opacity = String(Math.min(since(s, 2.75, 0.3), 1 - since(s, changed, 0.3)));

    // The old wallet leaves Dani's card and loses its colour. A new one takes its place.
    const left = clamp((s - changed - 0.3) / 0.8);
    const gone = left * left * (3 - 2 * left);
    first.style.opacity = String(since(s, 0.6));
    first.style.transform = `translateY(${mix(0, -396, gone)}px)`;
    first.style.background = gone > 0.5 ? "#ece9e2" : "";
    first.style.color = gone > 0.5 ? "#5e5b55" : "";
    label.textContent = gone > 0.5 ? "Old wallet" : "Wallet";
    const arrived = since(s, changed + 1.35, 0.5);
    second.style.opacity = String(arrived);
    second.style.transform = `translateY(${(1 - arrived) * 16}px)`;

    misses([1160, 516], [1488, 198], 150, s - astray);
    lost.style.opacity = String(since(s, astray + 1.4, 0.3));
    none.style.opacity = String(since(s, astray + 2.1, 0.3));
  };
}

/* ---------------------------------------------------------------- the code */

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Clay for the phone number and pine for the wallet. The rest is ink. */
const inked = (line) =>
  escape(line)
    .replace(/(&quot;|")?\+447700900100(&quot;|")?/g, (m) => `<span class="number">${m}</span>`)
    .replace(
      /payer\.publicKey\(\)|signWithKey\(payer\)/g,
      (m) => `<span class="wallet">${m}</span>`,
    );

function buildTerminal(root, { lines, command, output }, place) {
  const card = el(`<div class="code" style="${place}"></div>`, root);
  for (const line of lines ?? []) el(`<div class="row">${inked(line) || "&nbsp;"}</div>`, card);
  if (lines) el(`<div class="rule"></div>`, card);
  const typed = el(
    `<div class="row ${lines ? "" : "command"}"><span class="quiet">$ </span><span></span></div>`,
    card,
  );
  const rows = output.map((line) => el(`<div class="row">${inked(line) || "&nbsp;"}</div>`, card));
  return (s, { types, answers }) => {
    card.style.opacity = String(since(s, 0.35));
    card.style.transform = `translateY(${(1 - since(s, 0.35)) * 18}px)`;
    const letters = Math.round(command.length * clamp((s - types) / (command.length * 0.032)));
    typed.lastElementChild.innerHTML = inked(command.slice(0, letters));
    rows.forEach((row, i) => (row.style.opacity = String(since(s, answers + i * 0.12, 0.25))));
  };
}

/* ---------------------------------------------------------- how it is built */

function buildStellar(root) {
  const cards = [
    [
      "Directory contract",
      "Says which wallet a number leads to. It holds a mark for the person, and no phone number.",
    ],
    [
      "Pay contract",
      "Asks the directory again and checks Reflector’s live price, all inside the payment.",
    ],
    [
      "Mandate contract",
      "Payments every month, and AI assistants with a limit. They follow the person.",
    ],
  ].map(([title, text], i) =>
    el(
      `<div class="card" style="left:${120 + i * 570}px;top:452px;width:540px;height:268px;padding:42px 44px">
        <h3>${title}</h3><p style="margin-top:18px">${text}</p></div>`,
      root,
    ),
  );
  const rows = el(
    `<div class="rows" style="left:124px;top:784px;width:1680px">
      <div><b>Passkeys</b> make a wallet that opens with a fingerprint and comes back on the next visit.</div>
      <div><b>Wallets that take standard Stellar addresses</b> can pay a number as they are:
        <span class="mono" style="font-size:26px;color:#8a3a1c">+447700900100*mergen-pi.vercel.app</span></div>
    </div>`,
    root,
  );
  // All of it is there from the start, and what is being said stands out.
  return (s, { heard }) => {
    cards.forEach((card, i) => {
      const p = since(s, 0.35 + i * 0.12);
      const done = since(s, heard[3], 0.6);
      const now = Math.min(i === 0 ? 1 : since(s, heard[i], 0.4), 1 - since(s, heard[i + 1], 0.4));
      card.style.opacity = String(p * mix(0.42, 1, Math.max(now, done)));
      card.style.transform = `translateY(${(1 - p) * 18}px)`;
    });
    [...rows.children].forEach((row, i) => {
      row.style.opacity = String(since(s, heard[3] + i * 0.3));
    });
  };
}

function buildLast(root) {
  root.classList.add("last");
  el(`<div class="mark">${MARK}<span>Mergen</span></div>`, root);
  el(`<h2>Pay a phone number from the Stellar wallet you already have.</h2>`, root);
  el(
    `<div class="links"><span>mergen-pi.vercel.app</span><span>github.com/mericcintosun/mergen</span></div>`,
    root,
  );
  el(
    `<p class="honest">Every payment made in the app is a real transaction on Stellar’s test network.
      Only the waiting was cut. Dani is made up, and so are the phone numbers.</p>`,
    root,
  );
  return (s) => {
    [...root.children].forEach((node, i) => {
      node.style.opacity = String(since(s, 0.3 + i * 0.35, 0.5));
    });
  };
}

/* ------------------------------------------------------------------ the two */

const [setPhones, seekPhones] = [window.setup, window.seek];

window.setup = async (next) => {
  cut = next;
  await setPhones(next);
  const add = (name, build) => {
    const root = el(`<div class="scene"></div>`, stage);
    // Under the captions, which stage.js has put there already.
    stage.prepend(root);
    scenes[name] = { root, draw: build(root) };
  };
  const { code, find } = cut.scenes;
  add("problem", buildProblem);
  add("code", (root) =>
    buildTerminal(
      root,
      code,
      "left:850px;top:112px;width:1010px;font-size:20.5px;line-height:33px",
    ),
  );
  add("find", (root) =>
    buildTerminal(
      root,
      find,
      "left:850px;top:374px;width:1010px;font-size:21.5px;line-height:38px",
    ),
  );
  add("stellar", buildStellar);
  add("last", buildLast);
};

window.seek = async (t) => {
  await seekPhones(t);
  for (const [name, { root, draw }] of Object.entries(scenes)) {
    const { from, to, stays, ...more } = cut.scenes[name];
    const there = t >= from - 0.01 && t < to;
    root.style.visibility = there ? "visible" : "hidden";
    if (!there) continue;
    root.style.opacity = String(Math.min(1, stays ? 1 : clamp((to - t) / 0.35)));
    draw(t - from, more);
  }
};
