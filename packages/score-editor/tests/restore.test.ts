// Restoring a version from the session (docs/spec/collab.md, 8.5; docs/spec/commands.md, section
// 8): one undo step, refused while read-only, the cursor kept where the version has its place.
import { SCHEMA_VERSION, type ScoreJSON, setTitle } from "@studio/score-model";
import { expect, test } from "vitest";

import { band, KEYS } from "./band";
import { another, PLATFORMS } from "./support";

test.each(PLATFORMS)("on %s, a restored version is the score, ids and all, until one undo brings back the score before it; redo restores it again", (platform) => {
  const { doc, session, json, type } = band({ platform });
  const version = json();
  setTitle(doc, "改過的");
  type("7");
  const before = json();
  expect(before).not.toEqual(version);

  expect(session.replaceScore(version)).toBe(true);
  expect(json()).toEqual(version);
  type("Ctrl+Z");
  expect(json()).toEqual(before);
  type("Ctrl+Shift+Z");
  expect(json()).toEqual(version);
});

test("the cursor stays where the version has its place, at the time it was; where it has none, it goes to the start of the score", () => {
  const { session, at, type, json, place } = band();
  const version = json();
  session.moveTo(at("1/4", { ...KEYS, bar: 2 }));
  type("4 →");
  expect(place()).toMatch(/^1\/0:0 2:3\/8 /);
  expect(session.replaceScore(version)).toBe(true);
  // The quarter A holds that time in the version.
  expect(place()).toMatch(/^1\/0:0 2:1\/4 /);

  const elsewhere: ScoreJSON = { ...version, bars: [{ id: "only", timeSig: { numerator: 4, denominator: 4 } }], parts: version.parts.slice(0, 1).map((part) => ({ ...part, content: {} })) };
  expect(session.replaceScore(elsewhere)).toBe(true);
  expect(session.cursor).toMatchObject({ partId: version.parts[0]!.id, barId: "only", at: "0" });
});

test("a selection ends with a restore, and typing goes on in input mode", () => {
  const { session, type, json, selected, mode, shown } = band();
  const version = json();
  type("Shift+→");
  session.replaceScore(version);
  expect(selected()).toBeNull();
  type("Home N Shift+4 9");
  expect(session.replaceScore(version)).toBe(true);
  expect(mode()).toBe("input 8");
  type("6");
  // On the string of a note its fret is changed.
  expect(shown()).toMatch(/^s1=6\//);
});

test("read-only, or with a version this code cannot read, nothing is restored", () => {
  const reader = band({ readOnly: true });
  const version = reader.json();
  setTitle(reader.doc, "目前的");
  const now = reader.json();
  expect(reader.session.replaceScore(version)).toBe(false);
  expect(reader.refused.count).toBe(1);
  expect(reader.json()).toEqual(now);

  const writer = band();
  const before = writer.json();
  expect(writer.session.replaceScore({ ...before, schemaVersion: SCHEMA_VERSION + 1 })).toBe(false);
  expect(writer.session.replaceScore({ title: "不是樂譜" })).toBe(false);
  expect(writer.json()).toEqual(before);
  expect(writer.session.canUndo).toBe(false);
});

test("a restore reaches another member's copy as the version", () => {
  const mine = band();
  const version = mine.json();
  mine.type("7");
  const theirs = another(mine);
  mine.session.replaceScore(version);
  theirs.receive();
  expect(theirs.json()).toEqual(version);
});

test("in the Read view of a member who may change the score, a restore is undone and done again by key, and no key, button or click puts a cursor", () => {
  const { doc, session, json, press, type, at } = band({ cursorless: true });
  const version = json();
  setTitle(doc, "改過的");
  const before = json();
  expect(session.cursor).toBeNull();
  expect(session.replaceScore(version)).toBe(true);
  expect(json()).toEqual(version);
  for (const key of ["5", "N", "→", "Delete", "Ctrl+B", "Insert", "Esc"]) expect(press(key), key).toBe(false);
  expect(session.run({ effect: "fret", fret: 5 })).toBe(false);
  expect(session.placeNote(at("0"))).toBe(false);
  type("Ctrl+Z");
  expect(json()).toEqual(before);
  expect(session.cursor).toBeNull();
  type("Ctrl+Y");
  expect(json()).toEqual(version);
  session.moveTo(at("0"));
  session.moveTo(at("0"), { bar: true });
  expect(session.presence()).toEqual({ cursor: null, selection: null });
});
