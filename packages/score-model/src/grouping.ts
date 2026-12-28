// Which beats of a tuplet are together, told from their lengths alone: only for beats that come from
// where that is not said (an imported file, what the recognizer read), once, as they come in. From
// then on every beat holds its tuplet (docs/adr/0007).
import { isPlain, lengthOf, positionKey, positionOf, UNITS } from "./positions";
import { type BeatDuration, NOTE_VALUES, type Tuplet, type TupletRatio } from "./schema";
import { hasTime } from "./timedVoice";

/** How long a beat lasts, its tuplet known by its ratio at least, and where it stands if not right after the one before it. */
export interface Loose {
  at?: string;
  value: BeatDuration["value"];
  dots: BeatDuration["dots"];
  tuplet?: (TupletRatio & Partial<Tuplet>) | undefined;
}

/** A beat that is in a tuplet, or not, as the document holds it. */
type Grouped<Beat extends Loose> = Omit<Beat, "tuplet"> & { tuplet?: Tuplet };

/** A beat where it stands, in units; `ratio` when it is of a tuplet that is still to be told. */
interface Told {
  at: number;
  end: number;
  duration: Loose;
  ratio: TupletRatio | undefined;
}

/** Whether two beats are of tuplets of one ratio. */
const isOfRatio = ({ ratio: a }: Told, { ratio: b }: Told): boolean => a !== undefined && a.actual === b?.actual && a.normal === b.normal;

/** The lengths a tuplet can have, each as long as `normal` beats of a plain value, the shortest first. */
export function tupletLengths({ normal }: TupletRatio): number[] {
  return NOTE_VALUES.map((value) => (UNITS / value) * normal).reverse();
}

/**
 * The length of a tuplet whose beats, the shortest of them `shortest` long when plain, take `taken`
 * of its time, which has no more than `room`: of beats no shorter than those it has if it can be,
 * else the longest of shorter ones. Undefined when there is no room for any.
 */
function lengthOfTuplet(ratio: TupletRatio, shortest: number, taken: number, room: number): number | undefined {
  const lengths = tupletLengths(ratio).filter((length) => length >= taken && length <= room);
  return lengths.find((length) => length >= ratio.normal * shortest) ?? lengths.at(-1);
}

/**
 * Whether beats of a ratio, one after the other from a plain position on, are all of a tuplet: equal
 * beats when there are as many as it has (six sixteenths of 6:4 are one, not two halves of one),
 * unlike ones as soon as they last as long as one can.
 */
function completes(ratio: TupletRatio, beats: readonly Told[]): boolean {
  const [{ at, duration }] = beats as [Told];
  const length = beats.at(-1)!.end - at;
  if (!tupletLengths(ratio).includes(length)) return false;
  return beats.some((beat) => !sameLength(beat, beats[0]!)) || length >= (ratio.normal * UNITS) / duration.value;
}

function sameLength({ duration: a }: Told, { duration: b }: Told): boolean {
  return a.value === b.value && a.dots === b.dots;
}

/** Whether the beat after one is of the same ratio, and may be of its tuplet. */
function goesOn(beats: readonly Told[], index: number): boolean {
  const [beat, next] = [beats[index]!, beats[index + 1]];
  return next !== undefined && isOfRatio(beat, next) && beat.end === next.at;
}

/**
 * Where the tuplets that start at each beat may end, by its index: after which beat, so that those of
 * its ratio that go on right after it are whole tuplets too, to the last of them. After as many
 * equal beats as a tuplet has, one that lasts as long as a tuplet by itself is one.
 */
function wholeEnds(beats: readonly Told[]): number[][] {
  const ends: number[][] = beats.map(() => []);
  const isLone = (index: number, ratio: TupletRatio) => !goesOn(beats, index) && tupletLengths(ratio).includes(beats[index]!.end - beats[index]!.at);
  for (let first = beats.length - 1; first >= 0; first--) {
    const { at: from, ratio } = beats[first]!;
    if (ratio === undefined || !isPlain(from)) continue;
    const longest = tupletLengths(ratio).at(-1)!;
    for (let last = first; beats[last]!.end - from <= longest; last++) {
      const own = beats.slice(first, last + 1);
      const followed = () => ends[last + 1]!.length > 0 || (isLone(last + 1, ratio) && own.length === ratio.actual && own.every((beat) => sameLength(beat, own[0]!)));
      if (completes(ratio, own) && (!goesOn(beats, last) || followed())) ends[first]!.push(last);
      if (!goesOn(beats, last)) break;
    }
  }
  return ends;
}

/**
 * The tuplet that starts at a beat of a ratio, and its last beat. Beats of one ratio are a tuplet
 * once they are all of one (`completes`): 3 eighths of 3:2, 6 sixteenths of 6:4, though the fourth
 * of those stands where a plain beat could, a quarter and an eighth of 6:4. Where that would leave
 * beats after it that are no whole tuplet, and more of them make one with it (an eighth and a
 * sixteenth, of an eighth, two sixteenths and two quarters), it goes on. One cut short, as a file
 * may leave it, takes the time it would have, up to the end of a bar of `room` at most; and
 * so does one whose first beats a file had no place for, back to the beat before it, and one it had
 * only the middle of a place for (the rest is on another staff), as such tuplets stand in a bar.
 */
function tupletFrom(beats: readonly Told[], first: number, ends: readonly number[], room: number): { from: number; last: number; end: number } {
  const { at: from, ratio } = beats[first]!;
  const starts = isPlain(from);
  const complete = (last: number) => (starts ? completes(ratio!, beats.slice(first, last + 1)) : isPlain(beats[last]!.end));
  let last = first;
  while (goesOn(beats, last) && (!complete(last) || (!ends.includes(last) && ends.some((each) => each > last)))) last++;
  const { end } = beats[last]!;
  const shortest = Math.min(...beats.slice(first, last + 1).map(({ duration }) => UNITS / duration.value));
  if (!starts) {
    const start = end - (lengthOfTuplet(ratio!, shortest, end - from, end - (beats[first - 1]?.end ?? 0)) ?? NaN);
    if (isPlain(start)) return { from: start, last, end };
    const length = tupletLengths(ratio!).find((each) => each >= ratio!.normal * shortest && from - (from % each) >= (beats[first - 1]?.end ?? 0) && from - (from % each) + each >= end) ?? NaN;
    const around = from - (from % length);
    return around + length <= (beats[last + 1]?.at ?? room) ? { from: around, last, end: around + length } : { from, last, end };
  }
  if (tupletLengths(ratio!).includes(end - from)) return { from, last, end };
  // Of no usual length, as one made longer by a dot, with something right after it.
  if (isPlain(end) && last + 1 < beats.length) return { from, last, end };
  return { from, last, end: from + (lengthOfTuplet(ratio!, shortest, end - from, (end > room ? Infinity : room) - from) ?? end - from) };
}

/**
 * The last beat of the tuplet that starts at one, by the beats said to be the last of theirs: only
 * when these are all of the tuplets those of its ratio that go on from it are, each between two
 * plain positions.
 */
function lastSaid(beats: readonly Told[], first: number, lasts: readonly boolean[]): number | undefined {
  const said: number[] = [];
  for (let index = first; ; index++) {
    if (lasts[index]) said.push(index);
    if (!goesOn(beats, index)) return said.at(-1) === index && isPlain(beats[first]!.at) && said.every((last) => isPlain(beats[last]!.end)) ? said[0] : undefined;
  }
}

/**
 * The beats of a bar, one after the other from its start on, each with its tuplet: the one it holds,
 * when it is in the time of that, else the one told from its ratio and the beats beside it. `room`
 * is how long the bar is, for tuplets cut short at its end; `isLast` tells the beats a file seems to
 * end a tuplet with, taken at its word only where that comes out even (`lastSaid`).
 */
export function grouped<Beat extends Loose>(beats: readonly Beat[], room = Infinity, isLast: (beat: Beat) => boolean = () => false): Grouped<Beat>[] {
  let played = 0;
  const told = beats.map((duration): Told => {
    const { tuplet } = duration;
    const at = (duration.at === undefined ? undefined : positionOf(duration.at)) ?? played;
    played = at + lengthOf(duration);
    return { at, end: played, duration, ratio: tuplet && !hasTime(tuplet, at, played) ? tuplet : undefined };
  });
  if (told.every(({ ratio }) => ratio === undefined)) return beats as readonly Grouped<Beat>[] as Grouped<Beat>[];
  const ends = wholeEnds(told);
  const lasts = beats.map(isLast);
  const made = [...beats] as Grouped<Beat>[];
  for (let first = 0; first < told.length; first++) {
    const { at, ratio } = told[first]!;
    if (ratio === undefined) continue;
    const said = lastSaid(told, first, lasts);
    const { from, last: next, end } = said === undefined ? tupletFrom(told, first, ends[first]!, room) : { from: at, last: said, end: told[said]!.end };
    let last = next;
    // Those after time with nothing in it, which is a rest of the tuplet.
    while (last + 1 < told.length && isOfRatio(told[last + 1]!, told[first]!) && told[last + 1]!.end <= end) last++;
    const tuplet: Tuplet = { actual: ratio.actual, normal: ratio.normal, start: positionKey(from), end: positionKey(end) };
    for (let index = first; index <= last; index++) made[index] = { ...made[index]!, tuplet };
    first = last;
  }
  return made;
}
