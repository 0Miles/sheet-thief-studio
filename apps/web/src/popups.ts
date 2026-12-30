// What a dialog, an open list of a select or another window does to the keyboard, while the page
// moves the focus or listens to the keys. All are native: the browser has its own say in the focus.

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

/**
 * A field lost the keyboard because the whole window did (`blur`): the member looks at another one, to
 * copy from it, say. The page's own focus is where it was, and the field has the keyboard as they come back.
 */
export function windowLeft(event: FocusEvent): boolean {
  return document.activeElement === event.target;
}

const inList = (target: EventTarget | null): boolean => target instanceof Element && target.closest("option") !== null;
