# Mergen design language

**The address book, made of material.** Mergen turns a phone number into a way to reach a wallet, so the interface borrows from a contacts card and a phone dialer, not from a crypto dashboard. It is warm paper and ink, two material colours that always mean the same thing, physical depth, and motion that explains what just changed.

The source of truth for every value below is `apps/web/src/index.css` (the shadcn CSS variables in `:root` and `.dark`, mapped in `@theme inline`) and `apps/web/src/lib/motion.ts` (the motion presets). If this file and the code disagree, fix one of them.

## Principles

1. **Simple first.** An ordinary person understands every screen in five seconds and never meets a technical word. The landing page shows the product itself, working, above the fold; inside the app the visitor sees a number card and one button. Technical depth lives in the repository, never in the interface (see [Site](#site)).
2. **Colour carries meaning, or it is not used.** Clay is a phone number. Pine is a wallet. Amber is a new number. Red is destructive. Nothing else in the interface has a hue. A country's flag and a person's three pictures are content, not decoration, and keep their own colours.
3. **One surface that changes shape.** The button becomes the status, the status becomes the receipt; the number card becomes the confirm summary. New pages are a last resort.
4. **Motion explains a change.** It answers "what did my action do?" Nothing moves while the user is reading.
5. **Honest by construction, in plain words.** "About this demo" in the app menu explains what is not real yet, "Nothing was sent" appears wherever it is true, and future things say "Coming later". No claim the running code does not back.

## Site

The site is the landing page (`/`), How it works (`/how-it-works`), Privacy (`/privacy`) and the app (`/app`, `/app/pay`, `/app/activity`). The site pages have a Spanish twin under `/es` and a Turkish twin under `/tr`. The practice login (`/practice-login`) is a small page of ours that opens in a window beside the app. It looks like Mergen and never like Telegram. These rules hold on every page and in every language, the app included.

### Rule one: simple

Mergen is for an ordinary person who wants to be paid by phone number. Every screen must make sense in five seconds, without a single technical word. Technical depth belongs in the repository (README.md and docs/), never in the interface.

What the interface never shows, the words it never uses and the everyday words it uses instead are listed in [AGENTS.md](../AGENTS.md#the-frontend-is-simple), and tests check them in every language.

**Three languages, one voice.** English, Spanish and Turkish say the same thing in their own way: short sentences, the informal "tú" and "sen", and no word that only a translator would pick. The Spanish is that of Latin America. A layout must hold the longest of the three.

**Fewer things per screen:** one idea per section, one primary button per screen, sentences of at most about 14 words. When in doubt, leave it out.

**Honesty in plain words:** the screens carry no demo badge. The app's ⋯ menu has "About this demo", a plain dialog that says what is not real yet; the site says it in the note under the hero button, the footer line, the questions and the Privacy page. Future things are labelled "Coming later". No claim of real money, except the record of the main network, which the landing page shows as proof: the real number card, the dated steps and a link to each one on Stellar, with no badge. None of security or privacy that the demo does not deliver. Paying from a person's own wallet is on the test network only, and the choice says so. No route and no title ever carries a phone number.

### Type scale (site)

Schibsted Grotesk Variable for everything; IBM Plex Mono only for phone numbers and amounts. Sentence case, tabular figures for any number that changes, prose at most 56ch wide.

| Style         | Desktop (size / line height) | Phone | Weight and tracking |
| ------------- | ---------------------------- | ----- | ------------------- |
| Hero          | 64 / 68                      | 40/44 | 600, -0.02em        |
| Section title | 40 / 46                      | 30/36 | 600, -0.015em       |
| Lead          | 20 / 30                      | 18/28 | 400, muted          |
| Body          | 16 / 26                      | 16/26 | 400                 |

The app keeps the smaller product scale in [Type](#type).

### Grid and rhythm

- 12 columns; content at most 1120 px wide (720 px for reading pages).
- Gutters 24 px on desktop, 20 px on phones.
- 144 px between sections on desktop, 88 px on phones. Inside a section, spacing follows the 4 px scale.
- Asymmetric, editorial compositions are welcome: a sentence on one side, the product on the other. Air is the main material.
- Every section shows one of the product's own artefacts: the number card, the arc from number to wallet, the keypad, the hold-to-send button, the unlink slider or the "money arrived" moment. If a section could appear on a thousand other startup sites, it is redesigned.
- Generated images go only into their marked slots ([ASSET-PROMPTS.md](ASSET-PROMPTS.md)), each with a code fallback. Every page looks finished without them.

### Motion on the site

The rules in [Motion](#motion) apply, plus these:

- Motion explains a change the user caused, a state change, or the story a scroll position tells. Nothing loops forever.
- **Page changes:** the header stays put; the content crossfades and shifts 8 px over 180 to 220 ms (View Transitions where supported).
- **Landing hero:** the hero text is set on ink: one very large disc whose lower-left edge is the arc the paper of the page rises under. The first screen reads as ink with a corner of paper, and every section after it is on paper. Scrolling is the only thing that moves the disc, and under reduced motion it does not move.
- **Landing figures:** one section, one idea, one figure that changes when it is pressed: change the wallet and the number stays; give the number to somebody else and the pictures change. Nothing in them is a recording of a result, and each is labelled "Illustration".
- **The film:** a short, silent recording of the running app, in a loop, with a button that stops it. It never starts under reduced motion, and only starts when it comes into view.
- **Hero demo:** built from the real components; typing or tapping digits plays the number-to-wallet arc once, and "Replay" restarts it. It is labelled "Illustration" and makes no network calls.
- **Small things:** pressed controls scale to 0.97; text links underline with a 1 px rule that grows from the left, and a link that stands alone beside a button keeps a faint rule at rest; the FAQ opens one answer at a time with a height spring.
- **The header:** at the top of a page it is clear and lines up with the page column. After 16 px of scroll it gathers into a floating card-stock capsule (width, height and shadow over 500 ms). The page links carry one soft highlight that rests on the current page and slides to the link under the pointer or the keyboard focus. The logo draws its arc when it appears and again on hover. On a phone the links move into a sheet that drops from the top, one link after another, with the languages by name at its foot.
- **The look switch:** a sun that closes into a moon. The new look opens as a circle from the switch (View Transitions where supported); it is instant under reduced motion.
- **One filled button per screen, header included:** the header's "Try the demo" is ink. While the page's own primary button is on screen it steps back to an outline, and it turns ink again when that button has left the screen.
- **Durations:** 150 to 300 ms for interface motion, never more than 600 ms, except what is linked to the scroll. Under reduced motion, page changes are instant and morphs become crossfades.

### Never

- Near-black pages with neon accents; gradient text, glow, beams, spotlight or tilt cards, meteors, aurora blobs, glass panels, grid or dot backgrounds with radial fades.
- Small uppercase letter-spaced labels above headings, headings with words in an accent colour, numbered kickers.
- Rows of identical icon-in-a-rounded-square cards, bento grids, logo marquees, testimonials, "trusted by" strips, invented metrics.
- Emoji as decoration (a person's three pictures are the one place they mean something), and the words revolutionary, seamless, unlock, empower, supercharge, next-gen, web3, cutting-edge, effortless and magic.
- Scroll-jacking, smooth-scroll libraries, parallax for its own sake, everything fading up on scroll, infinite ambient animation.
- A GitHub button in the header. A flag for a language: the switch is the two letters of the language a page is in, and it opens a short list of the languages by their own names.

## Colour

Theme only through the shadcn semantic variables. There are two looks: paper and ink (light) and graphite (dark). Paper is what a first visit opens with, whatever the device is set to: the brand is paper. The landing hero is the one surface set on ink in the paper look (see [Motion on the site](#motion-on-the-site)). The look switch sits in every header, on the site and in the app; the choice is kept on the device (`theme` in `localStorage`). The app's command menu also offers "Match my device". Every screen is designed and checked in both looks.

### Light (paper and ink)

| Token                                    | Value                 | Use                                              |
| ---------------------------------------- | --------------------- | ------------------------------------------------ |
| `--background`                           | `#F5F3EE`             | Paper: the page                                  |
| `--card`, `--popover`                    | `#FDFCF9`             | Card stock: cards, sheets, popovers              |
| `--foreground`                           | `#17181A`             | Ink: text (16.0:1 on paper)                      |
| `--muted` / `--muted-foreground`         | `#ECE9E2` / `#5E5B55` | Quiet fills; secondary text (6.1:1 on paper)     |
| `--primary` / `--primary-foreground`     | `#17181A` / `#F5F3EE` | The one primary button: ink with paper text      |
| `--secondary` / `--secondary-foreground` | `#ECE9E2` / `#17181A` | Secondary buttons                                |
| `--accent`                               | `#E6E2D9`             | Hover and selected fills                         |
| `--border`                               | `#E2DED6`             | Decorative hairlines (never the only cue)        |
| `--input`                                | `#8A8478`             | Input borders (3.3:1 or more, meets WCAG 1.4.11) |
| `--ring`                                 | `#1E5A47`             | Focus ring: 2 px pine, 2 px offset               |
| `--destructive`                          | `#B42318`             | Revoke and failures                              |

### Dark (graphite, not black)

| Token                                | Value                 |
| ------------------------------------ | --------------------- |
| `--background`                       | `#121314`             |
| `--card`, `--popover`                | `#1C1D1F`             |
| `--foreground`                       | `#ECE9E3`             |
| `--muted` / `--muted-foreground`     | `#232427` / `#A19D95` |
| `--primary` / `--primary-foreground` | `#ECE9E3` / `#17181A` |
| `--accent`                           | `#26272A`             |
| `--border`                           | `#2A2B2E`             |
| `--input`                            | `#6E6C68`             |
| `--ring`                             | `#7FC4A8`             |
| `--destructive`                      | `#F2877B`             |

### Meaning colours

Each is also exposed as `--color-*` in `@theme inline`, so Tailwind classes such as `bg-number-tint` and `text-wallet-ink` work.

| Meaning                  | Token                                       | Light                           | Dark                   |
| ------------------------ | ------------------------------------------- | ------------------------------- | ---------------------- |
| **Clay: a phone number** | `--number`, `--number-tint`, `--number-ink` | `#A94A26`, `#F6E4DA`, `#8A3A1C` | `#E59A74`, `#3A241B`   |
| **Pine: a wallet**       | `--wallet`, `--wallet-tint`, `--wallet-ink` | `#1E5A47`, `#DDEBE4`, `#174A3A` | `#7FC4A8`, `#16302A`   |
| Amber: new number only   | `--caution` on its tint                     | `#8A5A00` on `#FBEFD5`          | `#F0C060` on `#33270F` |

- Clay always means "a phone number" and pine always means "a wallet". Pine also marks "arrived". Never swap them, never use them as decoration.
- The whole product idea, a number becoming a wallet, is a clay chip turning into a pine chip.
- Every text pair above meets WCAG AA in both themes.
- No other hues in the interface itself, apart from flags and the three pictures. No gradients on UI, no glow, no coloured words in a headline.

## Type

- **UI:** Schibsted Grotesk Variable (`@fontsource-variable/schibsted-grotesk`, OFL-1.1). Fallback `ui-sans-serif, system-ui`.
- **Phone numbers, keypad digits and amounts:** IBM Plex Mono 400 and 500 (`@fontsource/ibm-plex-mono`, OFL-1.1). Fallback `ui-monospace, SFMono-Regular`.
- `font-variant-numeric: tabular-nums` on every number that changes.
- Sentence case everywhere. No uppercase, letter-spaced labels.

| Style            | Size / line height | Weight | Tracking |
| ---------------- | ------------------ | ------ | -------- |
| Caption          | 12 / 16            | 500    |          |
| Label            | 13 / 18            | 500    |          |
| Body small       | 14 / 20            | 400    |          |
| Body             | 16 / 24            | 400    |          |
| Lead             | 18 / 26            | 450    |          |
| Title            | 22 / 28            | 600    | -0.01em  |
| Heading          | 28 / 34            | 600    | -0.015em |
| Amount           | 40 / 44            | 600    | -0.02em  |
| Mono: phone      | 15 / 20            | 500    |          |
| Mono: keypad key | 24 / 28            | 400    |          |

The wordmark is "Mergen" in Schibsted Grotesk 600 at -0.02em.

## Shape, depth and material

- **Radius:** `--radius` 0.75rem (12 px) for buttons and inputs, with the shadcn scale derived from it; cards 20 px; sheet top 28 px; keypad keys 16 px with `corner-shape: squircle` where supported; chips and pills 9999 px.
- **Shadows** are warm, ink-tinted and layered, with a 1 px inner top highlight. Never a coloured glow.
  - card: `0 0 0 1px rgb(23 24 26/.06), 0 1px 2px rgb(23 24 26/.04), 0 4px 12px -4px rgb(23 24 26/.08), inset 0 1px 0 rgb(255 255 255/.7)`
  - lift: `0 0 0 1px rgb(23 24 26/.06), 0 2px 6px rgb(23 24 26/.06), 0 10px 28px -8px rgb(23 24 26/.18)`
  - sheet: `0 -1px 0 rgb(23 24 26/.06), 0 -16px 48px -16px rgb(23 24 26/.22)`
  - dark: the same structure in black at .4 to .5, with an inset highlight of `rgb(255 255 255/.04)`
- **Material:** the number card carries index-card rules: hairlines in the text colour at 4% (5% on graphite). The first rule sits 5 px under the number's baseline and the rest follow every 28 px, down to the footer's dashed line, so text sits just above a rule and never across one. A small tab on the card's top edge shows the calling code. An unlinked card is greyed by colour, not by opacity, so the small text inside it stays readable. An optional paper grain sits at 3% (multiply on light, screen at 2% on dark). Pressed controls scale to 0.97.
- **Spacing:** 4 px base (4, 8, 12, 16, 20, 24, 32, 40, 56, 80). One column of at most 440 px; My number has two from 1024 px, with the number on the left and what happens to it on the right; gutters 20 px on mobile, 24 px on desktop; keypad keys 56 px high with an 8 px gap. Everything works at 390 px wide with touch targets of at least 44 px.

## Motion

One engine: `motion/react` with `LazyMotion` + `domMax` and `m.*` components, inside `MotionConfig reducedMotion="user"`. Presets live in `apps/web/src/lib/motion.ts`.

| Preset     | Kind   | Values                                   | Use                                                   |
| ---------- | ------ | ---------------------------------------- | ----------------------------------------------------- |
| `press`    | spring | visualDuration 0.15 s, bounce 0          | Keys, buttons, chips                                  |
| `snap`     | spring | visualDuration 0.28 s, bounce 0.15       | Segmented highlight (`layoutId`), chip morphs         |
| `morph`    | spring | visualDuration 0.4 s, bounce 0.12        | Button to status pill to receipt; tray height changes |
| `settle`   | spring | visualDuration 0.5 s, bounce 0.08        | A result card landing                                 |
| `enter`    | tween  | 180 ms, `cubic-bezier(0.23, 1, 0.32, 1)` | Opacity and colour in                                 |
| `exit`     | tween  | 120 ms, same curve                       | Opacity and colour out (exits are faster than enters) |
| `pathEase` | ease   | `[0.32, 0.72, 0, 1]`                     | Drawing and travelling along the arc                  |

**What moves:** what the user caused and what changed state: digits (NumberFlow), chips, the primary button turning into a status, sheets and trays, list entries (layout plus a 6 px fade-up), an error shake (280 ms, x 0, -4, 4, -2, 2, 0).

**What never moves:** body text (no word or letter reveals), the primary button's position, the page background (no beams, parallax, particles or loops), the scroll (no smooth-scroll hijacking), cards on hover (no lift, tilt or spotlight), amounts once confirmed. Keyboard-triggered and frequent actions (the command menu, typed digits) do not animate. The only infinite animation in the app is the small ring spinner while a real network step is pending.

**Durations:** 120, 180, 280, 420 ms. Nothing runs longer than 500 ms except the signature arc (about 1.1 s, once per successful lookup or claim) and the user-driven hold to send.

**Reduced motion:** transforms and layout animations turn off and opacity stays. NumberFlow keeps `respectMotionPreference`. The signature becomes a 150 ms crossfade with the arc already drawn. The shake is dropped. Hold and slide controls stay usable, and keyboard paths confirm directly.

## The arc

A hairline arc joining a clay element to a pine element is the one recurring motif. It is how the product shows "this number reaches this wallet" without saying it.

- **In the app (the signature, about 1.1 s):** a 1.5 px ink arc at 35% opacity draws from the number to the wallet (120 to 520 ms); a small clay bead rides it (200 to 800 ms) and turns pine as it lands; the wallet chip turns pine at that moment, labelled in plain words such as "Your wallet" and never with an address; a check draws and the arc rests at 15% as a connector (from 1000 ms). After a move it draws again, to the new wallet.
- **Edges, not text:** on a chip the arc and the bead start and stop at the chip's edge, so nothing ever travels over a label. On a dot (16 px or smaller) they run to its centre.
- **No record:** the bead reaches the apex, pauses and springs back; the arc turns dashed and fades out.
- **Revoke:** the arc cuts at its apex, the two halves drop 4 px and fade, and the card's tab turns grey.
- **No digits to dots:** the bead never turns digits into dots, so the picture never claims more than the code does.
- **In the brand:** the logo mark, the favicon, the empty and revoked illustrations and every generated image use the same arc, as a thread.

## Logo mark

Drawn in code (SVG, viewBox `0 0 32 32`): a rounded tile (radius 9) that carries a faint keypad grid of six dots, a clay dot at the lower left (a phone number), a pine rounded square at the upper right (a wallet) and a 2.25 px arc that joins them. The tile takes the opposite palette of the page, so it reads as one solid block: ink with a paper arc on paper, paper with an ink arc on graphite (the `--logo-*` variables in `index.css`). In the headers the tile is 32 px beside a 20 px wordmark. The component is `apps/web/src/components/brand/logo-mark.tsx`. Generated images only explore the idea; the shipped mark is the SVG.

The icon set in `apps/web/public` is the same drawing: `favicon.svg` (the tile: ink on a light browser, paper on a dark one), `favicon-32.png`, `icons/icon-180.png` (Apple touch icon), `icons/icon-192.png`, `icons/icon-512.png` and `icons/icon-1024.png` (ink to the edges, the drawing at about two thirds), and `icons/icon-maskable-512.png` (the drawing inside the central safe circle). The social card (`og.png`, 1200×630, and `og.jpg`, the lighter copy that link previews load) shows the logo, the promise and a number card joined by the arc to a "Stellar wallet" chip, in paper, ink, clay and pine, with no glow and no gradient. `og-es.jpg` and `og-tr.jpg` are the same card in Spanish and in Turkish, and `favicon.ico` holds the tile at 16 and 32 px. `node scripts/brand-images.mjs` renders the PNG icons, the social card and the titled images in `design/images/titled`.

### Image tools

- `node scripts/brand-images.mjs` renders every brand image that is drawn from code. It needs the web app's dev dependencies installed (Playwright with Chromium).
- `scripts/match-paper.sh <image.png>` shifts the paper colour of a generated still to the tone of the site's figure panels, so the still sits on the page the way the drawn figures do. It needs ImageMagick 7.
- `node scripts/copy-flags.mjs` copies the country flags from the `country-flag-icons` package into `apps/web/public/flags` (245 files, one per country with a calling code). `--check` changes nothing and fails if a flag is missing or differs from the package.

## Interactive components

Built from shadcn/ui (installed with the CLI, Radix base, themed through CSS variables) and Motion, with keyboard and screen-reader paths for each:

- **Phone keypad:** 3 by 4 keys in Plex Mono; physical key presses light up the matching key; paste works.
- **Segmented control:** the highlight slides with `layoutId`.
- **Number field and country picker:** a flag and calling code beside the digits. The picker is a Popover on desktop and a Drawer on a phone: a short "Suggested" list, then every country, with a search. The field formats the number as it is typed and says what is wrong in plain words.
- **Morphing tray:** Dialog on desktop, Drawer on mobile; its height springs between confirm, sending, receipt and the other outcomes. A number linked under 7 days ago adds one amber line to the confirm; a number that has gone to somebody else since the last payment asks the payer to say that the pictures are right.
- **Hold to send:** an ink fill sweeps while held; early release drains it; Space or Enter confirm by keyboard.
- **Slide to unlink:** drag past 85%; the track turns destructive as you drag; the keyboard path opens a two-button confirm.
- **Animated digits** (`@number-flow/react`) for amounts, totals and countdowns.
- **Stacked toasts** (Sonner) for background events only.
- **Setting up:** three steps that tick themselves off as real results come in, beside a picture of the number and the wallet they make. The person presses one button, once. On a phone that button stays at the bottom edge.
- **The three pictures:** 36 px circles on a quiet fill, always in the same order. The same size and place on the owner's card and in the payer's confirm, so that two people can compare them at a glance or over the phone.
- **The guide:** five things worth trying, each ticked only by a real result. A phone shows the next one and a bar; a large screen shows the list. It is a card in the page, not a coach-mark tour, and it can be hidden.
- **Command menu** (cmdk, ⌘K or Ctrl K, in the app): real actions and the choice of look, no animation.

## Cliches this design avoids

These are the signature of generated landing pages. None of them appear in Mergen, and review rejects them:

- A near-black page with a neon or lime accent.
- A small uppercase, letter-spaced monospace "eyebrow" label above the headline.
- A big headline with some words in the accent colour; a grey paragraph with a few words picked out in white.
- A row of identical bordered feature cards, each with an icon in a tinted rounded square, a title and two grey lines.
- `UPPERCASE_ENV_VAR` monospace snippets used as decoration.
- A lime pill call-to-action with an arrow icon.
- A header crowded with nav links, icons and menus. Mergen's app header holds the logo, the language, the look switch and one menu; the site header holds the logo, two text links, the language, the look switch and one button.
- A marketing hero that only talks: the landing hero is the working product.
- Glowing beams, sparkles, spotlight cards, gradient text, marquees, bento grids, aurora blobs, animated grid backgrounds, particles, globes.
- Confetti or celebratory bursts on success. Success is a drawn check and a receipt.
- Overlay coach-mark tours that dim the interface.
- Decorative emoji, fake stats or counters, "Powered by" badge strips.
- Loaders that add fake delay; skeleton shimmer on content that is not loading.
- Toasts used for the main result of an action.
- Inter or Geist as the default face, picked because nobody chose.
