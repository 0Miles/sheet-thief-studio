// Changing the pitch, the spelling, the fret or the string of notes, and entering notes on a staff
// (docs/spec/commands.md, 5.1 and 5.8). Each command is
// one transaction, one undo step. A pitched or fretted note is known by its pitch or its string: one
// moved to another is taken off one key and put on the other, so of two members moving one note at
// once both places it went to are kept.
import * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { notesOnLine } from "./notes";
import { addNotes, type Notes, type TypedDuration, writeBeat, type Written } from "./overwrite";
import { type Accidental, drawnAlter, enteredPitch, hasAccidental, lineOfPitch, type NoteLetter, pitchAbove, respelled, semitoneSpelling, withAccidental, withoutAccidental } from "./pitch";
import { positionOf } from "./positions";
import { MAX_FRET, type NoteJSON, partSchemas, parsePlain, partsOf, staffAndVoiceOf, stringOfNoteKey, voiceKey } from "./schema";
import { placedIn, selectedVoices } from "./selected";
import { tiedWith } from "./ties";
import { type NoteChange, writeNoteChanges } from "./values";
import { clefOf, type Drawn, lineOf, noteAt, notesAt, notesBefore, notesMapOf, type NoteSpot, pitchKey, pitchOfKey, type Placed, readDrawn, type TimedBar } from "./voices";

/**
 * A change of notes where they are:
 * - `semitone`: up (1) or down (-1) one; a fret on a fretted part. On a staff a black key is
 *   spelled sharp going up, flat going down, a white key natural.
 * - `octave`: up or down one on a staff, the spelling kept.
 * - `step`: up or down one of the scale of the key in force, from where the note is drawn.
 * - `accidental`: this one, on the staff position it is drawn on; none of their own when all of them have it.
 * - `respell`: the next way to write the same pitch (C♯, D♭), on a staff.
 * - `string`: the same pitch on the next string, lower on the page (1) or higher (-1).
 * A note of a kind of part it says nothing for stays as it is; so do drums, and a dead note with no
 * fret but for `string`.
 */
export type NoteMove = { move: "semitone" | "octave" | "step" | "string"; by: 1 | -1 } | { move: "accidental"; accidental: Accidental } | { move: "respell" };

/** Why a note did not go to the string beside: there is none, another note is on it, or it cannot sound that pitch. */
export type MoveRefusal = "noString";

/** What a note becomes. */
interface Moved {
  key: string;
  set: Pick<NoteJSON, "fret" | "spell">;
}

function semitonesOnFret({ key, seen }: NoteSpot, by: number): Moved | "stays" | "impossible" {
  if (seen.fret === undefined) return "stays";
  const fret = seen.fret + by;
  return fret < 0 || fret > MAX_FRET ? "impossible" : { key, set: { fret } };
}

function toString(doc: Y.Doc, { bar, key, seen }: NoteSpot, by: number): Moved | "impossible" {
  const read = parsePlain(partSchemas.fretted.shape.tuning, partsOf(doc).get(bar.partId)?.get("tuning"));
  const string = stringOfNoteKey(key) ?? 0;
  const from = read.success ? read.data[string - 1] : undefined;
  const to = read.success ? read.data[string - 1 + by] : undefined;
  if (from === undefined || to === undefined) return "impossible";
  if (seen.fret === undefined) return { key: `s${string + by}`, set: {} };
  const fret = seen.fret + from - to;
  return fret < 0 || fret > MAX_FRET ? "impossible" : { key: `s${string + by}`, set: { fret } };
}

/**
 * How sharp or flat a line of a staff is at a position from an accidental before it in the bar, in
 * either voice, as it is read; undefined where the key has it. A note tied on says nothing: it shows
 * none. `leaving` are notes about to change, which do not count.
 */
function heldAlter(doc: Y.Doc, drawn: Drawn, bar: TimedBar, at: number, line: number, leaving: readonly NoteSpot[] = []): number | undefined {
  const [staff] = staffAndVoiceOf(bar.voice);
  const before = [0, 1]
    .flatMap((voiceIndex): Placed[] => {
      const other = drawn.bar({ ...bar, voice: voiceKey(staff, voiceIndex) });
      return other === undefined ? [] : drawn.slots(other).flatMap((slot) => (slot.at < at ? [{ bar: other, slot }] : []));
    })
    .sort((a, b) => b.slot.at - a.slot.at);
  for (const placed of before) {
    const note = notesOnLine(doc, drawn, placed, line).find(({ map, key, seen }) => seen.tie !== true && !leaving.some((each) => each.map === map && each.key === key));
    if (note !== undefined) return drawnAlter(pitchOfKey(note.key), note.seen.spell, drawn.keySig(bar.barId));
  }
  return undefined;
}

function onStaff(doc: Y.Doc, drawn: Drawn, note: NoteSpot, move: NoteMove, all: readonly NoteSpot[]): Moved | "stays" | "impossible" {
  const { bar, slot, key, seen } = note;
  const pitch = pitchOfKey(key);
  const keySig = drawn.keySig(bar.barId);
  const to = (note: { pitch: number; spell?: string } | undefined): Moved | "impossible" =>
    note === undefined || note.pitch < 0 || note.pitch > 127 ? "impossible" : { key: pitchKey(note.pitch), set: note.spell === undefined ? {} : { spell: note.spell } };
  switch (move.move) {
    case "semitone":
      return to({ pitch: pitch + move.by, spell: semitoneSpelling(pitch + move.by, move.by) });
    case "octave":
      return to({ pitch: pitch + 12 * move.by });
    case "step":
      return to(pitchAbove(pitch, seen.spell, keySig, move.by));
    case "accidental": {
      const { accidental } = move;
      const off = all.every((each) => each.bar.reader.kind !== "pitched" || hasAccidental(pitchOfKey(each.key), each.seen.spell, drawn.keySig(each.bar.barId), accidental));
      return to(off ? withoutAccidental(pitch, seen.spell, keySig, heldAlter(doc, drawn, bar, slot.at, lineOf(doc, drawn, note)!, all)) : withAccidental(pitch, seen.spell, keySig, accidental));
    }
    case "respell":
      return to({ pitch, spell: respelled(pitch, seen.spell, keySig) });
    case "string":
      return "stays";
  }
}

function movedNote(doc: Y.Doc, drawn: Drawn, note: NoteSpot, move: NoteMove, all: readonly NoteSpot[]): Moved | "stays" | "impossible" {
  const { kind } = note.bar.reader;
  if (kind === "pitched") return onStaff(doc, drawn, note, move, all);
  if (kind === "percussion") return "stays";
  if (move.move === "string") return toString(doc, note, move.by);
  return move.move === "semitone" ? semitonesOnFret(note, move.by) : "stays";
}

/**
 * Move notes, one command, each with the notes it is tied to: they sound as one. What else a note
 * holds is kept (`ownFields`); a note of the beat already at a new pitch is replaced, the note
 * moved there winning, but a string taken is refused. All of them move or none: nothing changes
 * when any would leave 0 to 127, the fretboard or the strings. The cursor follows the notes of its
 * line: the lowest of them.
 */
function moveNotes(doc: Y.Doc, drawn: Drawn, cursor: Cursor, notes: readonly NoteSpot[], move: NoteMove): Cursor | MoveRefusal {
  const refused = move.move === "string" ? "noString" : cursor;
  const moved = new Map<Y.Map<NoteJSON>, Map<string, { note: NoteSpot; to: Moved }>>();
  for (const note of notes) {
    if (moved.get(note.map)?.has(note.key)) continue;
    const to = movedNote(doc, drawn, note, move, notes);
    if (to === "impossible") return refused;
    if (to === "stays") continue;
    for (const tied of tiedWith(drawn, note)) {
      const beat = moved.get(tied.map) ?? new Map<string, { note: NoteSpot; to: Moved }>();
      moved.set(tied.map, beat.set(tied.key, { note: tied, to }));
    }
  }
  const all = [...moved.values()].flatMap((beat) => [...beat.values()]);
  if (all.length === 0) return cursor;
  if (move.move === "string" && all.some(({ note, to }) => note.map.has(to.key) && !moved.get(note.map)!.has(to.key))) return refused;
  const removed = all.flatMap(({ note, to }): NoteChange[] => (note.key === to.key ? [] : [{ map: note.map, key: note.key, next: null }]));
  const placed = all.map(({ note, to }): NoteChange => ({ map: note.map, key: to.key, next: { ...note.stored, ...to.set } }));
  const changed = placed.filter(({ map, key, next }) => JSON.stringify(next) !== JSON.stringify(map.get(key)) || removed.some((each) => each.map === map && each.key === key));
  const mine = moved.get(notesMapOf(drawn.at(cursor)?.slot.beat) as Y.Map<NoteJSON>);
  const lines = [...(mine?.values() ?? [])].flatMap(({ note, to }) => {
    if (lineOf(doc, drawn, note) !== cursor.line) return [];
    return lineOf(doc, drawn, { ...note, key: to.key, seen: { ...note.seen, ...to.set } }) ?? [];
  });
  if (!writeNoteChanges(doc, [...removed, ...changed])) return refused;
  return lines.length === 0 ? cursor : { ...cursor, line: Math.max(...lines) };
}

/** Move the notes on the cursor's line (`NoteMove`), one command; `moveNotes` says how. */
export function moveNotesAt(doc: Y.Doc, cursor: Cursor, move: NoteMove): Cursor | MoveRefusal {
  const drawn = readDrawn(doc);
  return moveNotes(doc, drawn, cursor, notesOnLine(doc, drawn, drawn.at(cursor), cursor.line), move);
}

/** Move every note of a selection (`NoteMove`), one command; `moveNotes` says how. */
export function moveNotesOnSelection(doc: Y.Doc, selection: Selection, cursor: Cursor, move: NoteMove): Cursor | MoveRefusal {
  const drawn = readDrawn(doc);
  return moveNotes(doc, drawn, cursor, selectedVoices(doc, drawn, selection).flatMap(placedIn).flatMap(notesAt), move);
}

// Entering notes on a staff ----------------------------------------------------------------------

/** What an entered note takes the place of. */
export interface EnterOptions {
  /** Added to the beat at the cursor, above its top note, instead of written over it. */
  chord?: boolean;
  /** Put on the line of the cursor, as with the mouse; the letter is the one of that line. */
  onLine?: boolean;
  /** The accidental chosen for the note, instead of the key's. */
  accidental?: Accidental | null;
}

/** A pitch added to a beat with what a note of that pitch there holds kept, but its spelling: C♯ then D♭ is one note, D♭. */
function pitchedNote(placed: Placed | undefined, pitch: number, spell: string): Notes {
  const key = pitchKey(pitch);
  return { [key]: { ...noteAt(placed, key)?.stored, spell } };
}

/**
 * The line a letter typed at a place is entered near, as in MuseScore: that of the lowest note of
 * the last notes before it in its voice, whatever rests come between; the cursor's own where there
 * are none.
 */
function lineBefore(doc: Y.Doc, drawn: Drawn, cursor: Cursor): number {
  const placed = notesBefore(drawn, cursor, positionOf(cursor.at) ?? 0);
  return Math.max(...notesAt(placed).map((note) => lineOf(doc, drawn, note)!), ...(placed === undefined ? [cursor.line] : []));
}

/** The line of the top note of the beat at the cursor; undefined on a rest. */
function topLine(doc: Y.Doc, drawn: Drawn, cursor: Cursor): number | undefined {
  const lines = notesAt(drawn.at(cursor)).map((note) => lineOf(doc, drawn, note)!);
  return lines.length === 0 ? undefined : Math.min(...lines);
}

/**
 * A letter key on a staff, one command: the note of that letter nearest the notes before it
 * (`lineBefore`), or for a chord the next one above its top note, with the accidental given, else
 * the one that holds on its line in the bar, else the sharp or flat of the key in force
 * (`enteredPitch`), always spelled (docs/spec/schema.md, 8.1). It is written over a duration
 * (`writeBeat`), or, for a chord, added to the beat there, which keeps its length; where nothing
 * is written that makes one as long as the rest drawn there. Both cursors are on the position the
 * note is drawn on, which may be past the lines `moveByLine` keeps to; for a chord they are the
 * same. Null, nothing written, on another kind of part, for a pitch out of 0 to 127, or where no
 * beat can start.
 */
export function enterNote(doc: Y.Doc, cursor: Cursor, letter: NoteLetter, duration: TypedDuration, { chord = false, onLine = false, accidental }: EnterOptions = {}): Written | null {
  const drawn = readDrawn(doc);
  const bar = drawn.bar(cursor);
  if (bar?.reader.kind !== "pitched") return null;
  const top = chord && !onLine ? topLine(doc, drawn, cursor) : undefined;
  const near = top ?? (onLine ? cursor.line : lineBefore(doc, drawn, cursor));
  const held = (line: number) => heldAlter(doc, drawn, bar, positionOf(cursor.at) ?? 0, line);
  const entered = enteredPitch(clefOf(doc, bar), near, letter, drawn.keySig(bar.barId), { above: top !== undefined, accidental, held });
  if (entered === undefined) return null;
  const here = { ...cursor, line: entered.line };
  if (!chord) return writeBeat(doc, here, duration, { [pitchKey(entered.pitch)]: { spell: entered.spell } });
  return addNotes(doc, here, pitchedNote(drawn.at(cursor), entered.pitch, entered.spell)) ? { cursor: here, written: here } : null;
}

/** The note an interval over the top note of a beat adds: its key, and the notes to write. None on a rest, or past pitch 127. */
function intervalOver(drawn: Drawn, placed: Placed, interval: number): { pitch: number; spell: string; notes: Notes } | undefined {
  if (placed.bar.reader.kind !== "pitched") return undefined;
  const top = notesAt(placed).reduce<NoteSpot | undefined>((highest, note) => (highest === undefined || pitchOfKey(note.key) > pitchOfKey(highest.key) ? note : highest), undefined);
  const added = top && pitchAbove(pitchOfKey(top.key), top.seen.spell, drawn.keySig(placed.bar.barId), interval - 1);
  return added && { ...added, notes: pitchedNote(placed, added.pitch, added.spell) };
}

/**
 * Alt+2 to Alt+9 on a staff: a note a second to a ninth (`interval`) over the top note at the
 * cursor, in the scale of the key, one command. The cursor goes to it. Nothing on a rest.
 */
export function addInterval(doc: Y.Doc, cursor: Cursor, interval: number): Cursor {
  const drawn = readDrawn(doc);
  const placed = drawn.at(cursor);
  const added = placed && intervalOver(drawn, placed, interval);
  if (placed === undefined || added === undefined || !addNotes(doc, cursor, added.notes)) return cursor;
  return { ...cursor, line: lineOfPitch(clefOf(doc, placed.bar), added.pitch, added.spell, drawn.keySig(cursor.barId)) };
}

/** `addInterval` over the top note of every beat of a selection, one command; the cursor stays. */
export function addIntervalOnSelection(doc: Y.Doc, selection: Selection, cursor: Cursor, interval: number): Cursor {
  const drawn = readDrawn(doc);
  const changes = selectedVoices(doc, drawn, selection)
    .flatMap(placedIn)
    .flatMap((placed) => {
      const map = notesMapOf(placed.slot.beat);
      const added = map && intervalOver(drawn, placed, interval);
      return map && added ? Object.entries(added.notes).map(([key, next]): NoteChange => ({ map, key, next })) : [];
    });
  writeNoteChanges(doc, changes);
  return cursor;
}
