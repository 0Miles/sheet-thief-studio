// Moving an item by the pointer (docs/spec/library.md, section 2): dragged onto a folder, or onto
// one of the path above the page, with the browser's own drag and drop. Only what is dragged from
// the library counts, not a file or a link. The dialog of "移動" does the same for keys and touch.
import { readonly, shallowRef } from "vue";

import { type LibraryItem, mayMoveInto, placeOf } from "./library";
import { libraryRefusal } from "./libraryFrame";
import { movedText } from "./libraryShown";
import { useLibraryStore } from "./stores/library";
import { useToastStore } from "@karyl-chan/ui";

const TYPE = "application/x-studio-library";

/** What the pointer carries, and the folder under it that would take it (`undefined`: none; null: the top). */
const carried = shallowRef<LibraryItem | null>(null);
const over = shallowRef<string | null | undefined>(undefined);

function drop(): void {
  carried.value = null;
  over.value = undefined;
}

export function useLibraryDrag() {
  const library = useLibraryStore();
  const toast = useToastStore();

  function takes(folderId: string | null): boolean {
    const item = carried.value;
    const folders = library.live.value?.folders ?? [];
    return item !== null && placeOf(item, folders) !== folderId && mayMoveInto(item, folderId, folders);
  }

  async function move(item: LibraryItem, folderId: string | null): Promise<void> {
    const said = movedText(item, folderId, library.live.value?.folders ?? []);
    try {
      await library.move(item, folderId);
      toast.show(said, "success");
    } catch (failure) {
      // No dialog to say it in: it stays until it is read.
      toast.show(libraryRefusal(failure), "error", { duration: 0 });
    }
  }

  return {
    carried: readonly(carried),
    over: readonly(over),
    /** What makes an element the item one drags. */
    source: (item: LibraryItem) => ({
      draggable: true,
      onDragstart(event: DragEvent) {
        if (event.dataTransfer === null) return;
        event.dataTransfer.setData(TYPE, item.id);
        event.dataTransfer.effectAllowed = "move";
        carried.value = item;
      },
      onDragend: drop,
    }),
    /** What makes an element a folder one drops on; null is the top. */
    target: (folderId: string | null) => ({
      onDragover(event: DragEvent) {
        if (!takes(folderId)) return;
        event.preventDefault();
        if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "move";
        over.value = folderId;
      },
      onDragleave(event: DragEvent) {
        const inside = event.relatedTarget instanceof Node && (event.currentTarget as Node).contains(event.relatedTarget);
        if (!inside && over.value === folderId) over.value = undefined;
      },
      onDrop(event: DragEvent) {
        const item = carried.value;
        if (item === null || !takes(folderId)) return;
        event.preventDefault();
        drop();
        void move(item, folderId);
      },
    }),
  };
}
