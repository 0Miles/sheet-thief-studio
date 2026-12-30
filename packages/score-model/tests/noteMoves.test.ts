// Moving notes where they are (docs/spec/commands.md, 5.8): a step of the key, an
// accidental, another spelling, an interval put on top; on a fretted part a fret, or the next string
// at the same pitch. At the cursor and over a selection. Semitones and octaves are in staff.test.ts too.
import { describe, expect, test } from "vitest";

import {
  addInterval,
  addIntervalOnSelection,
  docToJson,
  flagsOf,
  moveNotesOnSelection,
  moveNotesAt,
  setChord,
  setKeySig,
  addNotes,
  writeBeat,
} from "../src/index";
import { apart, editing, fret, HALF, over, QUARTER, typeNotes, wholeBars, WHOLE, moveAt } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

/** A staff, its first bar with one quarter holding C4 to C5's natural notes named, the cursor on `line`. */
function staff(held: string[], line: number, fifths = 0) {
  const made = editing({ parts: ["pitched"] });
  const { doc, at } = made;
  if (fifths !== 0) setKeySig(doc, at("0"), { fifths, mode: "major" });
  writeBeat(doc, at("0"), QUARTER, Object.fromEntries(held.map((note) => note.split(" ")).map(([key, spell]) => [key!, spell === undefined ? {} : { spell }])));
  /** The notes of a beat as "key spelling", low to high. */
  const notes = (index = 0, bar = 0) => Object.entries(beatsOf(doc, at("0", { bar }))[index]!.notes).map(([key, { spell }]) => (spell === undefined ? key : `${key} ${spell}`)).sort();
  return { ...made, cursor: at("0", { line }), notes };
}

describe("a step of the scale", () => {
  test("takes the note of the cursor's line to the next note of the key, up or down, the cursor with it, in one undo step", () => {
    // B4 in C major: C5, and back to B4, then A4.
    const { doc, cursor, notes } = staff(["n71 B", "n64 E"], 4);
    const undo = undoOf(doc);
    const up = moveAt(doc, cursor, { move: "step", by: 1 });
    expect([notes(), up.line]).toEqual([["n64 E", "n72 C"], 3]);
    const down = moveAt(doc, moveAt(doc, up, { move: "step", by: -1 }), { move: "step", by: -1 });
    expect([notes(), down.line]).toEqual([["n64 E", "n69 A"], 5]);
    undo.undo();
    expect(notes()).toEqual(["n64 E", "n71 B"]);
    // In D major the C is C♯.
    const sharps = staff(["n71 B"], 4, 2);
    moveAt(sharps.doc, sharps.cursor, { move: "step", by: 1 });
    expect(sharps.notes()).toEqual(["n73 C#"]);
  });

  test("leaves the chord symbol over it as it is: that moves by itself (moveChords)", () => {
    const { doc, at, cursor, notes } = staff(["n71 B"], 4);
    setChord(doc, at("0"), { name: "G" });
    moveAt(doc, cursor, { move: "semitone", by: 1 });
    expect([notes(), beatsOf(doc, at("0"))[0]!.chord]).toEqual([["n72 C"], { name: "G" }]);
  });

  test("from a note out of the key goes to the key's note on the next position", () => {
    const { doc, cursor, notes } = staff(["n68 G#"], 6);
    moveAt(doc, cursor, { move: "step", by: 1 });
    expect(notes()).toEqual(["n69 A"]);
  });
});

describe("an accidental", () => {
  test("goes on the notes of the cursor's line, on the position they are drawn on; the cursor stays", () => {
    const { doc, cursor, notes } = staff(["n67 G", "n71 B"], 6);
    expect(moveAt(doc, cursor, { move: "accidental", accidental: "sharp" })).toEqual(cursor);
    expect(notes()).toEqual(["n68 G#", "n71 B"]);
    expect(moveAt(doc, cursor, { move: "accidental", accidental: "flat" })).toEqual(cursor);
    expect(notes()).toEqual(["n66 Gb", "n71 B"]);
    moveAt(doc, cursor, { move: "accidental", accidental: "natural" });
    expect(notes()).toEqual(["n67 G", "n71 B"]);
    const transactions = transactionsOf(doc);
    moveAt(doc, cursor, { move: "accidental", accidental: "natural" });
    expect(transactions.count).toBe(0);
  });

  test("on a note the key makes sharp: natural takes it down, sharp leaves it", () => {
    const { doc, cursor, notes } = staff(["n66"], 7, 1);
    moveAt(doc, cursor, { move: "accidental", accidental: "natural" });
    expect(notes()).toEqual(["n65 F"]);
  });

  test("again takes it off: as the key has it, or an accidental before it on its line in the bar; over a selection, when all of them have it", () => {
    const sharp = { move: "accidental", accidental: "sharp" } as const;
    const { doc, at, cursor, notes } = staff(["n66 F#"], 7);
    typeNotes(doc, at("1/4"), [{ n67: { spell: "G" } }, { n66: { spell: "F#" } }]);
    const all = wholeBars(at("0"));
    // The second F♯ goes back to what the first says.
    moveAt(doc, at("1/2", { line: 7 }), sharp);
    expect([notes(0), notes(2)]).toEqual([["n66 F#"], ["n66 F#"]]);
    moveNotesOnSelection(doc, all, cursor, sharp);
    expect([notes(0), notes(1), notes(2)]).toEqual([["n66 F#"], ["n68 G#"], ["n66 F#"]]);
    // Now that all are sharp they all go, the first F♯ no reason for the second to stay.
    moveNotesOnSelection(doc, all, cursor, sharp);
    expect([notes(0), notes(1), notes(2)]).toEqual([["n65 F"], ["n67 G"], ["n65 F"]]);
    const keyed = staff(["n65 F"], 7, 1);
    moveAt(keyed.doc, keyed.cursor, { move: "accidental", accidental: "natural" });
    expect(keyed.notes()).toEqual(["n66 F#"]);
  });

  test("on C and C♯ on one line leaves one note: they are one pitch then", () => {
    const { doc, cursor, notes } = staff(["n60 C", "n61 C#"], 10);
    moveAt(doc, cursor, { move: "accidental", accidental: "natural" });
    expect(notes()).toEqual(["n60 C"]);
  });
});

describe("another spelling", () => {
  test("writes the same pitch the next way, the cursor on the position it is drawn on then; round to the first", () => {
    const { doc, cursor, notes } = staff(["n61 C#"], 10);
    const flat = moveAt(doc, cursor, { move: "respell" });
    expect([notes(), flat.line]).toEqual([["n61 Db"], 9]);
    expect([moveAt(doc, flat, { move: "respell" }).line, notes()]).toEqual([10, ["n61 C#"]]);
  });
});

describe("an interval", () => {
  test("puts a note of the key over the top note of the beat, the cursor on it; another goes over that", () => {
    const { doc, cursor, notes } = staff(["n60 C"], 10, -3);
    const third = addInterval(doc, cursor, 3);
    expect([notes(), third.line]).toEqual([["n60 C", "n63 Eb"], 8]);
    addInterval(doc, third, 3);
    expect(notes()).toEqual(["n60 C", "n63 Eb", "n67 G"]);
    addInterval(doc, third, 8);
    expect(notes()).toEqual(["n60 C", "n63 Eb", "n67 G", "n79 G"]);
  });

  test.each([
    [2, "n62 D"],
    [3, "n64 E"],
    [4, "n65 F"],
    [5, "n67 G"],
    [6, "n69 A"],
    [7, "n71 B"],
    [8, "n72 C"],
  ])("a %i over C in C major is %s", (interval, added) => {
    const { doc, cursor, notes } = staff(["n60 C"], 10);
    addInterval(doc, cursor, interval);
    expect(notes()).toEqual(["n60 C", added]);
  });

  test("on a rest, and on another kind of part, does nothing", () => {
    const { doc, at } = staff(["n60 C"], 10);
    const guitar = editing();
    writeBeat(guitar.doc, guitar.at("0"), QUARTER, fret(1));
    const transactions = [transactionsOf(doc), transactionsOf(guitar.doc)];
    addInterval(doc, at("1/4"), 3);
    addInterval(guitar.doc, guitar.at("0"), 3);
    addIntervalOnSelection(guitar.doc, wholeBars(guitar.at("0")), guitar.at("0"), 3);
    expect(transactions.map(({ count }) => count)).toEqual([0, 0]);
  });

  test("over a selection goes on every beat with notes, in one undo step, the cursor where it was", () => {
    const { doc, at, notes, cursor, shown } = staff(["n60 C"], 10);
    typeNotes(doc, at("1/4"), [{ n62: { spell: "D" }, n59: { spell: "B" } }, {}, { n64: {} }]);
    const undo = undoOf(doc);
    expect(addIntervalOnSelection(doc, wholeBars(at("0")), cursor, 3)).toEqual(cursor);
    expect([notes(0), notes(1), notes(2), notes(3)]).toEqual([["n60 C", "n64 E"], ["n59 B", "n62 D", "n65 F"], [], ["n64", "n67 G"]]);
    undo.undo();
    expect(undo.canUndo()).toBe(false);
    expect(shown()).toBe("n60/4 n59+n62/4 r/4 n64/4 | ");
  });
});

describe("a fret", () => {
  test("goes up and down one, what else the note holds kept, and stops at the nut and at the last fret", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s1: { fret: 1, ghost: true }, s2: { fret: 36 } });
    const notes = () => beatsOf(doc, at("0"))[0]!.notes;
    expect(moveAt(doc, at("0"), { move: "semitone", by: -1 })).toEqual(at("0"));
    expect(notes()).toEqual({ s1: { fret: 0, ghost: true }, s2: { fret: 36 } });
    const transactions = transactionsOf(doc);
    moveAt(doc, at("0"), { move: "semitone", by: -1 });
    moveAt(doc, at("0", { line: 2 }), { move: "semitone", by: 1 });
    moveAt(doc, at("0", { line: 3 }), { move: "semitone", by: 1 });
    moveAt(doc, at("1/4"), { move: "semitone", by: 1 });
    expect(transactions.count).toBe(0);
    moveAt(doc, at("0"), { move: "semitone", by: 1 });
    expect(notes().s1).toEqual({ fret: 1, ghost: true });
  });

  test("of a dead note without one there is none to move", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s1: { dead: true } });
    const transactions = transactionsOf(doc);
    moveAt(doc, at("0"), { move: "semitone", by: 1 });
    expect(transactions.count).toBe(0);
  });
});

describe("a string", () => {
  test("the note goes to the next string at the same pitch, with what else it holds, and the cursor with it, in one undo step", () => {
    const { doc, at } = editing({ bars: 1 });
    // E4 string open is fret 5 on the B3 string, fret 9 on the G3 string.
    writeBeat(doc, at("0"), QUARTER, { s1: { fret: 0, letRing: true } });
    const undo = undoOf(doc);
    const notes = () => beatsOf(doc, at("0"))[0]!.notes;
    expect(moveNotesAt(doc, at("0"), { move: "string", by: 1 })).toEqual(at("0", { line: 2 }));
    expect(notes()).toEqual({ s2: { fret: 5, letRing: true } });
    expect(moveNotesAt(doc, at("0", { line: 2 }), { move: "string", by: 1 })).toEqual(at("0", { line: 3 }));
    expect(notes()).toEqual({ s3: { fret: 9, letRing: true } });
    expect(moveNotesAt(doc, at("0", { line: 3 }), { move: "string", by: -1 })).toEqual(at("0", { line: 2 }));
    undo.undo();
    undo.undo();
    undo.undo();
    expect(notes()).toEqual({ s1: { fret: 0, letRing: true } });
  });

  test("where another note is, where the pitch cannot be, or past the outer strings, it is refused and nothing changes", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s1: { fret: 3 }, s2: { fret: 1 }, s6: { fret: 2 }, s4: { fret: 35 } });
    const transactions = transactionsOf(doc);
    expect(moveNotesAt(doc, at("0"), { move: "string", by: 1 })).toBe("noString"); // taken
    expect(moveNotesAt(doc, at("0"), { move: "string", by: -1 })).toBe("noString"); // no string over the first
    expect(moveNotesAt(doc, at("0", { line: 6 }), { move: "string", by: 1 })).toBe("noString");
    expect(moveNotesAt(doc, at("0", { line: 6 }), { move: "string", by: -1 })).toBe("noString"); // lower than the A string goes
    expect(moveNotesAt(doc, at("0", { line: 4 }), { move: "string", by: 1 })).toBe("noString"); // past the last fret
    expect(transactions.count).toBe(0);
    // With no note on the cursor's string there is nothing to refuse.
    expect(moveNotesAt(doc, at("0", { line: 3 }), { move: "string", by: 1 })).toEqual(at("0", { line: 3 }));
  });

  test("a dead note without a fret goes to the next string as it is", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s1: { dead: true } });
    moveNotesAt(doc, at("0"), { move: "string", by: 1 });
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ s2: { dead: true } });
  });

  test("over a selection every note goes, a chord moving into the strings it leaves", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s1: { fret: 3 }, s2: { fret: 3 } });
    writeBeat(doc, at("1/4"), QUARTER, fret(0));
    const notes = () => beatsOf(doc, at("0")).map((beat) => beat.notes);
    const transactions = transactionsOf(doc);
    expect(moveNotesOnSelection(doc, over(at("0"), at("1/4")), at("0"), { move: "string", by: 1 })).toEqual(at("0", { line: 2 }));
    expect(notes()).toEqual([{ s2: { fret: 8 }, s3: { fret: 7 } }, { s2: { fret: 5 } }]);
    expect(transactions.count).toBe(1);
    // One that cannot stops them all.
    writeBeat(doc, at("1/2"), QUARTER, fret(3));
    expect(moveNotesOnSelection(doc, over(at("0"), at("1/2")), at("0"), { move: "string", by: -1 })).toBe("noString");
    expect(notes()[0]).toEqual({ s2: { fret: 8 }, s3: { fret: 7 } });
  });
});

describe("over a selection", () => {
  test("every note moves, in one undo step; one that cannot go stops them all", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1), { ...fret(2), ...fret(0, 2) }, fret(3)]);
    const undo = undoOf(doc);
    const all = wholeBars(at("0"));
    moveNotesOnSelection(doc, all, at("0"), { move: "semitone", by: 1 });
    expect(shown()).toBe("s1=2/4 s1=3+s2=1/4 s1=4/4 _/4");
    moveNotesOnSelection(doc, all, at("0"), { move: "semitone", by: -1 });
    const transactions = transactionsOf(doc);
    expect(moveNotesOnSelection(doc, all, at("0"), { move: "semitone", by: -1 })).toEqual(at("0"));
    expect(transactions.count).toBe(0);
    undo.undo();
    undo.undo();
    expect(shown()).toBe("s1=1/4 s1=2+s2=0/4 s1=3/4 _/4");
    expect(undo.canUndo()).toBe(false);
  });

  test("over a guitar, a staff and drums, each moves as its kind does: an octave and an accidental are for the staff, drums stay", () => {
    const { doc, at } = editing({ parts: ["fretted", "pitched", "percussion"], bars: 1 });
    writeBeat(doc, at("0"), WHOLE, fret(5));
    writeBeat(doc, at("0", { part: 1 }), HALF, { n60: { spell: "C" } });
    writeBeat(doc, at("0", { part: 2 }), HALF, { p38: {} });
    const all = wholeBars(at("0"), at("0", { part: 2 }));
    const keys = () => [0, 1, 2].map((part) => beatsOf(doc, at("0", { part }))[0]!.notes);
    moveNotesOnSelection(doc, all, at("0"), { move: "semitone", by: 1 });
    expect(keys()).toEqual([{ s1: { fret: 6 } }, { n61: { spell: "C#" } }, { p38: {} }]);
    moveNotesOnSelection(doc, all, at("0"), { move: "octave", by: 1 });
    expect(keys()).toEqual([{ s1: { fret: 6 } }, { n73: { spell: "C#" } }, { p38: {} }]);
    moveNotesOnSelection(doc, all, at("0"), { move: "accidental", accidental: "flat" });
    expect(keys()[1]).toEqual({ n71: { spell: "Cb" } });
    moveNotesOnSelection(doc, all, at("0"), { move: "respell" });
    expect(keys()[1]).toEqual({ n71: { spell: "B" } });
    moveNotesOnSelection(doc, all, at("0"), { move: "string", by: 1 });
    expect(keys()).toEqual([{ s2: { fret: 11 } }, { n71: { spell: "B" } }, { p38: {} }]);
  });
});

describe("notes tied together, which sound as one", () => {
  test("move together from any of them, over the barline too, and stay tied", () => {
    const { doc, at, shown } = editing({ parts: ["pitched"] });
    writeBeat(doc, at("3/4"), HALF, { n60: { spell: "C" } });
    const cursor = at("0", { bar: 1, line: 10 });
    const transactions = transactionsOf(doc);
    expect(moveAt(doc, cursor, { move: "step", by: 1 }).line).toBe(9);
    expect(shown()).toBe("_/2 _/4 n62/4 | ~n62/4 _/4 _/2");
    moveAt(doc, at("3/4", { line: 9 }), { move: "accidental", accidental: "sharp" });
    moveAt(doc, at("3/4", { line: 9 }), { move: "respell" });
    expect(shown()).toBe("_/2 _/4 n63/4 | ~n63/4 _/4 _/2");
    expect([0, 1].map((bar) => Object.values(beatsOf(doc, at("0", { bar }))[0]!.notes)[0]!.spell)).toEqual(["Eb", "Eb"]);
    expect(transactions.count).toBe(3);
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("a fret and a string of one are those of all; a string taken on any of them refuses", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), HALF, fret(5));
    moveAt(doc, at("3/4"), { move: "semitone", by: 1 });
    expect(shown()).toBe("_/2 _/4 s1=6/4 | ~s1=6/4 _/4 _/2");
    moveNotesAt(doc, at("0", { bar: 1 }), { move: "string", by: 1 });
    expect(shown()).toBe("_/2 _/4 s2=11/4 | ~s2=11/4 _/4 _/2");
    addNotes(doc, at("0", { bar: 1 }), { s3: { fret: 0 } });
    expect(moveNotesAt(doc, at("3/4", { line: 2 }), { move: "string", by: 1 })).toBe("noString");
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("over a selection of one of them, all of it moves, once", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), HALF, fret(5));
    moveNotesOnSelection(doc, wholeBars(at("0"), at("0", { bar: 1 })), at("0"), { move: "semitone", by: 1 });
    moveNotesOnSelection(doc, wholeBars(at("0", { bar: 1 })), at("0"), { move: "semitone", by: 1 });
    expect(shown()).toBe("_/2 _/4 s1=7/4 | ~s1=7/4 _/4 _/2");
  });
});

test("one note two members move at once goes to both places, the same for both; another note of the beat stays as it was", () => {
  const { doc, at, shown } = editing({ parts: ["pitched"], bars: 1 });
  writeBeat(doc, at("0"), QUARTER, { n60: { spell: "C" }, n72: { spell: "C" } });
  const cursor = at("0", { line: 10 });
  const docs = apart(
    doc,
    (each) => moveAt(each, cursor, { move: "step", by: 1 }),
    (each) => moveAt(each, cursor, { move: "step", by: -1 }),
  );
  for (const each of docs) expect(shown({}, each)).toBe("n59+n62+n72/4 _/4 _/2");
});
