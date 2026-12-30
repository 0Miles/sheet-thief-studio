// The notes tied to one another, as the commands keep them so (docs/spec/commands.md, 5.1
// and 5.4): a length written over a barline is one note to the member, though each bar holds a
// beat of its own. The model's own.
import type * as Y from "yjs";

import { tieContinues } from "./flags";
import { allBars, allParts, MAX_STAVES, ordered, partsOf, type VoiceAddress, voiceKeys } from "./schema";
import { isInScore } from "./takenOut";
import { withoutFields, type NoteChange, writeNoteChanges } from "./values";
import { type Drawn, noteAt, notesAt, type NoteSpot, type Placed, readDrawn, readDrawnWith } from "./voices";

/** The note a tied note goes on from: the one with its key just before it; none when it is not tied, or its tie dangles. */
export function noteBefore(drawn: Drawn, note: NoteSpot): NoteSpot | undefined {
  if (note.seen.tie !== true) return undefined;
  const before = noteAt(drawn.before(note.bar, note.slot.at), note.key);
  return tieContinues(note.bar.reader.kind, note.seen, before?.seen) ? before : undefined;
}

/** The same note just after another, which a tie can go on to: the same pitch, or on a string the same fret. */
export function sameAfter(drawn: Drawn, note: NoteSpot): NoteSpot | undefined {
  const after = noteAt(drawn.after(note.bar, note.slot.at), note.key);
  return after !== undefined && tieContinues(note.bar.reader.kind, after.seen, note.seen) ? after : undefined;
}

/** The note tied to another: the same one just after it, when it is tied. */
function noteAfter(drawn: Drawn, note: NoteSpot): NoteSpot | undefined {
  const after = sameAfter(drawn, note);
  return after?.seen.tie === true ? after : undefined;
}

/** The notes tied on from another, each from the one before it. */
export function tiedOn(drawn: Drawn, note: NoteSpot): NoteSpot[] {
  const notes: NoteSpot[] = [];
  for (let after = noteAfter(drawn, note); after !== undefined; after = noteAfter(drawn, after)) notes.push(after);
  return notes;
}

/** A note with every note it is tied to, before and after: what sounds as one. */
export function tiedWith(drawn: Drawn, note: NoteSpot): NoteSpot[] {
  const notes = [note, ...tiedOn(drawn, note)];
  for (let before = noteBefore(drawn, note); before !== undefined; before = noteBefore(drawn, before)) notes.unshift(before);
  return notes;
}

/** The notes that start at a position of a voice: at the end of its bar, or of what is in a pickup bar, in the next. */
function startingAt(drawn: Drawn, address: VoiceAddress, at: number): NoteSpot[] {
  const room = drawn.bar(address)?.room ?? 0;
  const placed: Placed | undefined = at >= room ? drawn.after(address, Infinity) : drawn.after(address, at - 1);
  if (placed === undefined || (at < room && placed.bar.barId === address.barId && placed.slot.at !== at)) return [];
  return notesAt(placed);
}

/** Those of them that go on from the ones before them. */
const tiedFrom = (drawn: Drawn, address: VoiceAddress, at: number): NoteSpot[] => startingAt(drawn, address, at).filter((note) => noteBefore(drawn, note) !== undefined);

/**
 * Make a change to what ends at a position of a voice, then take the ties off the notes there that
 * went on from it and no longer do: they are notes of their own now. Ties that dangled before are
 * left as they are, flagged. In the transaction of the change.
 */
export function looseningTies(doc: Y.Doc, address: VoiceAddress, at: number, change: () => void): void {
  const { barIds } = readDrawn(doc);
  loosening(doc, (drawn) => tiedFrom(drawn, address, at), change, barIds);
}

/**
 * Make a change to whole bars, to how long they are or to what comes after them, then take the ties
 * off the notes of any part that went on from their ends and no longer do (`looseningTies`). In the
 * transaction of the change.
 */
export function looseningTiesOver(doc: Y.Doc, barIds: readonly string[], change: () => void): void {
  const voices = [...partsOf(doc).keys()].flatMap((partId) => voiceKeys(MAX_STAVES).map((voice) => ({ partId, voice })));
  loosening(doc, (drawn) => barIds.flatMap((barId) => voices.flatMap((voice) => tiedFrom(drawn, { ...voice, barId }, Infinity))), change);
}

/** Whether a voice is in the score: its bar is, and its part. */
const isVoiceIn = (doc: Y.Doc, { partId, barId }: VoiceAddress): boolean => isInScore(allBars(doc).get(barId)) && isInScore(allParts(doc).get(partId));

/** The bars out of the score from one bar to the nearest that is in it, one way or the other: nearest first. */
function barsOutBeside(doc: Y.Doc, barId: string, step: 1 | -1): string[] {
  const bars = allBars(doc);
  const barIds = ordered(bars);
  const out: string[] = [];
  for (let index = barIds.indexOf(barId) + step; barIds[index] !== undefined && !isInScore(bars.get(barIds[index]!)); index += step) out.push(barIds[index]!);
  return out;
}

/**
 * The same note is just before one, whichever of the bars out of the score between it and the last
 * one before it that is in are back by then: nobody can tell yet which will be.
 */
function mayGoOn(doc: Y.Doc, note: NoteSpot): boolean {
  return [[], ...barsOutBeside(doc, note.bar.barId, -1).map((barId) => [barId])].some((back) => {
    const drawn = readDrawnWith(doc, [note.bar.barId, ...back]);
    return noteBefore(drawn, note) !== undefined;
  });
}

function untie(doc: Y.Doc, notes: readonly NoteSpot[]): void {
  writeNoteChanges(doc, notes.map(({ map, key, stored }) => ({ map, key, next: withoutFields(stored, ["tie"]) })));
}

/**
 * Take the ties off the notes at some places that go on from nothing before them, in the transaction
 * of the command that put them there. One in a bar or a part out of the score keeps its tie while
 * the note it goes on from may be out as well (`mayGoOn`).
 */
export function dropLooseTies(doc: Y.Doc, places: readonly (VoiceAddress & { at: string })[]): void {
  const drawn = readDrawn(doc);
  const loose = places.flatMap((place) =>
    isVoiceIn(doc, place)
      ? notesAt(drawn.at(place)).filter((note) => note.seen.tie === true && noteBefore(drawn, note) === undefined)
      : notesAt(readDrawnWith(doc, [place.barId]).at(place)).filter((note) => note.seen.tie === true && !mayGoOn(doc, note)),
  );
  untie(doc, loose);
}

/**
 * After an undo made what it brought back at the end of a position of a voice give way, take the ties
 * it wrote (`ours`) off the notes there that go on from nothing now: in the next bar of the score, and
 * in those out of it before that one, as any may be the next once they are back. The voice may be out
 * of the score itself: the notes of the bar right after its own go on from it, or from nothing. In
 * the transaction of the undo.
 */
export function dropTiesAfter(doc: Y.Doc, address: VoiceAddress, at: number, ours: (note: NoteSpot) => boolean): void {
  const shown = isVoiceIn(doc, address) ? readDrawn(doc) : undefined;
  const barIds = ordered(allBars(doc));
  const loose = new Map<string, NoteSpot>();
  for (const next of [[], ...barsOutBeside(doc, address.barId, 1).map((barId) => [barId])]) {
    const drawn = readDrawnWith(doc, [address.barId, ...next]);
    for (const note of startingAt(drawn, address, at)) {
      if (note.seen.tie !== true || !ours(note)) continue;
      const isRightAfter = barIds.indexOf(note.bar.barId) - barIds.indexOf(address.barId) <= 1;
      const read = isRightAfter ? drawn : isVoiceIn(doc, note.bar) ? shown : undefined;
      const goesOn = read === undefined ? mayGoOn(doc, note) : noteBefore(read, note) !== undefined;
      if (!goesOn) loose.set(JSON.stringify([note.bar.barId, note.slot.at, note.key]), note);
    }
  }
  untie(doc, [...loose.values()]);
}

/** `barIds`, when the change leaves the bars of the score as they were. */
function loosening(doc: Y.Doc, tiedIn: (drawn: Drawn) => NoteSpot[], change: () => void, barIds?: readonly string[]): void {
  const tied = tiedIn(readDrawn(doc, barIds));
  change();
  if (tied.length === 0) return;
  const after = readDrawn(doc, barIds);
  const changes = tied.flatMap(({ bar, slot, map, key }): NoteChange[] => {
    const now = after.bar(bar);
    const note = now && noteAt({ bar: now, slot }, key);
    return note === undefined || note.map !== map || note.seen.tie !== true || noteBefore(after, note) !== undefined ? [] : [{ map, key, next: withoutFields(note.stored, ["tie"]) }];
  });
  writeNoteChanges(doc, changes);
}
