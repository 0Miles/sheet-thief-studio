// Writing over the time of a voice (docs/adr/0007; docs/spec/commands.md, 5.1 and 5.3): what
// is written takes the place of what was there, and goes on past the end of its bar tied into the
// next. Each command is one transaction, one undo step. It writes the beats of the time it covers,
// the one it cuts in front of it, and the ties of the notes just after: members writing elsewhere
// in the bar at the same time keep what they wrote. Two making a beat at one empty place at once
// end with one of the two; on a beat already there, their notes of different keys are both kept.
import * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { ownFields, writableCopy } from "./depth";
import { tieContinues } from "./flags";
import type { FragmentBeat } from "./phrases";
import { spellCarriedTo } from "./pitch";
import { durationLasting, isPlain, lengthOf, onGrid, type Piece, positionKey, positionOf, splitLength, tupletOver } from "./positions";
import { type BeatFields, isMoved, leftBy, readBeatFields, readsAsBeat, saysMoved } from "./read";
import { type BeatDuration, beatFieldFits, beatSchema, type Duration, LOCAL, type NoteJSON, type NoteValue, NOTE_VALUES, type PartKind, type VoiceAddress, type YBeat } from "./schema";
import { placedIn, selectedVoices } from "./selected";
import { hasTime, movedBy, offsetAt, piecesOver, reachOf, sameTuplet, type Span, spansOf, timeOfTuplet, tupletAt, type TupletGroup, tupletsIn } from "./timedVoice";
import { dropTiesAfter, looseningTies } from "./ties";
import { withoutFields, writable } from "./values";
import { canFill, canStart, type Drawn, isRest, notesAt, notesBefore, pitchOfKey, type Placed, readDrawn, readDrawnWith, type Slot, type TimedBar } from "./voices";

export type Notes = Readonly<Record<string, NoteJSON>>;

/** What a beat holds besides its notes and how long it lasts (docs/spec/commands.md, 5.4 and 5.5): stored in the score, unlike a flag (CONTEXT.md). */
export type BeatMarkings = Omit<BeatFields, "value" | "dots" | "tuplet">;

const NOT_MARKINGS: readonly string[] = ["at", "value", "dots", "tuplet", "notes"];
const MARKING_FIELDS = beatSchema.keyof().options.filter((field): field is keyof BeatMarkings => !NOT_MARKINGS.includes(field));

/** A duration typed by a member: a note value and dots, but those that would leave less than a 64th behind it (`onGrid`). In a tuplet it lasts its share of it. */
export type TypedDuration = Omit<Duration, "tuplet">;

/** What is put at one position: a beat, or a piece of one written as several. */
export interface Entry {
  piece: Piece;
  notes: Notes;
  /** What the beat is to hold besides, exactly; left out, one already there keeps its own but a grace chord, which goes with the notes. */
  markings?: BeatMarkings;
  /** What goes on through every piece of a beat written as several: the hairpin over it, the slur from it. */
  carried?: BeatMarkings;
}

/** A stretch of a bar to write over. Where it has no entry it is left empty, a rest nobody wrote. */
interface Stretch {
  bar: TimedBar;
  from: number;
  to: number;
  /** Within one tuplet, whose other beats stay. */
  inside: boolean;
  entries: readonly Entry[];
}

/** Where something written ends: in the bar it goes to last, up to its length. */
interface Reach {
  bar: TimedBar;
  end: number;
}

/**
 * The notes that go on from `notes`, tied: their pitch or fret, without what is only played as a
 * note starts. None for a dead note, fret or not: it is over at once.
 */
export function tiedNotes(kind: PartKind, notes: Notes): Record<string, NoteJSON> {
  return Object.fromEntries(
    Object.entries(notes).flatMap(([key, { fret, spell, dead }]): [string, NoteJSON][] => {
      if (dead || (kind === "fretted" && fret === undefined)) return [];
      return [[key, { ...(fret !== undefined && { fret }), ...(spell !== undefined && { spell }), tie: true }]];
    }),
  );
}

/** Notes that start by themselves: what they were tied to is not before them. */
export function untiedNotes(notes: Notes): Record<string, NoteJSON> {
  return Object.fromEntries(Object.entries(notes).map(([key, note]) => [key, withoutFields(note, ["tie"])]));
}

/** The notes stored on a beat, each its own fields as every member reads them; what cannot be copied is left out. */
export function notesOn(beat: YBeat): Record<string, NoteJSON> {
  const notes: unknown = beat.get("notes");
  if (!(notes instanceof Y.Map)) return {};
  return Object.fromEntries(
    [...notes.entries()].flatMap(([key, note]): [string, NoteJSON][] => {
      const copy = note instanceof Y.AbstractType ? undefined : writableCopy(ownFields(note));
      return copy === undefined ? [] : [[key, copy as NoteJSON]];
    }),
  );
}

/** The markings of a beat as reading reads them. */
export function markingsOn({ reader }: TimedBar, beat: YBeat): BeatMarkings {
  const fields = readBeatFields(reader.kind, reader.strings, beat);
  return Object.fromEntries(MARKING_FIELDS.flatMap((field) => (fields?.[field] === undefined ? [] : [[field, fields[field]]])));
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Set a field of a beat, or take it away (undefined), when it is not so already. */
function setField(beat: YBeat, field: string, value: unknown): void {
  if (value === undefined ? !beat.has(field) : same(beat.get(field), value)) return;
  if (value === undefined) beat.delete(field);
  else beat.set(field, value);
}

/**
 * Give a beat a duration, when it has not got it: all three fields are written then, those that stay
 * as they are too, so that of two members changing it at once one wins all of them and no duration
 * nobody chose is left. For the same reason no tuplet is written as undefined, which reading takes
 * for a field that is not there, rather than deleted: deleting what is not there changes nothing, and
 * the tuplet another member gives it at the same time would stay with this one's value.
 */
function setDuration(beat: YBeat, { value, dots, tuplet }: BeatDuration): void {
  const wanted = tuplet && { actual: tuplet.actual, normal: tuplet.normal, start: tuplet.start, end: tuplet.end };
  if (beat.get("value") === value && beat.get("dots") === dots && same(beat.get("tuplet"), wanted)) return;
  beat.set("value", value);
  beat.set("dots", dots);
  beat.set("tuplet", wanted);
}

/** Take away what a beat holds only for its notes, once it has none: its grace chord, and the slur from it. */
export function dropChordMarkings(beat: YBeat): void {
  setField(beat, "grace", undefined);
  setField(beat, "slur", undefined);
}

/**
 * Put a beat at a position. On one already there it changes that beat: notes other members put on
 * it at the same time are kept with these. One there that reading leaves out is replaced: what was
 * written on it would not be seen.
 */
function putBeat({ beats, reader }: TimedBar, { piece, notes, markings, carried }: Entry): void {
  const key = positionKey(piece.at);
  const stored: unknown = beats.get(key);
  // One left behind when music moved (`moveOut`) is there again: what another member writes on it at the same time is kept with this.
  if (stored instanceof Y.Map) for (const field of [...stored.keys()].filter(saysMoved)) stored.delete(field);
  const rest = Object.keys(notes).length === 0;
  if (!readsAsBeat(reader.kind, stored)) {
    const beat: YBeat = new Y.Map();
    beat.set("value", piece.duration.value);
    beat.set("dots", piece.duration.dots);
    if (piece.duration.tuplet !== undefined) beat.set("tuplet", { ...piece.duration.tuplet });
    for (const [field, value] of Object.entries({ ...markings, ...carried })) if (value !== undefined && !(rest && field === "grace")) beat.set(field, value);
    beat.set("notes", new Y.Map(Object.entries(notes).map(([name, note]) => [name, { ...note }])));
    beats.set(key, beat);
    return;
  }
  setDuration(stored, piece.duration);
  const there = stored.get("notes") as Y.Map<NoteJSON>;
  for (const old of [...there.keys()]) if (!Object.hasOwn(notes, old)) there.delete(old);
  for (const [name, note] of Object.entries(notes)) if (!same(there.get(name), note)) there.set(name, { ...note });
  if (markings !== undefined) for (const field of MARKING_FIELDS) setField(stored, field, rest && field === "grace" ? undefined : markings[field]);
  else if (rest) dropChordMarkings(stored);
  else setField(stored, "grace", undefined);
  for (const [field, value] of Object.entries(carried ?? {})) setField(stored, field, value);
}

/** Take all there is off a beat, and leave it behind as one that is not there (`isMoved`), by a division of the music. */
function moveOut(beat: YBeat, division: string): void {
  const notes = beat.get("notes") as Y.Map<NoteJSON>;
  for (const key of [...notes.keys()]) notes.delete(key);
  for (const field of MARKING_FIELDS) setField(beat, field, undefined);
  beat.set(leftBy(division), true);
}

/**
 * Make a voice hold just these beats, in the transaction of a division of the music: only what differs is
 * written, and a beat that goes is left behind empty rather than deleted, so that what another
 * member writes on it at the same time stays.
 */
export function holdOnly(bar: TimedBar, entries: readonly Entry[], division: string): void {
  const kept = new Set(entries.map(({ piece }) => positionKey(piece.at)));
  for (const { at, beat } of spansOf(bar.beats, bar.reader.kind)) if (!kept.has(positionKey(at))) moveOut(beat, division);
  for (const entry of entries) putBeat(bar, { markings: {}, ...entry });
}

/** What of the markings of a beat holds for all of its time, however many beats that is written as: the hairpin over it, and the slur from it, which goes on from its last. */
function carriedOf(markings: BeatMarkings | undefined): BeatMarkings {
  return { ...(markings?.hairpin && { hairpin: markings.hairpin }), ...(markings?.slur && { slur: markings.slur }) };
}

/** Notes over pieces one after the other: the first with them, the others tied to it. */
export function entriesOf(kind: PartKind, pieces: readonly Piece[], notes: Notes, markings?: BeatMarkings): Entry[] {
  const tied = tiedNotes(kind, notes);
  const carried = carriedOf(markings);
  return pieces.map((piece, index): Entry => (index === 0 ? { piece, notes, ...(markings && { markings }) } : { piece, notes: tied, carried }));
}

/**
 * What is left of a beat after what is written over its start, up to the next beat. A plain beat a
 * tuplet cut short kept off the positions plain beats start at, with nothing after it, is a single
 * plain beat then, a little shorter: beats of that tuplet would go on for nothing.
 */
function restOf(spans: readonly Span[], index: number, bar: TimedBar, to: number): Piece[] {
  const { end, duration } = spans[index]!;
  const nextAt = spans.find(({ at }) => at >= to)?.at ?? Infinity;
  if (duration.tuplet !== undefined || isPlain(end) || nextAt <= end) return partOf(spans, index, bar, to, Math.min(end, nextAt));
  const value = NOTE_VALUES.find((each) => lengthOf({ value: each, dots: 0 }) <= end - to);
  return value === undefined ? [] : [{ at: to, duration: { value, dots: 0 } }];
}

/** The tuplets of a voice of a bar (`tupletsIn`). */
function tupletsOf(bar: TimedBar): TupletGroup[] {
  return tupletsIn(spansOf(bar.beats, bar.reader.kind));
}

/** Where what is taken away for a stretch ends: past it, when it ends in the middle of a tuplet, which goes whole. */
function goneTo({ bar, from, to, inside }: Stretch): number {
  return inside ? to : Math.max(to, ...tupletsOf(bar).flatMap((group) => (group.from < to && group.end > from ? [group.end] : [])));
}

/** A part of the time of a beat, as beats: of its tuplet, or plain ones where they can be. */
function partOf(spans: readonly Span[], index: number, { timeSig }: TimedBar, from: number, to: number): Piece[] {
  const { tuplet } = spans[index]!.duration;
  if (tuplet !== undefined) return splitLength(from, to - from, timeSig, tuplet);
  return piecesOver(from, to, timeSig, offsetAt(spans, from, to));
}

/** Whether a beat is a plain rest with nothing on it that goes on: what is left of one is not stored. */
function isSilent(bar: TimedBar, duration: BeatDuration, beat: YBeat): boolean {
  return duration.tuplet === undefined && Object.keys(notesOn(beat)).length === 0 && Object.keys(carriedOf(markingsOn(bar, beat))).length === 0;
}

/** Make a beat end where another starts, before its own end, as beats tied to one another when one does not last so long. The beats it then is after its first; it is gone when too short to be any, as only members writing at once leave: nothing stays under what is written. */
function endAt(bar: TimedBar, spans: readonly Span[], index: number, to: number): Piece[] {
  const { at, duration, beat } = spans[index]!;
  const [first, ...rest] = partOf(spans, index, bar, at, to);
  if (first?.at !== at) {
    bar.beats.delete(positionKey(at));
    return [];
  }
  const pieces = isSilent(bar, duration, beat) ? [] : rest;
  const carried = carriedOf(markingsOn(bar, beat));
  setDuration(beat, first.duration);
  for (const piece of pieces) putBeat(bar, { piece, notes: tiedNotes(bar.reader.kind, notesOn(beat)), carried });
  return pieces;
}

/**
 * Take away what a voice holds in a stretch, but the beat that starts where it does, which
 * `putBeat` changes when something is put there. A beat that goes on into the stretch ends where it
 * starts; one that goes on past it keeps its notes from there on, up to the next beat, and what is
 * over all of its time (`carriedOf`). What is left of a plain rest that says nothing is not stored:
 * a note another member puts there at the same time would lose to it. A tuplet the stretch ends in
 * the middle of goes whole, unless the stretch is inside it.
 */
function clear(stretch: Stretch): void {
  const { bar, from, to, entries } = stretch;
  const { beats, reader } = bar;
  const changed = entries[0]?.piece.at === from;
  const spans = spansOf(beats, reader.kind);
  const gone = goneTo(stretch);
  const kept = new Set<string>();
  for (const [index, { at, end, duration, beat }] of spans.entries()) {
    kept.add(positionKey(at));
    if (end <= from || at >= gone) continue;
    if (end > to && gone === to && !isSilent(bar, duration, beat)) {
      const carried = carriedOf(markingsOn(bar, beat));
      const pieces = restOf(spans, index, bar, to);
      for (const entry of entriesOf(reader.kind, pieces, untiedNotes(notesOn(beat)))) putBeat(bar, { ...entry, carried });
      for (const piece of pieces) kept.add(positionKey(piece.at));
    }
    if (at < from) for (const piece of endAt(bar, spans, index, from)) kept.add(positionKey(piece.at));
    else if (at > from || !changed) beats.delete(positionKey(at));
  }
  // What reading leaves out in that time goes too: it is written over, though nobody saw it. Not what is left behind (`isMoved`): that is nothing.
  for (const [key, beat] of [...beats]) {
    const at = positionOf(key);
    if (at !== undefined && !isMoved(beat) && (at > from || (at === from && !changed)) && at < gone && !kept.has(key)) beats.delete(key);
  }
}

/** The time a beat holds from one that starts at `from`: its own, or all of the time of its tuplet, when that starts later. */
function heldFrom(from: number, { at, end, duration: { tuplet } }: Span): { from: number; end: number } {
  const time = tuplet && hasTime(tuplet, at, end) ? timeOfTuplet(tuplet) : undefined;
  return time !== undefined && time.from > from ? time : { from: at, end };
}

/**
 * Beats an undo brought back (`"beat"`) or gave their length back (`"length"`), by position, give way
 * to those another member wrote since, in its transaction: they end where one of those starts, and
 * one that starts under them comes back only after them, up to the next beat (docs/spec/commands.md,
 * section 8). A tie is taken off a note after one of them that goes on from nothing only when the undo
 * wrote it (`ours`). One given its length back that another member wrote on is among both: it gives way
 * to the rest. A tuplet of theirs that starts later has all of its time; of one that gave way to others in its own, rests
 * alone do not come back. What each that gave way is now, by position: where its beats are, none when
 * nothing is left of it. In a bar or a part out of the score too: it is to be right once that is back.
 */
export function giveWay(doc: Y.Doc, address: VoiceAddress, back: ReadonlyMap<string, "beat" | "length">, since: ReadonlySet<string>, ours: (notes: Y.Map<NoteJSON>, key: string) => boolean): Map<string, string[]> {
  const gave = new Map<string, string[]>();
  const bar = readDrawnWith(doc, [address.barId]).bar(address);
  if (bar === undefined) return gave;
  const { beats, reader } = bar;
  const spans = spansOf(beats, reader.kind);
  const theirs = spans.filter(({ at }) => since.has(positionKey(at)));
  for (const [index, { at, end, duration, beat }] of spans.entries()) {
    const key = positionKey(at);
    const what = back.get(key);
    if (what === undefined) continue;
    const others = theirs.filter((each) => each.at !== at).map((each) => heldFrom(at, each));
    const free = others.reduce((from, each) => (each.from <= from && each.end > from ? each.end : from), at);
    const next = others.find((each) => each.from > at && each.from < end);
    if (free > at) {
      if (what === "length") continue;
      const left = free >= end || isSilent(bar, duration, beat) ? [] : entriesOf(reader.kind, restOf(spans, index, bar, free), untiedNotes(notesOn(beat)));
      const carried = carriedOf(markingsOn(bar, beat));
      beats.delete(key);
      for (const entry of left) putBeat(bar, { ...entry, carried });
      gave.set(key, left.map(({ piece }) => positionKey(piece.at)));
    } else if (next !== undefined) {
      gave.set(key, [key, ...endAt(bar, spans, index, next.from).map((piece) => positionKey(piece.at))].filter((each) => beats.has(each)));
    } else continue;
    dropTiesAfter(doc, bar, end, (note) => ours(note.map, note.key));
  }
  const came = new Set([...back].flatMap(([key, what]) => (what === "beat" ? (gave.get(key) ?? [key]) : [])));
  const now = spansOf(beats, reader.kind);
  for (const { tuplet, from, end, whole } of tupletsIn(now)) {
    const ofIt = now.filter(({ at, duration }) => at >= from && at < end && sameTuplet(duration.tuplet, tuplet)).map(({ at, beat }) => ({ key: positionKey(at), beat }));
    const isLeftOver = ({ key, beat }: { key: string; beat: YBeat }) => came.has(key) && Object.keys(notesOn(beat)).length === 0 && Object.keys(markingsOn(bar, beat)).length === 0;
    if (!whole && ofIt.every(isLeftOver)) for (const { key } of ofIt) beats.delete(key);
  }
  return gave;
}

/** Write over stretches one after the other through a voice, in one transaction. */
function write(doc: Y.Doc, stretches: readonly Stretch[]): void {
  const last = stretches.at(-1);
  if (last === undefined) return;
  const gone = goneTo(last);
  // Where the beat that goes on past them ends: a dead note goes on in no second beat, should what is left of it take two.
  const past = spansOf(last.bar.beats, last.bar.reader.kind).find(({ at, end }) => at < gone && end > gone);
  const over = (): void => {
    for (const stretch of stretches) {
      clear(stretch);
      for (const entry of stretch.entries) putBeat(stretch.bar, entry);
    }
  };
  doc.transact(() => looseningTies(doc, last.bar, gone, past === undefined ? over : () => looseningTies(doc, last.bar, past.end, over)), LOCAL);
}

/** The bar after another in its voice; undefined at the end of the score, or when that bar has no such voice. */
function barAfter(drawn: Drawn, bar: TimedBar): TimedBar | undefined {
  const barId = drawn.barIds[drawn.barIds.indexOf(bar.barId) + 1];
  return barId === undefined ? undefined : drawn.bar({ partId: bar.partId, voice: bar.voice, barId });
}

interface Layout {
  stretches: Stretch[];
  reach: Reach;
  /** Whether the score ended first. */
  cut: boolean;
}

/**
 * Where beats go from a plain position on, one after the other: one that does not fit in its bar
 * goes on into the next, tied. They stop at the end of the score. A tuplet cannot go over a barline,
 * nor what one cut short keeps off the positions plain beats start at. What the tuplets say of where they stand counts from the first beat.
 * With a `length`, the time left of it after the last beat is emptied.
 */
function layOut(drawn: Drawn, start: TimedBar, from: number, beats: readonly { duration: BeatDuration; notes: Notes; markings?: BeatMarkings }[], length = 0): Layout | "tupletCrossesBar" {
  const stretches: { bar: TimedBar; from: number; to: number; inside: false; entries: Entry[] }[] = [];
  /** Where in the run the beat at hand starts: what its tuplet counts from. */
  let played = 0;
  let bar = start;
  let at = from;
  /** What the beat before ends with. */
  let ends: Notes | undefined;
  /** The stretch to put more in, in the next bar once this one is full; undefined at the end of the score. */
  const open = () => {
    if (at >= bar.room) {
      const next = barAfter(drawn, bar);
      if (next === undefined) return undefined;
      bar = next;
      at = 0;
    }
    if (stretches.at(-1)?.bar !== bar) stretches.push({ bar, from: at, to: at, inside: false, entries: [] });
    return stretches.at(-1)!;
  };
  for (const { duration: given, notes, markings } of beats) {
    if (open() === undefined) return { stretches, reach: { bar, end: at }, cut: true };
    const { tuplet, ...plain } = given;
    const time = tuplet && timeOfTuplet(tuplet);
    if (time && (at < played - time.from || at + time.end - played > bar.room)) return "tupletCrossesBar";
    const duration: BeatDuration = tuplet === undefined ? plain : { ...plain, tuplet: movedBy(tuplet, at - played) };
    let left = lengthOf(duration);
    played += left;
    const pieces: Piece[] = [];
    const placed: { entries: Entry[]; count: number }[] = [];
    while (left > 0) {
      const stretch = open();
      if (stretch === undefined) break;
      const length = Math.min(left, bar.room - at);
      if (length < left && (duration.tuplet !== undefined || !isPlain(at))) return "tupletCrossesBar";
      const here = length === lengthOf(duration) ? [{ at, duration }] : splitLength(at, length, bar.timeSig);
      pieces.push(...here);
      placed.push({ entries: stretch.entries, count: here.length });
      at += length;
      left -= length;
      stretch.to = at;
    }
    const { kind } = bar.reader;
    // What is over at once, a dead note, goes on in no second beat: one tied to it is a note of its own then.
    const goesOn = ([key, note]: [string, NoteJSON]) => ends === undefined || !note.tie || tieContinues(kind, note, ends[key]);
    const entries = entriesOf(kind, pieces, Object.fromEntries(Object.entries(notes).map((each) => (goesOn(each) ? each : [each[0], withoutFields(each[1], ["tie"])]))), markings);
    ends = entries.at(-1)?.notes;
    for (const { entries: into, count } of placed) into.push(...entries.splice(0, count));
    if (left > 0) return { stretches, reach: { bar, end: at }, cut: true };
  }
  for (let left = length - beats.reduce((sum, { duration }) => sum + lengthOf(duration), 0); left > 0; ) {
    const stretch = open();
    if (stretch === undefined) return { stretches, reach: { bar, end: at }, cut: true };
    const here = Math.min(left, bar.room - at);
    at += here;
    left -= here;
    stretch.to = at;
  }
  return { stretches, reach: { bar, end: at }, cut: false };
}

/**
 * Write one beat from a position on; inside a tuplet it stops at the tuplet's end. In one cut short,
 * which other beats stand in the way of, it is a plain beat at the start of it, and stops further on
 * where the tuplet would end without them. On a beat such a tuplet keeps off the positions plain
 * beats start at, it is a plain beat that stops at the end of the bar. Undefined, nothing written,
 * where no beat can start: past the bar, or off the beats of a tuplet.
 */
function writeOver(doc: Y.Doc, drawn: Drawn, bar: TimedBar, at: number, typed: TypedDuration, notes: Notes, markings?: BeatMarkings): Reach | undefined {
  const { value, dots } = onGrid({ dots: 0, ...typed });
  if (at >= bar.room) return undefined;
  const spans = spansOf(bar.beats, bar.reader.kind);
  const group = tupletAt(spans, at);
  if (group === undefined || (!group.whole && isPlain(at))) {
    if (!canStart(drawn, bar, at)) return undefined;
    if (!isPlain(at)) {
      const end = Math.min(at + lengthOf({ value, dots }), bar.room);
      const pieces = end === at + lengthOf({ value, dots }) ? [{ at, duration: { value, dots } }] : piecesOver(at, end, bar.timeSig, offsetAt(spans, at, end));
      write(doc, [{ bar, from: at, to: end, inside: false, entries: entriesOf(bar.reader.kind, pieces, notes, markings) }]);
      return { bar, end };
    }
    const laid = layOut(drawn, bar, at, [{ duration: { value, dots }, notes, ...(markings && { markings }) }]);
    if (laid === "tupletCrossesBar") return undefined;
    write(doc, laid.stretches);
    return laid.reach;
  }
  if (!drawn.slots(bar).some((slot) => slot.at === at)) return undefined;
  const duration: BeatDuration = { value, dots, tuplet: group.tuplet };
  const end = Math.min(at + lengthOf(duration), reachOf(group, bar.room));
  const pieces = end === at + lengthOf(duration) ? [{ at, duration }] : splitLength(at, end - at, bar.timeSig, group.tuplet);
  write(doc, [{ bar, from: at, to: end, inside: true, entries: entriesOf(bar.reader.kind, pieces, notes, markings) }]);
  return { bar, end };
}

/** Where typing goes on after something written, in the voice of the cursor; null at the end of the score. */
function placeAfter(drawn: Drawn, cursor: Cursor, { bar, end }: Reach): Cursor | null {
  if (end < bar.room) return { ...cursor, barId: bar.barId, at: positionKey(end) };
  const next = barAfter(drawn, bar);
  return next === undefined ? null : { ...cursor, barId: next.barId, at: "0" };
}

/** What writing a beat gives: where typing goes on, and where the beat is. */
export interface Written {
  /** The place after the beat; the same as `written` at the end of the score. */
  cursor: Cursor;
  written: Cursor;
}

/**
 * Write a beat of these notes (none: a rest) over a duration from the cursor on, one command. What
 * does not fit in the bar goes on into the next ones, tied, and stops at the end of the score;
 * inside a tuplet, it stops at the tuplet's end. A beat
 * already there keeps its markings but its grace chord, unless `markings` says exactly what the beat
 * is to hold. Null, nothing written, when no beat can start there (`Cursor.at` may be a position
 * inside a rest, not a place yet), for markings the kind of the part has not, or for a value nested
 * too deep (#102).
 */
export function writeBeat(doc: Y.Doc, cursor: Cursor, duration: TypedDuration, notes: Notes, markings?: BeatMarkings): Written | null {
  const drawn = readDrawn(doc);
  const bar = drawn.bar(cursor);
  const at = positionOf(cursor.at);
  const copies = writable(notes, markings);
  if (bar === undefined || at === undefined || copies === undefined || !Object.keys(markings ?? {}).every((field) => beatFieldFits(field, bar.reader.kind))) return null;
  const reach = writeOver(doc, drawn, bar, at, duration, ...copies);
  return reach === undefined ? null : { cursor: placeAfter(drawn, cursor, reach) ?? cursor, written: cursor };
}

/** Why runs of beats were not written: they would start inside a tuplet, or one of their own tuplets would go over a barline. */
export type RunRefusal = "insideTuplet" | "tupletCrossesBar";

/** Beats to write one after the other in a voice, and the place they start at. */
export interface Run extends VoiceAddress {
  /** In units. */
  at: number;
  beats: readonly FragmentBeat[];
}

/** Where runs written end, and whether the score ended before they did. */
export interface RunsWritten {
  barId: string;
  /** In units, up to the length of that bar. */
  end: number;
  cut: boolean;
}

/** Whether an entry is only time without notes: a rest that says nothing a rest nobody wrote does not. */
export function isSilence({ piece, notes, markings, carried }: Entry): boolean {
  return piece.duration.tuplet === undefined && [notes, markings ?? {}, carried ?? {}].every((fields) => Object.keys(fields).length === 0);
}

/** A stretch with nothing put in it when it is a whole bar of rests: a bar nothing is written in is one whole-bar rest. */
function withoutSilence(stretch: Stretch): Stretch {
  return stretch.from === 0 && stretch.to >= stretch.bar.room && stretch.entries.every(isSilence) ? { ...stretch, entries: [] } : stretch;
}

/**
 * Write over `length` units of voices from one time on, one command: in each the beats of its run
 * one after the other, tuplets as they are, each to hold exactly what it does here, and nothing
 * after the last of them. Started on the first beat of a tuplet, it takes the place of the whole
 * tuplet. Refused, nothing written in any voice, inside a tuplet of one of them, or when a tuplet
 * would go over a barline; null when one of the places is gone. The beats are the caller's to check
 * (`parsePlain`, `writableCopy`), and to have only whole tuplets and not to last longer than `length`.
 */
export function writeRuns(doc: Y.Doc, drawn: Drawn, runs: readonly Run[], length: number): RunsWritten | RunRefusal | null {
  const layouts: Layout[] = [];
  for (const { at, beats, ...address } of runs) {
    const bar = drawn.bar(address);
    if (bar === undefined || at >= bar.room) return null;
    const group = tupletAt(spansOf(bar.beats, bar.reader.kind), at);
    if (!isPlain(at) || !canStart(drawn, bar, at) || (group !== undefined && group.from !== at)) return "insideTuplet";
    const laid = layOut(
      drawn,
      bar,
      at,
      beats.map(({ value, dots, tuplet, notes, ...markings }) => ({ duration: tuplet === undefined ? { value, dots } : { value, dots, tuplet }, notes, markings })),
      length,
    );
    if (laid === "tupletCrossesBar") return laid;
    layouts.push(laid);
  }
  const [first] = layouts;
  if (first === undefined) return null;
  doc.transact(() => layouts.forEach(({ stretches }) => write(doc, stretches.map(withoutSilence))), LOCAL);
  return { barId: first.reach.bar.barId, end: first.reach.end, cut: first.cut };
}

/**
 * Put a beat of notes where a rest nobody wrote is drawn, as long as that rest (a whole bar: tied
 * beats when one does not last so long). False, nothing written, where none can be (`canFill`).
 */
export function fillRest(doc: Y.Doc, drawn: Drawn, placed: Placed, notes: Notes): boolean {
  if (!canFill(drawn, placed)) return false;
  const { bar, slot } = placed;
  const { at, end, duration } = slot;
  const pieces = end === at + lengthOf(duration) ? [{ at, duration }] : splitLength(at, end - at, bar.timeSig);
  write(doc, [{ bar, from: at, to: end, inside: true, entries: entriesOf(bar.reader.kind, pieces, notes) }]);
  return true;
}

/**
 * Store the rest drawn where nobody wrote one, for a marking to stand on; in the transaction of the
 * marking. One that no single beat lasts as long as (an empty bar of 5/4) is stored as its first, the
 * others only when the marking goes on over all of it (`carriedOf`).
 */
export function storeRest({ bar, slot }: Placed, markings: BeatMarkings): YBeat {
  putBeat(bar, { piece: { at: slot.at, duration: slot.duration }, notes: {} });
  const carried = carriedOf(markings);
  const end = slot.at + lengthOf(slot.duration);
  if (Object.keys(carried).length > 0) for (const piece of splitLength(end, slot.end - end, bar.timeSig)) putBeat(bar, { piece, notes: {}, carried });
  return bar.beats.get(positionKey(slot.at))!;
}

/**
 * Add notes to the beat at the cursor, a chord, one command: each takes the place of one with its
 * key. Where nothing is written it makes a beat as long as the rest drawn there. False, nothing
 * written, when no beat or rest starts there, or for a value nested too deep (#102). A note
 * tied on from one another takes the place of is one of its own then, as where a beat is written over.
 */
export function addNotes(doc: Y.Doc, cursor: Cursor, notes: Notes): boolean {
  const drawn = readDrawn(doc);
  const placed = drawn.at(cursor);
  const copies = writable(notes);
  if (placed === undefined || copies === undefined || Object.keys(notes).length === 0) return false;
  const { beat } = placed.slot;
  if (beat === undefined) return fillRest(doc, drawn, placed, copies[0]);
  const there = beat.get("notes") as Y.Map<NoteJSON>;
  const changed = Object.entries(copies[0]).filter(([key, note]) => !same(there.get(key), note));
  if (changed.length === 0) return true;
  doc.transact(() => {
    looseningTies(doc, placed.bar, placed.slot.end, () => {
      for (const [key, note] of changed) there.set(key, note);
    });
  }, LOCAL);
  return true;
}

// Lengths ---------------------------------------------------------------------------------------

/** A note value and its dots, as a `LengthChange` sees and gives them; the tuplet of a beat stays its own. */
export type PlainDuration = Required<TypedDuration>;

/**
 * What a key does to durations: told all it is to change, it gives what each becomes. A beat whose
 * duration is given back as it was stays. For the duration selected for the next note too:
 * `change([mine])(mine)`.
 */
export type LengthChange = (seen: readonly PlainDuration[]) => (duration: PlainDuration) => PlainDuration;

/** This duration, whatever it was. */
export function lengthTo({ value, dots = 0 }: TypedDuration): LengthChange {
  return () => () => onGrid({ value, dots });
}

function valueBeside(value: NoteValue, step: 1 | -1): NoteValue | undefined {
  return NOTE_VALUES[NOTE_VALUES.indexOf(value) + step];
}

/** Half as long (`step` 1, Q) or twice (-1, W), the dots kept; the shortest and the longest value stay. */
export function durationStep(step: 1 | -1): LengthChange {
  return () => ({ value, dots }) => onGrid({ value: valueBeside(value, step) ?? value, dots });
}

/** The next shorter (`step` 1, Shift+Q) or longer (-1, Shift+W) of the values with and without a dot: ♩ ♩. 𝅗𝅥 𝅗𝅥. … A second dot counts as the first; a 64th has none. */
export function dottedStep(step: 1 | -1): LengthChange {
  return () => (duration) => {
    const { value, dots } = duration;
    if (step === 1 && dots > 0) return { value, dots: dots === 2 ? 1 : 0 };
    if (step === -1 && dots === 0 && onGrid({ value, dots: 1 }).dots === 1) return { value, dots: 1 };
    const beside = valueBeside(value, step);
    return beside === undefined ? duration : onGrid({ value: beside, dots: step === 1 ? 1 : 0 });
  };
}

/** One dot, or two: on, unless all have as many of them as they can, then off. */
export function dotToggle(dots: 1 | 2): LengthChange {
  return (seen) => {
    const on = !seen.every((duration) => duration.dots === onGrid({ value: duration.value, dots }).dots);
    return ({ value }) => onGrid({ value, dots: on ? dots : 0 });
  };
}

/** What is drawn at the cursor. */
export interface DrawnBeat {
  duration: BeatDuration;
  /** Whether it has no notes. */
  rest: boolean;
  /** False for a rest nobody wrote: time that is empty. */
  stored: boolean;
}

/** The beat or the rest that starts at the cursor; null where none is drawn. */
export function drawnBeatAt(doc: Y.Doc, cursor: Cursor): DrawnBeat | null {
  const placed = readDrawn(doc).at(cursor);
  if (placed === undefined || !placed.slot.drawn) return null;
  return { duration: placed.slot.duration, rest: isRest(placed), stored: placed.slot.beat !== undefined };
}

/** Whether a tuplet of the voice goes over the time of a place, though no beat of it need start there. */
export function inTuplet(doc: Y.Doc, cursor: Cursor): boolean {
  const bar = readDrawn(doc).bar(cursor);
  return bar !== undefined && tupletAt(spansOf(bar.beats, bar.reader.kind), positionOf(cursor.at) ?? 0) !== undefined;
}

/**
 * Give what is drawn at a place another duration, in the transaction of its command: a shorter
 * beat leaves a rest after it, a longer one is written over what follows, as `writeBeat` does; a
 * rest nobody wrote is stored with its new length. Where it then ends; undefined, nothing changed,
 * when it lasts so long already.
 */
function changeLength(doc: Y.Doc, drawn: Drawn, { bar, slot }: Placed, to: PlainDuration): Reach | undefined {
  const { at, beat } = slot;
  const { tuplet } = slot.duration;
  const changed: BeatDuration = tuplet === undefined ? to : { ...to, tuplet };
  const end = at + lengthOf(changed);
  if (end === slot.end || at >= bar.room) return undefined;
  if (beat === undefined) return writeOver(doc, drawn, bar, at, to, {});
  if (end > slot.end) return writeOver(doc, drawn, bar, at, to, notesOn(beat), markingsOn(bar, beat));
  const carried = carriedOf(markingsOn(bar, beat));
  const spans = spansOf(bar.beats, bar.reader.kind);
  // Up to the next beat, which one lengthened by another member at the same time may go past.
  const free = Math.min(slot.end, bar.room, spans.find((span) => span.at > at)?.at ?? Infinity);
  const index = spans.findIndex((span) => span.at === at);
  doc.transact(() => {
    looseningTies(doc, bar, slot.end, () => {
      setDuration(beat, changed);
      // A tuplet keeps its rests stored, as it was made with them; and what goes on over the time freed is not broken off by it.
      if (tuplet === undefined && Object.keys(carried).length === 0) return;
      for (const piece of partOf(spans, index, bar, end, free)) putBeat(bar, { piece, notes: {}, carried });
    });
  }, LOCAL);
  return { bar, end };
}

const plain = ({ slot }: Placed): PlainDuration => ({ value: slot.duration.value, dots: slot.duration.dots });

const A_QUARTER: PlainDuration = { value: 4, dots: 0 };

/**
 * What a change of the duration at a place starts from: what is drawn there, but a quarter in a bar
 * nothing is written in, as in MuseScore: its rest stands for the bar, whatever it lasts, and a dot
 * on it would go on over the next bar.
 */
function changedFrom(placed: Placed): PlainDuration {
  const { bar, slot } = placed;
  const drawn = plain(placed);
  const empty = slot.beat === undefined && slot.at === 0 && slot.end >= bar.room;
  return empty && lengthOf(drawn) > lengthOf(A_QUARTER) ? A_QUARTER : drawn;
}

/** `duration`, or what a change makes of the duration there, for what is drawn at the cursor (`changeLength`), one command. False, nothing changed, where nothing is drawn, or it lasts so long already. */
export function changeLengthAt(doc: Y.Doc, cursor: Cursor, duration: TypedDuration | LengthChange): boolean {
  const drawn = readDrawn(doc);
  const placed = drawn.at(cursor);
  if (placed === undefined || !placed.slot.drawn) return false;
  const change = typeof duration === "function" ? duration : lengthTo(duration);
  const from = changedFrom(placed);
  return changeLength(doc, drawn, placed, change([from])(from)) !== undefined;
}

/** Whether what is at a slot goes on in the next one, as `entriesOf` writes a beat as several: tied, a rest in rests. */
function goesOnIn(placed: Placed, next: Placed): boolean {
  if (next.slot.beat === undefined) return false;
  if (isRest(placed)) return isRest(next);
  return !isRest(next) && notesAt(next).every(({ seen }) => seen.tie === true);
}

/**
 * The beats something just written at a place is there in, that at the place first: several when it
 * goes on over a barline. `until` is the place after it, or null when it goes on as far as it can, at
 * the end of the score. Only the first when what follows is no part of it: another beat, or one tied
 * to it later.
 */
export function beatsWritten(doc: Y.Doc, cursor: Cursor, until: Pick<Cursor, "barId" | "at"> | null): Cursor[] {
  const drawn = readDrawn(doc);
  const first = drawn.at(cursor);
  if (first === undefined) return [cursor];
  const placed = [first];
  for (;;) {
    const { bar, slot } = placed.at(-1)!;
    const after = placeAfter(drawn, cursor, { bar, end: slot.end });
    const next = drawn.after(bar, slot.at);
    const goesOn = next !== undefined && goesOnIn(first, next);
    const there = until === null ? !goesOn : after?.barId === until.barId && after.at === until.at;
    if (there) return placed.map((each) => ({ ...cursor, barId: each.bar.barId, at: positionKey(each.slot.at) }));
    if (!goesOn) return [cursor];
    placed.push(next);
  }
}

/** How long beats one after the other last together, in units; those of a tuplet what is written. */
function unitsTogether(slots: readonly Slot[]): number {
  const { tuplet } = slots[0]!.duration;
  return slots.reduce((sum, { at, end }) => sum + end - at, 0) * (tuplet === undefined ? 1 : tuplet.actual / tuplet.normal);
}

/** The one duration that lasts as long as beats together; undefined when none does. */
function durationTogether(slots: readonly Slot[]): PlainDuration | undefined {
  const { value, dots } = (slots.length === 1 ? slots[0]!.duration : durationLasting(unitsTogether(slots))) ?? {};
  return value && { value, dots: dots! };
}

/** `durationTogether`, or the longest value that lasts no longer. */
export function lengthTogether(slots: readonly Slot[]): PlainDuration {
  return durationTogether(slots) ?? { value: NOTE_VALUES.find((each) => lengthOf({ value: each, dots: 0 }) <= unitsTogether(slots)) ?? 64, dots: 0 };
}

/** The value a step of a dot goes to from beats together (`dottedStep`): when no one value lasts as long as they do, the next that lasts longer, or shorter. */
function steppedTogether(slots: readonly Slot[], step: 1 | -1): PlainDuration {
  const from = durationTogether(slots);
  if (from !== undefined) return dottedStep(step)([from])(from);
  const units = unitsTogether(slots);
  const all = NOTE_VALUES.flatMap((value) => ([1, 0] as const).map((dots): PlainDuration => onGrid({ value, dots })));
  return (step === 1 ? all.find((each) => lengthOf(each) < units) : all.filter((each) => lengthOf(each) > units).at(-1)) ?? all[0]!;
}

/**
 * Make something just written a step of a dot shorter (`step` 1, Shift+Q in input mode) or longer
 * (-1, Shift+W), all the beats it is there in (`beatsWritten`) as the one it was typed as, one
 * command: where typing goes on after it then, and its new duration. One the end of the score cut
 * short gets no longer: only the duration does. Null where nothing is there, or it lasts so long already.
 */
export function changeLengthTyped(doc: Y.Doc, beats: readonly Cursor[], step: 1 | -1): (Written & { duration: PlainDuration }) | null {
  const drawn = readDrawn(doc);
  const placed = beats.flatMap((beat) => drawn.at(beat) ?? []);
  const cursor = beats[0]!;
  if (placed[0]?.slot.beat === undefined) return null;
  const slots = placed.map(({ slot }) => slot);
  const duration = steppedTogether(slots, step);
  if (lengthOf(duration) === unitsTogether(slots)) return null;
  const last = placed.at(-1)!;
  if (step === -1 && placed.length > 1 && last.slot.end >= last.bar.room && barAfter(drawn, last.bar) === undefined) return { cursor, written: cursor, duration };
  let reach: Reach | undefined;
  const change = (): void => {
    for (const { bar, slot } of placed.slice(1)) {
      const beat = slot.beat!;
      const notes = beat.get("notes") as Y.Map<NoteJSON>;
      for (const key of [...notes.keys()]) notes.delete(key);
      // One of a tuplet stays, and what goes on over it, as where a single beat is made shorter.
      if (isSilent(bar, slot.duration, beat)) bar.beats.delete(positionKey(slot.at));
    }
    const now = readDrawn(doc, drawn.barIds);
    const first = now.at(cursor)!;
    reach = changeLength(doc, now, first, duration) ?? { bar: first.bar, end: first.slot.end };
  };
  doc.transact(() => looseningTies(doc, last.bar, last.slot.end, change), LOCAL);
  return { cursor: placeAfter(drawn, cursor, reach!) ?? cursor, written: cursor, duration };
}

/**
 * Change the duration of every beat of a selection, one command, voice by voice from the first to
 * the last: one written over meanwhile by a beat before it is passed over. The rests nobody wrote
 * are changed only when nothing else is there, that of an empty bar from a quarter. False when nothing changed.
 */
export function changeLengths(doc: Y.Doc, selection: Selection, duration: TypedDuration | LengthChange): boolean {
  const drawn = readDrawn(doc);
  const voices = selectedVoices(doc, drawn, selection).map(placedIn);
  const stored = voices.map((placed) => placed.filter(({ slot }) => slot.beat !== undefined));
  const chosen = stored.some((placed) => placed.length > 0) ? stored : voices;
  const turn = (typeof duration === "function" ? duration : lengthTo(duration))(chosen.flat().map(changedFrom));
  if (chosen.flat().every((placed) => lengthOf(turn(changedFrom(placed))) === lengthOf(plain(placed)))) return false;
  let changed = false;
  doc.transact(() => {
    for (const voice of chosen) {
      let reach: { barIndex: number; end: number } | undefined;
      for (const { bar, slot } of voice) {
        const barIndex = drawn.barIds.indexOf(bar.barId);
        if (reach !== undefined && (barIndex < reach.barIndex || (barIndex === reach.barIndex && slot.at < reach.end))) continue;
        // As it is after the changes before it.
        const now = readDrawn(doc, drawn.barIds);
        const placed = now.at({ ...bar, at: positionKey(slot.at) });
        const reached = placed && changeLength(doc, now, placed, turn(changedFrom(placed)));
        if (reached === undefined) continue;
        changed = true;
        reach = { barIndex: drawn.barIds.indexOf(reached.bar.barId), end: reached.end };
      }
    }
  }, LOCAL);
  return changed;
}

// Tuplets ---------------------------------------------------------------------------------------

/** Why no tuplet was made: its beats would be plain ones or too short, it would be inside another, or go past the end of the bar. */
export type TupletRefusal = "notATuplet" | "insideTuplet" | "pastBar";

/**
 * Divide a duration from the cursor on into `actual` beats, one command: the first keeps what the
 * beat that starts there holds, the others are rests, under its hairpin and slur too. True, or why nothing was done; null when the
 * cursor's place is gone.
 */
export function makeTupletAt(doc: Y.Doc, cursor: Cursor, { value, dots = 0 }: TypedDuration, actual: number): true | TupletRefusal | null {
  const drawn = readDrawn(doc);
  const bar = drawn.bar(cursor);
  const from = positionOf(cursor.at);
  if (bar === undefined || from === undefined || from >= bar.room) return null;
  const length = lengthOf({ value, dots });
  const found = tupletOver(length, actual);
  if (found === undefined) return "notATuplet";
  const spans = spansOf(bar.beats, bar.reader.kind);
  const inside = tupletAt(spans, from);
  // One other beats stand in is written over from its start on, as a beat typed there does.
  if (!isPlain(from) || !canStart(drawn, bar, from) || (inside !== undefined && (inside.whole || inside.from !== from))) return "insideTuplet";
  if (from + length > bar.room) return "pastBar";
  const duration: BeatDuration = { value: found.value, dots: 0, tuplet: { ...found.tuplet, start: positionKey(from), end: positionKey(from + length) } };
  const first = spans.find(({ at }) => at === from)?.beat;
  const markings = first === undefined ? {} : markingsOn(bar, first);
  const entries = Array.from({ length: actual }, (_, index): Entry => {
    const piece = { at: from + index * lengthOf(duration), duration };
    return index === 0 && first !== undefined ? { piece, notes: notesOn(first), markings } : { piece, notes: {}, carried: carriedOf(markings) };
  });
  write(doc, [{ bar, from, to: from + length, inside: false, entries }]);
  return true;
}

/** The one beat, or the few, of a stretch no tuplet divides any more. */
function plainPieces(from: number, end: number, { timeSig }: TimedBar): Piece[] {
  const duration = durationLasting(end - from);
  return duration === undefined ? splitLength(from, end - from, timeSig) : [{ at: from, duration }];
}

/** The time a tuplet can give to plain beats: its own, but what other beats of the voice take of it. */
function timeLeftOf({ tuplet, from, end, whole }: TupletGroup, spans: readonly Span[]): { from: number; end: number } {
  if (whole || !hasTime(tuplet, from, end)) return { from, end };
  const time = timeOfTuplet(tuplet);
  const before = spans.filter(({ at }) => at < from).map((span) => span.end);
  const after = spans.filter(({ at }) => at >= end).map(({ at }) => at);
  return { from: Math.min(from, Math.max(time.from, ...before)), end: Math.min(time.end, ...after) };
}

/**
 * Undo the tuplet the cursor is in, one command: its first notes last as long as all of it did, or
 * as what other beats leave of it. False, nothing changed, when the cursor is in none, or in one
 * whose time then starts or ends where no plain beat can.
 */
export function removeTuplet(doc: Y.Doc, cursor: Cursor): boolean {
  const drawn = readDrawn(doc);
  const bar = drawn.bar(cursor);
  const at = positionOf(cursor.at);
  if (bar === undefined || at === undefined) return false;
  const spans = spansOf(bar.beats, bar.reader.kind);
  const group = tupletAt(spans, at);
  if (group === undefined) return false;
  const { from, end } = timeLeftOf(group, spans);
  if (!isPlain(from) || !isPlain(end)) return false;
  const placed = drawn.slots(bar).flatMap((slot) => (slot.at >= from && slot.at < end ? [{ bar, slot }] : []));
  const kept = (placed.find((each) => !isRest(each)) ?? placed[0])?.slot.beat;
  write(doc, [{ bar, from, to: end, inside: true, entries: entriesOf(bar.reader.kind, plainPieces(from, end, bar), kept ? notesOn(kept) : {}, kept && markingsOn(bar, kept)) }]);
  return true;
}

/** Make a whole tuplet one rest of its length, in the transaction of its command (Delete over all of it). */
export function restTuplet(doc: Y.Doc, bar: TimedBar, from: number, end: number): void {
  const entries = plainPieces(from, end, bar).map((piece): Entry => ({ piece, notes: {} }));
  write(doc, [{ bar, from, to: end, inside: true, entries }]);
}

// Going on from what is there -------------------------------------------------------------------

/** The notes of a slot, their own fields as stored. */
function ownNotesAt(placed: Placed | undefined): Record<string, NoteJSON> {
  return Object.fromEntries(notesAt(placed).map(({ key, stored }) => [key, stored]));
}

/**
 * R without a selection, one command: the notes at the cursor again, right after them (after `last`,
 * the last beat they go on in, when given), as long or for `duration` (the one chosen in input mode),
 * up to the end of the tuplet when in one. On a rest,
 * the last notes before it, there. Not what the beat holds besides (a dynamic, a text). Null when
 * there is nothing to repeat, or no room after it.
 */
export function repeatBeatAt(doc: Y.Doc, cursor: Cursor, duration?: TypedDuration, last?: Cursor): Written | null {
  const drawn = readDrawn(doc);
  const here = drawn.at(cursor);
  if (here === undefined) return null;
  const source = isRest(here) ? notesBefore(drawn, here.bar, here.slot.at) : here;
  if (source === undefined) return null;
  const { bar, slot } = (last && drawn.at(last)) ?? here;
  const target = source === here ? placeAfter(drawn, cursor, { bar, end: slot.end }) : cursor;
  const { value, dots } = source.slot.duration;
  return target && writeBeat(doc, target, duration ?? { value, dots }, untiedNotes(ownNotesAt(source)));
}

/**
 * T in input mode, one command: the notes just before the cursor go on from it, tied, for a
 * duration, as `writeBeat` writes them. Null when there are none that end there and can (a dead
 * note is over at once).
 */
export function writeTied(doc: Y.Doc, cursor: Cursor, duration: TypedDuration): Written | null {
  const drawn = readDrawn(doc);
  const at = positionOf(cursor.at);
  const before = at === undefined ? undefined : drawn.before(cursor, at);
  if (before === undefined || at === undefined) return null;
  const { bar, slot } = before;
  // Nothing is drawn in the time a second voice, or a pickup bar, has nothing written in.
  if (bar.barId === cursor.barId ? slot.end < at : at !== 0) return null;
  const notes = tiedNotes(bar.reader.kind, ownNotesAt(before));
  if (bar.reader.kind === "pitched") for (const [key, note] of Object.entries(notes)) notes[key] = spelledFrom(drawn, bar.barId, cursor.barId, key, note);
  return Object.keys(notes).length === 0 ? null : writeBeat(doc, cursor, duration, notes);
}

/** A note of one bar as another is to hold it to be drawn on the same position (#182): with the spelling it is drawn with in its own, where the key of the other would draw it elsewhere (an unspelled B♭ of F major is "Bb" in a bar of C major). */
function spelledFrom(drawn: Drawn, from: string, to: string, key: string, note: NoteJSON): NoteJSON {
  const spell = spellCarriedTo(pitchOfKey(key), note.spell, drawn.keySig(from), drawn.keySig(to));
  return spell === undefined ? note : { ...note, spell };
}

/** The beats a voice gets for one that comes from another: itself, or in a tuplet that is not there yet all of it, its other beats rests. Undefined where the rhythm there is another. */
function stretchFor(to: TimedBar, { bar, slot }: Placed, slots: readonly Slot[], notes: Notes): Stretch | undefined {
  const { at, end, duration } = slot;
  const entry: Entry = { piece: { at, duration }, notes };
  const groups = tupletsOf(to).filter((group) => group.from < end && group.end > at);
  if (duration.tuplet === undefined) return groups.length > 0 || !isPlain(at) ? undefined : { bar: to, from: at, to: end, inside: false, entries: [entry] };
  const group = tupletAt(spansOf(bar.beats, bar.reader.kind), at);
  if (group === undefined || !group.whole) return undefined;
  if (groups.some((each) => same(each, group))) return { bar: to, from: at, to: end, inside: true, entries: [entry] };
  const inTuplet = (each: { at: number; end: number }) => each.at < group.end && each.end > group.from;
  if (spansOf(to.beats, to.reader.kind).some(inTuplet)) return undefined;
  const entries = slots.filter(inTuplet).map((each): Entry => (each.at === at ? entry : { piece: { at: each.at, duration: each.duration }, notes: {} }));
  return { bar: to, from: group.from, to: group.end, inside: false, entries };
}

/**
 * What moves notes of a beat to the same time in another voice of its bar, in the transaction of
 * their command: onto the beat there when it lasts as long, or where no note is in that time; all
 * of them with what the beat holds besides, where the one there has none of its own. Undefined where
 * the rhythm there is another.
 */
export function carriedToVoice(drawn: Drawn, placed: Placed, keys: readonly string[], voice: string): ((doc: Y.Doc) => void) | undefined {
  const { bar, slot } = placed;
  const { at, end, duration, beat } = slot;
  const to = drawn.bar({ partId: bar.partId, barId: bar.barId, voice });
  if (to === undefined || beat === undefined || end > to.room) return undefined;
  const own = Object.entries(notesOn(beat));
  const notes = Object.fromEntries(own.filter(([key]) => keys.includes(key)));
  const whole = own.length === Object.keys(notes).length;
  const there = drawn.slots(to).filter((each) => !isRest({ bar: to, slot: each }) && each.at < end && each.end > at);
  const joined = there.length === 1 && there[0]!.at === at && same(there[0]!.duration, duration) ? there[0]!.beat : undefined;
  const stretch = there.length > 0 ? undefined : stretchFor(to, placed, drawn.slots(bar), notes);
  if (joined === undefined && stretch === undefined) return undefined;
  return (doc) => {
    const markings = whole ? markingsOn(bar, beat) : {};
    if (stretch !== undefined) write(doc, [stretch]);
    const arrived = to.beats.get(positionKey(at))!;
    const chord = arrived.get("notes") as Y.Map<NoteJSON>;
    for (const [key, note] of Object.entries(notes)) if (!chord.has(key)) chord.set(key, note);
    for (const [field, value] of Object.entries(markings)) if (!arrived.has(field)) arrived.set(field, value);
    looseningTies(doc, bar, end, () => {
      if (whole && duration.tuplet === undefined) {
        bar.beats.delete(positionKey(at));
        return;
      }
      const left = beat.get("notes") as Y.Map<NoteJSON>;
      for (const key of Object.keys(notes)) left.delete(key);
      if (whole) for (const field of MARKING_FIELDS) setField(beat, field, undefined);
    });
  };
}
