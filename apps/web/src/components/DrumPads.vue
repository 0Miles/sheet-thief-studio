<script setup lang="ts">
// The drum pads under the score of a percussion part (docs/spec/keymap.md, 4.2;
// docs/spec/views.md, 3.2): the 18 pieces, eight of which have a key too. A pad does what the key does: it tells
// the action, which the page hands to `EditorSession.run`. Ten pieces have no key to hold Shift
// with, so what Shift does with a key, one more piece on the same beat, is here a switch as well,
// and Shift with a click or with Enter.
// The pads are one stop of the Tab key; the arrow keys go from pad to pad.
import { AppButton } from "@karyl-chan/ui";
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
      <h2 :id="titleId" class="drum-pads__title">{{ text.title }}</h2>
      <label class="drum-pads__switch" :title="text.toBeatHelp">
        <input v-model="toBeat" type="checkbox" data-to-beat :aria-describedby="helpId" />
        {{ text.toBeat }}
      </label>
      <span :id="helpId" hidden>{{ text.toBeatHelp }}</span>
      <AppButton class="drum-pads__close" variant="ghost" size="sm" data-close-drum-pads @click="emit('close')">{{ text.close }}</AppButton>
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
  gap: var(--space-2);
  padding: var(--space-2) var(--space-5) var(--space-3);
  border-top: 1px solid var(--border);
  background: var(--bg-surface);
}
.drum-pads__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-4);
}
.drum-pads__title {
  margin: 0;
  font-size: 0.875rem;
}
.drum-pads__switch {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 1.5rem;
  font-size: 0.875rem;
}
.drum-pads__close {
  margin-left: auto;
}
/* Pads of one width in as many columns as fit, never more than nine, so that the 18 of them make
   two whole rows on a wide screen. On a low one the grid scrolls: the score keeps its room. */
.drum-pads__grid {
  --gap: var(--space-1);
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
  padding: var(--space-1) 1.5rem var(--space-1) var(--space-2);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-base);
  background: var(--bg-page);
  color: var(--text);
  font: inherit;
  line-height: 1.25;
  text-align: left;
  cursor: pointer;
  /* Two quick taps on a pad are two notes, not a zoom. */
  touch-action: manipulation;
}
.drum-pads__name {
  font-size: 0.8125rem;
  font-weight: 600;
}
.drum-pads__also {
  color: var(--text-muted);
  font-size: 0.6875rem;
}
.drum-pads__key {
  position: absolute;
  top: var(--space-1);
  right: 0.375rem;
  color: var(--accent-text);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 700;
}
@media (hover: hover) {
  .drum-pads__pad:not([aria-disabled="true"]):hover {
    border-color: var(--accent);
  }
}
.drum-pads__pad:not([aria-disabled="true"]):active {
  border-color: var(--accent);
  background: var(--accent-bg);
}
.drum-pads__pad[aria-disabled="true"] {
  opacity: 0.5;
  cursor: default;
}
.drum-pads__pad:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
@media (forced-colors: active) {
  .drum-pads__pad[aria-disabled="true"] {
    color: GrayText;
    opacity: 1;
  }
}
</style>
