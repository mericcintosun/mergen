# Asset prompts

A paste-ready guide for making Mergen's optional images with ChatGPT. **No page needs them.** Every image slot on the site has a code fallback that ships first, and the site looks finished without a single generated image. A generated image only replaces its fallback after it passes the checks at the end of this file.

The shipped logo, favicon, app icons and the default social card (`apps/web/public/og.png`) are rendered from code. The prompts below only add photographed-looking material on top of that system. The section "Looping GIFs" adds prompts for short stop-motion loops in the same style.

## What is in place

| Image                          | File                                                   | Used                                           |
| ------------------------------ | ------------------------------------------------------ | ---------------------------------------------- |
| 1. Landing: private by design  | `apps/web/public/assets/landing/privacy.webp`          | `/`, "Private by design"                       |
| 2. Landing: closing            | `apps/web/public/assets/landing/closing.webp`          | `/`, the closing section                       |
| 3. Not found                   | `apps/web/public/assets/not-found.webp`                | any address that does not exist                |
| 4. The three steps             | `design/images/step-1.jpg`, `step-2.jpg`, `step-3.jpg` | slides and the submission page                 |
| 5. App icon concept            | `design/images/app-icon-concept.png`                   | reference only                                 |
| 6. Social card background      | `design/images/og-background.png`                      | titled: `titled/mergen-card-1200x630.png`      |
| 7. Social banner               | `design/images/social-banner-1500x500.png`             | titled: `titled/mergen-banner-1500x500.png`    |
| 8. Video thumbnail background  | `design/images/video-thumbnail-1280x720.png`           | titled: `titled/mergen-thumbnail-1280x720.png` |
| 9. Submission cover background | `design/images/submission-cover-1920x1080.png`         | titled: `titled/mergen-cover-1920x1080.png`    |
| G1 to G4. Looping GIFs         | `design/images/gif/mergen-*.gif` (and `.webp`)         | the README shows G1, G2 and G3                 |

The original PNGs are in `design/images/source/`, which git ignores. The titled images are made by `node scripts/brand-images.mjs`: it sets the logo, the name and the promise in the brand type on backgrounds 6 to 9 and writes the results to `design/images/titled/`.

## How to use

1. Open ChatGPT and start a **new conversation** for each asset, or for each set (the three steps), so earlier images do not leak into the next one.
2. Copy one asset's **prompt** and paste it as it is. Every prompt already contains the style and the size.
3. If ChatGPT offers a size control, pick the size in the asset's "ChatGPT size" line: square 1024×1024 or landscape 1536×1024.
4. If the result misses, send the asset's **fix line** as a follow-up instead of starting over. Two or three rounds are normal.
5. Download the PNG.
6. Match its paper to the site. Generated paper comes out a little pinker or yellower every time; this shifts it to the tone of the page's figure panels and rewrites the file in place. It needs ImageMagick 7 (`brew install imagemagick`).

   ```sh
   scripts/match-paper.sh ~/Downloads/privacy.png
   ```

7. Convert it with the command in the asset's "Export" line, run from the repository root. On macOS, `sips` is built in and `cwebp` comes with `brew install webp`. For example:

   ```sh
   cwebp -q 92 -metadata none -resize 1200 1200 ~/Downloads/privacy.png -o apps/web/public/assets/landing/privacy.webp
   ```

   `-crop x y w h` cuts first, then `-resize w h` scales. `sips --cropToHeightWidth h w` crops around the centre. Quality 92 keeps the paper grain; lower values smooth it away.

8. Put the file at the target path. A site slot picks it up automatically: its box is a quiet paper panel until the image loads. The page's drawn figure takes the image's place if the file is missing, and on the dark look, because the stills are photographed on light paper. To remove an image, delete the file.
9. Keep the original PNG out of `apps/web/public`. If you want to keep it, put it in `design/images/source/`.

## Style block

Every prompt in this file already contains this block. It is listed here once as the reference: if you change it, change it in every prompt.

> Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

Clay means a phone number and pine means a wallet, everywhere (see [BRAND.md](BRAND.md)). Keep that true in every image.

## Image slots on the site

### 1. Landing: private by design

- **Purpose:** a calm picture of "your number is not shown to anyone" beside the "Private by design" section.
- **Where it appears:** `/`, the "Private by design" section.
- **ChatGPT size:** 1024×1024.
- **Crop and export:** no crop; 1200×1200 WebP.
  `cwebp -q 92 -metadata none -resize 1200 1200 ~/Downloads/privacy.png -o apps/web/public/assets/landing/privacy.webp`
- **Target path:** `apps/web/public/assets/landing/privacy.webp`
- **Alt text:** "A phone number card with its digits hidden, joined to a wallet."
- **Code fallback:** the page's code-drawn figure from the product components: the number card with its digits hidden, and the arc to the wallet chip.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1024×1024 (square).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A square composition on warm paper #F5F3EE. Slightly left of centre, one blank index card of card stock #FDFCF9 with faint ruled lines and a small clay #A94A26 tab on its top edge. A second, smaller flap of card stock is folded down over the face of the card, covering it neatly, like a privacy flap on a form. From the clay tab, a fine ink #17181A thread rises in one smooth arc to the upper right and rests on a small pine #1E5A47 square paper token with softly rounded corners. The rest of the frame is empty paper. Quiet, private, orderly. No text, no letters, no numbers.
```

**Fix line:** "Fewer objects. The folded flap must be blank and plain, the card must be blank, and at least half the frame must be empty paper."

### 2. Landing: closing

- **Purpose:** a wide, quiet image of the whole idea, a phone number joined to a wallet, beside the closing sentence and the last "Try the demo".
- **Where it appears:** `/`, the closing section, just above the footer.
- **ChatGPT size:** 1536×1024.
- **Crop and export:** no crop; 1600×1067 WebP.
  `cwebp -q 92 -metadata none -resize 1600 1067 ~/Downloads/closing.png -o apps/web/public/assets/landing/closing.webp`
- **Target path:** `apps/web/public/assets/landing/closing.webp`
- **Alt text:** "A thin thread joining a phone number to a wallet."
- **Code fallback:** the page's code-drawn figure: the number card joined by the arc to the wallet chip, at rest.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A wide composition on warm paper #F5F3EE. In the lower left third, a small clay-tinted #F6E4DA paper chip shaped like a pill, with a tiny clay #A94A26 dot on it. In the upper right third, a small pine-tinted #DDEBE4 paper chip shaped like a pill, with a tiny pine #1E5A47 square on it. One fine ink #17181A thread runs between them in a single long, generous arc that crosses the frame. Everything else is empty paper with fine grain. Calm, open, settled, like the last page of a well-made book. No text, no letters, no numbers.
```

**Fix line:** "Only the two chips and the thread. Make the chips smaller and the arc longer and smoother, with more empty paper around it."

### 3. Not found

- **Purpose:** a gentle picture for a page with nothing on it: a thread that leads nowhere.
- **Where it appears:** any address that does not exist, beside "Nothing is linked to this page."
- **ChatGPT size:** 1024×1024.
- **Crop and export:** no crop; 1200×1200 WebP.
  `cwebp -q 92 -metadata none -resize 1200 1200 ~/Downloads/not-found.png -o apps/web/public/assets/not-found.webp`
- **Target path:** `apps/web/public/assets/not-found.webp`
- **Alt text:** "A blank number card whose thread is not tied to anything."
- **Code fallback:** a greyed-out number card with a fiction-range number, drawn in code.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1024×1024 (square).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A square composition on warm paper #F5F3EE. One blank index card of card stock #FDFCF9 with faint ruled lines and a warm grey #5E5B55 tab on its top edge, lying slightly askew below centre. A fine ink #17181A thread starts at the tab, curves upward and simply ends in mid-air with a small loose loop, tied to nothing. No pine token anywhere. Lots of empty paper. A quiet, slightly wistful mood, not sad. No text, no letters, no numbers.
```

**Fix line:** "Only one card and one loose thread end. No second object, no green, the thread clearly connected to nothing."

## Brand and submission images

These are not on the site pages. Words (the product name, the line, a title) are always added afterwards, in Schibsted Grotesk 600 at about -0.02em in ink `#17181A` on the empty side of the image. `node scripts/brand-images.mjs` does this for images 6 to 9 with the site's own words; for other words, change the script or use an editor such as Figma or Keynote. Never ask ChatGPT for the words.

### 4. The three steps

All three share one camera, one light and one scale. Generate them in the same conversation, one per message. The second and third prompts already end with a line that asks for the same camera, light and scale as the previous image.

- **Where they appear:** slides and the submission page, as a row of three. `/how-it-works` does not use them: its four steps are drawn and animated in code from the product's own parts, and three stills beside one moving figure read as two different styles.
- **ChatGPT size:** 1536×1024 each.
- **Crop and export:** no crop; 1200×800 JPEG.
  `magick ~/Downloads/step-1.png -resize 1200x800 -quality 90 -strip design/images/step-1.jpg`
  (the same command with `step-2` and `step-3`).

#### 4a. Take a number

- **Purpose:** show that a phone number gets linked to a wallet.
- **Target path:** `design/images/step-1.jpg`
- **Alt text:** "A phone number card joined to a wallet by a thin thread"

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A blank index card of card stock #FDFCF9 with faint ruled lines and a small clay #A94A26 tab on its top edge, lying on warm paper #F5F3EE in the left half of the frame. A fine ink #17181A thread leaves the clay tab, rises in a smooth arc and ends on a small pine #1E5A47 rounded square paper token in the right half, where it is tied with one small neat knot. Generous empty paper all around. Calm and orderly. No text, no letters, no numbers.
```

#### 4b. Get paid

- **Purpose:** show money arriving in the wallet.
- **Target path:** `design/images/step-2.jpg`
- **Alt text:** "Money arriving in a wallet"

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

The same index card with the clay #A94A26 tab on the left and the same pine #1E5A47 token on the right, joined by the same fine ink #17181A thread. A small, plain disc of pine-tinted #DDEBE4 paper has just slid down the thread and rests against the pine token, slightly overlapping it, as if it has arrived. The disc is blank, with no marks and no symbol. Warm paper #F5F3EE all around. Quiet and satisfying. No text, no letters, no numbers, no coins. Same camera height, same light from the upper left, the same card and chips at the same scale as the previous image.
```

#### 4c. Pay someone

- **Purpose:** show paying a phone number instead of typing a long address.
- **Target path:** `design/images/step-3.jpg`
- **Alt text:** "Paying a phone number"

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

On warm paper #F5F3EE: a small blank paper form of card stock #FDFCF9 in the left half, with one long empty field drawn as a debossed rectangle, and a clay-tinted #F6E4DA pill-shaped paper chip placed neatly inside that field. A fine ink #17181A thread leaves the chip and arcs to the right, ending at a small pine #1E5A47 rounded square paper token. The form, the field and the chip are blank. Simple and clear. No text, no letters, no numbers, no arrows. Same camera height, same light from the upper left, the same card and chips at the same scale as the previous image.
```

**Fix line (all three):** "One idea only, fewer details, larger and simpler shapes, the clay and pine parts clearly separate, everything blank."

### 5. App icon concept

- **Purpose:** explore the mark as paper craft, for a slide or a profile picture. It is a concept only: the shipped icons are rendered from the code logo.
- **Where it appears:** optional, as a social avatar or on a slide. Not in the app.
- **ChatGPT size:** 1024×1024.
- **Crop and export:** none; keep the PNG.
- **Target path:** `design/images/app-icon-concept.png`
- **Alt text:** "The Mergen mark made of paper: a clay dot joined to a pine square by a thin thread."
- **Code fallback (shipped):** `apps/web/public/icons/icon-*.png` and `favicon.svg`, rendered from the `LogoMark` component: a keypad of six faint ink dots, a clay dot bottom-left, a pine rounded square top-right and the arc between them, on warm paper.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1024×1024 (square).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

An app icon made of paper, seen straight from above. The whole square is warm paper #F5F3EE, edge to edge, with no rounded corners. In the centre, inside the middle 60% of the square: six small debossed dots in ink #17181A at low contrast, arranged like part of a telephone keypad; a round clay #A94A26 paper dot at the lower left; a small pine #1E5A47 square paper token with softly rounded corners at the upper right; and one thicker ink thread that rises from the clay dot and bends to the right to meet the pine square, like a quarter circle. Flat, simple, readable at small sizes. No text, no letters, no numbers.
```

**Fix line:** "Flat and simple. No bevels, no highlights, no tilt; the only depth is a short soft contact shadow."

### 6. Social card background (OG variant)

- **Purpose:** an optional photographed background for a variant of the social card. The default card, `apps/web/public/og.png`, is rendered from code and stays the one the site links to.
- **Where it appears:** link previews on X, LinkedIn and Telegram, if you choose to use the variant.
- **ChatGPT size:** 1536×1024.
- **Crop and export:** a centred 1536×806 band, then 1200×630 PNG.
  `sips --cropToHeightWidth 806 1536 ~/Downloads/og-bg.png --out /tmp/og-crop.png && sips --resampleHeightWidth 630 1200 /tmp/og-crop.png --out design/images/og-background.png`
- **Target path:** `design/images/og-background.png`. Add "Mergen" and "Pay a phone number from the Stellar wallet you already have." on the left in an editor, then export to `apps/web/public/og.png` only if it is clearly better than the code card.
- **Alt text:** "Mergen: pay a phone number from the Stellar wallet you already have."
- **Code fallback:** `apps/web/public/og.png`, rendered from an HTML template: paper, the logo and wordmark, the promise, a number card joined by the arc to a "Stellar wallet" chip.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A wide composition on warm paper #F5F3EE. The entire left 55% of the frame is calm, empty paper with only faint grain, reserved for words added later. In the right 45%: a blank index card of card stock #FDFCF9 with faint ruled lines and a clay #A94A26 tab on its top edge, in the lower part; a small pine-tinted #DDEBE4 pill-shaped paper chip carrying a tiny pine #1E5A47 square, in the upper part; and one fine ink #17181A thread that rises from the card in a smooth arc to the chip. Keep every object at least 60 pixels from the edges. No text, no letters, no numbers.
```

**Fix line:** "The left 55% must be completely empty paper. Make the objects smaller and keep them all on the right."

### 7. Social banner (1500×500)

- **Purpose:** the header image of the team's X profile and similar banners.
- **Where it appears:** X and LinkedIn profile headers.
- **ChatGPT size:** 1536×1024.
- **Crop and export:** a centred 1536×512 band, then 1500×500 PNG.
  `sips --cropToHeightWidth 512 1536 ~/Downloads/banner.png --out /tmp/banner-crop.png && sips --resampleHeightWidth 500 1500 /tmp/banner-crop.png --out design/images/social-banner-1500x500.png`
- **Target path:** `design/images/social-banner-1500x500.png`
- **Alt text:** "A thin thread joining a phone number card to a wallet, on paper."
- **Code fallback:** plain warm paper `#F5F3EE` with the logo and wordmark placed right of centre.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A very wide, low composition on warm paper #F5F3EE. Everything sits inside a horizontal band through the middle third of the frame; the top and bottom thirds are empty paper because they will be cropped. In that band, right of centre: a small blank index card of card stock #FDFCF9 with a clay #A94A26 tab, and to its right a small pine #1E5A47 rounded square paper token, joined by one fine ink #17181A thread in a low, long arc. The left third of the band stays empty, because a profile picture covers the lower left corner. No text, no letters, no numbers.
```

**Fix line:** "Keep every object inside the middle horizontal third and right of centre. Fewer, smaller objects."

### 8. Demo video thumbnail background (1280×720)

- **Purpose:** the background of the demo video's thumbnail and first frame. The title is added in an editor.
- **Where it appears:** YouTube or the submission page, as the video thumbnail.
- **ChatGPT size:** 1536×1024.
- **Crop and export:** a centred 1536×864 band, then 1280×720 PNG.
  `sips --cropToHeightWidth 864 1536 ~/Downloads/thumb.png --out /tmp/thumb-crop.png && sips --resampleHeightWidth 720 1280 /tmp/thumb-crop.png --out design/images/video-thumbnail-1280x720.png`
- **Target path:** `design/images/video-thumbnail-1280x720.png`
- **Alt text:** "Mergen demo: a phone number card joined to a wallet."
- **Code fallback:** a real screenshot of the app with a claimed number and the arc resting on the wallet chip, with the title added in an editor.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A 16:9 top-down still life on warm paper #F5F3EE with a strong, simple silhouette that reads at small thumbnail size. In the lower left half: one larger blank index card of card stock #FDFCF9 with faint ruled lines and a bold clay #A94A26 tab on its top edge. In the right half, slightly higher: a larger pine-tinted #DDEBE4 pill-shaped paper chip carrying a pine #1E5A47 square. One clearly visible ink #17181A thread arcs high between them. The top left third stays empty paper for a title. No text, no letters, no numbers.
```

**Fix line:** "Bigger, bolder objects and fewer of them; the thread clearly visible; strong contrast between the clay and pine parts."

### 9. Submission cover background (1920×1080)

- **Purpose:** the cover image of a submission page and the first slide of a pitch deck. The product name and the promise are added in an editor.
- **Where it appears:** the submission page and the deck.
- **ChatGPT size:** 1536×1024.
- **Crop and export:** a centred 1536×864 band, then 1920×1080 PNG. The small upscale is fine for a soft photographic image.
  `sips --cropToHeightWidth 864 1536 ~/Downloads/cover.png --out /tmp/cover-crop.png && sips --resampleHeightWidth 1080 1920 /tmp/cover-crop.png --out design/images/submission-cover-1920x1080.png`
- **Target path:** `design/images/submission-cover-1920x1080.png`
- **Alt text:** "Mergen: pay a phone number from the Stellar wallet you already have."
- **Code fallback:** `apps/web/public/og.png` scaled onto a 1920×1080 paper canvas, or a screenshot of the landing page hero.

**Prompt (complete: paste it as it is):**

```text
Create an image, 1536×1024 (landscape).

Style: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. A calm, restrained composition with one idea and a lot of empty paper. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay always marks the phone number side, pine always marks the wallet side, and a single thin ink thread is the recurring motif that joins them. It must look like a real photograph of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

A wide 16:9 composition on warm paper #F5F3EE with a great deal of air. The left 50% is empty paper with faint grain, reserved for a title added later. In the right half: a small, neat stack of two blank index cards of card stock #FDFCF9, slightly offset like a card file, the top one with a clay #A94A26 tab; above and to the right, a small pine #1E5A47 rounded square paper token; and one fine ink #17181A thread that leaves the clay tab and rises in a slow, elegant arc to the token. Soft long daylight shadows from the upper left. Editorial, calm, confident. No text, no letters, no numbers.
```

**Fix line:** "Left half completely empty. Objects smaller, one thread only, more air around everything."

## Looping GIFs

Short stop-motion loops of the same paper world, for the README, the submission page, slides and social posts. The site does not use them: its own figures are drawn and animated in code. ChatGPT cannot draw a GIF in one step, so each prompt asks for two things in one message: a sprite sheet of six frames, then a GIF built from it with Python.

1. Start a new conversation for each GIF and paste the whole prompt as it is.
2. If ChatGPT stops after the image, send: "Now do step 2 with the image you just made."
3. If it says it cannot open the image, download the sprite sheet, upload it to the same conversation and send that line again.
4. If the six cells differ in more than the moving part, send the **fix line**.
5. Keep the files in `design/images/gif/`. Do not put them in `apps/web/public`.

Each GIF comes out at about 500×500 pixels with six frames: five quick ones and a held last frame. The slight wobble between frames is the stop-motion look; a jump of the whole scene is not.

### G1. The link

- **Purpose:** a phone number gets joined to a wallet.
- **Target path:** `design/images/gif/mergen-link.gif`

**Prompt (complete: paste it as it is):**

```text
Step 1. Create an image, 1536×1024 (landscape). It is a sprite sheet for a stop-motion animation: six equal cells, three columns by two rows, each cell 512×512, with no gaps, no borders, no grid lines, no labels and no numbers. The cells are read left to right, top row first. They are six photographs of the same table taken moments apart: the camera, the framing, the light, the paper, the objects and their shadows are identical in all six cells. Only the moving part described below changes from one cell to the next.

Style of every cell: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay marks the phone number side and pine marks the wallet side. They must look like real photographs of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

In every cell: warm paper #F5F3EE fills the cell. A blank index card of card stock #FDFCF9 with faint ruled lines and a small clay #A94A26 tab on its top edge lies in the lower left. A small pine #1E5A47 rounded square paper token lies in the upper right. A fine ink #17181A thread is fixed to the clay tab.
First cell: the thread lies in a small neat coil beside the clay tab.
Second cell: the thread has started to uncoil, and its free end has travelled one fifth of the way toward the token.
Third cell: the free end is two fifths of the way there, and the thread forms a low rising arc.
Fourth cell: the free end is three fifths of the way there, and the arc is higher.
Fifth cell: the free end is almost at the token.
Sixth cell: the free end rests on the pine token, and one smooth, complete arc joins the clay tab to the token.

Step 2. Then use Python to cut the sheet into its six cells in reading order, trim 6 pixels from every edge of each cell, shift the frames so the index card sits in exactly the same place in every one, and build an animated GIF that loops forever: the first five frames for 160 ms each and the sixth frame held for 1400 ms. Save it as mergen-link.gif, and also as an animated WebP, mergen-link.webp. Give me both download links.
```

### G2. Money arrives

- **Purpose:** money sent to the number lands in the wallet.
- **Target path:** `design/images/gif/mergen-arrives.gif`

**Prompt (complete: paste it as it is):**

```text
Step 1. Create an image, 1536×1024 (landscape). It is a sprite sheet for a stop-motion animation: six equal cells, three columns by two rows, each cell 512×512, with no gaps, no borders, no grid lines, no labels and no numbers. The cells are read left to right, top row first. They are six photographs of the same table taken moments apart: the camera, the framing, the light, the paper, the objects and their shadows are identical in all six cells. Only the moving part described below changes from one cell to the next.

Style of every cell: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay marks the phone number side and pine marks the wallet side. They must look like real photographs of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

In every cell: warm paper #F5F3EE fills the cell. A blank index card of card stock #FDFCF9 with faint ruled lines and a small clay #A94A26 tab on its top edge lies in the lower left. A small pine #1E5A47 rounded square paper token lies in the upper right. A fine ink #17181A thread joins the clay tab to the token in one smooth arc, the same in every cell. A small, plain, blank disc of pine-tinted #DDEBE4 paper sits on the thread.
First cell: the disc is at the clay tab, at the start of the thread.
Second cell: the disc is one fifth of the way along the thread.
Third cell: the disc is two fifths of the way along the thread.
Fourth cell: the disc is three fifths of the way along the thread.
Fifth cell: the disc is almost at the token.
Sixth cell: the disc rests against the pine token, slightly overlapping it.

Step 2. Then use Python to cut the sheet into its six cells in reading order, trim 6 pixels from every edge of each cell, shift the frames so the index card sits in exactly the same place in every one, and build an animated GIF that loops forever: the first five frames for 160 ms each and the sixth frame held for 1400 ms. Save it as mergen-arrives.gif, and also as an animated WebP, mergen-arrives.webp. Give me both download links.
```

### G3. Turn it off

- **Purpose:** the owner unlinks the number, and the wallet is left alone.
- **Target path:** `design/images/gif/mergen-unlink.gif`

**Prompt (complete: paste it as it is):**

```text
Step 1. Create an image, 1536×1024 (landscape). It is a sprite sheet for a stop-motion animation: six equal cells, three columns by two rows, each cell 512×512, with no gaps, no borders, no grid lines, no labels and no numbers. The cells are read left to right, top row first. They are six photographs of the same table taken moments apart: the camera, the framing, the light, the paper, the objects and their shadows are identical in all six cells. Only the moving part described below changes from one cell to the next.

Style of every cell: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay marks the phone number side and pine marks the wallet side. They must look like real photographs of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

In every cell: warm paper #F5F3EE fills the cell. A blank index card of card stock #FDFCF9 with faint ruled lines and a small clay #A94A26 tab on its top edge lies in the lower left. A small pine #1E5A47 rounded square paper token lies in the upper right. A fine ink #17181A thread is fixed to the clay tab.
First cell: one smooth, complete arc joins the clay tab to the token, and the end of the thread rests on the token.
Second cell: the end of the thread has lifted just off the token, leaving a small gap.
Third cell: the thread has drawn back, and its free end is three fifths of the way from the card to the token.
Fourth cell: the free end is two fifths of the way from the card, and the arc is lower.
Fifth cell: the free end is close to the card.
Sixth cell: the thread lies in a small loose loop beside the clay tab, and the pine token sits alone.

Step 2. Then use Python to cut the sheet into its six cells in reading order, trim 6 pixels from every edge of each cell, shift the frames so the index card sits in exactly the same place in every one, and build an animated GIF that loops forever: the first five frames for 160 ms each and the sixth frame held for 1400 ms. Save it as mergen-unlink.gif, and also as an animated WebP, mergen-unlink.webp. Give me both download links.
```

### G4. Pay a number

- **Purpose:** paying a phone number instead of typing a long address.
- **Target path:** `design/images/gif/mergen-pay.gif`

**Prompt (complete: paste it as it is):**

```text
Step 1. Create an image, 1536×1024 (landscape). It is a sprite sheet for a stop-motion animation: six equal cells, three columns by two rows, each cell 512×512, with no gaps, no borders, no grid lines, no labels and no numbers. The cells are read left to right, top row first. They are six photographs of the same table taken moments apart: the camera, the framing, the light, the paper, the objects and their shadows are identical in all six cells. Only the moving part described below changes from one cell to the next.

Style of every cell: a quiet still life of paper craft, photographed in a design studio. Matte cotton card stock, precisely die-cut, with letterpress-debossed details, fine natural paper fibres and slightly soft, real-world edges. Soft north-window daylight from the upper left, short soft contact shadows, nothing glossy. Shot straight top-down on a medium-format camera with a macro lens at f/8: true-to-life colour, gentle falloff, no perspective distortion. Strict palette, no other hues: warm paper #F5F3EE, card stock #FDFCF9, ink near-black #17181A, warm grey #5E5B55, clay #A94A26 with its pale tint #F6E4DA, pine green #1E5A47 with its pale tint #DDEBE4. Clay marks the phone number side and pine marks the wallet side. They must look like real photographs of real paper, not a render. Absolutely no text, letters, numbers, digits, logos, symbols, flags, people, hands, faces, phones, screens, coins, banknotes, credit cards, glow, neon, gradients, bokeh, sparkles, lens flare, light beams, 3D blobs, plastic or glass, isometric icons, circuit lines, holograms or chains.

In every cell: warm paper #F5F3EE fills the cell. A small blank paper form of card stock #FDFCF9 lies in the left half, with one long empty field drawn as a debossed rectangle across its upper part. A small pine #1E5A47 rounded square paper token lies in the upper right. A clay-tinted #F6E4DA pill-shaped paper chip has a fine ink #17181A thread fixed to it, and the thread runs to the pine token.
First cell: the chip lies on the paper just below the form, and the thread hangs in a loose, slack curve.
Second cell: the chip has moved up onto the lower edge of the form.
Third cell: the chip is halfway between the lower edge of the form and the field.
Fourth cell: the chip touches the lower edge of the field, and the thread is tighter.
Fifth cell: the chip is halfway into the field.
Sixth cell: the chip sits neatly inside the field, fitting it exactly, and the thread forms one clean arc to the token.

Step 2. Then use Python to cut the sheet into its six cells in reading order, trim 6 pixels from every edge of each cell, shift the frames so the paper form sits in exactly the same place in every one, and build an animated GIF that loops forever: the first five frames for 160 ms each and the sixth frame held for 1400 ms. Save it as mergen-pay.gif, and also as an animated WebP, mergen-pay.webp. Give me both download links.
```

**Fix line (all GIFs):** "Make the sprite sheet again. The six cells must be identical except for the one moving part: the same card, the same token, the same positions, the same light. No grid lines, no borders, no labels, no numbers. Then repeat step 2."

### Before a GIF is used

- No text, numbers, grid lines or cell borders in any frame.
- The card, the form and the token do not jump between frames.
- Only the palette of the style block, with clay on the number side and pine on the wallet side.
- The last frame is held long enough to read, and the file is under about 2 MB.

## Before an image replaces its fallback

- No text, letters, numbers, logos, symbols, people, hands or phones anywhere, including tiny marks on cards and chips. Zoom in to check.
- Only the palette in the style block. Clay is on the number side, pine on the wallet side.
- No glow, neon, gradient, bokeh, sparkle or plastic sheen. It looks like a photograph of paper, not a render.
- It reads at its display size: look at it at 50% and at thumbnail size before accepting it.
- The empty space the layout needs is really empty.
- Its paper matches the page: `scripts/match-paper.sh` was run before the export.
- The file is at the exact target path and size, and the WebP is under about 250 KB.
- The code fallback stays in the repository, so the image can be removed at any time.
