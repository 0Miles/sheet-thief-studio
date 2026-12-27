// The notes at the cursor or in a selection: putting one there, and the techniques a key turns on
// and off or steps through (docs/spec/commands.md, 5.2 and 5.4). Each command is one transaction,
// one undo step, and writes only the notes it changes: members on other strings, pitches or beats
// at the same time keep what they wrote, and of two changing one note the later wins it whole.
import * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { dropChordMarkings, fillRest } from "./overwrite";
import {
  type Articulation,
  BEND_SEMITONES,
  BEND_TYPES,
  type BendType,
  EXCLUSIVE_ARTICULATIONS,
  HARMONICS,
  LOCAL,
  noteFieldFits,
  type NoteJSON,
  SLIDE_INS,
  SLIDE_OUTS,
  type VoiceAddress,
} from "./schema";
import { placedIn, selectedVoices } from "./selected";
import { looseningTies, sameAfter, tiedWith } from "./ties";
import { type NoteChange, nextOf, ownNote, withoutFields, writable, writableAll, writeNoteChanges } from "./values";
import { type Drawn, isRest, lineOf, noteAt, notesAt, notesMapOf, type NoteSpot, type Placed, readDrawn } from "./voices";

/**
 * Write the notes at several keys at the cursor, one command: `write` gets each key and the note
 * stored there (`ownNote`) and returns the new one, or null to remove it. Where nothing is written
 * the notes made fill the rest drawn there (`fillRest`); none made, nothing is. Every note is
 * written as a copy (`writable`); when one of them nests deeper than `MAX_VALUE_DEPTH`, none is
 * written (#102). A note tied on from one that goes, or that another takes the place of, is one of
 * its own then (`looseningTies`).
 */
function writeNotes(doc: Y.Doc, drawn: Drawn, placed: Placed, keys: readonly string[], write: (key: string, stored: NoteJSON | undefined) => NoteJSON | null): void {
  const map = notesMapOf(placed.slot.beat);
  if (map === undefined) {
    const made = keys.flatMap((key): [string, NoteJSON][] => {
      const note = write(key, undefined);
      return note === null ? [] : [[key, note]];
    });
    const copies = writable(Object.fromEntries(made));
    if (made.length > 0 && copies !== undefined) fillRest(doc, drawn, placed, copies[0]);
    return;
  }
  const changes = keys.flatMap((key): NoteChange[] => {
    const stored = ownNote(map.get(key));
    const next = write(key, stored);
    // Given back as stored, or nothing to remove: nothing is written.
    return next === stored || (next === null && stored === undefined) ? [] : [{ map, key, next }];
  });
  if (changes.length === 0 || writableAll(changes.map(({ next }) => next)) === undefined) return;
  doc.transact(() => looseningTies(doc, placed.bar, placed.slot.end, () => writeNoteChanges(doc, changes, () => tidy(placed))), LOCAL);
}

/** Take away what a beat holds only for its notes when the last of them went, in the transaction of its command. */
function tidy(placed: Placed): void {
  if (placed.slot.beat !== undefined && isRest(placed)) dropChordMarkings(placed.slot.beat);
}

/** On a fretted part, the notes tied to one a change gives another fret, with that fret too: they sound as one. */
function goingAlong(drawn: Drawn, placed: Placed, { key, next }: NoteChange): NoteChange[] {
  const note = noteAt(placed, key);
  const fret = next?.fret;
  if (note === undefined || fret === undefined || fret === note.seen.fret) return [];
  return tiedWith(drawn, note).flatMap(({ map, stored }) => (map === note.map ? [] : [{ map, key, next: { ...stored, fret } }]));
}

/**
 * Put a fret on the string of the cursor, keeping what else its note holds, one command; null
 * clears the string. A note tied to others on its string takes them along: they sound as one.
 * Where nothing is written, the note fills the rest drawn there. Fretted parts only.
 */
export function setFret(doc: Y.Doc, cursor: Cursor, fret: number | null): Cursor {
  const drawn = readDrawn(doc);
  const placed = drawn.at(cursor);
  if (placed?.bar.reader.kind !== "fretted") return cursor;
  const key = `s${cursor.line}`;
  const note = fret === null ? undefined : noteAt(placed, key);
  if (fret === null || note === undefined) writeNotes(doc, drawn, placed, [key], (_, stored) => (fret === null ? null : { ...stored, fret }));
  else
    writeNoteChanges(
      doc,
      tiedWith(drawn, note).map(({ map, stored }) => ({ map, key, next: { ...stored, fret } })),
    );
  return cursor;
}

/**
 * The techniques a note has or has not (docs/spec/commands.md, 5.4): a key turns each on and off
 * (`techniqueToggle`). Tie is not one of them: it is a matter of two notes (`tieNotes`).
 */
export const ON_OFF_TECHNIQUES = ["dead", "ghost", "accent", "staccato", "vibrato", "palmMute", "letRing", "tap", "legato"] as const;
export type OnOffTechnique = (typeof ON_OFF_TECHNIQUES)[number];

/**
 * A technique a key changes on notes (docs/spec/commands.md, 5.4), at the cursor or over a
 * selection. What the notes are to become is decided once, from the notes seen (the one on the
 * cursor's line, none when the line is empty; every note of the selection), then each note is
 * turned to it: one state for all, so that a selection whose notes differ ends in one state.
 */
export interface NoteToggle<D> {
  decide(seen: readonly NoteJSON[]): D;
  /**
   * The note once turned to `decided`, from the note as stored, its own fields
   * (`ownFields`: fields this version does not know are kept, one named __proto__ is not; undefined
   * where there is none): null for no note there, removing one stored; `stored` itself to leave it
   * as it is, which writes nothing.
   */
  turn(stored: NoteJSON | undefined, decided: D): NoteJSON | null;
  /** The field of a note it changes: over a selection, the notes of parts whose kind has not got it are neither seen nor changed. */
  field?: keyof NoteJSON;
}

/** On, or off when every note seen has it, on the notes there are; it makes none. */
function plainToggle(technique: OnOffTechnique | Articulation): NoteToggle<boolean> {
  return {
    field: technique,
    decide: (seen) => !seen.every((note) => note[technique] === true),
    turn(stored, on) {
      if (stored === undefined || (stored[technique] === true) === on) return stored ?? null;
      return withField(stored, technique, on ? true : undefined);
    },
  };
}

/** The note as stored with `field` set to `value`, or without it for undefined; every other field kept. */
function withField<F extends keyof NoteJSON>(stored: NoteJSON, field: F, value: NoteJSON[F]): NoteJSON {
  const note = { ...stored };
  if (value === undefined) delete note[field];
  else note[field] = value;
  return note;
}

const plainDead = plainToggle("dead");

/**
 * Dead, which a fretted note may hold instead of a fret (docs/spec/schema.md, section 8): on an
 * empty line it makes a dead note without a fret, and turned off on such a note it takes the note
 * away, which would otherwise hold neither.
 */
export const deadToggle: NoteToggle<boolean> = {
  field: "dead",
  decide: (seen) => seen.length === 0 || plainDead.decide(seen),
  turn(stored, on) {
    if (stored === undefined) return on ? { dead: true } : null;
    return !on && stored.dead === true && stored.fret === undefined ? null : plainDead.turn(stored, on);
  },
};

/**
 * A technique of several kinds a key steps through, back to none (docs/spec/commands.md, 5.4):
 * every note to the kind after the one of the first note seen, as the beat markings do
 * (`markingCycle`), on the notes there are; it makes none.
 */
function noteCycle<F extends "slideOut" | "slideIn" | "harmonic">(field: F, kinds: readonly NonNullable<NoteJSON[F]>[]): NoteToggle<NoteJSON[F]> {
  return {
    field,
    decide: (seen) => nextOf(kinds, seen[0]?.[field]),
    turn(stored, kind) {
      if (stored === undefined || stored[field] === kind) return stored ?? null;
      return withField(stored, field, kind);
    },
  };
}

/** Shift+D: a slide out of the note, legato, shift, out up, out down, then none. Legato and shift go on to the next note on the string. */
export const slideOutCycle: NoteToggle<NoteJSON["slideOut"]> = noteCycle("slideOut", SLIDE_OUTS);

/** Shift+E: a slide into the note, from below, from above, then none. */
export const slideInCycle: NoteToggle<NoteJSON["slideIn"]> = noteCycle("slideIn", SLIDE_INS);

/** Shift+N: a harmonic of the note, natural, pinch, artificial, then none. */
export const harmonicCycle: NoteToggle<NoteJSON["harmonic"]> = noteCycle("harmonic", HARMONICS);

/**
 * Shift+B: a bend of the note, bend, bend and release, pre-bend, pre-bend and release, then none,
 * stepped as the slides are (`noteCycle`). A new bend goes up 2 semitones; a bend that changes
 * shape keeps its own.
 */
export const bendCycle: NoteToggle<BendType | undefined> = {
  field: "bend",
  decide: (seen) => nextOf(BEND_TYPES, seen[0]?.bend?.type),
  turn(stored, type) {
    if (stored === undefined || stored.bend?.type === type) return stored ?? null;
    return withField(stored, "bend", type && { type, semitones: stored.bend?.semitones ?? BEND_SEMITONES.initial });
  },
};

/**
 * How a note is played, on, or off when every note seen has it, on the notes there are. A note has
 * one of accent, marcato and tenuto at most: putting one on takes the others off. Off takes off all
 * of them, as reading shows one of those members left on the note at once.
 */
export function articulationToggle(articulation: Articulation): NoteToggle<boolean> {
  const exclusive = EXCLUSIVE_ARTICULATIONS.some((each) => each === articulation);
  const others = exclusive ? EXCLUSIVE_ARTICULATIONS.filter((each) => each !== articulation) : [];
  const plain = plainToggle(articulation);
  return {
    ...plain,
    turn(stored, on) {
      if (stored === undefined || !others.some((other) => stored[other])) return plain.turn(stored, on);
      return plain.turn(withoutFields(stored, others), on);
    },
  };
}

/** The toggle of each technique a key turns on and off. */
export function techniqueToggle(technique: OnOffTechnique): NoteToggle<boolean> {
  if (technique === "dead") return deadToggle;
  return technique === "accent" || technique === "staccato" ? articulationToggle(technique) : plainToggle(technique);
}

/** The notes at a slot drawn on a line (`lineOf`), in the order of their keys. */
export function notesOnLine(doc: Y.Doc, drawn: Drawn, placed: Placed | undefined, line: number): NoteSpot[] {
  return notesAt(placed).filter((note) => lineOf(doc, drawn, note) === line);
}

/**
 * The keys of the notes on the cursor's line, those a technique key changes at the cursor
 * (docs/spec/commands.md, 5.4): its string on a fretted part, whether a note is there or not;
 * on drums, every piece drawn on that line; on staves, every note drawn on it (C and C♯ share one,
 * #48). None on a rest but the string.
 */
export function noteKeysAt(doc: Y.Doc, cursor: Cursor): string[] {
  const drawn = readDrawn(doc);
  if (drawn.bar(cursor)?.reader.kind === "fretted") return [`s${cursor.line}`];
  return notesOnLine(doc, drawn, drawn.at(cursor), cursor.line).map(({ key }) => key);
}

/**
 * Change the notes at these keys at the cursor (the one of a string, the pieces on a drum line) with
 * a technique, one command: the toggle decides once from all of them, or from none when the line is
 * empty, then turns each. A note it makes where nothing is written fills the rest drawn there (as a
 * fret does). A note reading leaves out is not seen and is left alone (docs/spec/schema.md, section 11).
 */
export function toggleKeysAt<D>(doc: Y.Doc, cursor: Cursor, keys: readonly string[], toggle: NoteToggle<D>): Cursor {
  const drawn = readDrawn(doc);
  const placed = drawn.at(cursor);
  if (placed === undefined) return cursor;
  const { bar, slot } = placed;
  const { kind, note } = bar.reader;
  if (toggle.field !== undefined && !noteFieldFits(toggle.field, kind)) return cursor;
  const notes = notesMapOf(slot.beat);
  const readable = keys.flatMap((key) => {
    const stored = notes?.get(key);
    const seen = note(key, stored);
    return stored !== undefined && seen === undefined ? [] : [{ key, seen }];
  });
  if (readable.length === 0) return cursor;
  const decided = toggle.decide(readable.flatMap(({ seen }) => seen ?? []));
  writeNotes(
    doc,
    drawn,
    placed,
    readable.map(({ key }) => key),
    (_, stored) => toggle.turn(stored, decided),
  );
  return cursor;
}

/**
 * Change every note of a selection with a technique (docs/spec/commands.md, 5.4), one command: the
 * toggle decides once from all of them, then turns each; the notes tied to one it gives
 * another fret go along. Only what the members see counts: beats and notes
 * reading leaves out are left alone (docs/spec/schema.md, section 11), and so are the parts whose
 * notes have not what the toggle changes. Makes no notes where there are none; changes nothing when
 * the selection holds no notes. The cursor stays where it is.
 */
export function toggleOnSelection<D>(doc: Y.Doc, selection: Selection, cursor: Cursor, toggle: NoteToggle<D>): Cursor {
  const drawn = readDrawn(doc);
  toggleIn(doc, drawn, selectedVoices(doc, drawn, selection).flatMap(placedIn), toggle);
  return cursor;
}

/** Change the notes of some beats that `of` keeps with a technique, one command, decided once from all of them (as `toggleOnSelection`): those a mark is on. */
export function toggleNotesAt<D>(doc: Y.Doc, places: readonly (VoiceAddress & { at: string })[], toggle: NoteToggle<D>, of: (note: NoteSpot) => boolean): void {
  const drawn = readDrawn(doc);
  toggleIn(doc, drawn, places.flatMap((place) => drawn.at(place) ?? []), toggle, of);
}

function toggleIn<D>(doc: Y.Doc, drawn: Drawn, placed: readonly Placed[], toggle: NoteToggle<D>, of: (note: NoteSpot) => boolean = () => true): void {
  const beats = placed
    .filter(({ bar }) => toggle.field === undefined || noteFieldFits(toggle.field, bar.reader.kind))
    .map((each) => ({ placed: each, notes: notesAt(each).filter(of) }))
    .filter(({ notes }) => notes.length > 0);
  if (beats.length === 0) return;
  const decided = toggle.decide(beats.flatMap(({ notes }) => notes.map(({ seen }) => seen)));
  const changes = beats.flatMap((beat) =>
    beat.notes.flatMap(({ map, key, stored }): NoteChange[] => {
      const next = toggle.turn(stored, decided);
      return next === stored ? [] : [{ map, key, next }, ...goingAlong(drawn, beat.placed, { map, key, next })];
    }),
  );
  // Only the notes that change are written: the change and its undo step hold just those.
  writeNoteChanges(doc, changes, () => beats.forEach((beat) => tidy(beat.placed)));
}

/** The ties a press of T puts on (`on`) or takes off, and the notes that hold them: those gone on to. */
interface TieChange {
  on: boolean;
  notes: NoteSpot[];
}

/**
 * What T does to notes (docs/spec/commands.md, 5.4), as in MuseScore: each is tied to the note after
 * it, where that is the same one (`sameAfter`); when all that have one are tied to it already, those
 * ties go, and when none has one, the ties the notes themselves hold, a dangling one too.
 */
function tieChange(drawn: Drawn, notes: readonly NoteSpot[]): TieChange {
  const ahead = notes.flatMap((note) => sameAfter(drawn, note) ?? []);
  const free = ahead.filter(({ seen }) => seen.tie !== true);
  if (free.length > 0) return { on: true, notes: free };
  return { on: false, notes: ahead.length > 0 ? ahead : notes.filter(({ seen }) => seen.tie === true) };
}

/** The notes T works on: every one of a selection, or those of the cursor's line. */
function notesToTie(doc: Y.Doc, drawn: Drawn, cursor: Cursor, selection: Selection | null): NoteSpot[] {
  const notes = selection === null ? notesOnLine(doc, drawn, drawn.at(cursor), cursor.line) : selectedVoices(doc, drawn, selection).flatMap(placedIn).flatMap(notesAt);
  return notes.filter(({ bar }) => noteFieldFits("tie", bar.reader.kind));
}

/** Whether T would take ties off what is selected, or without a selection the note at the cursor: what the button of it shows as pressed. */
export function isTied(doc: Y.Doc, cursor: Cursor, selection: Selection | null): boolean {
  const drawn = readDrawn(doc);
  const { on, notes } = tieChange(drawn, notesToTie(doc, drawn, cursor, selection));
  return !on && notes.length > 0;
}

/** T on what is selected, or without a selection on the notes of the cursor's line (`tieChange`), one command: no pitch, fret or length changes, and no note is made. */
export function tieNotes(doc: Y.Doc, cursor: Cursor, selection: Selection | null): void {
  const drawn = readDrawn(doc);
  const { on, notes } = tieChange(drawn, notesToTie(doc, drawn, cursor, selection));
  writeNoteChanges(
    doc,
    notes.map(({ map, key, stored }) => ({ map, key, next: withField(stored, "tie", on || undefined) })),
  );
}
