// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AmountStepper, typedAmount } from "./amount-stepper";
import { Keypad } from "./keypad";

/**
 * The amount can be typed as well as stepped. These tests are about the typing: when it starts,
 * what is taken and what is not, how it ends, and that its digits belong to it alone.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// The rolling digits are an element of their own, which this browser does not have.
if (!customElements.get("number-flow-react"))
  customElements.define(
    "number-flow-react",
    class extends HTMLElement {
      willUpdate() {}
      didUpdate() {}
    },
  );
if (!("fonts" in document)) Object.assign(document, { fonts: new EventTarget() });

let root: Root | null = null;
const onChange = vi.fn<(v: number) => void>();
const onDigit = vi.fn<(digit: string) => void>();

/** The amount as Pay has it, next to the number pad that listens to the whole page. */
function Amount({ from }: { from: number }) {
  const [value, setValue] = useState(from);
  return (
    <>
      <AmountStepper
        value={value}
        onChange={(v) => {
          onChange(v);
          setValue(v);
        }}
        min={1}
        max={100}
        step={1}
        format={{ style: "currency", currency: "USD", maximumFractionDigits: 0 }}
        label="Amount"
        valueText={`$${value}`}
        labels={{ increase: "Add 1", decrease: "Take away 1" }}
      />
      <Keypad
        onDigit={onDigit}
        onBackspace={() => undefined}
        onClear={() => undefined}
        labels={{ backspace: "Delete last digit", clear: "Clear", group: "Number pad" }}
      />
    </>
  );
}

function mount(from = 5) {
  const page = createRoot(document.body.appendChild(document.createElement("div")));
  root = page;
  act(() => page.render(<Amount from={from} />));
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.clearAllMocks();
});

const amount = () => document.querySelector<HTMLElement>('[role="spinbutton"]')!;
const field = () => document.querySelector<HTMLInputElement>("input");
/** What the amount is, as a screen reader hears it. */
const now = () => amount().getAttribute("aria-valuenow");
const tap = () => act(() => amount().click());
const button = (name: string) =>
  act(() => document.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());

/** Presses a key where the focus is. */
function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  act(() => void document.activeElement!.dispatchEvent(event));
  return event;
}

/** Puts this in the field, as typing or pasting does. */
function type(text: string) {
  const input = field()!;
  // React notices only what goes through the browser's own setter.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  act(() => void input.dispatchEvent(new Event("input", { bubbles: true })));
}

describe("what is kept of what was typed", () => {
  it("is a whole number, and never more than the most there can be", () => {
    const kept = {
      "": "",
      "7": "7",
      "07": "7",
      "0": "0",
      "100": "100",
      "101": "100",
      "5000000000000000000000": "100",
      abc: "",
      $25: "25",
      "US$ 25": "25",
      "25 $": "25",
    };
    for (const [text, is] of Object.entries(kept)) expect(typedAmount(text, 100), text).toBe(is);
  });

  it("ends at a dot or a comma, so that cents never turn into dollars", () => {
    expect(typedAmount("2.", 100)).toBe("2.");
    expect(typedAmount("2.5", 100)).toBe("2.");
    expect(typedAmount("2,50", 100)).toBe("2,");
    expect(typedAmount("$12.50", 100)).toBe("12.");
    expect(typedAmount(".5", 100)).toBe("0.");
  });
});

describe("typing the amount", () => {
  it("starts with a tap, with everything selected", () => {
    mount();
    expect(field()).toBeNull();
    tap();
    expect(document.activeElement).toBe(field());
    expect(field()).toMatchObject({ value: "5", selectionStart: 0, selectionEnd: 1 });
    expect(field()!.inputMode).toBe("numeric");
    // Nothing has changed yet, and it is still the same control to a screen reader.
    expect(onChange).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[role="spinbutton"]')).toHaveLength(1);
    expect(amount().getAttribute("aria-label")).toBe("Amount");
    expect(now()).toBe("5");
  });

  it("starts with Enter or with a digit, and not with the focus alone", () => {
    mount();
    act(() => amount().focus());
    expect(field()).toBeNull();
    press("Enter");
    expect(field()).toMatchObject({ value: "5", selectionStart: 0, selectionEnd: 1 });
    press("Enter");

    expect(press("8").defaultPrevented).toBe(true); // or the browser writes a second 8
    expect(field()).toMatchObject({ value: "8", selectionStart: 1, selectionEnd: 1 });
    expect(now()).toBe("8");
  });

  it("counts at once, and is taken over with Enter", () => {
    mount();
    tap();
    type("2");
    type("25");
    expect(onChange).toHaveBeenLastCalledWith(25);
    press("Enter");
    expect(field()).toBeNull();
    expect(now()).toBe("25");
    // The next digit is still meant for the amount.
    expect(document.activeElement).toBe(amount());
  });

  it("is taken over when the field is left", () => {
    mount();
    tap();
    type("40");
    act(() => field()!.blur());
    expect(field()).toBeNull();
    expect(now()).toBe("40");
  });

  it("is undone with Escape", () => {
    mount();
    tap();
    type("40");
    press("Escape");
    expect(field()).toBeNull();
    expect(now()).toBe("5");
    expect(document.activeElement).toBe(amount());
  });

  it("leaves the amount as it was when the field is left empty", () => {
    mount();
    tap();
    type("40");
    type("");
    expect(field()!.value).toBe("");
    expect(now()).toBe("5");
    act(() => field()!.blur());
    expect(now()).toBe("5");
  });

  it("stays between the least and the most", () => {
    mount();
    tap();
    type("500");
    expect(field()!.value).toBe("100");
    expect(now()).toBe("100");
    type("0");
    press("Enter");
    expect(now()).toBe("1");
  });

  it("goes together with plus, minus and the arrow keys", () => {
    mount();
    tap();
    type("30");
    // A phone can leave the field focused while a button is pressed.
    button("Add 1");
    expect(field()!.value).toBe("31");
    press("ArrowDown");
    press("PageDown");
    expect(field()!.value).toBe("20");
    // These move between the digits of a field.
    for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"])
      expect(press(key).defaultPrevented, key).toBe(false);
    expect(now()).toBe("20");
    press("Enter");
    press("ArrowRight");
    expect(now()).toBe("21");
    press("End");
    expect(now()).toBe("100");
  });

  it("keeps its digits from the phone number", () => {
    mount();
    tap();
    press("7");
    press("Enter");
    press("9");
    press("Escape");
    expect(onDigit).not.toHaveBeenCalled();
    // Once the amount is left, they go there again.
    act(() => amount().blur());
    press("3");
    expect(onDigit).toHaveBeenCalledExactlyOnceWith("3");
  });
});
