// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { leave, show } from "../test-screen";
import { AppToaster } from "./app-toaster";

vi.mock("@/components/ui/sonner", () => ({
  Toaster: ({ position }: { position: string }) => <output>{position}</output>,
}));

afterEach(async () => {
  await leave();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** A window that is wide enough for the corner, or a phone. */
function windowIs(wide: boolean): void {
  const answer = { matches: wide, addEventListener() {}, removeEventListener() {} };
  vi.spyOn(window, "matchMedia").mockReturnValue(answer as unknown as MediaQueryList);
}

/** Puts something on the page and says where a toast would come up then. */
async function placeWith(html: string): Promise<string | null> {
  const rest = document.body.appendChild(document.createElement("div"));
  await act(async () => {
    rest.innerHTML = html;
    await new Promise((done) => setTimeout(done, 0)); // the page is watched from outside React
  });
  const place = document.querySelector("output")!.textContent;
  await act(async () => {
    rest.remove();
    await new Promise((done) => setTimeout(done, 0));
  });
  return place;
}

it("comes up where no button is, on a phone", async () => {
  windowIs(false);
  await show(<AppToaster />);
  expect(await placeWith("<p>Activity</p>")).toBe("bottom-center");
  // A button that is stuck to the bottom edge: the first steps, and the guide on My number.
  expect(await placeWith('<div class="setup-action"></div>')).toBe("top-center");
  expect(await placeWith('<div class="guide-action"></div>')).toBe("top-center");
  // A tray has its buttons at the bottom as well. One that is closing is no longer in the way.
  expect(await placeWith('<div role="dialog" data-state="open"></div>')).toBe("top-center");
  expect(await placeWith('<div role="dialog" data-state="closed"></div>')).toBe("bottom-center");
});

it("stays in its corner on a wide screen, whatever is on the page", async () => {
  windowIs(true);
  await show(<AppToaster />);
  expect(await placeWith('<div class="guide-action"></div>')).toBe("bottom-right");
});
