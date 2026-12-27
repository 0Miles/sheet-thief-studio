// Positions in a bar, and lengths written as beats (docs/adr/0007).
import fc from "fast-check";
import { expect, test } from "vitest";

import { barLength, durationLasting, isPlain, lengthOf, onGrid, positionKey, positionOf, splitLength, tupletOver, UNITS } from "../src/positions";
import { type BeatDuration, NOTE_VALUES, type TimeSignature } from "../src/schema";
import { filledBeats, overlapping, packedBeats, placeHolding, placesIn, type TimedBeat } from "../src/timedVoice";

const FOUR: TimeSignature = { numerator: 4, denominator: 4 };
const SIX_EIGHT: TimeSignature = { numerator: 6, denominator: 8 };
const TRIPLET = { actual: 3, normal: 2, start: "0", end: "1/4" };

const duration = fc
  .record({
    value: fc.constantFrom(...NOTE_VALUES),
    dots: fc.constantFrom(0 as const, 1 as const, 2 as const),
    tuplet: fc.option(fc.record({ actual: fc.integer({ min: 2, max: 12 }), normal: fc.integer({ min: 1, max: 12 }), start: fc.constant("0"), end: fc.constant("1/4") }), { nil: undefined }),
  })
  .map((each): BeatDuration => each);

/** Pieces as text: "1/4:4." is a dotted quarter at 1/4, "t" one of a tuplet. */
const shown = (pieces: ReturnType<typeof splitLength>) => pieces.map(({ at, duration: { value, dots, tuplet } }) => `${positionKey(at)}:${value}${".".repeat(dots)}${tuplet ? "t" : ""}`);
const beat = (at: string, value: BeatDuration["value"], more: Partial<TimedBeat> = {}): TimedBeat => ({ at, value, dots: 0, notes: { s1: { fret: 0 } }, ...more });
const filled = (beats: TimedBeat[], bar: Parameters<typeof filledBeats>[1]) => filledBeats(beats, bar).map((each) => `${each.at}:${each.gap ? "r" : ""}${each.value}${".".repeat(each.dots)}${each.tuplet ? "t" : ""}`);

test("every length a beat can have is a whole number of units, and any sum of them has one key", () => {
  fc.assert(
    fc.property(fc.array(duration, { maxLength: 40 }), (durations) => {
      const at = durations.reduce((sum, each) => sum + lengthOf(each), 0);
      expect(Number.isSafeInteger(at)).toBe(true);
      expect(positionOf(positionKey(at))).toBe(at);
    }),
  );
});

test("positions are written as fractions of a whole note in lowest terms, and nothing else is read as one", () => {
  expect([0, UNITS / 4, UNITS / 2, UNITS / 12, UNITS, (UNITS / 4) * 5].map(positionKey)).toEqual(["0", "1/4", "1/2", "1/12", "1", "5/4"]);
  for (const key of ["", "2/8", "0/4", "4/4", "01", "-1/4", "1/0", "1/13", "0.25", "1/4 ", "__proto__", "9".repeat(12)]) expect(positionOf(key)).toBeUndefined();
});

test("a stretch is split on the beats of the bar", () => {
  const q = UNITS / 4;
  expect(shown(splitLength(q, 3 * q, FOUR))).toEqual(["1/4:4", "1/2:2"]);
  expect(shown(splitLength(q / 2, 3.5 * q, FOUR))).toEqual(["1/8:8", "1/4:4", "1/2:2"]);
  expect(shown(splitLength(q / 2, 2.5 * q, SIX_EIGHT))).toEqual(["1/8:8", "1/4:8", "3/8:4."]);
  expect(shown(splitLength(UNITS / 12, UNITS / 6, FOUR, TRIPLET))).toEqual(["1/12:4t"]);
});

test("a split covers its stretch exactly, whatever the meter", () => {
  const units = UNITS / 64;
  fc.assert(
    fc.property(fc.constantFrom(FOUR, SIX_EIGHT, { numerator: 3, denominator: 4 } as const, { numerator: 7, denominator: 8 } as const), fc.nat(63), fc.nat(63), (timeSig, a, b) => {
      const room = barLength(timeSig) / units;
      const [from, to] = [Math.min(a, b) % room, Math.min(Math.max(a, b), room)];
      if (from >= to) return;
      let at = from * units;
      for (const piece of splitLength(at, (to - from) * units, timeSig)) {
        expect(piece.at).toBe(at);
        at += lengthOf(piece.duration);
      }
      expect(at).toBe(to * units);
    }),
  );
});

test("in a compound meter no beat of a split crosses a dotted beat of the bar, and a whole one is a dotted value", () => {
  const e = UNITS / 8;
  expect(shown(splitLength(0, 6 * e, SIX_EIGHT))).toEqual(["0:4.", "3/8:4."]);
  expect(shown(splitLength(e, 10 * e, { numerator: 12, denominator: 8 }))).toEqual(["1/8:8", "1/4:8", "3/8:4.", "3/4:4.", "9/8:4"]);
  expect(shown(splitLength(0, 3 * e, { numerator: 3, denominator: 8 }))).toEqual(["0:4", "1/4:8"]);
});

test("after a beat that ends between two 64ths the rests go back to the 64ths, and fill the rest of the bar", () => {
  // A dotted 64th, as an imported score can hold it.
  expect(filled([beat("0", 64, { dots: 1 })], { timeSig: { numerator: 1, denominator: 16 } })).toEqual(["0:64.", "3/128:r64.", "3/64:r64"]);
  const twice = filledBeats([beat("0", 64, { dots: 2 })], { timeSig: FOUR });
  expect(twice.reduce((sum, each) => sum + lengthOf(each), 0)).toBe(barLength(FOUR));
});

test("a duration loses the dots that would make it end between two 64ths, and only those", () => {
  expect(onGrid({ value: 64, dots: 1 })).toEqual({ value: 64, dots: 0 });
  expect(onGrid({ value: 64, dots: 2 })).toEqual({ value: 64, dots: 0 });
  expect(onGrid({ value: 32, dots: 2 })).toEqual({ value: 32, dots: 1 });
  expect(onGrid({ value: 16, dots: 2 })).toEqual({ value: 16, dots: 2 });
  expect(onGrid({ value: 1, dots: 0 })).toEqual({ value: 1, dots: 0 });
});

test("a length is one beat only when a plain or a dotted one lasts so long", () => {
  expect(durationLasting(UNITS / 4)).toEqual({ value: 4, dots: 0 });
  expect(durationLasting((UNITS / 8) * 3)).toEqual({ value: 4, dots: 1 });
  expect(durationLasting((UNITS / 16) * 7)).toEqual({ value: 4, dots: 2 });
  expect(durationLasting((UNITS / 8) * 5)).toBeUndefined();
  expect(durationLasting(UNITS / 12)).toBeUndefined();
});

test("a tuplet's normal is found from the time it fills, as in MuseScore", () => {
  const over = (total: number, actual: number) => {
    const found = tupletOver(total, actual);
    return found && `${found.tuplet.actual}:${found.tuplet.normal} of ${found.value}`;
  };
  const q = UNITS / 4;
  expect([3, 5, 6, 7, 9].map((actual) => over(q, actual))).toEqual(["3:2 of 8", "5:4 of 16", "6:4 of 16", "7:4 of 16", "9:8 of 32"]);
  expect(over(1.5 * q, 2)).toBe("2:3 of 8");
  expect(over(2 * q, 3)).toBe("3:2 of 4");
  // Plain beats, no tuplet.
  expect([over(q, 2), over(q, 4), over(q, 8), over(1.5 * q, 3)]).toEqual([undefined, undefined, undefined, undefined]);
  expect(over(UNITS / 64, 3)).toBeUndefined();
});

test("rests fill what nothing is written in; an empty voice stays empty, a pickup bar is not filled after its last beat", () => {
  expect(filled([beat("1/4", 4)], { timeSig: FOUR })).toEqual(["0:r4", "1/4:4", "1/2:r2"]);
  expect(filled([], { timeSig: FOUR })).toEqual([]);
  expect(filled([beat("1/8", 8)], { timeSig: FOUR, anacrusis: true })).toEqual(["0:r8", "1/8:8"]);
});

test("filled beats last as long as their bar when none are over one another or past its end, and hold every beat given", () => {
  const timeSigs = fc.constantFrom<TimeSignature>(FOUR, SIX_EIGHT, { numerator: 5, denominator: 4 }, { numerator: 7, denominator: 8 }, { numerator: 12, denominator: 8 });
  fc.assert(
    fc.property(timeSigs, fc.array(fc.tuple(fc.nat(12), duration), { minLength: 1, maxLength: 8 }), (timeSig, steps) => {
      // Beats after one another on plain positions, with silences between some of them.
      const beats: TimedBeat[] = [];
      let at = 0;
      for (const [silence, { value, dots }] of steps) {
        const start = at + (silence * UNITS) / 64;
        const kept = onGrid({ value, dots });
        if (start + lengthOf(kept) > barLength(timeSig)) break;
        beats.push({ at: positionKey(start), ...kept, notes: {} });
        at = start + lengthOf(kept);
      }
      const all = filledBeats(beats, { timeSig });
      if (beats.length === 0) {
        expect(all).toEqual([]);
        return;
      }
      expect(all.filter(({ gap }) => !gap)).toEqual(beats);
      let end = 0;
      for (const each of all) {
        expect(positionOf(each.at)).toBe(end);
        end += lengthOf(each);
      }
      expect(end).toBe(barLength(timeSig));
    }),
  );
});

test("nothing is filled past the end of the bar, however far past it a beat stands", () => {
  expect(filled([beat("9999999", 4)], { timeSig: FOUR })).toEqual(["0:r1", "9999999:4"]);
  expect(filled([beat("0", 1), beat("2", 4)], { timeSig: FOUR })).toEqual(["0:1", "2:4"]);
  expect(filled([beat("3/4", 2)], { timeSig: FOUR })).toEqual(["0:r2", "1/2:r4", "3/4:2"]);
});

test("packed beats have the rests between them, and none after the last", () => {
  const packed = (beats: TimedBeat[]) => packedBeats(beats, { timeSig: FOUR }).map((each) => `${each.at}:${each.gap ? "r" : ""}${each.value}`);
  expect(packed([beat("1/4", 4), beat("3/4", 8)])).toEqual(["0:r4", "1/4:4", "1/2:r4", "3/4:8"]);
  expect(packed([beat("0", 4)])).toEqual(["0:4"]);
  expect(packed([])).toEqual([]);
});

test("the cursor can stand where the beats and the rests between them start", () => {
  const bar = { timeSig: FOUR };
  expect(placesIn({ "0:0": [beat("1/4", 4)] }, "0:0", bar)).toEqual(["0", "1/4", "1/2"]);
  // Nothing drawn but a whole-bar rest: one place.
  expect(placesIn({ "0:0": [] }, "0:0", bar)).toEqual(["0"]);
  expect(placesIn({}, "0:0", bar)).toEqual(["0"]);
  // An empty second voice has the places of the first voice of its own staff, one with beats its own.
  const voices = { "0:0": [beat("0", 4)], "1:0": [beat("0", 2)], "1:1": [beat("3/4", 4)] };
  expect(placesIn(voices, "0:1", bar)).toEqual(["0", "1/4", "1/2"]);
  expect(placesIn({ ...voices, "1:1": [] }, "1:1", bar)).toEqual(["0", "1/2"]);
  expect(placesIn(voices, "1:1", bar)).toEqual(["0", "1/2", "3/4"]);
  // A pickup bar is as long as what is in it: typing goes on after its last beat.
  expect(placesIn({ "0:0": [beat("0", 4)] }, "0:0", { ...bar, anacrusis: true })).toEqual(["0", "1/4"]);
  expect(placesIn({ "0:0": [beat("0", 1)] }, "0:0", { ...bar, anacrusis: true })).toEqual(["0"]);
});

test("a position is held by the last place that starts at or before it, the order of time and not of text", () => {
  const places = ["0", "1/12", "1/8", "1/4", "1/2"];
  expect(["0", "1/12", "1/10", "3/16", "3/8", "1/2", "7"].map((at) => placeHolding(places, at))).toEqual(["0", "1/12", "1/12", "1/8", "1/4", "1/2", "1/2"]);
  expect(placeHolding(places, "not a position")).toBe("0");
});

test("a tuplet that lost some of its beats is filled with rests of that tuplet", () => {
  const triplet = (at: string) => beat(at, 8, { tuplet: TRIPLET });
  expect(filled([triplet("0"), triplet("1/6")], { timeSig: { numerator: 1, denominator: 4 } })).toEqual(["0:8t", "1/12:r8t", "1/6:8t"]);
  expect(filled([triplet("1/12")], { timeSig: { numerator: 1, denominator: 4 } })).toEqual(["0:r8t", "1/12:8t", "1/6:r8t"]);
});

test("beats over one another, and past the end of the bar, are told", () => {
  expect(overlapping([beat("0", 2), beat("1/4", 4), beat("1/2", 2)], FOUR).map(({ at }) => at)).toEqual(["1/4"]);
  expect(overlapping([beat("0", 2), beat("3/4", 2)], FOUR).map(({ at }) => at)).toEqual(["3/4"]);
  expect(isPlain(UNITS / 256)).toBe(true);
  expect(isPlain(UNITS / 12)).toBe(false);
});
