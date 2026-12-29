<script setup lang="ts">
// Measuring how long the sound takes to be heard (docs/spec/playback.md, section 10): the member
// taps to flashes, then to clicks, and may set the difference by ear and eye, or only that. Kept by
// `calibration.ts`, for every score of this browser.
import { AppModal, Stack } from "@karyl-chan/ui";
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from "vue";

import { type BeatKind, useBeat } from "../beat";
import { calibrate, delayNow, DELAY_MOST } from "../calibration";
import { strings } from "../strings";
import { BEAT, delayBetween, TAP_AGAIN, tapOffset, TAPS, TAPS_FIRST } from "../tapping";

const props = defineProps<{
  visible: boolean;
  /** The score plays, for this tab or for all who play together: the clicks could not be told from it. */
  playing: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const text = strings.score.calibration;

/** Tapping is over after so long, whatever was tapped, in milliseconds. */
const TAPPING_MOST = 30 * BEAT;
/** After the last tap, presses do nothing for so long: who is still tapping starts nothing. */
const REST = 1000;
const DELAY_STEP = 5;

const step = ref<"flash" | "click" | "adjust">("flash");
const delay = ref(0);
/** Each tap, in milliseconds after the first beat as it was known then: the audio system may have stood still since. */
const taps = ref<number[]>([]);
/** When the last tap was, by the page's clock. */
let tappedAt = -Infinity;
const resting = ref(false);
const error = ref("");
/** Where in the beat the flashes were tapped. */
let flashOffset = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const slider = useTemplateRef<HTMLInputElement>("slider");
const pad = useTemplateRef<HTMLButtonElement>("pad");
const { lit, running, start, stop, wake, origin, reported, close: closeBeat } = useBeat(() => delay.value);

const stepId = useId();
const padText = computed(() => (resting.value ? text.rest : running.value === null ? text.start : text.tap));

/** The beat starts, unless it could not be told from the score, or the dialog is on its way out, where it can still be pressed. */
function begin(kind: BeatKind): boolean {
  if (props.playing || !props.visible) return false;
  start(kind);
  return true;
}

function halt(): void {
  clearTimeout(timer);
  resting.value = false;
  stop();
}

function toTaps(): void {
  halt();
  taps.value = [];
  error.value = "";
  step.value = "flash";
  void nextTick(() => pad.value?.focus());
}

/** The flashes and the clicks together, the delay to be set by hand. Only once the member has pressed something. */
function toAdjust(from: number): void {
  halt();
  error.value = "";
  delay.value = Math.min(Math.round(from / DELAY_STEP) * DELAY_STEP, DELAY_MOST);
  step.value = "adjust";
  begin("both");
  void nextTick(() => slider.value?.focus());
}

function startTapping(): void {
  if (step.value === "adjust" || !begin(step.value)) return;
  taps.value = [];
  tappedAt = -Infinity;
  error.value = "";
  timer = setTimeout(() => endTapping(null, text.few), TAPPING_MOST);
}

/** The taps are in, or there will be no more: on to `next`, or told what is wrong, once the member stopped tapping. */
function endTapping(next: (() => void) | null, wrong = ""): void {
  halt();
  error.value = wrong;
  resting.value = true;
  timer = setTimeout(() => {
    resting.value = false;
    next?.();
  }, REST);
}

/** The pad was pressed, at a time of the page's clock: it starts the beat, then it is a tap. */
function press(time: number): void {
  if (props.playing || resting.value) return;
  if (running.value === null) {
    startTapping();
    return;
  }
  const from = origin();
  if (from === null || time < from - BEAT / 2 || time - tappedAt < TAP_AGAIN) return;
  tappedAt = time;
  taps.value = [...taps.value, time - from];
  if (taps.value.length < TAPS) return;
  const offset = tapOffset(taps.value.slice(TAPS_FIRST));
  if (offset === null) endTapping(null, text.unsteady);
  else if (step.value === "flash") {
    endTapping(() => {
      flashOffset = offset;
      taps.value = [];
      step.value = "click";
    });
  } else endTapping(() => toAdjust(delayBetween(flashOffset, offset)));
}

function onPointer(event: PointerEvent): void {
  if (event.button === 0) press(event.timeStamp);
}
function onKey(event: KeyboardEvent): void {
  if (event.key !== " " && event.key !== "Enter") return;
  // Its press is this one, not the click the browser makes of it as the key goes up.
  event.preventDefault();
  if (!event.repeat) press(event.timeStamp);
}
/** A press is over, which lets the page sound. With no pointer and no key, by a screen reader, it is the press itself. */
function onClick(event: MouseEvent): void {
  wake();
  if (event.detail === 0) press(event.timeStamp);
}

function onSave(): void {
  calibrate(delay.value, reported());
  emit("close");
}

function leave(): void {
  halt();
  closeBeat();
}

watch(
  () => props.visible,
  (visible) => {
    if (visible) toTaps();
    else leave();
  },
);
watch(
  () => props.playing,
  (playing) => {
    if (!playing || !props.visible) return;
    halt();
    taps.value = [];
  },
);
onBeforeUnmount(leave);
</script>

<template>
  <AppModal :visible="visible" :title="text.title" :close-label="text.close" :close-on-backdrop="false" data-calibration @close="emit('close')">
    <Stack gap="md">
      <!-- Always there: each step is read as it comes; the first, which comes with the dialog, with the pad. -->
      <div :id="stepId" role="status">
        <p class="calibration__step" :data-step="step">{{ text.steps[step] }}</p>
        <p class="quiet">{{ text.hints[step] }}</p>
      </div>
      <div v-if="playing" class="alert" role="alert" data-playing><div class="alert-body"><p class="alert-description">{{ text.playing }}</p></div></div>
      <div v-if="error" class="alert alert-danger" role="alert" data-error><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
      <span class="calibration__lamp" :class="{ 'calibration__lamp--off': step === 'click' }" data-lamp :data-lit="lit || undefined" aria-hidden="true"></span>
      <template v-if="step === 'adjust'">
        <div class="calibration__delay">
          <label for="calibration-delay">{{ text.delay }}</label>
          <span class="calibration__value">{{ text.ms(delay) }}</span>
          <input id="calibration-delay" ref="slider" v-model.number="delay" class="slider" type="range" min="0" :max="DELAY_MOST" :step="DELAY_STEP" :aria-valuetext="text.ms(delay)" />
        </div>
        <button type="button" class="btn" data-beat :disabled="playing" @click="running === null ? begin('both') : stop()">{{ running === null ? text.play : text.stop }}</button>
      </template>
      <button v-else ref="pad" type="button" class="btn calibration__pad" data-pad autofocus :aria-describedby="stepId" :aria-disabled="playing || resting" @pointerdown="onPointer" @keydown="onKey" @keyup.space.prevent @click="onClick">
        <span>{{ padText }}</span>
        <span v-if="running !== null || resting" class="calibration__count">{{ text.counted(taps.length, TAPS) }}</span>
      </button>
    </Stack>
    <template #footer>
      <button v-if="step === 'adjust'" type="button" class="btn btn-quiet" @click="toTaps">{{ text.byTaps }}</button>
      <button v-else type="button" class="btn btn-quiet" @click="toAdjust(delayNow())">{{ text.bySlider }}</button>
      <button type="button" class="btn" @click="emit('close')">{{ text.cancel }}</button>
      <button v-if="step === 'adjust'" type="button" class="btn btn-primary" data-save :disabled="playing" @click="onSave">{{ text.save }}</button>
    </template>
  </AppModal>
</template>

<style scoped>
.calibration__step {
  color: var(--color-text-strong);
}
/* What the member looks at: it changes at once, with nothing that moves or fades. */
.calibration__lamp {
  justify-self: center;
  align-self: center;
  width: 4rem;
  height: 4rem;
  border: 1px solid var(--color-line-strong);
  border-radius: 50%;
}
.calibration__lamp[data-lit] {
  background: var(--color-text-strong);
}
/* Its place is kept: the pad stays under the finger. */
.calibration__lamp--off {
  visibility: hidden;
}
.calibration__pad {
  display: grid;
  place-content: center;
  height: 7rem;
  text-align: center;
  touch-action: none;
  user-select: none;
}
.calibration__count {
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}
.calibration__delay {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--spacing-xs) var(--spacing-sm);
}
.calibration__delay .slider {
  grid-column: 1 / -1;
}
.calibration__value {
  font-variant-numeric: tabular-nums;
}
@media (forced-colors: active) {
  .calibration__lamp[data-lit] {
    background: CanvasText;
    forced-color-adjust: none;
  }
}
</style>
