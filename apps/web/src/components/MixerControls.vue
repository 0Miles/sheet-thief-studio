<script setup lang="ts">
// The member's own playback settings (docs/spec/playback.md, sections 1 and 3): the mute, solo and
// volume of each part, the speed, the loop the selection makes, the metronome, the count-in, and
// what a change does while playing. In a panel at the side of the score, or in the narrow Read
// view's drawer. Each change is the page's to store and to hand to the player, but for the delay of
// the sound (section 10), which is this browser's for every score.
import { AppSelectField } from "@karyl-chan/ui";
import type { PartMix } from "@studio/score-render";

import { applyCalibration, calibration, canCalibrate, outdated } from "../calibration";
import { choices } from "../choices";
import { partMix, type PlaybackOptions, type ScoreMix, SPEEDS, VOLUME_STEP, type WhilePlaying } from "../mixer";
import { strings } from "../strings";

defineProps<{
  /** The parts, in score order, and whether each shares its channels with another part. */
  parts: { id: string; name: string; shared: boolean }[];
  mix: ScoreMix;
  /** The speed is not this tab's to choose: it plays along with others (docs/spec/playback.md, section 8). */
  speedLocked?: boolean;
  playback: PlaybackOptions;
  /** What the loop is, as said; null where there is no selection to make one (the Read view). */
  loop: string | null;
}>();
const emit = defineEmits<{
  part: [partId: string, change: Partial<PartMix>];
  speed: [speed: number];
  playback: [change: Partial<PlaybackOptions>];
  /** Measure the delay of the sound: the page has the dialog. */
  calibrate: [];
}>();
const text = strings.score.mixer;
const SPEED_CHOICES = choices(SPEEDS, text.percent);
const MODES = choices<WhilePlaying>(["a", "b"], (mode) => text.modes[mode]);

const delayText = strings.score.calibration;

const checked = (event: Event) => (event.target as HTMLInputElement).checked;
const numberOf = (event: Event) => Number((event.target as HTMLInputElement).value);
</script>

<template>
  <div class="mixer" data-mixer>
    <ul v-if="parts.length > 0" class="mixer__parts">
      <li v-for="part in parts" :key="part.id" class="well mixer__part" data-mix-part :data-part-id="part.id">
        <div class="mixer__head">
          <span class="mixer__name">
            {{ part.name || strings.score.untitled }}
            <span v-if="part.shared" data-shared :title="text.shared">*</span>
          </span>
          <label class="check"><input type="checkbox" class="checkbox" data-mute :aria-label="text.muteOf(part.name)" :checked="partMix(mix, part.id).mute" @change="emit('part', part.id, { mute: checked($event) })" />{{ text.mute }}</label>
          <label class="check"><input type="checkbox" class="checkbox" data-solo :aria-label="text.soloOf(part.name)" :checked="partMix(mix, part.id).solo" @change="emit('part', part.id, { solo: checked($event) })" />{{ text.solo }}</label>
        </div>
        <div class="mixer__level">
          <input
            class="slider"
            type="range"
            data-volume
            min="0"
            max="1"
            :step="VOLUME_STEP"
            :aria-label="text.volumeOf(part.name)"
            :value="partMix(mix, part.id).volume"
            @change="emit('part', part.id, { volume: numberOf($event) })"
          />
          <span class="mixer__value">{{ text.percent(partMix(mix, part.id).volume) }}</span>
        </div>
      </li>
    </ul>
    <p v-if="parts.some((part) => part.shared)" class="quiet">* {{ text.shared }}</p>
    <AppSelectField class="select-sm" data-speed :disabled="speedLocked" :label="text.speed" :model-value="mix.speed" :options="SPEED_CHOICES" @update:model-value="emit('speed', $event)" />
    <p v-if="loop !== null" data-loop><span class="mixer__label">{{ text.loop }}</span> <span class="quiet">{{ loop }}</span></p>
    <label class="check"><input type="checkbox" class="checkbox" data-metronome :checked="playback.metronome" @change="emit('playback', { metronome: checked($event) })" />{{ text.metronome }}</label>
    <label class="check"><input type="checkbox" class="checkbox" data-count-in :checked="playback.countIn" @change="emit('playback', { countIn: checked($event) })" />{{ text.countIn }}</label>
    <AppSelectField class="select-sm" data-while-playing :label="text.whilePlaying" :model-value="playback.whilePlaying" :options="MODES" @update:model-value="emit('playback', { whilePlaying: $event })" />
    <div v-if="canCalibrate()" class="mixer__delay">
      <button type="button" class="btn btn-sm" data-calibrate :title="delayText.openTitle" @click="emit('calibrate')">{{ delayText.open }}</button>
      <label v-if="calibration" class="check"><input type="checkbox" class="checkbox" data-apply-calibration :checked="calibration.on" @change="applyCalibration(checked($event))" />{{ delayText.apply(calibration.delay) }}</label>
      <p v-if="outdated" class="quiet" data-calibration-outdated>{{ delayText.outdated }}</p>
    </div>
  </div>
</template>

<style scoped>
.mixer {
  display: grid;
  gap: var(--spacing-sm);
  font-size: var(--font-size-secondary);
}
.mixer__parts {
  display: grid;
  gap: var(--spacing-2xs);
}
.mixer__part {
  display: grid;
  gap: var(--spacing-2xs);
  padding: var(--spacing-xs) var(--spacing-sm);
}
.mixer__head,
.mixer__level {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
}
.mixer__name {
  flex: 1;
  min-width: 0;
  color: var(--color-text-strong);
  overflow-wrap: anywhere;
}
.mixer__level .slider {
  flex: 1;
  min-width: 0;
}
.mixer__value {
  min-width: 2.75rem;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.mixer__delay {
  display: grid;
  justify-items: start;
  gap: var(--spacing-2xs);
}
.mixer__label {
  color: var(--color-text-strong);
}
</style>
