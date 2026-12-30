// Delete (docs/spec/commands.md, 5.2): what is taken away leaves a rest as long,
// at the cursor and over a selection. Nothing after it moves.
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  addNotes,
  changeBeatAt,
  changeBeatsOnSelection,
  contentOf,
  deleteAt,
  deletePart,
  deleteSelection,
  docToJson,
  fermataToggle,
  flagsOf,
  graceToggle,
  hairpinToggle,
  makeTupletAt,
  partsOf,
  setChord,
  setDynamic,
  setFret,
  setLyric,
  setText,
  slurToggle,
  techniqueToggle,
  toggleOnSelection,
  writeBeat,
  type YBarContent,
  type YBeat,
} from "../src/index";
import { apart, EIGHTH, editing, fret, HALF, over, QUARTER, typeNotes, wholeBars, WHOLE } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

/** A guitar over two bars of 4/4, the first full of quarters: frets 1 to 4. */
function quarters() {
  const score = editing();
  typeNotes(score.doc, score.at("0"), [1, 2, 3, 4].map((number) => fret(number)));
  return score;
}

describe("at the cursor", () => {
  test("the note on the cursor's string goes, in one undo step; the others stay, and a string without a note changes nothing", () => {
    const { doc, at, shown } = quarters();
    addNotes(doc, at("0"), fret(8, 2));
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    expect(deleteAt(doc, at("0"))).toEqual(at("0"));
    expect(shown()).toBe("s2=8/4 s1=2/4 s1=3/4 s1=4/4 | ");
    expect(transactions.count).toBe(1);
    deleteAt(doc, at("0"));
    expect(transactions.count).toBe(1);
    undo.undo();
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ s1: { fret: 1 }, s2: { fret: 8 } });
  });

  test("the last note gone, a rest as long stays where the beat was; Delete on it takes it out of the document", () => {
    const { doc, at, shown } = quarters();
    deleteAt(doc, at("1/4"));
    expect(shown()).toBe("s1=1/4 r/4 s1=3/4 s1=4/4 | ");
    expect(deleteAt(doc, at("1/4"))).toEqual(at("1/4"));
    expect(shown()).toBe("s1=1/4 _/4 s1=3/4 s1=4/4 | ");
    const transactions = transactionsOf(doc);
    deleteAt(doc, at("1/4"));
    deleteAt(doc, at("0", { bar: 1 }));
    expect(transactions.count).toBe(0);
  });

  test("a rest taken out leaves the cursor on the rest that is drawn there then", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [{}, {}]);
    expect(deleteAt(doc, at("1/4"))).toEqual(at("1/4"));
    expect(shown()).toBe("r/4 _/4 _/2");
    typeNotes(doc, at("0"), [{}], HALF);
    writeBeat(doc, at("1/8"), EIGHTH, {});
    deleteAt(doc, at("0"));
    expect(shown()).toBe("_/8 r/8 _/4 _/2");
  });

  test("the rest keeps what its beat held, fields this version does not know among it, but the grace chord and the slur, which are for notes", () => {
    const { doc, at, stored } = quarters();
    doc.transact(() => {
      setText(doc, at("0"), "Solo");
      setChord(doc, at("0"), { name: "Am" });
      setLyric(doc, at("0"), "la", "lyric2");
      stored().get("0")!.set("future", 1);
      changeBeatAt(doc, at("0"), setDynamic("f"));
      changeBeatAt(doc, at("0"), fermataToggle);
      changeBeatAt(doc, at("0"), hairpinToggle("crescendo"));
      changeBeatAt(doc, at("0"), slurToggle);
      changeBeatAt(doc, at("0"), graceToggle("acciaccatura"));
    });
    expect(beatsOf(doc, at("0"))[0]).toMatchObject({ slur: true, grace: { type: "acciaccatura" } });
    deleteAt(doc, at("0"));
    expect(beatsOf(doc, at("0"))[0]).toEqual({ at: "0", value: 4, dots: 0, text: "Solo", chord: { name: "Am" }, lyric2: "la", dynamic: "f", fermata: true, hairpin: "crescendo", notes: {} });
    expect(stored().get("0")!.get("future")).toBe(1);
  });

  test("on drums every piece drawn on the cursor's line goes; one the interface does not offer is drawn on none, and stays", () => {
    const { doc, at } = editing({ parts: ["percussion"] });
    // Snare and rim shot share a line; kick; and p35, a kick the interface does not offer.
    writeBeat(doc, at("0"), QUARTER, { p38: {}, p91: {}, p36: {}, p35: {} });
    deleteAt(doc, at("0", { line: 3 }));
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ p35: {}, p36: {} });
    deleteAt(doc, at("0", { line: 7 }));
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ p35: {} });
  });

  test("a note tied on from the one deleted is a note of its own then: nothing is left dangling", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), HALF, fret(5));
    deleteAt(doc, at("3/4"));
    expect(shown()).toBe("_/2 _/4 r/4 | s1=5/4 _/4 _/2");
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("where the part, the bar or the beat is gone, nothing changes; nor for a beat reading leaves out", () => {
    const { doc, at, stored } = quarters();
    stored().get("0")!.set("dots", 3);
    const transactions = transactionsOf(doc);
    for (const cursor of [at("0"), at("1/8"), { ...at("0"), barId: "gone" }, { ...at("0"), partId: "gone" }]) expect(deleteAt(doc, cursor)).toEqual(cursor);
    expect(transactions.count).toBe(0);
    expect(stored().get("0")!.has("notes")).toBe(true);
  });
});

describe("over a selection", () => {
  test("every beat becomes a rest as long, in one undo step; rests alone are taken out of the document", () => {
    const { doc, at, shown } = quarters();
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    deleteSelection(doc, over(at("1/4"), at("1/2")), at("1/2"));
    expect(shown()).toBe("s1=1/4 r/4 r/4 s1=4/4 | ");
    expect(transactions.count).toBe(1);
    // With a note among them the rests stay: they are what the note becomes too.
    deleteSelection(doc, over(at("0"), at("1/2")), at("0"));
    expect(shown()).toBe("r/4 r/4 r/4 s1=4/4 | ");
    expect(deleteSelection(doc, over(at("0"), at("1/2")), at("1/2"))).toEqual(at("1/2"));
    expect(shown()).toBe("_/2 _/4 s1=4/4 | ");
    for (const before of ["r/4 r/4 r/4 s1=4/4 | ", "s1=1/4 r/4 r/4 s1=4/4 | ", "s1=1/4 s1=2/4 s1=3/4 s1=4/4 | "]) {
      undo.undo();
      expect(shown()).toBe(before);
    }
    expect(undo.canUndo()).toBe(false);
  });

  test("a whole bar is emptied, a whole-bar rest, whether its beats or the bar were selected", () => {
    for (const selection of [(score: ReturnType<typeof quarters>) => wholeBars(score.at("1/4")), (score: ReturnType<typeof quarters>) => over(score.at("3/4"), score.at("0"))]) {
      const score = quarters();
      expect(deleteSelection(score.doc, selection(score), score.at("1/4"))).toEqual(score.at("0"));
      expect(score.shown()).toBe(" | ");
      expect(score.stored().size).toBe(0);
    }
  });

  test("over several bars, those all selected are emptied and the beats of the others become rests", () => {
    const { doc, at, shown } = editing({ bars: 3 });
    typeNotes(doc, at("0"), Array.from({ length: 6 }, (_, index) => fret(index + 1)), HALF);
    deleteSelection(doc, over(at("1/2"), at("0", { bar: 2 })), at("0"));
    expect(shown()).toBe("s1=1/2 r/2 |  | r/2 s1=6/2");
  });

  test("a tuplet all of which is selected becomes one rest of its length; of one selected in part, the notes become rests", () => {
    const { doc, at, shown } = quarters();
    makeTupletAt(doc, at("0"), QUARTER, 3);
    typeNotes(doc, at("0"), [fret(5), fret(6), fret(7)], EIGHTH);
    const undo = undoOf(doc);
    deleteSelection(doc, over(at("0"), at("1/12")), at("0"));
    expect(shown()).toBe("r/8t r/8t s1=7/8t s1=2/4 s1=3/4 s1=4/4 | ");
    undo.undo();
    deleteSelection(doc, over(at("0"), at("1/6")), at("0"));
    expect(shown()).toBe("r/4 s1=2/4 s1=3/4 s1=4/4 | ");
    undo.undo();
    deleteSelection(doc, over(at("0"), at("1/4")), at("1/12"));
    expect(shown()).toBe("r/4 r/4 s1=3/4 s1=4/4 | ");
  });

  test("the rest a beat under a hairpin leaves stays under it", () => {
    const { doc, at } = quarters();
    const three = over(at("0"), at("1/2"));
    changeBeatsOnSelection(doc, three, at("0"), hairpinToggle("crescendo"));
    changeBeatsOnSelection(doc, three, at("0"), slurToggle);
    deleteSelection(doc, over(at("1/4"), at("1/4")), at("1/4"));
    expect(beatsOf(doc, at("0")).map(({ hairpin, slur }) => [hairpin ?? null, slur ?? null])).toEqual([
      ["crescendo", true],
      ["crescendo", null],
      ["crescendo", null],
      [null, null],
    ]);
  });

  test("every voice of the staves selected, over several parts, and no other staff", () => {
    const { doc, at, shown } = editing({ parts: ["fretted", "grand", "percussion"], bars: 1 });
    writeBeat(doc, at("0"), HALF, fret(1));
    for (const voice of ["0:0", "0:1", "1:0"]) writeBeat(doc, at("0", { part: 1, voice }), HALF, { n60: {} });
    writeBeat(doc, at("0", { part: 2 }), HALF, { p38: {} });
    deleteSelection(doc, over(at("0"), at("0", { part: 1 })), at("0"));
    expect([shown(), shown({ part: 1 }), shown({ part: 1, voice: "0:1" }), shown({ part: 1, voice: "1:0" }), shown({ part: 2 })]).toEqual(["r/2 _/2", "r/2 _/2", "r/2 _/2", "n60/2 _/2", "p38/2 _/2"]);
  });

  test("the notes after it that were tied on from what is gone are notes of their own", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), HALF, fret(5));
    deleteSelection(doc, wholeBars(at("0")), at("0"));
    expect(shown()).toBe(" | s1=5/4 _/4 _/2");
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("only the voices reading reads change: not one of a staff the part has not, nor one that is no voice", () => {
    const { doc, at, partIds, barIds } = editing();
    const content = contentOf(partsOf(doc).get(partIds[0]!)!);
    const note = { s1: { fret: 9 } };
    // The bar's voices made anew, the second before the first, a guitar's voice "5:0", and a value that holds no beats.
    const voices: YBarContent = new Y.Map();
    const stray: YBeat = new Y.Map();
    doc.transact(() => {
      for (const key of ["0:1", "0:0"]) voices.set(key, new Y.Map<YBeat>());
      stray.set("value", 4);
      stray.set("dots", 0);
      stray.set("notes", new Y.Map(Object.entries(note)));
      voices.set("5:0", new Y.Map<YBeat>([["0", stray]]));
      (voices as Y.Map<unknown>).set("1:1", "not beats");
      content.set(barIds[0]!, voices);
    });
    typeNotes(doc, at("0"), [fret(1)]);
    writeBeat(doc, at("0", { voice: "0:1" }), QUARTER, fret(2));
    const bars = wholeBars(at("0"));
    toggleOnSelection(doc, bars, at("0"), techniqueToggle("accent"));
    changeBeatsOnSelection(doc, bars, at("0"), setDynamic("f"));
    expect(docToJson(doc).parts[0]!.content[barIds[0]!]).toEqual({
      "0:0": [{ at: "0", value: 4, dots: 0, dynamic: "f", notes: { s1: { fret: 1, accent: true } } }],
      "0:1": [{ at: "0", value: 4, dots: 0, dynamic: "f", notes: { s1: { fret: 2, accent: true } } }],
    });
    deleteSelection(doc, bars, at("0"));
    // Nor is a range in such a voice.
    const strays = over(at("0", { voice: "5:0" }), at("0", { voice: "5:0" }));
    toggleOnSelection(doc, strays, at("0"), techniqueToggle("accent"));
    deleteSelection(doc, strays, at("0"));
    expect(stray.toJSON()).toEqual({ value: 4, dots: 0, notes: note });
    expect((voices as Y.Map<unknown>).get("1:1")).toBe("not beats");
    expect(beatsOf(doc, at("0"))).toEqual([]);
  });

  test("nothing written, or an end that is gone: nothing changes", () => {
    const { doc, at, partIds } = editing({ parts: ["fretted", "fretted"] });
    writeBeat(doc, at("0"), WHOLE, fret(1));
    const selection = over(at("0"), at("0", { part: 1 }));
    deletePart(doc, partIds[1]!);
    const transactions = transactionsOf(doc);
    expect(deleteSelection(doc, selection, at("0"))).toEqual(at("0"));
    deleteSelection(doc, wholeBars(at("0", { bar: 1 })), at("0"));
    expect(transactions.count).toBe(0);
  });
});

describe("two members at once", () => {
  test("a note put on a beat whose other note is deleted, and a beat written in a bar that is emptied, are both kept", () => {
    const { doc, at, shown } = quarters();
    const [mine, theirs] = apart(
      doc,
      (each) => deleteAt(each, at("0")),
      (each) => setFret(each, at("0", { line: 3 }), 7),
    );
    expect(shown({}, mine)).toBe("s3=7/4 s1=2/4 s1=3/4 s1=4/4 | ");
    expect(shown({}, theirs)).toBe(shown({}, mine));
    const [emptied, written] = apart(
      doc,
      (each) => deleteSelection(each, wholeBars(at("0"), at("0", { bar: 1 })), at("0")),
      (each) => writeBeat(each, at("0", { bar: 1 }), QUARTER, fret(9)),
    );
    expect(shown({}, emptied)).toBe(" | s1=9/4 _/4 _/2");
    expect(shown({}, written)).toBe(shown({}, emptied));
  });
});
