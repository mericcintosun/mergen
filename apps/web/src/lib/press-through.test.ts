// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installPressThrough } from "./press-through";

/**
 * While a view transition runs, the browser sends every press to <html>. These
 * tests stand in for the browser: a fake transition, a press on <html>, and a
 * control that sits "under the pointer".
 */

interface FakeTransition {
  ready: Promise<void>;
  finished: Promise<void>;
  updateCallbackDone: Promise<void>;
  skipTransition: ReturnType<typeof vi.fn>;
  /** The new state is on screen: the animation can start. */
  draw: () => void;
  /** The animation has ended. */
  finish: () => void;
}

function fakeTransition(): FakeTransition {
  let draw!: () => void;
  let finish!: () => void;
  const ready = new Promise<void>((resolve) => (draw = resolve));
  const finished = new Promise<void>((resolve) => (finish = resolve));
  return {
    ready,
    finished,
    updateCallbackDone: Promise.resolve(),
    skipTransition: vi.fn(() => finish()),
    draw,
    finish,
  };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const root = document.documentElement;
let uninstall: () => void;
let transition: FakeTransition;
let button: HTMLButtonElement;
let clicks: Event[];
/** What the page says is under the pointer. */
let underPointer: Element | null;

function pressOnRoot(type: "pointerdown" | "mousedown" | "click", init: MouseEventInit = {}) {
  const base = { bubbles: true, cancelable: true, clientX: 100, clientY: 20, button: 0, ...init };
  const event =
    type === "pointerdown"
      ? new PointerEvent(type, { ...base, isPrimary: true, pointerId: 1 })
      : new MouseEvent(type, base);
  root.dispatchEvent(event);
  return event;
}

/** A change of look or of page starts, and its new state reaches the screen. */
async function startTransition({ drawn = true } = {}) {
  transition = fakeTransition();
  document.startViewTransition(() => undefined);
  if (drawn) transition.draw();
  await tick();
}

beforeEach(() => {
  document.body.innerHTML = "";
  button = document.createElement("button");
  button.textContent = "Switch";
  document.body.append(button);
  clicks = [];
  button.addEventListener("click", (event) => clicks.push(event));
  underPointer = button;
  document.elementFromPoint = () => underPointer;
  (document as { startViewTransition?: unknown }).startViewTransition = () => transition;
  uninstall = installPressThrough(window);
});

afterEach(() => {
  uninstall();
  delete (document as { startViewTransition?: unknown }).startViewTransition;
});

describe("a press while the page is changing", () => {
  it("ends the transition and reaches the control under the pointer", async () => {
    await startTransition();
    pressOnRoot("pointerdown");
    expect(transition.skipTransition).toHaveBeenCalledTimes(1);
    pressOnRoot("mousedown");
    pressOnRoot("click");
    expect(clicks).toHaveLength(1);
    expect(document.activeElement).toBe(button);
  });

  it("is hidden from everything else as a press on the empty page", async () => {
    const outside = vi.fn();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("click", outside);
    await startTransition();
    pressOnRoot("pointerdown");
    const down = pressOnRoot("mousedown");
    pressOnRoot("click");
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("click", outside);
    // The only thing the page hears is the click on the control itself.
    expect(outside).toHaveBeenCalledTimes(1);
    expect((outside.mock.calls[0]![0] as Event).target).toBe(button);
    // The keyboard focus is not dropped by the press on <html>.
    expect(down.defaultPrevented).toBe(true);
  });

  it("waits for the new state to be drawn before it ends the transition", async () => {
    await startTransition({ drawn: false });
    pressOnRoot("pointerdown");
    pressOnRoot("click");
    expect(transition.skipTransition).not.toHaveBeenCalled();
    expect(clicks).toHaveLength(0);
    transition.draw();
    await tick();
    expect(transition.skipTransition).toHaveBeenCalledTimes(1);
    expect(clicks).toHaveLength(1);
  });

  it("does not deliver a second click when the tap finds its control by itself", async () => {
    await startTransition();
    pressOnRoot("pointerdown");
    // A touch tap: after the transition ended, the browser sends the click to the control.
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(clicks).toHaveLength(1);
  });

  it("leaves a disabled control alone", async () => {
    button.disabled = true;
    await startTransition();
    pressOnRoot("pointerdown");
    pressOnRoot("click");
    expect(clicks).toHaveLength(0);
  });

  it("leaves a press with a modifier key or another button alone", async () => {
    await startTransition();
    pressOnRoot("pointerdown", { metaKey: true });
    pressOnRoot("click", { metaKey: true });
    pressOnRoot("pointerdown", { button: 2 });
    pressOnRoot("click", { button: 2 });
    expect(transition.skipTransition).not.toHaveBeenCalled();
    expect(clicks).toHaveLength(0);
  });

  it("does not treat a click somewhere else as the same press", async () => {
    await startTransition();
    pressOnRoot("pointerdown", { clientX: 100, clientY: 20 });
    pressOnRoot("click", { clientX: 300, clientY: 400 });
    expect(clicks).toHaveLength(0);
  });

  it("does nothing when the press is on the empty page", async () => {
    underPointer = document.body;
    await startTransition();
    pressOnRoot("pointerdown");
    const click = pressOnRoot("click");
    expect(clicks).toHaveLength(0);
    expect(click.defaultPrevented).toBe(false);
  });
});

describe("when nothing is changing", () => {
  it("leaves every press alone", async () => {
    const outside = vi.fn();
    document.addEventListener("pointerdown", outside);
    pressOnRoot("pointerdown");
    pressOnRoot("click");
    document.removeEventListener("pointerdown", outside);
    expect(outside).toHaveBeenCalledTimes(1);
    expect(clicks).toHaveLength(0);
  });

  it("leaves presses alone again once a transition has ended", async () => {
    await startTransition();
    transition.finish();
    await tick();
    pressOnRoot("pointerdown");
    pressOnRoot("click");
    expect(transition.skipTransition).not.toHaveBeenCalled();
    expect(clicks).toHaveLength(0);
  });

  it("leaves a press that reached a control alone, even during a transition", async () => {
    await startTransition();
    button.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, isPrimary: true, button: 0 }),
    );
    expect(transition.skipTransition).not.toHaveBeenCalled();
  });
});

describe("installing", () => {
  it("is a no-op where the browser has no view transitions", () => {
    uninstall();
    delete (document as { startViewTransition?: unknown }).startViewTransition;
    const stop = installPressThrough(window);
    expect((document as { startViewTransition?: unknown }).startViewTransition).toBeUndefined();
    stop();
  });

  it("puts the browser's own function back when it stops", () => {
    const wrapped = document.startViewTransition;
    uninstall();
    expect(document.startViewTransition).not.toBe(wrapped);
  });
});
