// The note under the pointer in input mode (docs/spec/views.md, 2.1): its head and the ledger lines
// to it. What it is besides its place is the session's word (`EditorSession.noteOn`).
import type { DrumPieceName } from "@studio/score-model";
import { expect, test } from "vitest";

import { previewOf } from "../src/notePreview";

/** The box of a place: the middle at (100, 50), the lines 10 px apart. */
const BOX = { x: 94, y: 45, width: 12, height: 10 };
const QUARTER = { value: 4 } as const;

test("the head is that of the length on a staff, the fret on a string", () => {
  const head = (value: 1 | 2 | 4 | 16) => previewOf("pitched", 4, { value }, null, BOX, [])?.head;
  expect([head(1), head(2), head(4), head(16)]).toEqual(["whole", "half", "black", "black"]);
  expect(previewOf("fretted", 2, QUARTER, { fret: 12 }, BOX, [])).toEqual({ head: "fret", text: "12", x: 100, y: 50, space: 10, ledgers: [] });
});

test("on drums it is that of the piece; none where there is none", () => {
  const head = (line: number, piece?: DrumPieceName) => previewOf("percussion", line, QUARTER, piece === undefined ? null : { piece }, BOX, [])?.head;
  expect(head(3, "snare")).toBe("black");
  expect(head(3, "sideStick")).toBe("cross");
  expect(head(-1, "hiHatClosed")).toBe("cross");
  expect(head(8)).toBeUndefined();
});

test("past the staff it has the ledger lines up or down to it", () => {
  const ledgers = (line: number) => previewOf("pitched", line, QUARTER, null, BOX, [])?.ledgers;
  expect(ledgers(0)).toEqual([]);
  expect(ledgers(-1)).toEqual([]);
  expect(ledgers(9)).toEqual([]);
  // On the second ledger line above; in the space below the first one under the staff.
  expect(ledgers(-4)).toEqual([60, 50]);
  expect(ledgers(11)).toEqual([45]);
});

test("a note that would reach into a reserved area is not shown, its ledger lines counted", () => {
  const above = [{ x: 0, y: 0, width: 200, height: 44 }];
  expect(previewOf("pitched", 4, QUARTER, null, BOX, above)).not.toBeNull();
  expect(previewOf("pitched", 13, QUARTER, null, BOX, above)).toBeNull();
});
