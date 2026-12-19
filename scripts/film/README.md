# The films

Two films are made by the scripts in this folder, from the running app:

- **The loop** on the landing page: about 20 seconds, no sound, in English and Turkish, with two phones side by side for a large screen and one at a time for a phone. It goes to [apps/web/public/video](../../apps/web/public/video).
- **The long film**: about two and a half minutes, in English, with subtitles. It goes to a folder you name.

Every payment in them is a real one on Stellar's test network, made by pressing the real buttons. Nothing of the app is drawn, changed or sped up in a way that hides something: waiting is cut out, and typing runs a little faster. The long film has a few drawn scenes in between (the problem, the code, the contracts, the last card).

## Make them again

After a change that people can see, film again. You need `pnpm install`, Playwright's Chromium (`pnpm --filter @mergenpay/web exec playwright install chromium`), ffmpeg with libx264 and libsvtav1, and the app running: `pnpm dev`, a local build, or the public site.

```sh
node scripts/film/record-loop.mjs en        # films: about four minutes
node scripts/film/loop.mjs en wide --look   # pictures of the cut, to look at
node scripts/film/loop.mjs en wide          # the film: about two minutes
node scripts/film/loop.mjs en tall

node scripts/film/record-demo.mjs           # films: about ten minutes
node scripts/film/demo.mjs --look
node scripts/film/demo.mjs ~/Desktop        # the film and its subtitles
```

The same with `tr` for the Turkish loop, and with `es` for the Spanish one. The site shows the English film for a language until its files are in `apps/web/public/video`. One take links one number, and the long one three. The number service gives one address 30 an hour.

| Setting     | Default                  | What it is                                                         |
| ----------- | ------------------------ | ------------------------------------------------------------------ |
| `FILM_SITE` | `http://localhost:5173`  | Where the app runs                                                 |
| `FILM_WORK` | a folder in the temp one | Takes and unfinished pictures. One long take is about one gigabyte |
| `FFMPEG`    | `ffmpeg`                 | The program that writes the files                                  |

## How it works

1. **Filming** ([lib/phone.mjs](lib/phone.mjs)). Each phone is a browser of its own, with a virtual fingerprint reader. Chromium hands over every picture it draws, at three times the size of the page. Drawing that takes longer than a film allows, so the page's own clock and its animations run at a fifth of their speed while the camera runs. The result is a smooth 60 pictures in a second. What was pressed, where and when, and named moments such as `sent1` are kept beside the pictures. The steps find buttons by the app's own words ([lib/words.mjs](lib/words.mjs)), so a changed sentence stops the take instead of spoiling it.
2. **Cutting** ([loop.mjs](loop.mjs), [demo.mjs](demo.mjs)). A cut is a list: show this phone from this moment to that one, say this sentence, look at the other phone. It is made from the named moments, so it fits a new take without changes.
3. **The stage** ([stage](stage)). One page that draws any moment of the cut: the screens, the finger, the thread and the words, in the fonts and colours of the app. [lib/render.mjs](lib/render.mjs) photographs it once for every picture of the film, and ffmpeg writes the files: AV1 for the browsers that know it, H.264 for all others.
