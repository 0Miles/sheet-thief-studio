// What a page shows of its editor session, and what its toolbar, panels and keys do with it
// (docs/spec/views.md, 2.1 and 3.2), for the score's page and the phrase editor alike.
import { type EditorAction, type EditorSession, type InputState, type Key, keyNameOf, type KeyPlatform, type LocalPresence, type PageEffect, pageEffectOf } from "@studio/score-editor";
import { type Cursor, type KeySignature, type LyricField, type Mark, type PitchedClef, type RepeatChange, type ScoreJSON, staffAndVoiceOf, type TimeSignature } from "@studio/score-model";
import { computed, nextTick, onScopeDispose, type Ref, ref, shallowRef } from "vue";

import { type BeatPlace, selectedSummary } from "./selected";
import { strings } from "./strings";
import { type LyricsKept, useWordDialogs } from "./wordDialogs";

export interface EditorStateOptions {
  session: () => EditorSession | undefined;
  /** The score as drawn last. */
  score: Readonly<Ref<ScoreJSON | null>>;
  platform: KeyPlatform;
  /** Tell the member something, above the score. */
  tell: (notice: string) => void;
  /** What was typed in the dialog of lyrics, where the page keeps it longer than this view of the score. */
  lyricsKept?: LyricsKept;
}

/** What works on words that may not be there, or on notes to sing. */
const { nothingThere } = strings.score;
const worksOnWords = (effect: string): effect is keyof typeof nothingThere => Object.hasOwn(nothingThere, effect);

export function useEditorState({ session, score, platform, tell, lyricsKept }: EditorStateOptions) {
  /** The cursor and the selection as of the session's last word. */
  const presence = shallowRef<LocalPresence>({ cursor: null, selection: null });
  /** The mode, and what the next note gets. */
  const input = shallowRef<InputState>({ mode: "normal", value: 4, dots: 0, accidental: null });
  const canUndo = ref(false);
  const canRedo = ref(false);
  const inputting = computed(() => input.value.mode === "input");
  /** The beat a mark, a panel or a text works on while nothing is selected: in input mode the one just written, though the cursor went on. */
  const target = shallowRef<Cursor | null>(null);
  /** The mark selected; null for none. */
  const mark = shallowRef<Mark | null>(null);
  /** Whether T, or its button, would untie what is selected; asked again once the score, the cursor or the mode changed. */
  const tied = computed(() => score.value !== null && presence.value.cursor !== null && !inputting.value && session()?.tied === true);
  /** What is selected, else that beat: what the toolbar and the panels show is what a press changes. */
  const selected = computed(() => ({ ...selectedSummary(score.value, { cursor: target.value, selection: presence.value.selection }), tied: tied.value, next: inputting.value ? input.value : null }));
  /** The kind of the part the cursor is in, whatever is selected besides; null for no cursor. */
  const cursorKind = computed(() => score.value?.parts.find(({ id }) => id === presence.value.cursor?.partId)?.kind ?? null);
  /** The voice typed in, of the staff the cursor is on. */
  const voice = computed<0 | 1>(() => (staffAndVoiceOf(presence.value.cursor?.voice ?? "0:0")[1] === 1 ? 1 : 0));

  /** The key of an action, or of what the page does, on the part the cursor is in; null for one that has none. */
  const keyOf = (action: EditorAction | PageEffect): string | null => keyNameOf(action, cursorKind.value, platform);

  /** Follow a session just made; it tells nothing any more once destroyed. */
  function follow(made: EditorSession): void {
    presence.value = made.presence();
    target.value = made.target;
    mark.value = made.mark;
    input.value = made.input;
    canUndo.value = made.canUndo;
    canRedo.value = made.canRedo;
    made.onPresence((now) => {
      presence.value = now;
      target.value = made.target;
      mark.value = made.mark;
    });
    made.onInput((now) => (input.value = now));
    made.onHistory((now) => {
      canUndo.value = now.canUndo;
      canRedo.value = now.canRedo;
    });
  }

  /**
   * What a button of the toolbar, a panel or the drum pads is for. One of the chords, the lyrics or
   * the texts that found none to work on says so: nothing is seen to happen.
   */
  function run(action: EditorAction): void {
    const before = score.value;
    const done = session()?.run(action) === true;
    if (!worksOnWords(action.effect)) return;
    const asks = action.effect === "chord" || action.effect === "lyrics" || action.effect === "text";
    if (!done || (!asks && score.value === before)) tell(nothingThere[action.effect]);
  }

  /** A key of the score: true when it is one of the session's. */
  const press = (key: Key): boolean => session()?.press(key) === true;

  // What the panels tell besides their actions, each one command of the session.
  const barEvents = {
    timeSig: (timeSig: TimeSignature) => void session()?.setTimeSig(timeSig),
    keySig: (keySig: KeySignature | null) => void session()?.setKeySig(keySig),
    repeat: (change: RepeatChange) => void session()?.setRepeat(change),
    voltas: (passes: number[]) => void session()?.setVoltas(passes),
  };
  /** The beat of a selection, wherever the cursor is; without one the target. */
  function beatOf(place: BeatPlace | undefined): Cursor | null {
    const at = session()?.target ?? null;
    return at && (session()?.selection ? { ...at, ...place } : at);
  }
  /** The beat whose words the properties show: the one selected. */
  const beatShown = () => beatOf(selected.value.beats?.place);
  /** The beat the dialog of a chord is of: over several, the first with a chord, not the one the selection ends on. */
  const beatOfChord = () => beatOf(selected.value.beats?.chordPlace);
  /** The dialog of a chord and its diagram, and that of a whole text of lyrics. */
  const wordDialogs = useWordDialogs({ session, score, beat: beatOfChord, tell, lyricsKept });
  const dialogEvents = { chordDialog: wordDialogs.openChord, lyricsDialog: wordDialogs.openLyrics };
  /** For `v-on` of PalettePanel.vue. */
  const paletteEvents = {
    ...barEvents,
    ...dialogEvents,
    run,
    /** Of the staff the cursor is on. */
    clef(clef: PitchedClef): void {
      const at = session()?.cursor;
      if (at) session()?.setClef(at.partId, staffAndVoiceOf(at.voice)[0], clef);
    },
  };
  /** For `v-on` of PropertiesPanel.vue. */
  const propertiesEvents = {
    ...barEvents,
    ...dialogEvents,
    run,
    tempo: (tempo: number | null) => void session()?.setTempo(tempo),
    section: (section: string | null) => void session()?.setSection(section),
    anacrusis: () => void session()?.toggleAnacrusis(),
    text(text: string): void {
      const at = beatShown();
      if (at) session()?.setText(at, text);
    },
    chord(name: string): void {
      const at = beatShown();
      if (at) session()?.nameChord(at, name);
    },
    lyric(lyric: string | null, field: LyricField): void {
      const at = beatShown();
      if (at) session()?.setLyric(at, lyric, field);
    },
  };

  return { presence, target, mark, input, inputting, canUndo, canRedo, voice, selected, cursorKind, keyOf, follow, run, press, paletteEvents, propertiesEvents, wordDialogs };
}

/** The keys of the page's own that are letters or Space: typed in a panel or on a button they are its own. */
const SCORE_ONLY: ReadonlySet<PageEffect> = new Set(["playPause", "drumPads"]);

/**
 * What a key does that is the page's own (`pageEffectOf`), wherever in the page it is pressed; Space
 * and the letter of the drum pads only where `onScore` is true. One the page has no use for now does
 * nothing, and the browser nothing of its own either (F7, F10…). Held down, a key does its work
 * once, but for going from flag to flag.
 */
export function pageKeys(platform: KeyPlatform, kind: () => Parameters<typeof pageEffectOf>[2], effects: Partial<Record<PageEffect, () => void>>) {
  return (event: KeyboardEvent, onScore: boolean): boolean => {
    if (event.defaultPrevented) return false;
    const effect = pageEffectOf(event, platform, kind());
    if (effect === null || (SCORE_ONLY.has(effect) && !onScore)) return false;
    event.preventDefault();
    if (!event.repeat || effect === "nextFlag") effects[effect]?.();
    return true;
  };
}

/**
 * What a press in the note toolbar or on the drum pads does (`run`), and where the keyboard goes
 * after it, or after one on a button of the palette or the properties: with the pointer, back to
 * the score, to go on typing; with a key it stays, as the arrow keys go on from there.
 */
export function useToolFocus(run: (action: EditorAction) => void, focusScore: () => void) {
  let byPointer = false;
  const pointed = () => void (byPointer = true);
  const typed = () => void (byPointer = false);
  document.addEventListener("pointerdown", pointed, true);
  document.addEventListener("keydown", typed, true);
  onScopeDispose(() => {
    document.removeEventListener("pointerdown", pointed, true);
    document.removeEventListener("keydown", typed, true);
  });

  /** After what the press did, a menu that closes giving its button the keyboard among it. A box it opened over the score keeps the keyboard: left, it would close. */
  function afterTool(): void {
    if (!byPointer) return;
    void nextTick(() => {
      if (document.activeElement?.classList.contains("score-entry") !== true) focusScore();
    });
  }

  function runTool(action: EditorAction): void {
    run(action);
    afterTool();
  }

  /** A click on the toolbar or the pads, one that did nothing too; not one that opens a menu, which has the keyboard. */
  function onToolClick(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest("[aria-haspopup]") === null) afterTool();
  }

  /** A click in the palette or the properties, on a button that puts something on the score: not in a field, which one types in, nor in a form of the bars, which one fills in on. */
  function onPanelClick(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest("button") !== null && event.target.closest("form") === null) afterTool();
  }

  return { runTool, onToolClick, onPanelClick };
}
