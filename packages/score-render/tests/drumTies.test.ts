// Ties between drum notes (docs/spec/schema.md, section 8): from a piece to the same one, wherever
// it is among the notes of its beat. alphaTab goes by that place alone.
import * as alphaTab from "@coderline/alphatab";
import { type BeatJSON, SCHEMA_VERSION, type ScoreJSON } from "@studio/score-model";
import { expect, test } from "vitest";

import { projectScore, replaceBars } from "../src/projection";
import { again } from "./roundTrip";

const settings = new alphaTab.Settings();
const half = (at: string, notes: BeatJSON["notes"], more: Partial<BeatJSON> = {}): BeatJSON => ({ at, value: 2, dots: 0, notes, ...more });

function drums(...bars: BeatJSON[][]): ScoreJSON {
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Drums",
    bars: bars.map((_, index) => ({ id: `b${index}`, timeSig: { numerator: 4, denominator: 4 } })),
    parts: [{ id: "d", name: "Drums", kind: "percussion", tuning: [], capo: 0, program: 0, staves: [{ clef: "neutral" }], content: Object.fromEntries(bars.map((beats, index) => [`b${index}`, { "0:0": beats }])) }],
  };
}

/** What each tied note goes on from: its piece, and where. */
const tiesOf = (score: alphaTab.model.Score) =>
  score.tracks[0]!.staves[0]!.bars.flatMap((bar) =>
    bar.voices[0]!.beats.flatMap((beat) =>
      beat.notes.flatMap(({ isTieDestination, percussionArticulation, tieOrigin }) => (isTieDestination ? [[bar.index, percussionArticulation, tieOrigin!.beat.voice.bar.index, tieOrigin!.percussionArticulation]] : [])),
    ),
  );

/** The strikes of a score: when, and which key. */
function struck(json: ScoreJSON): number[][] {
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(projectScore(json, settings).score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  return file.events.filter((event) => event instanceof alphaTab.midi.NoteOnEvent).map((event) => [event.tick, event.noteKey]);
}

const crash = { p49: {} };
/** The crash goes on over the barline, under a kick that is first of the beat, or not there; the snare before it is another piece. */
const over = drums([half("0", { p38: {} }), half("1/2", crash)], [half("0", { p36: {}, p49: { tie: true } }), half("1/2", { p38: {}, p49: { tie: true } })]);

test("a tied drum note goes on from its own piece, in alphaTab's worker too, and is not struck again", () => {
  const { score } = projectScore(over, settings);
  const ties = [
    [1, 49, 0, 49],
    [1, 49, 1, 49],
  ];
  expect(tiesOf(score)).toEqual(ties);
  const { JsonConverter } = alphaTab.model;
  expect(tiesOf(JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), settings))).toEqual(ties);
  expect(struck(over)).toEqual([
    [0, 38],
    [1920, 49],
    [3840, 36],
    [5760, 38],
  ]);
});

test("one that has nothing to go on from is struck", () => {
  expect(struck(drums([half("0", crash), half("1/2", { p38: { tie: true } })]))).toEqual([
    [0, 49],
    [1920, 38],
  ]);
});

test("ties on drums come back from a Guitar Pro 7 file, on the piece they were on", () => {
  const { score, report } = again(over);
  expect(Object.values(score.parts[0]!.content)).toEqual(Object.values(over.parts[0]!.content));
  expect(report).toEqual([]);
});

test("a bar put in place of another keeps the ties over its barlines, and drops the one whose piece is gone", () => {
  const projection = projectScore(over, settings);
  const replace = (json: ScoreJSON, bar: string) => {
    replaceBars(projection, json, [bar], settings);
    expect(tiesOf(projection.score)).toEqual(tiesOf(projectScore(json, settings).score));
    return tiesOf(projection.score).length;
  };
  const [first, second] = ["b0", "b1"].map((bar) => over.parts[0]!.content[bar]!["0:0"]!) as [BeatJSON[], BeatJSON[]];
  expect(replace(drums([half("1/2", { p42: {}, ...crash })], second), "b0")).toBe(2);
  expect(replace(drums([half("1/2", { p42: {} })], second), "b0")).toBe(1);
  expect(replace(drums(first, second), "b0")).toBe(2);
});
