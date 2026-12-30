// One member editing a score: the cursor, the selection, the mode, the commands their keys and
// buttons run (`commands.ts`), and undo. Each that changes the score is one command, one undo step.
// Nothing here touches the DOM, the renderer or the connection to the server, so any Y.Doc will do.
import {
  addPresetPart,
  type BarsFragment,
  type BarSide,
  chordAt,
  type ChordSymbolJSON,
  chordTuning,
  clipboardText,
  countSung,
  type Cursor,
  cursorAt,
  cursorOfMark,
  deletePart,
  dividedBy,
  type DropRefusal,
  type Dropped,
  docToJson,
  dropFragment,
  type DropTarget,
  extendSelection,
  firstSung,
  type Fragment,
  fragmentOfClipboard,
  fragmentOfNote,
  fragmentOfSelection,
  isBarsFragment,
  isTied,
  type KeySignature,
  LOCAL,
  LYRIC_FIELDS,
  lyricAt,
  type LyricField,
  type Mark,
  markNow,
  moveByBeat,
  movePart,
  onNote,
  type PartPresetId,
  partKindOf,
  partsOf,
  type PasteHint,
  type PasteRefusal,
  pasteRange,
  pasteStart,
  type PitchedClef,
  placeNow,
  renamedChord,
  type RepeatChange,
  replaceScore,
  selectAll,
  selectBars,
  type Selection,
  setArtist,
  setCapo,
  setChord,
  setClef,
  setKeySig,
  setLyric,
  setPartName,
  setProgram,
  setRepeat,
  setSection,
  setTempo,
  setText,
  setTimeSig,
  setTitle,
  setTuning,
  settleCursor,
  settleSelection,
  setVoltas,
  splitLyrics,
  spreadLyrics,
  startLine,
  startOfScore,
  sungApart,
  sungBeatFrom,
  textAt,
  takesWords,
  type TimeSignature,
  toggleAnacrusis,
  tuningOf,
  withoutHidden,
} from "@studio/score-model";
import type * as Y from "yjs";

import type { EditorAction, InputState } from "./actions";
import { type ChordRequest, type Command, createCommands, type Here, type LyricRequest, type Outcome, type PlacedNote, type PlaceOptions, type SessionHint, type StepPlace, type TextRequest } from "./commands";
import { createHistory, type HistoryState } from "./history";
import { chordEntryEffectOf, type Key, type KeyPlatform, lyricEntryEffectOf, matchKey } from "./keys";
import { durationAt, focusOf, hasNotes, kindAt, onANote, onStaffOf, samePlace, stillTyped, targetBeats, targetOf, type Typed, typingAt } from "./places";

export type { ChordRequest, LyricRequest, PlacedNote, PlaceOptions, SessionHint, TextRequest } from "./commands";
export type { HistoryState } from "./history";

/** Two digits typed within this many milliseconds make one two-digit fret. */
export const TWO_DIGIT_WINDOW = 600;

/**
 * What this member shows the others (docs/spec/views.md, section 8). The shell writes it to the
 * awareness, next to the fields the server fills in.
 */
export interface LocalPresence {
  cursor: Cursor | null;
  selection: Selection | null;
}

/**
 * What a key of the box of lyrics mode did (`pressLyric`): the box goes on to the beat and the verse
 * of that request, which are those it is on when no note follows, lyrics mode ends (`"leave"`), or
 * the box stays as it is, with what is typed in it (`"stay"`: a syllable too long was refused;
 * `"nothing"`: there is no verse above the first nor below the last). `"gone"`: the beat went
 * meanwhile, by another member, and what is typed with it: the box closes, and the member is told.
 * Null: the key is the box's own, typed in it.
 */
export type LyricStep = LyricRequest | "leave" | "stay" | "gone" | "nothing" | null;

/**
 * What a key of the box of chord symbols did (`pressChord`): the box goes on to the beat of that
 * request, the one it is on when there is none further, it closes (`"leave"`), or it stays as it is
 * (`"stay"`: a name too long was refused). `"gone"`: the beat went meanwhile, by another member, and
 * the name typed with it: the box closes, and the member is told. Null: the key is the box's own,
 * typed in it.
 */
export type ChordStep = ChordRequest | "leave" | "stay" | "gone" | null;

/** What a text put under the notes did: how many of its syllables found a note, and how many are left over. */
export interface SpreadLyrics {
  written: number;
  left: number;
}

/** Where a text goes that is put under the notes at once (`EditorSession.lyricsPlace`), how many notes there are for its syllables, and the first of them: its part, its voice and its bar; null for none. */
export interface LyricsPlace {
  from: Cursor | Selection;
  notes: number;
  start: Cursor | null;
}

/**
 * What a paste did (docs/spec/commands.md, 5.6): done, with what to tell the member (the tuning
 * differs, bars were appended, the score ended first); refused, and why; or null, refused while read-only (`onRefused`
 * tells it) or with no cursor to paste at.
 */
export type PasteOutcome = { hints: PasteHint[] } | PasteRefusal | null;

export interface EditorSessionOptions {
  /** Whose keys the member types with: the shell tells it once, with `detectKeyPlatform`. */
  platform: KeyPlatform;
  /** Where the cursor starts. */
  cursor?: Cursor | null;
  /**
   * Nothing may change the score: the read-only edit view, for a Viewer. The server drops a
   * Viewer's changes anyway; this keeps the page from showing changes that will not last.
   */
  readOnly?: boolean;
  /**
   * Never a cursor: the Read view of a member who may change the score (a device that cannot be
   * typed on, docs/spec/views.md, section 5), where a restored version (`replaceScore`) is the only
   * change made. No key but undo and redo runs, and neither puts a cursor (docs/spec/collab.md, 8.5).
   */
  cursorless?: boolean;
  /** The parts the page does not show (`hide`), from the start. */
  hidden?: readonly string[];
  /** The clock of the two-digit frets, in milliseconds. */
  now?: () => number;
}

export interface EditorSession {
  /**
   * Where this member is: in normal mode the note selected, in input mode where the next one goes.
   * When a change (another member's, or an undo) takes its place away, it moves to the one that
   * holds that time now, and when it moves the note selected or takes it away, to the note of its
   * beat nearest there; to the start of the score once its part or bar is gone, null without any.
   */
  readonly cursor: Cursor | null;
  /**
   * What this member selected (docs/spec/commands.md, section 4): extended with Shift, it ends
   * with a move without Shift, Esc, a click, or any command that does not work on it. Null once
   * a bar or part it starts or ends on is gone. Only in normal mode: selecting leaves input mode.
   */
  readonly selection: Selection | null;
  /**
   * The mark this member selected (`selectMark`), the cursor on its first beat; null for none
   * (docs/spec/commands.md, 4.1). What Delete takes away. It ends with a move, Esc, a click elsewhere,
   * input mode, or a command that does not work on it, and once it is gone, whoever took it. The
   * others are not told of it.
   */
  readonly mark: Mark | null;
  /**
   * What a mark, a panel or the text of a beat works on while nothing is selected, and so what a
   * page is to show of it (docs/spec/commands.md, section 1): in input mode the beat just written,
   * though the cursor went on from it; else the cursor. Null without one.
   */
  readonly target: Cursor | null;
  /** Whether what is selected is tied to what comes after it: T would untie it. Never in input mode, where T writes a note. */
  readonly tied: boolean;
  /**
   * The parts the page does not show, by its member's own choice (docs/spec/views.md, section 6).
   * What is not seen is not changed: no move goes there, and a selection or a paste over them
   * leaves them out. A cursor in one goes to the same bar of the first part shown; a selection that
   * starts or ends in one is over.
   */
  hide(partIds: readonly string[]): void;
  /**
   * The mode, and what the next note gets (docs/spec/commands.md, section 1). In normal
   * mode the duration follows the cursor: it is that of the beat selected.
   */
  readonly input: InputState;
  /** Called with it each time it changes. */
  onInput(listener: (input: InputState) => void): () => void;
  /** Whether this member has a step to undo, or to do again; never while read-only. */
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Called each time either changes. */
  onHistory(listener: (state: HistoryState) => void): () => void;
  presence(): LocalPresence;
  /** Called with the presence each time the cursor or the selection changes, or `target` or `mark` alone. */
  onPresence(listener: (presence: LocalPresence) => void): () => void;
  /**
   * Handle a key at the cursor. True when it is one of the session's keys: the shell then calls
   * `preventDefault`. Any other key, copy, cut and paste, whose work is done in the events the
   * browser fires for them, and the page's keys (`pageEffectOf`: Space plays) are left alone.
   */
  press(key: Key): boolean;
  /**
   * Do what a button of the toolbar, the palette, a panel or the drum pads is for: exactly what the
   * key of that action does. False when nothing was done: read-only, no cursor, a value out of
   * range, or a refusal the member is told of (`onHint`).
   */
  run(action: EditorAction): boolean;
  /**
   * Put the cursor somewhere else (a click on the page), ending the selection; `extend` (Shift held)
   * extends the selection there instead, and `bar` (a click on no beat) selects the whole bar.
   * Selecting leaves input mode. Never changes the score; never a cursor in a `cursorless` session.
   */
  moveTo(cursor: Cursor | null, options?: { extend?: boolean; bar?: boolean }): void;
  /** Select a mark of the score (a click on one), ending the selection and input mode. False, nothing done, when it is not there. Never changes the score. */
  selectMark(mark: Mark): boolean;
  /**
   * Put a note with the mouse in input mode, one command: on the string of `cursor.line` the fret
   * typed last (0 before any), on a staff the note of that line in the key or with the accidental
   * chosen, on drums the piece of that line. `cursor.at` may be a time inside a rest. It lasts the
   * duration chosen and is written over what is there, but added to a beat that lasts as long
   * (`replace`: never). The cursor goes on as after typing. False, nothing written, in
   * normal mode, while read-only (the member is told), or where no such note can be.
   */
  placeNote(cursor: Cursor, options?: PlaceOptions): boolean;
  /**
   * What `placeNote` puts there that the place alone does not say, for a preview under the pointer:
   * on a string the fret typed last, on a line of drums its piece, of several the one entered last
   * by key or button. Null on a staff, whose lines say the note, and on a line without a piece.
   */
  noteOn(cursor: Cursor): PlacedNote | null;
  /**
   * Called the first time a key that would change the score is refused because the session is
   * read-only (the shell says 「檢視者無法修改」), and never again.
   */
  onRefused(listener: () => void): () => void;
  /** Called each time a key does nothing the member is to be told about. */
  onHint(listener: (hint: SessionHint) => void): () => void;
  /** Called each time Enter asks for the text of the cursor's beat, in input mode that of the beat just written; never in an empty second voice, nor while read-only. */
  onEditText(listener: (request: TextRequest) => void): () => void;
  /**
   * Save the text of a beat, typed in the box `onEditText` asked for, one command: at `cursor`,
   * the cursor of the request, on whatever beat it names; an empty text takes it away. False,
   * and nothing saved, while read-only (the member is told, as for a key), for a text longer
   * than `MAX_BEAT_TEXT`, or where nothing is drawn. The cursor and the selection stay.
   */
  setText(cursor: Cursor, text: string): boolean;
  /**
   * Called each time K asks for the chord symbol of the cursor's beat, in input mode that of the beat
   * just written (docs/spec/keymap.md, 6.3); never on drums, in an empty second voice, nor while read-only.
   */
  onEditChord(listener: (request: ChordRequest) => void): () => void;
  /**
   * A key of the box of chord symbols, with what is typed in it (`typed`), on the beat of `request`.
   * Enter saves the name (`nameChord`) and closes the box, Esc closes it without saving; Space and
   * Shift+Space save it, one command, and the box goes to the next or the previous beat of the voice,
   * a rest too, the cursor with it: the selection and input mode end then. On the last beat, or
   * the first, it stays. A name longer than `MAX_CHORD_NAME` is refused: the box stays. A key that
   * goes to an input method, as any other key, is the box's own (null).
   */
  pressChord(request: ChordRequest, typed: string, key: Key): ChordStep;
  /** The chord symbol of the beat of a cursor, undefined for none; null where nothing is drawn. */
  chordAt(cursor: Cursor): ChordSymbolJSON | null | undefined;
  /**
   * Put a chord symbol on the beat of a cursor from the dialog of its diagram, whole, one command;
   * null takes it away. False, and nothing saved, while read-only (the member is told, as for a key),
   * for one the score cannot hold, on drums, or where nothing is drawn. The cursor and the selection stay.
   */
  setChord(cursor: Cursor, chord: ChordSymbolJSON | null): boolean;
  /** The same with a name as typed, from the box and the properties panel: spelled as chords are, the diagram there going along (`renamedChord`); an empty one takes the chord away. */
  nameChord(cursor: Cursor, typed: string): boolean;
  /**
   * Set the syllable of a verse on the beat of a cursor from the properties panel, outside lyrics
   * mode, one command: as typed there, empty for a melisma, null for none. False, and nothing saved,
   * while read-only (the member is told, as for a key), for one longer than `MAX_LYRIC`, or on drums.
   * The cursor and the selection stay.
   */
  setLyric(cursor: Cursor, lyric: string | null, field?: LyricField): boolean;
  /**
   * Called each time Shift+Enter starts lyrics mode (docs/spec/keymap.md, 6.2): on the cursor's beat,
   * or, on a rest, on the next sung beat of its voice, where the cursor goes first; in the verse of
   * the lyric selected, else the first; input mode ends. Never on drums, when the voice sings no more
   * from there, nor while read-only.
   */
  onEditLyric(listener: (request: LyricRequest) => void): () => void;
  /**
   * A key of the box of lyrics mode, with what is typed in it (`typed`), on the beat of `request`.
   * With characters sung one by one in it (`sungApart`), each is saved on a note of its own, those past
   * the last note on that one: one command all the same; but all on its beat when that had several
   * already, which are only edited. What another member sang there since the box opened stays when
   * nothing was changed in it.
   * Space saves the syllable, `-` saves it with a `-` at its end, Delete in an empty box takes the
   * beat's lyric away: each one command, and the box goes on to the next sung beat of the voice,
   * the cursor with it; on the last it stays. ↓ and ↑ save as Enter does, and the box goes to the next
   * or the previous verse on the same beat. Enter saves and ends lyrics mode, Esc
   * ends it without saving. A syllable longer than `MAX_LYRIC` is refused: the box stays. A key
   * that goes to an input method, as any other key, is the box's own (null). The selection ends.
   */
  pressLyric(request: LyricRequest, typed: string, key: Key): LyricStep;
  /**
   * A text pasted in the box of lyrics mode: of several syllables, they go on the notes from the
   * box's beat on, in its verse, one command (docs/spec/commands.md, 5.5), and the box goes to the
   * note after them, or stays on the last, the cursor with it. Null, and nothing done, for one
   * syllable or none: the box takes that as any other text field. `"gone"` as for `pressLyric`.
   */
  pasteLyrics(request: LyricRequest, text: string): (SpreadLyrics & { next: LyricRequest }) | "gone" | null;
  /**
   * Where a whole text goes from the dialog of lyrics: over the selection, else from `target` on, and
   * how many notes there are for it. Of a selection it is the voice that starts in; of everything
   * (Ctrl+A) the one the cursor is in. Null without a cursor, and on drums.
   */
  lyricsPlace(): LyricsPlace | null;
  /** Put a whole text under the notes from there (`lyricsPlace`), in a verse, one command. The cursor and the selection stay. Null, and nothing done, while read-only (the member is told, as for a key). */
  spreadLyrics(from: Cursor | Selection, text: string, field: LyricField): SpreadLyrics | null;
  /*
   * The clipboard (docs/spec/commands.md, 5.6; docs/spec/phrases.md, section 2): the shell calls
   * these from the DOM's copy, cut and paste events and writes or reads their `text/plain`.
   */
  /** The clipboard's text of the selection (a fragment of its beats or bars), without one of the note the cursor is on, or that was just written; null where there is none, and with a mark selected. Changes nothing, read-only too. */
  copy(): string | null;
  /**
   * Copy, and take away what was copied as Delete does, one command, one undo step; the selection stays.
   * Null, nothing changed, where there is nothing to copy, or while read-only (refused: the member is told).
   */
  cut(): string | null;
  /**
   * Paste the clipboard's text at the start of the selection, else at the cursor, one command, one
   * undo step: bars replace the bars from there as a drop does, and the selection ends; a range is
   * written over what is there, and is what is selected then (in input mode the cursor goes after it),
   * a note copied by itself in the voice of the cursor.
   */
  paste(text: string): PasteOutcome;
  /*
   * The structural commands the toolbar's buttons and the panel of the cursor's bar run, without a
   * key (docs/spec/commands.md, section 6): each one command, one undo step, refused while
   * read-only (the member is told, as for a key). False when nothing was done: read-only, no
   * cursor, a value out of range, or a refusal the member is told of (`onHint`).
   */
  /** Insert a bar before the cursor's, as the Insert key does, or after it. */
  insertBar(side: BarSide): boolean;
  /** The +bar button at the end of the score, as Ctrl+B: a bar after the last, the cursor in it. */
  appendBar(): boolean;
  /** Delete the bars of the selection, else the cursor's, as Ctrl+Delete does. */
  deleteBars(): boolean;
  /** Give the selection's bars, when there are several, else the cursor's up to the next change, a time signature: their music is divided into bars of it, the cursor and the selection staying on what they were on. */
  setTimeSig(timeSig: TimeSignature): boolean;
  /** The tempo from the cursor's bar on; null clears it. The selection stays. */
  setTempo(tempo: number | null): boolean;
  /** The key from the cursor's bar on; null clears it. The selection stays. */
  setKeySig(keySig: KeySignature | null): boolean;
  /** The name of the section that starts at the cursor's bar; null clears it. The selection stays. */
  setSection(section: string | null): boolean;
  /** A repeat over the selection's bars, else the cursor's, or its start or end cleared. The selection stays. */
  setRepeat(change: RepeatChange): boolean;
  /** The passes the selection's bars, else the cursor's, are played on; none clears them. The selection stays. */
  setVoltas(passes: readonly number[]): boolean;
  /** Make the first bar a pickup bar, or a full one again: false on any other bar. The selection stays. */
  toggleAnacrusis(): boolean;
  /*
   * The settings of the parts and of the score (docs/spec/commands.md, section 7), run from the
   * panel of the parts and the title bar, never by a key: each one command, one undo step,
   * refused while read-only (the member is told, as for a key). They need no cursor. The
   * selection ends, as after any command that does not work on it. False when nothing was done:
   * read-only, a part gone, a value out of range, or a refusal the member is told of (`onHint`).
   * There is no command that changes the kind of a part, its number of strings or staves.
   */
  /** Add a part of a preset after the last, a fretted one with `tuning` when given; refused past the limits (`"tooManyParts"`). */
  addPart(preset: PartPresetId, tuning?: readonly number[]): boolean;
  /** Delete a part with what it holds (the shell asks first); refused for the last (`"lastPart"`). A cursor in it goes to the start of the score. */
  deletePart(partId: string): boolean;
  /** Move a part right after another; null puts it first. */
  movePart(partId: string, after: string | null): boolean;
  setPartName(partId: string, name: string): boolean;
  /** A fretted part's tuning, as many strings as it has: frets stay. */
  setTuning(partId: string, tuning: readonly number[]): boolean;
  setCapo(partId: string, capo: number): boolean;
  /** Any part's but drums'. */
  setProgram(partId: string, program: number): boolean;
  /** The clef of a staff of a pitched part. */
  setClef(partId: string, staff: number, clef: PitchedClef): boolean;
  setTitle(title: string): boolean;
  /** An empty artist takes it away. */
  setArtist(artist: string): boolean;
  /**
   * Restore a version in place (docs/spec/collab.md, 8.5): the score becomes the version, its ids
   * kept, one undo step like any other command. The cursor stays where the version has its place,
   * else goes to the start of the score. False, nothing changed, when the version cannot be read
   * here (newer than this code, or not a score), or read-only.
   */
  replaceScore(version: unknown): boolean;
  /**
   * Drop a fragment of bars (a phrase from the sidebar) on a part, from a bar on, one command
   * (`dropFragment`, docs/spec/commands.md, 5.7): the target is the bar dragged onto, or the
   * cursor's. The cursor settles where it was (its beat replaced, the nearest place there now);
   * the selection ends. What was dropped and the hints the page tells (`Dropped`), or why it was
   * refused, nothing changed (`DropRefusal`); null when nothing ran: read-only (the member is told,
   * as for a key), or no cursor.
   */
  drop(target: DropTarget, fragment: BarsFragment): Dropped | DropRefusal | null;
  destroy(): void;
}

/** The same fields with the same values, or both none: two cursors at one place, two selections of the same. */
function same<T extends object>(a: T | null, b: T | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** The first digit of what may become a two-digit fret, and where it was typed. */
interface TypedDigit extends LocalPresence {
  digit: number;
  at: number;
  cursor: Cursor;
}

/** Those told of one thing. */
function listeners<Told extends unknown[]>() {
  const all = new Set<(...told: Told) => void>();
  return {
    add: (listener: (...told: Told) => void): (() => void) => {
      all.add(listener);
      return () => {
        all.delete(listener);
      };
    },
    tell: (...told: Told): void => all.forEach((listener) => listener(...told)),
    clear: (): void => all.clear(),
  };
}

/** What changes notes, adds some or writes others: with a mark selected their keys do nothing. A button says what it is for. */
const OF_NOTES: ReadonlySet<EditorAction["effect"]> = new Set([
  ...(["duration", "dots", "shorter", "longer", "shorterDotted", "longerDotted", "tuplet", "voice", "rest", "repeat"] as const),
  ...(["fretDigit", "pitch", "drum", "interval", "up", "down", "octaveUp", "octaveDown", "stepUp", "stepDown", "stringUp", "stringDown", "respell", "accidental"] as const),
]);

/** What is typed next where nothing is selected. */
const FIRST_INPUT: InputState = { mode: "normal", value: 4, dots: 0, accidental: null };

export function createEditorSession(doc: Y.Doc, { platform, cursor: from = null, readOnly = false, cursorless = false, hidden: unseen = [], now = () => Date.now() }: EditorSessionOptions): EditorSession {
  // In normal mode a member is on what is selected, a note where there is one: the line a score is opened on is only where the first is looked for.
  let hidden = unseen;
  const start = cursorless ? null : from && onNote(doc, from);
  let cursor = start;
  let selection: Selection | null = null;
  let mark: Mark | null = null;
  /** The last division of the music in the bar of the mark: under another one, a like mark in its place is not that one. */
  let markDivision: string | undefined;
  let input: InputState = { ...FIRST_INPUT, ...(start && durationAt(doc, start)) };
  let typed: Typed | null = null;
  let lastDigit: TypedDigit | null = null;
  /**
   * In normal mode, whether the member put the cursor where there is no note: on another line of a
   * beat, or on a string of a rest, where a digit goes. It stays there whatever others do; anywhere
   * else it keeps to a note.
   */
  let apart = false;
  const isApart = (at: Cursor): boolean => !onANote(doc, at) && (hasNotes(doc, at) || kindAt(doc, at) === "fretted");
  /** While a command runs: the cursor moves once, where the command puts it. */
  let running = false;
  /** The line the cursor had last in each part it was in (docs/spec/commands.md, section 2). */
  const lines = new Map<string, number>(start ? [[start.partId, start.line]] : []);
  const refused = listeners<[]>();
  const hinted = listeners<[SessionHint]>();
  const textAsked = listeners<[TextRequest]>();
  const chordAsked = listeners<[ChordRequest]>();
  const lyricAsked = listeners<[LyricRequest]>();
  const presenceChanged = listeners<[LocalPresence]>();
  const inputChanged = listeners<[InputState]>();
  const history = createHistory<StepPlace>(doc, () => hinted.tell("othersWrote"));

  let toldRefusal = false;
  /** Tell the member, the first time only, that a change was refused because the session is read-only. */
  function refuse(): void {
    if (toldRefusal) return;
    toldRefusal = true;
    refused.tell();
  }

  const commands = createCommands({ doc, lines, hidden: () => hidden, readOnly, hint: hinted.tell, askText: textAsked.tell, askChord: chordAsked.tell, askLyric: lyricAsked.tell, step: history.step, join: history.join });

  /**
   * The cursor was lost: its part or bar went, and the score had no place left to put it (no
   * bars, or no part that can be drawn). It comes back at the start of the score as soon as the
   * score has one again. So it is for a session started with no cursor on a score that has no
   * such place (no bars, or no parts, as two members deleting the last two at once leave it):
   * the cursor comes once a bar or a part does (docs/spec/commands.md, sections 7.3 and 9).
   */
  let stranded = !cursorless && start === null && startOfScore(doc) === null;

  /** A selection on the page: none once it starts or ends in a part it does not show, those between left out of it. */
  const selectionOnPage = (over: Selection): Selection | null => (hidden.includes(over.anchorPartId) || hidden.includes(over.focusPartId) ? null : withoutHidden(over, hidden));

  /** A cursor on the page: from a part it does not show, in the same bar of the first it does. */
  function onPage(at: Cursor): Cursor {
    const partId = hidden.includes(at.partId) ? startOfScore(doc, lines, hidden)?.partId : at.partId;
    if (partId === undefined || partId === at.partId) return at;
    const there = cursorAt(doc, partId, at.barId, lines.get(partId));
    return input.mode === "normal" ? onNote(doc, there) : there;
  }

  const targetNow = (): Cursor | null => cursor && targetOf(doc, cursor, typed, input.mode === "input");
  /** The target told last: a change of the score alone may move it, the cursor staying. */
  let targeted = targetNow();

  /** Put the cursor, the selection and the mode there, and tell of what changed. */
  function putAt(next: Outcome): void {
    let at = cursorless || next.cursor === null ? null : onPage(next.cursor);
    const selected = cursorless || next.selection === null || at !== next.cursor ? null : selectionOnPage(next.selection);
    const held = { ...input, ...next.input };
    if (at === null || selected !== null) held.mode = "normal";
    // A mark in a part the page does not show has gone from it, as the cursor has.
    const there = next.mark != null && at !== null && at === next.cursor && selected === null && held.mode === "normal" ? markNow(docToJson(doc), next.mark) : null;
    // One that starts elsewhere now (a slur another member made longer) takes the cursor there.
    if (there !== null && at !== null && !samePlace(there, at)) at = cursorOfMark(doc, there, at.line);
    // In normal mode the place is what is selected: the next note is as long as that.
    if (held.mode === "normal") Object.assign(held, { accidental: null }, at && durationAt(doc, at));
    const kept = next.typed === undefined ? typed : next.typed;
    typed = at !== null && kept !== null && held.mode === "input" && stillTyped(doc, kept, at) ? kept : null;

    apart = at !== null && isApart(at);
    if (at !== null) {
      stranded = false;
      lines.set(at.partId, at.line);
    } else if (cursor !== null) stranded = true;
    const left = !same(at, cursor) || !same(selected, selection) || !same(there, mark);
    const turned = !same(held, input);
    cursor = at;
    selection = selected;
    mark = there;
    markDivision = mark === null ? undefined : dividedBy(doc, mark.barId);
    if (turned) input = held;
    const target = targetNow();
    const moved = !same(target, targeted);
    targeted = target;
    if (left || moved) presenceChanged.tell({ cursor, selection });
    if (turned) inputChanged.tell(input);
  }

  /** The start of the score, on the line this member had last in that part, and in normal mode on the note there nearest it. */
  function firstPlace(): Cursor | null {
    const at = startOfScore(doc, lines, hidden);
    return at && input.mode === "normal" ? onNote(doc, at) : at;
  }
  /**
   * The cursor on a place that exists, whatever changed the score: once its part or bar is gone,
   * the start of the score (docs/spec/commands.md, section 2).
   */
  const settled = (at: Cursor | null): Cursor | null => at && (settleCursor(doc, at) ?? firstPlace());
  /** `settled`, and for no cursor at all: the start of the score once the cursor was stranded, else still none. */
  const restored = (at: Cursor | null): Cursor | null => (at === null ? (stranded ? firstPlace() : null) : settled(at));
  const settle = (): void => {
    if (running) return;
    const at = restored(cursor);
    const kept = apart && at !== null && isApart(at);
    const isMarkThere = mark !== null && dividedBy(doc, mark.barId) === markDivision;
    putAt({ cursor: at && input.mode === "normal" && !kept ? onNote(doc, at) : at, selection: selection && settleSelection(doc, selection), mark: isMarkThere ? mark : null });
    apart = kept;
  };
  doc.on("afterTransaction", settle);

  /** A change this member made elsewhere than by an action (a panel's own) ends the wait for a second digit. */
  const endWait = (transaction: Y.Transaction): void => {
    if (transaction.origin === LOCAL && !running) lastDigit = null;
  };
  doc.on("beforeTransaction", endWait);

  /** A structural command that changes bars where they are (a tempo, a key, a repeat…): the cursor and the selection stay. */
  const onBars =
    (change: (at: Cursor, selected: Selection | null) => boolean) =>
    ({ cursor: at, selection: selected, mark: on }: Here): Command => ({
      changes: true,
      run: () => (change(at, selected) ? { cursor: at, selection: selected && settleSelection(doc, selected), mark: on } : { cursor: at, selection: selected, mark: on, done: false }),
    });

  /**
   * A setting of a part or of the score (docs/spec/commands.md, section 7): it needs no cursor.
   * The cursor settles where it is, at the start of the score once its part is deleted, with the
   * mark selected; the selection ends. Refused, the member is told why when there is something to tell.
   */
  const setting = (change: () => boolean | string | null): boolean =>
    execute({
      changes: true,
      run: () => {
        const result = change();
        const refusal = result === "tooManyParts" || result === "lastPart";
        if (refusal) hinted.tell(result);
        const at = restored(cursor);
        // Anything but a refusal or a value out of range is done: `addPresetPart` gives the new part's id.
        if (refusal || result === false || result === null) return { cursor: at, selection: selection && settleSelection(doc, selection), mark, done: false };
        return { cursor: at, selection: null, mark };
      },
    });

  /** Run a command, unless it would change the score of a read-only session. True when it ran and did its work. */
  function execute(command: Command | null): boolean {
    // A digit waits for a second one: anything else done ends the wait.
    lastDigit = null;
    if (command === null) return false;
    if ((command.changes || command.leadsToChange) && readOnly) {
      refuse();
      return false;
    }
    const before = cursor && { cursor, typed, mark };
    let next: Outcome = { cursor, selection, mark };
    const run = (): void => {
      running = true;
      try {
        next = command.run();
      } finally {
        running = false;
      }
      putAt(command.changes ? { ...next, cursor: settled(next.cursor) } : next);
    };
    if (command.history) run();
    else {
      history.keep(() => {
        run();
        if (before === null || cursor === null) return null;
        // A step that began input mode, or was typed in it, is one typing goes back to, on both sides of it.
        const typing = input.mode === "input";
        return { before: { ...before, typing }, after: { cursor, typed, mark, typing }, division: next.division };
      });
    }
    if (next.digit !== undefined && cursor !== null) lastDigit = { digit: next.digit, at: now(), cursor, selection };
    command.after?.();
    return next.done !== false;
  }

  /** The digit typed just before, which one more typed now completes: at one place, on one string, within the window. */
  function pendingDigit(): number | null {
    if (lastDigit === null || cursor === null || now() - lastDigit.at > TWO_DIGIT_WINDOW) return null;
    const here = samePlace(lastDigit.cursor, cursor) && lastDigit.cursor.line === cursor.line && same(lastDigit.selection, selection);
    return here ? lastDigit.digit : null;
  }

  /** Run a command chosen by where typing is; none without a cursor. */
  function runHere(choose: (here: Here) => Command): boolean {
    return execute(cursor && choose({ cursor, selection, mark, input, typed, digit: pendingDigit() }));
  }

  /** What an action does now, by its key and by its button. */
  function run(action: EditorAction): boolean {
    if (cursor !== null) return runHere((here) => commands.commandOf(action, here));
    return execute(commands.withoutCursor(action));
  }

  /**
   * Run a command that puts a fragment in (a drop, a range pasted). Refused (a string): the cursor
   * and the selection stay; done: they go where `after` puts them. What the command gave; null
   * when it did not run.
   */
  function runFragment<T extends object | string>(command: (at: Cursor) => T, after: (at: Cursor, result: Exclude<T, string>) => Outcome): T | null {
    let result: T | null = null;
    runHere((here) => ({
      changes: true,
      run: () => {
        const given = command(here.cursor);
        result = given;
        return typeof given === "string" ? { cursor: here.cursor, selection: here.selection, mark: here.mark, done: false } : after(here.cursor, given as Exclude<T, string>);
      },
    }));
    return result;
  }

  /** `EditorSession.drop`: a phrase from the sidebar, and bars pasted. */
  function drop(target: DropTarget, fragment: BarsFragment): Dropped | DropRefusal | null {
    return runFragment(
      () => dropFragment(doc, target, fragment),
      (at) => ({ cursor: at, selection: null }),
    );
  }

  /** What a box or a panel saves on beats it names, one command: the cursor, the selection and the mark stay. False when it is refused. */
  function save(write: () => boolean): boolean {
    if (readOnly) {
      refuse();
      return false;
    }
    // Not a key: a digit typed before it waits for no second one.
    lastDigit = null;
    if (!write()) return false;
    putAt({ cursor, selection: selection && settleSelection(doc, selection), mark });
    return true;
  }

  /** The chord symbol a name typed makes of the one on a beat (`renamedChord`), written there. */
  function nameChord(at: Cursor, typedName: string): boolean {
    const part = partsOf(doc).get(at.partId);
    const kind = partKindOf(part);
    if (part === undefined || kind === undefined) return false;
    return setChord(doc, at, renamedChord(chordAt(doc, at) ?? undefined, typedName, chordTuning({ kind, tuning: tuningOf(part) })));
  }

  /** The next beat of a voice, or the previous one, where a chord symbol can stand: a rest too, in bars where the voice is drawn. Null when there is none. */
  function chordPlaceBeside(from: Cursor, by: 1 | -1): Cursor | null {
    for (let at = from; ; ) {
      const next = moveByBeat(doc, at, by);
      if (samePlace(next, at)) return null;
      if (chordAt(doc, next) !== null) return next;
      at = next;
    }
  }

  /** The box of lyrics mode on a beat, in a verse, with what is there. */
  const lyricRequest = (at: Cursor, field: LyricField): LyricRequest => ({ cursor: at, field, lyric: lyricAt(doc, at, field) ?? "" });

  /**
   * Save what is typed in the box of lyrics mode, one command: on its beat, or, when it has characters
   * sung one by one, on a note each, what is over on the last. Where the beat has several of them
   * already (from a file, or past the last note) they stay together: the member only edits them, and
   * the lyrics of the notes after are not theirs to give way. The next beat sung, null when there is
   * none; false, and nothing saved, for one too long.
   */
  function sing({ cursor: at, field, lyric }: LyricRequest, typedLyric: string | null, joined: boolean): Cursor | null | false {
    const whole = typedLyric !== null && joined ? `${typedLyric}-` : typedLyric;
    const syllables = whole === null || typedLyric === lyric || sungApart(lyric).length > 1 ? [] : sungApart(whole);
    const notes = syllables.length > 1 ? countSung(doc, at, true) : 0;
    if (notes === 0) return setLyric(doc, at, whole, field) && sungBeatFrom(doc, at, "next");
    const placed = syllables.length > notes ? [...syllables.slice(0, notes - 1), syllables.slice(notes - 1).join("")] : syllables;
    const { written, last, next } = spreadLyrics(doc, at, placed, field, true);
    return written > 0 && (next ?? last);
  }

  /** What the dialog of lyrics puts its text on: the selection, but of everything selected, which starts in the first part whichever one the cursor is in, what the cursor's voice has. */
  function sungSelection(): Selection | null {
    if (selection === null || cursor === null || !same(selection, selectAll(doc, hidden))) return selection;
    const kind = kindAt(doc, cursor);
    if (kind === undefined || !takesWords(kind)) return selection;
    const { partId, voice } = cursor;
    return { ...selection, anchorPartId: partId, anchorVoice: voice, focusPartId: partId, focusVoice: voice };
  }

  /** What a copy takes: the selection, else the note Delete would take (`targetOf`); not a mark by itself, which has no place in a score without its beat. */
  function taken(): Fragment | undefined {
    if (mark !== null) return undefined;
    if (selection !== null) return fragmentOfSelection(doc, selection);
    return cursor === null ? undefined : fragmentOfNote(doc, targetBeats(doc, cursor, typed, input));
  }

  return {
    get cursor() {
      return cursor;
    },
    get selection() {
      return selection;
    },
    get mark() {
      return mark;
    },
    get target() {
      return targetNow();
    },
    get tied() {
      return mark?.kind === "tie" || (cursor !== null && input.mode === "normal" && isTied(doc, cursor, selection));
    },
    hide(partIds) {
      if (partIds.join() === hidden.join()) return;
      hidden = [...partIds];
      settle();
    },
    get input() {
      return input;
    },
    onInput: inputChanged.add,
    get canUndo() {
      return !readOnly && history.state().canUndo;
    },
    get canRedo() {
      return !readOnly && history.state().canRedo;
    },
    onHistory(listener) {
      return readOnly ? () => {} : history.onChange(listener);
    },
    presence: () => ({ cursor, selection }),
    onPresence: presenceChanged.add,
    press(key) {
      // A part whose kind cannot be read has no note keys (docs/spec/schema.md, section 11); nor has no cursor.
      const binding = matchKey(key, platform, cursor === null ? undefined : partKindOf(partsOf(doc).get(cursor.partId)));
      if (binding?.action === undefined) return false;
      const { action } = binding;
      // Without a cursor, only what can bring one back runs (undo, redo, a bar added): any other key is left alone.
      if (cursor === null && (commands.withoutCursor(action) === null || (cursorless && action.effect === "appendBar"))) return false;
      // With a mark selected no key changes its note, which is not what is shown as selected.
      if (mark !== null && OF_NOTES.has(action.effect)) return true;
      // Held down, only what goes step by step runs again; the repeats of the others are still not the browser's.
      if (key.repeat !== true || binding.repeat) run(action);
      return true;
    },
    run,
    moveTo(next, { extend = false, bar = false } = {}) {
      // A click is not the second digit of a fret.
      lastDigit = null;
      if (next === null) {
        putAt({ cursor: null, selection: null });
        return;
      }
      const to = settleCursor(doc, next) ?? next;
      // Where the click before was, in input mode the note just written.
      const from = typed?.written ?? cursor;
      const extended = extend && from !== null ? extendSelection(selection, from, to, bar ? "bar" : "beat") : null;
      putAt({ cursor: to, selection: extended ?? (bar ? selectBars(to) : null), typed: null });
    },
    selectMark(next) {
      lastDigit = null;
      const there = markNow(docToJson(doc), next);
      const at = there && cursorOfMark(doc, there, lines.get(there.partId) ?? startLine(kindAt(doc, there)));
      if (at === null) return false;
      putAt({ cursor: at, selection: null, mark: there, typed: null, input: { mode: "normal" } });
      return mark !== null;
    },
    placeNote(cursorThere, options = {}) {
      if (readOnly) refuse();
      if (input.mode === "normal") return false;
      return runHere((here) => commands.placeNote(cursorThere, options, here));
    },
    noteOn: commands.noteOn,
    onRefused: refused.add,
    onHint: hinted.add,
    onEditText: textAsked.add,
    setText: (at, text) => save(() => textAt(doc, at) !== null && setText(doc, at, text)),
    onEditChord: chordAsked.add,
    pressChord(request, typedName, key) {
      const effect = chordEntryEffectOf(key, platform);
      if (effect === null) return null;
      if (effect === "cancelEntry") return "leave";
      // A name left as it was is not written: another member's since stays.
      const isLeft = typedName.trim() === request.name;
      // The beat went meanwhile, by another member: there is nothing to save on.
      if (chordAt(doc, request.cursor) === null) return isLeft ? "leave" : "gone";
      if (!save(() => isLeft || nameChord(request.cursor, typedName))) return readOnly ? "leave" : "stay";
      if (effect === "saveEntry") return "leave";
      const next = onNote(doc, chordPlaceBeside(request.cursor, effect === "nextChord" ? 1 : -1) ?? request.cursor);
      putAt({ cursor: next, selection: null, typed: null, input: { mode: "normal" } });
      return { cursor: next, name: chordAt(doc, next)?.name ?? "" };
    },
    chordAt: (at) => chordAt(doc, at),
    setChord: (at, chord) => save(() => setChord(doc, at, chord)),
    nameChord: (at, typedName) => save(() => nameChord(at, typedName)),
    setLyric: (at, lyric, field) => save(() => setLyric(doc, at, lyric, field)),
    onEditLyric: lyricAsked.add,
    pressLyric(request, typed, key) {
      const { field } = request;
      const effect = lyricEntryEffectOf(key, platform);
      if (effect === null) return null;
      if (effect === "cancelEntry") return "leave";
      // Delete in a box with something in it deletes what is typed there.
      if (effect === "removeSyllable" && typed !== "") return null;
      if (readOnly) {
        refuse();
        return "leave";
      }
      const there = lyricAt(doc, request.cursor, field);
      // The beat went meanwhile, by another member: there is nothing to save on, nor to go on from.
      if (there === null) return typed === request.lyric ? "leave" : "gone";
      const by = effect === "nextVerse" ? 1 : effect === "previousVerse" ? -1 : 0;
      const verse = LYRIC_FIELDS[LYRIC_FIELDS.indexOf(field) + by];
      if (verse === undefined) return "nothing";
      // Not a key of the score: a digit typed before it waits for no second one.
      lastDigit = null;
      const goesOn = by === 0 && effect !== "saveEntry";
      // Left as it was, it is not written: another member's since stays.
      const isLeft = typed === request.lyric && there !== request.lyric && (effect === "nextSyllable" || !goesOn);
      let sung: Cursor | null = null;
      // Nothing was typed, and nothing taken away: a melisma is what Space puts there.
      if (!isLeft && (goesOn || typed !== "" || there)) {
        const saved = sing(request, effect === "removeSyllable" ? null : typed, effect === "joinSyllable");
        if (saved === false) return "stay";
        sung = saved;
      } else if (goesOn) sung = sungBeatFrom(doc, request.cursor, "next");
      const next = goesOn && sung ? onNote(doc, sung) : null;
      putAt({ cursor: next ?? cursor, selection: null });
      // On the last note the box stays, as in MuseScore: words typed on would be notes and commands of the score.
      if (goesOn) return lyricRequest(next ?? request.cursor, field);
      return by === 0 ? "leave" : lyricRequest(request.cursor, verse);
    },
    pasteLyrics({ cursor: from, field }, text) {
      const syllables = splitLyrics(text);
      if (syllables.length < 2) return null;
      if (readOnly) {
        refuse();
        return null;
      }
      if (lyricAt(doc, from, field) === null) return "gone";
      lastDigit = null;
      const { written, left, last, next } = spreadLyrics(doc, from, syllables, field, true);
      const on = onNote(doc, next ?? last ?? from);
      putAt({ cursor: on, selection: null });
      return { next: lyricRequest(on, field), written, left };
    },
    lyricsPlace() {
      const from = sungSelection() ?? targetNow();
      const kind = from && kindAt(doc, { partId: "kind" in from ? from.anchorPartId : from.partId });
      return from == null || kind == null || !takesWords(kind) ? null : { from, notes: countSung(doc, from), start: firstSung(doc, from) };
    },
    spreadLyrics(from, text, field) {
      let spread: SpreadLyrics | null = null;
      save(() => {
        const { written, left } = spreadLyrics(doc, from, splitLyrics(text), field);
        spread = { written, left };
        return true;
      });
      return spread;
    },
    copy() {
      const fragment = taken();
      return fragment === undefined ? null : clipboardText(fragment);
    },
    cut() {
      if (cursor === null) return null;
      const fragment = taken();
      if (fragment !== undefined && readOnly) {
        refuse();
        return null;
      }
      if (fragment === undefined) return null;
      run({ effect: "delete" });
      return clipboardText(fragment);
    },
    paste(text) {
      if (cursor === null) return null;
      // A Viewer is told they cannot change the score, whatever the clipboard holds.
      if (readOnly) {
        refuse();
        return null;
      }
      // A digit typed before a paste, one refused too, waits for no second one.
      lastDigit = null;
      const fragment = fragmentOfClipboard(text);
      if (fragment === undefined) return "nothing";
      const start = selection && pasteStart(docToJson(doc), selection);
      const target = start == null ? typingAt(doc, cursor, typed) : { ...cursor, ...start, ...(onStaffOf(start, cursor) && { voice: cursor.voice }) };
      // Typing stopped at the end of the score: none of it has a place, and the last note stays.
      if (target === null) return { hints: ["cutAtEnd"] };
      // Bars replace bars as a drop does, from the bar there of its part.
      if (isBarsFragment(fragment)) {
        const dropped = drop({ partId: target.partId, barId: target.barId }, fragment);
        return dropped === null || typeof dropped === "string" ? dropped : { hints: dropped.hints };
      }
      const typing = input.mode === "input";
      const result = runFragment(
        () => pasteRange(doc, target, fragment, hidden),
        (at, pasted): Outcome => {
          const selected = typing || pasted.selection === null ? null : settleSelection(doc, pasted.selection);
          if (selected !== null) return { cursor: focusOf(doc, selected, at, lines), selection: selected };
          return { cursor: typing ? pasted.cursor : onNote(doc, pasted.written), selection: null, typed: null };
        },
      );
      return result === null || typeof result === "string" ? result : { hints: result.hints };
    },
    insertBar(side) {
      return run({ effect: side === "before" ? "insertBarBefore" : "insertBarAfter" });
    },
    appendBar() {
      return run({ effect: "appendBar" });
    },
    deleteBars() {
      return run({ effect: "deleteBars" });
    },
    setTimeSig(timeSig) {
      return runHere(({ cursor: at, selection: selected, mark: on }) => ({
        changes: true,
        run: () => {
          const done = setTimeSig(doc, at, selected, timeSig);
          if (done === null || typeof done === "string") {
            if (done !== null) hinted.tell(done);
            return { cursor: at, selection: selected, mark: on, done: false };
          }
          if (done.marksMoved) hinted.tell("barMarksMoved");
          const { selection, division } = done;
          if (division === undefined) return { cursor: at, selection, mark: on };
          return { cursor: placeNow(division, at), selection, mark: on && placeNow(division, on), typed: null, division };
        },
      }));
    },
    setTempo(tempo) {
      return runHere(onBars((at) => setTempo(doc, at, tempo)));
    },
    setKeySig(keySig) {
      return runHere(onBars((at) => setKeySig(doc, at, keySig)));
    },
    setSection(section) {
      return runHere(onBars((at) => setSection(doc, at, section)));
    },
    setRepeat(change) {
      return runHere(onBars((at, selected) => setRepeat(doc, at, selected, change)));
    },
    setVoltas(passes) {
      return runHere(onBars((at, selected) => setVoltas(doc, at, selected, passes)));
    },
    toggleAnacrusis() {
      return runHere(onBars((at) => toggleAnacrusis(doc, at)));
    },
    addPart(preset, tuning) {
      return setting(() => addPresetPart(doc, preset, tuning));
    },
    deletePart(partId) {
      return setting(() => deletePart(doc, partId));
    },
    movePart(partId, after) {
      return setting(() => movePart(doc, partId, after));
    },
    setPartName(partId, name) {
      return setting(() => setPartName(doc, partId, name));
    },
    setTuning(partId, tuning) {
      return setting(() => setTuning(doc, partId, tuning));
    },
    setCapo(partId, capo) {
      return setting(() => setCapo(doc, partId, capo));
    },
    setProgram(partId, program) {
      return setting(() => setProgram(doc, partId, program));
    },
    setClef(partId, staff, clef) {
      return setting(() => setClef(doc, partId, staff, clef));
    },
    setTitle(title) {
      return setting(() => setTitle(doc, title));
    },
    setArtist(artist) {
      return setting(() => setArtist(doc, artist));
    },
    replaceScore(version) {
      return setting(() => {
        try {
          replaceScore(doc, version);
          return true;
        } catch {
          // Brought to this schema by the server already: a version that still cannot be read changes nothing.
          return false;
        }
      });
    },
    drop,
    destroy() {
      doc.off("afterTransaction", settle);
      doc.off("beforeTransaction", endWait);
      for (const each of [refused, hinted, textAsked, chordAsked, lyricAsked, presenceChanged, inputChanged]) each.clear();
      history.destroy();
    },
  };
}
