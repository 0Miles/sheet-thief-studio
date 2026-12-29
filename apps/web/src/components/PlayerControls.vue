<script setup lang="ts">
// Play or pause (one button), stop, and where playback is (docs/spec/playback.md, 4.1): in the
// toolbar of the score, or in the bar at the bottom of the narrow Read view. When the sound font
// could not be had, the same button asks for it again (#132).
import PauseFilledIcon from "@master/icons-vue/native/16/soft/pause-filled";
import PlayFilledIcon from "@master/icons-vue/native/16/soft/play-filled";
import RefreshIcon from "@master/icons-vue/native/16/soft/refresh";
import StopFilledIcon from "@master/icons-vue/native/16/soft/stop-filled";
import { type PlayerState, playerUsable } from "@studio/score-render";
import { computed } from "vue";

import { strings } from "../strings";

const props = defineProps<{
  state: PlayerState;
  /** Nothing to stop: never started, or stopped. */
  stopped: boolean;
  /** The bar playback is in, counted from 1; null when none is shown. */
  bar: number | null;
  /** Playback is not this tab's to move: it plays along with others (docs/spec/playback.md, section 8). */
  following?: boolean;
}>();
const emit = defineEmits<{ toggle: []; stop: []; retry: [] }>();
const text = strings.score.player;
const usable = computed(() => playerUsable(props.state) && !props.following);
const failed = computed(() => props.state === "failed");
const label = computed(() => (failed.value ? text.retry : props.state === "playing" ? text.pause : text.play));
</script>

<template>
  <div class="player-controls" :data-player="state">
    <button type="button" class="btn btn-primary btn-sm btn-square" :aria-label="label" :title="label" :disabled="!usable && !failed" @click="failed ? emit('retry') : emit('toggle')">
      <component :is="failed ? RefreshIcon : state === 'playing' ? PauseFilledIcon : PlayFilledIcon" class="icon" aria-hidden="true" />
    </button>
    <button type="button" class="btn btn-quiet btn-sm btn-square" :aria-label="text.stop" :title="text.stop" :disabled="!usable || stopped" @click="emit('stop')"><StopFilledIcon class="icon" aria-hidden="true" /></button>
    <!-- Always there, as wide as the widest of what it says while the score is open: playing,
         pausing and stopping never change the width of the toolbar, which would otherwise wrap
         or unwrap it and move the score under the member's pointer. A sound font that could not
         be had keeps it so too: the notice is no wider, and the retry is the play button's own. -->
    <span class="player-controls__status">
      <span v-if="state === 'loading'">{{ text.loading }}</span>
      <span v-else-if="state === 'failed'">{{ text.failed }}</span>
      <span v-else-if="state === 'unavailable'">{{ text.unavailable }}</span>
      <span v-else-if="bar !== null" data-playing-bar :data-bar="bar">{{ text.bar(bar) }}</span>
    </span>
  </div>
</template>

<style scoped>
.player-controls {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
}
.player-controls__status {
  /* 「音色載入中…」, 「音色載入失敗」 and 「第 1000 小節」, the most bars a score has; the
     unavailable notice, which never changes once shown, may be wider. */
  min-width: 6.5em;
  color: var(--color-text-muted);
  font-size: var(--font-size-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
