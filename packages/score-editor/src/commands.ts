// What each action of a member does (docs/spec/commands.md), in the two
// modes and on each kind of part: which command of the model it runs, where that leaves the cursor
// and the selection, and what is typed next. A key and its button both come here.
import {
  type Accidental,
  addInterval,
  addIntervalOnSelection,
  addNotes,
  appendBar,
  articulationToggle,
  type BarRefusal,
  beatsIn,
  bendCycle,
  BEND_SEMITONES,
  type BeatChange,
  changeBeatAt,
  changeBeatsOnSelection,
  changeLengthAt,
  changeLengths,
  changeBeatsOfMark,
  changeLengthTyped,
  changesMark,
  chordAt,
  cursorOfMark,
  type Cursor,
  DEFAULT_KEY_SIG,
  defaultSpelling,
  deleteAt,
  deleteBarsAt,
  deleteSelection,
  type Division,
  docToJson,
  dotToggle,
  dottedStep,
  drawnBeatAt,
  DRUM_PIECES,
  type DrumPieceName,
  durationStep,
  dynamicCycle,
  enterNote,
  extendSelection,
  fermataToggle,
  graceToggle,
  hairpinToggle,
  harmonicCycle,
  insertBarAt,
  inTuplet,
  type LengthChange,
  lengthTo,
  LOCAL,
  LYRIC_FIELDS,
  lyricAt,
  type LyricField,
  makeTupletAt,
  type Mark,
  type MarkRefusal,
  MAX_FRET,
  moveByBar,
  moveByBeat,
  moveByLine,
  moveByNote,
  moveByStaff,
  moveChords,
  moveNotesAt,
  moveNotesToVoice,
  moveNotesOnSelection,
  type MoveRefusal,
  moveToBarEnd,
  moveToBarStart,
  moveToScoreEnd,
  moveToScoreStart,
  moveToVoice,
  naturalAt,
  noteKeysAt,
  type NoteLetter,
  type NoteJSON,
  type NoteMove,
  type NoteToggle,
  onNote,
  type PartRefusal,
  placeNow,
  type PlainDuration,
  type RangeHint,
  type RangeRefusal,
  readMarks,
  type RebarRefusal,
  removeMark,
  removeTuplet,
  repeatAt,
  scaleLengths,
  selectAll,
  type Selection,
  type SelectionRange,
  selectionRange,
  type SelectionStep,
  setDynamic,
  setFret,
  sameMark,
  settleCursor,
  settleSelection,
  slapPopCycle,
  slideInCycle,
  slideOutCycle,
  slurToggle,
  staffAndVoiceOf,
  startOfScore,
  strokeCycle,
  sungBeatFrom,
  takesWords,
  techniqueToggle,
  textAt,
  tieNotes,
  toggleDiagrams,
  toggleKeysAt,
  toggleNotesOfMark,
  toggleOnSelection,
  type TupletRefusal,
  VOICE_NOT_OFFERED,
  voiceKey,
  writeBeat,
  writeTied,
  type Written,
} from "@studio/score-model";
import type * as Y from "yjs";

import type { EditorAction, InputState } from "./actions";
import type { PlacesOf } from "./history";
import { noteSetter, slapPopSetter, strokeSetter } from "./marks";
import { drawnIn, durationAt, focusOf, hasNotes, kindAt, onANote, placeAfter, samePlace, selectionOver, startOf, targetBeats, targetOf, type Typed, typingAt } from "./places";

/**
 * What the shell tells the member about an action that did nothing, or not all of it:
 * - `oneVoice`: a fretted part has one voice (docs/spec/commands.md, section 3);
 * - `endOfScore`: typing stopped at the end of the score, where no bar is added by itself;
 * - why no bar was added or deleted (`BarRefusal`), no part (`PartRefusal`), no tuplet made
 *   (`TupletRefusal`), a note not taken to the string beside (`MoveRefusal`), or what is selected
 *   not repeated (`RangeRefusal`), or not all of it, or on other strings (`RangeHint`);
 * - why the mark selected was not taken away (`MarkRefusal`);
 * - why music was not divided into bars of another time signature (`RebarRefusal`), or `barMarksMoved`:
 *   what was written on its bars is on others now, or gone (docs/spec/commands.md, section 6);
 * - `othersWrote`: undo or redo left a bar or a part that another member wrote in, or it came back (docs/spec/commands.md, section 9).
 */
export type SessionHint = "oneVoice" | "endOfScore" | "othersWrote" | "barMarksMoved" | BarRefusal | PartRefusal | TupletRefusal | MoveRefusal | RangeRefusal | RangeHint | MarkRefusal | RebarRefusal;

/**
 * Enter on a beat (docs/spec/keymap.md, 6.1): the shell opens a box there for its text, filled
 * with the text it holds (empty for none), and gives what is typed to `setText`.
 */
export interface TextRequest {
  cursor: Cursor;
  text: string;
}

/**
 * The chord symbol of a beat (docs/spec/keymap.md, 6.3): the shell keeps a box beside it, filled
 * with the name it has (empty for none), and hands the box's keys to `pressChord`.
 */
export interface ChordRequest {
  cursor: Cursor;
  name: string;
}

/**
 * Lyrics mode on a beat (docs/spec/keymap.md, 6.2): the shell keeps a box beside it, filled with
 * the syllable the beat holds in the verse sung (empty for none or a melisma), and hands the box's
 * keys to `pressLyric`.
 */
export interface LyricRequest {
  cursor: Cursor;
  /** The verse. */
  field: LyricField;
  lyric: string;
}

/** Where typing is when a command is chosen. */
export interface Here {
  cursor: Cursor;
  /** Only ever in normal mode: in input mode the place is the cursor. */
  selection: Selection | null;
  /** The mark selected, in normal mode, on whose first beat the cursor is. */
  mark: Mark | null;
  input: InputState;
  /** The beat just written, when the cursor has just gone on from it. */
  typed: Typed | null;
  /** The digit typed just before at this place, which one more makes a two-digit fret of; null once too long ago. */
  digit: number | null;
}

/** Where typing was before or after a step, as it is kept with it. */
export interface StepPlace extends Pick<Here, "cursor" | "typed" | "mark"> {
  /** Whether the step was typed in input mode, or began it. */
  typing: boolean;
}

/** Where a command leaves typing; `done: false` when it did not do its work (refused, or a value out of range). */
export interface Outcome {
  cursor: Cursor | null;
  selection: Selection | null;
  /** The mark selected, while it is there; left out for none. */
  mark?: Mark | null;
  /** Left out: as it was, as long as it is still true. */
  typed?: Typed | null;
  input?: Partial<InputState>;
  /** A digit that may be the first of two. */
  digit?: number;
  /** Music it divided into other bars, to undo it whatever others write in it. */
  division?: Division | undefined;
  done?: false;
}

/** What an action does here and now. */
export interface Command {
  /** Whether it changes the score: refused while read-only. */
  changes: boolean;
  /** It changes nothing itself, but asks for a change the member makes next (a text box, input mode): refused while read-only all the same. */
  leadsToChange?: true;
  /** It takes back a step or does one again: it makes none of its own. */
  history?: true;
  run(): Outcome;
  /** What it does once the cursor is where it put it (Shift+Enter asks for the box of lyrics mode then). */
  after?(): void;
}

/** Where a note is put with the mouse in input mode (`EditorSession.placeNote`). */
export interface PlaceOptions {
  /** Written over the beat there (Shift held), as in MuseScore; left out, added to one that lasts as long as the duration chosen. */
  replace?: boolean;
}

/** What the commands need of their session. */
export interface Desk {
  doc: Y.Doc;
  /** The line the cursor had last in each part (docs/spec/commands.md, section 2). */
  lines: ReadonlyMap<string, number>;
  /** The parts this member's page does not show: no move goes there, and no command on several staves (docs/spec/views.md, section 6). */
  hidden(): readonly string[];
  /** Whether the score may not be changed: what would change it is refused, and what may also be a move is one. */
  readOnly: boolean;
  hint(said: SessionHint): void;
  askText(request: TextRequest): void;
  askChord(request: ChordRequest): void;
  askLyric(request: LyricRequest): void;
  /** Undo or redo this member's last step. */
  step(effect: "undo" | "redo"): PlacesOf<StepPlace> | null;
  /** Run a change that joins the undo step of the one before. */
  join(change: () => void): void;
}

export interface Commands {
  commandOf(action: EditorAction, here: Here): Command;
  /**
   * What an action does when there is no cursor: its part and every bar gone, as when two members
   * each delete one of the last two bars. Only undo, redo and +bar do something, so that such a
   * score can be brought back (docs/spec/commands.md, section 9); null for any other.
   */
  withoutCursor(action: EditorAction): Command | null;
  placeNote(at: Cursor, options: PlaceOptions, here: Here): Command;
  noteOn(at: Cursor): PlacedNote | null;
}

/** What a click in input mode writes that the place alone does not say (`EditorSession.noteOn`). */
export type PlacedNote = { fret: number } | { piece: DrumPieceName };

const PIECES = Object.entries(DRUM_PIECES) as [DrumPieceName, (typeof DRUM_PIECES)[DrumPieceName]][];

const sameLength = (a: PlainDuration, b: PlainDuration): boolean => a.value === b.value && a.dots === b.dots;
const plain = ({ value, dots }: PlainDuration): PlainDuration => ({ value, dots });

/** Whether two selections are of the same time: they are of the same staves here. */
const sameRange = (a: SelectionRange | null, b: SelectionRange | null): boolean => a !== null && b !== null && sameEnd(a.from, b.from) && sameEnd(a.to, b.to);
const sameEnd = (a: SelectionRange["from"], b: SelectionRange["from"]): boolean => a.barId === b.barId && a.at === b.at;

/** What a member worked on at `cursor` where a step left them: the beat just written when that is the one, else what the cursor was on. */
const workedOn = ({ cursor, typed }: StepPlace, on: Cursor): Cursor => (typed?.stays === false && samePlace(typed.written, on) ? typed.written : cursor);

export function createCommands({ doc, lines, hidden, readOnly, hint, askText, askChord, askLyric, step, join }: Desk): Commands {
  /** The fret typed last, and the drum piece entered last by key or button: what the mouse puts on a string, or on a line several pieces share. */
  let lastFret = 0;
  let lastPiece: DrumPieceName = "kick";

  const settled = (cursor: Cursor): Cursor => settleCursor(doc, cursor) ?? cursor;

  const stepBack = (effect: "undo" | "redo", here: Here | null, cursorless: () => Cursor | null): Command => ({
    changes: true,
    history: true,
    run() {
      const kept = step(effect);
      if (here === null) return { cursor: cursorless(), selection: null };
      // Music divided into other bars goes along with its time.
      const moved = <Place extends { barId: string; at: string }>(place: Place): Place => (kept?.division ? placeNow(kept.division, place) : place);
      const cursor = moved(here.cursor);
      if (here.input.mode === "normal") {
        // The cursor is on what is selected, which stays so: on the note the step moved, or took out of its chord, it goes along to the line that note is back on.
        const [from, to] = [kept?.from, kept?.to].map((place) => place && workedOn(place, cursor));
        const along = from && to && samePlace(from, cursor) && from.line === cursor.line && samePlace(to, cursor);
        // A mark the step took away is selected again, as before it.
        const mark = (kept && samePlace(kept.from.cursor, here.cursor) && kept.to.mark) || (here.mark && moved(here.mark));
        return { cursor: onNote(doc, settled(along ? to : cursor)), selection: null, mark };
      }
      // Typing goes on from where the step was typed.
      const to = kept?.to.typing ? kept.to : null;
      return { cursor: settled(to?.cursor ?? cursor), selection: null, typed: to?.typed ?? null };
    },
  });

  /**
   * Where typing goes on after something is written, in input mode from then on: at the next place,
   * but on a TAB, where the cursor stays on a note, for another string to be added to it.
   */
  const goneOn = ({ cursor: next, written }: Written, duration: PlainDuration, rest = false): Outcome => {
    const typedOn: Partial<InputState> = { mode: "input", ...duration };
    const after = settled(next);
    if (kindAt(doc, written) === "fretted") return { cursor: rest ? after : written, selection: null, typed: rest ? null : { written, after, rest, stays: true }, input: typedOn };
    return {
      cursor: after,
      selection: null,
      typed: { written: rest ? written : onNote(doc, written), after, rest, stays: false },
      // The accidental was for one note.
      input: rest ? typedOn : { ...typedOn, accidental: null },
    };
  };

  function commandOf(action: EditorAction, here: Here): Command {
    const { cursor: at, selection: selected, mark, input, typed } = here;
    const typing = input.mode === "input";
    const kind = kindAt(doc, at);

    /** What a command works on without a selection. */
    const target = targetOf(doc, at, typed, typing);

    const beats = (): Cursor[] => targetBeats(doc, at, typed, input);

    const stay: Outcome = { cursor: at, selection: selected, mark, done: false };
    const nothing: Command = { changes: true, run: () => stay };
    const change = (run: () => Outcome): Command => ({ changes: true, run });

    /** The selected note in normal mode, as after a move there; in input mode the line is where the next note goes. */
    const landed = (cursor: Cursor): Cursor => (typing ? cursor : onNote(doc, cursor));

    /** A move: it ends the selection. */
    const move = (run: (from: Cursor) => Cursor): Command => ({ changes: false, run: () => ({ cursor: landed(run(at)), selection: null }) });
    /** Alt+↑ and Alt+↓: from the note worked on, to another of the beat just written while there is one: typing goes on after it. */
    const toNote = (by: 1 | -1): Command => {
      if (typed === null) return move((from) => moveByNote(doc, from, by, lines, hidden()));
      return {
        changes: false,
        run: () => {
          const next = moveByNote(doc, target, by, lines, hidden());
          return samePlace(next, target) ? marked(next) : { cursor: next, selection: null };
        },
      };
    };
    /** ↑ and ↓ where they go from line to line. */
    const moveLine = (by: 1 | -1): Command => ({ changes: false, run: () => ({ cursor: moveByLine(doc, at, by), selection: null }) });

    /** Where the cursor is once out of input mode: on the note just written, which is then the one selected. */
    const left = (): Cursor => (typing ? onNote(doc, typed?.stays === false ? typed.written : at) : at);

    /** A move with Shift held: the selection is extended to where the cursor goes; it is what is worked on then, not typed over. */
    const extend = (by: SelectionStep, run: (from: Cursor) => Cursor): Command => ({
      changes: false,
      run: () => {
        const from = left();
        const to = onNote(doc, run(from));
        return { cursor: to, selection: extendSelection(selected, from, to, by) };
      },
    });

    /** Where typing stands after a command on `target` that left the cursor at `next`, a mark selected still so: on the line it went to, going on from the same place. */
    const marked = (next: Cursor): Outcome => {
      if (typed === null) return { cursor: next, selection: null, mark };
      return { cursor: { ...at, line: next.line }, selection: null, typed: { ...typed, written: typed.rest ? typed.written : onNote(doc, next) } };
    };

    /** A command that works on the selection when there is one, which then stays, else on `target`. */
    const selectionOrTarget = (onSelected: (selection: Selection) => Cursor, onTarget: (cursor: Cursor) => Cursor): Command =>
      change(() => (selected === null ? marked(onTarget(target)) : { cursor: onSelected(selected), selection: settleSelection(doc, selected) }));

    /** A command on the mark selected, which stays so while it is there. */
    const changeMark = (run: () => void): Command => change(() => (run(), { cursor: at, selection: null, mark }));

    /** Take the mark selected away (docs/spec/commands.md, 4.1); one that has to be there stays, and the member is told why. */
    const takeAway = (taken: Mark): Command =>
      change(() => {
        const refusal = removeMark(doc, docToJson(doc), taken, hidden());
        if (refusal === null) return { cursor: onNote(doc, settled(at)), selection: null };
        hint(refusal);
        return stay;
      });

    /** A change of whole beats (docs/spec/commands.md, 5.4), those of the mark selected when it is a change of that. */
    const changeBeats = <D>(beatChange: BeatChange<D>): Command => {
      if (mark !== null && changesMark(beatChange.field, mark)) return changeMark(() => changeBeatsOfMark(doc, docToJson(doc), mark, beatChange));
      return selectionOrTarget(
        (selection) => changeBeatsOnSelection(doc, selection, at, beatChange),
        (cursor) => changeBeatAt(doc, cursor, beatChange),
      );
    };

    /** A change of the chord symbols there are (docs/spec/commands.md, 5.5); not done where there is none, or only on drums. */
    const changeChords = <D>(beatChange: BeatChange<D>): Command => {
      let found = false;
      const { run } = changeBeats({
        ...beatChange,
        decide(seen) {
          found = seen.some((beat) => beat.markings.chord !== undefined && takesWords(beat.kind));
          return beatChange.decide(seen);
        },
      });
      return change(() => {
        const outcome = run();
        return found ? outcome : stay;
      });
    };

    /**
     * A technique (docs/spec/commands.md, 5.4): on every note of the selection, else on the notes of
     * the cursor's line (`noteKeysAt`), where dead may make one; on those of the mark selected when
     * it is of that technique.
     */
    const toggleNotes = <D>(toggle: NoteToggle<D>): Command => {
      if (mark !== null && changesMark(toggle.field, mark)) return changeMark(() => toggleNotesOfMark(doc, docToJson(doc), mark, toggle));
      return selectionOrTarget(
        (selection) => toggleOnSelection(doc, selection, at, toggle),
        (cursor) => {
          const keys = noteKeysAt(doc, cursor);
          return keys.length === 0 ? cursor : toggleKeysAt(doc, cursor, keys, toggle);
        },
      );
    };

    /** A change of the pitch, the string or the spelling of notes; refused, the member is told why. */
    const moveNotes = (noteMove: NoteMove): Command =>
      change(() => {
        const next = selected === null ? moveNotesAt(doc, target, noteMove) : moveNotesOnSelection(doc, selected, at, noteMove);
        if (next === "noString") {
          hint(next);
          return stay;
        }
        return selected === null ? marked(next) : { cursor: next, selection: settleSelection(doc, selected) };
      });

    /**
     * A key of lengths: of the next note in input mode; in normal mode of what is selected, and so of
     * the next note too. One that goes step by step (`scales`) makes all of a selection shorter or
     * longer as one passage; one that says a length gives it to each beat where it is.
     */
    const changeLength = (lengthChange: LengthChange, scales = false): Command => {
      const own = plain(input);
      const next = lengthChange([own])(own);
      if (typing) return { changes: false, run: () => ({ cursor: at, selection: null, input: next }) };
      return change(() => {
        if (selected === null) changeLengthAt(doc, at, lengthChange);
        else if (scales && beatsIn(doc, selected).length > 0) {
          const scaled = scaleLengths(doc, selected, lengthChange);
          if (scaled === null) return stay;
          if (typeof scaled === "string") {
            hint(scaled);
            return stay;
          }
          scaled.hints.forEach(hint);
          const again = scaled.selection && settleSelection(doc, scaled.selection);
          return { cursor: again === null ? at : focusOf(doc, again, at, lines), selection: again, input: next };
        } else changeLengths(doc, selected, lengthChange);
        return { cursor: at, selection: selected && settleSelection(doc, selected), input: next };
      });
    };

    /**
     * Shift+Q and Shift+W in input mode, as in MuseScore: the beat worked on, or the rest, a step
     * shorter or longer, the next note as long, typing going on after it. Where nothing is written
     * yet, only the length of the next note.
     */
    const stepTyped = (by: 1 | -1): Command => {
      const drawn = drawnBeatAt(doc, target);
      if (!drawn?.stored) return changeLength(dottedStep(by));
      return change(() => {
        const written = changeLengthTyped(doc, beats(), by);
        // An accidental chosen for the next note stays chosen.
        return written === null ? stay : { ...goneOn(written, written.duration, drawn.rest), input: written.duration };
      });
    };

    /** Where something is written; without a place, at the end of the score, the member is told. */
    const orAtEnd = (place: Cursor | null): Cursor | null => {
      if (place === null) hint("endOfScore");
      return place;
    };
    /** Where a note is typed: at the cursor; started on a selection, at its start. */
    const typingPlace = (): Cursor | null => (selected === null ? orAtEnd(typingAt(doc, at, typed)) : startOf(doc, selected, at));
    /** How long a note typed at a place is: as chosen in input mode, else as what is there. */
    const lengthTyped = (start: Cursor): PlainDuration => plain(typing ? input : (durationAt(doc, start) ?? input));

    const write = (run: (start: Cursor, duration: PlainDuration) => Written | null, rest = false): Command =>
      change(() => {
        const start = typingPlace();
        if (start === null) return stay;
        const duration = lengthTyped(start);
        const written = run(start, duration);
        return written === null ? stay : goneOn(written, duration, rest);
      });

    /**
     * A letter with Shift: its note added to the beat just written, or to the one at the cursor.
     * There is no chord on a rest: it is the letter without Shift then, as in MuseScore.
     */
    const addToChord = (add: (chord: Cursor) => Cursor | null, otherwise: Command): Command =>
      hasNotes(doc, target)
        ? change(() => {
            const next = add(target);
            return next === null ? stay : { ...marked(next), input: { accidental: null } };
          })
        : otherwise;

    const enterPitch = (letter: NoteLetter, chord: boolean): Command => {
      const accidental = typing ? input.accidental : null;
      const alone = write((start, duration) => enterNote(doc, start, letter, duration, { accidental }));
      return chord ? addToChord((cursor) => enterNote(doc, cursor, letter, plain(input), { chord, accidental })?.written ?? null, alone) : alone;
    };

    const enterDrum = (piece: DrumPieceName, chord: boolean): Command => {
      if (kind !== "percussion") return nothing;
      const alone = write((start, duration) => writeBeat(doc, inVoiceOf(piece, start), duration, pieceNote(piece)));
      const entered = chord ? addToChord((cursor) => addPiece(cursor, piece), alone) : alone;
      return change(() => {
        lastPiece = piece;
        return entered.run();
      });
    };

    /** Set every fret of the notes selected; false when no note there has one. A dead note without one gets it only as the one note selected, where that is `alone`. */
    const setSelectedFrets = (selection: Selection, fret: number, alone = false): boolean => {
      let found = false;
      let one = false;
      toggleOnSelection<void>(doc, selection, at, {
        field: "fret",
        decide: (seen) => {
          one = alone && seen.length === 1;
          found = one || seen.some((note) => note.fret !== undefined);
        },
        // Written though it is that fret already: a second digit joins the undo step of the first.
        turn: (stored) => (stored?.fret === undefined && !one ? (stored ?? null) : { ...stored, fret }),
      });
      return found;
    };

    /** A note typed on the cursor's string: added to the beat there when that lasts as long as the duration chosen, else written over it (docs/spec/commands.md, 5.1); `add` puts it on the beat, on whose string there may be a note, or one reading leaves out. */
    const typeOnString = (start: Cursor, note: NoteJSON, add: (cursor: Cursor) => Cursor): Written | null => {
      const duration = lengthTyped(start);
      const drawn = drawnBeatAt(doc, start);
      if (drawn?.stored && sameLength(drawn.duration, duration)) return { cursor: typed === null ? moveByBeat(doc, start, 1) : { ...start, ...typed.after }, written: add(start) };
      return writeBeat(doc, start, duration, { [`s${start.line}`]: note });
    };

    /**
     * A fret on the cursor's string. In normal mode it is that of the notes selected; where there is
     * none, and in input mode, it is typed (`typeOnString`).
     */
    const typeFret = (fret: number, second: boolean): Outcome => {
      if (selected !== null && setSelectedFrets(selected, fret)) return { cursor: at, selection: settleSelection(doc, selected) };
      if (selected === null && (second || !typing) && onANote(doc, at)) return { cursor: setFret(doc, at, fret), selection: null };
      const start = selected === null ? at : startOf(doc, selected, at);
      const duration = lengthTyped(start);
      const written = typeOnString(start, { fret }, (cursor) => setFret(doc, cursor, fret));
      return written === null ? stay : goneOn(written, duration);
    };
    const enterDigit = (digit: number): Command => {
      if (kind !== "fretted" || !Number.isInteger(digit) || digit < 0 || digit > 9) return nothing;
      const both = here.digit === null ? undefined : here.digit * 10 + digit;
      if (both !== undefined && both <= MAX_FRET && (selected !== null || onANote(doc, at))) {
        return change(() => {
          lastFret = both;
          let outcome = stay;
          join(() => (outcome = typeFret(both, true)));
          return outcome;
        });
      }
      return change(() => {
        lastFret = digit;
        const outcome = typeFret(digit, false);
        return outcome.done === false ? outcome : { ...outcome, digit };
      });
    };
    /** The fret of the notes there are, selected or at the cursor: their beats stay as they are. */
    const changeFret = (fret: number): Command => {
      if (kind !== "fretted" || !Number.isInteger(fret) || fret < 0 || fret > MAX_FRET) return nothing;
      return change(() => {
        if (selected !== null) return setSelectedFrets(selected, fret, true) ? { cursor: at, selection: settleSelection(doc, selected) } : stay;
        return onANote(doc, at) ? { cursor: setFret(doc, at, fret), selection: null } : stay;
      });
    };

    /** Shift+X: dead, or not, as any technique; on a string without a note, a dead note typed there as a fret is. */
    const dead = (): Command => {
      if (kind !== "fretted" || selected !== null || onANote(doc, at)) return toggleNotes(techniqueToggle("dead"));
      return change(() => {
        const duration = lengthTyped(at);
        const written = typeOnString(at, { dead: true }, (cursor) => toggleKeysAt(doc, cursor, [`s${cursor.line}`], techniqueToggle("dead")));
        if (written === null) return stay;
        return typing ? goneOn(written, duration) : { cursor: at, selection: null };
      });
    };

    /** A rest: typed in input mode; in normal mode what is selected becomes one, all of its notes. */
    const enterRest = (): Command => {
      if (typing) return write((start, duration) => writeBeat(doc, start, duration, {}), true);
      return change(() => {
        if (selected !== null) return { cursor: deleteSelection(doc, selected, at), selection: settleSelection(doc, selected) };
        const drawn = drawnBeatAt(doc, at);
        if (drawn !== null && !drawn.rest) writeBeat(doc, at, plain(drawn.duration), {});
        return { cursor: at, selection: null };
      });
    };

    /**
     * To the mark after the one selected, or after the note the cursor is on (`by` 1), or before it
     * (-1): those of a beat come after its note, and after the last of them the next beat.
     */
    const toMark = (by: 1 | -1): Command => ({
      changes: false,
      run: () => {
        const from = mark === null ? left() : { ...at, barId: mark.barId, voice: mark.voice, at: mark.at };
        const marks = readMarks(docToJson(doc));
        const select = (next: Mark): Outcome => ({ cursor: cursorOfMark(doc, next, from.line), selection: null, mark: next, input: { mode: "normal" } });
        const own = marks.at(from);
        const index = mark === null ? -1 : own.findIndex((each) => sameMark(each, mark));
        const next = own[index + by];
        if (next !== undefined) return select(next);
        // Back from the first mark of a beat: its note.
        const beat = by === -1 && mark !== null ? from : moveByBeat(doc, from, by);
        const last = by === -1 && mark === null && !samePlace(beat, from) ? marks.at(beat).at(-1) : undefined;
        if (last !== undefined) return select(last);
        return { cursor: onNote(doc, beat), selection: null, mark: samePlace(beat, from) && by === 1 ? mark : null, input: { mode: "normal" } };
      },
    });

    /** Delete: in input mode it takes back the beat just written, and typing goes on from there. */
    const remove = (): Command =>
      change(() => {
        if (selected !== null) return { cursor: deleteSelection(doc, selected, at), selection: settleSelection(doc, selected) };
        // A line of a beat no note is on: nothing goes, and the cursor stays there.
        if (hasNotes(doc, target) && !onANote(doc, target)) return stay;
        // All of a note typed over a barline.
        const [next = target] = doc.transact(() => beats().map((beat) => deleteAt(doc, beat)), LOCAL);
        if (typed === null || typed.stays) return { cursor: landed(next), selection: null };
        return hasNotes(doc, next) ? marked(onNote(doc, next)) : { cursor: next, selection: null, typed: null };
      });

    /** T: what is selected tied to what comes after it; in input mode the next note at once, tied to the one just written, or at the cursor. */
    const tie = (): Command => {
      return change(() => {
        if (!typing) {
          tieNotes(doc, at, selected);
          return { cursor: at, selection: selected };
        }
        const start = !typed?.rest && hasNotes(doc, target) ? orAtEnd(placeAfter(doc, beats().at(-1)!)) : typingPlace();
        const written = start && writeTied(doc, start, plain(input));
        return written === null ? stay : goneOn(written, plain(input));
      });
    };

    /** R: what is selected again, right after it; without a selection the last notes, in input mode the ones just written, for the duration chosen. */
    const repeat = (): Command =>
      change(() => {
        const from = typed !== null && !typed.rest ? target : typing ? typingPlace() : at;
        if (from === null) return stay;
        const repeated = repeatAt(doc, from, selected, typing ? plain(input) : undefined, samePlace(from, target) ? beats().at(-1) : undefined);
        if (repeated === null) {
          if (selected !== null || hasNotes(doc, from)) hint("endOfScore");
          return stay;
        }
        if (typeof repeated === "string") {
          hint(repeated);
          return stay;
        }
        repeated.hints.forEach(hint);
        if (typing) return goneOn(repeated, plain(input));
        const again = repeated.selection && settleSelection(doc, repeated.selection);
        return again === null ? { cursor: onNote(doc, repeated.written), selection: null } : { cursor: focusOf(doc, again, at, lines), selection: again };
      });

    /** Ctrl+3 and the like: the time of the duration chosen divided at the cursor, whose notes then last their share of it; in normal mode each beat and rest selected. */
    const tuplet = (actual: number): Command =>
      change(() => {
        const start = typing ? typingPlace() : at;
        if (start === null) return stay;
        const beats = selected === null ? [] : drawnIn(doc, selected, at.line);
        const places = beats.length > 0 ? beats : [selected === null ? start : startOf(doc, selected, at)];
        let refusal: TupletRefusal | undefined;
        let made = false;
        // Each beat is divided within its own time: those after it stay where they are.
        doc.transact(() => {
          for (const place of places) {
            const result = makeTupletAt(doc, place, lengthTyped(place), actual);
            if (result === true) made = true;
            else refusal ??= result ?? undefined;
          }
        }, LOCAL);
        if (!made) {
          if (refusal !== undefined) hint(refusal);
          return stay;
        }
        // The group is what is worked on then, not the beat written before it.
        return { cursor: start, selection: selected && settleSelection(doc, selected), typed: null, input: durationAt(doc, start) ?? {} };
      });

    const noTuplet = (): Command =>
      change(() => {
        if (selected === null) return removeTuplet(doc, target) ? { cursor: at, selection: null } : stay;
        let removed = false;
        doc.transact(() => {
          for (const beat of beatsIn(doc, selected)) removed = removeTuplet(doc, { ...at, ...beat }) || removed;
        }, LOCAL);
        return removed ? { cursor: at, selection: settleSelection(doc, selected) } : stay;
      });

    /** The accidental of the next note in input mode, off when it is on already; in normal mode that of the notes selected. */
    const accidentalOn = (accidental: Accidental): Command => {
      if (!typing) return moveNotes({ move: "accidental", accidental });
      if (kind !== "pitched") return nothing;
      return { changes: false, run: () => ({ cursor: at, selection: null, input: { accidental: input.accidental === accidental ? null : accidental } }) };
    };

    /**
     * The voice of the staff: in input mode where the next note goes; in normal mode what is selected
     * goes there with the cursor, as in MuseScore, and stays selected. While read-only the cursor
     * alone. A fretted part offers only its first: nothing moves, and the member is told so.
     */
    const toVoice = (voice: 0 | 1): Command => {
      const moves = !typing && !readOnly && (selected !== null || onANote(doc, at));
      return {
        changes: moves,
        run: () => {
          const range = selected && selectionRange(doc, selected);
          const moved = moves && moveNotesToVoice(doc, at, selected, voice);
          const next = moveToVoice(doc, at, voice);
          if (next === VOICE_NOT_OFFERED && !moved) {
            hint("oneVoice");
            return stay;
          }
          const cursor = next === VOICE_NOT_OFFERED ? at : landed(next);
          if (selected === null) return { cursor, selection: null };
          // Its ends are on beats, which may be in the other voice now, and other ones: the same time all the same.
          const inVoice = (end: string) => voiceKey(staffAndVoiceOf(end)[0], voice);
          const along = { ...selected, anchorVoice: inVoice(selected.anchorVoice), focusVoice: inVoice(selected.focusVoice) };
          const again = [selected, along].find((each) => settleSelection(doc, each) === each && sameRange(selectionRange(doc, each), range));
          if (again !== undefined || range === null) return { cursor, selection: again ?? settleSelection(doc, selected) };
          const over = settleSelection(doc, selectionOver(doc, along, range));
          return { cursor: over === null ? cursor : focusOf(doc, over, at, lines), selection: over };
        },
      };
    };

    /**
     * A command that inserts or deletes bars (docs/spec/commands.md, section 6): the cursor goes
     * where it puts it, and the selection ends, its bars gone or not the ones worked on. Refused,
     * the member is told why, and nothing moves.
     */
    const structural = (run: () => Cursor | BarRefusal | null): Command =>
      change(() => {
        const result = run();
        if (typeof result === "string") hint(result);
        return result === null || typeof result === "string" ? stay : { cursor: landed(result), selection: null };
      });

    /** Nothing to ask for here: drums have no chords and no lyrics (`takesWords`), and an empty second voice has no beat. */
    const nothingToAsk: Command = { changes: false, leadsToChange: true, run: () => stay };

    /** Ask the shell for the text of a beat, which a box there then changes (one command, `setText`). */
    const askForText = (): Command => {
      const text = textAt(doc, target);
      if (text === null) return nothingToAsk;
      return {
        changes: false,
        leadsToChange: true,
        run: () => ({ cursor: at, selection: selected, mark }),
        after: () => askText({ cursor: target, text }),
      };
    };

    const worded = kind !== undefined && takesWords(kind);

    /** Ask the shell for the chord symbol of a beat, in a box there (`pressChord`). */
    const askForChord = (): Command => {
      const chord = worded ? chordAt(doc, target) : null;
      if (chord === null) return nothingToAsk;
      return {
        changes: false,
        leadsToChange: true,
        run: () => ({ cursor: at, selection: selected, mark }),
        after: () => askChord({ cursor: target, name: chord?.name ?? "" }),
      };
    };

    /**
     * Lyrics mode, from the beat worked on or the next sung one of its voice, where the cursor goes:
     * typing words is not typing notes, so input mode ends. In the verse of the lyric selected, else
     * the first. Nothing when the voice sings no more.
     */
    const askForLyric = (): Command => {
      const sung = worded ? sungBeatFrom(doc, target, "here") : null;
      if (sung === null) return nothingToAsk;
      const field = LYRIC_FIELDS.find((verse) => verse === mark?.kind) ?? "lyric";
      const cursor = onNote(doc, sung);
      return {
        changes: false,
        leadsToChange: true,
        run: () => ({ cursor, selection: null, input: { mode: "normal" } }),
        after: () => askLyric({ cursor, field, lyric: lyricAt(doc, cursor, field) ?? "" }),
      };
    };

    const leaveInput = (): Command => ({ changes: false, run: () => ({ cursor: left(), selection: null, input: { mode: "normal" } }) });

    /** ↑ (`by` 1) and ↓ (-1): the pitch on a staff, the fret on a TAB; the line in input mode on a TAB, and on drums. */
    const upOrDown = (by: 1 | -1): Command => (kind === "percussion" || (kind === "fretted" && typing) ? moveLine(by === 1 ? -1 : 1) : moveNotes({ move: "semitone", by }));

    switch (action.effect) {
      case "nextBeat":
        return move((from) => moveByBeat(doc, from, 1));
      case "previousBeat":
        return move((from) => moveByBeat(doc, from, -1));
      case "nextBar":
        return move((from) => moveByBar(doc, from, 1));
      case "previousBar":
        return move((from) => moveByBar(doc, from, -1));
      case "barStart":
        return move((from) => moveToBarStart(doc, from));
      case "barEnd":
        return move((from) => moveToBarEnd(doc, from));
      case "scoreStart":
        return move((from) => moveToScoreStart(doc, from));
      case "scoreEnd":
        return move((from) => moveToScoreEnd(doc, from));
      case "noteAbove":
        return toNote(-1);
      case "noteBelow":
        return toNote(1);
      case "selectNextBeat":
        return extend("beat", (from) => moveByBeat(doc, from, 1));
      case "selectPreviousBeat":
        return extend("beat", (from) => moveByBeat(doc, from, -1));
      case "selectNextBar":
        return extend("bar", (from) => moveByBar(doc, from, 1));
      case "selectPreviousBar":
        return extend("bar", (from) => moveByBar(doc, from, -1));
      case "selectStaffAbove":
        return extend("staff", (from) => moveByStaff(doc, from, -1, lines, hidden()));
      case "selectStaffBelow":
        return extend("staff", (from) => moveByStaff(doc, from, 1, lines, hidden()));
      case "selectBarStart":
        return extend("beat", (from) => moveToBarStart(doc, from));
      case "selectBarEnd":
        return extend("beat", (from) => moveToBarEnd(doc, from));
      case "selectScoreStart":
        return extend("beat", (from) => moveToScoreStart(doc, from));
      case "selectScoreEnd":
        return extend("beat", (from) => moveToScoreEnd(doc, from));
      case "selectAll":
        return { changes: false, run: () => ({ cursor: left(), selection: selectAll(doc, hidden()) }) };
      case "nextMark":
        return toMark(1);
      case "previousMark":
        return toMark(-1);
      case "input":
        if (typing) return leaveInput();
        return {
          changes: false,
          leadsToChange: true,
          run: () => {
            const start = selected === null ? at : startOf(doc, selected, at);
            return { cursor: start, selection: null, input: { mode: "input", ...lengthTyped(start) } };
          },
        };
      case "escape":
        return typing ? leaveInput() : { changes: false, run: () => ({ cursor: at, selection: null }) };
      case "duration":
        return changeLength(lengthTo({ value: action.value }));
      case "dots":
        return changeLength(dotToggle(action.dots));
      case "shorter":
        return changeLength(durationStep(1), true);
      case "longer":
        return changeLength(durationStep(-1), true);
      case "shorterDotted":
        return typing ? stepTyped(1) : changeLength(dottedStep(1), true);
      case "longerDotted":
        return typing ? stepTyped(-1) : changeLength(dottedStep(-1), true);
      case "tuplet":
        return tuplet(action.actual);
      case "removeTuplet":
        return noTuplet();
      case "voice":
        return toVoice(action.voice);
      case "rest":
        return enterRest();
      case "fretDigit":
        return enterDigit(action.digit);
      case "fret":
        return changeFret(action.fret);
      case "pitch":
        return enterPitch(action.letter, action.chord);
      case "drum":
        return enterDrum(action.piece, action.chord);
      case "interval":
        return selectionOrTarget(
          (selection) => addIntervalOnSelection(doc, selection, at, action.interval),
          (cursor) => addInterval(doc, cursor, action.interval),
        );
      case "tie":
        return mark?.kind === "tie" ? takeAway(mark) : tie();
      case "repeat":
        return repeat();
      case "delete":
        return mark === null ? remove() : takeAway(mark);
      case "up":
        return upOrDown(1);
      case "down":
        return upOrDown(-1);
      case "octaveUp":
      case "octaveDown":
        return moveNotes({ move: "octave", by: action.effect === "octaveUp" ? 1 : -1 });
      case "stepUp":
      case "stepDown":
        return moveNotes({ move: "step", by: action.effect === "stepUp" ? 1 : -1 });
      case "stringUp":
      case "stringDown":
        return moveNotes({ move: "string", by: action.effect === "stringUp" ? -1 : 1 });
      case "respell":
        return moveNotes({ move: "respell" });
      case "accidental":
        return accidentalOn(action.accidental);
      case "articulation":
        return toggleNotes(articulationToggle(action.articulation));
      case "dead":
        return dead();
      case "slideOut":
        return toggleNotes(slideOutCycle);
      case "slideIn":
        return toggleNotes(slideInCycle);
      case "bend":
        return toggleNotes(bendCycle);
      case "harmonic":
        return toggleNotes(harmonicCycle);
      case "setSlideOut":
        return toggleNotes(noteSetter("slideOut", action.slide));
      case "setSlideIn":
        return toggleNotes(noteSetter("slideIn", action.slide));
      case "setHarmonic":
        return toggleNotes(noteSetter("harmonic", action.harmonic));
      case "setBend":
        // A bend past the range, or of part of a semitone, could not be read back.
        if (action.bend !== null && !(Number.isInteger(action.bend.semitones) && action.bend.semitones >= BEND_SEMITONES.min && action.bend.semitones <= BEND_SEMITONES.max)) return nothing;
        return toggleNotes(noteSetter("bend", action.bend));
      case "stroke":
        return changeBeats(strokeCycle);
      case "setStroke":
        return changeBeats(strokeSetter(action.stroke));
      case "slapPop":
        return changeBeats(slapPopCycle);
      case "setSlapPop":
        return changeBeats(slapPopSetter(action.slapPop));
      case "nextDynamic":
        return changeBeats(dynamicCycle);
      case "dynamic":
        return changeBeats(setDynamic(action.dynamic));
      case "fermata":
        // One is written in every part it holds, those not shown too.
        return mark?.kind === "fermata" ? takeAway(mark) : changeBeats(fermataToggle);
      case "hairpin":
        return changeBeats(hairpinToggle(action.hairpin));
      case "slur":
        return changeBeats(slurToggle);
      case "grace":
        return changeBeats(graceToggle(action.grace));
      case "chord":
        return askForChord();
      case "chordDiagrams":
        return changeChords(toggleDiagrams());
      case "moveChords":
        return changeChords(moveChords(action.by));
      case "text":
        return askForText();
      case "lyrics":
        return askForLyric();
      case "insertBarBefore":
        return structural(() => insertBarAt(doc, at, "before"));
      case "insertBarAfter":
        return structural(() => insertBarAt(doc, at, "after"));
      case "appendBar":
        return structural(() => appendBar(doc, at));
      case "deleteBars":
        return structural(() => deleteBarsAt(doc, at, selected));
      case "undo":
      case "redo":
        return stepBack(action.effect, here, () => null);
      default:
        // What is left are the on/off techniques: a new effect without a case of its own fails to type here.
        return toggleNotes(techniqueToggle(action.effect));
    }
  }

  const pieceNote = (piece: DrumPieceName) => ({ [`p${DRUM_PIECES[piece].id}`]: {} });

  /**
   * Where a drum piece is written: at a place, but in the voice of the piece (`DrumPiece.voice`), on
   * its line. In the time of a tuplet of one of the two voices, whose beats are not places of the
   * other, it stays in the voice of the cursor.
   */
  function inVoiceOf(piece: DrumPieceName, at: Cursor): Cursor {
    const { line, voice } = DRUM_PIECES[piece];
    const there = { ...at, line, voice: voiceKey(staffAndVoiceOf(at.voice)[0], voice) };
    return [at, there].some((place) => inTuplet(doc, place)) ? { ...at, line } : there;
  }

  /** Add a drum piece to a beat, with the cursor on its line; one there already stays, with its marks. */
  function addPiece(cursor: Cursor, piece: DrumPieceName): Cursor | null {
    const on = { ...cursor, line: DRUM_PIECES[piece].line };
    return noteKeysAt(doc, on).includes(`p${DRUM_PIECES[piece].id}`) || addNotes(doc, on, pieceNote(piece)) ? on : null;
  }

  /**
   * The +bar button and Ctrl+B in a score left with no bars: the first bar, the cursor at the start
   * of the score, on the line the member had in that part.
   */
  const firstBar: Command = {
    changes: true,
    run: () => {
      const result = appendBar(doc, null);
      if (typeof result === "string") hint(result);
      if (typeof result === "string" || result === null) return { cursor: null, selection: null, done: false };
      return { cursor: { ...result, line: lines.get(result.partId) ?? result.line }, selection: null };
    },
  };

  function withoutCursor({ effect }: EditorAction): Command | null {
    if (effect === "undo" || effect === "redo") {
      return stepBack(effect, null, () => {
        const start = startOfScore(doc, lines, hidden());
        return start && onNote(doc, start);
      });
    }
    return effect === "appendBar" ? firstBar : null;
  }

  /** The letter of the natural note of a line of a staff. */
  function letterAt({ partId, voice, line }: Cursor): NoteLetter | null {
    const part = docToJson(doc).parts.find(({ id }) => id === partId);
    if (part?.kind !== "pitched") return null;
    const clef = part.staves[staffAndVoiceOf(voice)[0]]?.clef ?? "treble";
    return defaultSpelling(naturalAt(clef, line), DEFAULT_KEY_SIG).charAt(0) as NoteLetter;
  }

  /** The drum piece the mouse puts on a line: the one typed last when it is drawn there, else the first of the line. */
  function pieceOn(line: number): DrumPieceName | undefined {
    return DRUM_PIECES[lastPiece].line === line ? lastPiece : PIECES.find(([, piece]) => piece.line === line)?.[0];
  }

  function noteOn(at: Cursor): PlacedNote | null {
    const kind = kindAt(doc, at);
    const piece = kind === "percussion" ? pieceOn(at.line) : undefined;
    return kind === "fretted" ? { fret: lastFret } : piece === undefined ? null : { piece };
  }

  function placeNote(at: Cursor, { replace = false }: PlaceOptions, { cursor, selection, input }: Here): Command {
    const duration = plain(input);
    const kind = kindAt(doc, at);
    const piece = kind === "percussion" ? pieceOn(at.line) : undefined;
    // On drums in the voice of the piece.
    const where = piece === undefined ? at : inVoiceOf(piece, at);
    const drawn = drawnBeatAt(doc, where);
    const adding = drawn !== null && !drawn.rest && !replace && sameLength(drawn.duration, duration);

    const place = (): Written | null => {
      const added = (written: Cursor | null): Written | null => written && { written, cursor: moveByBeat(doc, written, 1) };
      switch (kind) {
        case "fretted":
          return adding ? added(setFret(doc, at, lastFret)) : writeBeat(doc, at, duration, { [`s${at.line}`]: { fret: lastFret } });
        case "percussion":
          if (piece === undefined) return null;
          return adding ? added(addPiece(where, piece)) : writeBeat(doc, where, duration, pieceNote(piece));
        case "pitched": {
          const letter = letterAt(at);
          const entered = letter && enterNote(doc, at, letter, duration, { chord: adding, onLine: true, accidental: input.accidental });
          return adding ? added(entered && entered.written) : entered;
        }
        default:
          return null;
      }
    };
    return {
      changes: true,
      run: () => {
        const written = place();
        return written === null ? { cursor, selection, done: false } : goneOn(written, duration);
      },
    };
  }

  return { commandOf, withoutCursor, placeNote, noteOn };
}
