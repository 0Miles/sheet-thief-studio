// Two tuplets of one ratio side by side, with nothing between them (docs/adr/0007): each beat holds
// which one it is of, so what is done to one never touches the other, whatever beats they have.
// Every pair of rhythms is gone through, not some of them: told from the beats alone, a few pairs
// (a quarter and an eighth of 6:4 before three eighths) look like one tuplet.
import { expect, test } from "vitest";

import {
  type BeatDuration,
  type BeatJSON,
  docToJson,
  durationLasting,
  fragmentOfRange,
  lengthOf,
  pasteRange,
  positionKey,
  positionOf,
  removeTuplet,
  tupletOver,
  UNITS,
  writeBeat,
} from "../src/index";
import { beatToY } from "../src/build";
import { editing, fret, over } from "./editing";
import { accepted, beatsOf } from "./support";

/** Every way to fill `length` with beats of these lengths, in the same units. */
function rhythms(length: number, beats: readonly number[]): number[][] {
  if (length === 0) return [[]];
  return beats.filter((beat) => beat <= length).flatMap((beat) => rhythms(length - beat, beats).map((rest) => [beat, ...rest]));
}

const PLAIN = [1, 2, 4, 8];
const DOTTED = [1, 2, 3, 4, 6];

/**
 * The ratios, as `actual` beats over a time, and the beats that fill them: the shortest is a
 * `finest` of a beat of the tuplet, with dotted ones among them where there are few enough pairs.
 */
test.each<[string, over: BeatDuration, actual: number, finest: number, beats: number[]]>([
  ["3:2", { value: 4, dots: 0 }, 3, 2, DOTTED],
  ["2:3", { value: 4, dots: 1 }, 2, 2, DOTTED],
  ["4:3", { value: 4, dots: 1 }, 4, 1, DOTTED],
  ["5:4", { value: 4, dots: 0 }, 5, 1, DOTTED],
  ["6:4", { value: 4, dots: 0 }, 6, 1, DOTTED],
  ["7:4", { value: 4, dots: 0 }, 7, 1, PLAIN],
  ["9:8", { value: 4, dots: 0 }, 9, 1, [1, 3, 6]],
])("%s: every pair is told apart by removing, writing over and copying", (ratio, time, actual, finest, lengths) => {
  const { doc, at, stored } = editing({ bars: 2, timeSig: { numerator: 3, denominator: 4 } });
  const total = lengthOf(time);
  const { value, tuplet } = tupletOver(total, actual)!;
  expect(`${tuplet.actual}:${tuplet.normal}`).toBe(ratio);
  const all = rhythms(actual * finest, lengths);
  /** The beats of a tuplet from a position on, on a fret of its own. */
  const tupletAt = (from: number, rhythm: readonly number[], number: number): BeatJSON[] => {
    let end = from;
    return rhythm.map((length): BeatJSON => {
      const position = positionKey(end);
      const plain = durationLasting(((UNITS / value) * length) / finest)!;
      const duration = { ...plain, tuplet: { ...tuplet, start: positionKey(from), end: positionKey(from + total) } };
      end += lengthOf(duration);
      return { at: position, ...duration, notes: fret(number) };
    });
  };
  const fill = (beats: readonly BeatJSON[]) =>
    doc.transact(() => {
      const voice = stored();
      voice.clear();
      for (const beat of beats) voice.set(beat.at, beatToY(beat));
    });
  const bar = (index: number) => beatsOf(doc, at("0", { bar: index }));
  const second = positionKey(total);
  const plainly = (position: string, number: number): BeatJSON => ({ at: position, ...time, dots: time.dots, notes: fret(number) });
  const wrong: string[] = [];
  const firsts = all.map((rhythm) => tupletAt(0, rhythm, 1));
  const seconds = all.map((rhythm) => tupletAt(total, rhythm, 2));
  for (const one of firsts) {
    for (const other of seconds) {
      const pair = [...one, ...other];
      const check = (what: string, seen: readonly BeatJSON[], wanted: readonly BeatJSON[]) => {
        if (JSON.stringify(seen) !== JSON.stringify(wanted)) wrong.push(`${what}: ${pair.map((beat) => `${beat.at}/${beat.value}${".".repeat(beat.dots)}`).join(" ")}`);
      };
      // Removed, from the last beat of the one and the first of the other.
      fill(pair);
      removeTuplet(doc, at(one.at(-1)!.at));
      check("the first removed", bar(0), [plainly("0", 1), ...other]);
      removeTuplet(doc, at(second));
      check("both removed", bar(0), [plainly("0", 1), plainly(second, 2)]);
      fill(pair);
      removeTuplet(doc, at(second));
      check("the second removed", bar(0), [...one, plainly(second, 2)]);
      // Written over: the last beat of the one, for longer than is left of it.
      const last = one.at(-1)!;
      fill(pair);
      writeBeat(doc, at(last.at), { value: 1 }, fret(1));
      check("the first written over", bar(0).filter((beat) => positionOf(beat.at)! >= total), other);
      // Copied by the beat at its edge, and pasted.
      fill(pair);
      const copy = fragmentOfRange(docToJson(doc), over(at(last.at), at(last.at)))!;
      accepted(pasteRange(doc, at("0", { bar: 1 }), copy));
      check("the first copied", bar(1), one);
    }
  }
  expect(wrong).toEqual([]);
}, 60_000);
