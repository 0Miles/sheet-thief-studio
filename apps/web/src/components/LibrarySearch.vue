<script setup lang="ts">
// The search of the bar at the top (AppHeader; docs/spec/library.md, section 1): on the pages of the
// library and on a score's. What it finds is a page of the library's own, /search.
import SearchIcon from "@master/icons-vue/native/16/soft/search";
import { MAX_TITLE } from "@studio/score-model";
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { keepFocusOnPage } from "../libraryFrame";
import { strings } from "../strings";

const text = strings.library;
const route = useRoute();
const router = useRouter();

/** What is searched for on /search; nothing on any other page. */
const searched = computed(() => (route.name === "search" && typeof route.query.q === "string" ? route.query.q : ""));
const query = ref(searched.value);
watch(searched, (words) => {
  query.value = words;
});

async function search(): Promise<void> {
  const q = query.value.trim();
  if (q === "") return;
  await router.push({ name: "search", query: { q } });
  // From a score this field goes with its page: the frame of the library is a new one, which has seen no change of page.
  await nextTick();
  keepFocusOnPage();
}
</script>

<template>
  <form class="library-search" role="search" @submit.prevent="search">
    <div class="input-group">
      <button type="submit" class="btn btn-quiet btn-square btn-sm" :aria-label="text.submitSearch" :title="text.submitSearch"><SearchIcon class="icon" aria-hidden="true" /></button>
      <input v-model="query" type="search" class="input-group-field" name="library-search" :aria-label="text.search" :placeholder="text.search" :maxlength="MAX_TITLE" autocomplete="off" enterkeyhint="search" />
    </div>
  </form>
</template>

<style scoped>
.library-search {
  flex: 1 1 6rem;
  min-width: 0;
  max-width: 40rem;
}
.library-search .input-group-field {
  text-overflow: ellipsis;
}
</style>
