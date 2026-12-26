# The films

Two films are made by the scripts in this folder, from the running app:

- **The loop** on the landing page: about 20 seconds, no sound, in English, Spanish and Turkish, with two phones side by side for a large screen and one at a time for a phone. It goes to [apps/web/public/video](../../apps/web/public/video), and the wide English one, smaller, to [docs/media/mergen-loop.webp](../../docs/media/mergen-loop.webp) for the README.
- **The long film**: a little under three minutes, in English, with subtitles. It goes to a folder you name.

Every payment in them is a real one on Stellar's test network, made by pressing the real buttons. Nothing of the app is drawn, changed or sped up in a way that hides something: waiting is cut out, and typing runs a little faster. The long film has a few drawn scenes in between (the problem, the payment that the main network refused, what happens to a real number, the code, the contracts, the last card). In its scene with a number of one's own, a page of the app stands in for Telegram's window, because a film cannot show a real person's number. The film says so on the picture.

## Make them again

After a change that people can see, film again. You need `pnpm install`, Playwright's Chromium (`pnpm --filter @mergenpay/web exec playwright install chromium`), ffmpeg with libx264 and libsvtav1, and the app running: `pnpm dev`, a local build, or the public site.

```sh
node scripts/film/record-loop.mjs en        # films: about four minutes
node scripts/film/loop.mjs en wide --look   # pictures of the cut, to look at
node scripts/film/loop.mjs en wide          # the film: about two minutes
node scripts/film/loop.mjs en tall
node scripts/film/readme-loop.mjs         # the README's moving picture, from the wide English film

node scripts/film/record-demo.mjs           # films: about ten minutes
node scripts/film/record-own.mjs            # films a number of one's own: about a minute and a half
node scripts/film/demo.mjs --look
node scripts/film/demo.mjs ~/Desktop        # the film, its subtitles and its chapters
```

The same with `tr` for the Turkish loop, and with `es` for the Spanish one. The site shows the English film for a language until its files are in `apps/web/public/video`. One take links one number, and the long one three. `record-demo.mjs` and `record-own.mjs` need the sandbox (`pnpm dev`): the first one uses its contracts, and for the second one the public site would ask the real Telegram. `record-own.mjs` turns its number off again at the end. The number service gives one address 30 an hour.

| Setting     | Default                  | What it is                                                         |
| ----------- | ------------------------ | ------------------------------------------------------------------ |
| `FILM_SITE` | `http://localhost:5173`  | Where the app runs                                                 |
| `FILM_WORK` | a folder in the temp one | Takes and unfinished pictures. One long take is about one gigabyte |
| `FFMPEG`    | `ffmpeg`                 | The program that writes the files                                  |
| `IMG2WEBP`  | `img2webp`               | From libwebp: writes the README's moving picture                   |

## How it works

1. **Filming** ([lib/phone.mjs](lib/phone.mjs)). Each phone is a browser of its own, with a virtual fingerprint reader. Chromium hands over every picture it draws, at three times the size of the page. Drawing that takes longer than a film allows, so the page's own clock and its animations run at a fifth of their speed while the camera runs. The result is a smooth 60 pictures in a second. What was pressed, where and when, and named moments such as `sent1` are kept beside the pictures. The steps find buttons by the app's own words ([lib/words.mjs](lib/words.mjs)), so a changed sentence stops the take instead of spoiling it.
2. **Cutting** ([loop.mjs](loop.mjs), [demo.mjs](demo.mjs)). A cut is a list: show this phone from this moment to that one, say this sentence, look at the other phone. It is made from the named moments, so it fits a new take without changes.
3. **The stage** ([stage](stage)). One page that draws any moment of the cut: the screens, the finger, the thread and the words, in the fonts and colours of the app. The film lies on the tone of the site's figure panels, so on the landing page it sits like the other figures. [lib/render.mjs](lib/render.mjs) photographs it once for every picture of the film, and ffmpeg writes the files: AV1 for the browsers that know it, H.264 for all others. The loop's files say their colours are sRGB, which is what the pictures are, so Chrome, Safari and Firefox show its paper as the colour of the page around it. The long film says BT.709, as video sites expect.
