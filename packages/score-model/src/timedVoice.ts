// A voice whose beats are keyed by where they start in the bar (docs/adr/0007). Time nothing is
// written in is a rest, never stored: `filledBeats` puts it there for whoever draws, plays or
// exports the voice.
import { barLength, isPlain, lengthOf, type Piece, positionKey, positionOf, SHORTEST, splitLength, UNITS } from "./positions";
import { readsAsBeat } from "./read";
import { type BarJSON, type BeatDuration, type BeatJSON, durationOf, type PartKind, staffAndVoiceOf, type Tuplet, type TupletRatio, voiceKey, type YBeat, type YVoice } from "./schema";

/** A beat as it is read: known by its position. */
export type TimedBeat = BeatJSON;

/** A beat to draw: one stored, or a rest where nothing is (`gap`). */
export type FilledBeat = TimedBeat & { gap?: true };

/** A beat with where it stands, in units: from `at` up to `end`. */
export interface Timed {
  at: number;
  end: number;
  duration: BeatDuration;
}

/** A stored beat, and where it stands. */
export interface Span extends Timed {
  beat: YBeat;
}

/** A beat with where it stands, in units. */
export function timed(beat: TimedBeat): Timed {
  const at = positionOf(beat.at) ?? 0;
  return { at, end: at + lengthOf(beat), duration: beat };
}

/** The beats of a voice of a part of `kind`, in order: those reading keeps, as the members see it. */
export function spansOf(voice: YVoice, kind: PartKind): Span[] {
  const spans: Span[] = [];
  voice.forEach((beat: unknown, key) => {
    const at = positionOf(key);
    if (at === undefined || !readsAsBeat(kind, beat)) return;
    const duration = durationOf(beat);
    if (duration !== undefined) spans.push({ at, end: at + lengthOf(duration), duration, beat });
  });
  return spans.sort((a, b) => a.at - b.at);
}

/** A tuplet of a voice: the time it takes, and what its beats are of. */
export interface TupletGroup {
  tuplet: Tuplet;
  from: number;
  end: number;
  /**
   * Whether it has the time it says to itself, between two plain positions: what of it nothing is
   * written in is its rests. Not when something that is not of it stands there, nor when a beat of
   * it is out of that time, as members writing at once leave it: it is then only the beats it has.
   */
  whole: boolean;
}

/** Whether two beats are of one tuplet, by what they say of it. */
export function sameTuplet(a: Tuplet | undefined, b: Tuplet | undefined): boolean {
  return a?.actual === b?.actual && a?.normal === b?.normal && a?.start === b?.start && a?.end === b?.end;
}

/** The time a tuplet takes, in units. */
export function timeOfTuplet({ start, end }: Pick<Tuplet, "start" | "end">): { from: number; end: number } {
  return { from: positionOf(start) ?? 0, end: positionOf(end) ?? 0 };
}

/** Whether a tuplet that says its time has a stretch in it. */
export function hasTime({ start, end }: Partial<Tuplet>, from: number, to: number): boolean {
  if (start === undefined || end === undefined) return false;
  const time = timeOfTuplet({ start, end });
  return time.from <= from && to <= time.end;
}

/** A tuplet so many units further on in its bar, or back, though no further than the start of it. */
export function movedBy(tuplet: Tuplet, units: number): Tuplet {
  const { from, end } = timeOfTuplet(tuplet);
  return { ...tuplet, start: positionKey(Math.max(0, from + units)), end: positionKey(Math.max(0, end + units)) };
}

/** The tuplets of a voice, its beats in order: those that say the same tuplet are of one. */
export function tupletsIn(spans: readonly Timed[]): TupletGroup[] {
  const groups: TupletGroup[] = [];
  /** Where the last to end of the beats before those looked at does. */
  let before = 0;
  for (let index = 0; index < spans.length; ) {
    const { at, duration } = spans[index]!;
    const { tuplet } = duration;
    let stop = 0;
    for (; index < spans.length && sameTuplet(spans[index]!.duration.tuplet, tuplet); index++) stop = Math.max(stop, spans[index]!.end);
    if (tuplet !== undefined) {
      const { from, end } = timeOfTuplet(tuplet);
      const whole = isPlain(from) && isPlain(end) && from <= at && stop <= end && before <= from && (spans[index]?.at ?? end) >= end;
      groups.push(whole ? { tuplet, from, end, whole } : { tuplet, from: at, end: stop, whole });
    }
    before = Math.max(before, stop);
  }
  return groups;
}

/** The tuplet a position is in, its start included, its end not; undefined outside any. */
export function tupletAt(spans: readonly Timed[], at: number): TupletGroup | undefined {
  return tupletsIn(spans)
    .filter(({ from, end }) => from <= at && at < end)
    .at(-1);
}

/**
 * The tuplet that keeps what is between two positions off those plain beats start at: one that has
 * that time in its own, though other beats stand there, else the last that starts before it.
 * Undefined where none does.
 */
export function offsetAt(spans: readonly Timed[], from: number, to: number): Tuplet | undefined {
  const tuplets = spans.flatMap(({ at, duration: { tuplet } }) => (tuplet === undefined ? [] : [{ at, tuplet }]));
  return (tuplets.find(({ tuplet }) => hasTime(tuplet, from, to)) ?? tuplets.filter(({ at }) => at < from).at(-1))?.tuplet;
}

/** Where a tuplet stops what is written in it: at its end, though other beats may stand before that, or at the end of the bar. */
export function reachOf({ tuplet, end }: TupletGroup, room: number): number {
  return Math.min(room, Math.max(end, timeOfTuplet(tuplet).end));
}

/**
 * Whether what is at a position belongs with what is before it, so that nothing can be cut there: in
 * a tuplet, or in the time a tuplet cut short keeps off the positions plain beats start at.
 */
export function goesOnAt(groups: readonly TupletGroup[], at: number): boolean {
  return !isPlain(at) || groups.some(({ from, end }) => from < at && at < end);
}

/** The beats that overlap one before them, or go on past the end of the bar: only members writing at once, or a shorter time signature, leave any. */
export function overlapping(beats: readonly TimedBeat[], timeSig: BarJSON["timeSig"]): TimedBeat[] {
  const room = barLength(timeSig);
  let end = 0;
  return beats.filter((beat) => {
    const at = positionOf(beat.at) ?? 0;
    const over = at < end || at + lengthOf(beat) > room;
    end = Math.max(end, at + lengthOf(beat));
    return over;
  });
}

/** The 64th at or after a position (`way` 1), or at or before it (-1), as many of the shortest beats of a tuplet away; undefined when none is. */
function gridBeside(at: number, tuplet: TupletRatio | undefined, way: 1 | -1): number | undefined {
  if (isPlain(at)) return at;
  if (tuplet === undefined) return undefined;
  const share = (SHORTEST / tuplet.actual) * tuplet.normal;
  const steps = Array.from({ length: tuplet.actual }, (_, step) => at + way * step * share);
  return steps.find((each) => each % SHORTEST === 0);
}

/** The tuplets a position between those of plain beats can be of, the most usual first. */
const USUAL: readonly TupletRatio[] = [3, 5, 7, 9, 11, 13].map((actual) => ({ actual, normal: 2 ** Math.floor(Math.log2(actual)) }));

/** The tuplet that tells how to come from a position to the 64ths: the one known to be beside it if that does, else, as when that was written over, a usual one. */
function tupletFor(at: number, known: Tuplet | undefined): TupletRatio | undefined {
  if (isPlain(at)) return undefined;
  return [...(known ? [known] : []), ...USUAL].find((tuplet) => gridBeside(at, tuplet, 1) !== undefined) ?? known;
}

/** The tuplet beats of a ratio from one position to another are of: the one that has it, when they are in its time, else one of only those. */
function tupletOf(ratio: TupletRatio | Tuplet | undefined, from: number, to: number): Tuplet | undefined {
  if (ratio === undefined || ("start" in ratio && hasTime(ratio, from, to))) return ratio as Tuplet | undefined;
  return { actual: ratio.actual, normal: ratio.normal, start: positionKey(from), end: positionKey(to) };
}

/** Whether beats one after the other go from one position to another, no time left out. */
export function fills(pieces: readonly Piece[], from: number, to: number): boolean {
  return pieces.reduce((at, piece) => (piece.at === at ? at + lengthOf(piece.duration) : NaN), from) === to;
}

/**
 * A stretch as beats one after the other: plain ones, or, where it starts or ends between the
 * positions they start at, ones of the tuplet `before` it or `after` it. When those alone do not come
 * out even, as after a member wrote where the rest of the tuplet was or over it with another tuplet,
 * they go up to the 64ths, and plain ones are between. A little may be left out where even those do not.
 */
export function piecesOver(from: number, to: number, timeSig: BarJSON["timeSig"], before?: Tuplet, after?: Tuplet): Piece[] {
  if ((isPlain(from) && isPlain(to)) || (to - from) % SHORTEST === 0) return splitLength(from, to - from, timeSig);
  const first = tupletFor(from, before);
  const last = tupletFor(to, after ?? before);
  const alone = splitLength(from, to - from, timeSig, tupletOf(first ?? last, from, to));
  if (fills(alone, from, to)) return alone;
  const start = gridBeside(from, first, 1);
  const stop = gridBeside(to, last, -1);
  if (start === undefined || stop === undefined || start > stop) return alone;
  return [
    ...splitLength(from, start - from, timeSig, tupletOf(first, from, start)),
    ...splitLength(start, stop - start, timeSig),
    ...splitLength(stop, to - stop, timeSig, tupletOf(last, stop, to)),
  ];
}

/** The rests over a gap: a tuplet it starts in is finished first, one it ends in started last, and plain ones are between. */
function restsOver(from: number, to: number, timeSig: BarJSON["timeSig"], groups: readonly TupletGroup[], before: Tuplet | undefined, after: Tuplet | undefined): Piece[] {
  const last = groups.find((group) => group.whole && group.from < from && from < group.end);
  const start = Math.min(last?.end ?? from, to);
  const next = groups.find((group) => group.whole && group.from >= start && group.from < to && to < group.end);
  const stop = next?.from ?? to;
  const pieces = [
    ...splitLength(from, start - from, timeSig, last?.tuplet),
    ...piecesOver(start, stop, timeSig, before, after),
    ...splitLength(stop, to - stop, timeSig, next?.tuplet),
  ];
  return fills(pieces, from, to) ? pieces : piecesOver(from, to, timeSig, before, after);
}

/**
 * Beats in order, with rests where nothing is written from one position up to another: between
 * them, before the first and after the last. No rest goes past `to`, however far past it a beat stands.
 */
export function filledTime(beats: readonly TimedBeat[], timeSig: BarJSON["timeSig"], from: number, to: number): FilledBeat[] {
  const filled: FilledBeat[] = [];
  const spans = beats.map(timed);
  const groups = tupletsIn(spans);
  let end = from;
  const fill = (upTo: number, index: number) => {
    const last = Math.min(upTo, to);
    if (end >= last) return;
    for (const { at, duration } of restsOver(end, last, timeSig, groups, offsetAt(spans, end, last), beats[index]?.tuplet)) filled.push({ at: positionKey(at), ...duration, notes: {}, gap: true });
  };
  beats.forEach((beat, index) => {
    const span = spans[index]!;
    fill(span.at, index);
    filled.push(beat);
    end = Math.max(end, span.end);
  });
  fill(to, beats.length);
  return filled;
}

/** Where the last of some beats to end does, in units; 0 for none. */
export function endOfBeats(beats: readonly TimedBeat[]): number {
  return beats.reduce((end, beat) => Math.max(end, (positionOf(beat.at) ?? 0) + lengthOf(beat)), 0);
}

/** The longest a bar can be, in units (`timeSigSchema`). */
const LONGEST_BAR = barLength({ numerator: 32, denominator: 1 });

/**
 * Beats as something of all their time is made (a fragment, which has no positions): those that
 * stand past the longest a bar can be come after one another, less than a whole note apart. Only an
 * import or a client of another make puts one there, however far, and every whole note up to it
 * would be a rest.
 */
export function withoutVoids(beats: readonly TimedBeat[]): readonly TimedBeat[] {
  let back = 0;
  let end = 0;
  return beats.map((beat) => {
    const { at, end: stop } = timed(beat);
    const past = at - back - Math.max(end, LONGEST_BAR);
    if (past >= UNITS) back += past - (past % UNITS);
    end = Math.max(end, stop - back);
    return back === 0 ? beat : { ...beat, at: positionKey(at - back), ...(beat.tuplet && { tuplet: movedBy(beat.tuplet, -back) }) };
  });
}

/** What filling a voice needs to know of its bar. */
type BarToFill = Pick<BarJSON, "timeSig" | "anacrusis">;

/**
 * The beats of a voice, in order, with rests where nothing is written, so that they fill the bar:
 * what is drawn, played and exported. A voice with no beats stays so: a whole-bar rest. A pickup
 * bar is filled up to its last beat only: it is as long as what is in it. Nothing is filled past
 * the end of the bar, however far past it a beat stands.
 */
export function filledBeats(beats: readonly TimedBeat[], { timeSig, anacrusis }: BarToFill): FilledBeat[] {
  if (beats.length === 0) return [];
  const room = barLength(timeSig);
  return filledTime(beats, timeSig, 0, anacrusis ? Math.min(room, endOfBeats(beats)) : room);
}

/** The beats of a voice with rests between them, as `filledBeats` gives them, but none after the last: what a fragment holds. */
export function packedBeats(beats: readonly TimedBeat[], { timeSig }: BarToFill): FilledBeat[] {
  return filledBeats(beats, { timeSig, anacrusis: true });
}

/**
 * Where the last beat of a pickup bar ends, when there is room after it: nothing is drawn there,
 * as such a bar is as long as what is in it, but typing goes on there. Undefined in any other bar.
 */
export function pickupEnd(beats: readonly TimedBeat[], { timeSig, anacrusis }: BarToFill): number | undefined {
  if (!anacrusis || beats.length === 0) return undefined;
  const end = endOfBeats(beats);
  return end < barLength(timeSig) ? end : undefined;
}

/**
 * The places of a bar where the cursor can stand in a voice, in order, given every voice of the
 * part there: where its beats and the rests between them start, and in a pickup bar the end of the
 * last (`pickupEnd`). An empty second voice, which draws nothing, has those of the first voice of
 * its staff; an empty first one only the start of the bar.
 */
export function placesIn(voices: Readonly<Record<string, readonly TimedBeat[]>>, voice: string, bar: BarToFill): string[] {
  const own = voices[voice] ?? [];
  const beats = own.length > 0 ? own : (voices[voiceKey(staffAndVoiceOf(voice)[0], 0)] ?? []);
  if (beats.length === 0) return ["0"];
  const end = pickupEnd(beats, bar);
  return [...filledBeats(beats, bar).map(({ at }) => at), ...(end === undefined ? [] : [positionKey(end)])];
}

/** The place that is, or holds, a position: the last that starts at or before it; the first for one that cannot be read. */
export function placeHolding(places: readonly string[], at: string): string {
  const units = positionOf(at) ?? 0;
  let held = places[0] ?? "0";
  for (const place of places) if ((positionOf(place) ?? 0) <= units) held = place;
  return held;
}
