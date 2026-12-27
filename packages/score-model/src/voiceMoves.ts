// Notes from one voice of their staff to the other (docs/spec/commands.md, 5.9), as MuseScore moves
// what is selected.
import type * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { noteKeysAt } from "./notes";
import { carriedToVoice } from "./overwrite";
import { positionKey } from "./positions";
import { LOCAL, staffAndVoiceOf, voiceKey, voicesOffered } from "./schema";
import { placedIn, selectedVoices } from "./selected";
import { noteBefore } from "./ties";
import { type NoteChange, withoutFields, writeNoteChanges } from "./values";
import { noteAt, notesAt, type Placed, readDrawn } from "./voices";

/**
 * Move the notes of a selection, else those at the cursor on its line, to the first (`voiceIndex`
 * 0) or the second voice of their staff, one command. Where that voice has a beat as long at the
 * same time they join it; where it has no note in that time they are written there, with what
 * their beat holds besides when all of it goes; where its rhythm is another they stay, as in
 * MuseScore. What they leave is a rest, and a tie that then goes on from nothing is taken off.
 * False, nothing written, when none moved: notes in that voice already, or of a part without it.
 */
export function moveNotesToVoice(doc: Y.Doc, cursor: Cursor, selection: Selection | null, voiceIndex: 0 | 1): boolean {
  const drawn = readDrawn(doc);
  const here = drawn.at(cursor);
  const placed: Placed[] = selection === null ? (here ? [here] : []) : selectedVoices(doc, drawn, selection).flatMap(placedIn);
  const spots = placed.flatMap(({ bar, slot }) => {
    const [staff, voice] = staffAndVoiceOf(bar.voice);
    if (voice === voiceIndex || voiceIndex >= voicesOffered(bar.reader.kind)) return [];
    const keys = selection === null ? noteKeysAt(doc, cursor) : notesAt({ bar, slot }).map(({ key }) => key);
    return keys.length === 0 ? [] : [{ from: { partId: bar.partId, barId: bar.barId, voice: bar.voice, at: positionKey(slot.at) }, to: voiceKey(staff, voiceIndex), keys }];
  });
  // Notes that come to a voice make no rhythm of it fit that did not.
  const fitting = spots.filter(({ from, to, keys }) => carriedToVoice(drawn, drawn.at(from)!, keys, to) !== undefined);
  if (fitting.length === 0) return false;
  doc.transact(() => {
    // The last first: a note tied to one that moves too is there before it, and keeps its tie.
    const carried = fitting.reverse().filter(({ from, to, keys }) => {
      const now = readDrawn(doc, drawn.barIds);
      const spot = now.at(from);
      const carry = spot && carriedToVoice(now, spot, keys, to);
      carry?.(doc);
      return carry !== undefined;
    });
    const after = readDrawn(doc, drawn.barIds);
    const loose = carried.flatMap(({ from, to, keys }) =>
      keys.flatMap((key): NoteChange[] => {
        const note = noteAt(after.at({ ...from, voice: to }), key);
        return note?.seen.tie !== true || noteBefore(after, note) !== undefined ? [] : [{ map: note.map, key, next: withoutFields(note.stored, ["tie"]) }];
      }),
    );
    writeNoteChanges(doc, loose);
  }, LOCAL);
  return true;
}
