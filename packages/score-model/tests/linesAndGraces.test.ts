// The slur, the hairpin, the fermata and the grace chord (docs/spec/commands.md, 5.4), which schema 2 brings: a slur or a hairpin is a run of beats, each marked, with no end of its own.
import { describe, expect, test } from "vitest";

import {
  type BeatJSON,
  changeBeatAt,
  changeBeatsOnSelection,
  docToJson,
  fermataToggle,
  flagsOf,
  graceToggle,
  hairpinToggle,
  scoreSchema,
  setFret,
  addNotes,
  slurToggle,
  writeBeat,
} from "../src/index";
import { apart, editing, fret, HALF, over, QUARTER, typeNotes, wholeBars } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

/** A guitar over two bars of 4/4 full of quarters, frets 1 to 8. */
function quarters() {
  const score = editing();
  typeNotes(score.doc, score.at("0"), Array.from({ length: 8 }, (_, index) => fret(index + 1)));
  /** One field of each beat of both bars, "." where it has none, `yes` for true. */
  const marks = (field: keyof BeatJSON, doc = score.doc) =>
    [0, 1].map((bar) => beatsOf(doc, score.at("0", { bar })).map((beat) => (beat[field] === undefined ? "." : beat[field] === true ? "x" : (beat[field] as string)[0])).join("")).join("|");
  return { ...score, marks };
}

describe("a slur", () => {
  test("goes from the first beat selected to the last, over the barline, in one undo step; the same selection takes it away", () => {
    const { doc, at, marks } = quarters();
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    const selection = over(at("1/2"), at("1/4", { bar: 1 }));
    changeBeatsOnSelection(doc, selection, at("0"), slurToggle);
    // From every beat of it to the next, but from the last.
    expect(marks("slur")).toBe("..xx|x...");
    expect(transactions.count).toBe(1);
    changeBeatsOnSelection(doc, selection, at("0"), slurToggle);
    expect(marks("slur")).toBe("....|....");
    undo.undo();
    expect(marks("slur")).toBe("..xx|x...");
    undo.undo();
    expect(marks("slur")).toBe("....|....");
  });

  test("at the cursor it goes to the next beat, on and off", () => {
    const { doc, at, marks } = quarters();
    changeBeatAt(doc, at("3/4"), slurToggle);
    expect(marks("slur")).toBe("...x|....");
    changeBeatAt(doc, at("3/4"), slurToggle);
    expect(marks("slur")).toBe("....|....");
    // After the last note of the score there is none to go to.
    const transactions = transactionsOf(doc);
    changeBeatAt(doc, at("3/4", { bar: 1 }), slurToggle);
    expect(transactions.count).toBe(0);
  });

  test("one in part selected already is made whole; what goes on out of the selection is left", () => {
    const { doc, at, marks } = quarters();
    changeBeatsOnSelection(doc, over(at("0"), at("1/2")), at("0"), slurToggle);
    changeBeatsOnSelection(doc, over(at("1/4"), at("3/4")), at("0"), slurToggle);
    expect(marks("slur")).toBe("xxx.|....");
    changeBeatsOnSelection(doc, over(at("0"), at("1/4")), at("0"), slurToggle);
    expect(marks("slur")).toBe(".xx.|....");
  });

  test("it goes over the rests between notes, which are stored for it, and neither starts nor ends on a rest", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("1/4"), QUARTER, fret(1));
    writeBeat(doc, at("0", { bar: 1 }), QUARTER, fret(2));
    changeBeatsOnSelection(doc, wholeBars(at("0"), at("0", { bar: 1 })), at("0"), slurToggle);
    expect(shown()).toBe("_/4 s1=1/4 r/2 | s1=2/4 _/4 _/2");
    expect(beatsOf(doc, at("0")).map(({ slur }) => slur)).toEqual([true, true]);
    expect(beatsOf(doc, at("0", { bar: 1 }))[0]!.slur).toBeUndefined();
    const transactions = transactionsOf(doc);
    changeBeatAt(doc, at("0"), slurToggle);
    expect(transactions.count).toBe(0);
  });

  test("each voice of each staff selected has its own", () => {
    const { doc, at } = editing({ parts: ["grand"], bars: 1 });
    typeNotes(doc, at("0"), [{ n60: {} }, { n62: {} }, { n64: {} }]);
    typeNotes(doc, at("0", { voice: "0:1" }), [{ n50: {} }, { n52: {} }], HALF);
    typeNotes(doc, at("0", { voice: "1:0" }), [{ n40: {} }, { n41: {} }]);
    changeBeatsOnSelection(doc, over(at("0"), at("1/2", { voice: "1:0" })), at("0"), slurToggle);
    const slurs = (voice: string) => beatsOf(doc, at("0", { voice })).map(({ slur }) => slur === true);
    expect([slurs("0:0"), slurs("0:1"), slurs("1:0")]).toEqual([
      [true, true, false],
      [true, false],
      [true, false],
    ]);
  });
});

describe("a hairpin", () => {
  test("goes over every beat selected, rests nobody wrote too; the other kind takes its place; the same again takes it away", () => {
    const { doc, at, marks, shown } = quarters();
    const undo = undoOf(doc);
    const selection = over(at("1/4"), at("0", { bar: 1 }));
    changeBeatsOnSelection(doc, selection, at("0"), hairpinToggle("crescendo"));
    expect(marks("hairpin")).toBe(".ccc|c...");
    changeBeatsOnSelection(doc, over(at("0"), at("1/4")), at("0"), hairpinToggle("decrescendo"));
    expect(marks("hairpin")).toBe("ddcc|c...");
    changeBeatsOnSelection(doc, over(at("1/2"), at("0", { bar: 1 })), at("0"), hairpinToggle("crescendo"));
    expect(marks("hairpin")).toBe("dd..|....");
    for (let step = 0; step < 3; step++) undo.undo();
    expect(marks("hairpin")).toBe("....|....");
    const rests = editing({ bars: 1 });
    writeBeat(rests.doc, rests.at("1/2"), QUARTER, fret(1));
    changeBeatsOnSelection(rests.doc, wholeBars(rests.at("0")), rests.at("0"), hairpinToggle("crescendo"));
    expect(rests.shown()).toBe("r/2 s1=1/4 r/4");
    expect(beatsOf(rests.doc, rests.at("0")).map(({ hairpin }) => hairpin)).toEqual(["crescendo", "crescendo", "crescendo"]);
    expect(shown()).not.toContain("r/");
  });
});

describe("a fermata", () => {
  test("goes on the beat, a rest too, on every beat of a selection unless all have it, then off all of them", () => {
    const { doc, at, marks } = quarters();
    changeBeatAt(doc, at("1/4"), fermataToggle);
    expect(marks("fermata")).toBe(".x..|....");
    changeBeatsOnSelection(doc, over(at("0"), at("1/2")), at("0"), fermataToggle);
    expect(marks("fermata")).toBe("xxx.|....");
    changeBeatsOnSelection(doc, over(at("0"), at("1/2")), at("0"), fermataToggle);
    expect(marks("fermata")).toBe("....|....");
    const rest = editing({ parts: ["percussion"], bars: 1 });
    changeBeatAt(rest.doc, rest.at("0"), fermataToggle);
    expect(rest.shown()).toBe("r/1");
    expect(beatsOf(rest.doc, rest.at("0"))[0]!.fermata).toBe(true);
  });
});

describe("a grace chord", () => {
  test("is put before a beat with its top note, its pitch or fret only; the other type keeps the notes; the same type takes it away", () => {
    const { doc, at } = editing({ parts: ["fretted", "pitched", "percussion"], bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s2: { fret: 7, accent: true, letRing: true }, s4: { fret: 5 } });
    writeBeat(doc, at("0", { part: 1 }), QUARTER, { n64: {}, n73: { spell: "Db", staccato: true } });
    // Drawn on the staff the crash is over the snare.
    writeBeat(doc, at("0", { part: 2 }), QUARTER, { p38: { ghost: true }, p49: {} });
    const graces = () => [0, 1, 2].map((part) => beatsOf(doc, at("0", { part }))[0]!.grace);
    const undo = undoOf(doc);
    for (const part of [0, 1, 2]) changeBeatAt(doc, at("0", { part }), graceToggle("acciaccatura"));
    expect(graces()).toEqual([
      { type: "acciaccatura", notes: { s2: { fret: 7 } } },
      { type: "acciaccatura", notes: { n73: { spell: "Db" } } },
      { type: "acciaccatura", notes: { p49: {} } },
    ]);
    // It takes no time: the bar is as full as it was.
    expect(flagsOf(docToJson(doc))).toEqual([]);
    expect(scoreSchema.parse(docToJson(doc))).toEqual(docToJson(doc));
    changeBeatAt(doc, at("0"), graceToggle("appoggiatura"));
    expect(graces()[0]).toEqual({ type: "appoggiatura", notes: { s2: { fret: 7 } } });
    changeBeatAt(doc, at("0"), graceToggle("appoggiatura"));
    expect(graces()[0]).toBeUndefined();
    undo.undo();
    undo.undo();
    expect(graces()[0]).toEqual({ type: "acciaccatura", notes: { s2: { fret: 7 } } });
  });

  test("a dead note without a fret gives a dead one", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s3: { dead: true, accent: true } });
    changeBeatAt(doc, at("0"), graceToggle("acciaccatura"));
    expect(beatsOf(doc, at("0"))[0]!.grace).toEqual({ type: "acciaccatura", notes: { s3: { dead: true } } });
  });

  test("a rest gets none; over a selection the beats with notes do, those that had it keeping theirs, and then none", () => {
    const { doc, at } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1), {}, fret(3)]);
    const transactions = transactionsOf(doc);
    changeBeatAt(doc, at("1/4"), graceToggle("acciaccatura"));
    changeBeatAt(doc, at("3/4"), graceToggle("acciaccatura"));
    expect(transactions.count).toBe(0);
    changeBeatAt(doc, at("0"), graceToggle("acciaccatura"));
    setFret(doc, at("0"), 9);
    changeBeatsOnSelection(doc, wholeBars(at("0")), at("0"), graceToggle("acciaccatura"));
    const graces = () => beatsOf(doc, at("0")).map(({ grace }) => grace?.notes ?? null);
    expect(graces()).toEqual([fret(1), null, fret(3)]);
    changeBeatsOnSelection(doc, wholeBars(at("0")), at("0"), graceToggle("acciaccatura"));
    expect(graces()).toEqual([null, null, null]);
  });

  test("the notes of its beat change without it", () => {
    const { doc, at } = editing({ parts: ["pitched"], bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { n60: { spell: "C" } });
    changeBeatAt(doc, at("0"), graceToggle("acciaccatura"));
    addNotes(doc, at("0"), { n64: { spell: "E" } });
    expect(beatsOf(doc, at("0"))[0]!.grace!.notes).toEqual({ n60: { spell: "C" } });
  });
});

test("of two members, one drawing a slur and one a hairpin over the same beats, both are there; a note typed meanwhile past them too", () => {
  const { doc, at, marks } = quarters();
  const docs = apart(
    doc,
    (each) => changeBeatsOnSelection(each, over(at("0"), at("3/4")), at("0"), slurToggle),
    (each) => changeBeatsOnSelection(each, over(at("1/4"), at("3/4")), at("0"), hairpinToggle("decrescendo")),
    (each) => setFret(each, at("0", { bar: 1 }), 12),
  );
  for (const each of docs) {
    expect([marks("slur", each), marks("hairpin", each)]).toEqual(["xxx.|....", ".ddd|...."]);
    expect(beatsOf(each, at("0", { bar: 1 }))[0]!.notes).toEqual(fret(12));
  }
});

describe("over an empty bar longer than any one rest", () => {
  /** Three bars of 5/4: a quarter in the first and the last, nothing in the one between. */
  function fives() {
    const score = editing({ bars: 3, timeSig: { numerator: 5, denominator: 4 } });
    for (const bar of [0, 2]) writeBeat(score.doc, score.at("0", { bar }), QUARTER, fret(1));
    return { ...score, all: wholeBars(score.at("0"), score.at("0", { bar: 2 })) };
  }

  test("a hairpin is one, to the end of the bar, and the same selection takes it away", () => {
    const { doc, at, all } = fives();
    changeBeatsOnSelection(doc, all, at("0"), hairpinToggle("crescendo"));
    expect(beatsOf(doc, at("0", { bar: 1 })).map(({ value, hairpin }) => [value, hairpin])).toEqual([[1, "crescendo"], [4, "crescendo"]]);
    changeBeatsOnSelection(doc, all, at("0"), hairpinToggle("crescendo"));
    for (const bar of [0, 1, 2]) for (const beat of beatsOf(doc, at("0", { bar }))) expect(beat.hairpin).toBeUndefined();
  });

  test("a slur is one, and the same selection takes it away", () => {
    const { doc, at, all } = fives();
    changeBeatsOnSelection(doc, all, at("0"), slurToggle);
    expect(beatsOf(doc, at("0", { bar: 1 })).map(({ value, slur }) => [value, slur])).toEqual([[1, true], [4, true]]);
    changeBeatsOnSelection(doc, all, at("0"), slurToggle);
    for (const bar of [0, 1]) for (const beat of beatsOf(doc, at("0", { bar }))) expect(beat.slur).toBeUndefined();
  });

  test("a marking of one moment is on the first rest only", () => {
    const { doc, at } = fives();
    changeBeatAt(doc, at("0", { bar: 1 }), fermataToggle);
    expect(beatsOf(doc, at("0", { bar: 1 }))).toEqual([{ at: "0", value: 1, dots: 0, fermata: true, notes: {} }]);
  });
});
