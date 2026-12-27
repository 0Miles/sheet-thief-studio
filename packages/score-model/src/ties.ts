// The notes tied to one another, as the commands keep them so (docs/spec/commands.md, 5.1
// and 5.4): a length written over a barline is one note to the member, though each bar holds a
// beat of its own. The model's own.
import type * as Y from "yjs";

import { tieContinues } from "./flags";
import { MAX_STAVES, partsOf, type VoiceAddress, voiceKeys } from "./schema";
import { withoutFields, type NoteChange, writeNoteChanges } from "./values";
import { type Drawn, noteAt, notesAt, type NoteSpot, type Placed, readDrawn } from "./voices";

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

/** The notes that start at a position of a voice (at the end of its bar, or of what is in a pickup bar, in the next) and go on from the ones before them. */
function tiedFrom(drawn: Drawn, address: VoiceAddress, at: number): NoteSpot[] {
  const room = drawn.bar(address)?.room ?? 0;
  const placed: Placed | undefined = at >= room ? drawn.after(address, Infinity) : drawn.after(address, at - 1);
  if (placed === undefined || (at < room && placed.bar.barId === address.barId && placed.slot.at !== at)) return [];
  return notesAt(placed).filter((note) => noteBefore(drawn, note) !== undefined);
}

/**
 * Make a change to what ends at a position of a voice, then take the ties off the notes there that
 * went on from it and no longer do: they are notes of their own now. Ties that dangled before are
 * left as they are, flagged; so are those of notes that are not `ours` to change. In the
 * transaction of the change.
 */
export function looseningTies(doc: Y.Doc, address: VoiceAddress, at: number, change: () => void, ours: (note: NoteSpot) => boolean = () => true): void {
  const barIds = readDrawn(doc).barIds;
  loosening(doc, (drawn) => tiedFrom(drawn, address, at).filter(ours), change, barIds);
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

/** Take the ties off the notes at the start of bars of a voice that go on from nothing before them, in the transaction of the command that put them there. */
export function dropLooseTies(doc: Y.Doc, address: Omit<VoiceAddress, "barId">, barIds: readonly string[]): void {
  const drawn = readDrawn(doc);
  const notes = barIds.flatMap((barId) => notesAt(drawn.at({ ...address, barId, at: "0" })));
  const loose = notes.filter((note) => note.seen.tie === true && noteBefore(drawn, note) === undefined);
  writeNoteChanges(doc, loose.map(({ map, key, stored }) => ({ map, key, next: withoutFields(stored, ["tie"]) })));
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
