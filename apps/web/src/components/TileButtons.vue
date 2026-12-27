<script setup lang="ts" generic="T extends Tile">
// A group of small buttons of the palette or the properties panel, drawn like those of the note
// toolbar: one stop of the Tab key, the arrow keys go from one to another. A tile shows its icon,
// or what the holder puts in the slot. The pointer does not take the focus from the score: a mark
// is put on, and the keys go on typing. From a field it does, so that what was typed there is
// applied before the tile does its work; the page then gives the score the focus.
import { computed } from "vue";

import type { MusicIconName } from "../musicIcons";
import { useRovingFocus } from "../rovingFocus";
import MusicIcon from "./MusicIcon.vue";

export interface Tile {
  /** Among the tiles of its group; also its `data-tile`. */
  id: string;
  label: string;
  /** The tooltip: the label, and the key. */
  title: string;
  icon?: MusicIconName | undefined;
  /** For a tile that stays on or off; undefined for one that only does something. */
  pressed?: boolean | "mixed" | undefined;
  /** It cannot be used now: greyed out, still reached by the keys, so that it can be read. */
  off?: boolean | undefined;
}

const props = defineProps<{ label: string; tiles: readonly T[] }>();
const emit = defineEmits<{ press: [tile: T] }>();
defineSlots<{ default(props: { tile: T }): unknown }>();

const { tabIndexOf, onFocusin, onKeydown } = useRovingFocus("", { grid: true });
/** The tile Tab comes to: the one last used while it is there, else the first. */
const stop = computed(() => (props.tiles.find(({ id }) => tabIndexOf(id) === 0) ?? props.tiles[0])?.id);

function onMousedown(event: MouseEvent): void {
  if (!(document.activeElement instanceof HTMLInputElement)) event.preventDefault();
}

function press(tile: T): void {
  if (!tile.off) emit("press", tile);
}
</script>

<template>
  <div class="tiles" role="toolbar" :aria-label="label" @focusin="onFocusin" @keydown="onKeydown" @mousedown="onMousedown">
    <button
      v-for="tile in tiles"
      :key="tile.id"
      type="button"
      class="tiles__tile"
      :data-tile="tile.id"
      :data-roving="tile.id"
      :tabindex="tile.id === stop ? 0 : -1"
      :aria-label="tile.label"
      :title="tile.title"
      :aria-pressed="tile.pressed"
      :aria-disabled="tile.off || undefined"
      @click="press(tile)"
    >
      <slot :tile="tile"><MusicIcon v-if="tile.icon" :name="tile.icon" /></slot>
    </button>
  </div>
</template>

<style scoped>
.tiles {
  display: flex;
  flex-wrap: wrap;
}
.tiles__tile {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* Narrow enough for the seven note values side by side in the properties, a scroll bar beside them. */
  min-width: 1.75rem;
  min-height: 2rem;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text);
  font: inherit;
  /* The size of the icon, which is one em. */
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
}
.tiles__tile[aria-pressed="true"] {
  border-color: var(--accent);
  background: var(--accent-bg);
  color: var(--accent-text-strong);
}
/* Some of what is selected has it, some has not. */
.tiles__tile[aria-pressed="mixed"] {
  border-color: var(--accent);
  border-style: dashed;
}
.tiles__tile[aria-disabled="true"] {
  opacity: 0.4;
  cursor: default;
}
.tiles__tile:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
@media (hover: hover) {
  .tiles__tile:not([aria-disabled="true"]):not([aria-pressed="true"]):hover {
    background: var(--bg-surface-2);
  }
}
@media (pointer: coarse) {
  .tiles__tile {
    min-width: 2.75rem;
    min-height: 2.75rem;
  }
}
@media (forced-colors: active) {
  .tiles__tile {
    border-color: ButtonFace;
  }
  .tiles__tile[aria-pressed="true"] {
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
    forced-color-adjust: none;
  }
  .tiles__tile[aria-pressed="mixed"] {
    border-color: Highlight;
  }
  .tiles__tile[aria-disabled="true"] {
    color: GrayText;
    opacity: 1;
  }
}
</style>
