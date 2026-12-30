// Undo and redo (docs/spec/commands.md, section 8): every combination of each platform, every
// command one undo step, the title of the score among them, where typing is after each, and only
// what this member did.
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { deleteBarsAt, LOCAL, setFret, setTitle, voiceIn, writeBeat } from "@studio/score-model";
import { describe, expect, test, vi } from "vitest";

import type { EditorAction, EditorSession, HistoryState } from "../src/index";
import { band, GUITAR, KEYS } from "./band";
import { another, type Instrument, member, type MemberOptions, PLATFORMS, undoEach } from "./support";

const UNDO = {
  other: [{ code: "KeyZ", ctrlKey: true }],
  mac: [{ code: "KeyZ", metaKey: true }],
} as const;
const REDO = {
  other: [
    { code: "KeyY", ctrlKey: true },
    { code: "KeyZ", ctrlKey: true, shiftKey: true },
  ],
  mac: [{ code: "KeyZ", metaKey: true, shiftKey: true }],
} as const;

test.each(PLATFORMS)("on %s, each combination of undo and of redo takes back and does again the member's last command", (platform) => {
  for (const undoKey of UNDO[platform]) {
    for (const redoKey of REDO[platform]) {
      const { session, type, shown } = member({ platform, given: "s1=5/4" });
      type("Delete");
      expect(session.press(undoKey)).toBe(true);
      expect(shown()).toBe("s1=5/4 _/4 _/2 | ");
      expect(session.press(redoKey)).toBe(true);
      expect(shown()).toBe("r/4 _/4 _/2 | ");
    }
  }
});

test.each([
  ["mac", [{ code: "KeyZ", ctrlKey: true }, { code: "KeyY", metaKey: true }, { code: "KeyY", ctrlKey: true }, { code: "KeyZ", ctrlKey: true, shiftKey: true }]],
  ["other", [{ code: "KeyZ", metaKey: true }, { code: "KeyZ", ctrlKey: true, altKey: true }, { code: "KeyY", ctrlKey: true, shiftKey: true }, { code: "KeyZ", metaKey: true, shiftKey: true }]],
] as const)("on %s, the other platform's undo and redo, and the combinations with one more modifier, do nothing", (platform, keys) => {
  const { session, type, shown } = member({ platform, given: "s1=5/4" });
  type("Delete");
  for (const key of keys) expect(session.press(key)).toBe(false);
  expect(shown()).toBe("r/4 _/4 _/2 | ");
  // Undone, there is nothing a stray redo could do again.
  type("Ctrl+Z");
  for (const key of keys) expect(session.press(key)).toBe(false);
  expect(shown()).toBe("s1=5/4 _/4 _/2 | ");
});

/** Every action that changes the score, and what it is done on. */
const ACTIONS: [Instrument, given: string, EditorAction[]][] = [
  [
    "pitched",
    "C5/4 C5/4 E5/2",
    [
      { effect: "pitch", letter: "G", chord: false },
      { effect: "pitch", letter: "G", chord: true },
      { effect: "interval", interval: 3 },
      { effect: "accidental", accidental: "sharp" },
      ...(["rest", "shorter", "longer", "shorterDotted", "longerDotted", "repeat", "delete", "up", "down", "octaveUp", "octaveDown", "stepUp", "stepDown", "nextDynamic", "fermata", "slur", "accent", "staccato"] as const).map((effect) => ({ effect })),
      { effect: "duration", value: 8 },
      { effect: "dots", dots: 1 },
      { effect: "dots", dots: 2 },
      { effect: "tuplet", actual: 3 },
      { effect: "articulation", articulation: "tenuto" },
      { effect: "dynamic", dynamic: "ff" },
      { effect: "hairpin", hairpin: "crescendo" },
      { effect: "grace", grace: "acciaccatura" },
      ...(["insertBarBefore", "insertBarAfter", "appendBar", "deleteBars"] as const).map((effect) => ({ effect })),
    ],
  ],
  [
    "fretted",
    "s2=5/4 s2=7/4 s2=7/2",
    [
      { effect: "fretDigit", digit: 3 },
      { effect: "fret", fret: 24 },
      ...(["tie", "stringUp", "stringDown", "dead", "ghost", "vibrato", "palmMute", "letRing", "tap", "legato", "slideOut", "slideIn", "bend", "harmonic", "stroke", "slapPop"] as const).map((effect) => ({ effect })),
      { effect: "setSlideOut", slide: "shift" },
      { effect: "setSlideIn", slide: "inBelow" },
      { effect: "setHarmonic", harmonic: "natural" },
      { effect: "setBend", bend: { type: "bend", semitones: 1 } },
      { effect: "setStroke", stroke: "down" },
      { effect: "setSlapPop", slapPop: "pop" },
    ],
  ],
  [
    "percussion",
    "kick/4 snare/4 kick/2",
    [
      { effect: "drum", piece: "crash", chord: false },
      { effect: "drum", piece: "crash", chord: true },
      { effect: "ghost" },
      { effect: "accent" },
    ],
  ],
];

describe.each(ACTIONS)("on a part of kind %s", (instrument, given, actions) => {
  test.each(actions)("%o is one undo step, on a note, and over a selection", (action) => {
    for (const before of ["→", "Home Shift+→"]) {
      const { type, session, json } = member({ parts: [instrument], given });
      type(before);
      const was = json();
      expect(session.run(action)).toBe(true);
      expect(json()).not.toEqual(was);
      undoEach(session, json, [was]);
    }
  });
});

test.each([
  ["setText", (session: EditorSession) => session.setText(session.cursor!, "rit.")],
  ["setChord", (session: EditorSession) => session.setChord(session.cursor!, { name: "Am7", diagram: { frets: [0, 1, 0, 2, 0, -1], firstFret: 1 } })],
  ["nameChord", (session: EditorSession) => session.nameChord(session.cursor!, "Am7")],
  ["setLyric", (session: EditorSession) => session.setLyric(session.cursor!, "la", "lyric2")],
  ["spreadLyrics", (session: EditorSession) => session.spreadLyrics(session.cursor!, "la la la", "lyric3") !== null],
  ["setTimeSig", (session: EditorSession) => session.setTimeSig({ numerator: 7, denominator: 8 })],
  ["setTempo", (session: EditorSession) => session.setTempo(72)],
  ["setTitle", (session: EditorSession) => session.setTitle("新的標題")],
  ["placeNote", (session: EditorSession) => session.run({ effect: "input" }) && session.placeNote(session.cursor!)],
] as const)("%s is one undo step", (_, run) => {
  const { session, json } = band();
  const was = json();
  expect(run(session)).toBe(true);
  undoEach(session, json, [was]);
});

test("an action that changes nothing makes no step: a mark already so, a note at the end of the range, a refusal", () => {
  const { session, type, shown } = member({ given: "s1=0/4" });
  type("↓");
  session.run({ effect: "setStroke", stroke: null });
  session.run({ effect: "dynamic", dynamic: null });
  session.run({ effect: "removeTuplet" });
  type("Ctrl+4 Ctrl+↑");
  expect(shown()).toBe("s1=0/4 _/4 _/2 | ");
  expect(session.canUndo).toBe(false);
});

describe("where typing is after undo and redo", () => {
  test("in input mode, back where the step was typed, and on after it again, Shift adding to the beat before", () => {
    const { type, place, shown, mode } = member({ parts: ["pitched"] });
    type("N C D 4 Home Ctrl+→");
    expect(place()).toMatch(/^1:0 /);
    type("Ctrl+Z");
    // The D was typed on the second quarter, with the cursor on the line of the C.
    expect(place()).toBe("0:1/4 @3");
    // What the next note lasts is no part of the step.
    expect(mode()).toBe("input 8");
    type("Shift+E");
    expect(shown()).toBe("C5+E5/4 _/4 _/2 | ");
    type("Ctrl+Z Ctrl+Z");
    expect(place()).toBe("0:0 @4");
    type("Ctrl+Y");
    expect(place()).toBe("0:1/4 @3");
    expect(shown()).toBe("C5/4 _/4 _/2 | ");
  });

  test("in normal mode the cursor stays on what is selected, on a note there; a selection ends", () => {
    const { type, place, selected } = member({ given: "s1=5/4 s1=6/4 s1=7/4" });
    type("9 → → Shift+← Ctrl+Z");
    expect(place()).toBe("0:1/4 @1");
    expect(selected()).toBeNull();
    type("Shift+→ Ctrl+Y");
    expect(place()).toBe("0:1/2 @1");
    expect(selected()).toBeNull();
  });

  test("in normal mode the note a step moved stays the one selected, wherever in its chord it was", () => {
    // Moved past the other note of the chord, which is the nearer one to where it went.
    const staff = member({ parts: ["pitched"], given: "C5+E5/4", line: 3 });
    staff.type("Ctrl+↑");
    const above = staff.place();
    staff.type("Ctrl+Z");
    expect(staff.shown()).toBe("C5+E5/4 _/4 _/2 | ");
    expect(staff.place()).toBe("0:0 @3");
    staff.type("Ctrl+Y");
    expect(staff.place()).toBe(above);
    staff.type("Ctrl+Z ↑");
    expect(staff.shown().split("/")[0]!.split("+").sort()).toEqual(["C#5", "E5"]);

    const twice = member({ parts: ["pitched"], given: "C5+E5/4", line: 3 });
    twice.type("Ctrl+↑ Ctrl+↑ Ctrl+Z Ctrl+Z");
    expect(twice.place()).toBe("0:0 @3");
    const every = member({ parts: ["pitched"], given: "C5+E5/4 D5/4", line: 3 });
    every.type("→ Shift+← Ctrl+↑ Ctrl+Z");
    expect(every.shown()).toBe("C5+E5/4 D5/4 _/2 | ");
    expect(every.selected()).toBeNull();

    const tab = member({ given: "s1=5+s3=9/4", line: 3 });
    tab.type("Ctrl+↑");
    expect(tab.place()).toBe("0:0 @2");
    tab.type("Ctrl+Z ↑");
    expect(tab.place()).toBe("0:0 @3");
    expect(tab.shown().split("/")[0]!.split("+").sort()).toEqual(["s1=5", "s3=10"]);
  });

  test("in normal mode a note taken out of its chord is selected again once it is back; one the member went to since stays selected", () => {
    const { type, place } = member({ given: "s1=5+s3=9+s4=9/4", line: 3 });
    type("Delete");
    expect(place()).toBe("0:0 @4");
    type("Ctrl+Z");
    expect(place()).toBe("0:0 @3");
    type("Delete Alt+↑ Ctrl+Z");
    expect(place()).toBe("0:0 @1");
  });

  test("a note moved in input mode is the one selected after Esc and undo", () => {
    const { type, place, shown } = member({ parts: ["pitched"] });
    type("N C Shift+E Alt+↓ Ctrl+↑ Esc Ctrl+Z");
    expect(shown()).toBe("C5+E5/4 _/4 _/2 | ");
    expect(place()).toBe("0:0 @3");
  });

  test("in input mode a step not typed in it leaves the cursor where the next note goes", () => {
    const { type, place } = member({ parts: ["pitched"], given: "C5/4" });
    type("↑ Ctrl+→ N");
    const there = place();
    expect(there).toMatch(/^1:0 /);
    type("Ctrl+Z");
    expect(place()).toBe(there);
  });

  test("the bar a step was typed in gone meanwhile, at the start of the score", () => {
    const mine = member({ parts: ["pitched"], bars: 3 });
    mine.type("Ctrl+→ N");
    mine.session.setPartName(mine.partIds[0]!, "主唱");
    mine.type("Ctrl+→");
    const theirs = another(mine);
    deleteBarsAt(theirs.doc, theirs.at("0", { bar: 1 }), null);
    theirs.send();
    expect(mine.place()).toMatch(/^1:0 /);
    mine.type("Ctrl+Z");
    expect(mine.json().parts[0]!.name).toBe("pitched");
    expect(mine.place()).toMatch(/^0:0 /);
  });
});

test("the member is told when there comes or ceases to be something to undo or redo, and only then", () => {
  const { session, type } = member({ given: "s1=5/4" });
  const told: HistoryState[] = [];
  session.onHistory((state) => told.push(state));
  type("6 7 8");
  expect(told).toEqual([{ canUndo: true, canRedo: false }]);
  expect([session.canUndo, session.canRedo]).toEqual([true, false]);
  type("Ctrl+Z");
  type("Ctrl+Z Ctrl+Z");
  expect(told.at(-1)).toEqual({ canUndo: false, canRedo: true });
  // A new change: what was undone is not done again.
  type("9");
  expect(told.at(-1)).toEqual({ canUndo: true, canRedo: false });
  expect([session.canUndo, session.canRedo]).toEqual([true, false]);
});

test("the title changed elsewhere on the page is a step of its own, right after a key too", () => {
  const { doc, type, json, shown } = member({ given: "s1=5/4" });
  setTitle(doc, "第一版");
  type("Delete");
  setTitle(doc, "第二版");
  type("Ctrl+Z");
  expect(json().title).toBe("第一版");
  expect(shown()).toBe("r/4 _/4 _/2 | ");
  type("Ctrl+Z Ctrl+Z");
  expect(json().title).toBe("Demo");
  type("Ctrl+Y");
  expect(json().title).toBe("第一版");
});

test.each<[string, MemberOptions, keys: string, states: string[]]>([
  // A note taken away, put back and that undone, then something else typed.
  ["a note moved from its line, added there again", { parts: ["pitched"], given: "B4/4" }, "Alt+Shift+↓ Shift+B Ctrl+Z → Ctrl+D", ["A4/4 _/4 _/2 | ", "B4/4 _/4 _/2 | "]],
  ["a fret deleted, typed again", { given: "s1=5/4" }, "Delete 7 Ctrl+Z → Ctrl+D", ["r/4 _/4 _/2 | ", "s1=5/4 _/4 _/2 | "]],
  ["two digits typed over a fret", { given: "s1=5/4" }, "Delete 5 1 ~2 Ctrl+Z → Ctrl+D", ["s1=5/4 _/4 _/2 | ", "r/4 _/4 _/2 | ", "s1=5/4 _/4 _/2 | "]],
  ["a rest deleted, written again", { parts: ["percussion"], given: "r/4" }, "Delete 5 Ctrl+Z → Ctrl+D", [" | ", "r/4 _/4 _/2 | "]],
])("after a change undone and another made instead, undo goes on through all there was before: %s", (_, options, keys, states) => {
  const { session, type, shown } = member(options);
  type(keys);
  undoEach(session, shown, states);
});

test("undo takes back only this member's changes: another's title, notes and bars stay", () => {
  const mine = band();
  setTitle(mine.doc, "我的");
  mine.type("7");
  const theirs = another(mine);
  setTitle(theirs.doc, "別人的");
  setFret(theirs.doc, theirs.at("0", { line: 4 }), 9);
  theirs.session.moveTo(theirs.at("0", KEYS));
  theirs.session.insertBar("before");
  theirs.send();
  mine.type("Ctrl+Z Ctrl+Z");
  expect(mine.session.canUndo).toBe(false);
  expect(mine.json().title).toBe("別人的");
  expect(mine.shown(GUITAR)).toBe(" | s1=5+s4=9/2 s1=7/4 _/4 |  | s1=5/1");
});

test("a change of this page's of several commands in one transaction is one step", () => {
  const { doc, at, session, shown } = member();
  doc.transact(() => {
    writeBeat(doc, at("0"), { value: 4 }, { s1: { fret: 1 } });
    writeBeat(doc, at("1/4"), { value: 4 }, { s1: { fret: 2 } });
  }, LOCAL);
  undoEach(session, shown, [" | "]);
});

test("two digits typed over a fret the first of them already is, are one step, apart from the one before", () => {
  const { session, type, shown } = member();
  type("1 7 1 1 ~2");
  undoEach(session, shown, ["s1=1/4 _/4 _/2 | ", "s1=7/4 _/4 _/2 | ", "s1=1/4 _/4 _/2 | ", " | "]);
});

test("undone and done again, over and over, a step keeps nothing of the times between: the beats brought back and taken away again are let go", async () => {
  setFlagsFromString("--expose-gc");
  const collect = runInNewContext("gc") as () => void;
  const { doc, at, type } = member();
  type("N 5");
  // A step after, which goes on meaning the beat.
  type("7 Ctrl+Z");
  const between: WeakRef<object>[] = [];
  for (let round = 0; round < 10; round++) {
    type("Ctrl+Z Ctrl+Y");
    between.push(new WeakRef(voiceIn(doc, at("0"))!.get("0")!));
  }
  type("Ctrl+Z");
  await vi.waitFor(() => {
    collect();
    // The last one may still be held by the step that would take it away again.
    expect(between.slice(0, -1).filter((beat) => beat.deref() !== undefined)).toHaveLength(0);
  });
});
