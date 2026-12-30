<script setup lang="ts">
// A box over the score to type a short text in, at a place the page gives (docs/spec/keymap.md,
// section 6), such as the text of a beat. Enter saves what is typed, Esc leaves without saving, and
// so does leaving the box, but not leaving the window; a key with which an input method ends a
// composition (a word chosen with Enter) does neither. Every other key is the box's own: none of
// them reaches the score's keys.
import { textEntryEffectOf } from "@studio/score-editor";
import type { Rect } from "@studio/score-render";
import { onMounted, ref } from "vue";

import { keyPlatform } from "../device";
import { windowLeft } from "../popups";

const props = defineProps<{
  /** Where the box is, on the page of the score. */
  rect: Rect;
  /** What the box holds when it opens. */
  initial: string;
  maxLength: number;
  label: string;
}>();
/** Closed: with what is typed, saved, or with null, left without saving; `left`: for another field or button, which has the keyboard now. */
const emit = defineEmits<{ close: [text: string | null, left: boolean] }>();

const input = ref<HTMLInputElement>();
const value = ref(props.initial);
/** Saved or left: a blur that follows is not another way out. */
let closed = false;

function close(text: string | null, left = false): void {
  if (closed) return;
  closed = true;
  emit("close", text, left);
}

function onKey(event: KeyboardEvent): void {
  // The box's keys, typed letters and digits among them, are not the score's.
  event.stopPropagation();
  const effect = textEntryEffectOf(event, keyPlatform());
  if (effect === null) return;
  event.preventDefault();
  close(effect === "saveEntry" ? value.value : null);
}

function onBlur(event: FocusEvent): void {
  if (!windowLeft(event)) close(null, event.relatedTarget !== null);
}

onMounted(() => {
  input.value?.focus({ preventScroll: true });
  input.value?.select();
});
</script>

<template>
  <input
    ref="input"
    v-model="value"
    class="score-entry"
    data-text-entry
    type="text"
    :maxlength="maxLength"
    :aria-label="label"
    :placeholder="label"
    :style="{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` }"
    @keydown="onKey"
    @pointerdown.stop
    @blur="onBlur"
  />
</template>
