// What the library's popups need of a browser and jsdom has not: `matchMedia` (a wide window), and
// popovers, which open, close, tell so with `toggle`, close on Escape, and give the focus back to
// what had it.
import { vi } from "vitest";

const OPEN = "data-popover-open"; // the library's own stand-in for `:popover-open` in a test DOM
const before = new WeakMap<HTMLElement, Element | null>();

function toggled(popover: HTMLElement, newState: "open" | "closed"): void {
  popover.dispatchEvent(Object.assign(new Event("toggle"), { newState }));
}

function show(this: HTMLElement): void {
  before.set(this, document.activeElement);
  this.setAttribute(OPEN, "");
  this.style.display = "block"; // jsdom hides a popover, and gives nothing hidden the focus
  toggled(this, "open");
}

function hide(this: HTMLElement): void {
  const inside = this.contains(document.activeElement);
  this.removeAttribute(OPEN);
  this.style.display = "";
  if (inside) (before.get(this) as HTMLElement | null)?.focus();
  toggled(this, "closed");
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") document.querySelectorAll<HTMLElement>(`[popover][${OPEN}]`).forEach((popover) => popover.hidePopover());
}

/** For the tests of a file; `vi.unstubAllGlobals` would take the window's width away again. */
export function stubPopups(): void {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  const matches = Element.prototype.matches;
  Object.assign(HTMLElement.prototype, {
    showPopover: show,
    hidePopover: hide,
    matches(this: HTMLElement, selector: string) {
      return selector === ":popover-open" ? this.hasAttribute(OPEN) : matches.call(this, selector);
    },
  });
  document.addEventListener("keydown", onKey);
}

/** Dialogs, which jsdom does not open: what is in one that is not open takes no focus. */
export function stubDialogs(): void {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
}

export const isShown = (popover: Element): boolean => popover.hasAttribute(OPEN);
