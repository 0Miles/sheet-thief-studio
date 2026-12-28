<script setup lang="ts">
// The dialog of a new score (docs/spec/commands.md, section 10): its title, its parts (presets,
// each as many times as wanted, fretted ones with a tuning), its time signature and its tempo.
// The server makes the content from what is chosen here; once made, the score opens.
import PlusIcon from "@master/icons-vue/native/16/soft/plus";
import TrashIcon from "@master/icons-vue/native/16/soft/trash";
import { AppModal, AppSelectField, AppTextField, Stack } from "@karyl-chan/ui";
import { choicesWithinPartLimits, createdScore, type PartChoice } from "@studio/contracts";
import {
  barSchema,
  MAX_PARTS,
  MAX_TITLE,
  NEW_SCORE,
  PART_PRESET_IDS,
  PART_PRESETS,
  type PartPresetId,
  pitchName,
  type TimeSignature,
  timeSigSchema,
  TUNING_OPTIONS,
  type TuningOption,
  tuningFor,
} from "@studio/score-model";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { postFor } from "../api";
import { choices } from "../choices";
import { libraryRefusal } from "../libraryFrame";
import { strings } from "../strings";

/** `folderId`: the folder of mine the score is made in (docs/spec/library.md, section 4); null at the top. */
const props = defineProps<{ visible: boolean; folderId: string | null }>();
const emit = defineEmits<{ close: [] }>();

const text = strings.newScore;
const PRESETS = choices(PART_PRESET_IDS, (id) => strings.presets[id]);
const TUNINGS = choices([...TUNING_OPTIONS, "custom"] as const, (tuning) => text.tunings[tuning]);
const DENOMINATORS = choices([...timeSigSchema.shape.denominator.values], (unit) => text.beatUnits[unit]);
/** The ranges of the schema (docs/spec/schema.md, section 3), for the fields of numbers. */
const range = (schema: { minValue: number | null; maxValue: number | null }) => ({ min: schema.minValue ?? undefined, max: schema.maxValue ?? undefined });
const BEATS = range(timeSigSchema.shape.numerator);
const TEMPO = range(barSchema.shape.tempo.unwrap());
/** Every MIDI pitch a string of a custom tuning can be set to, with its name. */
const PITCHES = Array.from({ length: 128 }, (_, pitch) => ({ value: pitch, label: pitchName(pitch) }));

/** One line of the parts: a preset, how many parts of it, and for fretted ones their tuning. */
interface PartRow {
  key: number;
  preset: PartPresetId;
  count: number;
  tuning: TuningOption | "custom";
  /** The pitches of a custom tuning, from the first string. */
  custom: number[];
}

const route = useRoute();
const router = useRouter();
let rowKeys = 0;

function newRow(preset: PartPresetId = NEW_SCORE.part): PartRow {
  return { key: rowKeys++, preset, count: 1, tuning: "standard", custom: [...PART_PRESETS[preset].tuning] };
}

const title = ref("");
const rows = ref<PartRow[]>([]);
const numerator = ref(NEW_SCORE.timeSig.numerator);
const denominator = ref<TimeSignature["denominator"]>(NEW_SCORE.timeSig.denominator);
const tempo = ref(NEW_SCORE.tempo);
const error = ref("");
const sending = ref(false);

// Opened afresh each time, with the defaults.
watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    title.value = "";
    rows.value = [newRow()];
    numerator.value = NEW_SCORE.timeSig.numerator;
    denominator.value = NEW_SCORE.timeSig.denominator;
    tempo.value = NEW_SCORE.tempo;
    error.value = "";
  },
  { immediate: true },
);

// It goes with the page it was opened on, unless a request is under way, which it is to say the refusal of.
watch(
  () => route.fullPath,
  () => {
    if (!sending.value) emit("close");
  },
);

function isFretted(row: PartRow): boolean {
  return PART_PRESETS[row.preset].kind === "fretted";
}

/** Another preset starts over from its own standard tuning. */
function choosePreset(row: PartRow): void {
  row.tuning = "standard";
  row.custom = [...PART_PRESETS[row.preset].tuning];
}

/** The tuning a part of this row is made with; left out for the preset's own. */
function tuningOf(row: PartRow): number[] | undefined {
  if (!isFretted(row) || row.tuning === "standard") return undefined;
  return row.tuning === "custom" ? [...row.custom] : tuningFor(row.tuning, row.custom.length);
}

/** The parts the score is made with, a line of the dialog each. */
const parts = computed<PartChoice[]>(() => rows.value.map((row) => ({ preset: row.preset, count: row.count, tuning: tuningOf(row) })));
const tooMany = computed(() => !choicesWithinPartLimits(parts.value));

async function create(): Promise<void> {
  error.value = "";
  sending.value = true;
  try {
    const timeSig = { numerator: numerator.value, denominator: denominator.value };
    const { id } = await postFor("/api/scores", { title: title.value, parts: parts.value, timeSig, tempo: tempo.value, folderId: props.folderId ?? undefined }, createdScore);
    await router.push({ name: "score", params: { id } });
  } catch (failure) {
    error.value = libraryRefusal(failure);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <AppModal size="lg" :visible="visible" :title="text.title" :close-label="text.close" @close="emit('close')">
    <form id="new-score-dialog-form" @submit.prevent="create">
      <Stack gap="md">
        <AppTextField v-model="title" :label="text.scoreTitle" name="title" :maxlength="MAX_TITLE" autofocus required />
        <fieldset class="fieldset">
          <legend class="fieldset-legend">{{ text.parts }}</legend>
          <div v-for="row in rows" :key="row.key" class="well new-score__row" data-part-row>
            <div class="field-row">
              <div class="new-score__preset"><AppSelectField v-model="row.preset" name="preset" :label="text.preset" :options="PRESETS" @update:model-value="choosePreset(row)" /></div>
              <AppTextField v-model.number="row.count" class="new-score__number" :label="text.count" type="number" name="count" :min="1" :max="MAX_PARTS" :step="1" required />
              <AppSelectField v-if="isFretted(row)" v-model="row.tuning" name="tuning" :label="text.tuning" :options="TUNINGS" />
              <button v-if="rows.length > 1" type="button" class="btn btn-quiet btn-square" :aria-label="text.removePart" :title="text.removePart" @click="rows = rows.filter((other) => other !== row)"><TrashIcon class="icon" aria-hidden="true" /></button>
            </div>
            <div v-if="isFretted(row) && row.tuning === 'custom'" class="field-row">
              <AppSelectField v-for="(_, index) in row.custom" :key="index" v-model="row.custom[index]!" :name="`string-${index + 1}`" :label="text.string(index + 1)" :options="PITCHES" />
            </div>
          </div>
          <div>
            <button type="button" class="btn btn-sm" @click="rows.push(newRow())"><PlusIcon class="icon" aria-hidden="true" />{{ text.addPart }}</button>
          </div>
          <div v-if="tooMany" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ text.tooManyParts }}</p></div></div>
        </fieldset>
        <div class="field-row">
          <AppTextField v-model.number="numerator" class="new-score__number" :label="text.beats" type="number" name="numerator" :min="BEATS.min" :max="BEATS.max" :step="1" required />
          <AppSelectField v-model="denominator" name="denominator" :label="text.beatUnit" :options="DENOMINATORS" />
          <AppTextField v-model.number="tempo" class="new-score__tempo" :label="text.tempo" type="number" name="tempo" :min="TEMPO.min" :max="TEMPO.max" step="any" required />
        </div>
        <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
      </Stack>
    </form>
    <template #footer>
      <button type="button" class="btn" @click="emit('close')">{{ text.cancel }}</button>
      <button type="submit" form="new-score-dialog-form" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending || tooMany"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.create }}</button>
    </template>
  </AppModal>
</template>

<style scoped>
.new-score__row {
  display: grid;
  gap: var(--spacing-sm);
  padding: var(--spacing-sm);
}
.new-score__preset {
  flex: 1;
  min-width: 9rem;
}
.new-score__number {
  width: 5.5rem;
}
.new-score__tempo {
  flex: 1;
  min-width: 9rem;
}
</style>
