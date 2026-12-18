// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../../index.html?raw";
import { deliverEarlyPress } from "./early-press";

const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)![1]!;
const pressed = vi.fn();

beforeEach(() => {
  delete window.mergenEarlyPress;
  document.body.innerHTML = "<button><span>Start</span></button><a href='#x'>Link</a>";
  document.querySelector("button")!.addEventListener("click", pressed);
  // This document has no layout: whatever is asked for is at that point.
  document.elementFromPoint = () => document.querySelector("span");
});
afterEach(() => {
  vi.restoreAllMocks();
  pressed.mockClear();
});

/** Runs the script of index.html on this page, and presses something before the app starts. */
function pressBeforeTheApp(selector: string): void {
  new Function(script)();
  document
    .querySelector(selector)!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 40, clientY: 12 }));
  pressed.mockClear();
}

describe("a press that came before the app", () => {
  it("reaches the same button once the app is there, and only once", () => {
    pressBeforeTheApp("span");
    expect(window.mergenEarlyPress).toMatchObject({ x: 40, y: 12 });
    deliverEarlyPress();
    expect(pressed).toHaveBeenCalledTimes(1);
    deliverEarlyPress();
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("is left alone when it was long ago", () => {
    pressBeforeTheApp("span");
    const { at } = window.mergenEarlyPress!;
    vi.spyOn(performance, "now").mockReturnValue(at + 5_000);
    deliverEarlyPress();
    expect(pressed).not.toHaveBeenCalled();
  });

  it("is not kept for a link, which works without the app", () => {
    pressBeforeTheApp("a");
    expect(window.mergenEarlyPress ?? null).toBeNull();
  });

  it("is not kept any more once the app has started", () => {
    pressBeforeTheApp("span");
    deliverEarlyPress();
    document.querySelector("span")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(window.mergenEarlyPress).toBeNull();
  });
});
