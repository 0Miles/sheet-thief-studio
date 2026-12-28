<script setup lang="ts">
// Folders and scores in the view the member chose (docs/spec/library.md, section 2): cards, a
// score's with the start of its music, or a table. Each opens by the one link over all of it,
// beside which its menu is a target of its own; and each can be dragged onto a folder.
import FolderIcon from "@master/icons-vue/native/16/soft/folder";
import MusicIcon from "@master/icons-vue/native/16/soft/music";
import MusicSheetIcon from "@master/icons-vue/native/20/soft/music";
import { computed } from "vue";
import { RouterLink } from "vue-router";

import { useLibraryDrag } from "../libraryDrag";
import type { Sort, SortBy } from "../library";
import type { Column, Shown } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";
import LibraryItemActions from "./LibraryItemActions.vue";
import LibraryItemMenu from "./LibraryItemMenu.vue";
import ScorePreview from "./ScorePreview.vue";

/** `label` names the table, `sort` is given where the page can be sorted. The slot `actions` is the menu of an item that has none of its own (the trash). */
const props = defineProps<{ items: Shown[]; columns: Column[]; label: string; sort?: Sort }>();
const emit = defineEmits<{ "update:sort": [sort: Sort] }>();
defineSlots<{ actions?(props: { shown: Shown }): unknown }>();

const text = strings.library;
const library = useLibraryStore();
const { carried, over, source, target } = useLibraryDrag();

const folders = computed(() => props.items.filter(({ kind }) => kind === "folder"));
const scores = computed(() => props.items.filter(({ kind }) => kind === "score"));

const linkOf = ({ kind, id }: Shown) => ({ name: kind, params: { id } });

/** What the card and the row of an item have in common: which it is, and what the pointer does with it. */
function handle({ kind, id, item }: Shown) {
  return {
    [`data-${kind}`]: id,
    ...(item !== null && source(item)),
    ...(item?.kind === "folder" && target(id)),
  };
}
const isCarried = ({ id }: Shown) => carried.value?.id === id;

/** A press on the heading the list is sorted by turns the order around; on another, names go up and dates start with the last. */
function sortBy(by: SortBy): void {
  if (props.sort) emit("update:sort", { by, descending: props.sort.by === by ? !props.sort.descending : by !== "name" });
}
const ariaSort = (by: SortBy | undefined) => (by === undefined || props.sort?.by !== by ? undefined : props.sort.descending ? "descending" : "ascending");
</script>

<template>
  <div v-if="library.view === 'thumbnails'" class="library-items" data-view="thumbnails">
    <ul v-if="folders.length > 0" class="auto-grid library-items__folders" :aria-label="text.folders">
      <li v-for="shown in folders" :key="shown.id" class="card card-flat library-card" :class="{ 'card-into': over === shown.id, 'library-card--carried': isCarried(shown) }" v-bind="handle(shown)">
        <div class="card-header library-card__header">
          <p class="card-title library-card__name">
            <FolderIcon class="icon library-card__icon" aria-hidden="true" />
            <RouterLink v-if="shown.item" class="card-link" :to="linkOf(shown)" :title="shown.name" draggable="false"><span class="library-card__title">{{ shown.name }}</span></RouterLink>
            <span v-else class="library-card__title" :title="shown.name">{{ shown.name }}</span>
          </p>
          <p v-if="shown.about" class="library-card__line library-card__about" :title="shown.about">{{ shown.about }}</p>
          <p class="library-card__line">{{ shown.line }}</p>
          <div class="card-action"><LibraryItemMenu :name="shown.name"><LibraryItemActions v-if="shown.item" :item="shown.item" /><slot v-else name="actions" :shown="shown" /></LibraryItemMenu></div>
        </div>
      </li>
    </ul>
    <ul v-if="scores.length > 0" class="auto-grid library-items__scores" :aria-label="text.scores">
      <li v-for="shown in scores" :key="shown.id" class="card card-flat library-card" :class="{ 'library-card--carried': isCarried(shown) }" v-bind="handle(shown)">
        <div class="card-media library-card__media">
          <ScorePreview v-if="shown.item" :id="shown.id" class="library-card__preview" :updated-at="shown.updatedAt ?? ''"><span class="icon-frame"><MusicSheetIcon class="icon" aria-hidden="true" /></span></ScorePreview>
          <div v-else class="library-card__preview"><span class="icon-frame"><MusicSheetIcon class="icon" aria-hidden="true" /></span></div>
        </div>
        <div class="card-header library-card__header">
          <p class="card-title">
            <RouterLink v-if="shown.item" class="card-link" :to="linkOf(shown)" :title="shown.name" draggable="false"><span class="library-card__title">{{ shown.name }}</span></RouterLink>
            <span v-else class="library-card__title" :title="shown.name">{{ shown.name }}</span>
          </p>
          <p v-if="shown.about" class="library-card__line library-card__about" :title="shown.about">{{ shown.about }}</p>
          <p class="library-card__line">{{ shown.line }}</p>
          <div class="card-action"><LibraryItemMenu :name="shown.name"><LibraryItemActions v-if="shown.item" :item="shown.item" /><slot v-else name="actions" :shown="shown" /></LibraryItemMenu></div>
        </div>
      </li>
    </ul>
  </div>
  <div v-else class="card card-list" data-view="list">
    <table class="table library-table" :class="{ 'table-interactive': items.some(({ item }) => item !== null) }">
      <caption class="sr-only">{{ label }}</caption>
      <thead>
        <tr class="table-row">
          <th class="table-heading" scope="col" :aria-sort="ariaSort('name')">
            <button v-if="sort" type="button" class="table-sort" @click="sortBy('name')">{{ text.columns.name }}</button>
            <template v-else>{{ text.columns.name }}</template>
          </th>
          <th v-for="column in columns" :key="column.label" class="table-heading library-table__wide" scope="col" :aria-sort="ariaSort(column.sortBy)">
            <button v-if="sort && column.sortBy" type="button" class="table-sort" @click="sortBy(column.sortBy)">{{ column.label }}</button>
            <template v-else>{{ column.label }}</template>
          </th>
          <th class="table-heading table-actions" scope="col"><span class="sr-only">{{ text.columns.actions }}</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="shown in items" :key="shown.id" class="table-row" :class="{ 'table-into': over === shown.id, 'library-table__carried': isCarried(shown) }" v-bind="handle(shown)">
          <th class="table-cell table-primary" scope="row">
            <span class="library-table__name">
              <component :is="shown.kind === 'folder' ? FolderIcon : MusicIcon" class="icon library-table__icon" aria-hidden="true" />
              <span class="library-table__words">
                <RouterLink v-if="shown.item" class="table-link" :to="linkOf(shown)" draggable="false"><span>{{ shown.name }}</span></RouterLink>
                <span v-else>{{ shown.name }}</span>
                <span v-if="shown.about" class="quiet">{{ shown.about }}</span>
                <span class="quiet library-table__narrow">{{ shown.line }}</span>
              </span>
            </span>
          </th>
          <td v-for="(cell, at) in shown.cells" :key="at" class="table-cell library-table__wide">{{ cell }}</td>
          <td class="table-cell table-actions"><LibraryItemMenu :name="shown.name"><LibraryItemActions v-if="shown.item" :item="shown.item" /><slot v-else name="actions" :shown="shown" /></LibraryItemMenu></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.library-items {
  display: grid;
  gap: var(--spacing-lg);
}
.library-items__folders,
.library-items__scores {
  --auto-grid-min: 14rem;
}
/* Two in a row on the narrowest phone, at the text's own size. */
@container shell (inline-size < 48rem) {
  .library-items__scores {
    --auto-grid-min: 8rem;
    gap: var(--spacing-sm);
  }
}

.library-card {
  --card-padding: var(--spacing-sm);
  --card-title-size: var(--font-size-control);
  gap: var(--spacing-sm);
}
.library-card__header {
  gap: var(--spacing-3xs) var(--spacing-2xs);
}
.library-card--carried,
.library-table__carried {
  opacity: 0.5;
}
.library-card__name {
  display: flex;
  gap: var(--spacing-xs);
}
.library-card__icon {
  flex: none;
  margin-block-start: 0.2em;
  color: var(--color-text-muted);
}
/* Two lines of a long name; all of it is on its page, in the list, and under the pointer. */
.library-card__title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
/* Not a card-description: that one is above the card's link, and a press on it would open nothing. */
.library-card__line {
  grid-column: 1;
  color: var(--color-text-muted);
  font-size: var(--font-size-secondary);
  overflow-wrap: anywhere;
}
.library-card__about {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.library-card__media {
  --card-media-ratio: 4 / 3;
  background: var(--color-surface-base);
}
.library-card__preview {
  display: grid;
  place-content: center;
  min-height: 0;
  border-radius: inherit;
  corner-shape: inherit;
}

/* The columns of the tables on a page are under one another, whatever is in them. */
.library-table {
  table-layout: fixed;
}
.library-table .table-heading.table-actions {
  width: 4.5rem;
}
.library-table__name {
  display: flex;
  gap: var(--spacing-xs);
}
.library-table__icon {
  flex: none;
  margin-block-start: 0.2em;
  color: var(--color-text-muted);
}
.library-table__words {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}
.library-table__words .quiet {
  font-weight: 400;
}
.library-table__wide {
  width: 22%;
  overflow-wrap: anywhere;
}
.library-table__narrow {
  display: none;
}
/* No room for columns: what they say goes under the name. */
@container card (inline-size < 36rem) {
  .library-table {
    --table-padding-x: var(--spacing-sm);
  }
  .library-table__wide {
    display: none;
  }
  .library-table__narrow {
    display: block;
  }
}
</style>
