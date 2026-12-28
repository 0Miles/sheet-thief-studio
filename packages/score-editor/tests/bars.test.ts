// The structural keys and the commands of the toolbar and the panel of the cursor's bar
// (docs/spec/commands.md, section 6; docs/spec/keymap.md, section 2): bars inserted, appended
// and deleted for every part, time signatures, tempo and the marks of bars, each one undo step.
import { barsOf, cursorAt, deleteBarsAt, docToJson, insertBars, ordered } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { KeyPlatform } from "../src/index";
import { band, GUITAR, KEYS } from "./band";
import { another, member, PLATFORMS, scoreOf, undoEach } from "./support";

/** The band, and its bars as their index among those it had at first (-1 for a new one). */
function score(platform: KeyPlatform = "other") {
  const mine = band({ platform });
  return { ...mine, bars: () => mine.json().bars.map((bar) => mine.barIds.indexOf(bar.id)) };
}

describe.each(PLATFORMS)("on %s", (platform) => {
  test("Insert puts an empty bar before the cursor's, in every part, and the cursor there, one undo step", () => {
    const { json, session, type, at, bars, place, barIds } = score(platform);
    session.moveTo(at("0", { bar: 1 }));
    type("Insert");
    expect(bars()).toEqual([0, -1, 1, 2]);
    const added = json().bars[1]!.id;
    expect(place()).toBe("1:0 @1");
    for (const part of json().parts) expect(part.content[added]).toBeDefined();
    undoEach(session, bars, [barIds.map((_, index) => index)]);
  });

  test("Ctrl+B puts one after the last, wherever the cursor is, and the cursor in it", () => {
    const { type, bars, place } = score(platform);
    type("Ctrl+B");
    expect(bars()).toEqual([0, 1, 2, -1]);
    expect(place()).toBe("3:0 @1");
  });

  test.each(["Ctrl+Delete", "Ctrl+Backspace"])("%s deletes the cursor's bar from every part, one undo step that brings it back with what it held", (key) => {
    const { json, type, place, bars, shown } = score(platform);
    const before = json();
    type(key);
    expect(bars()).toEqual([1, 2]);
    expect(shown(KEYS)).toBe(" | G5/4 A5/4 _/2");
    // The first place of the bar after.
    expect(place()).toBe("0:0 @1");
    type("Ctrl+Z");
    expect(json()).toEqual(before);
  });

  test("it deletes the bars selected, those a stretch of beats reaches into as well, and the selection ends", () => {
    const { type, bars, selected } = score(platform);
    type("Ctrl+Shift+→ Ctrl+Delete");
    expect(bars()).toEqual([2]);
    expect(selected()).toBeNull();
    const beats = score(platform);
    beats.type("End Shift+→ Ctrl+Delete");
    expect(beats.bars()).toEqual([2]);
  });

  test("the last bar is never deleted: the member is told so, and the selection stays", () => {
    const { type, bars, hints, selected } = score(platform);
    type("Ctrl+Shift+→ Ctrl+Shift+→ Ctrl+Delete");
    expect(bars()).toEqual([0, 1, 2]);
    expect(hints).toEqual(["lastBar"]);
    expect(selected()).toBe("bars 0 – 2");
  });
});

test("in input mode a bar inserted, appended or deleted leaves typing on, at the start of the bar the cursor goes to", () => {
  const { type, mode, place, shown } = member({ parts: ["pitched"], given: "C5/2 D5/2" });
  type("N 4 Insert E");
  expect(mode()).toBe("input 8");
  expect(shown()).toBe("E5/8 _/8 _/4 _/2 | C5/2 D5/2 | ");
  type("Ctrl+B");
  expect(place()).toMatch(/^3:0 /);
  type("Ctrl+Delete F");
  expect(mode()).toBe("input 8");
  expect(shown()).toBe("E5/8 _/8 _/4 _/2 | C5/2 D5/2 | F5/8 _/8 _/4 _/2");
});

test("on a Mac, Ctrl+Delete and Insert are no keys; on Windows and Linux, Shift+I and the Mac's Cmd are none", () => {
  const mac = score("mac");
  for (const key of [{ code: "Insert" }, { code: "Insert", ctrlKey: true }, { code: "Delete", ctrlKey: true }, { code: "KeyB", ctrlKey: true }]) expect(mac.session.press(key)).toBe(false);
  expect(mac.bars()).toEqual([0, 1, 2]);
  const other = score();
  for (const key of [{ code: "KeyI", shiftKey: true }, { code: "Backspace", metaKey: true }, { code: "Delete", metaKey: true }, { code: "KeyB", metaKey: true }]) expect(other.session.press(key)).toBe(false);
  expect(other.bars()).toEqual([0, 1, 2]);
});

test("the toolbar's buttons insert, append and delete bars as the keys do, each one undo step", () => {
  const { session, bars, json, barIds } = score();
  expect(session.insertBar("before")).toBe(true);
  expect(bars()).toEqual([-1, 0, 1, 2]);
  expect(session.insertBar("after")).toBe(true);
  expect(bars()).toEqual([-1, -1, 0, 1, 2]);
  expect(session.appendBar()).toBe(true);
  expect(bars()).toEqual([-1, -1, 0, 1, 2, -1]);
  expect(session.cursor!.barId).toBe(json().bars.at(-1)!.id);
  expect(session.deleteBars()).toBe(true);
  expect(session.cursor!.barId).toBe(barIds[2]);
  undoEach(session, bars, [
    [-1, -1, 0, 1, 2, -1],
    [-1, -1, 0, 1, 2],
    [-1, 0, 1, 2],
    [0, 1, 2],
  ]);
});

test("the panel sets the time signature of the bars selected, which stay so, and the tempo of the cursor's bar, each one undo step", () => {
  const { json, session, type, selected } = score();
  const read = () => json().bars.map(({ timeSig, tempo }) => `${timeSig.numerator}/${timeSig.denominator} ${tempo ?? "-"}`);
  type("Ctrl+Shift+→");
  expect(session.setTimeSig({ numerator: 3, denominator: 4 })).toBe(true);
  // As many as their music needs.
  expect(read()).toEqual(["3/4 -", "3/4 -", "3/4 -", "4/4 -"]);
  expect(selected()).toBe("bars 0 – 2");
  expect(session.setTempo(96)).toBe(true);
  expect(read()).toEqual(["3/4 -", "3/4 96", "3/4 -", "4/4 -"]);
  expect(session.setTempo(1000)).toBe(false);
  expect(session.setTimeSig({ numerator: 3, denominator: 5 } as never)).toBe(false);
  undoEach(session, read, [
    ["3/4 -", "3/4 -", "3/4 -", "4/4 -"],
    ["4/4 -", "4/4 -", "4/4 -"],
  ]);
});

test("another time signature takes no note away, and the cursor goes along with its own", () => {
  const { session, type, place, shown } = member({ given: "s1=1/4 s1=2/4 s1=3/4 s1=4/4" });
  type("End");
  session.setTimeSig({ numerator: 2, denominator: 4 });
  expect(shown()).toBe("s1=1/4 s1=2/4 | s1=3/4 s1=4/4 |  | ");
  expect(place()).toBe("1:1/4 @1");
  type("Ctrl+Z");
  expect(place()).toBe("0:3/4 @1");
});

test("the panel sets the key, the section, a repeat and voltas over the bars selected, which stay so, and the pickup of the first bar, each one undo step", () => {
  const { json, session, type, at, selected } = score();
  const marks = () => json().bars.map(({ keySig, section, repeatStart, repeatEnd, voltas, anacrusis }) => ({ keySig, section, repeatStart, repeatEnd, voltas, anacrusis }));
  // From the second bar back to the first: the cursor on the first.
  session.moveTo(at("0", { bar: 1 }));
  type("Ctrl+Shift+←");
  expect(session.setKeySig({ fifths: -2, mode: "major" })).toBe(true);
  expect(session.setSection("前奏")).toBe(true);
  expect(session.setRepeat({ times: 3 })).toBe(true);
  expect(session.setVoltas([2])).toBe(true);
  expect(session.toggleAnacrusis()).toBe(true);
  expect(selected()).toBe("bars 1 – 0");
  expect(marks()).toEqual([{ keySig: { fifths: -2, mode: "major" }, section: "前奏", repeatStart: true, voltas: [2], anacrusis: true }, { repeatEnd: 3, voltas: [2] }, {}]);
  // Out of range, or not on the first bar: refused, nothing written.
  expect(session.setKeySig({ fifths: 9, mode: "major" })).toBe(false);
  expect(session.setSection("")).toBe(false);
  expect(session.setRepeat({ times: 40 })).toBe(false);
  expect(session.setVoltas([0])).toBe(false);
  session.moveTo(at("0", { bar: 1 }));
  expect(session.toggleAnacrusis()).toBe(false);
  for (let step = 0; step < 5; step++) type("Ctrl+Z");
  expect(marks()).toEqual([{}, {}, {}]);
  expect(session.canUndo).toBe(false);
});

test("a change of the panel between two digits ends the wait for the second", () => {
  const { session, type, shown } = member({ given: "s1=5/4" });
  type("1");
  session.setTempo(100);
  type("~2");
  expect(shown()).toBe("s1=2/4 _/4 _/2 | ");
});

test("a bar past 1000 is refused, and the member is told so", () => {
  const { session, hints, type, doc, json } = score();
  insertBars(doc, { after: null, count: 997 });
  expect(json().bars).toHaveLength(1000);
  expect(session.insertBar("after")).toBe(false);
  type("Insert Ctrl+B");
  expect(hints).toEqual(["tooManyBars", "tooManyBars", "tooManyBars"]);
  expect(json().bars).toHaveLength(1000);
});

test("read-only, the structural keys and commands are refused, and the member is told once", () => {
  const { session, type, json, refused } = band({ readOnly: true });
  const before = json();
  type("Insert Ctrl+B Ctrl+Delete");
  const refusals = [
    session.insertBar("after"),
    session.appendBar(),
    session.deleteBars(),
    session.setTimeSig({ numerator: 3, denominator: 4 }),
    session.setTempo(90),
    session.setKeySig({ fifths: 2, mode: "major" }),
    session.setSection("A"),
    session.setRepeat({ times: 2 }),
    session.setVoltas([1]),
    session.toggleAnacrusis(),
  ];
  expect(refusals.every((done) => !done)).toBe(true);
  expect(json()).toEqual(before);
  expect(refused.count).toBe(1);
});

describe("the bar of the cursor gone", () => {
  test("deleted by another member, the cursor goes to the start of the score, on the line it had in that part; in normal mode on the note there", () => {
    for (const [mode, line] of [
      ["N", 4],
      ["", 1],
    ] as const) {
      const mine = band();
      mine.session.moveTo(mine.at("0", { ...GUITAR, bar: 2, line: 4 }));
      if (mode) mine.type(mode);
      const theirs = another(mine);
      deleteBarsAt(theirs.doc, theirs.at("0", { bar: 2 }), null);
      theirs.send();
      expect(barsOf(mine.doc).has(mine.barIds[2]!)).toBe(false);
      expect(mine.place()).toBe(`0:0 @${line}`);
    }
  });

  test("taken back by undo, the bar inserted: the cursor goes to the start of the score in normal mode, and back to where it was typed in input mode", () => {
    for (const [mode, there] of [
      ["", "0:0 @1"],
      ["N", "1:0 @1"],
    ] as const) {
      const { type, place } = band();
      type(`Ctrl+→ ${mode} Insert`.replace("  ", " "));
      expect(place()).toBe("1:0 @1");
      type("Ctrl+Z");
      expect(place()).toBe(there);
    }
  });
});

/** Two bars, this member deleting the first while another deletes the second: no bars are left. */
function noBarsLeft(platform: KeyPlatform = "other") {
  const mine = member({ platform, line: 6 });
  const theirs = another(mine);
  mine.type("Ctrl+Delete");
  deleteBarsAt(theirs.doc, theirs.at("0", { bar: 1 }), null);
  theirs.send();
  expect(ordered(barsOf(mine.doc))).toEqual([]);
  expect(mine.session.cursor).toBeNull();
  return { mine, theirs };
}

describe("a score two members left with no bars", () => {
  test.each(PLATFORMS)("on %s, is brought back by undo, though the cursor is gone; any key but undo, redo and Ctrl+B is left alone", (platform) => {
    const { mine } = noBarsLeft(platform);
    const { doc, session, press, type, partIds, barIds } = mine;
    for (const key of ["5", "N", "Insert", "→", "Delete", "Ctrl+Delete", "Esc"]) expect(press(key), key).toBe(false);
    type("Ctrl+Z");
    expect(ordered(barsOf(doc))).toEqual([barIds[0]]);
    // On the line the member had in that part.
    expect(session.cursor).toEqual(cursorAt(doc, partIds[0]!, barIds[0]!, 6));
  });

  test("gets its first bar from +bar or Ctrl+B, the cursor in it, and typing goes on", () => {
    for (const byKey of [true, false]) {
      const { mine } = noBarsLeft();
      const { doc, session, type, shown } = mine;
      if (byKey) type("Ctrl+B");
      else expect(session.appendBar()).toBe(true);
      const [bar] = ordered(barsOf(doc));
      expect(session.cursor).toMatchObject({ barId: bar, at: "0", line: 6 });
      type("7");
      expect(shown()).toBe("s6=7/4 _/4 _/2");
      // One undo step each: the fret, then the bar.
      type("Ctrl+Z Ctrl+Z");
      expect(ordered(barsOf(doc))).toEqual([]);
      expect(session.cursor).toBeNull();
    }
  });

  test("has a cursor at its start again when another member adds a bar", () => {
    const { mine, theirs } = noBarsLeft();
    const [bar] = insertBars(theirs.doc, { after: null, count: 1 });
    theirs.send();
    expect(mine.session.cursor).toEqual(cursorAt(mine.doc, mine.partIds[0]!, bar!, 6));
  });
});

test("a session on a score of no bars has no cursor until one comes", () => {
  const empty = scoreOf({ bars: 0 });
  const { session, type, place, doc } = member({ score: empty, cursor: null });
  expect(session.cursor).toBeNull();
  type("Ctrl+B");
  expect(place()).toBe("0:0 @1");
  expect(docToJson(doc).bars).toHaveLength(1);
});
