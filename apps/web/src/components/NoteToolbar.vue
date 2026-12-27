<script setup lang="ts">
// The note toolbar over the score (docs/spec/views.md, 3.2): input mode, the
// length of a note, its dots, rest, tie, accidental and tuplet, the voice, undo and redo. In input
// mode it shows what the next note gets, else what is selected. A button does what its key does:
// it only tells the action, which the page hands to `EditorSession.run`.
// Every button is always there, one that has no use now only greyed out and saying why, so that
// none moves under the pointer as the cursor goes from one part to another. It is a toolbar of the
// ARIA pattern: one stop of the Tab key, the arrow keys go from button to button.
import { usePopover } from "@karyl-chan/ui";
import type { EditorAction, InputState } from "@studio/score-editor";
import { type Accidental, NOTE_VALUES, type PartKind } from "@studio/score-model";
import { computed, nextTick, ref, shallowRef, useId, watch } from "vue";

import { actionName, actionTitle } from "../actionLabels";
import { Icon } from "../icons";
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
  /** What is drawn on it: of musicIcons.ts, or of icons.ts. */
  glyph: MusicIconName | `material-symbols:${string}`;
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

/** A tool that changes the score, with what else must hold for it. */
function changing(tool: Omit<Tool, "off" | "why">, usable = true, why?: string): Tool {
  if (!props.editable) return { ...tool, off: true, why: text.why.readOnly };
  return { ...tool, off: !usable, why: usable ? undefined : why };
}

const groups = computed<{ id: Exclude<keyof typeof text.groups, "tuplet">; tools: Tool[] }[]>(() => [
  {
    id: "mode",
    tools: [changing({ id: "input", action: { effect: "input" }, glyph: "material-symbols:edit-rounded", pressed: inputting.value })],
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
      changing({ id: "tie", action: { effect: "tie" }, glyph: "tie", pressed: tied.value }, props.kind !== "percussion", text.why.noTie),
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
    id: "history",
    tools: [
      changing({ id: "undo", action: { effect: "undo" }, glyph: "material-symbols:undo-rounded" }, props.canUndo),
      changing({ id: "redo", action: { effect: "redo" }, glyph: "material-symbols:redo-rounded" }, props.canRedo),
    ],
  },
]);

const titled = (title: string, why: string | undefined) => (why === undefined ? title : text.unavailable(title, why));

function press(tool: Tool): void {
  if (!tool.off) emit("run", tool.action);
}

// The menu of the tuplets ------------------------------------------------------------------------

const menuId = useId();
const trigger = shallowRef<HTMLButtonElement | null>(null);
/** A `ref` inside a `v-for` would be a list. */
const setTrigger = (element: unknown) => void (trigger.value = element as HTMLButtonElement | null);
const menu = ref<HTMLElement>();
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

const {
  isVisible: menuOpen,
  show,
  hide,
} = usePopover(trigger, menu, {
  trigger: "manual",
  placement: "bottom-start",
  offset: [0, 4],
  teleportTo: "body",
  strategy: "fixed",
  zIndex: 1600,
  transition: false,
  // Closed with the focus in it, by Esc or a choice: back to its button, not lost with the menu,
  // and on from there when it was opened with the pointer.
  onHide: () => {
    if (!menu.value?.contains(document.activeElement)) return;
    trigger.value?.focus();
    if (openedByPointer) emit("leave");
  },
});

/** Opened by a key, the menu takes the focus; by the pointer too, where the arrow keys then work. */
function openMenu(byPointer: boolean): void {
  if (!props.editable) return;
  openedByPointer = byPointer;
  show();
  void nextTick(() => menuItems()[0]?.focus());
}

const menuItems = (): HTMLElement[] => [...(menu.value?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];

function onMenuKey(event: KeyboardEvent): void {
  if (event.key === "Tab") {
    // On to what comes after the menu's button, where the browser takes the focus from here: not from the score.
    openedByPointer = false;
    hide();
    return;
  }
  const items = menuItems();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at <= 0 ? items.length - 1 : at - 1, Home: 0, End: items.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  items[to % items.length]?.focus();
}

function choose(item: { action: EditorAction; off: boolean }): void {
  if (item.off) return;
  hide();
  emit("run", item.action);
}

watch(
  () => props.editable,
  (editable) => {
    if (!editable) hide();
  },
);

// The keys ---------------------------------------------------------------------------------------

const { tabIndexOf, onFocusin, onKeydown } = useRovingFocus("input");

function onTriggerKey(event: KeyboardEvent): void {
  if (event.key !== "ArrowDown") return;
  event.preventDefault();
  openMenu(false);
}
</script>

<template>
  <div class="note-toolbar" role="toolbar" data-note-toolbar :aria-label="text.label" @focusin="onFocusin" @keydown="onKeydown">
    <div class="note-toolbar__groups">
      <template v-for="group in groups" :key="group.id">
        <div v-if="group.id === 'voices'" class="note-toolbar__group" role="group" :aria-label="text.groups.tuplet">
          <button
            :ref="setTrigger"
            type="button"
            class="note-toolbar__button note-toolbar__button--menu"
            data-roving="tuplets"
            :tabindex="tabIndexOf('tuplets')"
            :aria-label="text.tuplets"
            :title="tupletTitle"
            :aria-disabled="!editable || undefined"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            :aria-controls="menuId"
            @click="menuOpen ? hide() : openMenu($event.detail > 0)"
            @keydown="onTriggerKey"
          >
            <MusicIcon name="tuplet" />
            <Icon class="note-toolbar__more" icon="material-symbols:expand-more-rounded" aria-hidden="true" />
          </button>
        </div>
        <div class="note-toolbar__group" role="group" :aria-label="text.groups[group.id]">
          <button
            v-for="tool in group.tools"
            :key="tool.id"
            type="button"
            class="note-toolbar__button"
            :data-roving="tool.id"
            :tabindex="tabIndexOf(tool.id)"
            :aria-label="actionName(tool.action)"
            :title="titled(actionTitle(tool.action, keyOf(tool.action)), tool.why)"
            :aria-pressed="tool.pressed"
            :aria-disabled="tool.off || undefined"
            @click="press(tool)"
          >
            <Icon v-if="tool.glyph.startsWith('material-symbols:')" :icon="tool.glyph" aria-hidden="true" />
            <MusicIcon v-else :name="tool.glyph as MusicIconName" />
          </button>
        </div>
      </template>
    </div>
    <!-- While open it is at the end of the page (`usePopover`): no scroller or panel cuts it off. -->
    <div :id="menuId" ref="menu" class="note-toolbar__menu" role="menu" data-tuplet-menu :aria-label="text.tuplets" @keydown="onMenuKey">
      <button
        v-for="item in tuplets"
        :key="item.id"
        type="button"
        role="menuitem"
        class="note-toolbar__item"
        :data-tuplet="item.id"
        tabindex="-1"
        :aria-disabled="item.off || undefined"
        :title="item.why"
        @click="choose(item)"
      >
        <span class="note-toolbar__mark" aria-hidden="true">{{ item.mark }}</span>
        <span>{{ actionName(item.action) }}</span>
        <kbd v-if="keyOf(item.action) !== null" class="note-toolbar__key">{{ keyOf(item.action) }}</kbd>
      </button>
    </div>
  </div>
</template>

<style scoped>
.note-toolbar {
  padding: var(--space-1) var(--space-5);
  border-bottom: 1px solid var(--border);
  background: var(--bg-surface);
}
/* One row where there is room (some 52rem), else as many as it takes, a group never split. The
   hairlines between the groups lie on the groups' left edge, one pixel out of this box: the one of
   the first group of each row is cut off. */
.note-toolbar__groups {
  display: flex;
  flex-wrap: wrap;
  row-gap: var(--space-1);
  overflow-x: clip;
}
.note-toolbar__group {
  display: flex;
  gap: 1px;
  margin-left: -1px;
  padding-inline: var(--space-2);
  border-left: 1px solid var(--border-strong);
}
.note-toolbar__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2rem;
  min-height: 2rem;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text);
  /* The size of the icon, which is one em. */
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
}
.note-toolbar__button--menu {
  padding-inline: var(--space-1) 0;
}
.note-toolbar__more {
  font-size: 1rem;
}
.note-toolbar__button[aria-pressed="true"] {
  border-color: var(--accent);
  background: var(--accent-bg);
  color: var(--accent-text-strong);
}
/* Some of what is selected has it, some has not. */
.note-toolbar__button[aria-pressed="mixed"] {
  border-color: var(--accent);
  border-style: dashed;
}
.note-toolbar__button[aria-expanded="true"] {
  border-color: var(--border-strong);
  background: var(--bg-surface-2);
}
.note-toolbar__button[aria-disabled="true"],
.note-toolbar__item[aria-disabled="true"] {
  opacity: 0.4;
  cursor: default;
}
.note-toolbar__button:focus-visible,
.note-toolbar__item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
@media (hover: hover) {
  .note-toolbar__button:not([aria-disabled="true"]):not([aria-pressed="true"]):hover,
  .note-toolbar__item:not([aria-disabled="true"]):hover {
    background: var(--bg-surface-2);
  }
}
@media (pointer: coarse) {
  .note-toolbar__button {
    min-width: 2.75rem;
    min-height: 2.75rem;
  }
}
.note-toolbar__menu {
  box-sizing: border-box;
  min-width: 11rem;
  padding: var(--space-1);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-base);
  background: var(--bg-surface);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
}
.note-toolbar__item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: 2rem;
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 0.875rem;
  text-align: left;
  cursor: pointer;
}
/* The number over the bracket of a tuplet, as the score writes it. */
.note-toolbar__mark {
  width: 1rem;
  color: var(--text-strong);
  font-weight: 700;
  font-style: italic;
  text-align: center;
}
.note-toolbar__key {
  margin-left: auto;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.75rem;
}
@media (forced-colors: active) {
  .note-toolbar__button {
    border-color: ButtonFace;
  }
  .note-toolbar__button[aria-pressed="true"] {
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
    forced-color-adjust: none;
  }
  .note-toolbar__button[aria-pressed="mixed"] {
    border-color: Highlight;
  }
  .note-toolbar__button[aria-disabled="true"],
  .note-toolbar__item[aria-disabled="true"] {
    color: GrayText;
    opacity: 1;
  }
}
</style>
