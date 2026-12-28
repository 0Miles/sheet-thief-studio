<script setup lang="ts">
// The scores I opened (docs/spec/library.md, section 1), the last one first, by how long ago.
import { computed, useId } from "vue";

import LibraryItems from "../components/LibraryItems.vue";
import LibraryPage from "../components/LibraryPage.vue";
import { recentScores } from "../library";
import { OPENED_COLUMNS, shownOpened } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

const text = strings.library;
const library = useLibraryStore();

const groups = computed(() => {
  const lists = library.live.value;
  if (lists === null) return [];
  return recentScores(lists.scores, lists.at).map(({ group, scores }) => ({ group, title: text.groups[group], items: scores.map((score) => shownOpened(score, lists.at)) }));
});
const headings = useId();
</script>

<template>
  <LibraryPage :title="text.pages.recent" :empty="groups.length === 0 ? text.empty.recent : null">
    <section v-for="{ group, title, items } in groups" :key="group" class="recent__group" :data-group="group" :aria-labelledby="`${headings}-${group}`">
      <h2 :id="`${headings}-${group}`" class="heading heading-sm">{{ title }}</h2>
      <LibraryItems :items="items" :columns="OPENED_COLUMNS" :label="title" />
    </section>
  </LibraryPage>
</template>

<style scoped>
.recent__group {
  display: grid;
  gap: var(--spacing-sm);
}
</style>
