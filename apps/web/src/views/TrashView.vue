<script setup lang="ts">
// The trash (docs/spec/library.md, section 5): the folders and the scores I deleted, until when
// each can be taken back, and what deletes them for good. Nothing in it opens.
import TrashIcon from "@master/icons-vue/native/16/soft/trash";
import UndoIcon from "@master/icons-vue/native/16/soft/undo";
import { useToastStore } from "@karyl-chan/ui";
import { computed, ref } from "vue";

import LibraryItems from "../components/LibraryItems.vue";
import LibraryPage from "../components/LibraryPage.vue";
import { lastDay, whenText } from "../library";
import { keepFocusOnPage, libraryRefusal, useLibraryFrame } from "../libraryFrame";
import type { Column, Shown } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

const text = strings.library;
const library = useLibraryStore();
const toast = useToastStore();
const { ask } = useLibraryFrame();

const COLUMNS: Column[] = [{ label: text.columns.deleted }, { label: text.columns.until }];

/** Folders before scores, each the last deleted first, as the server lists them. */
const items = computed<Shown[]>(() => {
  const lists = library.gone.value;
  if (lists === null) return [];
  const shown = (kind: Shown["kind"], id: string, name: string, about: string | null, deletedAt: string): Shown => {
    const day = lastDay(deletedAt);
    return { kind, id, name, about, line: text.until(day), cells: [whenText(deletedAt, lists.at), day], item: null };
  };
  return [
    ...lists.folders.map(({ id, name, scoreCount, deletedAt }) => shown("folder", id, name, text.scoresInside(scoreCount), deletedAt)),
    ...lists.scores.map(({ id, title, artist, deletedAt }) => shown("score", id, title, artist, deletedAt)),
  ];
});

/** A restoration is being sent: one at a time. */
const restoring = ref(false);

async function restore(item: Shown): Promise<void> {
  if (restoring.value) return;
  restoring.value = true;
  try {
    await library.restore(item);
    toast.show(text.done.restored(item.name), "success");
  } catch (failure) {
    // No dialog to say it in: it stays until it is read.
    toast.show(libraryRefusal(failure), "error", { duration: 0 });
  } finally {
    restoring.value = false;
  }
  // The item went with the button that had the keyboard.
  keepFocusOnPage();
}
</script>

<template>
  <LibraryPage :title="text.pages.trash" :empty="items.length === 0 ? text.empty.trash : null" trash>
    <template v-if="items.length > 0" #tools><button type="button" class="btn btn-sm btn-danger" @click="ask({ what: 'emptyTrash' })">{{ text.emptyTrash }}</button></template>
    <template #summary><p class="quiet">{{ text.trashHelp }}</p></template>
    <LibraryItems v-if="items.length > 0" :items="items" :columns="COLUMNS" :label="text.pages.trash">
      <template #actions="{ shown }">
        <button type="button" class="menu-item" role="menuitem" :disabled="restoring" @click="restore(shown)"><UndoIcon class="icon" aria-hidden="true" />{{ text.actions.restore }}</button>
        <button type="button" class="menu-item menu-item-danger" role="menuitem" @click="ask({ what: 'deleteForGood', item: shown })"><TrashIcon class="icon" aria-hidden="true" />{{ text.actions.deleteForGood }}</button>
      </template>
    </LibraryItems>
  </LibraryPage>
</template>
