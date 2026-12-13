/**
 * Presses that come while the page is changing.
 *
 * A view transition (a change of look, a move between pages) is drawn from
 * pictures of the page in a layer above it. Until the animation ends the page
 * itself takes no press at all: every press lands on <html>, whatever is
 * under the pointer. A second press that came within that half second was
 * lost, so a control seemed to need two presses.
 *
 * Installed once at start-up, this ends the running transition as soon as a
 * press lands on nothing, and hands the click to the control under the
 * pointer. The animation gives way to the person; it never makes them wait.
 *
 * It is a no-op where the browser has no view transitions.
 */

/** A press and its click are one gesture only this close together. */
const SAME_PRESS_MS = 1500;
const SAME_PLACE_PX = 12;

interface Rescued {
  x: number;
  y: number;
  at: number;
}

type Start = Document["startViewTransition"];

/**
 * Starts watching. Returns a function that stops watching and puts the
 * browser's own `startViewTransition` back (tests use it).
 */
export function installPressThrough(win: Window & typeof globalThis = window): () => void {
  const doc = win.document;
  const native: Start | undefined = doc.startViewTransition;
  if (typeof native !== "function") return () => undefined;
  const root = doc.documentElement;

  /** The transition that is running, if any. */
  let active: ViewTransition | null = null;
  /** True once its new state is on screen and only the animation is left. */
  let drawn = false;
  /** The transition this module has already asked to end. */
  let ended: ViewTransition | null = null;
  /** A press that landed on <html> during a transition, until its click arrives. */
  let rescued: Rescued | null = null;
  /** True while this module hands a click on: that click is not a press to rescue. */
  let delivering = false;

  const wrapped = function (this: Document, ...args: Parameters<Start>) {
    const transition = native.apply(doc, args);
    active = transition;
    drawn = false;
    const settle = () => {
      if (active !== transition) return;
      active = null;
      drawn = false;
    };
    transition.ready.then(
      () => {
        if (active === transition) drawn = true;
      },
      () => undefined,
    );
    transition.finished.then(settle, settle);
    return transition;
  } as Start;
  doc.startViewTransition = wrapped;

  /**
   * Ends the running transition, then calls `then`. A transition is never cut
   * short before its new state is drawn: whoever started it is still waiting
   * for that. Once it is drawn, ending it is immediate.
   */
  function endTransition(then?: () => void) {
    const transition = active;
    if (!transition) {
      then?.();
      return;
    }
    const skip = () => {
      if (active === transition && ended !== transition) {
        ended = transition;
        transition.skipTransition();
      }
      then?.();
    };
    if (drawn) skip();
    else transition.ready.then(skip, () => then?.());
  }

  function plain(event: MouseEvent) {
    return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey;
  }

  /** The control at a point of the page, or null for the empty page and for a disabled control. */
  function controlAt(x: number, y: number): Element | null {
    const target = doc.elementFromPoint(x, y);
    if (!target || target === root || target === doc.body) return null;
    if (target.closest(":disabled")) return null;
    return target;
  }

  function deliver(target: Element, x: number, y: number, source: MouseEvent) {
    const focusable = target.closest<HTMLElement>(
      "a[href], button, input, select, textarea, summary, [tabindex]",
    );
    if (focusable && focusable.tabIndex >= 0) focusable.focus({ preventScroll: true });
    const init: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: win,
      detail: 1,
      clientX: x,
      clientY: y,
      screenX: source.screenX,
      screenY: source.screenY,
      button: 0,
      buttons: 0,
      shiftKey: source.shiftKey,
    };
    const Click = typeof win.PointerEvent === "function" ? win.PointerEvent : win.MouseEvent;
    delivering = true;
    try {
      target.dispatchEvent(new Click("click", init));
    } finally {
      delivering = false;
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (delivering) return;
    rescued = null;
    if (!active || event.target !== root) return;
    if (!event.isPrimary || !plain(event)) return;
    // The page becomes live again at once, so the rest of this press can reach it.
    endTransition();
    // Nothing should take this for a press on the empty page: an open menu or
    // sheet would close.
    event.stopImmediatePropagation();
    rescued = { x: event.clientX, y: event.clientY, at: event.timeStamp };
  }

  function onMouseDown(event: MouseEvent) {
    if (delivering || !rescued || event.target !== root) return;
    event.stopImmediatePropagation();
    // Keeps the keyboard focus where it is: a press on <html> would drop it.
    event.preventDefault();
  }

  function onClick(event: MouseEvent) {
    if (delivering) return;
    const press = rescued;
    rescued = null;
    // After the transition ends, a touch tap finds its control by itself.
    if (!press || event.target !== root || !plain(event)) return;
    if (event.timeStamp - press.at > SAME_PRESS_MS) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > SAME_PLACE_PX) return;
    const { clientX: x, clientY: y } = event;

    if (active && !drawn) {
      // The new state is not on screen yet. Hold the click until it is.
      event.stopImmediatePropagation();
      event.preventDefault();
      endTransition(() => {
        const target = controlAt(x, y);
        if (target) deliver(target, x, y, event);
      });
      return;
    }

    endTransition();
    const target = controlAt(x, y);
    // A press on the empty page: there is nothing to hand it to.
    if (!target) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    deliver(target, x, y, event);
  }

  win.addEventListener("pointerdown", onPointerDown, true);
  win.addEventListener("mousedown", onMouseDown, true);
  win.addEventListener("click", onClick, true);

  return () => {
    win.removeEventListener("pointerdown", onPointerDown, true);
    win.removeEventListener("mousedown", onMouseDown, true);
    win.removeEventListener("click", onClick, true);
    if (doc.startViewTransition === wrapped) doc.startViewTransition = native;
    active = null;
    ended = null;
    rescued = null;
  };
}
