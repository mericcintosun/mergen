// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HoldToConfirm } from "./hold-to-confirm";

/** A payment starts only after a real hold, and a press that was too short is answered. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const onConfirm = vi.fn<() => void>();

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      <HoldToConfirm
        label="Hold to send"
        holdingLabel="Keep holding…"
        description="Press and hold to send $1"
        onConfirm={onConfirm}
      />,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const button = () => document.querySelector("button")!;
const key = (type: "keydown" | "keyup") =>
  act(() => void button().dispatchEvent(new KeyboardEvent(type, { key: " ", bubbles: true })));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** What is written on the button. The words on their way out are still there for a moment. */
const says = (words: string) => button().textContent.includes(words);
const aloud = () => document.querySelector('[role="status"]')!.textContent;

describe("the button that has to be held", () => {
  it("says so for a moment longer after a press that was too short", async () => {
    expect(says("Keep holding…")).toBe(false);
    key("keydown");
    await wait(200);
    expect(button().dataset.holding).toBe("true");
    expect(aloud()).toBe("");

    key("keyup");
    await wait(1000);
    expect(button().dataset.holding).toBe("false");
    expect(says("Keep holding…")).toBe(true);
    expect(aloud()).toBe("Keep holding…");

    await wait(1500);
    expect(says("Hold to send")).toBe(true);
    expect(aloud()).toBe("");
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("starts afresh with the next press, however soon it comes", async () => {
    key("keydown");
    await wait(100);
    key("keyup");
    await wait(300);
    key("keydown");
    expect(aloud()).toBe("");
    await wait(1000);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    key("keyup");
    await wait(100);
    expect(aloud()).toBe("");
  });

  it("says nothing when the focus leaves a button that nobody pressed", () => {
    act(() => button().focus());
    act(() => button().blur());
    expect(aloud()).toBe("");
    expect(says("Keep holding…")).toBe(false);
  });
});
