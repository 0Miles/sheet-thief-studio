<script setup lang="ts">
// The phrase editor itself (docs/spec/phrases.md, section 5), shared by the phrase's page
// (PhraseView) and the review page of a recognition (RecognitionView, section 7): a fragment
// typed and played as a score is. It becomes a score of one part, every id made anew, in a
// document of this component alone, not co-edited: the EditorSession types in it with the keys, the
// mouse, the note toolbar, the panels and the drum pads of the editable view (docs/spec/views.md,
// 2.1 and 3.2), the same projection draws and plays it, at 120 (a phrase has no tempo). Undo is the
// page's, gone after a reload. Every change is told as the whole fragment (`change`); what becomes
// of it, saving it or not, is the page's.
// Not `editable` (a device that cannot be typed on, `canType`), the fragment is only drawn and
// played: no key nor click changes it, and it has no toolbar, panel nor pads to change it with.
// The page puts its own things in the slots: `lead` and `trail` in the toolbar, `banners` under
// it, `aside` beside the phrase, and the default slot after everything (its dialogs).
import { createEditorSession, type EditorSession } from "@studio/score-editor";
import {
  type BarsFragment,
  cursorAt,
  docToJson,
  fragmentToScore,
  jsonToDoc,
  MAX_BEAT_TEXT,
  MAX_LYRIC,
  observeScore,
  type PartKind,
  type PitchedClef,
  readScore,
  type ScoreChange,
  type ScoreJSON,
  scoreToFragment,
} from "@studio/score-model";
import { createAlphaTabEngine, type Rect, type ScoreEngine } from "@studio/score-render";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import * as Y from "yjs";

import { barPanelOf } from "../barPanel";
import { listenToClipboard } from "../clipboard";
import { keyPlatform } from "../device";
import { drawFailure } from "../drawFailure";
import { drawnScore } from "../drawnScore";
import { useEditorOverlay } from "../editorOverlay";
import { useEditorPanels } from "../editorPanels";
import { pageKeys, useEditorState, useToolFocus } from "../editorState";
import { STRUCTURE_STROKE } from "../overlay";
import { hasOwnKeys } from "../ownKeys";
import { afterPopup } from "../popups";
import { useNotice } from "../sayAnew";
import { followTheme, scoreFontOf } from "../scoreColors";
import { useScorePlayback } from "../scorePlayback";
import { useScorePointer } from "../scorePointer";
import { type SoundUpdates, soundUpdates } from "../sound";
import { strings } from "../strings";
import { exposeForTests } from "../testHook";
import ChordDialog from "./ChordDialog.vue";
import ChordEntry from "./ChordEntry.vue";
import DrawFailed from "./DrawFailed.vue";
import DrumPads from "./DrumPads.vue";
import InlineTextEntry from "./InlineTextEntry.vue";
import LyricEntry from "./LyricEntry.vue";
import LyricsDialog from "./LyricsDialog.vue";
import NoteToolbar from "./NoteToolbar.vue";
import PalettePanel from "./PalettePanel.vue";
import PartPanel from "./PartPanel.vue";
import PlayerControls from "./PlayerControls.vue";
import PropertiesPanel from "./PropertiesPanel.vue";
import ScoreCursor from "./ScoreCursor.vue";
import { fontDirectory, soundFontUrl } from "../served";

const props = defineProps<{
  /** What the editor opens; null until the page has it. */
  fragment: BarsFragment | null;
  /** Typed on; else only drawn and played. */
  editable: boolean;
  /** What a device that cannot be typed on is told. */
  desktopOnly: string;
  /** How wide what the page puts in `aside` is, in CSS pixels: the panels open by themselves only on a window with room for both. */
  asideWidth?: number;
}>();
const emit = defineEmits<{ change: [fragment: BarsFragment] }>();
const text = strings.phraseEditor;
/** The phrase editor adds no part, of any kind (one object: the panel is not redrawn for a new one each time). */
const NO_PART_ADDED: Record<PartKind, boolean> = { fretted: false, percussion: false, pitched: false };

/** The fragment is in the editor: the toolbar shows what plays and changes it. */
const started = ref(false);
/**
 * The phrase is drawn: e2e tests wait for `data-ready` (docs/spec/testing.md, section 2). Not
 * while its renderer starts over (a retry); drawn again, the phrase is back where it was scrolled to.
 */
const { ready, watch: watchDrawn } = drawnScore({
  end: () => end.value,
  focus: () => focus(),
  scrollTop: () => scroller.value?.scrollTop ?? null,
  scrollTo: (top) => scrollTo(top),
  place: () => updateOverlay(),
});
/** Whether the fragment could not be drawn (`drawFailure`). */
const { failed: drawFailed, watch: watchDrawing, retry: retryDrawing } = drawFailure();
/** A notice for the member above the phrase (a key that did nothing); null when there is none. */
const { notice, say } = useNotice();
const host = ref<HTMLElement>();
const scroller = ref<HTMLElement>();
/** Under the phrase, the +bar button: shown of a phrase drawn. */
const end = ref<HTMLElement>();
const score = shallowRef<ScoreJSON | null>(null);
const reserved = shallowRef<Rect[]>([]);
/** What the session tells, and what the toolbar, the panels and the keys do with it. */
const { presence, target, mark, input, inputting, canUndo, canRedo, voice, selected, cursorKind, keyOf, follow, run, press, paletteEvents, propertiesEvents, wordDialogs } = useEditorState({
  session: () => session,
  score,
  platform: keyPlatform(),
  tell: say,
});
const { chordEditing, lyricsPlacing, lyricsDraft, lyricsVerse } = wordDialogs;
/** A press in the note toolbar, on the drum pads or on a button of the palette or the properties. */
const { runTool, onToolClick, onPanelClick } = useToolFocus(run, focus);
/** The palette, the properties and the drum pads, and in place of the properties the panel of the part's tuning or clefs. */
const { side, propertiesOpen, paletteOpen, drumPadsOpen, onDrums, toggleProperties, closeProperties, togglePalette, closePalette, toggleDrumPads, closeDrumPads, toggleSide, closeSide } = useEditorPanels({
  editable: () => props.editable && started.value,
  kind: () => cursorKind.value,
  inputting: () => inputting.value,
  properties: useTemplateRef<InstanceType<typeof PropertiesPanel>>("propertiesPanel"),
  palette: useTemplateRef<InstanceType<typeof PalettePanel>>("palettePanel"),
  focusScore: focus,
  ...(props.asideWidth === undefined ? {} : { beside: props.asideWidth }),
});
const partsOpen = computed(() => side.value === "parts");
/** The cursor and the selection over the phrase, and the boxes typed in over it. */
const overlay = useEditorOverlay({ session: () => session, renderer: () => engine?.renderer, reserved: () => reserved.value, scroller, tell: say, reveal: (box) => revealEntry(box), focusScore: focus });
const { cursorRect, staffRect, selectionRects, markRects, structureRects, textEntry, onPropertiesFocus, closeText, chords, lyrics } = overlay;
const { request: chordRequest, turn: chordTurn, rect: chordRect } = chords;
const { request: lyricRequest, turn: lyricTurn, rect: lyricRect } = lyrics;
/** The mouse on the phrase: a click selects, or in input mode writes the note shown under the pointer. */
const { preview, onPointerdown, onDblclick, onPointermove, hidePreview, updatePreview } = useScorePointer({
  session: () => session,
  renderer: () => engine?.renderer,
  score,
  scroller,
  host,
  reserved: () => reserved.value,
  focusScore: focus,
});

const doc = new Y.Doc();
let engine: ScoreEngine | undefined;
/** Stop drawing the score in the theme's colours as it changes. */
let stopTheme: (() => void) | undefined;
let session: EditorSession | undefined;
let sound: SoundUpdates | undefined;
let stopObserving: (() => void) | undefined;
const hideFromTests = exposeForTests({
  scoreJson: () => (stopObserving !== undefined ? docToJson(doc) : null),
  cursor: () => session?.cursor ?? null,
  flags: () => [],
  player: () => engine?.player.settings() ?? null,
});

// Typing plays from the start of the cursor's bar; a device that only plays, from where playback is.
const { playerState, stopped, playingBar, playheadRect, isFollowing, showPlayback, togglePlay, stop, retrySound, cursorMoved, stopFollowing, scrollTo, onScroll, reveal, revealEntry, attach } =
  useScorePlayback({
    scroller,
    reserved: () => reserved.value,
    startTick: (player) => {
      if (session === undefined) return null;
      const at = session.cursor;
      return (at && player.tickOf(at.barId)) ?? 0;
    },
    reading: () => false,
  });

/** The phrase has a tuning (fretted) or clefs (pitched) to change, and can be changed. */
const hasParts = computed(() => {
  const kind = score.value?.parts[0]?.kind;
  return props.editable && kind !== undefined && kind !== "percussion";
});
/** What the properties panel shows of the cursor's bar, or of the bars selected; null while it is closed. */
const bar = computed(() => (propertiesOpen.value && score.value !== null ? barPanelOf(score.value, presence.value) : null));

function focus(): void {
  afterPopup(() => scroller.value?.focus({ preventScroll: true }));
}

// Drawing ----------------------------------------------------------------------------------------

function draw(change: ScoreChange): void {
  if (engine === undefined) return;
  const { score: json } = readScore(doc);
  score.value = json;
  if (change.kind === "structure") {
    engine.renderer.setScore(json, json.parts.map((part) => part.id));
    sound?.remade();
    return;
  }
  engine.renderer.patchBars(json, [...change.barIds]);
  sound?.changed();
}

/** A change here: drawn, and told as the whole fragment. */
function onChange(change: ScoreChange): void {
  draw(change);
  const json = score.value;
  // The session never deletes the last bar nor the part: the fragment is always there.
  if (json !== null && json.parts.length === 1 && json.bars.length > 0) emit("change", scoreToFragment(json));
}

function placeCursor(): void {
  overlay.place();
  updateLoop();
}

// Closed with the keyboard in it, the panel leaves no bars outlined.
watch(propertiesOpen, (open) => {
  if (!open) onPropertiesFocus();
});

// The pads take their room from the score, which then keeps the cursor in sight.
watch(
  drumPadsOpen,
  (open) => {
    if (open && !isFollowing()) reveal(overlay.shownRect());
  },
  { flush: "post" },
);

/** The selection is the loop (docs/spec/playback.md, section 4). */
function updateLoop(): void {
  if (engine === undefined || session === undefined) return;
  const selection = session.selection;
  engine.player.setLoop(selection && engine.player.loopOf(selection));
}

function updateOverlay(): void {
  if (engine === undefined) return;
  reserved.value = engine.renderer.reservedRects();
  placeCursor();
  updatePreview();
  showPlayback(engine.player.position.tick);
}

/** A button of the toolbar did its work: the phrase has the keyboard again. */
function onToolbar(action: () => void): void {
  action();
  focus();
}

// Typing -----------------------------------------------------------------------------------------

/** The keys that are the page's own, wherever in it they are pressed: a phrase has no mixer, sidebar nor flags. */
const onPageKey = pageKeys(keyPlatform(), () => cursorKind.value, {
  playPause: togglePlay,
  properties: toggleProperties,
  palette: togglePalette,
  drumPads: toggleDrumPads,
  partsPanel: toggleParts,
});

function onKey(event: KeyboardEvent): void {
  // A button on the page (+bar, the retry) has its own keys.
  if (hasOwnKeys(event) || onPageKey(event, true)) return;
  stopFollowing();
  // Without a session (a device that cannot be typed on), no key changes anything.
  if (!press(event)) return;
  event.preventDefault();
  // Another fret or piece may be what a click writes now, though nothing was drawn anew.
  updatePreview();
}

/** The drawing moves under the pointer, which is then on another place. */
function onPhraseScroll(): void {
  hidePreview();
  onScroll();
}

function toggleParts(): void {
  if (hasParts.value) toggleSide("parts");
}

/** The panel of the part's tuning (fretted) or clefs (pitched), for the page to open; only where the phrase can be changed. */
function openParts(): void {
  if (!partsOpen.value) toggleParts();
}

function onTuning(partId: string, tuning: number[]): void {
  session?.setTuning(partId, tuning);
}

function onClef(partId: string, staff: number, clef: PitchedClef): void {
  session?.setClef(partId, staff, clef);
}

function startEditing(json: ScoreJSON): void {
  const part = json.parts[0];
  const first = json.bars[0];
  session = createEditorSession(doc, { platform: keyPlatform(), cursor: part && first ? cursorAt(doc, part.id, first.id) : null });
  follow(session);
  session.onPresence(() => {
    placeCursor();
    cursorMoved();
    if (!isFollowing()) reveal(overlay.shownRect());
  });
  session.onInput(() => {
    overlay.place();
    updatePreview();
  });
  session.onHint((hint) => say(strings.score.hints[hint]));
  session.onEditText(overlay.openText);
  session.onEditChord(chords.open);
  session.onEditLyric(lyrics.open);
  placeCursor();
  scroller.value?.focus();
}

/** Open the fragment: drawn, played, and typed in when the device can be. Once. */
function start(fragment: BarsFragment): void {
  if (started.value || host.value === undefined) return;
  started.value = true;
  jsonToDoc(fragmentToScore(fragment), doc);
  // The editor lays out on the page's own thread, bar by bar, as the edit views do (docs/adr/0003);
  // a device that only plays lays out in a worker, and a click sends playback there.
  engine = createAlphaTabEngine(host.value, {
    fontDirectory: fontDirectory(),
    soundFont: soundFontUrl(),
    useWorkers: !props.editable,
    seekOnClick: !props.editable,
    scale: 1,
    textFont: scoreFontOf(host.value),
  });
  stopTheme = followTheme(engine.renderer, host.value);
  sound = soundUpdates(engine.player, "a", updateLoop);
  watchDrawn(engine.renderer);
  watchDrawing(engine.renderer);
  attach(engine);
  draw({ kind: "structure" });
  stopObserving = observeScore(doc, onChange);
  if (props.editable && score.value !== null) startEditing(score.value);
  else focus();
}

onMounted(() => {
  if (props.fragment !== null) start(props.fragment);
});
watch(
  () => props.fragment,
  (fragment) => {
    if (fragment !== null) start(fragment);
  },
);

// Copy, cut and paste while the phrase has the keyboard, as on a score: bars copied from a score go in here (docs/spec/phrases.md, section 2).
const stopClipboard = listenToClipboard({ scroller: () => scroller.value, session: () => session, tell: say });

onBeforeUnmount(() => {
  stopClipboard();
  hideFromTests();
  sound?.destroy();
  stopObserving?.();
  session?.destroy();
  stopTheme?.();
  engine?.destroy();
  doc.destroy();
});

defineExpose({ focus, openParts });
</script>

<template>
  <main class="phrase" :data-view="editable ? 'editable' : 'read'" :data-can-type="editable" :data-input-mode="editable ? input.mode : undefined" @keydown="onPageKey($event, false)">
    <header class="editor-bar">
      <slot name="lead" />
      <PlayerControls v-if="started" :state="playerState" :stopped="stopped" :bar="playingBar" @toggle="onToolbar(togglePlay)" @stop="onToolbar(stop)" @retry="onToolbar(retrySound)" />
      <div v-if="editable && started" class="phrase__bars">
        <button type="button" class="btn btn-quiet btn-sm" data-insert-bar :title="strings.score.bars.insertKey(keyOf({ effect: 'insertBarBefore' }))" @click="onToolbar(() => session?.insertBar('before'))">
          {{ strings.score.bars.insert }}
        </button>
        <button type="button" class="btn btn-quiet btn-sm" data-delete-bars :title="strings.score.bars.removeKey(keyOf({ effect: 'deleteBars' }))" @click="onToolbar(() => session?.deleteBars())">
          {{ strings.score.bars.remove }}
        </button>
        <button type="button" class="btn btn-quiet btn-sm" data-toggle-palette :aria-pressed="paletteOpen" :title="strings.palette.openKey(keyOf('palette'))" @click="togglePalette">
          {{ strings.palette.open }}
        </button>
        <button type="button" class="btn btn-quiet btn-sm" data-toggle-panel :aria-pressed="propertiesOpen" :title="strings.properties.openKey(keyOf('properties'))" @click="toggleProperties">
          {{ strings.properties.open }}
        </button>
        <button v-if="onDrums" type="button" class="btn btn-quiet btn-sm" data-toggle-drum-pads :aria-pressed="drumPadsOpen" :title="strings.drumPads.openKey(keyOf('drumPads'))" @click="toggleDrumPads">
          {{ strings.drumPads.open }}
        </button>
        <button v-if="hasParts" type="button" class="btn btn-quiet btn-sm" data-toggle-parts :aria-pressed="partsOpen" :title="text.partsKey(keyOf('partsPanel'))" @click="toggleParts">
          {{ text.parts }}
        </button>
      </div>
      <slot name="trail" />
      <p v-if="!editable && started" class="quiet" data-desktop-only>{{ desktopOnly }}</p>
      <!-- Always there, as the score's status region is (#57): a live region that appears with its words is not read out everywhere. -->
      <div class="phrase__status" role="status">
        <p v-if="notice" class="phrase__notice">
          <span>{{ notice }}</span>
          <button type="button" class="btn btn-quiet btn-xs" @click="onToolbar(() => (notice = null))">{{ strings.score.dismiss }}</button>
        </p>
      </div>
    </header>
    <NoteToolbar
      v-if="editable && started"
      :input="input"
      :kind="selected.kind"
      editable
      :can-undo="canUndo"
      :can-redo="canRedo"
      :voice="voice"
      :key-of="keyOf"
      :selected="selected"
      @run="runTool"
      @leave="focus"
      @click="onToolClick"
    />
    <slot name="banners" />
    <div class="phrase__body">
      <PalettePanel
        v-if="paletteOpen"
        ref="palettePanel"
        :platform="keyPlatform()"
        :kind="selected.kind"
        editable
        phrase
        :selected="selected"
        :key-of="keyOf"
        v-on="paletteEvents"
        @click="onPanelClick"
        @close="closePalette"
      />
      <div
        ref="scroller"
        class="phrase__scroller"
        data-scroller
        tabindex="0"
        :aria-label="text.label"
        @keydown="onKey"
        @pointerdown="onPointerdown"
        @dblclick="onDblclick"
        @pointermove="onPointermove"
        @pointerleave="hidePreview"
        @scroll.passive="onPhraseScroll"
      >
        <div class="phrase__page">
          <DrawFailed v-if="drawFailed" @retry="onToolbar(retryDrawing)" />
          <div ref="host" data-score-host :data-ready="ready"></div>
          <div v-if="editable && ready" ref="end" class="phrase__end">
            <button type="button" class="btn btn-sm" data-append-bar :title="strings.score.bars.appendTitle" @click="onToolbar(() => session?.appendBar())">{{ strings.score.bars.append }}</button>
          </div>
          <svg class="phrase__overlay" aria-hidden="true">
            <rect v-for="(area, index) in reserved" :key="index" data-reserved :x="area.x" :y="area.y" :width="area.width" :height="area.height" fill="none" />
            <rect v-if="playheadRect" data-playhead class="mark-playhead" :x="playheadRect.x" :y="playheadRect.y" :width="playheadRect.width" :height="playheadRect.height" />
            <rect v-for="(box, index) in selectionRects" :key="`selection-${index}`" data-selection class="mark-selection" :x="box.x" :y="box.y" :width="box.width" :height="box.height" />
            <rect
              v-for="(box, index) in structureRects"
              :key="`structure-${index}`"
              data-structure
              class="mark-structure"
              :stroke-width="STRUCTURE_STROKE"
              :x="box.x"
              :y="box.y"
              :width="box.width"
              :height="box.height"
            />
            <ScoreCursor :rect="cursorRect" :staff-rect="staffRect" :marks="markRects" :kind="mark?.kind" :preview="preview" />
          </svg>
          <InlineTextEntry v-if="textEntry" :rect="textEntry.rect" :initial="textEntry.request.text" :max-length="MAX_BEAT_TEXT" :label="strings.score.beatText" @close="closeText" />
          <ChordEntry v-if="chordRequest && chordRect" :rect="chordRect" :initial="chordRequest.name" :turn="chordTurn" @key="chords.onKey" @close="chords.close" />
          <LyricEntry
            v-if="lyricRequest && lyricRect"
            :rect="lyricRect"
            :initial="lyricRequest.lyric"
            :turn="lyricTurn"
            :max-length="MAX_LYRIC"
            :label="strings.score.lyrics(lyricRequest.field)"
            @key="lyrics.onKey"
            @paste="lyrics.onPaste"
            @close="lyrics.close"
          />
        </div>
      </div>
      <PropertiesPanel
        v-if="propertiesOpen"
        ref="propertiesPanel"
        :platform="keyPlatform()"
        :selected="selected"
        :cursor="target"
        :mark="mark"
        :bar="bar"
        editable
        phrase
        :key-of="keyOf"
        v-on="propertiesEvents"
        @click="onPanelClick"
        @close="closeProperties"
        @focusin="onPropertiesFocus"
        @focusout="onPropertiesFocus"
      />
      <PartPanel
        v-if="partsOpen && score"
        :platform="keyPlatform()"
        :parts="score.parts"
        :can-add="NO_PART_ADDED"
        :current="score.parts[0]?.id ?? null"
        phrase
        @tuning="onTuning"
        @clef="onClef"
        @close="closeSide"
      />
      <slot name="aside" />
    </div>
    <DrumPads v-if="drumPadsOpen" editable :key-of="keyOf" @run="runTool" @click="onToolClick" @close="closeDrumPads" />
    <template v-if="editable">
      <ChordDialog :editing="chordEditing" @save="wordDialogs.setChord" @remove="wordDialogs.setChord(null)" @close="wordDialogs.close" />
      <LyricsDialog v-model:words="lyricsDraft" v-model:verse="lyricsVerse" :placing="lyricsPlacing" @spread="wordDialogs.spreadLyrics" @close="wordDialogs.close" />
    </template>
    <slot />
  </main>
</template>

<style scoped>
.phrase {
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--studio-header));
  height: calc(100dvh - var(--studio-header));
}
.phrase__bars {
  display: flex;
  gap: var(--spacing-3xs);
}
.phrase__status {
  margin: 0 0 0 auto;
}
.phrase__notice {
  display: flex;
  align-items: baseline;
  gap: var(--spacing-xs);
  font-size: var(--font-size-secondary);
}
/* The palette, the phrase, the panel at its side and what the page has beside it. With all of them
   open on a small window the row scrolls: the phrase keeps enough room to be typed in. */
.phrase__body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow-x: auto;
}
/* With large text, or in a low window, the page scrolls: the phrase keeps enough height too. */
.phrase[data-input-mode] {
  overflow-y: auto;
}
.phrase[data-input-mode] .phrase__body {
  min-height: 15rem;
  flex-shrink: 0;
}
/* What is selected are notes: a click with Shift, or a drag, takes none of the text of the drawing. */
.phrase[data-input-mode] .phrase__page {
  -webkit-user-select: none;
  user-select: none;
}
.phrase__scroller {
  flex: 1;
  min-width: 20rem;
  overflow: auto;
  overflow-anchor: none;
  outline: none;
  /* The phrase is drawn in the theme's colours (`followTheme`), on the theme's surface. */
  background: var(--color-surface-raised);
}
/* Focused by the keys (or by the page as it opens): a line along its top says the keys
   now go to the phrase; quieter than a ring around the whole page of it. */
.phrase__scroller:focus-visible {
  box-shadow: inset 0 2px 0 var(--color-focus);
}
@media (forced-colors: active) {
  .phrase__scroller:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
.phrase__page {
  position: relative;
}
.phrase__end {
  display: flex;
  justify-content: center;
  padding: var(--spacing-xs) 0 var(--spacing-lg);
}
.phrase__overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
/* A phone: what the page puts beside the phrase goes under it instead. */
@media (max-width: 767px) {
  .phrase__body {
    flex-direction: column;
    overflow-x: visible;
  }
  .phrase__scroller {
    min-width: 0;
  }
}
</style>
