<script setup lang="ts">
// The scores of others I am a member of (docs/spec/library.md, section 1), in a folder of mine or
// not: who shared each, and when.
import { computed } from "vue";

import LibraryItems from "../components/LibraryItems.vue";
import LibraryPage from "../components/LibraryPage.vue";
import { sorted } from "../library";
import { SHARED_COLUMNS, shownShared } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

const text = strings.library;
const library = useLibraryStore();

const items = computed(() => {
  const lists = library.live.value;
  if (lists === null) return [];
  const shared = lists.scores.filter(({ role }) => role !== "owner");
  return sorted(shared, library.sharedSort).map((score) => shownShared(score, lists.at));
});
</script>

<template>
  <LibraryPage v-model:sort="library.sharedSort" :orders="['shared', 'name', 'newest']" :title="text.pages.shared" :empty="items.length === 0 ? text.empty.shared : null">
    <LibraryItems v-if="items.length > 0" v-model:sort="library.sharedSort" :items="items" :columns="SHARED_COLUMNS" :label="text.pages.shared" />
  </LibraryPage>
</template>
