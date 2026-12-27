// Where a member is typing (docs/spec/commands.md, sections 1 and 5): what the next note
// lasts, the beat just written, and the ends of a selection. Asked of the document; nothing here
// changes it.
import {
  beatsWritten,
  type Cursor,
  docToJson,
  drawnBeatAt,
  filledBeats,
  lengthOf,
  moveByBeat,
  onNote,
  partKindOf,
  type PartKind,
  partsOf,
  placesOf,
  type PlainDuration,
  positionOf,
  type Selection,
  type SelectionRange,
  selectionRange,
  settleCursor,
  staffAndVoiceOf,
  startLine,
  voiceKey,
  type VoiceAddress,
} from "@studio/score-model";
import type * as Y from "yjs";

import type { InputState } from "./actions";

type Place = VoiceAddress & { at: string };

/**
 * The beat just written in input mode, which is what a member works on until the cursor goes
 * elsewhere, as in MuseScore, where it is the selected one: a letter with Shift is added to it, ↑
 * moves it, a mark goes on it, Delete takes it back.
 */
export interface Typed {
  /** The beat, on the line of the note written. */
  written: Cursor;
  /** Where what is written ends, and the cursor went on to; `written` itself at the end of the score, where typing stops. */
  after: Place;
  rest: boolean;
  /** Whether the cursor stayed on it, as it does on a fretted part: only how far it goes is to be known of it then. */
  stays: boolean;
}

/**
 * What a mark, a key or a panel works on without a selection: the beat just written, on the line
 * the cursor went on with; else what the cursor is on, on a staff in input mode the note nearest.
 */
export function targetOf(doc: Y.Doc, cursor: Cursor, typed: Typed | null, typing: boolean): Cursor {
  if (typed !== null) return { ...typed.written, line: cursor.line };
  return typing && kindAt(doc, cursor) === "pitched" ? onNote(doc, cursor) : cursor;
}

/** The beats of `targetOf`, that one first: a note typed over a barline is one note in several of them, as long as it is the one just written. */
export function targetBeats(doc: Y.Doc, cursor: Cursor, typed: Typed | null, { mode }: InputState): Cursor[] {
  const target = targetOf(doc, cursor, typed, mode === "input");
  return typed === null ? [target] : beatsWritten(doc, target, samePlace(typed.after, typed.written) ? null : typed.after);
}

export function samePlace(a: Place, b: Place): boolean {
  return a.partId === b.partId && a.barId === b.barId && a.voice === b.voice && a.at === b.at;
}

/**
 * Where the next note is typed: at the cursor, but where typing stopped at the end of the score,
 * with nowhere after the beat just written, in the bar added since; null when there is none, for
 * the last note to stay.
 */
export function typingAt(doc: Y.Doc, cursor: Cursor, typed: Typed | null): Cursor | null {
  return typed !== null && !typed.stays && samePlace(typed.after, typed.written) ? placeAfter(doc, beatsWritten(doc, cursor, null).at(-1)!) : cursor;
}

/** The place after a beat; null at the end of the score. */
export function placeAfter(doc: Y.Doc, cursor: Cursor): Cursor | null {
  const next = moveByBeat(doc, cursor, 1);
  return samePlace(next, cursor) ? null : next;
}

export function kindAt(doc: Y.Doc, { partId }: Pick<Cursor, "partId">): PartKind | undefined {
  return partKindOf(partsOf(doc).get(partId));
}

/** Whether a beat at the cursor has a note on the cursor's line. */
export function onANote(doc: Y.Doc, cursor: Cursor): boolean {
  // On a rest `onNote` changes nothing either.
  return hasNotes(doc, cursor) && onNote(doc, cursor).line === cursor.line;
}

/** Whether the beat at the cursor has notes. */
export function hasNotes(doc: Y.Doc, cursor: Cursor): boolean {
  return drawnBeatAt(doc, cursor)?.rest === false;
}

/** Whether what was just written is still there, and the cursor still where it went on to, or stayed: not after a move, an undo, or another member taking it away. */
export function stillTyped(doc: Y.Doc, typed: Typed, cursor: Cursor): boolean {
  if (!samePlace(cursor, typed.stays ? typed.written : typed.after)) return false;
  const drawn = drawnBeatAt(doc, typed.written);
  return typed.rest ? drawn?.stored === true && drawn.rest : onANote(doc, typed.written);
}

/**
 * How long a note typed at a place is to begin with: as long as what is drawn there, which is what
 * is selected in normal mode. A quarter in a bar nothing is written in, as in MuseScore: its rest
 * stands for the bar, whatever it lasts; but no longer than a bar shorter than that. Null where
 * nothing is drawn (an empty second voice).
 */
export function durationAt(doc: Y.Doc, cursor: Cursor): PlainDuration | null {
  const drawn = drawnBeatAt(doc, cursor);
  if (drawn === null) return null;
  const quarter: PlainDuration = { value: 4, dots: 0 };
  if (!drawn.stored && placesOf(doc, cursor).length === 1 && lengthOf(drawn.duration) > lengthOf(quarter)) return quarter;
  return { value: drawn.duration.value, dots: drawn.duration.dots };
}

/** What is drawn in a selection, the rests nobody wrote too: nobody can tell those from the others. In score order, `line` the same for all. */
export function drawnIn(doc: Y.Doc, selection: Selection, line: number): Cursor[] {
  const score = docToJson(doc);
  const range = selectionRange(score, selection);
  if (range === null) return [];
  const { staves, barIds, from, to } = range;
  const bars = barIds.flatMap((barId) => score.bars.find(({ id }) => id === barId) ?? []);
  return staves.flatMap(({ partId, staff }) => {
    const content = score.parts.find(({ id }) => id === partId)?.content;
    return [0, 1].flatMap((voiceIndex) => {
      const voice = voiceKey(staff, voiceIndex);
      return bars.flatMap((bar) => {
        const beats = content?.[bar.id]?.[voice] ?? [];
        // A first voice nothing is written in is drawn as a rest, a second one not at all.
        const places = beats.length > 0 ? filledBeats(beats, bar).map(({ at }) => at) : voiceIndex === 0 ? ["0"] : [];
        const taken = places.filter((at) => (bar.id !== from.barId || positionOf(at)! >= positionOf(from.at)!) && (bar.id !== to.barId || positionOf(at)! < positionOf(to.at)!));
        return taken.map((at): Cursor => ({ partId, barId: bar.id, voice, at, line }));
      });
    });
  });
}

/** The cursor on the voice it is in, at the start of a selection: where typing starts. */
export function startOf(doc: Y.Doc, selection: Selection, cursor: Cursor): Cursor {
  const from = selectionRange(doc, selection)?.from;
  return from === undefined ? cursor : (settleCursor(doc, { ...cursor, ...from }) ?? cursor);
}

/** A selection of the same voices over a time: from the beat that holds its start to the last that starts before its end, whichever of its ends came first. */
export function selectionOver(doc: Y.Doc, selection: Selection, { barIds, from, to }: SelectionRange): Selection {
  if (selection.kind === "bars") return selection;
  const placeIn = (partId: string, voice: string, first: boolean): string => {
    if (first) return settleCursor(doc, { partId, voice, line: 0, ...from })?.at ?? from.at;
    return placesOf(doc, { partId, voice, barId: to.barId }).filter((at) => positionOf(at)! < positionOf(to.at)!).at(-1) ?? "0";
  };
  const order = barIds.indexOf(selection.anchorBarId) - barIds.indexOf(selection.focusBarId) || positionOf(selection.anchorAt)! - positionOf(selection.focusAt)!;
  return {
    ...selection,
    anchorBarId: order <= 0 ? from.barId : to.barId,
    anchorAt: placeIn(selection.anchorPartId, selection.anchorVoice, order <= 0),
    focusBarId: order <= 0 ? to.barId : from.barId,
    focusAt: placeIn(selection.focusPartId, selection.focusVoice, order > 0),
  };
}

/** Whether two places are on one staff. */
export function onStaffOf(a: Omit<VoiceAddress, "barId">, b: Omit<VoiceAddress, "barId">): boolean {
  return a.partId === b.partId && staffAndVoiceOf(a.voice)[0] === staffAndVoiceOf(b.voice)[0];
}

/** The cursor on the end of a selection it goes on from, as after extending one: Shift+→ then takes in what follows. */
export function focusOf(doc: Y.Doc, selection: Selection, cursor: Cursor, lines: ReadonlyMap<string, number>): Cursor {
  const partId = selection.focusPartId;
  const line = partId === cursor.partId ? cursor.line : (lines.get(partId) ?? startLine(kindAt(doc, { partId })));
  const focus = { partId, barId: selection.focusBarId, voice: selection.focusVoice, at: selection.kind === "beats" ? selection.focusAt : "0", line };
  return onNote(doc, settleCursor(doc, focus) ?? cursor);
}
