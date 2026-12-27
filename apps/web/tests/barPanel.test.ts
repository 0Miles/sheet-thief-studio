// What the properties panel says of the bars selected (docs/spec/views.md, 3.2).
import type { Cursor, ScoreJSON, Selection } from "@studio/score-model";
import { expect, test } from "vitest";

import { barPanelOf } from "../src/barPanel";

const bar = (id: string, more: object = {}) => ({ id, timeSig: { numerator: 4, denominator: 4 }, ...more });
const SCORE = {
  schemaVersion: 2,
  title: "",
  bars: [bar("b1"), bar("b2", { tempo: 90 }), bar("b3")],
  parts: [{ id: "p1", name: "吉他", kind: "fretted", tuning: [64, 59, 55, 50, 45, 40], capo: 0, program: 25, staves: [{}], content: {} }],
} as unknown as ScoreJSON;
const CURSOR: Cursor = { partId: "p1", barId: "b2", voice: "0:0", at: "0", line: 1 };
const ends = { anchorPartId: "p1", anchorVoice: "0:0", focusPartId: "p1", focusVoice: "0:0" };

test("with nothing selected it is of the cursor's bar, with no cursor of none", () => {
  expect(barPanelOf(SCORE, { cursor: CURSOR, selection: null })).toMatchObject({ bar: 2, tempo: 90, range: null });
  expect(barPanelOf(SCORE, { cursor: null, selection: null })).toBeNull();
});

test("a selection of bars names the first and the last, whichever way it was made", () => {
  const selection: Selection = { kind: "bars", ...ends, anchorBarId: "b3", focusBarId: "b1" };
  expect(barPanelOf(SCORE, { cursor: CURSOR, selection })?.range).toEqual({ first: 1, last: 3 });
});

test("a selection of beats names the bars it reaches over", () => {
  const selection: Selection = { kind: "beats", ...ends, anchorBarId: "b2", anchorAt: "1/4", focusBarId: "b3", focusAt: "0" };
  expect(barPanelOf(SCORE, { cursor: CURSOR, selection })?.range).toEqual({ first: 2, last: 3 });
});
