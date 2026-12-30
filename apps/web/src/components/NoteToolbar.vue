<script setup lang="ts">
// The note toolbar over the score (docs/spec/views.md, 3.2): input mode, the
// length of a note, its dots, rest, tie, accidental and tuplet, the voice, the chord symbol, the lyric
// and the text of a beat, undo and redo. In input
// mode it shows what the next note gets, else what is selected. A button does what its key does:
// it only tells the action, which the page hands to `EditorSession.run`.
// Every button is always there, one that has no use now only greyed out and saying why, so that
// none moves under the pointer as the cursor goes from one part to another. It is a toolbar of the
// ARIA pattern: one stop of the Tab key, the arrow keys go from button to button.
import ChevronDownIcon from "@master/icons-vue/native/16/soft/chevron-down";
import PencilIcon from "@master/icons-vue/native/16/soft/pencil";
import RedoIcon from "@master/icons-vue/native/16/soft/redo";
import UndoIcon from "@master/icons-vue/native/16/soft/undo";
import { AppMenu } from "@karyl-chan/ui";
import type { EditorAction, InputState } from "@studio/score-editor";
import { type Accidental, NOTE_VALUES, type PartKind, takesWords } from "@studio/score-model";
import { type Component, computed, shallowRef } from "vue";

import { actionName, actionTitle } from "../actionLabels";
import type { MusicIconName } from "../musicIcons";
import { useRovingFocus } from "../rovingFocus";
import type { SelectedNow } from "../selected";
import { strings } from "../strings";
import MusicIcon from "./MusicIcon.vue";

const props = defineProps<{
  input: InputState;
  /** The kind of the part the cursor or the selection is in; null for several kinds, or no cursor. */
  kind: PartKind | null;
  /** The member may change the score here. */
  editable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** The voice the cursor is in. */
  voice: 0 | 1;
  /** The key of an action as this platform names it; null for one that has none. */
  keyOf: (action: EditorAction) => string | null;
  selected: SelectedNow;
}>();
const emit = defineEmits<{
  run: [action: EditorAction];
  /** The tuplet menu, opened with the pointer, closed with the keyboard in it: on to the score, as after any press here. */
  leave: [];
}>();
const text = strings.noteToolbar;

/** The durations from the shortest, in the order of their keys 1 to 7. */
const VALUES = [...NOTE_VALUES].reverse();
const ACCIDENTALS: readonly Accidental[] = ["sharp", "flat", "natural"];
/** What the tuplet menu offers: so many notes in the time of the duration chosen. */
const TUPLETS = [2, 3, 4, 5, 6, 7, 8, 9] as const;

interface Tool {
  id: string;
  action: EditorAction;
  /** What is drawn on it: of musicIcons.ts, or an icon of the interface. */
  glyph: MusicIconName | Component;
  /** For a button that stays on or off; undefined for one that only does something. */
  pressed?: boolean | "mixed" | undefined;
  /** It cannot be used now. */
  off: boolean;
  /** Why not, where the greyed button does not say it by itself. */
  why?: string | undefined;
}

const inputting = computed(() => props.input.mode === "input");
/** The length shown: of the next note, or what the beats selected have in common. */
const shown = computed(() => (inputting.value || props.selected.beats === null ? props.input : props.selected.beats));

/** Of the notes selected; in input mode the key ties a new note on instead, which is nothing that stays on. */
const tied = computed(() => (inputting.value ? undefined : props.selected.tied));

/** Drums have neither chord symbols nor lyrics. */
const worded = computed(() => props.kind === null || takesWords(props.kind));

/** A tool that changes the score, with what else must hold for it. */
function changing(tool: Omit<Tool, "off" | "why">, usable = true, why?: string): Tool {
  if (!props.editable) return { ...tool, off: true, why: text.why.readOnly };
  return { ...tool, off: !usable, why: usable ? undefined : why };
}

const groups = computed<{ id: Exclude<keyof typeof text.groups, "tuplet">; tools: Tool[] }[]>(() => [
  {
    id: "mode",
    tools: [changing({ id: "input", action: { effect: "input" }, glyph: PencilIcon, pressed: inputting.value })],
  },
  {
    id: "durations",
    tools: VALUES.map((value) => changing({ id: `duration-${value}`, action: { effect: "duration", value }, glyph: `note-${value}`, pressed: shown.value.value === value })),
  },
  {
    id: "rhythm",
    tools: [
      changing({ id: "dot", action: { effect: "dots", dots: 1 }, glyph: "dot", pressed: shown.value.dots === 1 }),
      changing({ id: "double-dot", action: { effect: "dots", dots: 2 }, glyph: "doubleDot", pressed: shown.value.dots === 2 }),
      changing({ id: "rest", action: { effect: "rest" }, glyph: "rest" }),
      changing({ id: "tie", action: { effect: "tie" }, glyph: "tie", pressed: tied.value }),
    ],
  },
  {
    id: "accidentals",
    tools: ACCIDENTALS.map((accidental) =>
      changing(
        // Waiting for the next note in input mode; else done to the notes selected at once.
        { id: accidental, action: { effect: "accidental", accidental }, glyph: `accidental-${accidental}`, pressed: inputting.value ? props.input.accidental === accidental : undefined },
        props.kind === null || props.kind === "pitched",
        text.why.pitchedOnly,
      ),
    ),
  },
  {
    id: "voices",
    // Going to another voice changes nothing in the score: the read-only edit view may.
    tools: ([0, 1] as const).map((voice) => {
      const off = voice === 1 && props.kind === "fretted";
      return { id: `voice-${voice + 1}`, action: { effect: "voice", voice }, glyph: voice === 0 ? "voice-1" : "voice-2", pressed: props.voice === voice, off, why: off ? text.why.oneVoice : undefined };
    }),
  },
  {
    // Each opens a box at the beat, in either mode.
    id: "texts",
    tools: [
      changing({ id: "chord", action: { effect: "chord" }, glyph: "chord" }, worded.value, text.why.noWords),
      changing({ id: "lyrics", action: { effect: "lyrics" }, glyph: "lyrics" }, worded.value, text.why.noWords),
      changing({ id: "text", action: { effect: "text" }, glyph: "text" }),
    ],
  },
  {
    id: "history",
    tools: [
      changing({ id: "undo", action: { effect: "undo" }, glyph: UndoIcon }, props.canUndo),
      changing({ id: "redo", action: { effect: "redo" }, glyph: RedoIcon }, props.canRedo),
    ],
  },
]);

const titled = (title: string, why: string | undefined) => (why === undefined ? title : text.unavailable(title, why));

function press(tool: Tool): void {
  if (!tool.off) emit("run", tool.action);
}

// The menu of the tuplets ------------------------------------------------------------------------

const trigger = shallowRef<HTMLButtonElement | null>(null);
/** A `ref` inside a `v-for` would be a list. */
const setTrigger = (element: unknown) => void (trigger.value = element as HTMLButtonElement | null);
let openedByPointer = false;
const tupletTitle = computed(() => titled(text.tuplets, props.editable ? undefined : text.why.readOnly));

const tuplets = computed(() => [
  ...TUPLETS.map((actual) => ({ id: String(actual), mark: String(actual), action: { effect: "tuplet", actual } satisfies EditorAction, off: false, why: undefined })),
  {
    id: "none",
    mark: "",
    action: { effect: "removeTuplet" } satisfies EditorAction,
    off: props.selected.beats?.tuplet === undefined,
    why: props.selected.beats?.tuplet === undefined ? text.why.noTuplet : undefined,
  },
]);

function onTrigger(event: MouseEvent): void {
  // The menu opens on what gets past its button.
  if (!props.editable) event.stopPropagation();
  openedByPointer = event.detail > 0;
}

/** Tab goes on to what comes after the menu's button: not to the score. */
function onMenuKey(event: KeyboardEvent): void {
  if (event.key === "Tab") openedByPointer = false;
}

/** Closed with the focus in it, by Esc or a choice, its button has the focus: on from there when it was opened with the pointer. */
function onMenuToggle(event: Event): void {
  if ((event as ToggleEvent).newState === "closed" && openedByPointer && document.activeElement === trigger.value) emit("leave");
}

function choose(item: { action: EditorAction; off: boolean }): void {
  if (!item.off && props.editable) emit("run", item.action);
}

// The keys ---------------------------------------------------------------------------------------

const { tabIndexOf, onFocusin, onKeydown } = useRovingFocus("input");

function onTriggerKey(event: KeyboardEvent, toggle: () => void): void {
  if (event.key !== "ArrowDown" || !props.editable) return;
  event.preventDefault();
  openedByPointer = false;
  toggle();
}
</script>

<template>
  <div class="note-toolbar" role="toolbar" data-note-toolbar :aria-label="text.label" @focusin="onFocusin" @keydown="onKeydown">
    <div class="note-toolbar__groups">
      <template v-for="group in groups" :key="group.id">
        <div v-if="group.id === 'voices'" class="note-toolbar__group" role="group" :aria-label="text.groups.tuplet">
          <!-- Made anew, so closed, when the score becomes read-only or not. -->
          <AppMenu :key="String(editable)" placement="bottom-start" :drawer-title="text.tuplets" data-tuplet-menu :aria-label="text.tuplets" @keydown="onMenuKey" @toggle="onMenuToggle">
            <template #trigger="{ toggle }">
              <button
                :ref="setTrigger"
                type="button"
                class="tool note-toolbar__menu"
                data-roving="tuplets"
                :tabindex="tabIndexOf('tuplets')"
                :aria-label="text.tuplets"
                :title="tupletTitle"
                :aria-disabled="!editable || undefined"
                aria-haspopup="menu"
                @click="onTrigger"
                @keydown="onTriggerKey($event, toggle)"
              >
                <MusicIcon name="tuplet" />
                <ChevronDownIcon class="icon" aria-hidden="true" />
              </button>
            </template>
            <button v-for="item in tuplets" :key="item.id" type="button" role="menuitem" class="menu-item" :data-tuplet="item.id" :aria-disabled="item.off || undefined" :title="item.why" @click="choose(item)">
              <span class="note-toolbar__mark" aria-hidden="true">{{ item.mark }}</span>
              <span>{{ actionName(item.action) }}</span>
              <kbd v-if="keyOf(item.action) !== null" class="menu-shortcut">{{ keyOf(item.action) }}</kbd>
            </button>
          </AppMenu>
        </div>
        <div class="note-toolbar__group" role="group" :aria-label="text.groups[group.id]">
          <button
            v-for="tool in group.tools"
            :key="tool.id"
            type="button"
            class="tool"
            :data-roving="tool.id"
            :tabindex="tabIndexOf(tool.id)"
            :aria-label="actionName(tool.action)"
            :title="titled(actionTitle(tool.action, keyOf(tool.action)), tool.why)"
            :aria-pressed="tool.pressed"
            :aria-disabled="tool.off || undefined"
            @click="press(tool)"
          >
            <MusicIcon v-if="typeof tool.glyph === 'string'" :name="tool.glyph" />
            <component :is="tool.glyph" v-else class="icon" aria-hidden="true" />
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.note-toolbar {
  padding: var(--spacing-2xs) var(--spacing-lg);
  border-bottom: 1px solid var(--color-line-divider);
  background: var(--color-surface-raised);
}
/* One row where there is room (some 58rem), else as many as it takes, a group never split. The
   hairlines between the groups lie on the groups' left edge, one pixel out of this box: the one of
   the first group of each row is cut off. */
.note-toolbar__groups {
  display: flex;
  flex-wrap: wrap;
  row-gap: var(--spacing-3xs);
  margin-inline: calc(-1 * var(--spacing-xs));
  overflow-x: clip;
}
.note-toolbar__group {
  display: flex;
  gap: 2px;
  margin-left: -1px;
  padding-inline: var(--spacing-xs);
  border-left: 1px solid var(--color-line-divider);
}
.note-toolbar__menu {
  gap: 2px;
  padding-inline: var(--spacing-3xs);
}
/* The number over the bracket of a tuplet, as the score writes it. */
.note-toolbar__mark {
  width: 1rem;
  font-weight: 700;
  font-style: italic;
  text-align: center;
}
</style>
