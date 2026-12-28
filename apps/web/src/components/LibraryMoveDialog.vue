<script setup lang="ts">
// "移動" (docs/spec/library.md, section 2): the folders are gone through until the one wanted is
// open, starting where the item is, and it is put there. What dragging does, for keys and touch.
import ChevronRightIcon from "@master/icons-vue/native/16/soft/chevron-right";
import FolderIcon from "@master/icons-vue/native/16/soft/folder";
import { AppModal, Stack } from "@karyl-chan/ui";
import { computed, nextTick, ref, watch } from "vue";

import { contentsOf, type LibraryItem, mayMoveInto, pathTo, placeOf, sorted } from "../library";
import { topNameOf } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

/** The item to move; the dialog is open while there is one. */
const props = defineProps<{ item: LibraryItem | null; sending: boolean; error: string }>();
const emit = defineEmits<{ close: []; move: [folderId: string | null] }>();

const text = strings.library;
const library = useLibraryStore();
/** What the dialog is about, kept while it closes. */
const moving = ref<LibraryItem | null>(null);
/** The folder open in the dialog; null at the top. */
const open = ref<string | null>(null);
const here = ref<HTMLElement>();

const all = computed(() => library.live.value?.folders ?? []);
/** A folder that went meanwhile leaves the dialog at the top. */
const path = computed(() => pathTo(open.value, all.value));
const place = computed(() => path.value.at(-1) ?? null);
const top = computed(() => (moving.value === null ? "" : topNameOf(moving.value)));
const name = computed(() => place.value?.name ?? top.value);
/** Those one can go into: a folder that moves is not there, nor is what it holds. */
const inside = computed(() => {
  const item = moving.value;
  if (item === null) return [];
  return sorted(contentsOf(place.value?.id ?? null, all.value, []).folders, { by: "name", descending: false }).filter(({ id }) => mayMoveInto(item, id, all.value));
});
const alreadyHere = computed(() => moving.value !== null && placeOf(moving.value, all.value) === (place.value?.id ?? null));

watch(
  () => props.item,
  (item) => {
    if (item === null) return;
    moving.value = item;
    open.value = placeOf(item, all.value);
  },
  { immediate: true },
);

/** Go into a folder, or up the path; the button pressed goes with the list, and the keyboard to the name of what is open. */
async function go(folderId: string | null): Promise<void> {
  open.value = folderId;
  await nextTick();
  here.value?.focus();
}
</script>

<template>
  <AppModal :visible="item !== null" :title="moving === null ? '' : text.move.title(moving.name)" :description="text.move.onlyMine" :close-label="text.close" @close="emit('close')">
    <Stack gap="sm">
      <nav :aria-label="text.path">
        <ol class="breadcrumb">
          <li v-if="place !== null" class="breadcrumb-item"><button type="button" class="breadcrumb-link move-item__up" @click="go(null)">{{ top }}</button></li>
          <li v-for="folder in path.slice(0, -1)" :key="folder.id" class="breadcrumb-item"><button type="button" class="breadcrumb-link move-item__up" @click="go(folder.id)">{{ folder.name }}</button></li>
          <li class="breadcrumb-item"><span ref="here" class="breadcrumb-link" aria-current="page" tabindex="-1" data-move-here>{{ name }}</span></li>
        </ol>
      </nav>
      <div class="well move-item__folders">
        <ul v-if="inside.length > 0" class="list list-interactive" :aria-label="text.folders">
          <li v-for="folder in inside" :key="folder.id">
            <button type="button" class="list-row" :data-move-into="folder.id" @click="go(folder.id)">
              <FolderIcon class="icon list-media" aria-hidden="true" />
              <span class="list-body"><span class="list-title">{{ folder.name }}</span></span>
              <ChevronRightIcon class="icon list-end" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <p v-else class="quiet move-item__none">{{ text.move.noFolders }}</p>
      </div>
      <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
    </Stack>
    <template #footer>
      <button type="button" class="btn" @click="emit('close')">{{ text.cancel }}</button>
      <button type="button" class="btn btn-primary move-item__submit" :aria-busy="sending || undefined" :disabled="sending || alreadyHere" @click="emit('move', place?.id ?? null)"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span><span class="move-item__to">{{ alreadyHere ? text.move.here : text.move.to(name) }}</span></button>
    </template>
  </AppModal>
</template>

<style scoped>
/* A step of the path that goes there in the dialog, not to a page. */
.move-item__up {
  border: 0;
  background: none;
  font: inherit;
  cursor: pointer;
}
.move-item__folders {
  min-height: 8rem;
  max-height: 40vh;
  padding: var(--spacing-2xs);
  overflow-y: auto;
}
.move-item__none {
  padding: var(--spacing-sm);
}
.move-item__submit {
  min-width: 0;
}
.move-item__to {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
