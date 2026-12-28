// A score to edit, and what its editing tests say in short: places, selections, durations, notes.
import * as Y from "yjs";

import {
  addPart,
  contentOf,
  createScore,
  type Cursor,
  grouped,
  inPlace,
  insertBars,
  jsonToDoc,
  type Loose,
  moveNotesAt,
  type NoteJSON,
  type NoteMove,
  type PartKind,
  partsOf,
  SCHEMA_VERSION,
  type Selection,
  STANDARD_GUITAR,
  startLine,
  type TimeSignature,
  type TypedDuration,
  UNITS,
  writeBeat,
  type YVoice,
} from "../src/index";
import { drawn } from "./support";

export const WHOLE: TypedDuration = { value: 1 };
export const HALF: TypedDuration = { value: 2 };
export const QUARTER: TypedDuration = { value: 4 };
export const EIGHTH: TypedDuration = { value: 8 };

/** The notes of a beat of a fretted part: one fret, on the first string unless said otherwise. */
export function fret(number: number, string = 1): Record<string, NoteJSON> {
  return { [`s${string}`]: { fret: number } };
}

/** Where a place is: the first bar, the first part, its first voice, and the line the part starts on, unless said otherwise. */
export interface Where {
  bar?: number;
  part?: number;
  voice?: string;
  line?: number;
}

/** A score, and where things are in it. */
export interface Editing {
  doc: Y.Doc;
  barIds: string[];
  partIds: string[];
  /** The cursor at a position of a bar. */
  at(position: string, where?: Where): Cursor;
  /** What is drawn in every bar of a voice, the bars apart by "|" (`drawn`); in another member's copy when given one. */
  shown(where?: Omit<Where, "bar" | "line">, doc?: Y.Doc): string;
  /** A voice as the document stores it. */
  stored(where?: Where): YVoice;
}

/** A keyboard on two staves, among the kinds of parts. */
type Instrument = PartKind | "grand";

/** An empty score of these parts: two bars of 4/4 and a guitar unless said otherwise. */
export function editing({ parts = ["fretted"], bars = 2, timeSig }: { parts?: Instrument[]; bars?: number; timeSig?: TimeSignature } = {}): Editing {
  const doc = new Y.Doc();
  createScore(doc, "Demo");
  const barIds = insertBars(doc, { after: null, count: bars, ...(timeSig && { timeSig }) });
  const kinds = parts.map((part): PartKind => (part === "grand" ? "pitched" : part));
  const partIds = parts.map((part, index) => addPart(doc, { name: part, kind: kinds[index]!, ...(part === "grand" && { staves: [{ clef: "treble" }, { clef: "bass" }] }) }));
  const at = (position: string, { bar = 0, part = 0, voice = "0:0", line = startLine(kinds[part]) }: Where = {}): Cursor => ({ partId: partIds[part]!, barId: barIds[bar]!, voice, at: position, line });
  return {
    doc,
    barIds,
    partIds,
    at,
    shown: (where, from = doc) => barIds.map((_, bar) => drawn(from, at("0", { ...where, bar }))).join(" | "),
    stored: ({ bar = 0, part = 0, voice = "0:0" } = {}) => contentOf(partsOf(doc).get(partIds[part]!)!).get(barIds[bar]!)!.get(voice)!,
  };
}

/**
 * A guitar as a file may leave it: these beats one after the other in the first of two bars of 4/4,
 * tuplets some of whose beats are missing among them, their tuplets told as an import tells them.
 * Bars "b1" and "b2", part "p1".
 */
export function importedGuitar(beats: readonly (Loose & { notes: Record<string, NoteJSON> })[]): Y.Doc {
  const timeSig = { numerator: 4, denominator: 4 } as const;
  const content = { b1: { "0:0": inPlace(grouped(beats, UNITS)) }, b2: { "0:0": [] } };
  const guitar = { id: "p1", name: "Guitar", kind: "fretted" as const, tuning: [...STANDARD_GUITAR], capo: 0, program: 25, staves: [{ clef: "tab" as const }], content };
  return jsonToDoc({ schemaVersion: SCHEMA_VERSION, title: "Imported", bars: ["b1", "b2"].map((id) => ({ id, timeSig })), parts: [guitar] });
}

/** Write notes one after the other from a cursor on, each as long; where typing goes on after the last. */
export function typeNotes(doc: Y.Doc, from: Cursor, notes: Record<string, NoteJSON>[], duration = QUARTER): Cursor {
  return notes.reduce((cursor, each) => {
    const written = writeBeat(doc, cursor, duration, each);
    if (written === null) throw new Error(`no beat can start at ${cursor.at}`);
    return written.cursor;
  }, from);
}

/** What is selected from one place to the end of what is drawn at another. */
export function over(anchor: Cursor, focus: Cursor): Selection {
  return {
    kind: "beats",
    anchorPartId: anchor.partId,
    anchorVoice: anchor.voice,
    anchorBarId: anchor.barId,
    anchorAt: anchor.at,
    focusPartId: focus.partId,
    focusVoice: focus.voice,
    focusBarId: focus.barId,
    focusAt: focus.at,
  };
}

/** The whole bars selected from that of one place to that of another. */
export function wholeBars(anchor: Cursor, focus: Cursor = anchor): Selection {
  return { kind: "bars", anchorPartId: anchor.partId, anchorVoice: anchor.voice, anchorBarId: anchor.barId, focusPartId: focus.partId, focusVoice: focus.voice, focusBarId: focus.barId };
}

/** Another member's copy of a document. */
export function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

/** Members with copies of one document, who change it apart and then send each other what they did. */
export function apart(doc: Y.Doc, ...changes: ((doc: Y.Doc) => void)[]): Y.Doc[] {
  const docs = changes.map(() => copyOf(doc));
  docs.forEach((each, index) => changes[index]!(each));
  const updates = docs.map((each) => Y.encodeStateAsUpdate(each));
  for (const each of docs) for (const update of updates) Y.applyUpdate(each, update);
  return docs;
}

/** What two members end with who changed one document apart, whichever of them wins where both wrote the same: the document each way. */
export function eitherWay(doc: Y.Doc, mine: (doc: Y.Doc) => void, theirs: (doc: Y.Doc) => void): Y.Doc[] {
  return [
    [1, 2],
    [2, 1],
  ].map((ids) => {
    const docs = [mine, theirs].map((change, index) => {
      const copy = copyOf(doc);
      copy.clientID = ids[index]!;
      change(copy);
      return copy;
    });
    Y.applyUpdate(docs[0]!, Y.encodeStateAsUpdate(docs[1]!));
    return docs[0]!;
  });
}

/** Move the notes on the cursor's line, where nothing refuses it; the cursor after it. */
export function moveAt(doc: Y.Doc, cursor: Cursor, move: Exclude<NoteMove, { move: "string" }>): Cursor {
  const next = moveNotesAt(doc, cursor, move);
  if (typeof next === "string") throw new Error(next);
  return next;
}
