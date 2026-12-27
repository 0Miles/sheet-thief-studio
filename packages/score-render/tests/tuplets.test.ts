// The tuplets of the score are those drawn, one bracket over each, and those a Guitar Pro 7 file
// reads back (docs/adr/0007): alphaTab tells which beats are together from their lengths alone.
import * as alphaTab from "@coderline/alphatab";
import { barLength, type BeatDuration, type BeatJSON, lengthOf, positionKey, SCHEMA_VERSION, type ScoreJSON, type TimeSignature, type Tuplet, UNITS } from "@studio/score-model";
import { expect, test } from "vitest";

import { projectScore } from "../src/projection";
import { again } from "./roundTrip";

const settings = new alphaTab.Settings();
type Lengths = Pick<BeatDuration, "value" | "dots">[];
const QUARTER = UNITS / 4;

/** Every way to fill a tuplet with beats that take these shares of it. */
function rhythms(shares: number, beats: readonly (readonly [share: number, value: BeatDuration["value"], dots: BeatDuration["dots"]])[]): Lengths[] {
  if (shares === 0) return [[]];
  return beats.filter(([share]) => share <= shares).flatMap(([share, value, dots]) => rhythms(shares - share, beats).map((rest) => [{ value, dots }, ...rest]));
}

/** The beats of a tuplet of so many units from a position on. */
function tupletFrom(from: number, length: number, ratio: Pick<Tuplet, "actual" | "normal">, lengths: Lengths): BeatJSON[] {
  let at = from;
  return lengths.map((each) => {
    const beat = { at: positionKey(at), ...each, tuplet: { ...ratio, start: positionKey(from), end: positionKey(from + length) }, notes: { n60: { spell: "C" } } };
    at += lengthOf(beat);
    return beat;
  });
}

function scoreOf(bars: BeatJSON[][], timeSig: TimeSignature = { numerator: 2, denominator: 4 }): ScoreJSON {
  const ids = bars.map((_, index) => `b${index}`);
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Tuplets",
    bars: ids.map((id) => ({ id, timeSig })),
    parts: [{ id: "p", name: "Keys", kind: "pitched", tuning: [], capo: 0, program: 0, staves: [{ clef: "treble" }], content: Object.fromEntries(bars.map((beats, index) => [ids[index]!, { "0:0": beats }])) }],
  };
}

/** How many beats each bracket of each bar is over. */
const brackets = (score: alphaTab.model.Score) =>
  score.tracks[0]!.staves[0]!.bars.map((bar) => {
    const groups = new Set(bar.voices[0]!.beats.flatMap((beat) => beat.tupletGroup ?? []));
    expect([...groups].every((group) => group.isFull)).toBe(true);
    return [...groups].map((group) => group.beats.length);
  });

/** What alphaTab's worker draws: it finishes a score again, from the copy it is sent. */
const inWorker = (score: alphaTab.model.Score) => alphaTab.model.JsonConverter.jsObjectToScore(alphaTab.model.JsonConverter.scoreToJsObject(score), settings);

test.each([
  ["3:2", { actual: 3, normal: 2 }, rhythms(6, [[1, 16, 0], [2, 8, 0], [3, 8, 1], [4, 4, 0]])],
  ["6:4", { actual: 6, normal: 4 }, rhythms(6, [[1, 16, 0], [2, 8, 0], [3, 8, 1], [4, 4, 0]])],
  ["5:4", { actual: 5, normal: 4 }, rhythms(5, [[1, 16, 0], [2, 8, 0], [3, 8, 1], [4, 4, 0]])],
] as const)("two tuplets of %s side by side have a bracket each, in the worker too, and are read back from a file as they were, whatever their beats", (_, ratio, all) => {
  const pairs = all.flatMap((one) => all.map((other) => [one, other] as const));
  const bars = pairs.map(([one, other]) => [...tupletFrom(0, QUARTER, ratio, one), ...tupletFrom(QUARTER, QUARTER, ratio, other)]);
  const json = scoreOf(bars);
  const { score } = projectScore(json, settings);
  const wanted = pairs.map((pair) => pair.map((lengths) => lengths.length));
  expect(brackets(score)).toEqual(wanted);
  expect(brackets(inWorker(score))).toEqual(wanted);
  // A file holds up to 400 bars.
  for (let from = 0; from < bars.length; from += 400) {
    const { score: back, report } = again(scoreOf(bars.slice(from, from + 400)));
    expect(report).toEqual([]);
    expect(Object.values(back.parts[0]!.content).map((voices) => voices["0:0"])).toEqual(bars.slice(from, from + 400));
  }
}, 60_000);

test("a tuplet of no usual length, as a dot makes one, has one bracket and comes back so, with the notes after it", () => {
  const timeSig: TimeSignature = { numerator: 6, denominator: 8 };
  const long = tupletFrom(0, barLength(timeSig) / 2, { actual: 3, normal: 2 }, Array.from({ length: 3 }, () => ({ value: 8, dots: 1 })));
  const json = scoreOf([[...long, { at: "3/8", value: 8, dots: 0, notes: { n60: { spell: "C" } } }]], timeSig);
  expect(brackets(projectScore(json, settings).score)).toEqual([[3]]);
  expect(Object.values(again(json).score.parts[0]!.content)[0]!["0:0"]).toEqual(json.parts[0]!.content.b0!["0:0"]);
});
