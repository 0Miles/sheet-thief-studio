// A phrase dropped from the sidebar (docs/spec/phrases.md, section 6; docs/spec/commands.md, 5.7):
// one command of the session, one undo step, refused while read-only; the cursor settles where it
// was, the selection ends.
import { type BarsFragment, COMMON_TIME, docToJson, STANDARD_GUITAR } from "@studio/score-model";
import { expect, test } from "vitest";

import { band } from "./band";
import { member, PLATFORMS } from "./support";

/** A guitar phrase: each bar four quarters on string 1, of the frets given. */
function guitarPhrase(...bars: number[][]): BarsFragment & { kind: "fretted" } {
  return {
    kind: "fretted",
    tuning: [...STANDARD_GUITAR],
    bars: bars.map((frets) => ({ timeSig: { ...COMMON_TIME }, voices: { "0:0": frets.map((fret) => ({ value: 4 as const, dots: 0 as const, notes: { s1: { fret } } })) } })),
  };
}

test.each(PLATFORMS)("on %s, a phrase dropped on a bar of a part replaces its bars from there, and one undo brings them back", (platform) => {
  const { json, session, partIds, barIds, shown, type } = band({ platform });
  const before = json();
  expect(session.drop({ partId: partIds[0]!, barId: barIds[1]! }, guitarPhrase([1, 2, 3, 4], [5, 6, 7, 8]))).toEqual({ barIds: [barIds[1], barIds[2]], hints: [] });
  expect(shown()).toBe("s1=5/2 s1=7/4 _/4 | s1=1/4 s1=2/4 s1=3/4 s1=4/4 | s1=5/4 s1=6/4 s1=7/4 s1=8/4");
  type("Ctrl+Z");
  expect(json()).toEqual(before);
});

test("the cursor settles at the time it was at, in what is there now; a selection ends", () => {
  const { session, partIds, barIds, type, place, selected, mode } = member({ given: "s1=5/2 s1=7/2" });
  type("→ Shift+→");
  type("Shift+←");
  expect(selected()).not.toBeNull();
  session.drop({ partId: partIds[0]!, barId: barIds[0]! }, { ...guitarPhrase([]), bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [{ value: 4, dots: 0, notes: { s1: { fret: 1 } } }, { value: 2, dots: 0, notes: { s3: { fret: 2 } } }] } }] });
  expect(selected()).toBeNull();
  // The half of string 3 holds the third quarter, and its length is that of the next note now.
  expect(place()).toMatch(/^0:1\/4 /);
  expect(mode()).toBe("normal 2");
});

test("a drop on a part of another kind, or past the strings of the part, is refused, telling why, and nothing changes", () => {
  const { json, session, partIds, barIds, type, selected } = band();
  type("Shift+→");
  const before = json();
  expect(session.drop({ partId: partIds[2]!, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4]))).toBe("otherKind");
  const sevenStrings: BarsFragment = { kind: "fretted", tuning: [...STANDARD_GUITAR, 35], bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [{ value: 1, dots: 0, notes: { s7: { fret: 0 } } }] } }] };
  expect(session.drop({ partId: partIds[0]!, barId: barIds[0]! }, sevenStrings)).toBe("tooManyStrings");
  expect(json()).toEqual(before);
  expect(selected()).toBe("0:0 – 0:1/2");
});

test("the hints of a drop come back for the page to tell: another tuning, bars appended", () => {
  const { session, partIds, barIds } = band();
  const dropped = session.drop({ partId: partIds[0]!, barId: barIds[2]! }, { ...guitarPhrase([1, 2, 3, 4], [5, 6, 7, 8]), tuning: [64, 59, 55, 50, 45, 38] });
  expect(dropped).toMatchObject({ hints: ["tuningDiffers", "barsAppended"] });
});

test("read-only, nothing is dropped, and the member is told the first time", () => {
  const { doc, session, partIds, barIds, refused } = band({ readOnly: true });
  const before = docToJson(doc);
  for (let count = 0; count < 2; count++) expect(session.drop({ partId: partIds[0]!, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4]))).toBeNull();
  expect(docToJson(doc)).toEqual(before);
  expect(refused.count).toBe(1);
});

test("a session without a cursor drops nothing", () => {
  const { session, partIds, barIds, shown } = member({ cursorless: true });
  expect(session.drop({ partId: partIds[0]!, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4]))).toBeNull();
  expect(shown()).toBe(" | ");
});
