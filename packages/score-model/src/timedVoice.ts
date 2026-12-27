// A voice whose beats are keyed by where they start in the bar (docs/adr/0007). Time nothing is
// written in is a rest, never stored: `filledBeats` puts it there for whoever draws, plays or
// exports the voice.
import { barLength, isPlain, lengthOf, type Piece, positionKey, positionOf, SHORTEST, splitLength, UNITS } from "./positions";
import { readsAsBeat } from "./read";
import { type BarJSON, type BeatDuration, type BeatJSON, durationOf, NOTE_VALUES, type PartKind, staffAndVoiceOf, type Tuplet, voiceKey, type YBeat, type YVoice } from "./schema";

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

/** A tuplet of a voice, as its beats tell (`tupletsIn`): the time it takes, and what its beats are of. */
export interface TupletGroup {
  tuplet: Tuplet;
  from: number;
  end: number;
  /**
   * Whether it is all there, its rests included, between two plain positions. Not when a beat that
   * is not of it stands where it would go on: it is then only the beats it has.
   */
  whole: boolean;
}

/** The lengths a tuplet can have, each as long as `normal` beats of a plain value, the shortest first. */
function tupletLengths({ normal }: Tuplet): number[] {
  return NOTE_VALUES.map((value) => (UNITS / value) * normal).reverse();
}

/**
 * The length of a tuplet whose beats, the shortest of them `shortest` long when plain, take `taken`
 * of its time, which has no more than `room`: of beats no shorter than those it has if it can be,
 * else the longest of shorter ones. Undefined when there is no room for any.
 */
function lengthOfTuplet(tuplet: Tuplet, shortest: number, taken: number, room: number): number | undefined {
  const lengths = tupletLengths(tuplet).filter((length) => length >= taken && length <= room);
  return lengths.find((length) => length >= tuplet.normal * shortest) ?? lengths.at(-1);
}

function sameTuplet(a: Tuplet | undefined, b: Tuplet | undefined): boolean {
  return a?.actual === b?.actual && a?.normal === b?.normal;
}

function sameLength(a: BeatDuration, b: BeatDuration): boolean {
  return a.value === b.value && a.dots === b.dots;
}

/**
 * Whether beats of a tuplet, one after the other from a plain position on, are all of one: equal
 * beats when there are as many as it has (six sixteenths of 6:4 are one, not two halves of one),
 * unlike ones as soon as they last as long as one can. So are the brackets drawn over them.
 */
function completes(tuplet: Tuplet, beats: readonly Timed[]): boolean {
  const [{ at, duration }] = beats as [Timed];
  const length = beats.at(-1)!.end - at;
  if (!tupletLengths(tuplet).includes(length)) return false;
  return beats.some((beat) => !sameLength(beat.duration, duration)) || length >= (tuplet.normal * UNITS) / duration.value;
}

/**
 * Where the tuplets that start at each beat may end, by its index: after which beat, so that those of
 * its kind that go on right after it are whole tuplets too, to the last of them. After as many
 * equal beats as a tuplet has, one that lasts as long as a tuplet by itself is one.
 */
function wholeEnds(spans: readonly Timed[]): number[][] {
  const ends: number[][] = spans.map(() => []);
  const isLone = (index: number, tuplet: Tuplet) => !goesOn(index) && tupletLengths(tuplet).includes(spans[index]!.end - spans[index]!.at);
  const goesOn = (index: number) => index + 1 < spans.length && spans[index + 1]!.at === spans[index]!.end && sameTuplet(spans[index]!.duration.tuplet, spans[index + 1]!.duration.tuplet);
  for (let first = spans.length - 1; first >= 0; first--) {
    const { at: from, duration } = spans[first]!;
    if (duration.tuplet === undefined || !isPlain(from)) continue;
    const { tuplet } = duration;
    const longest = tupletLengths(tuplet).at(-1)!;
    for (let last = first; spans[last]!.end - from <= longest; last++) {
      const beats = spans.slice(first, last + 1);
      const followed = () => ends[last + 1]!.length > 0 || (isLone(last + 1, tuplet) && beats.length === tuplet.actual && beats.every((beat) => sameLength(beat.duration, duration)));
      if (completes(tuplet, beats) && (!goesOn(last) || followed())) ends[first]!.push(last);
      if (!goesOn(last)) break;
    }
  }
  return ends;
}

/**
 * The tuplets of a voice, told from its beats in order (docs/adr/0007: none is stored). Beats of one
 * kind one after the other are a tuplet once they are all of one (`completes`): 3 eighths of 3:2,
 * 6 sixteenths of 6:4, though the fourth of those stands where a plain beat could, a quarter and an
 * eighth of 6:4. Where that would leave beats after it that are no whole tuplet, and
 * more of them make one with it (an eighth and a sixteenth, of an eighth, two sixteenths and two
 * quarters), it goes on. One cut short, as old scores and members writing at once leave them,
 * goes on in rests up to its end when nothing else is there. `room` is how long the bar is.
 */
export function tupletsIn(spans: readonly Timed[], room: number): TupletGroup[] {
  const groups: TupletGroup[] = [];
  const taken = new Set<Timed>();
  const ends = wholeEnds(spans);
  spans.forEach((first, index) => {
    const { tuplet } = first.duration;
    if (tuplet === undefined || taken.has(first)) return;
    const from = first.at;
    let { end } = first;
    let shortest = UNITS / first.duration.value;
    const lasts = (length: number) => tupletLengths(tuplet).includes(length);
    const own = [first];
    const complete = () => (isPlain(from) ? completes(tuplet, own) : isPlain(end));
    /** Where it goes on to, up to `limit`: undefined when it would have to go past it. */
    const goesOnTo = (limit: number): number | undefined => {
      if (isPlain(from)) {
        const length = lengthOfTuplet(tuplet, shortest, end - from, limit - from);
        return length === undefined ? undefined : from + length;
      }
      const share = (shortest / tuplet.actual) * tuplet.normal;
      return Array.from({ length: tuplet.actual }, (_, step) => end + step * share).find((at) => isPlain(at) && at <= limit);
    };
    let next = index + 1;
    /** Goes past the beats that start under the ones it has: those of its kind are of it, one over the other. */
    const pass = () => {
      for (; next < spans.length && spans[next]!.at < end; next++) if (sameTuplet(spans[next]!.duration.tuplet, tuplet)) taken.add(spans[next]!);
    };
    // Which of the lengths it could end at leaves whole tuplets after it: none, and it ends at the first.
    const goesFurther = () => !ends[index]!.includes(next - 1) && ends[index]!.some((last) => last >= next);
    for (pass(); !complete() || goesFurther(); pass()) {
      const beat = spans[next];
      if (beat === undefined || !sameTuplet(beat.duration.tuplet, tuplet)) break;
      // Over a gap only to one in the middle of a tuplet, which is of this one when it goes on so far.
      if (beat.at > end && (isPlain(beat.at) || beat.at >= (goesOnTo(Infinity) ?? 0))) break;
      taken.add(beat);
      own.push(beat);
      end = beat.end;
      shortest = Math.min(shortest, UNITS / beat.duration.value);
    }
    const cutShort = !complete() && !(isPlain(from) && lasts(end - from));
    const stop = cutShort ? goesOnTo(Math.min(spans[next]?.at ?? Infinity, end > room ? Infinity : room)) : end;
    if (isPlain(from) || stop === undefined) {
      groups.push({ tuplet, from, end: stop ?? end, whole: isPlain(from) && stop !== undefined });
      return;
    }
    // Its first beats gone: they were in the time nothing is written in before it.
    const free = Math.max(0, ...spans.slice(0, index).map((span) => span.end));
    const length = lengthOfTuplet(tuplet, shortest, stop - from, stop - free);
    groups.push({ tuplet, from: length === undefined ? from : stop - length, end: stop, whole: length !== undefined });
  });
  return groups;
}

/** The tuplet a position is in, its start included, its end not; undefined outside any. */
export function tupletAt(spans: readonly Timed[], at: number, room: number): TupletGroup | undefined {
  return tupletsIn(spans, room)
    .filter(({ from, end }) => from <= at && at < end)
    .at(-1);
}

/**
 * The tuplet that keeps the beats from an index on off the positions plain ones start at: the last
 * before it, cut short. Undefined where none does.
 */
export function offsetAt(spans: readonly Timed[], index: number): Tuplet | undefined {
  return spans
    .slice(0, index)
    .flatMap(({ duration }) => duration.tuplet ?? [])
    .at(-1);
}

/** Where a tuplet that is not whole stops what is written in it: where it would end if nothing else were there, or at the end of the bar. */
export function reachOf(spans: readonly Timed[], group: TupletGroup, room: number): number {
  if (group.whole) return group.end;
  const own = spans.filter(({ at, duration }) => at >= group.from && at < group.end && sameTuplet(duration.tuplet, group.tuplet));
  const alone = tupletsIn(own, room)[0];
  return Math.min(room, alone === undefined || !isPlain(alone.end) ? room : alone.end);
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
function gridBeside(at: number, tuplet: Tuplet | undefined, way: 1 | -1): number | undefined {
  if (isPlain(at)) return at;
  if (tuplet === undefined) return undefined;
  const share = (SHORTEST / tuplet.actual) * tuplet.normal;
  const steps = Array.from({ length: tuplet.actual }, (_, step) => at + way * step * share);
  return steps.find((each) => each % SHORTEST === 0);
}

/** The tuplets a position between those of plain beats can be of, the most usual first. */
const USUAL: readonly Tuplet[] = [3, 5, 7, 9, 11, 13].map((actual) => ({ actual, normal: 2 ** Math.floor(Math.log2(actual)) }));

/** The tuplet that tells how to come from a position to the 64ths: the one known to be beside it if that does, else, as when that was written over, a usual one. */
function tupletFor(at: number, known: Tuplet | undefined): Tuplet | undefined {
  if (isPlain(at)) return undefined;
  return [...(known ? [known] : []), ...USUAL].find((tuplet) => gridBeside(at, tuplet, 1) !== undefined) ?? known;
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
  const alone = splitLength(from, to - from, timeSig, first ?? last);
  if (fills(alone, from, to)) return alone;
  const start = gridBeside(from, first, 1);
  const stop = gridBeside(to, last, -1);
  if (start === undefined || stop === undefined || start > stop) return alone;
  return [...splitLength(from, start - from, timeSig, first), ...splitLength(start, stop - start, timeSig), ...splitLength(stop, to - stop, timeSig, last)];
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
  const groups = tupletsIn(spans, barLength(timeSig));
  let end = from;
  const fill = (upTo: number, index: number) => {
    const last = Math.min(upTo, to);
    if (end >= last) return;
    for (const { at, duration } of restsOver(end, last, timeSig, groups, offsetAt(spans, index), beats[index]?.tuplet)) filled.push({ at: positionKey(at), ...duration, notes: {}, gap: true });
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
    return back === 0 ? beat : { ...beat, at: positionKey(at - back) };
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
