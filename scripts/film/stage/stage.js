/**
 * Draws one moment of a film. The page never moves by itself: the renderer calls `seek(t)` for
 * every picture of the film and photographs the page, so the film is smooth however slow the
 * machine is, and the same cut always gives the same film.
 *
 * `setup(cut)` gets everything there is to show (see loop.mjs):
 *   size      [width, height]
 *   phones    name -> { box, zoom, take, folder, clips, pan, label }
 *             A clip says: from `at` on, show the take from second `from` to `to`, `speed`
 *             times as fast, and then keep the last picture. `letGo` is the second at which
 *             a finger that still rests on the screen has nothing under it any more.
 *   captions  [{ at, text, more, place }]  one is there at a time; `more` is a quieter
 *             sentence, and `place` is where this one stands if not where the others do
 *   focus     [{ at, who }]             whose phone matters now; null: both
 *   mode      "beside": both phones are there, and the other one steps back
 *             "slide": one phone at a time, and it leaves to its own side
 *             "swap": one phone at a time, and one gives way to the other where it stands
 *   threads   [{ at, from, to, top }]   the arc from one phone to the other
 *   caption   { x, y, width, size, line, align, anchor }
 */

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
/** The curves of the app (apps/web/src/lib/motion.ts). */
const curve = (x1, y1, x2, y2) => (p) => {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const axis = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (axis(x1, x2, mid) < p) lo = mid;
    else hi = mid;
  }
  return axis(y1, y2, (lo + hi) / 2);
};
const easeOut = curve(0.23, 1, 0.32, 1);
const pathEase = curve(0.32, 0.72, 0, 1);
const easeInOut = curve(0.65, 0, 0.35, 1);
const mix = (a, b, p) => a + (b - a) * p;

const stage = document.getElementById("stage");
let cut = null;
let parts = {};

const make = (tag, className, parent = stage) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  parent.append(el);
  return el;
};
const svg = (tag, attributes, parent) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  parent.append(el);
  return el;
};

/** The last entry of a list that has begun at `t`, and how long ago. */
function current(list, t) {
  let found = null;
  for (const entry of list) if (entry.at <= t) found = entry;
  return found;
}

window.setup = async (next) => {
  cut = next;
  stage.replaceChildren();
  const [width, height] = cut.size;
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  parts = { phones: {}, captions: [], images: new Map() };

  for (const [name, phone] of Object.entries(cut.phones)) {
    const { x, y, width: w, height: h, radius } = phone.box;
    const el = make("div", "phone");
    Object.assign(el.style, {
      left: `${x}px`,
      top: `${y}px`,
      width: `${w}px`,
      height: `${h}px`,
      borderRadius: `${radius}px`,
    });
    const pictures = make("div", "pictures", el);
    const under = make("img", "", pictures);
    const over = make("img", "", pictures);
    const touch = make("div", "touch", pictures);
    const size = 46 * phone.zoom;
    touch.style.width = touch.style.height = `${size}px`;
    touch.style.marginLeft = touch.style.marginTop = `${-size / 2}px`;
    let label = null;
    if (phone.label) {
      label = make("div", "name");
      label.textContent = phone.label;
      Object.assign(label.style, { left: `${x}px`, width: `${w}px`, top: `${y - 48}px` });
    }
    parts.phones[name] = { el, pictures, under, over, touch, label, shown: ["", ""] };
  }

  if (cut.threads?.length) {
    const drawing = svg("svg", { class: "thread", viewBox: `0 0 ${width} ${height}` }, stage);
    const path = svg(
      "path",
      { fill: "none", stroke: "#17181a", "stroke-width": 3, "stroke-linecap": "round" },
      drawing,
    );
    const bead = svg("circle", { r: 11 }, drawing);
    parts.thread = { drawing, path, bead };
  }

  for (const { text, more, place } of cut.captions ?? []) {
    const el = make("div", "caption");
    el.textContent = text;
    if (more) make("p", "more", el).textContent = more;
    const where = { align: "left", anchor: "top", ...cut.caption, ...place };
    const { x, y, width: w, size, line, align, anchor } = where;
    Object.assign(el.style, {
      left: `${x}px`,
      width: `${w}px`,
      fontSize: `${size}px`,
      lineHeight: `${line}px`,
      textAlign: align,
      top: `${y}px`,
    });
    el.dataset.anchor = anchor;
    parts.captions.push(el);
  }
  await document.fonts.ready;
  for (const weight of [400, 500, 600]) {
    await document.fonts.load(`${weight} 40px "Schibsted Grotesk Variable"`, "Ağşı");
  }
  // `y` is where its top, its middle or its bottom is, however many lines it has.
  const share = { top: 0, middle: 0.5, bottom: 1 };
  for (const el of parts.captions) {
    el.dataset.lift = String(-el.offsetHeight * share[el.dataset.anchor]);
  }
};

/** Which second of the take a clip shows at `t`. */
function sourceTime(clip, t) {
  const passed = (t - clip.at) * (clip.speed ?? 1);
  return Math.min(clip.to, clip.from + Math.max(0, passed));
}

function frameAt(take, s) {
  const { frames } = take;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= s) lo = mid;
    else hi = mid - 1;
  }
  return frames[lo].file;
}

async function picture(img, src) {
  if (img.dataset.src === src) return;
  img.dataset.src = src;
  img.src = src;
  await img.decode();
}

/** The finger: there while something is pressed, and gone a moment later. It can pull. */
function drawTouch(part, phone, clip, t) {
  const { touches } = phone.take;
  let best = 0;
  let spot = null;
  let pulled = 0;
  for (let i = 0; i + 1 < touches.length; i += 2) {
    const down = touches[i];
    const up = touches[i + 1];
    if (down.t < clip.from - 0.05 || down.t > clip.to) continue;
    const speed = clip.speed ?? 1;
    const start = clip.at + (down.t - clip.from) / speed;
    const end = clip.at + (Math.min(up.t, clip.letGo ?? up.t) - clip.from) / speed;
    const seen = t < end ? easeOut((t - start + 0.06) / 0.12) : 1 - clamp((t - end) / 0.22);
    if (t >= start - 0.06 && seen > best) {
      best = seen;
      spot = down;
      const p = clamp((t - start) / Math.max(0.01, end - start));
      pulled = (down.by ?? 0) * (p * p * (3 - 2 * p));
    }
  }
  part.touch.style.opacity = String(best);
  if (spot) {
    part.touch.style.left = `${(spot.x + pulled) * phone.zoom}px`;
    part.touch.style.top = `${spot.y * phone.zoom}px`;
    part.touch.style.transform = `scale(${mix(1.25, 1, best)})`;
  }
}

function pointOn([ax, ay], [bx, by], top, p) {
  // A quadratic curve whose highest point is `top`.
  const cx = (ax + bx) / 2;
  const cy = 2 * top - (ay + by) / 2;
  const q = 1 - p;
  return [q * q * ax + 2 * q * p * cx + p * p * bx, q * q * ay + 2 * q * p * cy + p * p * by];
}

const channel = (a, b, p) => Math.round(mix(a, b, p));

/** The arc from one phone to the other: clay where it starts, pine where it lands. */
function drawThread(t) {
  const { drawing, path, bead } = parts.thread;
  const thread = current(cut.threads, t);
  const age = thread ? t - thread.at : 99;
  const LENGTH = 1.25;
  if (age > LENGTH) {
    drawing.style.opacity = "0";
    return;
  }
  const [a, b, top] = [thread.from, thread.to, thread.top];
  const drawn = pathEase(age / 0.45);
  const steps = 60;
  const points = Array.from({ length: steps + 1 }, (_, i) =>
    pointOn(a, b, top, (i / steps) * drawn),
  );
  path.setAttribute("d", `M${points.map((p) => p.map((v) => v.toFixed(2)).join(" ")).join("L")}`);
  const ride = pathEase(clamp((age - 0.08) / 0.75));
  const [x, y] = pointOn(a, b, top, Math.min(ride, drawn));
  bead.setAttribute("cx", x.toFixed(2));
  bead.setAttribute("cy", y.toFixed(2));
  const turned = clamp((ride - 0.72) / 0.28);
  bead.setAttribute(
    "fill",
    `rgb(${channel(169, 30, turned)} ${channel(74, 90, turned)} ${channel(38, 71, turned)})`,
  );
  drawing.style.opacity = String(Math.min(clamp(age / 0.08), clamp((LENGTH - age) / 0.3)));
  path.style.opacity = "0.35";
}

window.seek = async (t) => {
  const loading = [];
  const focus = cut.focus ? current(cut.focus, t) : null;
  const before = focus && cut.focus[cut.focus.indexOf(focus) - 1];
  for (const [name, phone] of Object.entries(cut.phones)) {
    const part = parts.phones[name];
    const clip = current(phone.clips, t);
    if (!clip) {
      part.el.style.opacity = "0";
      if (part.label) part.label.style.opacity = "0";
      continue;
    }
    const src = (c, s) => `${phone.folder}/${frameAt(phone.take, s)}`;
    const earlier = phone.clips[phone.clips.indexOf(clip) - 1];
    const fade = clip.fade && earlier ? easeInOut((t - clip.at) / clip.fade) : 1;
    loading.push(picture(part.over, src(clip, sourceTime(clip, t))));
    part.over.style.opacity = String(fade);
    if (fade < 1) loading.push(picture(part.under, src(earlier, sourceTime(earlier, t))));
    part.under.style.visibility = fade < 1 ? "visible" : "hidden";
    drawTouch(part, phone, clip, t);

    // Which part of the screen is in the window, for a cut that shows only a part of it.
    if (phone.pan) {
      const pan = current(phone.pan, t);
      const last = phone.pan[phone.pan.indexOf(pan) - 1];
      const y = last ? mix(last.y, pan.y, easeInOut((t - pan.at) / (pan.over ?? 0.6))) : pan.y;
      part.pictures.style.transform = `translateY(${-y * phone.zoom}px)`;
    }

    // The phone that nothing happens on steps back.
    const there = (entry) => (!entry || entry.who === null || entry.who === name ? 1 : 0);
    const p = focus ? clamp((t - focus.at) / 0.45) : 1;
    const was = there(before ?? focus);
    const is = there(focus);
    const present = mix(was, is, easeInOut(p));
    if (cut.mode === "slide") {
      const away = phone.side * cut.size[0];
      part.el.style.transform = `translateX(${(1 - present) * away}px)`;
      part.el.style.opacity = "1";
    } else if (cut.mode === "swap") {
      // The one that leaves is gone before the other one is there.
      const seen = was === is ? is : is ? clamp((p - 0.4) / 0.6) : 1 - clamp(p / 0.5);
      const shift = was === is ? 0 : is ? (1 - easeOut(clamp((p - 0.4) / 0.6))) * 44 : 0;
      part.el.style.opacity = String(seen);
      part.el.style.transform = `translateX(${shift}px)`;
      part.el.style.visibility = seen > 0 ? "visible" : "hidden";
      if (part.label) {
        part.label.style.opacity = String(seen);
        part.label.style.transform = `translateX(${shift}px)`;
      }
    } else {
      part.el.style.opacity = String(mix(cut.rest ?? 0.36, 1, present));
      part.el.style.transform = `scale(${mix(0.985, 1, present)})`;
      if (part.label) part.label.style.opacity = String(mix(0.45, 1, present));
    }
  }

  if (parts.thread) drawThread(t);

  const list = cut.captions ?? [];
  const shown = current(list, t);
  parts.captions.forEach((el, i) => {
    const lift = Number(el.dataset.lift);
    const next = list[i + 1];
    let seen = 0;
    let shift = 0;
    if (list[i] === shown) {
      seen = i === 0 && !list[i].fade ? 1 : easeOut((t - list[i].at - 0.12) / 0.32);
      shift = (1 - seen) * 14;
    } else if (next && next === shown) {
      seen = 1 - easeOut((t - next.at) / 0.18);
      shift = (1 - seen) * -10;
    }
    el.style.opacity = String(seen);
    el.style.transform = `translateY(${lift + shift}px)`;
  });
  cut.extra?.(t);
  await Promise.all(loading);
};
