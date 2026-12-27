<script setup lang="ts">
// The palette at the left of the score (docs/spec/views.md, 3.2): marks by kind,
// put on what is selected by a press. What the notes and beats hold is an action of the session, as
// its key is (`run`); what the bars and the staff hold are the page's calls, each its own event.
// Esc empties the search, then closes the palette, as its own key does.
import { AppButton, AppTextField } from "@karyl-chan/ui";
import { type EditorAction, type KeyPlatform, pageEffectOf, textEntryEffectOf } from "@studio/score-editor";
import { type KeySignature, keySigSchema, type PartKind, PITCHED_CLEFS, type PitchedClef, type RepeatChange, type TimeSignature } from "@studio/score-model";
import { computed, ref, useTemplateRef } from "vue";

import { actionName, actionTitle } from "../actionLabels";
import { type MarkGroup, marksOf } from "../marks";
import type { SelectedNow } from "../selected";
import { strings } from "../strings";
import MusicIcon from "./MusicIcon.vue";
import PanelSection from "./PanelSection.vue";
import TileButtons, { type Tile } from "./TileButtons.vue";

const props = defineProps<{
  platform: KeyPlatform;
  /** The kind of the part the cursor or the selection is in; null for several kinds, or no cursor. */
  kind: PartKind | null;
  /** The member may change the score here. */
  editable: boolean;
  selected: SelectedNow;
  /** The key of an action as this platform names it; null for one that has none. */
  keyOf: (action: EditorAction) => string | null;
  /** The phrase editor's: of what the bars of a score share, a phrase has the time signature only (docs/spec/phrases.md, section 1). */
  phrase?: boolean;
}>();
const emit = defineEmits<{
  run: [action: EditorAction];
  timeSig: [timeSig: TimeSignature];
  keySig: [keySig: KeySignature];
  /** Of the staff the cursor is on. */
  clef: [clef: PitchedClef];
  repeat: [change: RepeatChange];
  voltas: [passes: number[]];
  close: [];
}>();
const text = strings.palette;

const REPEAT_TIMES = [2, 3, 4] as const;
const VOLTAS: readonly (readonly number[])[] = [[1], [2], [3], [1, 2]];
const TIME_SIGS: readonly TimeSignature[] = (
  [
    [4, 4],
    [3, 4],
    [2, 4],
    [5, 4],
    [6, 4],
    [2, 2],
    [3, 8],
    [6, 8],
    [7, 8],
    [9, 8],
    [12, 8],
  ] as const
).map(([numerator, denominator]) => ({ numerator, denominator }));
const FIFTHS = Array.from({ length: 15 }, (_, index) => index - 7);
const MODES = keySigSchema.shape.mode.options;

type SectionId = keyof typeof text.sections;

/** What a tile shows that is no icon alone. */
type Face = { kind: "repeat"; times: number } | { kind: "volta"; passes: readonly number[] } | { kind: "time"; timeSig: TimeSignature } | { kind: "key"; keySig: KeySignature } | { kind: "octaveClef" };

interface PaletteTile extends Tile {
  face?: Face;
  /** More that finds it: what the score model calls it. */
  words: string;
  press(): void;
}

interface Section {
  id: SectionId;
  tiles: PaletteTile[];
  /** That it only puts these on, the rest being in the properties panel. */
  more?: true;
}

const mode = ref<KeySignature["mode"]>("major");
const query = ref("");
/** Folded away at first: what a score is given once, not note by note. */
const closed = ref<ReadonlySet<SectionId>>(new Set<SectionId>(["repeats", "timeSigs", "keySigs", "clefs"]));
/** Folded away in the results of a search, which start open. */
const closedInSearch = ref<ReadonlySet<SectionId>>(new Set());

/** The cursor is nowhere: there is no bar nor staff to put anything on. */
const nowhere = computed(() => props.selected.partId === null && props.selected.beats === null);

const marks = (...groups: MarkGroup[]): PaletteTile[] =>
  groups.flatMap((group) =>
    marksOf(group, props.selected).map(({ id, action, press, icon, pressed, off }) => ({
      id,
      label: actionName(action),
      title: actionTitle(action, props.keyOf(action)),
      icon,
      pressed,
      off: off || !props.editable,
      words: id,
      press: () => emit("run", press),
    })),
  );

/** A tile the page's own call is behind. */
const ofBars = (tile: Pick<PaletteTile, "id" | "label" | "words" | "press"> & Partial<PaletteTile>): PaletteTile => ({ title: tile.label, off: nowhere.value || !props.editable, ...tile });

/** A clef as its icon; the one an octave lower as the treble clef with the 8 under it, which has none of its own. */
const drawnClef = (clef: PitchedClef): Pick<PaletteTile, "icon" | "face"> => (clef === "treble-8vb" ? { face: { kind: "octaveClef" } } : { icon: `clef-${clef}` });

const sections = computed<Section[]>(() => [
  { id: "dynamics", tiles: marks("dynamics") },
  { id: "articulations", tiles: marks("articulations", "fermata") },
  { id: "lines", tiles: marks("lines") },
  { id: "graces", tiles: marks("graces") },
  // Ghost notes on drums have their key and the properties panel: this section is the strings' own.
  { id: "techniques", tiles: props.kind === "fretted" ? marks("techniques", "slideOuts", "slideIns", "bends", "harmonics", "strokes") : [] },
  {
    id: "repeats",
    more: true,
    tiles: props.phrase
      ? []
      : [
          ...REPEAT_TIMES.map((times) => ofBars({ id: `repeat-${times}`, label: text.repeat(times), words: `repeat x${times}`, face: { kind: "repeat", times }, press: () => emit("repeat", { times }) })),
          ...VOLTAS.map((passes) => ofBars({ id: `volta-${passes.join("-")}`, label: text.volta(passes), words: `volta ${passes.join(",")}`, face: { kind: "volta", passes }, press: () => emit("voltas", [...passes]) })),
        ],
  },
  {
    id: "timeSigs",
    more: true,
    tiles: TIME_SIGS.map((timeSig) =>
      ofBars({ id: `time-${timeSig.numerator}-${timeSig.denominator}`, label: text.timeSig(timeSig), words: "time signature", face: { kind: "time", timeSig }, press: () => emit("timeSig", { ...timeSig }) }),
    ),
  },
  {
    id: "keySigs",
    more: true,
    tiles: props.phrase
      ? []
      : FIFTHS.map((fifths) => {
          const keySig = { fifths, mode: mode.value };
          return ofBars({ id: `key-${fifths}`, label: strings.score.bars.keyName(keySig), words: `key ${mode.value} ${text.keyMarks(keySig)}`, face: { kind: "key", keySig }, press: () => emit("keySig", keySig) });
        }),
  },
  {
    id: "clefs",
    tiles: props.kind === "pitched" ? PITCHED_CLEFS.map((clef) => ofBars({ id: `clef-${clef}`, label: strings.score.parts.clefs[clef], words: `clef ${clef}`, ...drawnClef(clef), press: () => emit("clef", clef) })) : [],
  },
]);

/** As it is compared: `Bb` and `b♭` alike, `ＰＰ` typed with a full-width input method as `pp`. */
const plain = (words: string): string => words.normalize("NFKC").replaceAll("♭", "b").replaceAll("♯", "#").toLowerCase();
const terms = computed(() => plain(query.value).split(/\s+/).filter((term) => term !== ""));

/** The sections with something in them: of a search, what every word typed is in the name of, or of its section. */
const shown = computed(() =>
  sections.value
    .map((section) => {
      const about = text.sections[section.id];
      return { ...section, title: about, tiles: section.tiles.filter((tile) => terms.value.every((term) => plain(`${about} ${tile.label} ${tile.words}`).includes(term))) };
    })
    .filter(({ tiles }) => tiles.length > 0),
);

const folded = computed(() => (terms.value.length > 0 ? closedInSearch : closed).value);

function fold(id: SectionId, open: boolean): void {
  const which = terms.value.length > 0 ? closedInSearch : closed;
  if (which.value.has(id) === !open) return;
  const next = new Set(which.value);
  if (open) next.delete(id);
  else next.add(id);
  which.value = next;
}

function onQuery(value: string): void {
  query.value = value;
  closedInSearch.value = new Set();
}

function onKey(event: KeyboardEvent): void {
  const leaving = textEntryEffectOf(event, props.platform) === "cancelEntry";
  if (!leaving && pageEffectOf(event, props.platform) !== "palette") return;
  event.preventDefault();
  if (leaving && query.value !== "") onQuery("");
  else emit("close");
}

const root = useTemplateRef<HTMLElement>("root");
/** For the page, when the member asks for the palette with its key: the search has the keyboard. */
defineExpose({ focus: () => root.value?.querySelector<HTMLElement>("input")?.focus() });
</script>

<template>
  <aside ref="root" class="palette" data-palette :aria-label="text.title" @keydown="onKey">
    <header class="palette__header">
      <h2 class="palette__title">{{ text.title }}</h2>
      <AppButton variant="ghost" size="sm" data-close-palette @click="emit('close')">{{ text.close }}</AppButton>
    </header>
    <div class="palette__search">
      <AppTextField :model-value="query" type="search" name="palette-search" :label="text.search" @update:model-value="onQuery" />
      <p v-if="!editable" class="palette__note">{{ text.readOnly }}</p>
    </div>
    <PanelSection v-for="section in shown" :key="section.id" :title="section.title" :data-palette-section="section.id" :open="!folded.has(section.id)" @update:open="fold(section.id, $event)">
      <label v-if="section.id === 'keySigs'" class="native-label palette__mode">
        <span>{{ text.keyMode }}</span>
        <select v-model="mode" name="palette-mode">
          <option v-for="item in MODES" :key="item" :value="item">{{ strings.score.bars.keyModes[item] }}</option>
        </select>
      </label>
      <TileButtons :label="section.title" :tiles="section.tiles" @press="$event.press()">
        <template #default="{ tile }">
          <span v-if="tile.face?.kind === 'repeat'" class="palette__repeat" aria-hidden="true"><MusicIcon name="repeatEnd" />{{ text.repeatTimes(tile.face.times) }}</span>
          <span v-else-if="tile.face?.kind === 'volta'" class="palette__volta" aria-hidden="true">{{ tile.face.passes.join(",") }}.</span>
          <span v-else-if="tile.face?.kind === 'time'" class="palette__time" aria-hidden="true">
            <span>{{ tile.face.timeSig.numerator }}</span>
            <span>{{ tile.face.timeSig.denominator }}</span>
          </span>
          <span v-else-if="tile.face?.kind === 'key'" class="palette__key" aria-hidden="true">
            <span>{{ text.keyTonic(tile.face.keySig) }}</span>
            <span class="palette__key-marks">{{ text.keyMarks(tile.face.keySig) }}</span>
          </span>
          <span v-else-if="tile.face?.kind === 'octaveClef'" class="palette__octave-clef" aria-hidden="true"><MusicIcon name="clef-treble" />8</span>
          <MusicIcon v-else-if="tile.icon" :name="tile.icon" />
        </template>
      </TileButtons>
      <p v-if="section.more" class="palette__note">{{ text.more }}</p>
    </PanelSection>
    <p class="palette__note palette__none" role="status" data-palette-none>{{ shown.length === 0 ? text.noneFound(query) : "" }}</p>
  </aside>
</template>

<style scoped>
.palette {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  flex: none;
  width: 14rem;
  border-right: 1px solid var(--border);
  background: var(--bg-surface);
  overflow-y: auto;
}
.palette__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--space-3);
}
.palette__title {
  margin: 0;
  font-size: 1rem;
}
.palette__search {
  padding: 0 var(--space-3) var(--space-3);
}
.palette__mode {
  margin-bottom: var(--space-2);
}
.palette__note {
  margin: var(--space-2) 0 0;
  color: var(--text-muted);
  font-size: 0.75rem;
}
.palette__none:not(:empty) {
  padding-inline: var(--space-3);
}
/* The digits of a time signature one over the other, as the staff has them. */
.palette__time {
  display: grid;
  min-width: 1.5rem;
  font-size: 0.875rem;
  font-weight: 700;
  line-height: 0.9;
  text-align: center;
}
.palette__key {
  display: grid;
  justify-items: center;
  min-width: 2rem;
  padding-block: var(--space-1);
  font-size: 0.875rem;
  font-weight: 600;
}
.palette__key-marks {
  font-size: 0.75rem;
  font-weight: 400;
}
.palette__repeat {
  display: inline-flex;
  align-items: center;
  padding-inline: var(--space-1);
}
.palette__repeat,
.palette__volta {
  font-size: 0.75rem;
  font-weight: 600;
}
.palette__repeat > .music-icon {
  font-size: 1.25rem;
}
.palette__octave-clef {
  display: grid;
  justify-items: center;
  font-size: 0.625rem;
  font-weight: 700;
  line-height: 0.9;
}
.palette__octave-clef > .music-icon {
  font-size: 1.125rem;
}
/* The bracket over the bars of a volta, its number in the corner. */
.palette__volta {
  min-width: 1.5rem;
  margin-inline: var(--space-1);
  padding: 2px 0 0 3px;
  border: solid currentColor;
  border-width: 1px 0 0 1px;
  text-align: left;
}
</style>
