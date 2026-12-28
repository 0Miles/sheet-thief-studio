<script setup lang="ts">
// What the search of the bar found (docs/spec/library.md, section 1): the words are in the address.
import { computed } from "vue";
import { useRoute } from "vue-router";

import LibraryItems from "../components/LibraryItems.vue";
import LibraryPage from "../components/LibraryPage.vue";
import { found, sorted } from "../library";
import { shownUpdated, UPDATED_COLUMNS } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

const text = strings.library;
const route = useRoute();
const library = useLibraryStore();

const query = computed(() => (typeof route.query.q === "string" ? route.query.q.trim() : ""));
const items = computed(() => {
  const lists = library.live.value;
  if (lists === null) return [];
  const { folders, scores } = found(query.value, lists.folders, lists.scores);
  return shownUpdated({ folders: sorted(folders, library.sort), scores: sorted(scores, library.sort) }, lists.at);
});
const empty = computed(() => (items.value.length > 0 ? null : query.value === "" ? text.empty.searchFor : text.empty.search(query.value)));
/** Said each time it changes: the page stays the same one from search to search. */
const summary = computed(() => (library.live.value === null || query.value === "" ? "" : text.found(query.value, items.value.length)));
</script>

<template>
  <LibraryPage v-model:sort="library.sort" :title="text.pages.search" :empty="empty">
    <template #summary><p class="quiet" role="status" data-found>{{ summary }}</p></template>
    <LibraryItems v-if="items.length > 0" v-model:sort="library.sort" :items="items" :columns="UPDATED_COLUMNS" :label="text.pages.search" />
  </LibraryPage>
</template>
