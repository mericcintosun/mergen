// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypad, typedElsewhere } from "./keypad";

/**
 * The keypad listens to the whole page, so that a number can be typed without
 * clicking anything first. These tests make sure it only takes keys that belong
 * to nobody else: not the country search, not the note, not an open dialog.
 */

// React's act() asks for this flag when no test library sets it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const labels = { backspace: "Delete last digit", clear: "Clear", group: "Number pad" };

function handlers() {
  return {
    onDigit: vi.fn<(digit: string) => void>(),
    onBackspace: vi.fn<() => void>(),
    onClear: vi.fn<() => void>(),
    onPaste: vi.fn<(text: string) => void>(),
    onPlus: vi.fn<() => void>(),
  };
}

let root: Root;
let host: HTMLElement;
let on: ReturnType<typeof handlers>;

function mount(props: { disabled?: boolean; plus?: boolean } = {}) {
  on = handlers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root.render(
      <Keypad
        onDigit={on.onDigit}
        onBackspace={on.onBackspace}
        onClear={on.onClear}
        onPaste={on.onPaste}
        onPlus={props.plus === false ? undefined : on.onPlus}
        disabled={props.disabled}
        labels={labels}
      />,
    );
  });
}

/** Adds markup next to the keypad and returns its first element. */
function add(html: string): HTMLElement {
  const box = document.createElement("div");
  box.innerHTML = html;
  document.body.append(box);
  return box.firstElementChild as HTMLElement;
}

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function paste(target: EventTarget, text: string): Event {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function calls(): number {
  return Object.values(on).reduce((sum, handler) => sum + handler.mock.calls.length, 0);
}

function key(name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find(
    (button) => (button.getAttribute("aria-label") ?? button.textContent) === name,
  );
  if (!found) throw new Error(`no key named ${name}`);
  return found;
}

beforeEach(() => mount());

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("keys typed on the page", () => {
  it("types digits, deletes and clears", () => {
    expect(press(document.body, "7").defaultPrevented).toBe(true);
    expect(on.onDigit).toHaveBeenCalledExactlyOnceWith("7");

    press(document.body, "Backspace");
    expect(on.onBackspace).toHaveBeenCalledOnce();
    press(document.body, "Delete");
    expect(on.onClear).toHaveBeenCalledOnce();
    press(document.body, "+");
    expect(on.onPlus).toHaveBeenCalledOnce();
  });

  it("takes them from a button too, such as the country button after a country is picked", () => {
    const button = add("<button type='button'>Country</button>");
    press(button, "5");
    expect(on.onDigit).toHaveBeenCalledExactlyOnceWith("5");
  });

  it("leaves every other key to the page", () => {
    for (const other of ["a", "Enter", " ", "Tab", "ArrowDown", "Escape", "-", "12"]) {
      expect(press(document.body, other).defaultPrevented).toBe(false);
    }
    expect(calls()).toBe(0);
  });

  it("leaves shortcuts and keys that something else handled", () => {
    press(document.body, "1", { ctrlKey: true });
    press(document.body, "1", { metaKey: true });
    press(document.body, "1", { altKey: true });
    press(document.body, "1", { isComposing: true });

    const button = add("<button type='button'>Handled</button>");
    button.addEventListener("keydown", (event) => event.preventDefault());
    press(button, "1");
    expect(calls()).toBe(0);
  });

  it("does nothing for a plus when no plus is wanted", () => {
    act(() => root.unmount());
    mount({ plus: false });
    expect(press(document.body, "+").defaultPrevented).toBe(false);
    expect(calls()).toBe(0);
  });

  it("does nothing while it is disabled", () => {
    act(() => root.unmount());
    mount({ disabled: true });
    expect(press(document.body, "7").defaultPrevented).toBe(false);
    paste(document.body, "07700 900 100");
    expect(calls()).toBe(0);
  });
});

describe("keys typed somewhere else", () => {
  it.each([
    ["an input", "<input />"],
    ["a search input", "<input type='search' role='combobox' />"],
    ["a textarea", "<textarea></textarea>"],
    ["a select", "<select><option>1</option></select>"],
    ["an editable element", "<div contenteditable='true'></div>"],
    ["an editable element with no value", "<div contenteditable></div>"],
    ["a custom text field", "<div role='textbox' tabindex='0'></div>"],
    ["a custom search field", "<div role='searchbox' tabindex='0'></div>"],
    ["a stepper", "<div role='spinbutton' tabindex='0'></div>"],
    ["a slider", "<div role='slider' tabindex='0'></div>"],
  ])("are left alone in %s", (_name, html) => {
    const field = add(html);
    for (const typed of ["7", "Backspace", "Delete", "+"]) {
      expect(press(field, typed).defaultPrevented).toBe(false);
    }
    expect(paste(field, "07700 900 100").defaultPrevented).toBe(false);
    expect(calls()).toBe(0);
  });

  it("are left alone inside an editable element", () => {
    const editable = add("<div contenteditable='true'><p><b>bold</b></p></div>");
    press(editable.querySelector("b")!, "7");
    expect(calls()).toBe(0);
  });

  it("are taken again where editing is switched off", () => {
    const plain = add("<div contenteditable='false' tabindex='0'></div>");
    press(plain, "7");
    expect(on.onDigit).toHaveBeenCalledExactlyOnceWith("7");
  });

  it.each([
    ["a dialog, drawer or popover", "dialog"],
    ["an alert dialog", "alertdialog"],
    ["a menu", "menu"],
  ])("are left alone while %s is open, wherever the focus is", (_name, role) => {
    const layer = add(
      `<div role='${role}' data-state='open'><button type='button'>In</button></div>`,
    );
    // Focus inside the layer, and focus that has not moved into it yet.
    press(layer.querySelector("button")!, "7");
    press(document.body, "7");
    press(document.body, "Backspace");
    paste(document.body, "07700 900 100");
    expect(calls()).toBe(0);

    layer.parentElement?.remove();
    press(document.body, "7");
    expect(on.onDigit).toHaveBeenCalledExactlyOnceWith("7");
  });

  it("are left alone in a list of options", () => {
    const list = add("<div role='listbox'><div role='option' tabindex='0'>One</div></div>");
    press(list.querySelector("[role=option]")!, "7");
    expect(calls()).toBe(0);
  });

  it("are taken again as soon as a layer starts to close", () => {
    // Radix and vaul keep a closing layer in the page while it animates out.
    const closing = add(
      "<div role='dialog' data-state='closed'><button type='button'>In</button></div>",
    );
    press(document.body, "7");
    expect(on.onDigit).toHaveBeenCalledExactlyOnceWith("7");
    // A key that is still aimed at the closing layer stays with it.
    press(closing.querySelector("button")!, "8");
    expect(on.onDigit).toHaveBeenCalledOnce();
  });
});

describe("typedElsewhere", () => {
  it("is false for the page, a button and nothing at all", () => {
    expect(typedElsewhere(document.body)).toBe(false);
    expect(typedElsewhere(add("<button type='button'>Review</button>"))).toBe(false);
    expect(typedElsewhere(null)).toBe(false);
    expect(typedElsewhere(window)).toBe(false);
  });

  it("is true in a field and under an open layer", () => {
    expect(typedElsewhere(add("<input />"))).toBe(true);
    add("<div role='dialog' data-state='open'></div>");
    expect(typedElsewhere(document.body)).toBe(true);
  });
});

describe("pasting", () => {
  it("hands the pasted text over", () => {
    expect(paste(document.body, "+44 7700 900 100").defaultPrevented).toBe(true);
    expect(on.onPaste).toHaveBeenCalledExactlyOnceWith("+44 7700 900 100");
  });

  it("ignores an empty clipboard", () => {
    expect(paste(document.body, "").defaultPrevented).toBe(false);
    expect(on.onPaste).not.toHaveBeenCalled();
  });
});

describe("the keys on screen", () => {
  it("are named with everything they show", () => {
    const names = [...host.querySelectorAll("button")].map(
      (button) => button.getAttribute("aria-label") ?? button.textContent,
    );
    expect(names).toEqual([
      "1",
      "2 ABC",
      "3 DEF",
      "4 GHI",
      "5 JKL",
      "6 MNO",
      "7 PQRS",
      "8 TUV",
      "9 WXYZ",
      "Clear",
      "0 +",
      "Delete last digit",
    ]);
    expect(host.querySelector("[role=group]")?.getAttribute("aria-label")).toBe("Number pad");
    // The name starts with the text the key shows, so voice control finds it.
    for (const button of host.querySelectorAll("button[aria-label]")) {
      const shown = [...button.querySelectorAll("span")].map((span) => span.textContent).join(" ");
      if (shown.trim()) expect(button.getAttribute("aria-label")).toBe(shown.trim());
    }
  });

  it("type when clicked", () => {
    act(() => key("2 ABC").click());
    act(() => key("0 +").click());
    expect(on.onDigit.mock.calls).toEqual([["2"], ["0"]]);
    act(() => key("Delete last digit").click());
    expect(on.onBackspace).toHaveBeenCalledOnce();
    act(() => key("Clear").click());
    expect(on.onClear).toHaveBeenCalledOnce();
  });

  it("a long press on 0 types the plus, and on delete clears", () => {
    vi.useFakeTimers();
    const down = () => new PointerEvent("pointerdown", { bubbles: true, button: 0 });
    const up = () => new PointerEvent("pointerup", { bubbles: true, button: 0 });

    const zero = key("0 +");
    act(() => {
      zero.dispatchEvent(down());
      vi.advanceTimersByTime(600);
    });
    expect(on.onPlus).toHaveBeenCalledOnce();
    // The click that ends the long press types nothing more.
    act(() => {
      zero.dispatchEvent(up());
      zero.click();
    });
    expect(on.onDigit).not.toHaveBeenCalled();

    // A short press is a plain 0.
    act(() => {
      zero.dispatchEvent(down());
      vi.advanceTimersByTime(100);
      zero.dispatchEvent(up());
      zero.click();
      vi.advanceTimersByTime(600);
    });
    expect(on.onDigit).toHaveBeenCalledExactlyOnceWith("0");
    expect(on.onPlus).toHaveBeenCalledOnce();

    const remove = key("Delete last digit");
    act(() => {
      remove.dispatchEvent(down());
      vi.advanceTimersByTime(600);
      remove.dispatchEvent(up());
      remove.click();
    });
    expect(on.onClear).toHaveBeenCalledOnce();
    expect(on.onBackspace).not.toHaveBeenCalled();
  });
});
