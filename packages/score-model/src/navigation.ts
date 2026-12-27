// Moving the cursor through a score (docs/spec/commands.md, section 3). Nothing here changes the document: no move opens a transaction.
import * as Y from "yjs";

import type { Cursor } from "./cursor";
import {
  barsOf,
  lineRange,
  MAIN_VOICE,
  ordered,
  type PartKind,
  partKindOf,
  partsOf,
  staffAndVoiceOf,
  staffCountOf,
  startLine,
  stringCountOf,
  type VoiceAddress,
  voiceKey,
  voicesOffered,
} from "./schema";
import { placeHolding, placesIn } from "./timedVoice";
import { type Drawn, isDrawnPart, lineOf, notesAt, readDrawn, timedVoicesOf } from "./voices";

/**
 * Where the cursor can stand in a bar of a voice, in order (`placesIn`): where its beats and the
 * rests between them start; in an empty second voice, the places of the first voice of its staff.
 * None when the voice is not there.
 */
export function placesOf(doc: Y.Doc, address: VoiceAddress): string[] {
  return placesDrawn(readDrawn(doc), address);
}

function placesDrawn(drawn: Drawn, address: VoiceAddress): string[] {
  return drawn.bar(address) === undefined ? [] : placesIn(timedVoicesOf(drawn, address), address.voice, drawn.measure(address.barId));
}

/**
 * The cursor where it stands after any change (an undo, another member's): at the place that is,
 * or holds, its position, the last that starts at or before it. Null when its part, bar or voice
 * is gone.
 */
export function settleCursor(doc: Y.Doc, cursor: Cursor): Cursor | null {
  return settled(readDrawn(doc), cursor);
}

function settled(drawn: Drawn, cursor: Cursor): Cursor | null {
  const places = placesDrawn(drawn, cursor);
  if (places.length === 0) return null;
  const at = placeHolding(places, cursor.at);
  return at === cursor.at ? cursor : { ...cursor, at };
}

/** `move` from where the cursor stands now; the cursor as it is when its part, bar or voice is gone. */
function moved(doc: Y.Doc, from: Cursor, move: (drawn: Drawn, cursor: Cursor) => Cursor): Cursor {
  const drawn = readDrawn(doc);
  const cursor = settled(drawn, from);
  return cursor === null ? from : move(drawn, cursor);
}

/** The cursor at the first or the last place of a bar, in its own voice; null when it is not there. */
function placeIn(drawn: Drawn, cursor: Cursor, barId: string | undefined, end: "first" | "last"): Cursor | null {
  if (barId === undefined) return null;
  const at = placesDrawn(drawn, { ...cursor, barId }).at(end === "first" ? 0 : -1);
  return at === undefined ? null : { ...cursor, barId, at };
}

/** The bar `step` bars after (1) or before (-1) another; none past either end of the score. */
function barBeside({ barIds }: Drawn, barId: string, step: 1 | -1): string | undefined {
  return barIds[barIds.indexOf(barId) + step];
}

/** The cursor one place later (`step` 1, →) or earlier (-1, ←), over the barlines. At either end of the score it stays. */
export function moveByBeat(doc: Y.Doc, from: Cursor, step: 1 | -1): Cursor {
  return moved(doc, from, (drawn, cursor) => {
    const places = placesDrawn(drawn, cursor);
    const at = places[places.indexOf(cursor.at) + step];
    if (at !== undefined) return { ...cursor, at };
    return placeIn(drawn, cursor, barBeside(drawn, cursor.barId, step), step === 1 ? "first" : "last") ?? cursor;
  });
}

/** The cursor at the first place of the bar after its own (`step` 1, Nav+→) or before it (-1). At either end of the score it stays. */
export function moveByBar(doc: Y.Doc, from: Cursor, step: 1 | -1): Cursor {
  return moved(doc, from, (drawn, cursor) => placeIn(drawn, cursor, barBeside(drawn, cursor.barId, step), "first") ?? cursor);
}

/** The cursor at the first place of its bar (Home). */
export function moveToBarStart(doc: Y.Doc, from: Cursor): Cursor {
  return moved(doc, from, (drawn, cursor) => placeIn(drawn, cursor, cursor.barId, "first") ?? cursor);
}

/** The cursor at the last place of its bar (End). */
export function moveToBarEnd(doc: Y.Doc, from: Cursor): Cursor {
  return moved(doc, from, (drawn, cursor) => placeIn(drawn, cursor, cursor.barId, "last") ?? cursor);
}

/** The cursor at the first place of the score, in its own voice (Ctrl+Home). */
export function moveToScoreStart(doc: Y.Doc, from: Cursor): Cursor {
  return moved(doc, from, (drawn, cursor) => placeIn(drawn, cursor, drawn.barIds[0], "first") ?? cursor);
}

/** The cursor at the last place of the score, in its own voice (Ctrl+End). */
export function moveToScoreEnd(doc: Y.Doc, from: Cursor): Cursor {
  return moved(doc, from, (drawn, cursor) => placeIn(drawn, cursor, drawn.barIds.at(-1), "last") ?? cursor);
}

/** A line kept within those of a part (`lineRange`). */
function keptOn(kind: PartKind | undefined, strings: number, line: number): number {
  const { first, last } = lineRange(kind, strings);
  return Math.min(Math.max(line, first), last);
}

/** The cursor one line lower on the page (`step` 1) or higher (-1), kept on the staff. */
export function moveByLine(doc: Y.Doc, cursor: Cursor, step: 1 | -1): Cursor {
  const part = partsOf(doc).get(cursor.partId);
  if (part === undefined) return cursor;
  return { ...cursor, line: keptOn(partKindOf(part), stringCountOf(part), cursor.line + step) };
}

/**
 * The cursor on the next staff of its part (`step` 1) or the one before (-1), in the order of
 * `staves`; past the last, on the first staff of the next part, past the first, on the last staff
 * of the part before. It stays in its bar and in the voice it is in, where the part offers it
 * (`voicesOffered`), at the same time: at the place that holds its position. In another part it
 * takes the line it had there last (`lines`, by part), else the part's `startLine`, kept within its
 * strings. It goes past the parts the member has `hidden`, and stays at either end of the score.
 */
export function moveByStaff(doc: Y.Doc, from: Cursor, step: 1 | -1, lines: ReadonlyMap<string, number> = new Map(), hidden: readonly string[] = []): Cursor {
  return moved(doc, from, (drawn, cursor) => staffBeside(doc, drawn, cursor, step, lines, hidden) ?? cursor);
}

function staffBeside(doc: Y.Doc, drawn: Drawn, cursor: Cursor, step: 1 | -1, lines: ReadonlyMap<string, number>, hidden: readonly string[]): Cursor | null {
  const parts = partsOf(doc);
  const [staff, voiceIndex] = staffAndVoiceOf(cursor.voice);
  if (staff + step >= 0 && staff + step < staffCountOf(parts.get(cursor.partId)!)) return settled(drawn, { ...cursor, voice: voiceKey(staff + step, voiceIndex) });
  // Parts reading leaves out are not drawn: the cursor goes past them too.
  const shown = ordered(parts).filter((id) => isDrawnPart(parts.get(id)) && (id === cursor.partId || !hidden.includes(id)));
  const partId = shown[shown.indexOf(cursor.partId) + step];
  if (partId === undefined) return null;
  const part = parts.get(partId)!;
  const kind = partKindOf(part)!;
  const voice = voiceKey(step === 1 ? 0 : staffCountOf(part) - 1, Math.min(voiceIndex, voicesOffered(kind) - 1));
  return settled(drawn, { ...cursor, partId, voice, line: keptOn(kind, stringCountOf(part), lines.get(partId) ?? startLine(kind)) });
}

/** What `moveToVoice` gives for a voice the cursor's part does not offer. */
export const VOICE_NOT_OFFERED = "notOffered";
export type VoiceNotOffered = typeof VOICE_NOT_OFFERED;

/**
 * The cursor in the first (`voiceIndex` 0) or second voice (1) of its staff, at the same time: at
 * the place that holds its position. `VOICE_NOT_OFFERED` for a voice its part does not offer
 * (`voicesOffered`: a fretted part's second): the cursor stays, and the member is told why.
 */
export function moveToVoice(doc: Y.Doc, from: Cursor, voiceIndex: 0 | 1): Cursor | VoiceNotOffered {
  const kind = partKindOf(partsOf(doc).get(from.partId));
  if (kind !== undefined && voiceIndex >= voicesOffered(kind)) return VOICE_NOT_OFFERED;
  return moved(doc, from, (drawn, cursor) => settled(drawn, { ...cursor, voice: voiceKey(staffAndVoiceOf(cursor.voice)[0], voiceIndex) }) ?? cursor);
}

/** The lines the notes at the cursor are drawn on, from the top of the page; none on a rest. */
function linesAt(doc: Y.Doc, drawn: Drawn, cursor: Cursor): number[] {
  const lines = notesAt(drawn.at(cursor)).flatMap((note) => lineOf(doc, drawn, note) ?? []);
  return [...new Set(lines)].sort((a, b) => a - b);
}

/** The line of `lines` (the highest first) nearest another, the higher on the page of two as near; none of none. */
export function nearest(lines: readonly number[], line: number): number | undefined {
  return lines.reduce<number | undefined>((best, each) => (best === undefined || Math.abs(each - line) < Math.abs(best - line) ? each : best), undefined);
}

/**
 * The cursor with its line on a note of its beat: the line it has when a note is there, else the
 * nearest, the higher of two as near; as it is on a rest. In normal mode the cursor is on a note
 * after every move along the staff. A note may be drawn past the lines `moveByLine` keeps to.
 */
export function onNote(doc: Y.Doc, cursor: Cursor): Cursor {
  const line = nearest(linesAt(doc, readDrawn(doc), cursor), cursor.line);
  return line === undefined || line === cursor.line ? cursor : { ...cursor, line };
}

/**
 * The cursor on the next note of its chord lower on the page (`step` 1, Alt+↓) or higher (-1,
 * Alt+↑); past the last, on the staff beside (`moveByStaff`), on the first note of the chord there
 * in that direction (its top one going down), or on the line `moveByStaff` gives when that is a rest.
 */
export function moveByNote(doc: Y.Doc, from: Cursor, step: 1 | -1, lines: ReadonlyMap<string, number> = new Map(), hidden: readonly string[] = []): Cursor {
  return moved(doc, from, (drawn, cursor) => {
    const own = linesAt(doc, drawn, cursor).filter((line) => (line - cursor.line) * step > 0);
    const line = step === 1 ? own[0] : own.at(-1);
    if (line !== undefined) return { ...cursor, line };
    const beside = staffBeside(doc, drawn, cursor, step, lines, hidden);
    if (beside === null) return cursor;
    return { ...beside, line: linesAt(doc, drawn, beside).at(step === 1 ? 0 : -1) ?? beside.line };
  });
}

/** The cursor at the start of the first voice of a bar of a part, on `line`, else where the part starts (`startLine`). */
export function cursorAt(doc: Y.Doc, partId: string, barId: string, line = startLine(partKindOf(partsOf(doc).get(partId)))): Cursor {
  return { partId, barId, voice: MAIN_VOICE, at: "0", line };
}

/**
 * Where a cursor goes when its part or bar is gone (docs/spec/commands.md, section 2): the start of
 * the first bar of the first part that is drawn, on the line it had there last (`lines`, by part),
 * else where the part starts. Of the parts the member has not `hidden`, as long as one is left.
 * Null for a score with no part that is drawn, or no bars.
 */
export function startOfScore(doc: Y.Doc, lines: ReadonlyMap<string, number> = new Map(), hidden: readonly string[] = []): Cursor | null {
  const parts = partsOf(doc);
  const drawn = ordered(parts).filter((id) => isDrawnPart(parts.get(id)));
  const partId = drawn.find((id) => !hidden.includes(id)) ?? drawn[0];
  const barId = ordered(barsOf(doc))[0];
  if (partId === undefined || barId === undefined) return null;
  return cursorAt(doc, partId, barId, lines.get(partId));
}
