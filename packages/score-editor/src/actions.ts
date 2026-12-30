// What a member can do while editing, as data (docs/spec/commands.md, docs/spec/keymap.md). A
// key's binding holds an action and so does a button of the toolbar, the palette or the drum pads,
// and all of them go through `EditorSession.run`: a key and its button cannot do different things.
import type { Accidental, Articulation, BeatJSON, DrumPieceName, GraceType, Hairpin, NoteJSON, NoteLetter, NoteValue, OnOffTechnique } from "@studio/score-model";

/** A dynamic a beat may have. */
export type Dynamic = NonNullable<BeatJSON["dynamic"]>;

/** What needs no more said than its name. */
export type PlainEffect =
  // The cursor.
  | "nextBeat"
  | "previousBeat"
  | "nextBar"
  | "previousBar"
  | "barStart"
  | "barEnd"
  | "scoreStart"
  | "scoreEnd"
  /** The note of the chord above or below, then the staff there. */
  | "noteAbove"
  | "noteBelow"
  /** The mark after or before, of the beat, then the next beat's (`EditorSession.mark`). */
  | "nextMark"
  | "previousMark"
  // The selection.
  | "selectNextBeat"
  | "selectPreviousBeat"
  | "selectNextBar"
  | "selectPreviousBar"
  | "selectStaffAbove"
  | "selectStaffBelow"
  | "selectBarStart"
  | "selectBarEnd"
  | "selectScoreStart"
  | "selectScoreEnd"
  | "selectAll"
  // The modes.
  /** The pencil: input mode on or off. */
  | "input"
  /** Esc: out of input mode, then the selection away. */
  | "escape"
  // Rhythm.
  | "rest"
  | "shorter"
  | "longer"
  | "shorterDotted"
  | "longerDotted"
  | "removeTuplet"
  | "tie"
  | "repeat"
  | "delete"
  // ↑ and ↓: on a staff the pitch, on a TAB the string (input mode) or the fret (normal mode), on drums the line.
  | "up"
  | "down"
  | "octaveUp"
  | "octaveDown"
  | "stepUp"
  | "stepDown"
  /** The same pitch on the string next to it. */
  | "stringUp"
  | "stringDown"
  | "respell"
  // Marks that go through their values.
  | "slideOut"
  | "slideIn"
  | "bend"
  | "harmonic"
  | "stroke"
  | "slapPop"
  | "nextDynamic"
  | "fermata"
  | "slur"
  // Words.
  /** Ask for the box of the chord symbol, of the text or of the lyric of a beat. */
  | "chord"
  | "text"
  | "lyrics"
  /** The chord diagrams shown, or taken away. */
  | "chordDiagrams"
  // Bars.
  | "insertBarBefore"
  | "insertBarAfter"
  | "appendBar"
  | "deleteBars"
  | "undo"
  | "redo";

/** Something a member does to the score, the cursor, the selection or the mode. */
export type EditorAction =
  | { effect: PlainEffect | OnOffTechnique }
  /** The length of the next note in input mode; of the selected notes in normal mode. */
  | { effect: "duration"; value: NoteValue }
  | { effect: "dots"; dots: 1 | 2 }
  /** `actual` notes in the time of the duration chosen. */
  | { effect: "tuplet"; actual: number }
  | { effect: "voice"; voice: 0 | 1 }
  /** A digit typed on a TAB: two in a row within `TWO_DIGIT_WINDOW` make one fret. */
  | { effect: "fretDigit"; digit: number }
  /** The fret of the notes selected set to a value (the properties panel): nothing is typed, in input mode neither. */
  | { effect: "fret"; fret: number }
  | { effect: "pitch"; letter: NoteLetter; chord: boolean }
  | { effect: "drum"; piece: DrumPieceName; chord: boolean }
  /** A note that many steps above the top one: 2 a second, 8 an octave. */
  | { effect: "interval"; interval: number }
  | { effect: "accidental"; accidental: Accidental }
  | { effect: "articulation"; articulation: Articulation }
  | { effect: "dynamic"; dynamic: Dynamic | null }
  | { effect: "hairpin"; hairpin: Hairpin }
  | { effect: "grace"; grace: GraceType }
  /** The chord symbols a semitone up or down. */
  | { effect: "moveChords"; by: 1 | -1 }
  /** Marks of notes set to a value at once, not gone through: the palette and the properties panel; null takes the mark away. */
  | { effect: "setSlideOut"; slide: NonNullable<NoteJSON["slideOut"]> | null }
  | { effect: "setSlideIn"; slide: NonNullable<NoteJSON["slideIn"]> | null }
  | { effect: "setHarmonic"; harmonic: NonNullable<NoteJSON["harmonic"]> | null }
  | { effect: "setBend"; bend: NonNullable<NoteJSON["bend"]> | null }
  | { effect: "setStroke"; stroke: NonNullable<BeatJSON["stroke"]> | null }
  | { effect: "setSlapPop"; slapPop: "slap" | "pop" | null };

/** What is typed next: the mode, and what a note entered gets. */
export interface InputState {
  mode: "normal" | "input";
  value: NoteValue;
  dots: 0 | 1 | 2;
  /** Put on the next note, then off again. */
  accidental: Accidental | null;
}
