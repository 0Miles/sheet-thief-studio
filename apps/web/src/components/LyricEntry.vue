<script setup lang="ts">
// The box of lyrics mode (docs/spec/keymap.md, 6.2), beside the beat sung, at a place the page
// gives. It stays open from beat to beat and from verse to verse: the page hands each key to the
// editor session with what is typed (`EditorSession.pressLyric`), and gives the box the next
// syllable when it goes on. A key the page does not take is the box's own, and none reaches the
// score's keys. Leaving the box ends lyrics mode without saving, as Esc does; leaving the window does not.
import type { Rect } from "@studio/score-render";
import { useTemplateRef } from "vue";

import { windowLeft } from "../popups";
import { useStepField } from "../stepEntry";

const props = defineProps<{
  /** Where the box is, on the page of the score. */
  rect: Rect;
  /** The syllable the box holds when it opens on a beat; a new beat's when it goes on. */
  initial: string;
  /** Counts the times the box is given a syllable: when it changes, the box holds `initial`, on the same beat too. */
  turn: number;
  maxLength: number;
  /** Which verse it is of; seen while the box is empty. */
  label: string;
}>();
/** `key`: a key pressed, with what is typed; `paste`: a text pasted, and what is typed before and after where it goes. The page calls `preventDefault` on those it takes. `close`: the box was left, `left` when for another field or button, which has the keyboard now. */
const emit = defineEmits<{ key: [typed: string, event: KeyboardEvent]; paste: [event: ClipboardEvent, around: { before: string; after: string }]; close: [left: boolean] }>();

const value = useStepField(useTemplateRef<HTMLInputElement>("field"), props);

/** What is selected in the box is what a paste replaces. */
function onPaste(event: ClipboardEvent): void {
  const { selectionStart, selectionEnd } = event.target as HTMLInputElement;
  emit("paste", event, { before: value.value.slice(0, selectionStart ?? undefined), after: value.value.slice(selectionEnd ?? undefined) });
}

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
    data-lyric-entry
    type="text"
    autocomplete="off"
    :maxlength="maxLength"
    :aria-label="label"
    :placeholder="label"
    :style="{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` }"
    @keydown.stop="emit('key', value, $event)"
    @paste="onPaste"
    @pointerdown.stop
    @blur="onBlur"
  />
</template>
