// Making a score and putting notes in it (docs/spec/commands.md, 5): the notes at the cursor, on a
// beat or on a rest, and what new bars and parts come with. Writing over time is in overwrite.test.ts.
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  addPart,
  contentOf,
  createScore,
  type Cursor,
  docToJson,
  fillMissingContent,
  flagsOf,
  insertBars,
  drawnBeatAt,
  partsOf,
  repeatAt,
  repeatBeatAt,
  SCHEMA_VERSION,
  setFret,
  addNotes,
  setTimeSig,
  STANDARD_GUITAR,
  writeBeat,
} from "../src/index";
import { copyOf, EIGHTH, editing, fret, HALF, over, QUARTER, typeNotes, wholeBars, WHOLE } from "./editing";
import { accepted, beatsOf, transactionsOf, undoOf } from "./support";

function score(bars = 2) {
  const doc = new Y.Doc();
  createScore(doc, "Demo");
  const barIds = insertBars(doc, { after: null, count: bars });
  const partId = addPart(doc, { name: "Guitar", kind: "fretted" });
  return { doc, barIds, partId };
}

test("a new score has its title, its bars in order and a place for them in every part", () => {
  const { doc, barIds, partId } = score(3);
  const json = docToJson(doc);
  expect(json.schemaVersion).toBe(SCHEMA_VERSION);
  expect(json.title).toBe("Demo");
  expect(json.bars.map((bar) => bar.id)).toEqual(barIds);
  expect(json.bars.every((bar) => bar.timeSig.numerator === 4 && bar.timeSig.denominator === 4)).toBe(true);
  expect(json.parts).toHaveLength(1);
  expect(json.parts[0]).toMatchObject({ id: partId, name: "Guitar", kind: "fretted", tuning: STANDARD_GUITAR });
  expect(Object.keys(json.parts[0]!.content).sort()).toEqual([...barIds].sort());
});

test("bars inserted in the middle land between their neighbours, for every part", () => {
  const { doc, barIds } = score(2);
  const bass = addPart(doc, { name: "Bass", kind: "fretted", tuning: [43, 38, 33, 28] });
  const [middle] = insertBars(doc, { after: barIds[0]!, count: 1, timeSig: { numerator: 3, denominator: 4 } });
  const [first] = insertBars(doc, { after: null, count: 1 });
  const json = docToJson(doc);
  expect(json.bars.map((bar) => bar.id)).toEqual([first, barIds[0], middle, barIds[1]]);
  expect(json.bars[2]!.timeSig).toEqual({ numerator: 3, denominator: 4 });
  for (const part of json.parts) expect(Object.keys(part.content)).toHaveLength(4);
  expect(json.parts.map((part) => part.id)).toContain(bass);
});

describe("a fret or a note at the cursor", () => {
  test("typed on a rest nobody wrote it fills that rest, in one undo step; clearing a string there writes nothing", () => {
    const { doc, at, shown } = editing();
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    expect(setFret(doc, at("0", { line: 6 }), 5)).toEqual(at("0", { line: 6 }));
    expect(transactions.count).toBe(1);
    expect(shown()).toBe("s6=5/1 | ");
    writeBeat(doc, at("1/4"), QUARTER, fret(7, 2));
    setFret(doc, at("1/2"), 3);
    expect(shown()).toBe("s6=5/4 s2=7/4 s1=3+s6=5/2 | ");
    undo.undo();
    undo.undo();
    expect(shown()).toBe("s6=5/1 | ");
    undo.undo();
    expect(shown()).toBe(" | ");
    const before = transactions.count;
    setFret(doc, at("0"), null);
    expect(transactions.count).toBe(before);
  });

  test("in a bar no one beat lasts all of, the note that fills it is tied", () => {
    const { doc, at, shown } = editing({ bars: 1, timeSig: { numerator: 5, denominator: 4 } });
    setFret(doc, at("0"), 3);
    expect(shown()).toBe("s1=3/1 ~s1=3/4");
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("a fret goes on the string of the cursor; null clears it, and the other strings stay", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), QUARTER, {});
    setFret(doc, at("0", { line: 6 }), 3);
    setFret(doc, at("0", { line: 5 }), 5);
    const notes = () => beatsOf(doc, at("0"))[0]!.notes;
    expect(notes()).toEqual({ s6: { fret: 3 }, s5: { fret: 5 } });
    setFret(doc, at("0", { line: 6 }), null);
    expect(notes()).toEqual({ s5: { fret: 5 } });
    // The last one cleared, the beat is a rest as long.
    expect(drawnBeatAt(doc, at("0"))?.rest).toBe(false);
    setFret(doc, at("0", { line: 5 }), null);
    expect(beatsOf(doc, at("0"))).toEqual([{ at: "0", value: 4, dots: 0, notes: {} }]);
    expect(drawnBeatAt(doc, at("0"))?.rest).toBe(true);
    expect(drawnBeatAt(doc, at("1/4"))?.rest).toBe(true);
    expect(drawnBeatAt(doc, at("1/8"))).toBeNull();
  });

  test("another fret keeps what else the note holds; the notes it is tied to take it too, as they sound as one", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), HALF, { s1: { fret: 5, palmMute: true } });
    const transactions = transactionsOf(doc);
    setFret(doc, at("0", { bar: 1 }), 7);
    expect(transactions.count).toBe(1);
    expect(shown()).toBe("_/2 _/4 s1=7/4 | ~s1=7/4 _/4 _/2");
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ s1: { fret: 7, palmMute: true } });
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("a note goes on its beat under its key, whole: a drum piece, a spelled pitch", () => {
    const { doc, at } = editing({ parts: ["percussion", "pitched"] });
    writeBeat(doc, at("0"), EIGHTH, {});
    addNotes(doc, at("0"), { p36: {} });
    addNotes(doc, at("0"), { p42: { ghost: true } });
    const pitch = at("0", { part: 1 });
    writeBeat(doc, pitch, QUARTER, {});
    addNotes(doc, pitch, { n61: { spell: "C#" } });
    addNotes(doc, pitch, { n61: { spell: "Db" } });
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ p36: {}, p42: { ghost: true } });
    expect(beatsOf(doc, pitch)[0]!.notes).toEqual({ n61: { spell: "Db" } });
  });

  test("in an empty second voice, which draws nothing, a note goes where the first voice has a place, as long as that lasts", () => {
    const { doc, at, shown } = editing({ parts: ["pitched"], bars: 1 });
    typeNotes(doc, at("0"), [{ n60: {} }, { n62: {} }]);
    addNotes(doc, at("1/4", { voice: "0:1" }), { n50: {} });
    expect(shown({ voice: "0:1" })).toBe("_/4 n50/4 _/2");
  });

  test("a command on a place that is gone changes nothing", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), HALF, fret(1));
    const transactions = transactionsOf(doc);
    const gone: Cursor[] = [at("1"), at("not a place"), at("0", { voice: "1:0" }), { ...at("0"), barId: "gone" }, { ...at("0"), partId: "gone" }];
    for (const cursor of gone) {
      expect(writeBeat(doc, cursor, QUARTER, {})).toBeNull();
      expect(repeatBeatAt(doc, cursor)).toBeNull();
    }
    // In the middle of a beat there is nothing to change either, though one can be written there.
    for (const cursor of [...gone, at("1/4")]) {
      expect(setFret(doc, cursor, 1)).toEqual(cursor);
      expect(addNotes(doc, cursor, { s1: {} })).toBe(false);
    }
    expect(transactions.count).toBe(0);
  });
});

describe("R", () => {
  test("the notes at the cursor again, right after them, as long, without what else the beat holds", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("0"), { value: 4, dots: 1 }, { s1: { fret: 3, accent: true } }, { dynamic: "f" });
    const undo = undoOf(doc);
    expect(repeatBeatAt(doc, at("0"))).toEqual({ cursor: at("3/4"), written: at("3/8") });
    expect(shown()).toBe("s1=3/4. s1=3/4. _/4");
    expect(beatsOf(doc, at("0"))[1]).toEqual({ at: "3/8", value: 4, dots: 1, notes: { s1: { fret: 3, accent: true } } });
    undo.undo();
    expect(shown()).toBe("s1=3/4. _/8 _/2");
  });

  test("on a rest, the last notes before it, there, in the bar before too; with none, nothing", () => {
    const { doc, at, shown } = editing();
    expect(repeatBeatAt(doc, at("1/2"))).toBeNull();
    expect(repeatBeatAt(doc, at("0"))).toBeNull();
    writeBeat(doc, at("0"), QUARTER, fret(3));
    expect(repeatBeatAt(doc, at("1/2"))!.written).toEqual(at("1/2"));
    expect(repeatBeatAt(doc, at("0", { bar: 1 }))!.cursor).toEqual(at("1/4", { bar: 1 }));
    expect(shown()).toBe("s1=3/4 _/4 s1=3/4 _/4 | s1=3/4 _/4 _/2");
  });

  test("at the end of the score there is no time to repeat in", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("1/2"), HALF, fret(3));
    const transactions = transactionsOf(doc);
    expect(repeatBeatAt(doc, at("1/2"))).toBeNull();
    expect(repeatAt(doc, at("0"), wholeBars(at("0")))).toBeNull();
    expect(transactions.count).toBe(0);
  });

  test("with a selection, all of it again right after it, over what is there; the range written is selected, so that R goes on from it", () => {
    const { doc, at, shown } = editing();
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3)]);
    const undo = undoOf(doc);
    const first = accepted(repeatAt(doc, at("0"), over(at("0"), at("1/4"))))!;
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=1/4 s1=2/4 | ");
    expect(first).toMatchObject({ written: at("1/2"), cursor: at("0", { bar: 1 }), selection: over(at("1/2"), at("3/4")) });
    const second = accepted(repeatAt(doc, first.cursor, first.selection))!;
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=1/4 s1=2/4 | s1=1/4 s1=2/4 _/2");
    expect(second.selection).toEqual(over(at("0", { bar: 1 }), at("1/4", { bar: 1 })));
    undo.undo();
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=1/4 s1=2/4 | ");
  });
});

test("a voice is never short of its bar: what nothing is written in is a rest; beats past the end, once the bar is shorter, are flagged", () => {
  const { doc, at, partIds, barIds, shown } = editing({ bars: 1 });
  expect(flagsOf(docToJson(doc))).toEqual([]);
  typeNotes(doc, at("0"), [fret(1)], HALF);
  expect(flagsOf(docToJson(doc))).toEqual([]);
  typeNotes(doc, at("1/2"), [fret(2)], HALF);
  expect(flagsOf(docToJson(doc))).toEqual([]);
  setTimeSig(doc, at("0"), null, { numerator: 3, denominator: 4 });
  expect(shown()).toBe("s1=1/2 s1=2/2");
  expect(flagsOf(docToJson(doc))).toEqual([{ kind: "overfull", partId: partIds[0], barId: barIds[0], voice: "0:0" }]);
});

test("what one member puts in a score every member reads alike", () => {
  const { doc, at, shown } = editing({ parts: ["fretted", "percussion"] });
  typeNotes(doc, at("0"), [fret(1), {}, fret(3)]);
  writeBeat(doc, at("1/2", { part: 1 }), WHOLE, { p38: {} });
  const theirs = copyOf(doc);
  expect(docToJson(theirs)).toEqual(docToJson(doc));
  expect(shown({ part: 1 }, theirs)).toBe("_/2 p38/2 | ~p38/2 _/2");
});

/** The voices the document holds for a bar of a part, whether or not they have beats. */
function voicesIn(doc: Y.Doc, partId: string, barId: string): string[] {
  return [...contentOf(partsOf(doc).get(partId)!).get(barId)!.keys()].sort();
}

test("new bars and new parts come with every voice of every staff, empty, and they read as one empty voice per staff", () => {
  const { doc, barIds, partId } = score(1);
  const drums = addPart(doc, { name: "Drums", kind: "percussion" });
  const keys = addPart(doc, { name: "Keys", kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }] });
  const [added] = insertBars(doc, { after: barIds[0]!, count: 1 });
  for (const barId of [barIds[0]!, added!]) {
    expect(voicesIn(doc, partId, barId)).toEqual(["0:0", "0:1"]);
    expect(voicesIn(doc, drums, barId)).toEqual(["0:0", "0:1"]);
    expect(voicesIn(doc, keys, barId)).toEqual(["0:0", "0:1", "1:0", "1:1"]);
  }
  const json = docToJson(doc);
  expect(json.parts.map((part) => part.content[added!])).toEqual([{ "0:0": [] }, { "0:0": [] }, { "0:0": [], "1:0": [] }]);
  expect(json.parts.map((part) => [part.kind, part.staves, part.program])).toEqual([
    ["fretted", [{ clef: "tab" }], 25],
    ["percussion", [{ clef: "neutral" }], 0],
    ["pitched", [{ clef: "treble" }, { clef: "bass" }], 0],
  ]);
});

test("the server fills in the bars a part has no place for, and the voices a bar is missing", () => {
  const { doc, barIds, partId } = score(2);
  const keys = addPart(doc, { name: "Keys", kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }] });
  contentOf(partsOf(doc).get(partId)!).delete(barIds[0]!);
  contentOf(partsOf(doc).get(keys)!).get(barIds[1]!)!.delete("1:1");
  const kept = contentOf(partsOf(doc).get(keys)!).get(barIds[1]!)!.get("0:0");
  fillMissingContent(doc);
  expect(voicesIn(doc, partId, barIds[0]!)).toEqual(["0:0", "0:1"]);
  expect(voicesIn(doc, keys, barIds[1]!)).toEqual(["0:0", "0:1", "1:0", "1:1"]);
  // What was there stays the same object: someone may be typing into it.
  expect(contentOf(partsOf(doc).get(keys)!).get(barIds[1]!)!.get("0:0")).toBe(kept);
});

test("filling in a score that misses nothing changes nothing, not even by an empty transaction", () => {
  const { doc } = score(2);
  let transactions = 0;
  doc.on("afterTransaction", () => transactions++);
  fillMissingContent(doc);
  expect(transactions).toBe(0);
});
