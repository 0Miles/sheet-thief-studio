// The presence of a member (docs/spec/views.md, section 8): a cursor and a selection name places by
// their part, bar, voice and position (docs/adr/0007), and nothing else passes as one.
import type { Cursor, Selection } from "@studio/score-model";
import { expect, test } from "vitest";

import { presenceCursor, presenceSelection, presenceState } from "../src/index";

const CURSOR: Cursor = { partId: "p1", barId: "b1", voice: "1:0", at: "5/12", line: -2 };
const BEATS: Selection = {
  kind: "beats",
  anchorPartId: "p1",
  anchorVoice: "0:0",
  anchorBarId: "b1",
  anchorAt: "0",
  focusPartId: "p2",
  focusVoice: "1:1",
  focusBarId: "b2",
  focusAt: "3/4",
};
const BARS: Selection = { kind: "bars", anchorPartId: "p1", anchorVoice: "0:0", anchorBarId: "b1", focusPartId: "p1", focusVoice: "1:0", focusBarId: "b3" };

test("a cursor and both kinds of selection pass as they are, what else they hold left out", () => {
  expect(presenceCursor.parse({ ...CURSOR, x: 10 })).toEqual(CURSOR);
  for (const selection of [BEATS, BARS]) expect(presenceSelection.parse({ ...selection, extra: 1 })).toEqual(selection);
  const state = { accountId: "a1", displayName: "安娜", color: "#d73a49", mode: "edit", cursor: CURSOR, selection: BEATS };
  expect(presenceState.parse(state)).toEqual(state);
  expect(presenceState.parse({ ...state, cursor: null, selection: null })).toMatchObject({ cursor: null, selection: null });
});

test.each(["0", "1", "1/4", "1/12", "9/2"])("%s is a position a cursor and a selection may name", (at) => {
  expect(presenceCursor.safeParse({ ...CURSOR, at }).success).toBe(true);
  expect(presenceSelection.safeParse({ ...BEATS, focusAt: at }).success).toBe(true);
});

test.each([null, 0, "", "on", "after", "2/8", "01", "-1/4", "1/0", "1/13", `1${"0".repeat(40)}`])("%j is no position: a place has one name, the one the score has it under", (at) => {
  expect(presenceCursor.safeParse({ ...CURSOR, at }).success).toBe(false);
  for (const end of ["anchorAt", "focusAt"]) expect(presenceSelection.safeParse({ ...BEATS, [end]: at }).success).toBe(false);
});

test("a selection needs both its ends whole, their ids and voices of the shape of a cursor's", () => {
  for (const selection of [BEATS, BARS]) {
    for (const field of Object.keys(selection)) {
      expect(presenceSelection.safeParse({ ...selection, [field]: undefined }).success).toBe(false);
      expect(presenceSelection.safeParse({ ...selection, [field]: "x".repeat(65) }).success).toBe(false);
    }
  }
});
