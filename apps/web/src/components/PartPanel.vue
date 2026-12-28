<script setup lang="ts">
// The panel of the parts, at the side of the score in the editable view (docs/spec/commands.md,
// 7.1 and 7.2): the parts in score order, dragged (or moved up and down) into another order, added
// from the presets, deleted (the page asks first), and the properties of one of them changed: its
// name, a fretted part's tuning and capo, the program of any but drums, the clefs of a pitched
// part. Its kind, its number of strings and of staves never change. Each change is one command of
// the session, the page's.
// Keys in its fields are theirs; Esc closes the panel, matched by the keymap's platform layer.
import ArrowDownIcon from "@master/icons-vue/native/16/soft/arrow-down";
import ArrowUpIcon from "@master/icons-vue/native/16/soft/arrow-up";
import TrashIcon from "@master/icons-vue/native/16/soft/trash";
import XIcon from "@master/icons-vue/native/16/soft/x";
import { AppSelectField, AppTextField } from "@karyl-chan/ui";
import { type KeyPlatform, textEntryEffectOf } from "@studio/score-editor";
import {
  MAX_PART_NAME,
  type PartJSON,
  type PartKind,
  PART_PRESET_IDS,
  PART_PRESETS,
  type PartPresetId,
  partSchemas,
  PITCHED_CLEFS,
  type PitchedClef,
  pitchName,
  TUNING_OPTIONS,
  type TuningOption,
  tuningFor,
  tuningOptionOf,
} from "@studio/score-model";
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from "vue";

import { choices } from "../choices";
import { fromOpenList } from "../popups";
import { strings } from "../strings";

const props = defineProps<{
  platform: KeyPlatform;
  /** The parts, in score order. */
  parts: readonly PartJSON[];
  /** Whether a part of each kind may still be added (`canAddPart`). */
  canAdd: Record<PartKind, boolean>;
  /** The part whose properties show first: the cursor's. */
  current: string | null;
  /**
   * The phrase editor's: a phrase is one part, with no name, capo nor program of its own (docs/
   * spec/phrases.md, section 5), so the panel has only its tuning or its clefs.
   */
  phrase?: boolean;
}>();
const emit = defineEmits<{
  add: [preset: PartPresetId, tuning: number[] | undefined];
  remove: [partId: string];
  move: [partId: string, after: string | null];
  name: [partId: string, name: string];
  tuning: [partId: string, tuning: number[]];
  capo: [partId: string, capo: number];
  program: [partId: string, program: number];
  clef: [partId: string, staff: number, clef: PitchedClef];
  close: [];
}>();
const text = strings.score.parts;
const PRESETS = choices(PART_PRESET_IDS, (id) => strings.presets[id]);
const ADDED_TUNINGS = choices(TUNING_OPTIONS, (option) => strings.newScore.tunings[option]);
const TUNINGS = choices([...TUNING_OPTIONS, "custom"] as const, (option) => strings.newScore.tunings[option]);
const CLEFS = choices(PITCHED_CLEFS, (clef) => text.clefs[clef]);
/** Every MIDI pitch a string can be tuned to, with its name. */
const PITCHES = Array.from({ length: 128 }, (_, pitch) => ({ value: pitch, label: pitchName(pitch) }));
const range = (schema: { minValue: number | null; maxValue: number | null }) => ({ min: schema.minValue ?? undefined, max: schema.maxValue ?? undefined });
const CAPO = range(partSchemas.fretted.shape.capo);
const PROGRAM = range(partSchemas.fretted.shape.program);

// Adding -----------------------------------------------------------------------------------------

const preset = ref<PartPresetId>(PART_PRESET_IDS[0]);
const addTuning = ref<TuningOption>("standard");
const presetKind = computed(() => PART_PRESETS[preset.value].kind);

function add(): void {
  const strings = PART_PRESETS[preset.value].tuning.length;
  const tuning = presetKind.value === "fretted" && addTuning.value !== "standard" ? tuningFor(addTuning.value, strings) : undefined;
  emit("add", preset.value, tuning);
}

// The part edited --------------------------------------------------------------------------------

const editedId = ref<string | null>(props.current ?? props.parts[0]?.id ?? null);
const edited = computed(() => props.parts.find((part) => part.id === editedId.value) ?? null);
// The part edited is gone (deleted, here or elsewhere): the first one instead.
watch(
  () => props.parts.map((part) => part.id).join(),
  () => {
    if (edited.value === null) editedId.value = props.current ?? props.parts[0]?.id ?? null;
  },
);

const name = ref("");
const tuningOption = ref<TuningOption | "custom">("standard");
const custom = ref<number[]>([]);
const capo = ref<number | "">(0);
const program = ref<number | "">(0);
const clefs = ref<PitchedClef[]>([]);

/** The fields of the part edited, as it is now: after another part is chosen, or someone changed it. */
function fill(): void {
  const part = edited.value;
  if (part === null) return;
  name.value = part.name;
  tuningOption.value = tuningOptionOf(part.tuning);
  custom.value = [...part.tuning];
  capo.value = part.capo;
  program.value = part.program;
  clefs.value = part.staves.map((staff) => staff.clef as PitchedClef);
}
watch(() => edited.value && JSON.stringify({ ...edited.value, content: undefined }), fill, { immediate: true });

function applyName(): void {
  const part = edited.value;
  const given = name.value.trim();
  if (part !== null && given !== "") emit("name", part.id, given);
}

function applyTuning(): void {
  const part = edited.value;
  if (part === null) return;
  emit("tuning", part.id, tuningOption.value === "custom" ? [...custom.value] : tuningFor(tuningOption.value, part.tuning.length));
}

function applyCapo(): void {
  if (edited.value !== null && capo.value !== "") emit("capo", edited.value.id, capo.value);
}

function applyProgram(): void {
  if (edited.value !== null && program.value !== "") emit("program", edited.value.id, program.value);
}

function applyClef(staff: number): void {
  const clef = clefs.value[staff];
  if (edited.value !== null && clef !== undefined) emit("clef", edited.value.id, staff, clef);
}

// Order ------------------------------------------------------------------------------------------

/** Move a part to `index` of the order (the others' indexes as they are now). */
function moveTo(partId: string, index: number): void {
  const others = props.parts.map((part) => part.id).filter((id) => id !== partId);
  const clamped = Math.max(0, Math.min(index, others.length));
  emit("move", partId, clamped === 0 ? null : (others[clamped - 1] as string));
}

function step(partId: string, by: -1 | 1): void {
  moveTo(partId, props.parts.findIndex((part) => part.id === partId) + by);
}

/** The part being dragged, while it is. */
const dragged = ref<string | null>(null);

function onDragStart(event: DragEvent, partId: string): void {
  dragged.value = partId;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    // Some browsers start a drag only with data in it.
    event.dataTransfer.setData("text/plain", partId);
  }
}

/** A part dropped on another takes its place: the one dropped on moves aside, down or up. */
function onDrop(target: string): void {
  const from = dragged.value;
  dragged.value = null;
  if (from === null || from === target) return;
  // Among the others, the target's index puts the part right after it when dragged down, right before it when dragged up.
  moveTo(from, props.parts.findIndex((part) => part.id === target));
}

function onKey(event: KeyboardEvent): void {
  if (!fromOpenList(event) && textEntryEffectOf(event, props.platform) === "cancelEntry") {
    event.preventDefault();
    emit("close");
  }
}

const root = useTemplateRef<HTMLElement>("root");
// Its first field: what a part is added as, or in the phrase editor the tuning or the first clef.
onMounted(() => void nextTick(() => root.value?.querySelector<HTMLElement>(".select")?.focus()));
</script>

<template>
  <aside ref="root" class="side-panel" data-part-panel :aria-label="text.panel" @keydown="onKey">
    <header class="side-panel__header">
      <h2 class="side-panel__title">{{ text.panel }}</h2>
      <button type="button" class="btn btn-quiet btn-sm btn-square btn-hang-end" data-close-parts :aria-label="text.close" :title="text.close" @click="emit('close')"><XIcon class="icon" aria-hidden="true" /></button>
    </header>
    <section v-if="!phrase" class="side-panel__group">
      <h3 class="side-panel__label">{{ text.list }}</h3>
      <ol class="part-panel__list">
        <li
          v-for="(part, index) in parts"
          :key="part.id"
          class="well part-panel__part"
          data-part-row
          :data-part-id="part.id"
          :data-dragging="dragged === part.id || undefined"
          draggable="true"
          :title="text.drag(part.name)"
          @dragstart="onDragStart($event, part.id)"
          @dragend="dragged = null"
          @dragover.prevent
          @drop.prevent="onDrop(part.id)"
        >
          <button type="button" class="part-panel__name" data-part-edit :aria-pressed="part.id === editedId" :title="text.edit(part.name)" @click="editedId = part.id">
            <span>{{ part.name || strings.score.untitled }}</span>
            <span class="side-panel__note">{{ text.kinds[part.kind] }}{{ part.kind === "fretted" ? ` · ${text.strings(part.tuning.length)}` : "" }}</span>
          </button>
          <div class="part-panel__actions">
            <button type="button" class="btn btn-quiet btn-xs btn-square" data-part-up :disabled="index === 0" :aria-label="text.moveUp(part.name)" :title="text.moveUp(part.name)" @click="step(part.id, -1)"><ArrowUpIcon class="icon" aria-hidden="true" /></button>
            <button type="button" class="btn btn-quiet btn-xs btn-square" data-part-down :disabled="index === parts.length - 1" :aria-label="text.moveDown(part.name)" :title="text.moveDown(part.name)" @click="step(part.id, 1)"><ArrowDownIcon class="icon" aria-hidden="true" /></button>
            <button type="button" class="btn btn-quiet btn-xs btn-square" data-part-delete :disabled="parts.length === 1" :aria-label="text.removeOf(part.name)" :title="text.removeOf(part.name)" @click="emit('remove', part.id)"><TrashIcon class="icon" aria-hidden="true" /></button>
          </div>
        </li>
      </ol>
    </section>
    <form v-if="!phrase" class="side-panel__group" data-add-part @submit.prevent="add">
      <h3 class="side-panel__label">{{ text.add }}</h3>
      <div class="field-row">
        <AppSelectField v-model="preset" class="select-sm" name="preset" :label="text.preset" :options="PRESETS" @update:model-value="addTuning = 'standard'" />
        <AppSelectField v-if="presetKind === 'fretted'" v-model="addTuning" class="select-sm" name="tuning" :label="text.tuning" :options="ADDED_TUNINGS" />
      </div>
      <p v-if="!canAdd[presetKind]" class="side-panel__warning" role="status" data-part-limit>{{ text.atLimit }}</p>
      <button type="submit" class="btn btn-sm" :disabled="!canAdd[presetKind]">{{ text.add }}</button>
    </form>
    <section v-if="edited" class="side-panel__group" data-part-properties :data-part-id="edited.id">
      <h3 v-if="!phrase" class="side-panel__label">{{ text.properties(edited.name) }}</h3>
      <p class="side-panel__note">{{ text.fixed }}</p>
      <form v-if="!phrase" class="side-panel__group" data-part-name @submit.prevent="applyName">
        <AppTextField size="sm" v-model="name" :label="text.name" name="name" :maxlength="MAX_PART_NAME" required />
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
      </form>
      <form v-if="edited.kind === 'fretted'" class="side-panel__group" data-part-tuning @submit.prevent="applyTuning">
        <AppSelectField v-model="tuningOption" class="select-sm" name="tuning" :label="text.tuning" :options="TUNINGS" />
        <div v-if="tuningOption === 'custom'" class="field-row">
          <AppSelectField v-for="(_, index) in custom" :key="index" v-model="custom[index]!" class="select-sm" :name="`string-${index + 1}`" :label="strings.newScore.string(index + 1)" :options="PITCHES" />
        </div>
        <p class="side-panel__note">{{ text.tuningHelp }}</p>
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
      </form>
      <form v-if="edited.kind === 'fretted' && !phrase" class="side-panel__group" data-part-capo @submit.prevent="applyCapo">
        <AppTextField size="sm" v-model.number="capo" :label="text.capo" type="number" name="capo" :min="CAPO.min" :max="CAPO.max" :step="1" required />
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
      </form>
      <form v-if="edited.kind !== 'percussion' && !phrase" class="side-panel__group" data-part-program @submit.prevent="applyProgram">
        <AppTextField size="sm" v-model.number="program" :label="text.program" type="number" name="program" :min="PROGRAM.min" :max="PROGRAM.max" :step="1" required />
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
      </form>
      <form v-for="(_, staff) in edited.kind === 'pitched' ? clefs : []" :key="staff" class="side-panel__group" data-part-clef @submit.prevent="applyClef(staff)">
        <AppSelectField v-model="clefs[staff]!" class="select-sm" :name="`clef-${staff + 1}`" :label="text.clef(staff + 1)" :options="CLEFS" />
        <p class="side-panel__note">{{ text.clefHelp }}</p>
        <button type="submit" class="btn btn-sm">{{ text.apply }}</button>
      </form>
    </section>
  </aside>
</template>

<style scoped>
.part-panel__list {
  display: grid;
  gap: var(--spacing-3xs);
  width: 100%;
}
.part-panel__part {
  display: flex;
  align-items: center;
  gap: var(--spacing-3xs);
  padding: var(--spacing-3xs);
  cursor: grab;
}
.part-panel__part[data-dragging] {
  opacity: 0.5;
}
.part-panel__name {
  display: grid;
  flex: 1;
  min-width: 0;
  padding: var(--spacing-3xs) var(--spacing-xs);
  border: 0;
  border-radius: var(--radius-control-sm);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}
/* The one whose properties are below. */
.part-panel__name[aria-pressed="true"] {
  background: var(--color-surface-raised);
  box-shadow: var(--shadow-raised);
  color: var(--color-text-strong);
  font-weight: 600;
}
.part-panel__actions {
  display: flex;
}
</style>
