// A stretch of time over a run of staves, taken out of a score and written over another place
// (docs/spec/commands.md, 5.1, 5.3 and 5.6): the copy and the paste of a selection, and R. The
// voices of a range are of one time: what stands together in the score stands together in it.
import type * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { writableCopy } from "./depth";
import { fitOn, type MusicRefusal, validCopy } from "./drop";
import { tieContinues } from "./flags";
import { settleCursor } from "./navigation";
import { notesOnLine } from "./notes";
import { entriesOf, type LengthChange, lengthTogether, type PlainDuration, repeatBeatAt, type Run, type RunRefusal, type TypedDuration, untiedNotes, writeBeat, writeRuns, type Written } from "./overwrite";
import { type FragmentBeat, type RangeFragment, rangeFragmentSchema } from "./phrases";
import { barLength, durationLasting, isPlain, lengthOf, positionKey, positionOf, SHORTEST, splitLength } from "./positions";
import { docToJson } from "./read";
import { type BarJSON, ordered, type PartJSON, type PartKind, partKindOf, partsOf, type ScoreJSON, staffAndVoiceOf, staffCountOf, startLine, type TimeSignature, voiceKey, type YPart } from "./schema";
import { selectionRange, type SelectionRange, settleSelection, withoutHidden } from "./selection";
import { asFragment, lasting, restsFrom, type Stretch, stretchesOf } from "./stretches";
import { endOfBeats, type FilledBeat, type TimedBeat, timeOfTuplet, withoutVoids } from "./timedVoice";
import { withoutFields } from "./values";
import { type Drawn, isDrawnPart, readDrawn } from "./voices";

// Taking one out ---------------------------------------------------------------------------------

/** A voice of the staves of a range. */
interface VoiceOf {
  part: PartJSON;
  voice: string;
}

/** A bar of a range: how long it is there, and what each voice has in it, from its start to its end. */
interface TakenBar {
  timeSig: TimeSignature;
  length: number;
  voices: Stretch[][];
}

/** A beat that goes on past a position, up to there only. */
function cutTo(kind: PartKind, beat: TimedBeat, to: number, timeSig: TimeSignature): TimedBeat[] {
  return lasting(kind, beat, positionOf(beat.at) ?? 0, to, timeSig);
}

/** The beats of a voice with none over another: one that goes on over the next, which is flagged, ends where that starts. */
function inTurn(kind: PartKind, beats: readonly TimedBeat[], timeSig: TimeSignature): TimedBeat[] {
  return beats.flatMap((beat, index) => {
    const next = positionOf(beats[index + 1]?.at ?? "") ?? Infinity;
    return (positionOf(beat.at) ?? 0) + lengthOf(beat) > next ? cutTo(kind, beat, next, timeSig) : [beat];
  });
}

/** A length up to the next 64th: only beats members left in a broken tuplet end between two. */
function upToGrid(length: number): number {
  return isPlain(length) ? length : Math.ceil(length / SHORTEST) * SHORTEST;
}

/**
 * A bar as a range has it: as long as its time signature says, a pickup as long as what any part
 * has in it. Longer when beats of the range stand past its end, which is flagged: none is left out.
 */
function takeBar(score: ScoreJSON, bar: BarJSON, voices: readonly VoiceOf[]): TakenBar {
  const { timeSig, anacrusis } = bar;
  const beats = voices.map(({ part, voice }) => inTurn(part.kind, withoutVoids(part.content[bar.id]?.[voice] ?? []), timeSig));
  const pickup = anacrusis ? Math.max(0, ...score.parts.flatMap((part) => Object.values(part.content[bar.id] ?? {}).map((each) => endOfBeats(withoutVoids(each))))) : 0;
  const length = upToGrid(Math.max(pickup || barLength(timeSig), ...beats.map(endOfBeats)));
  return { timeSig, length, voices: beats.map((each, index) => stretchesOf(voices[index]!.part.kind, each, timeSig, length)) };
}

/** An edge of a range moved out of the tuplets it is in the middle of, in any voice, to where they start or end. */
function widened(bar: TakenBar, edge: number, side: "from" | "end"): number {
  const holding = bar.voices.flat().find(({ from, end, whole }) => from < edge && edge < end && (whole || !isPlain(edge)));
  return holding === undefined ? edge : widened(bar, holding[side], side);
}

/** What a voice has in a bar from one position to another: a beat that only goes on into that time is a rest there, one that goes on past it is cut. */
function between(kind: PartKind, stretches: readonly Stretch[], timeSig: TimeSignature, from: number, to: number): FilledBeat[] {
  return stretches.flatMap((stretch) => {
    const start = Math.max(stretch.from, from);
    const end = Math.min(stretch.end, to);
    if (start >= end) return [];
    if (start === stretch.from && end === stretch.end) return stretch.beats;
    const beat = stretch.beats[0]!;
    return start > stretch.from || beat.gap ? restsFrom(start, end, timeSig) : cutTo(kind, beat, end, timeSig);
  });
}

/**
 * The beats of a voice of a range as its fragment holds them: without the rests nobody wrote after
 * the last, a tie to a note that is not in it, nor a slur from the last beat on; those two stay when
 * the range is to go back where it was (`inPlace`).
 */
function asTaken(kind: PartKind, beats: readonly FilledBeat[], inPlace: boolean): FragmentBeat[] {
  let count = beats.length;
  let time = beats.reduce((sum, beat) => sum + lengthOf(beat), 0);
  for (let last = count - 1; beats[last]?.gap && beats[last]?.tuplet === undefined; last--) {
    time -= lengthOf(beats[last]!);
    // Up to where plain beats can start: the rests after a tuplet cut short are of its time.
    if (isPlain(time)) count = last;
  }
  return asFragment(beats.slice(0, count)).map((beat, index) => {
    if (inPlace && index === 0) return beat;
    if (!inPlace && index === count - 1) delete beat.slur;
    const before = beats[index - 1]?.notes;
    const notes = Object.entries(beat.notes).map(([key, note]) => [key, note.tie && !tieContinues(kind, note, before?.[key]) ? withoutFields(note, ["tie"]) : note] as const);
    return { ...beat, notes: Object.fromEntries(notes) };
  });
}

/** A range of a score: what a selection covers, its edges moved out of the tuplets they are in the middle of. */
interface RangeOf {
  range: SelectionRange;
  staves: { part: PartJSON; staff: number }[];
  /** Two of each staff. */
  voices: VoiceOf[];
  bars: TakenBar[];
  /** In units: where it starts in its first bar, and ends in its last, at the length of that one or past it at its end. */
  start: number;
  end: number;
}

function rangeOf(score: ScoreJSON, selection: Selection): RangeOf | undefined {
  const range = selectionRange(score, selection);
  if (range === null) return undefined;
  const byId = new Map(score.parts.map((part) => [part.id, part]));
  const staves = range.staves.map(({ partId, staff }) => ({ part: byId.get(partId)!, staff }));
  const voices = staves.flatMap(({ part, staff }) => [0, 1].map((voiceIndex): VoiceOf => ({ part, voice: voiceKey(staff, voiceIndex) })));
  const chosen = new Set(range.barIds);
  const bars = score.bars.filter((bar) => chosen.has(bar.id)).map((bar) => takeBar(score, bar, voices));
  const last = bars.at(-1)!;
  const to = positionOf(range.to.at) ?? 0;
  const start = widened(bars[0]!, positionOf(range.from.at) ?? 0, "from");
  // To the end of the bar is all of it, beats past its end too.
  const end = widened(last, to >= barLength(last.timeSig) ? last.length : Math.min(to, last.length), "end");
  return { range, staves, voices, bars, start, end };
}

/** Where a paste over a selection goes: its start on the first of its staves, moved out of a tuplet as a copy of it is. */
export function pasteStart(score: ScoreJSON, selection: Selection): Omit<Cursor, "line"> | undefined {
  const found = rangeOf(score, selection);
  if (found === undefined) return undefined;
  const { partId, staff } = found.range.staves[0]!;
  return { partId, voice: voiceKey(staff, 0), barId: found.range.from.barId, at: positionKey(found.start) };
}

/** A range taken out of a score, and where it ends there. */
interface Taken extends Pick<RangeOf, "range" | "end"> {
  fragment: RangeFragment;
}

function takeRange(score: ScoreJSON, selection: Selection, inPlace = false): Taken | undefined {
  const found = rangeOf(score, selection);
  if (found === undefined) return undefined;
  const { range, staves, voices, bars, start, end } = found;
  const spans = bars.map((bar, index) => ({ bar, from: index === 0 ? start : 0, to: index === bars.length - 1 ? end : bar.length }));
  const length = spans.reduce((sum, span) => sum + span.to - span.from, 0);
  if (length <= 0) return undefined;

  const beatsOf = (index: number): FragmentBeat[] => {
    const { kind } = voices[index]!.part;
    return asTaken(kind, spans.flatMap(({ bar, from, to: until }) => between(kind, bar.voices[index]!, bar.timeSig, from, until)), inPlace);
  };
  // A second voice nothing is written in, in any bar, draws nothing: the range says nothing of it.
  const isThere = ({ part, voice }: VoiceOf) => range.barIds.some((barId) => (part.content[barId]?.[voice] ?? []).length > 0);
  const fragment: RangeFragment = {
    kind: "range",
    length: positionKey(length),
    staves: staves.map(({ part }, index): RangeFragment["staves"][number] => {
      const staffVoices = [beatsOf(2 * index), ...(isThere(voices[2 * index + 1]!) ? [beatsOf(2 * index + 1)] : [])];
      return part.kind === "fretted" ? { kind: "fretted", tuning: [...part.tuning], voices: staffVoices } : { kind: part.kind, voices: staffVoices };
    }),
  };
  return { fragment, range, end };
}

/**
 * What a selection holds, as a range: every voice of its staves, in step, the rests nobody wrote
 * among the beats as rests. An edge in the middle of a tuplet, in any voice, moves out to its
 * start or end. A beat that starts before the range is not in it, one that goes on past it is cut
 * there. Undefined when what the selection names is gone, or it takes no time.
 */
export function fragmentOfRange(score: ScoreJSON, selection: Selection): RangeFragment | undefined {
  return takeRange(score, selection)?.fragment;
}

/**
 * The note at the cursor, or all of a chord its line stands for (`notesOnLine`), as long as its
 * beat, or the beats it was written as together (`beatsWritten`, the cursor's first), without what the beat holds besides, as R writes a beat again. In a tuplet it lasts what is
 * written, not its share: a part of a tuplet is none. Undefined where there is no note on that line.
 */
export function fragmentOfNote(doc: Y.Doc, beats: readonly Cursor[]): RangeFragment | undefined {
  const drawn = readDrawn(doc);
  const cursor = beats[0]!;
  const all = beats.flatMap((beat) => drawn.at(beat) ?? []);
  const [placed] = all;
  const found = placed === undefined ? [] : notesOnLine(doc, drawn, placed, cursor.line);
  if (placed === undefined || found.length === 0) return undefined;
  const { value, dots } = lengthTogether(all.map(({ slot }) => slot));
  const { kind } = placed.bar.reader;
  const voices = [[{ value, dots, notes: untiedNotes(Object.fromEntries(found.map(({ key, seen }) => [key, seen]))) }]];
  const tuning = docToJson(doc).parts.find(({ id }) => id === cursor.partId)?.tuning ?? [];
  return writableCopy({ kind: "range", single: true, length: positionKey(lengthOf({ value, dots })), staves: [kind === "fretted" ? { kind, tuning, voices } : { kind, voices }] });
}

// Writing it elsewhere ---------------------------------------------------------------------------

/** Why a range was not written: the place is gone; the staves from there on are fewer than its own; and as for a drop (`fitOn`) and a run of beats. */
export type RangeRefusal = "gone" | "notEnoughStaves" | "invalid" | MusicRefusal | RunRefusal;

/** What the shell tells the member after a range was written: a tuning differs (frets went in as they are), the score ended before the range did. */
export type RangeHint = "tuningDiffers" | "cutAtEnd";

/** What a paste or R wrote: `written` is the cursor at its start, `cursor` at the place after it. */
export interface RangeWritten extends Written {
  /** What was written, to select it; null for one beat, which the cursor is on. */
  selection: Selection | null;
  hints: RangeHint[];
}

/** The staves drawn, in score order, but those of the parts the member has hidden. */
function stavesDrawn(doc: Y.Doc, hidden: readonly string[]): { partId: string; part: YPart; staff: number }[] {
  const parts = partsOf(doc);
  return ordered(parts).flatMap((partId) => {
    const part = parts.get(partId);
    return isDrawnPart(part) && !hidden.includes(partId) ? Array.from({ length: staffCountOf(part) }, (_, staff) => ({ partId, part, staff })) : [];
  });
}

/** The place at the end of a time: in its bar, or at the start of the next; undefined at the end of the score. */
function placeAt(drawn: Drawn, barId: string, end: number): { barId: string; at: string } | undefined {
  if (end < barLength(drawn.measure(barId).timeSig)) return { barId, at: positionKey(end) };
  const next = drawn.barIds[drawn.barIds.indexOf(barId) + 1];
  return next === undefined ? undefined : { barId: next, at: "0" };
}

/** Where a time from a position of a bar on ends: in that bar or a later one, up to its length; at the end of the score at the latest. */
function endAfter(drawn: Drawn, barId: string, at: number, length: number): { barId: string; end: number } {
  const room = barLength(drawn.measure(barId).timeSig);
  const next = drawn.barIds[drawn.barIds.indexOf(barId) + 1];
  if (at + length <= room || next === undefined) return { barId, end: Math.min(at + length, room) };
  return endAfter(drawn, next, 0, at + length - room);
}

/**
 * What was written, selected: from the start of the first run to `end` in a bar, on every staff
 * written on. Its end is told by a beat or a rest that ends there, on the last staff or, when that
 * has none, on another; where none does, the last one before it on the last staff.
 */
function selectionOf(doc: Y.Doc, first: Run, targets: readonly { partId: string; staff: number }[], barId: string, end: number, hidden: readonly string[]): Selection {
  const drawn = readDrawn(doc);
  const [firstStaff] = staffAndVoiceOf(first.voice);
  const lastStaff = targets.at(-1)!;
  const from = (voiceIndex: number) => ({ anchorPartId: first.partId, anchorVoice: voiceKey(firstStaff, voiceIndex), anchorBarId: first.barId, anchorAt: positionKey(first.at) });
  const to = (voiceIndex: number, at: number) => ({ focusPartId: lastStaff.partId, focusVoice: voiceKey(lastStaff.staff, voiceIndex), focusBarId: barId, focusAt: positionKey(at) });
  const ending = targets
    .flatMap(({ partId, staff }) => [0, 1].flatMap((voiceIndex) => drawn.slots({ partId, barId, voice: voiceKey(staff, voiceIndex) }).filter((slot) => slot.drawn && slot.end === end)))
    .map(({ at }) => at)
    .sort((a, b) => b - a);
  for (const at of new Set(ending)) {
    for (const [anchor, focus] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
      const selection = withoutHidden({ kind: "beats", ...from(anchor), ...to(focus, at) }, hidden);
      const range = selectionRange(doc, selection);
      if (range?.from.at === positionKey(first.at) && range.to.at === positionKey(end)) return selection;
    }
  }
  const last = drawn.before({ partId: lastStaff.partId, voice: voiceKey(lastStaff.staff, 0), barId }, end);
  const selection = withoutHidden({ kind: "beats", ...from(0), ...to(0, last?.slot.at ?? 0) }, hidden);
  return settleSelection(doc, selection) ?? selection;
}

/** Write a range that passes its schema over what is at a place, from the staff of its voice down but on no part `hidden`, one command: `cleared` units of it, when that is more than it lasts. */
function writeRange(doc: Y.Doc, place: Cursor, { length, staves, single }: RangeFragment, hidden: readonly string[] = [], cleared = 0): RangeWritten | RangeRefusal {
  const drawn = readDrawn(doc);
  const at = positionOf(place.at);
  const [firstStaff] = staffAndVoiceOf(place.voice);
  const all = stavesDrawn(doc, hidden);
  const first = all.findIndex(({ partId, staff }) => partId === place.partId && staff === firstStaff);
  if (first < 0 || at === undefined || drawn.bar(place) === undefined) return "gone";
  const targets = all.slice(first, first + staves.length);
  if (targets.length < staves.length) return "notEnoughStaves";
  const fits = targets.map(({ part }, index) => fitOn(part, partKindOf(part)!, staves[index]!, staves[index]!.voices.flat()));
  const refused = fits.find((fit) => fit === "otherKind" || fit === "tooManyStrings");
  if (refused !== undefined) return refused;

  const [beat] = staves[0]!.voices[0]!;
  if (single && beat !== undefined) {
    const written = writeBeat(doc, place, beat, beat.notes);
    return written === null ? "gone" : { ...written, selection: null, hints: fits.includes("tuningDiffers") ? ["tuningDiffers"] : [] };
  }
  const runs = targets.flatMap(({ partId, staff }, index) => staves[index]!.voices.map((beats, voiceIndex): Run => ({ partId, barId: place.barId, voice: voiceKey(staff, voiceIndex), at, beats })));
  const lasting = positionOf(length) ?? 0;
  const reached = writeRuns(doc, drawn, runs, Math.max(lasting, cleared));
  if (reached === null) return "gone";
  if (typeof reached === "string") return reached;
  const settled = (cursor: Cursor) => settleCursor(doc, cursor) ?? cursor;
  const written = settled(place);
  const { barId, end } = cleared > lasting ? endAfter(drawn, place.barId, at, lasting) : reached;
  const next = placeAt(drawn, barId, end);
  return {
    written,
    cursor: next === undefined ? written : settled({ ...place, ...next }),
    selection: selectionOf(doc, runs[0]!, targets, barId, end, hidden),
    hints: [...(fits.includes("tuningDiffers") ? (["tuningDiffers"] as const) : []), ...(reached.cut ? (["cutAtEnd"] as const) : [])],
  };
}

/**
 * Paste a range at the cursor, one command: written over what is there, from the cursor's staff
 * down, each voice in the voice it was taken from. What does not fit in a bar goes on into the
 * next, tied, whatever the barlines were where it was taken; a voice the range has not is left as
 * it is, and so is a part the member has `hidden`. No bar is added: it stops at the end of the score, and the member is told. Refused,
 * nothing changed, in the middle of a tuplet, when a tuplet would go over a barline, when there
 * are not enough staves, and for a staff of another kind or without a string it uses; a fragment
 * that does not pass `rangeFragmentSchema` is refused too. A single note goes in the voice of the
 * cursor, as one typed there does, in a tuplet too.
 */
export function pasteRange(doc: Y.Doc, cursor: Cursor, given: RangeFragment, hidden: readonly string[] = []): RangeWritten | RangeRefusal {
  const fragment = validCopy(rangeFragmentSchema, given);
  return fragment === undefined ? "invalid" : writeRange(doc, cursor, fragment, hidden);
}

/** The beats of a voice of a range, each `to / from` times as long, and so the tuplets: tied ones when one does not last so long. Undefined when a beat or a tuplet would end where no beat can. */
function scaled(kind: PartKind, beats: readonly FragmentBeat[], to: number, from: number): FragmentBeat[] | undefined {
  const scaledBeats: FragmentBeat[] = [];
  let at = 0;
  for (const { value, dots, tuplet, notes, ...markings } of beats) {
    const length = (lengthOf({ value, dots }) * to) / from;
    if (length % SHORTEST !== 0 || (tuplet === undefined && !isPlain(at))) return undefined;
    const lasting = durationLasting(length);
    if (lasting === undefined && tuplet !== undefined) return undefined;
    const time = Object.values(tuplet ? timeOfTuplet(tuplet) : {}).map((units) => (units * to) / from);
    if (time.some((units) => units % SHORTEST !== 0)) return undefined;
    const [start, end] = time.map(positionKey) as [string, string];
    const pieces = lasting ? [{ at, duration: { ...lasting, ...(tuplet && { tuplet: { ...tuplet, start, end } }) } }] : splitLength(0, length, { numerator: 4, denominator: 4 });
    for (const entry of entriesOf(kind, pieces, notes, markings)) {
      scaledBeats.push({ ...entry.markings, ...entry.carried, ...entry.piece.duration, notes: { ...entry.notes } });
      at += lengthOf(entry.piece.duration);
    }
  }
  return scaledBeats;
}

/**
 * Halve or double what is selected, or make it as much shorter or longer as a step of a dot makes
 * its first beat, as MuseScore does (docs/spec/commands.md, 5.3), one command: all of it from its
 * start on, one beat after the other, so that no beat selected is written over by another. What it
 * no longer lasts for is left a rest; longer than it was, it is written over what follows, as a paste
 * is, but time in it nobody wrote anything in takes no more room than it had. Null, nothing changed,
 * when the change leaves it as it is, when a beat would be shorter than a 64th or end between two of
 * them, for a step of a dot over beats of different dots, and when nothing is written there.
 */
export function scaleLengths(doc: Y.Doc, selection: Selection, change: LengthChange): RangeWritten | RangeRefusal | null {
  const score = docToJson(doc);
  const start = pasteStart(score, selection);
  const fragment = takeRange(score, selection, true)?.fragment;
  const lengths = fragment?.staves.flatMap(({ voices }) => voices.flat().map(({ value, dots }): PlainDuration => ({ value, dots }))) ?? [];
  const turn = change(lengths);
  const steps = lengths.map((duration) => ({ from: lengthOf(duration), to: lengthOf(turn(duration)) })).filter(({ from, to }) => from !== to);
  const [step] = steps;
  if (start === undefined || fragment === undefined || step === undefined || steps.some(({ from, to }) => from * step.to !== to * step.from)) return null;
  const { to, from } = step;
  const staves = fragment.staves.map((staff) => ({ staff, voices: staff.voices.map((beats) => scaled(staff.kind, beats, to, from)) }));
  if (staves.some(({ voices }) => voices.includes(undefined))) return null;
  const length = positionOf(fragment.length) ?? 0;
  const written = staves.map(({ staff, voices }) => ({ ...staff, voices: voices as FragmentBeat[][] }));
  const needed = Math.max(...written.flatMap(({ voices }) => voices.map((beats) => beats.reduce((sum, beat) => sum + lengthOf(beat), 0))));
  const lasting = Math.max(needed, Math.min(length, upToGrid((length * to) / from)));
  return writeRange(doc, { ...start, line: 0 }, { ...fragment, length: positionKey(lasting), staves: written as RangeFragment["staves"] }, selection.hidden, length);
}

/**
 * R, one command: what is selected again, right after its end, written over what is there as a
 * paste is; without a selection, the notes at the cursor, for `duration` and after `last` when given (`repeatBeatAt`). The cursor stays on its
 * staff when that is selected. Null when there is nothing to repeat, or no time after it; refused
 * as a paste is.
 */
export function repeatAt(doc: Y.Doc, cursor: Cursor, selection: Selection | null, duration?: TypedDuration, last?: Cursor): RangeWritten | RangeRefusal | null {
  if (selection === null) {
    const beat = repeatBeatAt(doc, cursor, duration, last);
    return beat && { ...beat, selection: null, hints: [] };
  }
  const taken = takeRange(docToJson(doc), selection);
  // A copy: what reading gives is what the next reading gives too.
  const fragment = taken && writableCopy(taken.fragment);
  if (taken === undefined || fragment === undefined) return null;
  const { staves, barIds } = taken.range;
  const target = placeAt(readDrawn(doc), barIds.at(-1)!, taken.end);
  if (target === undefined) return null;
  const { partId, staff } = staves[0]!;
  const kind = partKindOf(partsOf(doc).get(partId));
  const result = writeRange(doc, { partId, voice: voiceKey(staff, 0), line: startLine(kind), ...target }, fragment, selection.hidden);
  if (typeof result === "string") return result;
  const [cursorStaff] = staffAndVoiceOf(cursor.voice);
  if (!staves.some((each) => each.partId === cursor.partId && each.staff === cursorStaff)) return result;
  const onStaff = ({ barId, at }: Cursor): Cursor => settleCursor(doc, { ...cursor, barId, at }) ?? cursor;
  return { ...result, written: onStaff(result.written), cursor: onStaff(result.cursor) };
}
