<script setup lang="ts">
// How many flags the score has, and the button that goes to the next one as its key does (docs/spec/
// flags.md, section 4; docs/spec/keymap.md, section 7): on a Mac that key needs Fn. The flag stopped at
// is told in words.
import FlagIcon from "@master/icons-vue/native/16/soft/flag";
import type { Flag } from "@studio/score-model";

import { strings } from "../strings";

defineProps<{
  count: number;
  /** The view has a cursor to move: the edit views. */
  canGo: boolean;
  /** The key of the button, as this platform names it. */
  shortcut: string | null;
  /** The kind of the flag the cursor was taken to, while it is still there. */
  stoppedAt: Flag["kind"] | null;
}>();
const emit = defineEmits<{ next: [] }>();
const text = strings.score.flags;
</script>

<template>
  <div class="flags">
    <span class="badge" :class="{ 'badge-danger': count > 0 }" data-flag-count :data-count="count">{{ text.count(count) }}</span>
    <button v-if="canGo" type="button" class="btn btn-quiet btn-sm" data-next-flag :title="text.nextKey(shortcut)" :disabled="count === 0" @click="emit('next')"><FlagIcon class="icon" aria-hidden="true" />{{ text.next }}</button>
    <span v-if="stoppedAt" class="quiet" data-flag-stopped :data-kind="stoppedAt">{{ text.kinds[stoppedAt] }}</span>
  </div>
</template>

<style scoped>
.flags {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
  font-variant-numeric: tabular-nums;
}
</style>
