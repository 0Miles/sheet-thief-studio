// Phrase fragments (docs/spec/phrases.md, section 1): their shape, taking one out of a score, and
// turning one into a score of a single part and back. How a range is copied and pasted: ranges.test.ts.
import fc from "fast-check";
import { expect, test } from "vitest";

import {
  type BarsFragment,
  barsFragmentSchema,
  type BeatJSON,
  blankFragment,
  docToJson,
  type FilledBeat,
  type FragmentBeat,
  fragmentOfBars,
  fragmentSchema,
  fragmentToScore,
  inPlace,
  jsonBytes,
  jsonToDoc,
  lengthOf,
  MAX_FRAGMENT_BYTES,
  packedBeats,
  positionOf,
  type RangeFragment,
  rangeFragmentSchema,
  type ScoreJSON,
  scoreSchema,
  scoreToFragment,
  SHORTEST,
  type Tuplet,
} from "../src/index";
import { score } from "./arbitraries";

/** A copy of a beat without where it stands, nor whether anybody wrote it. */
function withoutPosition(beat: FilledBeat): FragmentBeat {
  const copy: Partial<FilledBeat> = { ...beat };
  delete copy.at;
  delete copy.gap;
  return copy as FragmentBeat;
}

/** `withoutPosition`, and without the time its tuplet says. */
function music(beat: FilledBeat): object {
  const { tuplet, ...copy } = withoutPosition(beat);
  return tuplet === undefined ? copy : { ...copy, tuplet: { actual: tuplet.actual, normal: tuplet.normal } };
}

const GUITAR = [64, 59, 55, 50, 45, 40];

/** A legal fragment of each kind; every case below breaks one rule of one of them. */
const tab: BarsFragment = {
  kind: "fretted",
  tuning: GUITAR,
  bars: [
    { timeSig: { numerator: 4, denominator: 4 }, voices: { "0:0": [{ value: 4, dots: 0, notes: { s6: { fret: 3 } }, stroke: "down" }] } },
    { timeSig: { numerator: 3, denominator: 4 }, voices: { "0:0": [] } },
  ],
};
const groove: BarsFragment = { kind: "percussion", bars: [{ timeSig: { numerator: 4, denominator: 4 }, voices: { "0:0": [{ value: 8, dots: 0, notes: { p36: {} } }], "0:1": [] } }] };
const keys: BarsFragment = {
  kind: "pitched",
  staves: [{ clef: "treble" }, { clef: "bass" }],
  bars: [{ timeSig: { numerator: 4, denominator: 4 }, voices: { "0:0": [{ value: 2, dots: 1, notes: { n60: { spell: "C" } }, lyric: "la" }], "1:0": [] } }],
};
const range: RangeFragment = {
  kind: "range",
  length: "1/2",
  staves: [
    { kind: "fretted", tuning: GUITAR, voices: [[{ value: 4, dots: 1, notes: { s1: { fret: 0 } } }]] },
    { kind: "pitched", voices: [[], [{ value: 2, dots: 0, notes: { n48: {} } }]] },
  ],
};

test("a fragment of bars of each kind passes, and so does one of a range", () => {
  for (const fragment of [tab, groove, keys]) expect(barsFragmentSchema.safeParse(fragment).error?.issues ?? []).toEqual([]);
  expect(rangeFragmentSchema.safeParse(range).error?.issues ?? []).toEqual([]);
  // The clipboard holds either, told apart by the kind.
  expect(fragmentSchema.parse(range)).toEqual(range);
  expect(fragmentSchema.parse(tab)).toEqual(tab);
});

/** A range of a guitar, half a whole note long, that holds these voices. */
const ofGuitar = (...voices: unknown[]) => ({ kind: "range", length: "1/2", staves: [{ kind: "fretted", tuning: GUITAR, voices }] });

test("a field a fragment does not know is left out, as reading leaves it out: a later version may add one", () => {
  const later = { ...tab, played: "loud", bars: [{ ...tab.bars[0]!, mood: "calm" }] };
  expect(barsFragmentSchema.parse(later)).toEqual({ ...tab, bars: [tab.bars[0]] });
  expect(rangeFragmentSchema.parse({ ...range, played: "loud" })).toEqual(range);
});

test("a fragment holds no id nor position, no tempo nor anything else a bar of the score has, and no capo", () => {
  const firstBar = tab.bars[0]!;
  const firstBeat = firstBar.voices["0:0"]![0]!;
  const broken: [string, unknown][] = [
    ["an id of the fragment", { ...tab, id: "p1" }],
    ["an id of a bar", { ...tab, bars: [{ ...firstBar, id: "b1" }] }],
    ["an id of a beat", { ...tab, bars: [{ ...firstBar, voices: { "0:0": [{ ...firstBeat, id: "x1" }] } }] }],
    ["a tempo", { ...tab, bars: [{ ...firstBar, tempo: 120 }] }],
    ["a key signature", { ...tab, bars: [{ ...firstBar, keySig: { fifths: 0, mode: "major" } }] }],
    ["a repeat", { ...tab, bars: [{ ...firstBar, repeatStart: true }] }],
    ["a section", { ...tab, bars: [{ ...firstBar, section: "Verse" }] }],
    ["a capo", { ...tab, capo: 2 }],
    ["a position of a beat", { ...tab, bars: [{ ...firstBar, voices: { "0:0": [{ ...firstBeat, at: "0" }] } }] }],
    ["an id of a range", { ...range, id: "x1" }],
    ["an id of a beat in a range", ofGuitar([{ ...firstBeat, id: "x1" }])],
    ["a position of a beat in a range", ofGuitar([{ ...firstBeat, at: "0" }])],
  ];
  for (const [what, fragment] of broken) expect(fragmentSchema.safeParse(fragment).success, what).toBe(false);
});

test("each kind carries what it needs and nothing of another kind", () => {
  const withoutStaves = { kind: keys.kind, bars: keys.bars };
  const withoutTuning = { kind: tab.kind, bars: tab.bars };
  const broken: [string, unknown][] = [
    ["pitched without staves", withoutStaves],
    ["pitched with three staves", { ...keys, staves: [{ clef: "treble" }, { clef: "bass" }, { clef: "bass" }] }],
    ["pitched with a tab staff", { ...keys, staves: [{ clef: "tab" }] }],
    ["fretted without a tuning", withoutTuning],
    ["fretted with three strings", { ...tab, tuning: [64, 59, 55] }],
    ["fretted with staves", { ...tab, staves: [{ clef: "tab" }] }],
    ["percussion with a tuning", { ...groove, tuning: GUITAR }],
    ["percussion with staves", { ...groove, staves: [{ clef: "neutral" }] }],
    ["a range of drums with a tuning", { kind: "range", length: "1/2", staves: [{ kind: "percussion", tuning: GUITAR, voices: [[]] }] }],
    ["a range of a guitar without a tuning", { kind: "range", length: "1/2", staves: [{ kind: "fretted", voices: [[]] }] }],
    ["no bars", { ...tab, bars: [] }],
    ["a range of no staves", { ...range, staves: [] }],
    ["a voice of a staff the fragment does not have", { ...tab, bars: [{ ...tab.bars[0]!, voices: { "1:0": [] } }] }],
    ["a note on a string the tuning does not have", { ...tab, bars: [{ ...tab.bars[0]!, voices: { "0:0": [{ value: 4, dots: 0, notes: { s7: { fret: 1 } } }] } }] }],
    ["a note of another kind", { ...groove, bars: [{ ...groove.bars[0]!, voices: { "0:0": [{ value: 4, dots: 0, notes: { s1: { fret: 1 } } }] } }] }],
    ["a beat field of another kind", { ...groove, bars: [{ ...groove.bars[0]!, voices: { "0:0": [{ value: 4, dots: 0, notes: {}, stroke: "up" }] } }] }],
    ["a range with a note of another kind", ofGuitar([{ value: 4, dots: 0, notes: { p36: {} } }])],
    ["a range with a note on a string its tuning does not have", ofGuitar([{ value: 4, dots: 0, notes: { s7: { fret: 1 } } }])],
    ["a grace note on a string the tuning does not have", ofGuitar([{ value: 4, dots: 0, notes: {}, grace: { type: "acciaccatura", notes: { s7: { fret: 1 } } } }])],
    ["both bars and a length", { ...tab, length: "1" }],
    ["both a range and bars", { ...range, bars: tab.bars }],
  ];
  for (const [what, fragment] of broken) expect(fragmentSchema.safeParse(fragment).success, what).toBe(false);
});

test("the voices of a range end where plain beats can start, no later than the range; a shorter one is silent to its end", () => {
  const eighth = { value: 8, dots: 0, notes: {} };
  const third = { ...eighth, tuplet: { actual: 3, normal: 2, start: "0", end: "1/4" } };
  for (const voices of [[[]], [[eighth]], [[third, third, third]], [[third, eighth, third, third]], [[eighth, eighth, eighth, eighth], []]]) {
    expect(rangeFragmentSchema.safeParse(ofGuitar(...voices)).error?.issues ?? [], JSON.stringify(voices)).toEqual([]);
  }
  const broken: [string, unknown][] = [
    ["a voice longer than the range", ofGuitar([eighth, eighth, eighth, eighth, eighth])],
    ["a tuplet that does not say its time", ofGuitar([1, 2, 3].map(() => ({ ...eighth, tuplet: { actual: 3, normal: 2 } })))],
    ["a tuplet without its last beat", ofGuitar([third, third])],
    ["a plain beat after a tuplet cut short, not made up for", ofGuitar([third, eighth])],
    ["no voice", ofGuitar()],
    ["three voices of a staff", ofGuitar([], [], [])],
    ["no length", { ...range, length: "0" }],
    ["a length that is no position", { ...range, length: "2/4" }],
    ["a length that ends inside a tuplet", { ...ofGuitar([]), length: "1/12" }],
  ];
  for (const [what, fragment] of broken) expect(rangeFragmentSchema.safeParse(fragment).success, what).toBe(false);
});

test("the beats of a voice without positions stand one after the other from the start of the bar, past its end too", () => {
  const beat = (value: 2 | 4 | 8, tuplet?: Tuplet) => ({ value, dots: 0 as const, ...(tuplet && { tuplet }), notes: {} });
  const triplet = { actual: 3, normal: 2, start: "1/4", end: "1/2" };
  const beats = [beat(4), beat(8, triplet), beat(8, triplet), beat(8, triplet), beat(2), beat(4), beat(4)];
  expect(inPlace(beats).map(({ at }) => at)).toEqual(["0", "1/4", "1/3", "5/12", "1/2", "1", "5/4"]);
  expect(inPlace(beats).map(withoutPosition)).toEqual(beats);
});

test("the rests nobody wrote before the last beat of a voice are in a phrase as rests, those after it are not", () => {
  const json = fragmentToScore(tab);
  const [first] = json.bars;
  const [part] = json.parts;
  const quarter = { value: 4 as const, dots: 0 as const, notes: { s1: { fret: 1 } } };
  const gap = { ...json, parts: [{ ...part!, content: { ...part!.content, [first!.id]: { "0:0": [{ at: "1/4", ...quarter }] } } }] };
  const phrase = fragmentOfBars(gap, { partId: part!.id, anchorBarId: first!.id, focusBarId: first!.id })!;
  expect(phrase.bars[0]!.voices["0:0"]).toEqual([{ value: 4, dots: 0, notes: {} }, quarter]);
});

/** Every id a score holds: of its bars and its parts. */
function idsOf(score: ScoreJSON): string[] {
  return [...score.bars, ...score.parts].map((item) => item.id);
}

/** A legal score with a part and a bar, with a part of it and a range of its bars, either end first. */
const scoreAndRange = score({ maxBars: 4, maxParts: 2 })
  .filter((json) => json.bars.length > 0 && json.parts.length > 0)
  .chain((json) =>
    fc.record({
      json: fc.constant(json),
      part: fc.constantFrom(...json.parts),
      anchor: fc.integer({ min: 0, max: json.bars.length - 1 }),
      focus: fc.integer({ min: 0, max: json.bars.length - 1 }),
    }),
  );

/** Whether beats one after the other come where those of a voice are, or some of those overlap, and follow one another then. */
function inTime(items: readonly BeatJSON[], packed: readonly FragmentBeat[]): boolean {
  const spans = items.map((beat) => [positionOf(beat.at)!, positionOf(beat.at)! + lengthOf(beat)] as const);
  const starts = new Set(inPlace(packed).map(({ at }) => at));
  return spans.some(([at], index) => index > 0 && at < Math.max(...spans.slice(0, index).map(([, end]) => end))) || items.every(({ at }) => starts.has(at));
}

test("bars taken out of a score and made a score of their own keep their music, each id made anew", () => {
  fc.assert(
    fc.property(scoreAndRange, ({ json, part, anchor, focus }) => {
      const fragment = fragmentOfBars(json, { partId: part.id, anchorBarId: json.bars[anchor]!.id, focusBarId: json.bars[focus]!.id })!;
      expect(barsFragmentSchema.safeParse(fragment).error?.issues ?? []).toEqual([]);

      const phrase = fragmentToScore(fragment);
      expect(scoreSchema.safeParse(phrase).error?.issues ?? []).toEqual([]);
      // The form docToJson gives, so that the phrase editor reads it back as it is.
      expect(docToJson(jsonToDoc(phrase))).toEqual(phrase);

      const taken = json.bars.slice(Math.min(anchor, focus), Math.max(anchor, focus) + 1);
      const [made] = phrase.parts;
      expect(phrase.bars.map((bar) => bar.timeSig)).toEqual(taken.map((bar) => bar.timeSig));
      expect([made!.kind, made!.tuning, made!.staves]).toEqual([part.kind, part.tuning, part.staves]);
      // The beats of each voice as they come, whatever overlaps and gaps the score had among them.
      phrase.bars.forEach((bar, index) => {
        const from = part.content[taken[index]!.id] ?? {};
        const voices = made!.content[bar.id]!;
        expect(Object.keys(voices).sort()).toEqual(Object.keys(from).sort());
        for (const [voice, items] of Object.entries(from)) {
          const packed = packedBeats(items, taken[index]!);
          expect(voices[voice]).toEqual(inPlace(voices[voice]!.map(withoutPosition)));
          if (!inTime(items, packed)) {
            // No rests fill the time between these: every note is where it was all the same, to a 64th,
            // but those closer than that to one another.
            const sounding = items.filter(({ notes }) => Object.keys(notes).length > 0);
            const close = (a: BeatJSON, b: BeatJSON) => Math.abs(positionOf(a.at)! - positionOf(b.at)!) < SHORTEST;
            for (const item of sounding) {
              if (sounding.some((other) => other !== item && close(other, item))) continue;
              expect(voices[voice]!.filter((beat) => close(beat, item)).map(({ notes }) => notes)).toContainEqual(item.notes);
            }
            continue;
          }
          expect(voices[voice]!.map(music)).toEqual(packed.map(music));
          expect(packed.filter((beat) => Object.keys(beat.notes).length > 0)).toEqual(items.filter((beat) => Object.keys(beat.notes).length > 0));
        }
      });

      const before = new Set(idsOf(json));
      const after = idsOf(phrase);
      expect(after.filter((id) => before.has(id))).toEqual([]);
      expect(new Set(after).size).toBe(after.length);

      // And back: the score of the phrase is the same fragment again.
      expect(scoreToFragment(phrase)).toEqual(fragment);
    }),
    { numRuns: 40 },
  );
});

test("a range of bars that is not in the score gives no fragment, and only a score of one part and a bar is a phrase", () => {
  const json = fragmentToScore(tab);
  const [first, second] = json.bars;
  expect(fragmentOfBars(json, { partId: "elsewhere", anchorBarId: first!.id, focusBarId: second!.id })).toBeUndefined();
  expect(fragmentOfBars(json, { partId: json.parts[0]!.id, anchorBarId: first!.id, focusBarId: "gone" })).toBeUndefined();
  expect(() => scoreToFragment({ ...json, parts: [] })).toThrow();
  expect(() => scoreToFragment({ ...json, parts: [json.parts[0]!, { ...json.parts[0]!, id: "other" }] })).toThrow();
  expect(() => scoreToFragment({ ...json, bars: [], parts: [{ ...json.parts[0]!, content: {} }] })).toThrow();
});

test("a blank phrase is one empty bar of 4/4 for a part like the one given", () => {
  expect(blankFragment({ kind: "fretted", tuning: [43, 38, 33, 28], staves: [{ clef: "tab" }] })).toEqual({
    kind: "fretted",
    tuning: [43, 38, 33, 28],
    bars: [{ timeSig: { numerator: 4, denominator: 4 }, voices: { "0:0": [] } }],
  });
  expect(blankFragment({ kind: "percussion", tuning: [], staves: [{ clef: "neutral" }] })).toEqual({ kind: "percussion", bars: [{ timeSig: { numerator: 4, denominator: 4 }, voices: { "0:0": [] } }] });
  const blank = blankFragment({ kind: "pitched", tuning: [], staves: [{ clef: "treble" }, { clef: "bass" }] });
  expect(blank).toEqual({ kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }], bars: [{ timeSig: { numerator: 4, denominator: 4 }, voices: { "0:0": [], "1:0": [] } }] });
  expect(barsFragmentSchema.safeParse(blank).success).toBe(true);
});

test("a fragment of more than 1 MB of JSON is refused", () => {
  const beat = { value: 64 as const, dots: 0 as const, notes: { s1: { fret: 12 } }, text: "譜".repeat(64) };
  const withBeats = (count: number): BarsFragment => ({ kind: "fretted", tuning: GUITAR, bars: [{ timeSig: { numerator: 4, denominator: 4 }, voices: { "0:0": Array(count).fill(beat) } }] });
  // The most beats that fit: each takes its own bytes and a comma, but the first.
  const fit = Math.floor((MAX_FRAGMENT_BYTES - jsonBytes(withBeats(0)) + 1) / (jsonBytes(beat) + 1));
  expect(jsonBytes(withBeats(fit))).toBeLessThanOrEqual(MAX_FRAGMENT_BYTES);
  expect(jsonBytes(withBeats(fit + 1))).toBeGreaterThan(MAX_FRAGMENT_BYTES);
  expect(barsFragmentSchema.safeParse(withBeats(fit)).success).toBe(true);
  expect(barsFragmentSchema.safeParse(withBeats(fit + 1)).success).toBe(false);
});
