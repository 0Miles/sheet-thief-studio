<script setup lang="ts">
// The properties panel at the right of the score (docs/spec/views.md, 3.2): what
// the note, the beat and the bar selected hold, each value set at once. What a key does too is an
// action of the session (`run`); the texts and the bar's values are the page's calls, each its own
// event. The bar's part is BarPanel.vue, which it holds.
// A field is applied by Enter or by leaving it, the panel's own key among the ways; Esc drops what
// was typed in it. Esc and that key close the panel.
import XIcon from "@master/icons-vue/native/16/soft/x";
import { AppSelectField } from "@karyl-chan/ui";
import { type EditorAction, type KeyPlatform, pageEffectOf, textEntryEffectOf } from "@studio/score-editor";
import {
  type Accidental,
  BEND_SEMITONES,
  type Cursor,
  DEFAULT_KEY_SIG,
  DRUM_PIECES,
  type DrumPieceName,
  isBarMark,
  isNoteMark,
  type KeySignature,
  type Mark,
  LYRIC_FIELDS,
  type LyricField,
  MAX_BEAT_TEXT,
  MAX_CHORD_NAME,
  MAX_FRET,
  MAX_LYRIC,
  normalChordName,
  type RepeatChange,
  stringOfNoteKey,
  takesWords,
  type TimeSignature,
} from "@studio/score-model";
import { computed, nextTick, onBeforeUpdate, onUpdated, ref, useId, useTemplateRef, watch } from "vue";

import { actionName, actionTitle } from "../actionLabels";
import type { barPanelOf } from "../barPanel";
import { choices } from "../choices";
import { type MarkGroup, marksOf } from "../marks";
import { alterOf, MIXED, noteName, type SelectedNow } from "../selected";
import { fromOpenList } from "../popups";
import { strings } from "../strings";
import BarPanel from "./BarPanel.vue";
import ChordDiagram from "./ChordDiagram.vue";
import PanelSection from "./PanelSection.vue";
import TileButtons, { type Tile } from "./TileButtons.vue";

type SectionId = "note" | "beat" | "bar";

const props = defineProps<{
  platform: KeyPlatform;
  selected: SelectedNow;
  /** The beat shown, which a mark goes on while nothing is selected: a text typed and not yet applied is of there, and gone elsewhere. */
  cursor: Cursor | null;
  /** The mark selected, whose section is opened and shown; null for none. */
  mark?: Mark | null;
  /** The values of the bar panel (`barPanelOf`); null for no bar. */
  bar: ReturnType<typeof barPanelOf>;
  /** The member may change the score here. */
  editable: boolean;
  /** The key of an action as this platform names it; null for one that has none. */
  keyOf: (action: EditorAction) => string | null;
  /** The phrase editor's: the bar's part has the time signature only. */
  phrase?: boolean;
}>();
const emit = defineEmits<{
  run: [action: EditorAction];
  /** The text over the one beat shown; empty for none. */
  text: [text: string];
  /** The name of the chord symbol on the one beat shown; empty for none. */
  chord: [name: string];
  /** The syllable of a verse on the one beat shown; null for none. */
  lyric: [lyric: string | null, field: LyricField];
  /** The dialog of the chord and its diagram, and that of a whole text of lyrics. */
  chordDialog: [];
  lyricsDialog: [];
  timeSig: [timeSig: TimeSignature];
  tempo: [tempo: number | null];
  keySig: [keySig: KeySignature | null];
  section: [section: string | null];
  repeat: [change: RepeatChange];
  voltas: [passes: number[]];
  anacrusis: [];
  close: [];
}>();
const text = strings.properties;
const AMOUNTS = choices(
  Array.from({ length: BEND_SEMITONES.max - BEND_SEMITONES.min + 1 }, (_, index) => BEND_SEMITONES.min + index),
  (amount) => strings.properties.semitones(amount),
);

const closed = ref<ReadonlySet<SectionId>>(new Set());
function fold(id: SectionId, open: boolean): void {
  if (closed.value.has(id) === !open) return;
  const next = new Set(closed.value);
  if (open) next.delete(id);
  else next.add(id);
  closed.value = next;
}

/** The section a mark is changed in; none for a clef, which the parts' panel and the palette have. */
const sectionOf = (kind: Mark["kind"]): SectionId | null => (kind === "clef" ? null : isBarMark(kind) ? "bar" : isNoteMark(kind) ? "note" : "beat");
watch(
  () => props.mark,
  async (mark) => {
    const section = mark ? sectionOf(mark.kind) : null;
    if (section === null) return;
    fold(section, true);
    await nextTick();
    root.value?.querySelector(`[data-properties-section="${section}"]`)?.scrollIntoView({ block: "nearest" });
  },
  { immediate: true },
);

// The rows of buttons ----------------------------------------------------------------------------

interface ActionTile extends Tile {
  press: EditorAction;
  /** What a button without an icon shows. */
  face?: string;
}

interface Row {
  id: string;
  label: string;
  tiles: ActionTile[];
  /** The value differs between the things selected, which no button shows. */
  mixed?: boolean | undefined;
}

const marks = (...groups: MarkGroup[]): ActionTile[] =>
  groups.flatMap((group) =>
    marksOf(group, props.selected).map(({ id, action, press, icon, pressed, off }) => ({ id, label: actionName(action), title: actionTitle(action, props.keyOf(action)), icon, pressed, off: off || !props.editable, press })),
  );

const doing = (id: keyof typeof text.faces): ActionTile => {
  const action: EditorAction = { effect: id };
  return { id, label: actionName(action), title: actionTitle(action, props.keyOf(action)), off: !props.editable, press: action, face: text.faces[id] };
};

const notes = computed(() => props.selected.notes);
const beats = computed(() => props.selected.beats);
const keySig = computed(() => props.bar?.keySigInForce ?? DEFAULT_KEY_SIG);
const ACCIDENTALS: readonly { accidental: Accidental; alter: number }[] = [
  { accidental: "sharp", alter: 1 },
  { accidental: "flat", alter: -1 },
  { accidental: "natural", alter: 0 },
];

/** Its value of a field that is a value or `MIXED`, not telling them apart by type. */
const isMixed = (value: unknown): boolean => value === MIXED;
/** How the one note selected is spelled. */
const spell = computed(() => notes.value?.fields.spell);

const accidentalTiles = computed<ActionTile[]>(() =>
  ACCIDENTALS.map(({ accidental, alter }) => {
    const action: EditorAction = { effect: "accidental", accidental };
    const key = notes.value?.key;
    const { next } = props.selected;
    return {
      id: accidental,
      label: actionName(action),
      title: actionTitle(action, props.keyOf(action)),
      icon: `accidental-${accidental}`,
      // Waiting for the next note in input mode, as in the note toolbar; else how the note is written.
      pressed: next === null ? key !== undefined && alterOf(key, spell.value, keySig.value) === alter : next.accidental === accidental,
      off: !props.editable,
      press: action,
    };
  }),
);

/** A row, left out when the kind of part selected has none of its marks. */
const rowsOf = (rows: readonly Row[]): Row[] => rows.filter(({ tiles }) => tiles.length > 0);

const noteRows = computed<Row[]>(() => {
  if (notes.value === null) return rowsOf([{ id: "techniques", label: text.techniques, tiles: marks("techniques").filter(({ off }) => !off) }]);
  const { fields } = notes.value;
  const { kind } = props.selected;
  return rowsOf([
    { id: "pitch", label: text.pitch, tiles: kind === "pitched" ? (["up", "down", "octaveUp", "octaveDown", "respell"] as const).map(doing) : [] },
    { id: "accidentals", label: text.accidentals, tiles: kind === "pitched" ? accidentalTiles.value : [] },
    { id: "string", label: text.stringMove, tiles: kind === "fretted" ? (["stringUp", "stringDown"] as const).map(doing) : [] },
    { id: "ties", label: text.ties, tiles: marks("ties") },
    { id: "articulations", label: text.articulations, tiles: marks("articulations") },
    { id: "techniques", label: text.techniques, tiles: marks("techniques") },
    { id: "slideOuts", label: text.slideOuts, tiles: marks("slideOuts"), mixed: isMixed(fields.slideOut) },
    { id: "slideIns", label: text.slideIns, tiles: marks("slideIns"), mixed: isMixed(fields.slideIn) },
    { id: "harmonics", label: text.harmonics, tiles: marks("harmonics"), mixed: isMixed(fields.harmonic) },
    { id: "bends", label: text.bends, tiles: marks("bends"), mixed: isMixed(fields.bend) },
  ]);
});

const beatRows = computed<Row[]>(() => {
  if (beats.value === null) return [];
  const { fields } = beats.value;
  const { value, dots } = props.selected.next ?? beats.value;
  return rowsOf([
    { id: "values", label: text.values, tiles: marks("values"), mixed: isMixed(value) },
    { id: "dots", label: text.dots, tiles: marks("dots"), mixed: isMixed(dots) },
    { id: "dynamics", label: text.dynamics, tiles: marks("dynamics"), mixed: isMixed(fields.dynamic) },
    { id: "fermata", label: text.fermata, tiles: marks("fermata") },
    { id: "lines", label: text.lines, tiles: marks("lines"), mixed: isMixed(fields.hairpin) },
    { id: "graces", label: text.graces, tiles: marks("graces"), mixed: isMixed(fields.grace) },
    { id: "strokes", label: text.strokes, tiles: marks("strokes"), mixed: isMixed(fields.stroke) || isMixed(fields.slap) || isMixed(fields.pop) },
  ]);
});

// The note ---------------------------------------------------------------------------------------

/** What the one note is: its string, its name, or its drum piece; how many, for more. */
const noteTitle = computed(() => {
  if (notes.value === null) return text.noNote;
  const { key, count } = notes.value;
  if (key === undefined) return text.notes(count);
  const string = stringOfNoteKey(key);
  if (string !== undefined) return text.string(string);
  if (props.selected.kind === "pitched") return noteName(key, spell.value, keySig.value);
  const id = Number(key.slice(1));
  const piece = (Object.keys(DRUM_PIECES) as DrumPieceName[]).find((name) => DRUM_PIECES[name].id === id);
  return piece === undefined ? text.otherDrum(id) : actionName({ effect: "drum", piece, chord: false });
});

/** The fret of the one note of a TAB, empty for a dead one without; undefined where there is none to give. */
const fret = computed(() => {
  if (props.selected.kind !== "fretted" || notes.value?.key === undefined) return undefined;
  const { fret: now } = notes.value.fields;
  return now === undefined || now === MIXED ? "" : now;
});

const bend = computed(() => {
  const now = notes.value?.fields.bend;
  return now === undefined || now === MIXED ? null : now;
});

function applyBend(semitones: number): void {
  if (bend.value !== null) emit("run", { effect: "setBend", bend: { type: bend.value.type, semitones } });
}

// The fields typed in ----------------------------------------------------------------------------

/** The one beat selected holds these; of several it would not be told which gets the text. */
const oneBeat = computed(() => (beats.value?.count === 1 ? beats.value : null));
const textNow = computed(() => oneBeat.value?.fields.text ?? "");
/** Chord symbols and lyrics are asked for: not of drums. */
const worded = computed(() => props.selected.kind !== null && takesWords(props.selected.kind));
const chordNow = computed(() => {
  const chord = oneBeat.value?.fields.chord;
  return chord === MIXED ? undefined : chord;
});
const lyricNow = (field: LyricField) => oneBeat.value?.fields[field];
/** The verses with a lyric there, which on a rest is only to be taken away, and on a note the first without one, to be sung next. */
const verses = computed(() => {
  if (!worded.value || oneBeat.value === null) return [];
  const next = oneBeat.value.rest ? undefined : LYRIC_FIELDS.find((field) => lyricNow(field) === undefined);
  return LYRIC_FIELDS.filter((field) => field === next || lyricNow(field) !== undefined);
});

const place = computed(() => (props.cursor === null ? "" : [props.cursor.partId, props.cursor.barId, props.cursor.voice, props.cursor.at].join()));
const fretDraft = ref<number | "">("");
const textDraft = ref("");
const chordDraft = ref("");
const lyricDrafts = ref<Record<LyricField, string>>({ lyric: "", lyric2: "", lyric3: "", lyric4: "" });
const id = useId();
// Each field as it is now: after the cursor moved, or someone changed it.
watch([fret, place, () => notes.value?.key], () => (fretDraft.value = fret.value ?? ""), { immediate: true });
watch([textNow, place], () => (textDraft.value = textNow.value), { immediate: true });
watch([() => chordNow.value?.name, place], () => (chordDraft.value = chordNow.value?.name ?? ""), { immediate: true });
for (const field of LYRIC_FIELDS) watch([() => lyricNow(field), place], () => (lyricDrafts.value[field] = lyricNow(field) ?? ""), { immediate: true });

/** A fret out of range, or none, is not set: the field goes back to what is there. */
function applyFret(event: Event): void {
  const typed = fretDraft.value;
  if (typed === fret.value) return;
  if (typed !== "" && (event.target as HTMLInputElement).validity.valid) emit("run", { effect: "fret", fret: typed });
  else fretDraft.value = fret.value ?? "";
}

function applyText(): void {
  const typed = textDraft.value.trim();
  if (typed !== textNow.value) emit("text", typed);
}

/** As chords are spelled: `am7` over an Am7 changes nothing, and reads as it is again. */
function applyChord(): void {
  const typed = normalChordName(chordDraft.value);
  const now = chordNow.value?.name ?? "";
  if (typed === now) chordDraft.value = now;
  else emit("chord", typed);
}

function applyLyric(field: LyricField): void {
  const typed = lyricDrafts.value[field].trim();
  if (typed !== (lyricNow(field) ?? "")) emit("lyric", typed === "" ? null : typed, field);
}

/** The name of a verse's field: `beatLyric`, `beatLyric2`… */
const nameOf = (field: LyricField) => field.replace("lyric", "beatLyric");

/** The fields as the score has them: a field left like that applies nothing. */
function dropDrafts(): void {
  fretDraft.value = fret.value ?? "";
  textDraft.value = textNow.value;
  chordDraft.value = chordNow.value?.name ?? "";
  for (const field of LYRIC_FIELDS) lyricDrafts.value[field] = lyricNow(field) ?? "";
}

function onKey(event: KeyboardEvent): void {
  if (fromOpenList(event)) return;
  const leaving = textEntryEffectOf(event, props.platform) === "cancelEntry";
  if (!leaving && pageEffectOf(event, props.platform) !== "properties") return;
  event.preventDefault();
  // Before the panel goes: a browser tells a field it takes the focus from that it changed, which applies it.
  if (leaving) dropDrafts();
  emit("close");
}

const root = useTemplateRef<HTMLElement>("root");
// What a press takes away with its own button (a tuplet, a lyric held on) leaves the keyboard at the
// name of its section: on nothing, no key would do anything.
let focused: { element: Element; section: Element | null } | null = null;
onBeforeUpdate(() => {
  const element = document.activeElement;
  focused = element !== null && root.value?.contains(element) === true ? { element, section: element.closest("[data-properties-section]") } : null;
});
onUpdated(() => {
  if (focused !== null && !focused.element.isConnected) focused.section?.querySelector<HTMLElement>("summary")?.focus();
  focused = null;
});
/** For the page, when the member asks for the panel with its key: its first part has the keyboard. */
defineExpose({ focus: () => root.value?.querySelector<HTMLElement>("summary")?.focus() });
</script>

<template>
  <aside ref="root" class="side-panel properties" data-properties :aria-label="text.title" @keydown="onKey">
    <header class="side-panel__header properties__inset">
      <h2 class="side-panel__title">{{ text.title }}</h2>
      <button type="button" class="btn btn-quiet btn-sm btn-square btn-hang-end" data-close-panel :aria-label="text.close" :title="text.close" @click="emit('close')"><XIcon class="icon" aria-hidden="true" /></button>
    </header>
    <p v-if="!editable" class="side-panel__note properties__inset">{{ text.readOnly }}</p>
    <p v-if="beats === null && bar === null" class="side-panel__note properties__inset" data-properties-empty>{{ text.nothing }}</p>

    <PanelSection v-if="beats !== null" :title="text.sections.note" data-properties-section="note" :open="!closed.has('note')" @update:open="fold('note', $event)">
      <div class="properties__rows">
        <p class="properties__what" data-properties-note>{{ noteTitle }}</p>
        <label v-if="fret !== undefined" class="properties__row">
          <span class="properties__label">{{ text.fret }}</span>
          <input v-model.number="fretDraft" class="input input-sm properties__number" type="number" name="fret" min="0" :max="MAX_FRET" step="1" :disabled="!editable" @change="applyFret" />
        </label>
        <div v-for="row in noteRows" :key="row.id" class="properties__row" :data-properties-row="row.id">
          <span class="properties__label">
            {{ row.label }}
            <span v-if="row.mixed" class="properties__mixed" data-mixed>{{ text.mixed }}</span>
          </span>
          <TileButtons :label="row.label" :tiles="row.tiles" @press="emit('run', $event.press)">
            <template v-if="row.tiles[0]?.face" #default="{ tile }">
              <span class="properties__face" aria-hidden="true">{{ tile.face }}</span>
            </template>
          </TileButtons>
        </div>
        <div v-if="bend !== null" class="properties__row">
          <span class="properties__label" aria-hidden="true">{{ text.bendAmount }}</span>
          <AppSelectField class="select-sm" name="bend" :aria-label="text.bendAmount" :model-value="bend.semitones" :options="AMOUNTS" :disabled="!editable" @update:model-value="applyBend" />
        </div>
      </div>
    </PanelSection>

    <PanelSection v-if="beats !== null" :title="text.sections.beat" data-properties-section="beat" :open="!closed.has('beat')" @update:open="fold('beat', $event)">
      <div class="properties__rows">
        <p v-if="beats.count > 1 || beats.rest" class="properties__what" data-properties-beat>{{ beats.count > 1 ? text.beats(beats.count) : text.rest }}</p>
        <template v-for="row in beatRows" :key="row.id">
          <div class="properties__row" :data-properties-row="row.id">
            <span class="properties__label">
              {{ row.label }}
              <span v-if="row.mixed" class="properties__mixed" data-mixed>{{ text.mixed }}</span>
            </span>
            <TileButtons :label="row.label" :tiles="row.tiles" @press="emit('run', $event.press)" />
          </div>
          <div v-if="row.id === 'dots' && beats.tuplet !== undefined" class="properties__row" data-properties-row="tuplet">
            <span class="properties__label">{{ text.tuplet }}</span>
            <span class="properties__pair">
              <span>{{ beats.tuplet === MIXED ? text.mixed : text.tupletOf(beats.tuplet.actual, beats.tuplet.normal) }}</span>
              <button type="button" class="btn btn-quiet btn-sm" data-remove-tuplet :disabled="!editable" @click="emit('run', { effect: 'removeTuplet' })">{{ actionName({ effect: "removeTuplet" }) }}</button>
            </span>
          </div>
        </template>
        <div v-if="oneBeat && worded" class="properties__row properties__row--chord" data-properties-chord>
          <label class="properties__label" :for="`${id}-chord`">{{ text.chord }}</label>
          <span class="properties__chord">
            <input
              :id="`${id}-chord`"
              v-model="chordDraft"
              class="input input-sm properties__text"
              type="text"
              name="beatChord"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              :maxlength="MAX_CHORD_NAME"
              :disabled="!editable"
              @change="applyChord"
            />
            <button type="button" class="btn btn-quiet btn-sm btn-hang-start properties__diagram" data-open-chord-dialog :disabled="!editable" @click="emit('chordDialog')">
              <ChordDiagram v-if="chordNow?.diagram" :diagram="chordNow.diagram" />
              {{ text.chordDialog }}
            </button>
          </span>
        </div>
        <label v-if="oneBeat" class="properties__row">
          <span class="properties__label">{{ text.text }}</span>
          <input v-model="textDraft" class="input input-sm properties__text" type="text" name="beatText" autocomplete="off" :maxlength="MAX_BEAT_TEXT" :disabled="!editable" @change="applyText" />
        </label>
        <div v-for="field in verses" :key="field" class="properties__row" :data-properties-lyric="field">
          <label class="properties__label" :for="`${id}-${field}`">{{ text.verse(field) }}</label>
          <span class="properties__pair">
            <input
              :id="`${id}-${field}`"
              v-model="lyricDrafts[field]"
              class="input input-sm properties__text"
              type="text"
              :name="nameOf(field)"
              :aria-label="text.lyrics(field)"
              autocomplete="off"
              :maxlength="MAX_LYRIC"
              :placeholder="lyricNow(field) === '' ? text.melisma : undefined"
              :disabled="!editable"
              @change="applyLyric(field)"
            />
            <button v-if="lyricNow(field) === ''" type="button" class="btn btn-quiet btn-sm" data-clear-lyric :disabled="!editable" @click="emit('lyric', null, field)">{{ text.clear }}</button>
          </span>
        </div>
        <div v-if="worded" class="properties__row properties__row--button">
          <button type="button" class="btn btn-quiet btn-sm btn-hang-start" data-open-lyrics-dialog :disabled="!editable" @click="emit('lyricsDialog')">{{ text.lyricsDialog }}</button>
        </div>
      </div>
    </PanelSection>

    <PanelSection v-if="bar !== null" :title="text.sections.bar" data-properties-section="bar" :open="!closed.has('bar')" @update:open="fold('bar', $event)">
      <fieldset class="properties__bar" :disabled="!editable">
        <BarPanel
          v-bind="bar"
          :phrase="phrase"
          @time-sig="emit('timeSig', $event)"
          @tempo="emit('tempo', $event)"
          @key-sig="emit('keySig', $event)"
          @section="emit('section', $event)"
          @repeat="emit('repeat', $event)"
          @voltas="emit('voltas', $event)"
          @anacrusis="emit('anacrusis')"
        />
      </fieldset>
    </PanelSection>
  </aside>
</template>

<style scoped>
/* Its sections go from edge to edge. */
.properties {
  gap: 0;
  /* Room for the seven note values side by side, a scroll bar beside them (TileButtons.vue). */
  width: 20rem;
  padding: 0;
}
.properties__inset {
  padding: var(--spacing-xs) var(--spacing-md);
}
.properties__rows {
  display: grid;
  gap: var(--spacing-2xs);
}
.properties__what {
  color: var(--color-text-strong);
  font-weight: 600;
}
/* The names in one column, what they name in the other. */
.properties__row {
  display: grid;
  grid-template-columns: 3.75rem minmax(0, 1fr);
  align-items: center;
  gap: var(--spacing-xs);
}
.properties__label {
  color: var(--color-text-muted);
  font-size: var(--font-size-meta);
}
.properties__mixed {
  display: block;
  color: var(--color-text-strong);
}
.properties__face {
  padding-inline: var(--spacing-3xs);
  font-size: var(--font-size-secondary);
  font-weight: 600;
  white-space: nowrap;
}
.properties__number {
  width: 5rem;
}
.properties__text {
  width: 100%;
  min-width: 0;
}
.properties__pair {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
}
/* The name, and under it the diagram as a button. */
.properties__chord {
  display: grid;
  justify-items: start;
  gap: var(--spacing-3xs);
}
.properties__diagram {
  height: auto;
  min-height: var(--height-control-sm);
}
.properties__row--chord {
  align-items: first baseline;
}
.properties__row--button > .btn {
  grid-column: 2;
  justify-self: start;
}
.properties__bar {
  min-width: 0;
}
</style>
