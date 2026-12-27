// A set of buttons that is one stop of the Tab key (the ARIA toolbar pattern): the arrow keys, Home
// and End go from one button to another, and Tab comes back to the one last used. The buttons say
// which they are in `data-roving`, and take their `tabindex` from `tabIndexOf`.
// In place of the `focusgroup` attribute, which only Chromium has.
import { ref } from "vue";

/** How many of the buttons stand in the first row, as they are laid out now. */
function columnsOf(buttons: readonly HTMLElement[]): number {
  const next = buttons.findIndex((button) => button.offsetTop > buttons[0]!.offsetTop);
  return next === -1 ? buttons.length : next;
}

/**
 * The keys of a set of buttons, the one named `first` in the order of Tab until another is used.
 * `grid`: they are laid out in rows of one width, and ↑ and ↓ go to the button above or below.
 */
export function useRovingFocus(first: string, options: { grid?: boolean } = {}) {
  const current = ref(first);

  /** 0 for the button Tab comes to, -1 for the others. */
  const tabIndexOf = (id: string): 0 | -1 => (id === current.value ? 0 : -1);

  function onFocusin(event: FocusEvent): void {
    const id = (event.target as HTMLElement).dataset.roving;
    if (id !== undefined) current.value = id;
  }

  /** On the element that holds the buttons. */
  function onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-roving]")];
    const at = buttons.indexOf(event.target as HTMLElement);
    if (at === -1) return;
    const to = destination(event.key, at, buttons);
    if (to === undefined) return;
    event.preventDefault();
    buttons[to]?.focus();
  }

  /** Where a key goes from the button at `at`; past the last row it stays; undefined for a key that is not the set's. */
  function destination(key: string, at: number, buttons: readonly HTMLElement[]): number | undefined {
    const count = buttons.length;
    switch (key) {
      case "ArrowRight":
        return (at + 1) % count;
      case "ArrowLeft":
        return (at - 1 + count) % count;
      case "Home":
        return 0;
      case "End":
        return count - 1;
      case "ArrowDown":
      case "ArrowUp": {
        if (options.grid !== true) return undefined;
        const to = at + (key === "ArrowDown" ? 1 : -1) * columnsOf(buttons);
        return to >= 0 && to < count ? to : at;
      }
      default:
        return undefined;
    }
  }

  return { tabIndexOf, onFocusin, onKeydown };
}
