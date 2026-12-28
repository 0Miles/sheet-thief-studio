// The start of a score, as a score of its own (docs/spec/library.md, 2.1).
import fc from "fast-check";
import { expect, test } from "vitest";

import { docToJson, jsonToDoc, type PartJSON, SCHEMA_VERSION, type ScoreJSON, scoreExcerpt, scoreSchema } from "../src/index";
import { score } from "./arbitraries";

const COMMON = { numerator: 4, denominator: 4 } as const;

/** Four bars and three guitars, each part with a note in every bar; the second bar begins a repeat the fourth ends, and its slur goes on over the barline. */
const SONG: ScoreJSON = {
  schemaVersion: SCHEMA_VERSION,
  title: "Demo",
  artist: "Band",
  bars: [
    { id: "b1", timeSig: COMMON, anacrusis: true, tempo: 96 },
    { id: "b2", timeSig: COMMON, repeatStart: true, voltas: [1] },
    { id: "b3", timeSig: COMMON, section: "B" },
    { id: "b4", timeSig: COMMON, repeatEnd: 2 },
  ],
  parts: ["g1", "g2", "g3"].map((id): PartJSON => ({
    id,
    name: id,
    kind: "fretted",
    tuning: [64, 59, 55, 50, 45, 40],
    capo: 0,
    program: 25,
    staves: [{ clef: "tab" }],
    content: Object.fromEntries(["b1", "b2", "b3", "b4"].map((barId) => [barId, { "0:0": [{ at: "0", value: 1, dots: 0, slur: true, notes: { s1: { fret: 3, legato: true } } }] }])),
  })),
};

test("the first bars of the first parts are a score with content for those bars only, everything else as it was", () => {
  const before = JSON.stringify(SONG);
  const excerpt = scoreExcerpt(SONG, { bars: 2, parts: 1 });
  expect(excerpt).toEqual({
    ...SONG,
    bars: SONG.bars.slice(0, 2),
    parts: [{ ...SONG.parts[0], content: { b1: SONG.parts[0]!.content.b1, b2: SONG.parts[0]!.content.b2 } }],
  });
  expect(scoreSchema.safeParse(excerpt).success).toBe(true);
  // The score it is taken from is not touched.
  expect(JSON.stringify(SONG)).toBe(before);
});

test("a score with no more than is asked for is its own start, a bar with no content left without", () => {
  expect(scoreExcerpt(SONG, { bars: 4, parts: 3 })).toEqual(SONG);
  const sparse: ScoreJSON = { ...SONG, parts: [{ ...SONG.parts[0], content: { b3: {} } } as PartJSON] };
  expect(scoreExcerpt(sparse, { bars: 8, parts: 3 })).toEqual(sparse);
  expect(scoreExcerpt(sparse, { bars: 1, parts: 3 }).parts[0]?.content).toEqual({});
  const empty: ScoreJSON = { schemaVersion: SCHEMA_VERSION, title: "", bars: [], parts: [] };
  expect(scoreExcerpt(empty, { bars: 8, parts: 3 })).toEqual(empty);
});

test("the start of any score is a legal score, and reads back the same from a document", () => {
  fc.assert(
    fc.property(score({ maxBars: 5, maxParts: 4 }), fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 4 }), (json, bars, parts) => {
      const excerpt = scoreExcerpt(json, { bars, parts });
      expect(scoreSchema.safeParse(excerpt).success).toBe(true);
      expect(excerpt.bars).toEqual(json.bars.slice(0, bars));
      expect(excerpt.parts.map(({ id }) => id)).toEqual(json.parts.slice(0, parts).map(({ id }) => id));
      expect(docToJson(jsonToDoc(excerpt))).toEqual(excerpt);
    }),
    { numRuns: 40 },
  );
});
