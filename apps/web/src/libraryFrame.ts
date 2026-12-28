// What the frame of the library (views/LibraryLayout.vue; docs/spec/library.md) does for the pages
// in it: its dialogs, one of each whatever shows the items, the folder that is open, and the keyboard.
import { computed, inject, type InjectionKey } from "vue";

import { ApiError, refusal } from "./api";
import { type LibraryItem, pathTo } from "./library";
import { afterPopup } from "./popups";
import { type ItemRef, useLibraryStore } from "./stores/library";
import { strings } from "./strings";

/** What a dialog of the library is asked for, and about what. */
export type Asking =
  | { what: "newFolder" }
  | { what: "rename" | "move" | "trash" | "leave"; item: LibraryItem }
  | { what: "deleteForGood"; item: ItemRef & { name: string } }
  | { what: "emptyTrash" };

export interface LibraryFrame {
  ask(asking: Asking): void;
  newScore(): void;
  importFile(): void;
}

export const libraryFrameKey: InjectionKey<LibraryFrame> = Symbol("library frame");

export function useLibraryFrame(): LibraryFrame {
  const frame = inject(libraryFrameKey);
  if (frame === undefined) throw new Error("not in the frame of the library");
  return frame;
}

/** The folder an address is of (none at the top), by my lists as they are, or as they were before the answer that is awaited. */
export function useOpenFolder(id: () => string | undefined) {
  const library = useLibraryStore();
  /** From the top down to the folder itself; empty when it is not in the lists. */
  const path = computed(() => pathTo(id() ?? null, library.live.value?.folders ?? []));
  const folder = computed(() => path.value.at(-1));
  /** Not in the lists I have. */
  const missing = computed(() => id() !== undefined && library.live.value !== null && folder.value === undefined);
  /** The id an answer said is none of mine. It stays so while the lists are asked for again, as when the tab is looked at again. */
  const goneId = computed<string | undefined>((before) => {
    if (!missing.value) return undefined;
    const answered = !library.live.loading && library.live.error === null;
    return answered || before === id() ? id() : undefined;
  });
  const notFound = computed(() => goneId.value !== undefined);
  const { pages, folderNotFound } = strings.library;
  /** What its page is called. */
  const name = computed(() => (id() === undefined ? pages.mine : notFound.value ? folderNotFound.title : (folder.value?.name ?? pages.folder)));
  return { path, folder, missing, notFound, name };
}

/** What had the keyboard may have gone from the page, or with it: the keyboard then goes to the name of the page, which is read out. */
export function keepFocusOnPage(): void {
  afterPopup(() => {
    const at = document.activeElement;
    // A dialog that has just closed still has it when what opened the dialog is gone: the browser takes it away later.
    if (at !== null && at !== document.body && at.closest("dialog:not([open])") === null) return;
    const name = document.querySelector<HTMLElement>("#main h1");
    if (name === null) return;
    name.tabIndex = -1;
    name.focus({ preventScroll: true });
  });
}

/** What to say of something refused in the library: the codes that mean more here than elsewhere. */
export function libraryRefusal(failure: unknown): string {
  const code = failure instanceof ApiError ? failure.code : null;
  const { refused } = strings.library;
  if (code === "not_found") return refused.gone;
  if (code === "score_read_only") return refused.readOnly;
  if (code === "limit_exceeded") return refused.tooManyFolders;
  return refusal(failure);
}
