// What the tests of the score model share.
import { expect } from "vitest";
import * as Y from "yjs";

import {
  allBars,
  allParts,
  type BeatJSON,
  type Cursor,
  docToJson,
  type FilledBeat,
  filledBeats,
  lengthOf,
  LOCAL,
  type NoteJSON,
  positionKey,
  positionOf,
  type TimeSignature,
  type TypedDuration,
  type VoiceAddress,
  writeBeat,
} from "../src/index";

/** The beats stored in a voice, in order, as reading gives them. */
export function beatsOf(doc: Y.Doc, { partId, barId, voice }: VoiceAddress): BeatJSON[] {
  return docToJson(doc).parts.find((part) => part.id === partId)?.content[barId]?.[voice] ?? [];
}

/**
 * A rest written right where the beat of the cursor ends (at the cursor when there is no beat of
 * its own there yet), the cursor then on it: a quarter unless said otherwise. It has to start in
 * the same bar.
 */
export function appendBeat(doc: Y.Doc, after: Cursor, duration: TypedDuration = { value: 4 }): Cursor {
  const beat = beatsOf(doc, after).find(({ at }) => at === after.at);
  const at = beat === undefined ? after.at : positionKey(positionOf(beat.at)! + lengthOf(beat));
  const written = writeBeat(doc, { ...after, at }, duration, {});
  if (written === null) throw new Error(`no beat can start at ${at}`);
  return written.written;
}

function noteText([key, { tie, fret, dead }]: [string, NoteJSON]): string {
  return `${tie ? "~" : ""}${key}${fret === undefined ? "" : `=${fret}`}${dead ? "x" : ""}`;
}

/** A beat in short: its notes (`s1=5`, `~n60` tied), `r` for a rest that is stored or `_` for one that is not, then how long it lasts (`/8.`, `/8t` in a tuplet). */
export function beatText({ value, dots, tuplet, notes, gap }: Pick<FilledBeat, "value" | "dots" | "tuplet" | "notes" | "gap">): string {
  return `${Object.entries(notes).map(noteText).join("+") || (gap ? "_" : "r")}/${value}${".".repeat(dots)}${tuplet ? "t" : ""}`;
}

/** What is drawn in a voice, each beat as `beatText` puts it: `s1=5/4 r/4 _/2`. Empty for a voice with nothing in it. */
export function drawn(doc: Y.Doc, address: VoiceAddress): string {
  const bar = docToJson(doc).bars.find(({ id }) => id === address.barId);
  if (bar === undefined) throw new Error(`no bar ${address.barId}`);
  return filledBeats(beatsOf(doc, address), bar).map(beatText).join(" ");
}

/** Give a bar another time signature and leave its music as it is, as an import or members writing at once can: `setTimeSig` divides it. */
export function measureAs(doc: Y.Doc, barId: string, numerator: number, denominator: TimeSignature["denominator"]): void {
  allBars(doc).get(barId)!.set("timeSig", { numerator, denominator });
}

/** What a command that may refuse gave (a drop, a paste), failing on a refusal. */
export function accepted<T>(result: T | string): T {
  if (typeof result === "string") throw new Error(`refused: ${result}`);
  return result;
}

/** Count the transactions of a document from now on. */
export function transactionsOf(doc: Y.Doc): { count: number } {
  const counter = { count: 0 };
  doc.on("afterTransaction", () => (counter.count += 1));
  return counter;
}

/** An undo manager of this member's commands, each its own step. */
export function undoOf(doc: Y.Doc): Y.UndoManager {
  return new Y.UndoManager([allBars(doc), allParts(doc)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 });
}

/**
 * Undo every step of a technique stepped through, last first: the note goes back through each of
 * `states` (what it held besides `base`, the first before any step) to the first. Then there is
 * nothing more to undo.
 */
export function undoEach(undo: Y.UndoManager, note: () => NoteJSON, states: Partial<NoteJSON>[], base: NoteJSON): void {
  for (const state of [...states].reverse()) {
    undo.undo();
    expect(note()).toEqual({ ...base, ...state });
  }
  expect(undo.canUndo()).toBe(false);
}
