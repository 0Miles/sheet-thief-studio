// Which bar is played at a tick: read from the tick lookup alphaTab builds with the sound of a
// score (docs/spec/playback.md, section 4).
import * as alphaTab from "@coderline/alphatab";
import { addPart, createScore, cursorAt, docToJson, insertBars, setTempo } from "@studio/score-model";
import { expect, test } from "vitest";
import * as Y from "yjs";

import { projectScore } from "../src/projection";
import { barAtTick, millisecondsAtTick, placeAtTick, tickAtMilliseconds, tickAtPlace } from "../src/ticks";

const settings = new alphaTab.Settings();
/** A bar of 4/4, in ticks: 960 to a quarter note. */
const FOUR_FOUR = 4 * 960;

/** The tick lookup of a score of bars of these time signatures (numerators over 4), as alphaTab makes it with the sound. */
function lookupOf(numerators: number[]): alphaTab.midi.MidiTickLookup {
  const doc = new Y.Doc();
  createScore(doc, "Ticks");
  let after: string | null = null;
  for (const numerator of numerators) [after] = insertBars(doc, { after, count: 1, timeSig: { numerator, denominator: 4 } });
  addPart(doc, { name: "Guitar", kind: "fretted" });
  return lookupOfDoc(doc);
}

function lookupOfDoc(doc: Y.Doc): alphaTab.midi.MidiTickLookup {
  const { score } = projectScore(docToJson(doc), settings);
  const generator = new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(new alphaTab.midi.MidiFile()));
  generator.generate();
  return generator.tickLookup;
}

test("each bar of 4/4 starts four quarter notes after the one before", () => {
  const lookup = lookupOf([4, 4, 4, 4, 4, 4, 4, 4]);
  expect([0, 1, 2, 3, 4, 5, 6, 7].map((index) => barAtTick(lookup, index * FOUR_FOUR))).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((index) => ({ index, offset: 0 })));
});

test("the bar played at a tick, and how far into it", () => {
  const lookup = lookupOf([4, 3, 4]);
  expect(barAtTick(lookup, 0)).toEqual({ index: 0, offset: 0 });
  expect(barAtTick(lookup, FOUR_FOUR - 1)).toEqual({ index: 0, offset: FOUR_FOUR - 1 });
  expect(barAtTick(lookup, FOUR_FOUR)).toEqual({ index: 1, offset: 0 });
  expect(barAtTick(lookup, 6720 + 100)).toEqual({ index: 2, offset: 100 });
});

test("past the end, the last bar", () => {
  const lookup = lookupOf([4, 4]);
  expect(barAtTick(lookup, 3 * FOUR_FOUR)).toEqual({ index: 1, offset: 2 * FOUR_FOUR });
});

test("a place is a bar, which time it is played, and how far into it; found again by the same pass, or the last one there is", () => {
  const lookup = lookupOf([4, 4, 4, 4]);
  expect(placeAtTick(lookup, 2 * FOUR_FOUR + 100)).toEqual({ index: 2, pass: 0, offset: 100 });
  expect(tickAtPlace(lookup, { index: 2, pass: 0, offset: 100 })).toBe(2 * FOUR_FOUR + 100);
  // Played fewer times now: its last pass. Shorter now: no further than its end.
  expect(tickAtPlace(lookup, { index: 1, pass: 1, offset: 5000 })).toBe(2 * FOUR_FOUR - 1);
  expect(tickAtPlace(lookup, { index: 9, pass: 0, offset: 0 })).toBeNull();
});

test("the time playback gets to a tick in follows every tempo on the way, and leads back to the tick; neither goes past the end", () => {
  const doc = new Y.Doc();
  createScore(doc, "Tempos");
  const [first, second, third] = insertBars(doc, { after: null, count: 3, timeSig: { numerator: 4, denominator: 4 } });
  const part = addPart(doc, { name: "Guitar", kind: "fretted" });
  setTempo(doc, cursorAt(doc, part, first!)!, 120);
  setTempo(doc, cursorAt(doc, part, second!)!, 60);
  setTempo(doc, cursorAt(doc, part, third!)!, 240);
  const lookup = lookupOfDoc(doc);
  // Four quarter notes at 120 take 2 s, at 60 4 s, at 240 1 s.
  expect([0, 480, FOUR_FOUR, 1.5 * FOUR_FOUR, 2 * FOUR_FOUR, 3 * FOUR_FOUR, 9 * FOUR_FOUR].map((tick) => millisecondsAtTick(lookup, tick))).toEqual([0, 250, 2000, 4000, 6000, 7000, 7000]);
  expect([0, 250, 2000, 4000, 6000, 7000, 99_000, -5].map((time) => tickAtMilliseconds(lookup, time))).toEqual([0, 480, FOUR_FOUR, 1.5 * FOUR_FOUR, 2 * FOUR_FOUR, 3 * FOUR_FOUR, 3 * FOUR_FOUR, 0]);
});

test("no time without bars", () => {
  const lookup = new alphaTab.midi.MidiTickLookup();
  expect([millisecondsAtTick(lookup, 0), tickAtMilliseconds(lookup, 0)]).toEqual([null, null]);
});
