<script setup lang="ts">
// The dialog of a chord symbol and its diagram (docs/spec/commands.md, 5.5): its name, the ways to
// hold it a player would think of on this tuning, and the diagram, drawn by pressing its frets. A
// shape taken from the suggestions goes on with the name; one drawn by hand stays as it was drawn.
import MinusIcon from "@master/icons-vue/native/16/soft/minus";
import PlusIcon from "@master/icons-vue/native/16/soft/plus";
import { AppModal, AppTextField, Stack, useBehavior } from "@karyl-chan/ui";
import { stepper } from "@karyl-chan/ui/behaviors";
import { chordDiagram, type ChordDiagramJSON, chordShapes, type ChordSymbolJSON, DIAGRAM_FRETS, MAX_CHORD_NAME, normalChordName, parseChordName, pitchName } from "@studio/score-model";
import { computed, nextTick, ref, watch } from "vue";

import { barresOf, blankDraft, type ChordEditing, type DiagramDraft, draftOf, isBlank, LAST_FIRST_FRET, movedTo, PICTURE, PICTURE_HEIGHT, pictureWidth, pressedBarre, pressedFret, pressedHead } from "../chordDiagram";
import { useRovingFocus } from "../rovingFocus";
import { strings } from "../strings";
import ChordDiagram from "./ChordDiagram.vue";

/** The chord as it was when asked for; null while the dialog is closed. */
const props = defineProps<{ editing: ChordEditing | null }>();
/** The chord to put there, the one there to take away, or closed with nothing changed. */
const emit = defineEmits<{ save: [chord: ChordSymbolJSON]; remove: []; close: [] }>();
const text = strings.chordDialog;

const name = ref("");
/** Just opened: the name is selected as it gets the keyboard, and typing replaces it, as in the box K opens. */
let opened = false;
const nameError = ref("");
const tuning = ref<readonly number[]>([]);
const draft = ref<DiagramDraft>(blankDraft(0));
/** The diagram is the usual one of the name, and another name gives another: not one drawn by hand, nor taken away. */
const follows = ref(false);
/** Something was drawn by hand since the dialog opened, which no name gives back: a press beside the dialog leaves it open. */
const drawn = ref(false);

const shapesOf = (typed: string) => chordShapes(normalChordName(typed), tuning.value);
const shapes = computed(() => shapesOf(name.value));
const sameFrets = (a: readonly number[], b: readonly number[]) => a.join() === b.join();

/** The most usual shape of the name, or none. */
function takeUsual(): void {
  const usual = shapes.value[0];
  draft.value = usual === undefined ? blankDraft(tuning.value.length) : draftOf(usual);
}

watch(
  () => props.editing,
  (editing) => {
    if (editing === null) return;
    opened = true;
    drawn.value = false;
    const { chord } = editing;
    tuning.value = editing.tuning;
    name.value = chord?.name ?? "";
    nameError.value = "";
    // One for another number of strings is not shown on this part, and gives way to one that is.
    const shown = chord?.diagram?.frets.length === editing.tuning.length ? chord.diagram : undefined;
    follows.value = shown === undefined || shapes.value.some(({ frets }) => sameFrets(frets, shown.frets));
    if (shown === undefined) takeUsual();
    else draft.value = draftOf(shown);
  },
  { immediate: true },
);

function onNameFocus({ target }: FocusEvent): void {
  if (opened) (target as HTMLInputElement).select();
  opened = false;
}

function rename(typed: string): void {
  name.value = typed;
  const { length } = normalChordName(typed);
  nameError.value = length > MAX_CHORD_NAME ? text.nameTooLong(length) : "";
  if (follows.value) takeUsual();
}

/** Why there are no shapes to take. */
const noShapes = computed(() => {
  if (shapes.value.length > 0) return "";
  const written = normalChordName(name.value);
  if (written === "") return text.noName;
  return parseChordName(written) === null ? text.notUnderstood : text.noShapes;
});

function take(shape: ChordDiagramJSON): void {
  draft.value = draftOf(shape);
  follows.value = true;
  drawn.value = false;
}

function draw(now: DiagramDraft): void {
  draft.value = now;
  follows.value = false;
  drawn.value = true;
}

const neck = ref<HTMLElement>();
/** The button goes quiet as the diagram goes: the keyboard is given to the neck, where another is drawn. */
async function clear(): Promise<void> {
  draw(blankDraft(tuning.value.length));
  await nextTick();
  neck.value?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
}

// The shapes, and the frets, are each one stop of the Tab key -------------------------------------

const shapeKeys = useRovingFocus("");
const shapeId = ({ frets }: ChordDiagramJSON) => frets.join(" ");
const shapeStop = computed(() => (shapes.value.find((shape) => shapeKeys.tabIndexOf(shapeId(shape)) === 0) ?? shapes.value[0])?.frets.join(" "));

const neckKeys = useRovingFocus("", { grid: true });
/** The places of the strings in `frets`, as the picture has them: the lowest at the left. */
const across = computed(() => tuning.value.map((_, index) => index).reverse());
/** The rows of buttons over the picture: the one over the nut, then the frets shown. */
const ROWS = Array.from({ length: DIAGRAM_FRETS + 1 }, (_, row) => row);
const buttons = computed(() =>
  ROWS.flatMap((row) =>
    across.value.map((string) => {
      const now = draft.value.frets[string]!;
      const fret = draft.value.firstFret + row - 1;
      const id = `${string}:${row}`;
      return row === 0
        ? { id, label: text.head(string + 1, now), pressed: undefined, press: () => draw(pressedHead(draft.value, string)) }
        : { id, label: text.fret(string + 1, fret), pressed: now === fret, press: () => draw(pressedFret(draft.value, string, fret)) };
    }),
  ),
);
const neckStop = computed(() => (buttons.value.find(({ id }) => neckKeys.tabIndexOf(id) === 0) ?? buttons.value[0])?.id);

/** Where the buttons are over the picture, which has its own measures. */
const over = computed(() => {
  const width = pictureWidth(tuning.value.length);
  return {
    insetInlineStart: `${((PICTURE.gutter - PICTURE.string / 2) / width) * 100}%`,
    width: `${((tuning.value.length * PICTURE.string) / width) * 100}%`,
    height: `${((PICTURE_HEIGHT - PICTURE.foot) / PICTURE_HEIGHT) * 100}%`,
    gridTemplateColumns: `repeat(${tuning.value.length}, 1fr)`,
    gridTemplateRows: `${PICTURE.head}fr repeat(${DIAGRAM_FRETS}, ${PICTURE.fret}fr)`,
  };
});
/** The strings by name, "E A D G B E", under the picture. */
const stringNames = computed(() => across.value.map((string) => pitchName(tuning.value[string]!).replace(/-?\d+$/, "")));

// The first fret ---------------------------------------------------------------------------------

const firstFret = ref<HTMLElement>();
const steps = useBehavior(firstFret, (root: HTMLElement) => stepper(root));

function slide(event: Event): void {
  const to = (event.target as HTMLInputElement).valueAsNumber;
  if (Number.isInteger(to) && to >= 1 && to <= LAST_FIRST_FRET && to !== draft.value.firstFret) draw(movedTo(draft.value, to));
}
/** The field and its buttons as the diagram is: a shape was taken, or what was typed is no fret. */
function showFirstFret(): void {
  if (steps.value !== null && steps.value.value !== draft.value.firstFret) steps.value.value = draft.value.firstFret;
}
watch(() => draft.value.firstFret, showFirstFret, { flush: "post" });

const barres = computed(() => barresOf(draft.value.frets));

function save(): void {
  const given = normalChordName(name.value);
  if (given === "") nameError.value = text.nameMissing;
  if (nameError.value !== "") return;
  const diagram = chordDiagram(draft.value.frets, draft.value);
  emit("save", { name: given, ...(diagram !== null && { diagram }) });
}
</script>

<template>
  <AppModal :visible="editing !== null" :title="text.title" :close-label="text.close" :close-on-backdrop="!drawn" @close="emit('close')">
    <form id="chord-dialog-form" novalidate @submit.prevent="save">
      <Stack gap="md">
        <AppTextField :model-value="name" :label="text.name" name="chord" :placeholder="text.namePlaceholder" :error="nameError" autofocus required @focus="onNameFocus" @update:model-value="rename" />

        <section class="chord-dialog__part" :aria-label="text.shapes">
          <h3 class="heading heading-xs">{{ text.shapes }}</h3>
          <div class="chord-dialog__suggested">
            <p class="quiet" role="status" data-no-shapes>{{ noShapes }}</p>
            <!-- Out of the order of Tab: Firefox has what scrolls in it, a stop before that of the shapes. -->
            <div v-if="shapes.length > 0" class="scroll-area scroll-area-inline chord-dialog__shapes" role="toolbar" tabindex="-1" :aria-label="text.shapes" @focusin="shapeKeys.onFocusin" @keydown="shapeKeys.onKeydown">
              <button
                v-for="shape in shapes"
                :key="shapeId(shape)"
                type="button"
                class="chord-dialog__shape"
                data-shape
                :data-roving="shapeId(shape)"
                :tabindex="shapeId(shape) === shapeStop ? 0 : -1"
                :aria-pressed="sameFrets(shape.frets, draft.frets)"
                @click="take(shape)"
              >
                <ChordDiagram :diagram="shape" />
              </button>
            </div>
          </div>
        </section>

        <section class="chord-dialog__part" :aria-label="text.neck">
          <h3 class="heading heading-xs">{{ text.neck }}</h3>
          <p id="chord-dialog-neck-help" class="quiet">{{ text.neckHelp }}</p>
          <div class="chord-dialog__drawing">
            <div class="chord-dialog__neck" :style="{ '--strings': tuning.length }">
              <div class="chord-dialog__picture">
                <ChordDiagram aria-hidden="true" :diagram="draft" />
                <div ref="neck" class="chord-dialog__frets" role="toolbar" :aria-label="text.neck" aria-describedby="chord-dialog-neck-help" :style="over" @focusin="neckKeys.onFocusin" @keydown="neckKeys.onKeydown">
                  <button
                    v-for="button in buttons"
                    :key="button.id"
                    type="button"
                    class="chord-dialog__fret"
                    :data-fret="button.id"
                    :data-roving="button.id"
                    :tabindex="button.id === neckStop ? 0 : -1"
                    :aria-label="button.label"
                    :aria-pressed="button.pressed"
                    @click="button.press()"
                  ></button>
                </div>
              </div>
              <div class="chord-dialog__strings" aria-hidden="true" :style="{ gridTemplateColumns: over.gridTemplateColumns, width: over.width }">
                <span v-for="(string, index) in stringNames" :key="index">{{ string }}</span>
              </div>
            </div>
            <div class="chord-dialog__tools">
              <div class="chord-dialog__first">
                <span aria-hidden="true">{{ text.firstFret }}</span>
                <div ref="firstFret" class="input-group stepper">
                  <button type="button" class="btn btn-square" value="-1" tabindex="-1" :aria-label="text.firstFretDown" :title="text.firstFretDown"><MinusIcon class="icon" aria-hidden="true" /></button>
                  <input class="input-group-field stepper-field" type="number" name="firstFret" min="1" :max="LAST_FIRST_FRET" :value="draft.firstFret" :aria-label="text.firstFret" @input="slide" @change="showFirstFret" />
                  <button type="button" class="btn btn-square" value="1" tabindex="-1" :aria-label="text.firstFretUp" :title="text.firstFretUp"><PlusIcon class="icon" aria-hidden="true" /></button>
                </div>
              </div>
              <label v-for="{ fret } in barres" :key="fret" class="check"><input type="checkbox" class="checkbox" :data-barre-at="fret" :checked="draft.barres.includes(fret)" @change="draw(pressedBarre(draft, fret))" />{{ text.barre(fret) }}</label>
              <button type="button" class="btn btn-quiet btn-sm btn-hang-start" data-clear-diagram :disabled="isBlank(draft)" @click="clear">{{ text.clear }}</button>
            </div>
          </div>
        </section>
      </Stack>
    </form>
    <template #footer>
      <button v-if="editing?.chord" type="button" class="btn btn-danger chord-dialog__remove" data-remove-chord @click="emit('remove')">{{ text.remove }}</button>
      <button type="button" class="btn" @click="emit('close')">{{ text.cancel }}</button>
      <button type="submit" form="chord-dialog-form" class="btn btn-primary">{{ text.save }}</button>
    </template>
  </AppModal>
</template>

<style scoped>
.chord-dialog__part {
  display: grid;
  gap: var(--spacing-xs);
  min-width: 0;
}
/* As high with a line of words as with the shapes: the neck stays where it is while the name is typed. */
.chord-dialog__suggested {
  min-width: 0;
  min-height: 5rem;
}

.chord-dialog__shapes {
  display: flex;
  gap: var(--spacing-3xs);
  /* The ring of the one with the keyboard is outside it. */
  padding: var(--spacing-3xs);
}
.chord-dialog__shape {
  flex: none;
  padding: var(--spacing-2xs) 0;
  border: 1px solid var(--color-line-divider);
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--color-text-strong);
  cursor: pointer;
}
.chord-dialog__shape[aria-pressed="true"] {
  border-color: var(--color-surface-inverse);
  background: var(--color-surface-inverse);
  color: var(--color-text-inverse);
}
@media (hover: hover) {
  .chord-dialog__shape:not([aria-pressed="true"]):hover {
    background: var(--color-surface-inset);
  }
}

/* The neck, and what is set for all of it beside it, or under it where there is no room. */
.chord-dialog__drawing {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--spacing-sm);
}

/* A fret is as large as a finger on a touch screen; the picture never wider than the dialog. */
.chord-dialog__neck {
  --string-gap: 2rem;
  /* The gutters at both sides are as wide as three strings are apart (`PICTURE`). */
  --chord-diagram-width: calc((var(--strings) + 2) * var(--string-gap));
  width: min(100%, var(--chord-diagram-width));
  color: var(--color-text-strong);
}
@media (pointer: coarse) {
  .chord-dialog__neck {
    --string-gap: 2.75rem;
  }
}
.chord-dialog__picture {
  position: relative;
}
.chord-dialog__picture > svg {
  width: 100%;
}
.chord-dialog__frets {
  position: absolute;
  inset-block-start: 0;
  display: grid;
}
.chord-dialog__fret {
  position: relative;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius-control-sm);
  background: transparent;
  cursor: pointer;
  touch-action: manipulation;
}
@media (hover: hover) {
  .chord-dialog__fret:hover {
    background: color-mix(in oklab, currentColor 10%, transparent);
  }
}
.chord-dialog__fret:focus-visible,
.chord-dialog__shape:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 1px;
}
.chord-dialog__strings {
  display: grid;
  margin-inline: auto;
  color: var(--color-text-muted);
  font-size: var(--font-size-meta);
  text-align: center;
}

.chord-dialog__tools {
  display: flex;
  flex: 1 1 6rem;
  flex-wrap: wrap;
  align-content: flex-start;
  align-items: center;
  gap: var(--spacing-sm) var(--spacing-md);
}
.chord-dialog__first {
  display: grid;
  gap: var(--spacing-3xs);
  color: var(--color-text-muted);
  font-size: var(--font-size-secondary);
}
/* The one that takes the chord away stands apart from those that close the dialog. */
.chord-dialog__remove {
  margin-inline-end: auto;
}

@media (forced-colors: active) {
  .chord-dialog__shape[aria-pressed="true"] {
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
    forced-color-adjust: none;
  }
}
</style>
