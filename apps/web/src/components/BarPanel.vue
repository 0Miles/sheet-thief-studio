<script setup lang="ts">
// The bar's section of the properties panel (PropertiesPanel.vue; docs/spec/commands.md, section 6):
// the time signature, tempo, key, section, repeat and voltas of the cursor's bar and, on the first
// bar, the pickup, shown and changed there. All are structural: they change the bars of every part.
// Keys in its fields are theirs; Enter applies a field (the form's submit).
import { AppSelectField, AppTextField } from "@karyl-chan/ui";
import { barSchema, type KeySignature, keySigSchema, MAX_SECTION_NAME, type RepeatChange, type TimeSignature, timeSigSchema } from "@studio/score-model";
import { computed, nextTick, ref, watch } from "vue";

import { choices } from "../choices";
import { strings } from "../strings";

const props = defineProps<{
  /** The cursor's bar, counted from 1. */
  bar: number;
  /** The bars a time signature goes to when a selection names them, counted from 1; null without one. */
  range: { first: number; last: number } | null;
  timeSig: TimeSignature;
  /** The tempo written on this bar; undefined when it changes none. */
  tempo: number | undefined;
  /** The tempo in force here, from this bar or one before. */
  tempoInForce: number;
  /** The key written on this bar; undefined when it changes none. */
  keySig: KeySignature | undefined;
  /** The key in force here, from this bar or one before. */
  keySigInForce: KeySignature;
  /** The name of the section that starts at this bar. */
  section: string | undefined;
  /** Whether a repeat starts on the bar a repeat set here would start on: the selection's first, else this one. */
  repeatStart: boolean;
  /** How many times in all a repeat ending on the bar a repeat set here would end on (the selection's last, else this one) is played. */
  repeatEnd: number | undefined;
  /** The passes this bar is played on; empty on every pass. */
  voltas: readonly number[];
  /** How many times in all the repeat voltas set here belong to is played (`voltaRepeatTimes`): a pass past it never sounds. */
  voltaRepeatTimes: number;
  /** This bar is the first: only it can be a pickup bar. */
  firstBar: boolean;
  anacrusis: boolean;
  /**
   * The phrase editor's: a phrase holds the time signature of each bar and nothing else of what
   * the bars of a score share (docs/spec/phrases.md, section 1), so the panel has only that.
   */
  phrase?: boolean;
}>();
const emit = defineEmits<{
  timeSig: [timeSig: TimeSignature];
  tempo: [tempo: number | null];
  keySig: [keySig: KeySignature | null];
  section: [section: string | null];
  repeat: [change: RepeatChange];
  voltas: [passes: number[]];
  anacrusis: [];
}>();
const text = strings.score.bars;

const DENOMINATORS = choices([...timeSigSchema.shape.denominator.values], (unit) => strings.newScore.beatUnits[unit]);
const BEATS = { min: timeSigSchema.shape.numerator.minValue ?? undefined, max: timeSigSchema.shape.numerator.maxValue ?? undefined };
const TEMPO_SCHEMA = barSchema.shape.tempo.unwrap();
const TEMPO = { min: TEMPO_SCHEMA.minValue ?? undefined, max: TEMPO_SCHEMA.maxValue ?? undefined };
const FIFTHS_SCHEMA = keySigSchema.shape.fifths;
const FIFTHS = Array.from({ length: (FIFTHS_SCHEMA.maxValue ?? 7) - (FIFTHS_SCHEMA.minValue ?? -7) + 1 }, (_, index) => (FIFTHS_SCHEMA.minValue ?? -7) + index);
const MODES = choices(keySigSchema.shape.mode.options, (option) => text.keyModes[option]);
const REPEAT_SCHEMA = barSchema.shape.repeatEnd.unwrap();
const REPEAT = { min: REPEAT_SCHEMA.minValue ?? 2, max: REPEAT_SCHEMA.maxValue ?? undefined };
const PASS_SCHEMA = barSchema.shape.voltas.unwrap().element;
const PASSES = Array.from({ length: (PASS_SCHEMA.maxValue ?? 8) - (PASS_SCHEMA.minValue ?? 1) + 1 }, (_, index) => (PASS_SCHEMA.minValue ?? 1) + index);

const numerator = ref(props.timeSig.numerator);
const denominator = ref<TimeSignature["denominator"]>(props.timeSig.denominator);
const tempo = ref<number | "">(props.tempo ?? "");
const fifths = ref((props.keySig ?? props.keySigInForce).fifths);
const mode = ref<KeySignature["mode"]>((props.keySig ?? props.keySigInForce).mode);
/** The keys of the mode chosen, by their names in it. */
const keys = computed(() => choices(FIFTHS, (count) => text.keyName({ fifths: count, mode: mode.value })));
const section = ref(props.section ?? "");
const repeatTimes = ref<number | "">(props.repeatEnd ?? REPEAT.min);
const passes = ref<number[]>([...props.voltas]);
/** The passes ticked that the repeat is not played that many times for: they never sound. Told, not refused. */
const unplayedPasses = computed(() => [...passes.value].sort((a, b) => a - b).filter((pass) => pass > props.voltaRepeatTimes));

// The bar's values as they are now: after the cursor moved, or someone changed them.
function showTimeSig(): void {
  numerator.value = props.timeSig.numerator;
  denominator.value = props.timeSig.denominator;
}
watch(() => [props.timeSig.numerator, props.timeSig.denominator, props.bar] as const, showTimeSig);
watch(
  () => [props.tempo, props.bar] as const,
  ([written]) => {
    tempo.value = written ?? "";
  },
);

watch(
  () => [props.keySig?.fifths, props.keySig?.mode, props.keySigInForce.fifths, props.keySigInForce.mode, props.bar] as const,
  () => {
    const shown = props.keySig ?? props.keySigInForce;
    fifths.value = shown.fifths;
    mode.value = shown.mode;
  },
);
watch(
  () => [props.section, props.bar] as const,
  ([written]) => {
    section.value = written ?? "";
  },
);
watch(
  () => [props.repeatEnd, props.bar] as const,
  ([written]) => {
    repeatTimes.value = written ?? REPEAT.min;
  },
);
watch(
  () => [props.voltas.join(), props.bar] as const,
  () => {
    passes.value = [...props.voltas];
  },
);

function applyKeySig(): void {
  emit("keySig", { fifths: fifths.value, mode: mode.value });
}

function applySection(): void {
  const name = section.value.trim();
  emit("section", name === "" ? null : name);
}

function applyRepeat(): void {
  if (repeatTimes.value !== "") emit("repeat", { times: repeatTimes.value });
}

function applyVoltas(): void {
  emit("voltas", [...passes.value].sort((a, b) => a - b));
}

async function applyTimeSig(): Promise<void> {
  emit("timeSig", { numerator: numerator.value, denominator: denominator.value });
  // Refused (a tuplet a barline would cross), the bar has the one it had.
  await nextTick();
  showTimeSig();
}

function applyTempo(): void {
  if (tempo.value === "") emit("tempo", null);
  else emit("tempo", tempo.value);
}
</script>
<template>
  <div class="bar-panel" data-bar-panel>
    <p class="bar-panel__where" data-panel-bar :data-bar="bar">
      {{ range && range.first !== range.last ? text.range(range.first, range.last) : text.bar(range?.first ?? bar) }}
      <span v-if="!phrase" class="side-panel__note">{{ text.allParts }}</span>
    </p>
    <form class="side-panel__group bar-panel__group" data-panel-time-sig @submit.prevent="applyTimeSig">
      <h3 class="side-panel__label">{{ text.timeSig }}</h3>
      <div class="field-row">
        <AppTextField v-model.number="numerator" class="bar-panel__number" size="sm" :label="strings.newScore.beats" type="number" name="numerator" :min="BEATS.min" :max="BEATS.max" :step="1" required />
        <AppSelectField v-model="denominator" class="select-sm" name="denominator" :label="strings.newScore.beatUnit" :options="DENOMINATORS" />
      </div>
      <p class="side-panel__note">{{ range && range.first !== range.last ? text.timeSigRange : text.timeSigOnward }}</p>
      <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
    </form>
    <template v-if="!phrase">
    <form class="side-panel__group bar-panel__group" data-panel-tempo @submit.prevent="applyTempo">
      <AppTextField v-model.number="tempo" size="sm" :label="text.tempo" type="number" name="tempo" :min="TEMPO.min" :max="TEMPO.max" step="any" :placeholder="String(tempoInForce)" />
      <p class="side-panel__note">{{ props.tempo === undefined ? text.tempoInherited(tempoInForce) : text.tempoHere }}</p>
      <div class="field-row">
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
        <button type="button" class="btn btn-quiet btn-sm" data-clear-tempo :disabled="props.tempo === undefined" @click="emit('tempo', null)">{{ text.clearTempo }}</button>
      </div>
    </form>
    <form class="side-panel__group bar-panel__group" data-panel-key-sig @submit.prevent="applyKeySig">
      <h3 class="side-panel__label">{{ text.keySig }}</h3>
      <div class="field-row">
        <AppSelectField v-model="mode" class="select-sm" name="mode" :label="text.keyMode" :options="MODES" />
        <AppSelectField v-model="fifths" class="select-sm" name="fifths" :label="text.key" :options="keys" />
      </div>
      <p class="side-panel__note">{{ props.keySig === undefined ? text.keySigInherited(bar, text.keyName(keySigInForce)) : text.keySigHere(bar) }}</p>
      <div class="field-row">
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
        <button type="button" class="btn btn-quiet btn-sm" data-clear-key-sig :disabled="props.keySig === undefined" @click="emit('keySig', null)">{{ text.clearKeySig }}</button>
      </div>
    </form>
    <form class="side-panel__group bar-panel__group" data-panel-section @submit.prevent="applySection">
      <AppTextField v-model="section" size="sm" :label="text.section" name="section" :maxlength="MAX_SECTION_NAME" />
      <p class="side-panel__note">{{ text.sectionHere(bar) }}</p>
      <div class="field-row">
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
        <button type="button" class="btn btn-quiet btn-sm" data-clear-section :disabled="props.section === undefined" @click="emit('section', null)">{{ text.clearSection }}</button>
      </div>
    </form>
    <form class="side-panel__group bar-panel__group" data-panel-repeat @submit.prevent="applyRepeat">
      <h3 class="side-panel__label">{{ text.repeat }}</h3>
      <AppTextField v-model.number="repeatTimes" size="sm" class="bar-panel__number" :label="text.repeatTimes" type="number" name="repeatTimes" :min="REPEAT.min" :max="REPEAT.max" :step="1" required />
      <p class="side-panel__note">{{ range ? text.repeatOnRange(range.first, range.last) : text.repeatOnBar }}</p>
      <p v-if="repeatStart" class="side-panel__note" data-repeat-start>{{ text.repeatStartHere }}</p>
      <p v-if="repeatEnd !== undefined" class="side-panel__note" data-repeat-end>{{ text.repeatEndHere(repeatEnd) }}</p>
      <div class="field-row">
        <button type="submit" class="btn btn-sm">{{ text.setRepeat }}</button>
        <button type="button" class="btn btn-quiet btn-sm" data-clear-repeat-start :disabled="!repeatStart" @click="emit('repeat', { clear: 'start' })">{{ text.clearRepeatStart }}</button>
        <button type="button" class="btn btn-quiet btn-sm" data-clear-repeat-end :disabled="repeatEnd === undefined" @click="emit('repeat', { clear: 'end' })">{{ text.clearRepeatEnd }}</button>
      </div>
    </form>
    <form class="side-panel__group bar-panel__group" data-panel-voltas @submit.prevent="applyVoltas">
      <fieldset class="bar-panel__passes">
        <legend class="side-panel__label">{{ text.voltas }}</legend>
        <label v-for="pass in PASSES" :key="pass" class="check" :title="text.voltaPass(pass)"><input v-model="passes" type="checkbox" class="checkbox" name="volta" :value="pass" :aria-label="text.voltaPass(pass)" />{{ pass }}</label>
      </fieldset>
      <p class="side-panel__note">{{ range ? text.voltasOnRange : text.voltasOnBar }}</p>
      <p v-if="unplayedPasses.length > 0" class="side-panel__warning" role="status" data-voltas-unplayed>{{ text.voltasUnplayed(unplayedPasses, voltaRepeatTimes) }}</p>
      <div class="field-row">
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
        <button type="button" class="btn btn-quiet btn-sm" data-clear-voltas :disabled="voltas.length === 0" @click="emit('voltas', [])">{{ text.clearVoltas }}</button>
      </div>
    </form>
    <div v-if="firstBar" class="side-panel__group bar-panel__group" data-panel-anacrusis>
      <label class="check"><input type="checkbox" class="checkbox" name="anacrusis" :checked="anacrusis" @change="emit('anacrusis')" />{{ text.anacrusis }}</label>
      <p class="side-panel__note">{{ text.anacrusisHelp }}</p>
    </div>
    </template>
  </div>
</template>

<style scoped>
.bar-panel {
  display: grid;
}
.bar-panel__where {
  display: grid;
  color: var(--color-text-strong);
  font-weight: 600;
}
.bar-panel__group {
  margin-top: var(--spacing-sm);
  padding-top: var(--spacing-sm);
  border-top: 1px solid var(--color-line-divider);
}
.bar-panel__number {
  width: 6rem;
}
.bar-panel__passes {
  display: grid;
  grid-template-columns: repeat(4, auto);
  gap: var(--spacing-3xs) var(--spacing-md);
}
.bar-panel__passes > legend {
  margin-bottom: var(--spacing-2xs);
}
</style>
