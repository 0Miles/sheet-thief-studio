// The settings of the parts and of the score, run from the panel of the parts and the title bar
// (docs/spec/commands.md, section 7): each one undo step on both platforms, refused while
// read-only, with or without a cursor; a cursor in a part another member deletes goes to the start
// of the score.
import { allParts, addPart, cursorAt, docToJson, MAX_NON_PERCUSSION_PARTS, startOfScore, tuningFor } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { EditorSession } from "../src/index";
import { band, GUITAR, KEYS } from "./band";
import { another, member, PLATFORMS, scoreOf } from "./support";

type Setting = [name: string, run: (session: EditorSession, partIds: string[]) => boolean];

const SETTINGS: Setting[] = [
  ["addPart", (session) => session.addPart("bass5", tuningFor("drop", 5))],
  ["deletePart", (session, [, keys]) => session.deletePart(keys!)],
  ["movePart", (session, [, , drums]) => session.movePart(drums!, null)],
  ["setPartName", (session, [guitar]) => session.setPartName(guitar!, "主奏吉他")],
  ["setTuning", (session, [guitar]) => session.setTuning(guitar!, tuningFor("halfDown", 6))],
  ["setCapo", (session, [guitar]) => session.setCapo(guitar!, 4)],
  ["setProgram", (session, [, keys]) => session.setProgram(keys!, 5)],
  ["setClef", (session, [, keys]) => session.setClef(keys!, 0, "treble-8vb")],
  ["setTitle", (session) => session.setTitle("新的標題")],
  ["setArtist", (session) => session.setArtist("樂團")],
];

describe.each(PLATFORMS)("on %s", (platform) => {
  test.each(SETTINGS)("%s is one undo step, done again with redo", (_, run) => {
    const { json, session, partIds, type } = band({ platform });
    const before = json();
    expect(run(session, partIds)).toBe(true);
    const after = json();
    expect(after).not.toEqual(before);
    type("Ctrl+Z");
    expect(json()).toEqual(before);
    expect(session.canUndo).toBe(false);
    type("Ctrl+Shift+Z");
    expect(json()).toEqual(after);
  });
});

test.each(SETTINGS)("%s is refused while read-only, the member told once", (_, run) => {
  const { json, session, partIds, refused } = band({ readOnly: true });
  const before = json();
  expect(run(session, partIds)).toBe(false);
  expect(run(session, partIds)).toBe(false);
  expect(json()).toEqual(before);
  expect(refused.count).toBe(1);
});

test("the settings need no cursor, and a selection ends after them, but not after one out of range", () => {
  const { session, json } = band({ cursor: null });
  expect(session.cursor).toBeNull();
  expect(session.setTitle("沒有游標")).toBe(true);
  expect(session.addPart("drums")).toBe(true);
  expect(json().title).toBe("沒有游標");
  expect(session.cursor).toBeNull();

  const typing = band();
  typing.type("Shift+→");
  expect(typing.session.setCapo(typing.partIds[0]!, 25)).toBe(false);
  expect(typing.selected()).not.toBeNull();
  expect(typing.session.setCapo(typing.partIds[0]!, 2)).toBe(true);
  expect(typing.selected()).toBeNull();
});

test("a setting changed in input mode leaves typing where it was", () => {
  const { session, type, mode, shown, partIds } = member({ parts: ["pitched"] });
  type("N 4 C");
  session.setPartName(partIds[0]!, "主唱");
  expect(mode()).toBe("input 8");
  type("D");
  expect(shown()).toBe("C5/8 D5/8 _/4 _/2 | ");
});

test("a part past the limits, and the last part deleted, are refused, and the member is told why", () => {
  const { session, partIds, hints, json } = member({ bars: 1 });
  expect(session.deletePart(partIds[0]!)).toBe(false);
  expect(hints).toEqual(["lastPart"]);
  for (let count = 1; count < MAX_NON_PERCUSSION_PARTS; count++) expect(session.addPart("guitar6")).toBe(true);
  expect(session.addPart("vocals")).toBe(false);
  expect(hints).toEqual(["lastPart", "tooManyParts"]);
  expect(json().parts).toHaveLength(MAX_NON_PERCUSSION_PARTS);
  expect(json().parts.map((part) => part.name).slice(1, 3)).toEqual(["吉他 1", "吉他 2"]);
  // A value out of range is no refusal to tell of.
  expect(session.setCapo(partIds[0]!, 99)).toBe(false);
  expect(hints).toHaveLength(2);
});

test("deleting the part one's cursor is in takes the cursor to the start of the score; undo brings the part back, the cursor staying", () => {
  const { session, partIds, at, place, json, type } = band();
  session.moveTo(at("0", { ...GUITAR, bar: 2 }));
  expect(session.deletePart(partIds[0]!)).toBe(true);
  expect(session.cursor).toMatchObject({ partId: partIds[1], at: "0" });
  type("Ctrl+Z");
  expect(json().parts.map((part) => part.id)).toEqual(partIds);
  expect(place()).toMatch(/^1\/0:0 0:0 /);
});

test("another member deleting the part the cursor is in: the cursor goes to the start of the score, on the line it had there", () => {
  const mine = band();
  const { session, at, type, partIds, doc } = mine;
  // The keyboard's line, as the member left it; in input mode the line is kept, no note needed there.
  session.moveTo(at("0", { ...KEYS, line: 6 }));
  session.moveTo(at("0", { ...GUITAR, bar: 1 }));
  type("N");
  const theirs = another(mine);
  allParts(theirs.doc).delete(partIds[0]!);
  theirs.send();
  expect(session.cursor).toEqual(startOfScore(doc, new Map([[partIds[1]!, 6]])));
  expect(session.cursor).toMatchObject({ partId: partIds[1], line: 6 });
});

test("two members deleting the same part at once, one with the cursor in it: both end with the same score, the cursor at the start of the score", () => {
  const mine = band();
  mine.session.moveTo(mine.at("0", { ...KEYS, bar: 2 }));
  const theirs = another(mine);
  expect(theirs.session.deletePart(mine.partIds[1]!)).toBe(true);
  expect(mine.session.deletePart(mine.partIds[1]!)).toBe(true);
  theirs.sync();
  expect(mine.json().parts.map((part) => part.id)).toEqual([mine.partIds[0], mine.partIds[2]]);
  expect(theirs.json()).toEqual(mine.json());
  expect(mine.place()).toBe("0:0 @1");
});

/** Two members in a score of two parts, each in one of them, and each deleting the other's: no parts are left. */
function noPartsLeft() {
  const mine = member({ parts: ["fretted", "percussion"], line: 3 });
  const theirs = another(mine);
  // On an empty bar there is no note to go to: the line stays.
  theirs.session.moveTo(theirs.at("0", { part: 1, bar: 1, line: 7 }));
  expect(mine.session.deletePart(mine.partIds[1]!)).toBe(true);
  expect(theirs.session.deletePart(mine.partIds[0]!)).toBe(true);
  theirs.sync();
  expect(mine.json().parts).toEqual([]);
  expect(theirs.json()).toEqual(mine.json());
  expect([mine.session.cursor, theirs.session.cursor]).toEqual([null, null]);
  return { mine, theirs };
}

test("two members each deleting one of the last two parts leave a score of no parts: no cursor is left, and a part added brings both cursors back to the start", () => {
  const { mine, theirs } = noPartsLeft();
  // The panel's +part needs no cursor.
  expect(mine.session.addPart("drums")).toBe(true);
  const [drums] = mine.json().parts;
  expect(drums).toMatchObject({ name: "鼓 1", kind: "percussion" });
  expect(mine.session.cursor).toEqual(cursorAt(mine.doc, drums!.id, mine.barIds[0]!));
  theirs.sync();
  expect(theirs.session.cursor).toEqual(cursorAt(theirs.doc, drums!.id, mine.barIds[0]!));
});

test("undo then brings one's part back, and the cursor with it, for both", () => {
  const { mine, theirs } = noPartsLeft();
  mine.type("Ctrl+Z");
  expect(mine.json().parts.map((part) => part.id)).toEqual([mine.partIds[1]]);
  // On the line this member had there last: none, so where a part of drums starts.
  expect(mine.session.cursor).toEqual(cursorAt(mine.doc, mine.partIds[1]!, mine.barIds[0]!));
  theirs.sync();
  // The other member was last in the drums, on line 7.
  expect(theirs.session.cursor).toEqual(cursorAt(theirs.doc, mine.partIds[1]!, mine.barIds[0]!, 7));
});

test("a session opened on a score of no parts has no cursor until a part comes, its own or another member's", () => {
  const mine = member({ score: scoreOf({ parts: [], bars: 1 }), cursor: null });
  expect(mine.press("5")).toBe(false);
  const theirs = another(mine, { cursor: null });
  const partId = addPart(theirs.doc, { name: "吉他 1", kind: "fretted" });
  theirs.send();
  expect(mine.session.cursor).toEqual(cursorAt(mine.doc, partId, mine.barIds[0]!));
  mine.type("5");
  expect(mine.shown()).toBe("s1=5/4 _/4 _/2");
  expect(docToJson(mine.doc).parts).toHaveLength(1);
});
