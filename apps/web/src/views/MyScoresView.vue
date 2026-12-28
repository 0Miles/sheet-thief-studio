<script setup lang="ts">
// What I keep (docs/spec/library.md, sections 1 and 4): the top, with my folders and the scores I
// own in none, or one folder with all it holds and the path down to it.
import { computed, watch } from "vue";
import { RouterLink } from "vue-router";

import LibraryItemActions from "../components/LibraryItemActions.vue";
import LibraryItemMenu from "../components/LibraryItemMenu.vue";
import LibraryItems from "../components/LibraryItems.vue";
import LibraryPage from "../components/LibraryPage.vue";
import { contentsOf, folderItem, sorted } from "../library";
import { useLibraryDrag } from "../libraryDrag";
import { keepFocusOnPage, useOpenFolder } from "../libraryFrame";
import { shownUpdated, UPDATED_COLUMNS } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

/** The folder; none at the top. */
const props = defineProps<{ id?: string }>();
const text = strings.library;
const library = useLibraryStore();
const { over, target } = useLibraryDrag();

const { path, folder, missing, notFound, name } = useOpenFolder(() => props.id);
// Another page in place of the one that waited, or that was shown: the name that had the keyboard is gone.
watch(notFound, keepFocusOnPage, { flush: "post" });

const items = computed(() => {
  const lists = library.live.value;
  if (lists === null || missing.value) return [];
  const { folders, scores } = contentsOf(props.id ?? null, lists.folders, lists.scores);
  return shownUpdated({ folders: sorted(folders, library.sort), scores: sorted(scores, library.sort) }, lists.at);
});
</script>

<template>
  <div v-if="notFound" class="studio-page studio-page--narrow">
    <div class="empty">
      <h1 class="empty-title">{{ name }}</h1>
      <p class="empty-description">{{ text.folderNotFound.message }}</p>
      <div class="empty-actions"><RouterLink :to="{ name: 'my-scores' }" class="btn">{{ text.pages.mine }}</RouterLink></div>
    </div>
  </div>
  <LibraryPage v-else v-model:sort="library.sort" :title="name" :empty="items.length > 0 ? null : folder ? text.empty.folder : text.empty.mine" :waiting="missing">
    <template v-if="folder" #path>
      <nav :aria-label="text.path">
        <ol class="breadcrumb">
          <li class="breadcrumb-item" :class="{ 'path--into': over === null }" v-bind="target(null)"><RouterLink class="breadcrumb-link" :to="{ name: 'my-scores' }" draggable="false">{{ text.pages.mine }}</RouterLink></li>
          <li v-for="above in path.slice(0, -1)" :key="above.id" class="breadcrumb-item" :class="{ 'path--into': over === above.id }" v-bind="target(above.id)"><RouterLink class="breadcrumb-link" :to="{ name: 'folder', params: { id: above.id } }" draggable="false">{{ above.name }}</RouterLink></li>
          <li class="breadcrumb-item"><RouterLink class="breadcrumb-link" :to="{ name: 'folder', params: { id: folder.id } }" aria-current="page" draggable="false">{{ folder.name }}</RouterLink></li>
        </ol>
      </nav>
    </template>
    <template v-if="folder" #actions>
      <LibraryItemMenu :name="folder.name"><LibraryItemActions :item="folderItem(folder)" opened /></LibraryItemMenu>
    </template>
    <LibraryItems v-if="items.length > 0" v-model:sort="library.sort" :items="items" :columns="UPDATED_COLUMNS" :label="name" />
  </LibraryPage>
</template>

<style scoped>
/* The step of the path that would take what is carried, ringed as a folder is. */
.path--into {
  border-radius: var(--radius-chip);
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}
</style>
