<script setup lang="ts">
// The drum pads under the score of a percussion part (docs/spec/keymap.md, 4.2;
// docs/spec/views.md, 3.2): the 18 pieces, eight of which have a key too. A pad does what the key does: it tells
// the action, which the page hands to `EditorSession.run`. Ten pieces have no key to hold Shift
// with, so what Shift does with a key, one more piece on the same beat, is here a switch as well,
// and Shift with a click or with Enter.
// The pads are one stop of the Tab key; the arrow keys go from pad to pad.
import XIcon from "@master/icons-vue/native/16/soft/x";
import type { EditorAction } from "@studio/score-editor";
import { DRUM_PIECES, type DrumPieceName } from "@studio/score-model";
import { computed, ref, useId } from "vue";

import { actionTitle } from "../actionLabels";
import { useRovingFocus } from "../rovingFocus";
import { strings } from "../strings";

const props = defineProps<{
  /** The member may change the score here. */
  editable: boolean;
  /** The key of an action as this platform names it; null for one that has none. */
  keyOf: (action: EditorAction) => string | null;
}>();
const emit = defineEmits<{ run: [action: EditorAction]; close: [] }>();
const text = strings.drumPads;
const titleId = useId();
const helpId = useId();

/** The pieces go on the beat just written, not on the next one. */
const toBeat = ref(false);

const actionOf = (piece: DrumPieceName, chord: boolean) => ({ effect: "drum", piece, chord }) satisfies EditorAction;

/** The pads, as the table of the pieces has them: drums, hi-hat, toms, cymbals. */
const pads = computed(() =>
  (Object.keys(DRUM_PIECES) as DrumPieceName[]).map((piece) => {
    const action = actionOf(piece, toBeat.value);
    const title = actionTitle(action, props.keyOf(action));
    return {
      piece,
      name: strings.actions.drums[piece],
      also: DRUM_PIECES[piece].name,
      key: props.keyOf(actionOf(piece, false)),
      title: props.editable ? title : strings.noteToolbar.unavailable(title, strings.noteToolbar.why.readOnly),
    };
  }),
);

function press(piece: DrumPieceName, event: MouseEvent): void {
  if (props.editable) emit("run", actionOf(piece, toBeat.value || event.shiftKey));
}

const { tabIndexOf, onFocusin, onKeydown } = useRovingFocus("kick", { grid: true });
</script>

<template>
  <section class="drum-pads" data-drum-pads :aria-labelledby="titleId">
    <header class="drum-pads__header">
      <h2 :id="titleId" class="side-panel__title drum-pads__title">{{ text.title }}</h2>
      <label class="check" :title="text.toBeatHelp"><input v-model="toBeat" type="checkbox" class="checkbox" data-to-beat :aria-describedby="helpId" />{{ text.toBeat }}</label>
      <span :id="helpId" hidden>{{ text.toBeatHelp }}</span>
      <button type="button" class="btn btn-quiet btn-sm btn-square btn-hang-end drum-pads__close" data-close-drum-pads :aria-label="text.close" :title="text.close" @click="emit('close')"><XIcon class="icon" aria-hidden="true" /></button>
    </header>
    <div class="drum-pads__grid" role="toolbar" :aria-labelledby="titleId" @focusin="onFocusin" @keydown="onKeydown">
      <button
        v-for="pad in pads"
        :key="pad.piece"
        type="button"
        class="drum-pads__pad"
        :data-roving="pad.piece"
        :data-piece="pad.piece"
        :tabindex="tabIndexOf(pad.piece)"
        :title="pad.title"
        :aria-disabled="!editable || undefined"
        @click="press(pad.piece, $event)"
      >
        <span class="drum-pads__name">{{ pad.name }}</span>
        <span class="drum-pads__also" lang="en">{{ pad.also }}</span>
        <!-- The key is in the title, which is read out: here it is for the eye. -->
        <kbd v-if="pad.key !== null" class="drum-pads__key" aria-hidden="true">{{ pad.key }}</kbd>
      </button>
    </div>
  </section>
</template>

<style scoped>
.drum-pads {
  display: grid;
  flex: none;
  gap: var(--spacing-xs);
  padding: var(--spacing-xs) var(--spacing-lg) var(--spacing-sm);
  border-top: 1px solid var(--color-line-divider);
  background: var(--color-surface-raised);
}
.drum-pads__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-3xs) var(--spacing-md);
}
.drum-pads__title {
  flex: none;
}
.drum-pads__close {
  margin-left: auto;
}
/* Pads of one width in as many columns as fit, never more than nine, so that the 18 of them make
   two whole rows on a wide screen. On a low one the grid scrolls: the score keeps its room. */
.drum-pads__grid {
  --gap: var(--spacing-3xs);
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(max(7rem, (100% - 8 * var(--gap)) / 9), 1fr));
  gap: var(--gap);
  max-height: 40vh;
  overflow-y: auto;
}
.drum-pads__pad {
  position: relative;
  display: grid;
  align-content: center;
  min-width: 0;
  min-height: 2.75rem;
  /* The key stands in the corner on the right. */
  padding: var(--spacing-3xs) 1.5rem var(--spacing-3xs) var(--spacing-xs);
  border: 0;
  border-radius: var(--radius-control);
  background: var(--color-surface-inset);
  color: var(--color-text-strong);
  font: inherit;
  line-height: 1.25;
  text-align: left;
  cursor: pointer;
  /* Two quick taps on a pad are two notes, not a zoom. */
  touch-action: manipulation;
}
.drum-pads__name {
  font-size: var(--font-size-secondary);
  font-weight: 600;
}
.drum-pads__also {
  color: var(--color-text-muted);
  font-size: var(--font-size-label);
}
.drum-pads__key {
  position: absolute;
  top: var(--spacing-3xs);
  right: 0.375rem;
  font-size: var(--font-size-meta);
  font-weight: 700;
}
@media (hover: hover) {
  .drum-pads__pad:not([aria-disabled="true"]):hover {
    background: var(--color-surface-inset-hover);
  }
}
.drum-pads__pad:not([aria-disabled="true"]):active {
  background: var(--color-surface-inverse);
  color: var(--color-text-inverse);
}
.drum-pads__pad:not([aria-disabled="true"]):active .drum-pads__also {
  color: inherit;
}
.drum-pads__pad[aria-disabled="true"] {
  opacity: 0.5;
  cursor: default;
}
.drum-pads__pad:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: -2px;
}
@media (forced-colors: active) {
  .drum-pads__pad {
    border: 1px solid ButtonBorder;
  }
  .drum-pads__pad[aria-disabled="true"] {
    color: GrayText;
    opacity: 1;
  }
}
</style>
