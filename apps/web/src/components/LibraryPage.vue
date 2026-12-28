<script setup lang="ts">
// What the pages of the library have in common (docs/spec/library.md, sections 1 and 2): the name,
// the order and the view, and what is said while there is nothing to list. The frame asks for the lists.
import AlertIcon from "@master/icons-vue/native/16/soft/alert-circle";
import GridIcon from "@master/icons-vue/native/16/soft/grid";
import ListIcon from "@master/icons-vue/native/16/soft/list";
import MusicSheetIcon from "@master/icons-vue/native/20/soft/music";
import TrashIcon from "@master/icons-vue/native/20/soft/trash";
import { AppSelectField, Stack } from "@karyl-chan/ui";
import { computed, useId } from "vue";

import { choices } from "../choices";
import { type Order, ORDERS, type Sort } from "../library";
import { type LibraryView, useLibraryStore } from "../stores/library";
import { strings } from "../strings";
import LibraryNewMenu from "./LibraryNewMenu.vue";

const { trash, orders = ["newest", "oldest", "name", "nameDown"] } = defineProps<{
  title: string;
  /** What to say in place of the items; null while there are some. */
  empty: string | null;
  /** The page shows the trash, not the library. */
  trash?: boolean;
  /** The orders offered, where the page has one (`sort`). */
  orders?: readonly Order[];
  /** What is listed is not enough to show the page yet. */
  waiting?: boolean;
}>();
/** The order of the items, on a page where it can be another. */
const sort = defineModel<Sort>("sort");
/** `actions`: what can be done to what the page shows, beside its name. */
defineSlots<{ default?(): unknown; path?(): unknown; actions?(): unknown; tools?(): unknown; summary?(): unknown; emptyActions?(): unknown }>();

const text = strings.library;
const library = useLibraryStore();
const lists = computed(() => (trash ? library.gone : library.live));
const viewName = useId();

const VIEWS: { value: LibraryView; icon: typeof GridIcon }[] = [
  { value: "thumbnails", icon: GridIcon },
  { value: "list", icon: ListIcon },
];
const order = computed<Order>({
  get: () => (Object.keys(ORDERS) as Order[]).find((name) => ORDERS[name].by === sort.value?.by && ORDERS[name].descending === sort.value.descending)!,
  set: (name) => {
    sort.value = ORDERS[name];
  },
});
/** A heading of the list may have turned the order around, to one that is not offered: it is there while it is so. */
const orderChoices = computed(() => choices([...new Set([...orders, order.value])], (name) => text.sorts[name]));
</script>

<template>
  <div class="studio-page studio-page--full">
    <Stack gap="lg">
      <Stack gap="xs">
        <slot name="path" />
        <div class="page-head">
          <div class="page-head__title library-page__title">
            <h1 class="heading heading-lg">{{ title }}</h1>
            <slot name="actions" />
          </div>
          <div class="shell-toggle"><LibraryNewMenu /></div>
          <div class="library-page__tools">
            <slot name="tools" />
            <div v-if="sort"><AppSelectField v-model="order" class="select-sm" name="library-sort" :aria-label="text.sort" :drawer-title="text.sort" :options="orderChoices" /></div>
            <div class="segmented segmented-sm" role="radiogroup" :aria-label="text.view">
              <label v-for="{ value, icon } in VIEWS" :key="value" class="segmented-item" :title="text.views[value]">
                <input type="radio" class="segmented-input" :name="viewName" :value="value" :checked="library.view === value" :aria-label="text.views[value]" @change="library.setView(value)" />
                <component :is="icon" class="icon" aria-hidden="true" />
              </label>
            </div>
          </div>
        </div>
        <slot name="summary" />
      </Stack>
      <div v-if="lists.error" class="alert alert-danger" role="alert">
        <AlertIcon class="icon alert-icon" aria-hidden="true" />
        <div class="alert-body"><p class="alert-description">{{ lists.error }}</p></div>
        <button type="button" class="btn btn-xs" :disabled="lists.loading" @click="lists.load()">{{ text.retry }}</button>
      </div>
      <p v-if="(lists.value === null || waiting) && !lists.error" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ strings.loading }}</p>
      <template v-else-if="lists.value !== null && !waiting">
        <slot />
        <div v-if="empty !== null" class="card">
          <div class="empty">
            <span class="icon-frame empty-media" aria-hidden="true"><component :is="trash ? TrashIcon : MusicSheetIcon" class="icon" /></span>
            <p class="empty-description">{{ empty }}</p>
            <div v-if="$slots.emptyActions" class="empty-actions"><slot name="emptyActions" /></div>
          </div>
        </div>
      </template>
    </Stack>
  </div>
</template>

<style scoped>
/* A line of its own before it is a column of single characters: Chinese breaks anywhere. */
.library-page__title {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
  min-width: min(100%, 5em);
  overflow-wrap: anywhere;
}
.library-page__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-xs);
}
/* The name and "新增" on a line, the rest under them. */
@container shell (inline-size < 48rem) {
  .library-page__tools {
    justify-content: end;
    width: 100%;
  }
}
</style>
