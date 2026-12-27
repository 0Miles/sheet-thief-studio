// Delete (docs/spec/commands.md, 5.2): what is taken away leaves a rest as long, so
// nothing after it moves. A rest it leaves is stored, and changes the beat that is there rather than
// making another: a note a member puts on that beat at the same time is kept.
import * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { settleCursor } from "./navigation";
import { notesOnLine } from "./notes";
import { dropChordMarkings, restTuplet } from "./overwrite";
import { positionKey } from "./positions";
import { LOCAL, type VoiceAddress } from "./schema";
import { selectedVoices } from "./selected";
import { spansOf, tupletAt, type TupletGroup } from "./timedVoice";
import { looseningTies } from "./ties";
import { isRest, notesMapOf, type Placed, readDrawn, type Slot, type TimedBar } from "./voices";

/** Make a beat a rest, all its notes taken off, in the transaction of its command. */
function silence({ slot }: Placed): void {
  const notes = notesMapOf(slot.beat);
  if (notes === undefined || slot.beat === undefined) return;
  for (const key of [...notes.keys()]) notes.delete(key);
  dropChordMarkings(slot.beat);
}

/** Take a stored rest out of the document, in the transaction of its command: its time is empty, drawn as a rest still. One of a tuplet stays: the tuplet is there as long as its beats are. */
function forget({ bar, slot }: Placed): void {
  if (slot.beat !== undefined && slot.duration.tuplet === undefined) bar.beats.delete(positionKey(slot.at));
}

/**
 * Delete at the cursor, one command: the notes on its line go (on a fretted part the one on its
 * string; on drums every piece drawn on that line, as several share one and taking one off would be
 * a guess; on staves every note drawn on it). The last note gone, a rest as long stays, with what
 * the beat holds but its grace chord and slur. On a stored rest, the rest itself goes, and with it
 * what it holds; in a tuplet it stays. Nothing changes on an empty line of a beat with notes, or
 * where nothing is written. The cursor where it then stands.
 */
export function deleteAt(doc: Y.Doc, cursor: Cursor): Cursor {
  const drawn = readDrawn(doc);
  const placed = drawn.at(cursor);
  if (placed?.slot.beat === undefined) return cursor;
  if (isRest(placed)) {
    doc.transact(() => forget(placed), LOCAL);
    return settleCursor(doc, cursor) ?? cursor;
  }
  const notes = notesOnLine(doc, drawn, placed, cursor.line);
  const { bar, slot } = placed;
  if (notes.length === 0) return cursor;
  doc.transact(() => {
    looseningTies(doc, bar, slot.end, () => {
      for (const { map, key } of notes) map.delete(key);
      if (isRest(placed)) dropChordMarkings(slot.beat!);
    });
  }, LOCAL);
  return cursor;
}

/** The tuplets of a bar all of whose time is among some slots of it, in order. */
function wholeTuplets(bar: TimedBar, slots: readonly Slot[]): TupletGroup[] {
  const first = slots[0];
  const last = slots.at(-1);
  if (first === undefined || last === undefined) return [];
  const spans = spansOf(bar.beats, bar.reader.kind);
  const groups = new Map<number, TupletGroup>();
  for (const { at, duration } of slots) {
    const group = duration.tuplet === undefined ? undefined : tupletAt(spans, at);
    if (group?.whole && group.from >= first.at && group.end <= last.end) groups.set(group.from, group);
  }
  return [...groups.values()];
}

/**
 * Delete on a selection, one command, in every voice of its staves. A bar all of which is selected
 * is emptied: a whole-bar rest. Elsewhere every beat becomes a rest as long, with what it holds but
 * its grace chord and slur, and a tuplet all of which is selected becomes one rest of its length;
 * when all that is stored there is rests already, they are taken out of the document, but in a
 * tuplet. Changes nothing when what the selection names is gone. The cursor where it then stands.
 */
export function deleteSelection(doc: Y.Doc, selection: Selection, cursor: Cursor): Cursor {
  const drawn = readDrawn(doc);
  const bars = selectedVoices(doc, drawn, selection).flatMap((voice) => voice.bars);
  const whole = bars.filter((each) => each.whole && each.bar.beats.size > 0);
  const partly = bars
    .filter((each) => !each.whole)
    .map(({ bar, slots }) => ({ bar, tuplets: wholeTuplets(bar, slots), stored: slots.filter(({ beat }) => beat !== undefined).map((slot): Placed => ({ bar, slot })) }))
    .filter(({ stored }) => stored.length > 0);
  if (whole.length === 0 && partly.length === 0) return cursor;
  const silent = partly.every(({ stored }) => stored.every(isRest));
  doc.transact(() => {
    // Each voice is emptied where it is, not replaced: beats someone writes there meanwhile are kept.
    for (const { bar } of whole) looseningTies(doc, bar, bar.room, () => [...bar.beats.keys()].forEach((key) => bar.beats.delete(key)));
    for (const { bar, tuplets, stored } of partly) {
      looseningTies(doc, bar, stored.at(-1)!.slot.end, () => {
        for (const { from, end } of tuplets) restTuplet(doc, bar, from, end);
        const others = stored.filter(({ slot }) => !tuplets.some(({ from, end }) => slot.at >= from && slot.at < end));
        for (const placed of others) (silent ? forget : silence)(placed);
      });
    }
  }, LOCAL);
  return settleCursor(doc, cursor) ?? cursor;
}

/** Take the tuplet at a place away with its notes, one command: a rest as long stays, as when all of it is selected; one cut short, its beats as rests. */
export function deleteTupletAt(doc: Y.Doc, place: VoiceAddress & { at: string }): void {
  const drawn = readDrawn(doc);
  const placed = drawn.at(place);
  const group = placed && tupletAt(spansOf(placed.bar.beats, placed.bar.reader.kind), placed.slot.at);
  if (placed === undefined || group === undefined) return;
  const { bar } = placed;
  doc.transact(() => {
    looseningTies(doc, bar, group.end, () => {
      if (group.whole) restTuplet(doc, bar, group.from, group.end);
      else for (const slot of drawn.slots(bar)) if (slot.at >= group.from && slot.at < group.end) silence({ bar, slot });
    });
  }, LOCAL);
}
