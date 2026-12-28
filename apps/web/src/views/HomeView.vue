<script setup lang="ts">
// The page one starts on (docs/spec/library.md, section 3): the folders and the scores something
// last happened to, each with what it was.
import MusicIcon from "@master/icons-vue/native/16/soft/music";
import UploadIcon from "@master/icons-vue/native/16/soft/upload";
import { computed, useId } from "vue";

import LibraryItems from "../components/LibraryItems.vue";
import LibraryPage from "../components/LibraryPage.vue";
import { suggestedFolders, suggestedScores } from "../library";
import { useLibraryFrame } from "../libraryFrame";
import { REASON_COLUMNS, shownSuggestedFolder, shownSuggestedScore } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

const text = strings.home;
const library = useLibraryStore();
const frame = useLibraryFrame();

const sections = computed(() => {
  const lists = library.live.value;
  if (lists === null) return [];
  return [
    { id: "folders", title: text.suggestedFolders, items: suggestedFolders(lists.folders, lists.scores).map((each) => shownSuggestedFolder(each, lists.at)) },
    { id: "scores", title: text.suggestedScores, items: suggestedScores(lists.scores).map((each) => shownSuggestedScore(each, lists.at)) },
  ].filter(({ items }) => items.length > 0);
});
const headings = useId();
</script>

<template>
  <LibraryPage :title="text.title" :empty="library.live.value?.scores.length === 0 ? text.empty : null">
    <section v-for="section in sections" :key="section.id" class="home__section" :aria-labelledby="`${headings}-${section.id}`">
      <h2 :id="`${headings}-${section.id}`" class="heading heading-sm">{{ section.title }}</h2>
      <LibraryItems :items="section.items" :columns="REASON_COLUMNS" :label="section.title" />
    </section>
    <template #emptyActions>
      <button type="button" class="btn" @click="frame.importFile()"><UploadIcon class="icon" aria-hidden="true" />{{ text.importScore }}</button>
      <button type="button" class="btn btn-primary" @click="frame.newScore()"><MusicIcon class="icon" aria-hidden="true" />{{ text.newScore }}</button>
    </template>
  </LibraryPage>
</template>

<style scoped>
.home__section {
  display: grid;
  gap: var(--spacing-sm);
}
</style>
