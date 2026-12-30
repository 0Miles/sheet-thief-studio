<script setup lang="ts">
// The box a chord symbol is typed in (docs/spec/keymap.md, 6.3), beside its beat, at a place the
// page gives. It stays open while Space goes on from beat to beat: the page hands each key to the
// editor session with what is typed (`EditorSession.pressChord`), and gives the box the next beat's
// name when it goes on. A key the page does not take is the box's own, and none reaches the score's
// keys. Leaving the box closes it without saving, as Esc does; leaving the window does not. The
// diagram has its dialog (ChordDialog.vue).
import { MAX_CHORD_NAME } from "@studio/score-model";
import type { Rect } from "@studio/score-render";
import { useTemplateRef } from "vue";

import { windowLeft } from "../popups";
import { useStepField } from "../stepEntry";
import { strings } from "../strings";

const props = defineProps<{
  /** Where the box is, on the page of the score. */
  rect: Rect;
  /** The name the box holds when it opens on a beat; a new beat's when it goes on. */
  initial: string;
  /** Counts the times the box is given a name: when it changes, the box holds `initial`, on the same beat too. */
  turn: number;
}>();
/** `key`: a key pressed, with what is typed; the page calls `preventDefault` on the keys it takes. `close`: the box was left, `left` when for another field or button, which has the keyboard now. */
const emit = defineEmits<{ key: [typed: string, event: KeyboardEvent]; close: [left: boolean] }>();
const label = strings.score.chord;

const value = useStepField(useTemplateRef<HTMLInputElement>("field"), props);

function onBlur(event: FocusEvent): void {
  if (!windowLeft(event)) emit("close", event.relatedTarget !== null);
}
</script>

<template>
  <!-- The box's keys, typed letters and digits among them, are not the score's. -->
  <input
    ref="field"
    v-model="value"
    class="score-entry"
    data-chord-entry
    type="text"
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
    :maxlength="MAX_CHORD_NAME"
    :aria-label="label"
    :placeholder="label"
    :style="{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` }"
    @keydown.stop="emit('key', value, $event)"
    @pointerdown.stop
    @blur="onBlur"
  />
</template>
