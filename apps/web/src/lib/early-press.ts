/**
 * A press that came before the app.
 *
 * The page is in the HTML, so somebody on a slow line can read it and press a button before the
 * scripts are there. A link works anyway. A press on a button would be lost: the script in
 * index.html keeps the last one, and the app gives it to the same button when it starts.
 */

/** What index.html keeps: where, and when (performance.now()). */
export interface EarlyPress {
  x: number;
  y: number;
  at: number;
}

/**
 * Older than this it is not repeated. The person has gone on to something else, and the browser
 * has forgotten that they pressed at all, which a fingerprint prompt asks for.
 */
const STILL_MEANT_MS = 4_500;

declare global {
  interface Window {
    mergenEarlyPress?: EarlyPress | null;
  }
}

/** Call it when the app's own buttons are on the page. */
export function deliverEarlyPress(win: Window = window): void {
  const press = win.mergenEarlyPress;
  // The script stops keeping them.
  win.mergenEarlyPress = null;
  if (!press || win.performance.now() - press.at > STILL_MEANT_MS) return;
  win.document.elementFromPoint(press.x, press.y)?.closest("button")?.click();
}
