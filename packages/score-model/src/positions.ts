// Where a beat stands in its bar, and how long it lasts, in whole numbers (docs/adr/0007). A
// position is stored as a fraction of a whole note in lowest terms ("0", "1/4", "1/12"); all the
// arithmetic is on `UNITS` to a whole note, which every length a beat can have divides evenly:
// no triplet's thirds to round, unlike ticks.
import { type BeatDuration, NOTE_VALUES, type TimeSignature, type Tuplet, type TupletRatio } from "./schema";

/** Units in a whole note: 64ths, twice dotted (256ths), of any tuplet of 2 to 12 (27720, their least common multiple). */
export const UNITS = 256 * 27720;

/** The grid of plain lengths (no tuplet): a position off it is inside a tuplet. */
const PLAIN = UNITS / 256;

const DOTTED_QUARTERS = [4, 6, 7] as const;

/** How long a beat lasts, in units: in a tuplet by its ratio, wherever it stands. */
export function lengthOf({ value, dots, tuplet }: Pick<BeatDuration, "value" | "dots"> & { tuplet?: TupletRatio | undefined }): number {
  const plain = (UNITS / value / 4) * DOTTED_QUARTERS[dots];
  return tuplet === undefined ? plain : (plain / tuplet.actual) * tuplet.normal;
}

/** How long a bar lasts, in units. */
export function barLength({ numerator, denominator }: TimeSignature): number {
  return (UNITS / denominator) * numerator;
}

/** Whether a position is one plain lengths reach: where a tuplet starts or ends, never inside one. */
export function isPlain(units: number): boolean {
  return units % PLAIN === 0;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The key a position is stored under. */
export function positionKey(units: number): string {
  if (units === 0) return "0";
  const common = gcd(units, UNITS);
  const denominator = UNITS / common;
  return denominator === 1 ? String(units / common) : `${units / common}/${denominator}`;
}

/** The position a key names, in units; undefined for a key `positionKey` does not write, so that one position never has two keys. */
export function positionOf(key: string): number | undefined {
  const match = /^(\d{1,12})(?:\/(\d{1,7}))?$/.exec(key);
  if (match === null) return undefined;
  const units = (Number(match[1]) * UNITS) / Number(match[2] ?? 1);
  return Number.isSafeInteger(units) && positionKey(units) === key ? units : undefined;
}

/** The shortest note value: what is typed is a whole number of them, in a tuplet of its share of them, so that rests can fill what is left. */
export const SHORTEST = UNITS / 64;

/** A duration without the dots that would make it end between two 64ths, where no rest could go on: a 64th has none, a 32nd one at most. */
export function onGrid({ value, dots }: Pick<Required<BeatDuration>, "value" | "dots">): { value: BeatDuration["value"]; dots: BeatDuration["dots"] } {
  let kept = dots;
  while (kept > 0 && lengthOf({ value, dots: kept }) % SHORTEST !== 0) kept = kept === 2 ? 1 : 0;
  return { value, dots: kept };
}

/** The dotted 64th that goes from a position between two 64ths (after an imported dotted one) towards the next of them; undefined on one. */
function backToGrid(at: number): BeatDuration | undefined {
  if (at % SHORTEST === 0) return undefined;
  return { value: 64, dots: at % (SHORTEST / 2) === 0 ? 1 : 2 };
}

/** The one plain beat, dotted or not, that lasts so many units; undefined when it takes more than one. */
export function durationLasting(units: number): BeatDuration | undefined {
  for (const value of NOTE_VALUES) {
    for (const dots of [0, 1, 2] as const) if (lengthOf({ value, dots }) === units) return { value, dots };
  }
  return undefined;
}

/** A length written as a beat, and where it starts. */
export interface Piece {
  at: number;
  duration: BeatDuration;
}

/** The longest plain note value no longer than `length` that `fits`; undefined for less than a 64th. */
function longestValue(length: number, fits: (units: number) => boolean) {
  return NOTE_VALUES.find((value) => UNITS / value <= length && fits(UNITS / value));
}

/** The beat of a compound meter (6/8, 9/8, 12/8…), three of its denominators; undefined in any other. */
function compoundBeat({ numerator, denominator }: TimeSignature): number | undefined {
  return numerator > 3 && numerator % 3 === 0 && denominator >= 8 ? (3 * UNITS) / denominator : undefined;
}

/**
 * A stretch of a bar as beats one after the other, each on a multiple of its own length so that
 * the beats of the bar show; in a compound meter, none crosses its dotted beat, and a whole one is
 * a dotted value. With a tuplet, beats of that tuplet, longest first. What is left too short for a
 * 64th, which nothing typed leaves (`onGrid`), is left out. From a position between two 64ths, a
 * whole number of 64ths is longest first. Of any other length from a position no plain beat starts
 * at (after a tuplet cut short), the time up to the next 64th is left out, as plain beats would never
 * come to one.
 */
export function splitLength(at: number, length: number, timeSig: TimeSignature, tuplet?: Tuplet): Piece[] {
  const pieces: Piece[] = [];
  const end = at + length;
  if (tuplet !== undefined || (at % SHORTEST !== 0 && length % SHORTEST === 0)) {
    const { actual, normal } = tuplet ?? { actual: 1, normal: 1 };
    for (let from = at; ; ) {
      const value = longestValue(((end - from) / normal) * actual, () => true);
      if (value === undefined) return pieces;
      const duration: BeatDuration = { value, dots: 0, ...(tuplet && { tuplet: { ...tuplet } }) };
      pieces.push({ at: from, duration });
      from += lengthOf(duration);
    }
  }
  const beat = compoundBeat(timeSig);
  for (let from = isPlain(at) ? at : Math.ceil(at / SHORTEST) * SHORTEST; from < end; ) {
    const back = backToGrid(from);
    if (back !== undefined) {
      if (from + lengthOf(back) > end) return pieces;
      pieces.push({ at: from, duration: back });
      from += lengthOf(back);
      continue;
    }
    const into = beat === undefined ? from : from % beat;
    const room = beat === undefined ? end - from : Math.min(end - from, beat - into);
    const dotted = beat !== undefined && room === beat ? NOTE_VALUES.find((value) => (UNITS / value / 2) * 3 === beat) : undefined;
    const value = dotted ?? longestValue(room, (units) => into % units === 0);
    if (value === undefined) return pieces;
    const duration: BeatDuration = { value, dots: dotted === undefined ? 0 : 1 };
    pieces.push({ at: from, duration });
    from += lengthOf(duration);
  }
  return pieces;
}

/**
 * The normal of a tuplet of `actual` beats over `total` units, as MuseScore finds it: the most
 * beats of one plain value that fill the same time, each longer than half a beat of the tuplet's
 * share (3 over a quarter is 3:2, 2 over a dotted quarter 2:3). With the value of its beats;
 * undefined when there is no such tuplet: it would be plain beats (4 over a quarter), its beats
 * shorter than a 64th, or one of them would start where plain ones can but between two 64ths (2
 * over a dotted 32nd), which leaves time no rest can fill.
 */
export function tupletOver(total: number, actual: number): { value: BeatDuration["value"]; tuplet: TupletRatio } | undefined {
  const value = NOTE_VALUES.find((each) => total % (UNITS / each) === 0 && UNITS / each / 2 < total / actual);
  if (value === undefined) return undefined;
  const normal = total / (UNITS / value);
  const between = Array.from({ length: actual }, (_, index) => (total / actual) * index).some((at) => isPlain(at) && at % SHORTEST !== 0);
  return normal === actual || normal > 12 || between ? undefined : { value, tuplet: { actual, normal } };
}
