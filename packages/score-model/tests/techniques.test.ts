// Turning the techniques of a note on and off (docs/spec/commands.md, 5.4): at the cursor, and
// over a selection. Tie, slides, bends and harmonics too; the articulations are in articulations.test.ts.
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  BEND_TYPES,
  bendCycle,
  type Cursor,
  docToJson,
  flagsOf,
  HARMONICS,
  harmonicCycle,
  noteKeysAt,
  type NoteJSON,
  type NoteToggle,
  ON_OFF_TECHNIQUES,
  type OnOffTechnique,
  type Selection,
  SLIDE_OUTS,
  slideInCycle,
  slideOutCycle,
  techniqueToggle,
  isTied,
  tieNotes,
  toggleKeysAt,
  toggleOnSelection,
  writeBeat,
  addNotes,
  setFret,
  deleteAt,
  changeBeatAt,
  graceToggle,
  slurToggle,
  setDynamic,
} from "../src/index";
import { type Editing, editing, fret, HALF, over, QUARTER, typeNotes, wholeBars } from "./editing";
import { beatsOf, transactionsOf, undoEach, undoOf } from "./support";

const toggleNote = (doc: Y.Doc, cursor: Cursor, key: string, technique: OnOffTechnique) => toggleKeysAt(doc, cursor, [key], techniqueToggle(technique));
const toggleSelected = (doc: Y.Doc, selection: Selection, cursor: Cursor, technique: OnOffTechnique) => toggleOnSelection(doc, selection, cursor, techniqueToggle(technique));

/** A guitar and what its first voice holds; the cursor on its first beat, on string 3. */
function reading(made: Editing) {
  const cursor = made.at("0", { line: 3 });
  /** The notes of each beat stored in a bar. */
  const notes = (bar = 0, where = {}) => beatsOf(made.doc, made.at("0", { ...where, bar })).map((beat) => beat.notes);
  /** The notes of a beat as stored, fields reading leaves out among them. */
  const storedNotes = (at = "0") => made.stored().get(at)!.get("notes") as Y.Map<unknown>;
  return { ...made, cursor, notes, storedNotes };
}

/** A guitar over two bars, its first beat a quarter holding fret 5 on string 3. */
function guitar() {
  const made = reading(editing());
  writeBeat(made.doc, made.cursor, QUARTER, fret(5, 3));
  return made;
}

/** The same, its first bar with three beats, a chord on the second; a bass with a note in the same bar. */
function chords() {
  const made = reading(editing({ parts: ["fretted", "fretted"] }));
  const { doc, at } = made;
  typeNotes(doc, at("0"), [fret(5, 3), { s1: { fret: 0 }, s2: { fret: 1, ghost: true } }, fret(7, 3)]);
  writeBeat(doc, at("0", { part: 1 }), QUARTER, fret(3));
  return { ...made, range: over(at("0"), at("1/4")), bassNotes: () => made.notes(0, { part: 1 }) };
}

/** A guitar whose first bar holds frets 5, 7 and 9 on string 3 and a rest, and whose second bar starts with 11. */
function frets() {
  const made = reading(editing());
  typeNotes(made.doc, made.at("0"), [fret(5, 3), fret(7, 3), fret(9, 3)]);
  writeBeat(made.doc, made.at("0", { bar: 1 }), QUARTER, fret(11, 3));
  return { ...made, string3: (bar = 0) => made.notes(bar).map((beat) => beat.s3) };
}

describe("on or off, at the cursor", () => {
  test.each(ON_OFF_TECHNIQUES)("%s turns on and off on the note of the cursor's string, one undo step each, keeping its fret", (technique) => {
    const { doc, cursor, notes } = guitar();
    const undo = undoOf(doc);
    expect(toggleNote(doc, cursor, "s3", technique)).toEqual(cursor);
    expect(notes()).toEqual([{ s3: { fret: 5, [technique]: true } }]);
    toggleNote(doc, cursor, "s3", technique);
    expect(notes()).toEqual([{ s3: { fret: 5 } }]);
    undo.undo();
    expect(notes()).toEqual([{ s3: { fret: 5, [technique]: true } }]);
    undo.undo();
    expect(notes()).toEqual([{ s3: { fret: 5 } }]);
  });

  test("a toggle keeps what else the note holds, fields this version does not know among them", () => {
    const { doc, cursor, notes, storedNotes } = guitar();
    addNotes(doc, cursor, { s3: { fret: 5, ghost: true, futureField: 1 } as never });
    toggleNote(doc, cursor, "s3", "accent");
    toggleNote(doc, cursor, "s3", "ghost");
    expect(storedNotes().get("s3")).toEqual({ fret: 5, accent: true, futureField: 1 });
    expect(notes()).toEqual([{ s3: { fret: 5, accent: true } }]);
  });

  test("on a string with no note, dead makes a dead note without a fret, and again takes it away; the other techniques do nothing", () => {
    const { doc, cursor, notes } = guitar();
    const empty = { ...cursor, line: 1 };
    const transactions = transactionsOf(doc);
    for (const technique of ON_OFF_TECHNIQUES.filter((each) => each !== "dead")) toggleNote(doc, empty, "s1", technique);
    expect(transactions.count).toBe(0);
    toggleNote(doc, empty, "s1", "dead");
    expect(notes()).toEqual([{ s3: { fret: 5 }, s1: { dead: true } }]);
    toggleNote(doc, empty, "s1", "dead");
    expect(notes()).toEqual([{ s3: { fret: 5 } }]);
  });

  test("on a rest nobody wrote, dead fills it with a dead note as long as the rest; the other techniques do nothing", () => {
    const { doc, at, shown } = guitar();
    const rest = at("1/2", { line: 3 });
    const transactions = transactionsOf(doc);
    for (const technique of ON_OFF_TECHNIQUES.filter((each) => each !== "dead")) expect(toggleNote(doc, rest, "s3", technique)).toEqual(rest);
    expect(transactions.count).toBe(0);
    expect(toggleNote(doc, rest, "s3", "dead")).toEqual(rest);
    expect(transactions.count).toBe(1);
    expect(shown()).toBe("s3=5/4 _/4 s3x/2 | ");
    expect(beatsOf(doc, rest)[1]!.notes).toEqual({ s3: { dead: true } });
  });

  test("legato and the steps make no note on an empty string", () => {
    const { doc, cursor } = guitar();
    const transactions = transactionsOf(doc);
    const empty = { ...cursor, line: 1 };
    for (const toggle of [techniqueToggle("legato"), slideOutCycle, slideInCycle, harmonicCycle, bendCycle] as NoteToggle<unknown>[]) toggleKeysAt(doc, empty, ["s1"], toggle);
    expect(transactions.count).toBe(0);
  });

  test("a note or a beat reading leaves out is left alone: no technique key changes it", () => {
    const { doc, cursor, stored, storedNotes } = guitar();
    addNotes(doc, cursor, { s3: { fret: 99 } });
    const transactions = transactionsOf(doc);
    for (const technique of ON_OFF_TECHNIQUES) toggleNote(doc, cursor, "s3", technique);
    expect(transactions.count).toBe(0);
    expect(storedNotes().get("s3")).toEqual({ fret: 99 });
    // Though its notes could be read.
    addNotes(doc, cursor, { s3: { fret: 5 } });
    stored().get("0")!.set("value", 3);
    transactions.count = 0;
    for (const technique of ON_OFF_TECHNIQUES.filter((each) => each !== "dead")) toggleNote(doc, cursor, "s3", technique);
    toggleKeysAt(doc, cursor, ["s3"], slideOutCycle);
    toggleKeysAt(doc, cursor, ["s3"], harmonicCycle);
    tieNotes(doc, cursor, null);
    expect(transactions.count).toBe(0);
    expect(storedNotes().toJSON()).toEqual({ s3: { fret: 5 } });
  });

  test("the keys of the notes on the cursor's line: its string on a fretted part, the pieces drawn on that line on drums, none on a staff's rest (staves: staff.test.ts)", () => {
    const { doc, at } = editing({ parts: ["fretted", "percussion", "pitched"] });
    expect(noteKeysAt(doc, at("0", { line: 3 }))).toEqual(["s3"]);
    // Snare, rim shot and kick; and p35, a kick the interface does not offer, which has no line.
    writeBeat(doc, at("0", { part: 1 }), QUARTER, { p38: {}, p91: {}, p36: {}, p35: {} });
    const on = (line: number, position = "0") => noteKeysAt(doc, at(position, { part: 1, line })).sort();
    expect(on(3)).toEqual(["p38", "p91"]);
    expect(on(7)).toEqual(["p36"]);
    expect(on(8)).toEqual([]);
    expect(on(3, "1/4")).toEqual([]);
    expect(noteKeysAt(doc, at("0", { part: 2 }))).toEqual([]);
  });
});

describe("on or off, over a selection", () => {
  test("a technique goes on every note unless all of them have it, then off all of them, in one undo step", () => {
    const { doc, cursor, notes, range, bassNotes } = chords();
    const undo = undoOf(doc);
    expect(toggleSelected(doc, range, cursor, "ghost")).toEqual(cursor);
    expect(notes()).toEqual([{ s3: { fret: 5, ghost: true } }, { s1: { fret: 0, ghost: true }, s2: { fret: 1, ghost: true } }, { s3: { fret: 7 } }]);
    toggleSelected(doc, range, cursor, "ghost");
    expect(notes()).toEqual([{ s3: { fret: 5 } }, { s1: { fret: 0 }, s2: { fret: 1 } }, { s3: { fret: 7 } }]);
    undo.undo();
    expect(notes()[1]).toEqual({ s1: { fret: 0, ghost: true }, s2: { fret: 1, ghost: true } });
    undo.undo();
    expect(notes()[1]).toEqual({ s1: { fret: 0 }, s2: { fret: 1, ghost: true } });
    expect(bassNotes()).toEqual([{ s1: { fret: 3 } }]);
  });

  test("over whole bars it goes on every note of the staves selected, in every voice", () => {
    const { doc, at } = editing({ parts: ["grand", "fretted"] });
    typeNotes(doc, at("0"), [{ n60: {} }, { n62: {} }]);
    writeBeat(doc, at("0", { voice: "0:1" }), HALF, { n50: {} });
    writeBeat(doc, at("1/4", { bar: 1 }), QUARTER, { n64: {} });
    writeBeat(doc, at("0", { voice: "1:0" }), HALF, { n40: {} });
    writeBeat(doc, at("0", { part: 1 }), QUARTER, fret(3));
    toggleSelected(doc, wholeBars(at("0", { bar: 1 }), at("0")), at("0"), "staccato");
    const has = (where: Parameters<typeof at>[1]) => beatsOf(doc, at("0", where)).flatMap((beat) => Object.values(beat.notes).map((note) => note.staccato === true));
    expect([has({}), has({ voice: "0:1" }), has({ bar: 1 }), has({ voice: "1:0" }), has({ part: 1 })]).toEqual([[true, true], [true], [true], [false], [false]]);
  });

  test("over parts of several kinds, those whose notes cannot have it neither count nor change", () => {
    const { doc, at } = editing({ parts: ["fretted", "pitched", "percussion"] });
    writeBeat(doc, at("0"), QUARTER, { s1: { fret: 3, palmMute: true } });
    writeBeat(doc, at("0", { part: 1 }), QUARTER, { n60: {} });
    writeBeat(doc, at("0", { part: 2 }), QUARTER, { p38: {} });
    const all = over(at("0"), at("0", { part: 2 }));
    // Every note that can be palm muted is: off.
    toggleSelected(doc, all, at("0"), "palmMute");
    expect([0, 1, 2].map((part) => beatsOf(doc, at("0", { part }))[0]!.notes)).toEqual([{ s1: { fret: 3 } }, { n60: {} }, { p38: {} }]);
    toggleSelected(doc, all, at("0"), "ghost");
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ s1: { fret: 3, ghost: true } });
    expect(beatsOf(doc, at("0", { part: 2 }))[0]!.notes).toEqual({ p38: { ghost: true } });
  });

  test("dead makes no notes on empty strings, and off takes away the dead notes that have no fret", () => {
    const { doc, cursor, notes, range } = chords();
    addNotes(doc, cursor, { s6: { dead: true } });
    toggleSelected(doc, range, cursor, "dead");
    expect(notes().slice(0, 2)).toEqual([
      { s3: { fret: 5, dead: true }, s6: { dead: true } },
      { s1: { fret: 0, dead: true }, s2: { fret: 1, ghost: true, dead: true } },
    ]);
    toggleSelected(doc, range, cursor, "dead");
    expect(notes().slice(0, 2)).toEqual([{ s3: { fret: 5 } }, { s1: { fret: 0 }, s2: { fret: 1, ghost: true } }]);
  });

  test("rests, written or not, or an end that is gone: nothing changes", () => {
    const { doc, at, cursor } = chords();
    writeBeat(doc, at("3/4"), QUARTER, {});
    const transactions = transactionsOf(doc);
    toggleSelected(doc, over(at("3/4"), at("0", { bar: 1 })), cursor, "accent");
    toggleSelected(doc, over({ ...at("0"), barId: "gone" }, at("1/4")), cursor, "accent");
    toggleSelected(doc, over(at("0"), { ...at("1/4"), partId: "gone" }), cursor, "accent");
    expect(transactions.count).toBe(0);
  });

  test("notes reading leaves out neither count nor change: off is off when every note the members see has it", () => {
    const { doc, cursor, range, notes, storedNotes } = chords();
    toggleSelected(doc, range, cursor, "ghost");
    // A fret past the last one, and a drum piece on a guitar: neither can be read, so neither is seen.
    addNotes(doc, cursor, { s4: { fret: 99 } });
    addNotes(doc, cursor, { p38: {} });
    toggleSelected(doc, range, cursor, "ghost");
    expect(notes().slice(0, 2)).toEqual([{ s3: { fret: 5 } }, { s1: { fret: 0 }, s2: { fret: 1 } }]);
    toggleSelected(doc, range, cursor, "dead");
    expect([storedNotes().get("s4"), storedNotes().get("p38")]).toEqual([{ fret: 99 }, {}]);
  });
});

test("over a selection, a beat reading leaves out neither counts nor changes: off is off when every note seen has it", () => {
  const { doc, at, cursor, string3, stored, storedNotes } = frets();
  // A note value there is none of: the beat of fret 7 cannot be read, so the members do not see it.
  stored().get("1/4")!.set("value", 3);
  const range = over(at("0"), at("1/2"));
  toggleSelected(doc, range, cursor, "ghost");
  expect(string3()).toEqual([{ fret: 5, ghost: true }, { fret: 9, ghost: true }]);
  toggleSelected(doc, range, cursor, "ghost");
  expect(string3()).toEqual([{ fret: 5 }, { fret: 9 }]);
  expect(storedNotes("1/4").get("s3")).toEqual({ fret: 7 });
});

// T out of input mode (docs/spec/commands.md, 5.4), as in MuseScore: a note is tied to the same one
// just after it. No fret or pitch changes, and no note is made.
describe("a tie", () => {
  /** String 3 of the first bar and the opening of the second: 5 5 7 7 | 7. */
  function inARow() {
    const score = guitar();
    typeNotes(score.doc, score.at("1/4"), [fret(5, 3), fret(7, 3), fret(7, 3), fret(7, 3)]);
    const flags = () => flagsOf(docToJson(score.doc));
    return { ...score, flags };
  }

  test("goes from the note at the cursor to the one after it with its fret, over the barline too, one undo step each; again, off", () => {
    const { doc, cursor, at, shown, flags } = inARow();
    const undo = undoOf(doc);
    tieNotes(doc, cursor, null);
    tieNotes(doc, at("3/4", { line: 3 }), null);
    expect(shown()).toBe("s3=5/4 ~s3=5/4 s3=7/4 s3=7/4 | ~s3=7/4 _/4 _/2");
    expect(flags()).toEqual([]);
    tieNotes(doc, cursor, null);
    expect(shown()).toBe("s3=5/4 s3=5/4 s3=7/4 s3=7/4 | ~s3=7/4 _/4 _/2");
    undo.undo();
    undo.undo();
    undo.undo();
    expect(shown()).toBe("s3=5/4 s3=5/4 s3=7/4 s3=7/4 | s3=7/4 _/4 _/2");
    expect(undo.canUndo()).toBe(false);
  });

  test("to nothing where the note after it is another, a rest or none: no note, fret or tie changes", () => {
    const { doc, at, cursor, shown } = inARow();
    const transactions = transactionsOf(doc);
    for (const place of [at("1/4", { line: 3 }), at("0", { bar: 1, line: 3 }), { ...cursor, line: 1 }, at("1/2", { bar: 1, line: 3 })]) tieNotes(doc, place, null);
    expect(transactions.count).toBe(0);
    expect(shown()).toBe("s3=5/4 s3=5/4 s3=7/4 s3=7/4 | s3=7/4 _/4 _/2");
  });

  test("of a selection goes from every note to the one after it that is the same, unless all of those are tied already: then they go", () => {
    const { doc, at, cursor, shown } = inARow();
    // Up to the last note of the bar, which goes on past the selection.
    const range = over(cursor, at("3/4"));
    expect(isTied(doc, cursor, range)).toBe(false);
    tieNotes(doc, at("1/2", { line: 3 }), null);
    // One is there already: the others join it.
    expect(isTied(doc, cursor, range)).toBe(false);
    tieNotes(doc, cursor, range);
    expect(shown()).toBe("s3=5/4 ~s3=5/4 s3=7/4 ~s3=7/4 | ~s3=7/4 _/4 _/2");
    expect(isTied(doc, cursor, range)).toBe(true);
    tieNotes(doc, cursor, range);
    expect(shown()).toBe("s3=5/4 s3=5/4 s3=7/4 s3=7/4 | s3=7/4 _/4 _/2");
  });

  test("the last note of tied ones, or one whose tie dangles, loses the tie it holds itself", () => {
    const { doc, at, notes, flags } = inARow();
    addNotes(doc, at("1/4"), { s3: { fret: 5, tie: true } });
    addNotes(doc, at("1/2"), { s3: { fret: 7, tie: true } });
    addNotes(doc, at("3/4"), { s3: { fret: 9 } });
    expect(flags()).toHaveLength(1);
    for (const place of [at("1/4", { line: 3 }), at("1/2", { line: 3 })]) {
      expect(isTied(doc, place, null)).toBe(true);
      tieNotes(doc, place, null);
      expect(isTied(doc, place, null)).toBe(false);
    }
    expect(notes()).toEqual([{ s3: { fret: 5 } }, { s3: { fret: 5 } }, { s3: { fret: 7 } }, { s3: { fret: 9 } }]);
    expect(flags()).toEqual([]);
  });

  test("a dead note without a fret has nothing to go on", () => {
    const { doc, at, cursor } = guitar();
    addNotes(doc, cursor, { s3: { dead: true } });
    writeBeat(doc, at("1/4"), QUARTER, { s3: { dead: true } });
    const transactions = transactionsOf(doc);
    tieNotes(doc, cursor, null);
    expect(transactions.count).toBe(0);
  });

  test("drums have none: nothing changes there, and over parts of several kinds they do not count", () => {
    const { doc, at } = editing({ parts: ["percussion", "fretted"] });
    typeNotes(doc, at("0"), [{ p38: {} }, { p38: {} }]);
    typeNotes(doc, at("0", { part: 1 }), [fret(5), fret(5)]);
    const transactions = transactionsOf(doc);
    tieNotes(doc, at("0", { line: 3 }), null);
    tieNotes(doc, at("0"), wholeBars(at("0")));
    expect(transactions.count).toBe(0);
    tieNotes(doc, at("0"), wholeBars(at("0"), at("0", { part: 1 })));
    expect([0, 1].map((part) => beatsOf(doc, at("0", { part }))[1]!.notes)).toEqual([{ p38: {} }, { s1: { fret: 5, tie: true } }]);
  });

  test("a beat reading leaves out is not seen: its time is a rest, which nothing is tied to", () => {
    const { doc, at, cursor, stored } = inARow();
    // A note value there is none of.
    stored().get("1/4")!.set("value", 3);
    const transactions = transactionsOf(doc);
    tieNotes(doc, cursor, over(cursor, at("1/4")));
    expect(transactions.count).toBe(0);
  });
});

// Links (#27; docs/spec/commands.md, 5.4): a slide out and a slide in step through their kinds and
// back to none; a bend (#28) through its four preset shapes, a new one of two semitones, which go up
// and down from 1 to 4; a harmonic (#29) through natural, pinch and artificial.
describe("a technique of several kinds", () => {
  test("a slide out steps through legato, shift, out up and out down, back to none, one undo step each, keeping what else the note holds", () => {
    const { doc, cursor, notes } = guitar();
    addNotes(doc, cursor, { s3: { fret: 5, ghost: true } });
    const undo = undoOf(doc);
    const slides = [1, 2, 3, 4, 5].map(() => {
      toggleKeysAt(doc, cursor, ["s3"], slideOutCycle);
      return notes()[0]!.s3!.slideOut ?? null;
    });
    expect(slides).toEqual(["legato", "shift", "outUp", "outDown", null]);
    expect(notes()).toEqual([{ s3: { fret: 5, ghost: true } }]);
    undoEach(undo, () => notes()[0]!.s3!, [{}, ...SLIDE_OUTS.map((slideOut) => ({ slideOut }))], { fret: 5, ghost: true });
  });

  test("a slide in steps through in from below and in from above, back to none, one undo step each", () => {
    const { doc, cursor, notes } = guitar();
    const undo = undoOf(doc);
    const slides = [1, 2, 3].map(() => {
      toggleKeysAt(doc, cursor, ["s3"], slideInCycle);
      return notes()[0]!.s3!.slideIn ?? null;
    });
    expect(slides).toEqual(["inBelow", "inAbove", null]);
    expect(notes()).toEqual([{ s3: { fret: 5 } }]);
    undoEach(undo, () => notes()[0]!.s3!, [{}, { slideIn: "inBelow" }, { slideIn: "inAbove" }], { fret: 5 });
  });

  test("a harmonic steps through natural, pinch and artificial, back to none, one undo step each, keeping what else the note holds", () => {
    const { doc, cursor, notes } = guitar();
    addNotes(doc, cursor, { s3: { fret: 12, letRing: true } });
    const undo = undoOf(doc);
    const harmonics = [1, 2, 3, 4].map(() => {
      toggleKeysAt(doc, cursor, ["s3"], harmonicCycle);
      return notes()[0]!.s3!.harmonic ?? null;
    });
    expect(harmonics).toEqual(["natural", "pinch", "artificial", null]);
    expect(notes()).toEqual([{ s3: { fret: 12, letRing: true } }]);
    undoEach(undo, () => notes()[0]!.s3!, [{}, ...HARMONICS.map((harmonic) => ({ harmonic }))], { fret: 12, letRing: true });
  });

  test("a bend steps through bend, bend and release, pre-bend and pre-bend and release, back to none, one undo step each, a new one of 2 semitones", () => {
    const { doc, cursor, notes } = guitar();
    addNotes(doc, cursor, { s3: { fret: 7, ghost: true } });
    const undo = undoOf(doc);
    const bends = [1, 2, 3, 4, 5].map(() => {
      toggleKeysAt(doc, cursor, ["s3"], bendCycle);
      return notes()[0]!.s3!.bend ?? null;
    });
    expect(bends).toEqual([
      { type: "bend", semitones: 2 },
      { type: "bendRelease", semitones: 2 },
      { type: "preBend", semitones: 2 },
      { type: "preBendRelease", semitones: 2 },
      null,
    ]);
    expect(notes()).toEqual([{ s3: { fret: 7, ghost: true } }]);
    undoEach(undo, () => notes()[0]!.s3!, [{}, ...BEND_TYPES.map((type) => ({ bend: { type, semitones: 2 } }))], { fret: 7, ghost: true });
  });

  test("over a selection every note goes to the one state decided for them all: the one after the first note's", () => {
    const { doc, at, cursor, notes, range } = chords();
    addNotes(doc, cursor, { s3: { fret: 5, harmonic: "pinch", slideOut: "shift", slideIn: "inAbove" } });
    addNotes(doc, at("1/4"), { s1: { fret: 0, harmonic: "natural", slideOut: "legato", slideIn: "inBelow" } });
    const seen = (toggle: NoteToggle<never>, field: "harmonic" | "slideOut" | "slideIn") => {
      toggleOnSelection(doc, range, cursor, toggle);
      return notes().slice(0, 2).flatMap((beat) => Object.values(beat).map((note) => note[field] ?? null));
    };
    const three = <T>(value: T) => [value, value, value];
    // The first note is pinch, the others natural and none: all go to artificial, the one after
    // pinch; not each to its own next, nor to natural for not sharing one.
    expect([1, 2, 3].map(() => seen(harmonicCycle as NoteToggle<never>, "harmonic"))).toEqual([three("artificial"), three(null), three("natural")]);
    expect([1, 2, 3, 4].map(() => seen(slideOutCycle as NoteToggle<never>, "slideOut"))).toEqual([three("outUp"), three("outDown"), three(null), three("legato")]);
    // The first note slides in from above, the last of the kinds: all go to none, not to from below.
    expect(seen(slideInCycle as NoteToggle<never>, "slideIn")).toEqual(three(null));
    expect(notes()[2]).toEqual({ s3: { fret: 7 } });
  });

  test("over a selection a bend goes to the shape after the first note's, each note keeping its semitones", () => {
    const { doc, at, cursor, notes, range } = chords();
    addNotes(doc, cursor, { s3: { fret: 5, bend: { type: "preBend", semitones: 3 } } });
    addNotes(doc, at("1/4"), { s1: { fret: 0, bend: { type: "bend", semitones: 4 } } });
    /** The bend of each note of the two beats selected, by its string. */
    const bends = <T>(of: (bend: NonNullable<NoteJSON["bend"]>) => T) => notes().slice(0, 2).map((beat) => Object.fromEntries(Object.entries(beat).map(([key, note]) => [key, note.bend && of(note.bend)])));
    toggleOnSelection(doc, range, cursor, bendCycle);
    expect(bends((bend) => bend)).toEqual([
      { s3: { type: "preBendRelease", semitones: 3 } },
      { s1: { type: "preBendRelease", semitones: 4 }, s2: { type: "preBendRelease", semitones: 2 } },
    ]);
    toggleOnSelection(doc, range, cursor, bendCycle);
    expect(bends((bend) => bend.type)).toEqual([{ s3: undefined }, { s1: undefined, s2: undefined }]);
    toggleOnSelection(doc, range, cursor, bendCycle);
    expect(bends((bend) => bend)).toEqual([
      { s3: { type: "bend", semitones: 2 } },
      { s1: { type: "bend", semitones: 2 }, s2: { type: "bend", semitones: 2 } },
    ]);
    expect(notes()[2]).toEqual({ s3: { fret: 7 } });
  });
});

describe("the notes tied to one a command changes", () => {
  /** A half note on the last beat: a quarter in each bar, tied. */
  function tiedOver(notes: Record<string, NoteJSON>, parts?: Parameters<typeof editing>[0]) {
    const score = editing(parts);
    writeBeat(score.doc, score.at("3/4"), HALF, notes);
    return score;
  }

  test.each<[string, (doc: Y.Doc, cursor: Cursor) => unknown, string]>([
    ["a chord note put in its place", (doc, cursor) => addNotes(doc, cursor, fret(7)), "s1=7/4 | s1=5/4 _/4 _/2"],
    ["the string cleared", (doc, cursor) => setFret(doc, cursor, null), "r/4 | s1=5/4 _/4 _/2"],
  ])("%s: the note tied on from it is one of its own, one command", (_, change, wanted) => {
    const { doc, at, shown } = tiedOver(fret(5));
    const transactions = transactionsOf(doc);
    change(doc, at("3/4"));
    expect(transactions.count).toBe(1);
    expect(shown()).toBe(`_/2 _/4 ${wanted}`);
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("on a staff too", () => {
    const { doc, at, shown } = tiedOver({ n60: {} }, { parts: ["pitched"] });
    deleteAt(doc, at("3/4", { line: 10 }));
    expect(shown()).toBe("_/2 _/4 r/4 | n60/4 _/4 _/2");
  });

  test("a fret given to all the notes of a selection goes along to those tied on from them, past it too", () => {
    const { doc, at, shown } = tiedOver(fret(7));
    const cursor = at("3/4");
    toggleOnSelection<void>(doc, over(cursor, cursor), cursor, { decide: () => undefined, turn: (stored) => (stored ? { ...stored, fret: 5 } : null) });
    expect(shown()).toBe("_/2 _/4 s1=5/4 | ~s1=5/4 _/4 _/2");
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });
});

describe("the last note taken off a beat by a toggle", () => {
  test("leaves a rest without the grace chord and the slur, which are for notes, and with the rest of what the beat holds", () => {
    const dead: [parts: "fretted" | "percussion", note: Record<string, NoteJSON>, off: (doc: Y.Doc, cursor: Cursor) => unknown][] = [
      ["fretted", { s1: { dead: true } }, (doc, cursor) => toggleKeysAt(doc, cursor, ["s1"], techniqueToggle("dead"))],
      ["fretted", { s1: { dead: true } }, (doc, cursor) => toggleOnSelection(doc, over(cursor, cursor), cursor, techniqueToggle("dead"))],
    ];
    for (const [kind, note, off] of dead) {
      const { doc, at } = editing({ parts: [kind] });
      typeNotes(doc, at("0"), [note, note]);
      changeBeatAt(doc, at("0"), graceToggle("acciaccatura"));
      changeBeatAt(doc, at("0"), slurToggle);
      changeBeatAt(doc, at("0"), setDynamic("f"));
      const transactions = transactionsOf(doc);
      off(doc, at("0"));
      expect(transactions.count).toBe(1);
      expect(beatsOf(doc, at("0"))[0]).toEqual({ at: "0", value: 4, dots: 0, dynamic: "f", notes: {} });
    }
  });
});
