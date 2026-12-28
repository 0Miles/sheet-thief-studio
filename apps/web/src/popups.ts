// What a dialog or an open list of a select does to the keyboard, while the page around them moves
// the focus or listens to the keys. Both are native: the browser has its own say in the focus.

/**
 * Do `then` once no dialog and no list of a select is open: at once when there is none. A focus
 * moved while one is open is lost. A modal dialog makes the rest of the page inert, and as it closes
 * the browser gives the focus back to what opened it, or to nothing when that is gone. A list tells
 * its choice while it is still open, and gives the focus back to its select right after. A toast is a
 * dialog too, by its element only: the page goes on under it.
 */
export function afterPopup(then: () => void): void {
  const dialog = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]:not(.toast)")].at(-1);
  if (dialog !== undefined) dialog.addEventListener("close", () => afterPopup(then), { once: true });
  else if (inList(document.activeElement)) setTimeout(then);
  else then();
}

/** The key was pressed in the open list of a select, whose options have the focus: Esc closes the list, not the panel around it. */
export function fromOpenList(event: Event): boolean {
  return inList(event.target);
}

const inList = (target: EventTarget | null): boolean => target instanceof Element && target.closest("option") !== null;
