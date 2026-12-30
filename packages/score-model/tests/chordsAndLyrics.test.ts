// Chord symbols put over beats, moved, and shown with a diagram or without; syllables spread over
// the notes of a voice (docs/spec/commands.md, 5.5).
import { describe, expect, test } from "vitest";

import {
  changeBeatAt,
  changeBeatsAt,
  changeBeatsOnSelection,
  type ChordSymbolJSON,
  chordAt,
  chordShapes,
  countSung,
  firstSung,
  type LyricField,
  lyricAt,
  moveChords,
  type PartKind,
  setChord,
  setKeySig,
  setText,
  splitLyrics,
  spreadLyrics,
  STANDARD_GUITAR,
  tieNotes,
  toggleDiagrams,
  writeBeat,
} from "../src/index";
import { editing, fret, HALF, over, QUARTER, typeNotes, wholeBars } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

const C: ChordSymbolJSON = { name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } };
const F: ChordSymbolJSON = { name: "F", diagram: { frets: [1, 1, 2, 3, 3, 1], firstFret: 1, barres: [1] } };
/** The most usual way to hold a chord on a guitar, as a chord symbol. */
const shaped = (name: string): ChordSymbolJSON => ({ name, diagram: chordShapes(name, STANDARD_GUITAR)[0]! });

const NOTE: Record<PartKind, Parameters<typeof typeNotes>[2][number]> = { fretted: fret(1), pitched: { n60: {} }, percussion: { p38: {} } };

/** A part over two bars full of quarters. */
function part(kind: PartKind = "fretted") {
  const score = editing({ parts: [kind] });
  const { doc, at } = score;
  typeNotes(doc, at("0"), Array.from({ length: 8 }, () => NOTE[kind]));
  const chords = (bar = 0) => beatsOf(doc, at("0", { bar })).map(({ chord }) => chord);
  const lyrics = (field: LyricField = "lyric") => [0, 1].map((bar) => beatsOf(doc, at("0", { bar })).map((beat) => beat[field] ?? null));
  return { ...score, chords, lyrics };
}

describe("a chord symbol", () => {
  test.each(["fretted", "pitched"] as const)("goes over the cursor's beat of a %s part, whole, in one undo step; the same again writes nothing, null takes it away", (kind) => {
    const { doc, at, chords } = part(kind);
    const undo = undoOf(doc);
    expect(chordAt(doc, at("1/4"))).toBeUndefined();
    expect(setChord(doc, at("1/4"), C)).toBe(true);
    expect(chordAt(doc, at("1/4"))).toEqual(C);
    const transactions = transactionsOf(doc);
    expect(setChord(doc, at("1/4"), { ...C, diagram: { ...C.diagram! } })).toBe(true);
    expect(setChord(doc, at("0"), null)).toBe(true);
    expect(transactions.count).toBe(0);
    // Only its diagram another: written.
    expect(setChord(doc, at("1/4"), { name: "C" })).toBe(true);
    expect(chords()).toEqual([undefined, { name: "C" }, undefined, undefined]);
    expect(setChord(doc, at("1/4"), null)).toBe(true);
    expect(beatsOf(doc, at("0"))[1]).not.toHaveProperty("chord");
    undo.undo();
    undo.undo();
    expect(chordAt(doc, at("1/4"))).toEqual(C);
    undo.undo();
    expect(undo.canUndo()).toBe(false);
  });

  test("goes over a rest nobody wrote, stored then; and beside a text, neither of which takes the other's place", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    expect(setChord(doc, at("0"), C)).toBe(true);
    setText(doc, at("0"), "Solo");
    expect(shown()).toBe("r/1");
    expect(beatsOf(doc, at("0"))[0]).toMatchObject({ chord: C, text: "Solo" });
  });

  test("is refused, and nothing written, when the document cannot hold it, on drums, and where nothing is drawn", () => {
    const { doc, at } = part("pitched");
    const drums = part("percussion");
    const counts = [transactionsOf(doc), transactionsOf(drums.doc)];
    expect(setChord(doc, at("0"), { name: "" })).toBe(false);
    expect(setChord(doc, at("0"), { name: "a".repeat(33) })).toBe(false);
    expect(setChord(doc, at("0"), { name: "C", diagram: { frets: [9, 1, 0, 0], firstFret: 1 } })).toBe(false);
    expect(setChord(doc, at("0", { voice: "0:1" }), C)).toBe(false);
    expect(setChord(doc, { ...at("0"), barId: "gone" }, C)).toBe(false);
    expect([chordAt(doc, at("0", { voice: "0:1" })), chordAt(doc, { ...at("0"), barId: "gone" })]).toEqual([null, null]);
    expect(setChord(drums.doc, drums.at("0"), C)).toBe(false);
    expect(counts).toEqual([{ count: 0 }, { count: 0 }]);
  });
});

describe("chord symbols a semitone up or down", () => {
  test("over a selection all of them, each spelled as the key of its bar has it and its diagram along, in one undo step; a name that means no chord stays", () => {
    const { doc, at, chords } = part();
    setKeySig(doc, at("0", { bar: 1 }), { fifths: -3, mode: "major" });
    for (const [place, chord] of [["0", F], ["1/4", C], ["1/2", { name: "Riff" }]] as const) setChord(doc, at(place), chord);
    setChord(doc, at("0", { bar: 1 }), { name: "C/G" });
    const undo = undoOf(doc);
    expect(changeBeatsOnSelection(doc, wholeBars(at("0"), at("0", { bar: 1 })), at("0"), moveChords(1))).toEqual(at("0"));
    expect(chords()).toEqual([{ name: "F#", diagram: { frets: [2, 2, 3, 4, 4, 2], firstFret: 1, barres: [2] } }, shaped("C#"), { name: "Riff" }, undefined]);
    expect(chords(1)[0]).toEqual({ name: "Db/Ab" });
    undo.undo();
    expect([...chords(), chords(1)[0]]).toEqual([F, C, { name: "Riff" }, undefined, { name: "C/G" }]);
    expect(undo.canUndo()).toBe(false);
  });

  test("at the cursor, or where a mark is, only that one; where there is none nothing is written", () => {
    const { doc, at, chords } = part("pitched");
    setChord(doc, at("0"), { name: "Bb" });
    setChord(doc, at("1/4"), { name: "Bb" });
    changeBeatAt(doc, at("0"), moveChords(-1));
    changeBeatsAt(doc, [at("1/4")], moveChords(1));
    expect(chords().slice(0, 2)).toEqual([{ name: "A" }, { name: "B" }]);
    const transactions = transactionsOf(doc);
    changeBeatAt(doc, at("1/2"), moveChords(1));
    expect(transactions.count).toBe(0);
  });
});

describe("the diagrams of chord symbols", () => {
  test("go on each chord without one, those there kept; then, when each has one, off all of them, one undo step each", () => {
    const { doc, at, chords } = part();
    const own: ChordSymbolJSON = { name: "Am", diagram: { frets: [5, 5, 5, 7, 7, 5], firstFret: 5, barres: [5] } };
    setChord(doc, at("0"), own);
    setChord(doc, at("1/4"), { name: "C" });
    // One that can have none does not keep the others from going.
    setChord(doc, at("1/2"), { name: "N.C." });
    const undo = undoOf(doc);
    const toggle = () => changeBeatsOnSelection(doc, over(at("0"), at("3/4")), at("0"), toggleDiagrams());
    toggle();
    expect(chords()).toEqual([own, shaped("C"), { name: "N.C." }, undefined]);
    toggle();
    expect(chords()).toEqual([{ name: "Am" }, { name: "C" }, { name: "N.C." }, undefined]);
    undo.undo();
    undo.undo();
    expect(chords()).toEqual([own, { name: "C" }, { name: "N.C." }, undefined]);
    expect(undo.canUndo()).toBe(false);
  });

  test("are for the strings of each part: a guitar's on a staff, and one for other strings, not shown, makes way", () => {
    const { doc, at } = editing({ parts: ["fretted", "pitched"], bars: 1 });
    for (const which of [0, 1]) setChord(doc, at("0", { part: which }), { name: "C", diagram: { frets: [5, 5, 3, -1], firstFret: 1, barres: [5] } });
    changeBeatsOnSelection(doc, wholeBars(at("0"), at("0", { part: 1 })), at("0"), toggleDiagrams());
    expect([0, 1].map((which) => chordAt(doc, at("0", { part: which })))).toEqual([shaped("C"), shaped("C")]);
  });

  test("on drums, where a chord symbol only comes from elsewhere, neither they nor its name change", () => {
    const { doc, at, stored, chords } = part("percussion");
    stored().get("0")!.set("chord", { name: "C" });
    changeBeatAt(doc, at("0"), toggleDiagrams());
    changeBeatAt(doc, at("0"), moveChords(1));
    expect(chords()[0]).toEqual({ name: "C" });
  });
});

describe("syllables spread over the notes", () => {
  test("go one by one on the beats of the voice from the cursor on, over the barline, in one undo step; what is after the last stays", () => {
    const { doc, at, lyrics } = part("pitched");
    spreadLyrics(doc, at("0"), Array.from({ length: 8 }, () => "la"));
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    expect(spreadLyrics(doc, at("1/2", { line: 2 }), splitLyrics("Hel-lo _ world"))).toEqual({ written: 4, left: 0, last: at("1/4", { bar: 1, line: 2 }), next: at("1/2", { bar: 1, line: 2 }) });
    expect(transactions.count).toBe(1);
    expect(lyrics()).toEqual([
      ["la", "la", "Hel-", "lo"],
      ["", "world", "la", "la"],
    ]);
    undo.undo();
    expect(lyrics().flat()).toEqual(Array.from({ length: 8 }, () => "la"));
  });

  test("tell what found no note, and that there is none to go on at; none to spread writes nothing", () => {
    const { doc, at, lyrics } = part();
    expect(countSung(doc, at("1/2", { bar: 1 }))).toBe(2);
    expect(spreadLyrics(doc, at("1/2", { bar: 1 }), ["a", "b", "c"], "lyric2")).toEqual({ written: 2, left: 1, last: at("3/4", { bar: 1 }), next: null });
    expect([lyrics("lyric2")[1], lyrics()[1]]).toEqual([
      [null, null, "a", "b"],
      [null, null, null, null],
    ]);
    const transactions = transactionsOf(doc);
    expect(spreadLyrics(doc, at("1/4"), [])).toEqual({ written: 0, left: 0, last: null, next: at("1/4") });
    expect(spreadLyrics(doc, { ...at("0"), barId: "gone" }, ["a"])).toEqual({ written: 0, left: 1, last: null, next: null });
    // Refused whole: a beat cannot hold the second.
    expect(spreadLyrics(doc, at("0"), ["a", "b".repeat(33)])).toEqual({ written: 0, left: 2, last: null, next: at("0") });
    expect(transactions.count).toBe(0);
  });

  test("pass over rests, written or not, and beats that only hold on what is tied to them, but not one a new note starts on", () => {
    const { doc, at } = editing({ parts: ["pitched"] });
    typeNotes(doc, at("0"), [{ n60: {} }, { n60: {} }, {}, { n62: {} }]);
    tieNotes(doc, at("0", { line: 10 }), null);
    writeBeat(doc, at("0", { bar: 1 }), QUARTER, { n62: {}, n65: {} });
    tieNotes(doc, at("3/4", { line: 9 }), null);
    writeBeat(doc, at("1/2", { bar: 1 }), HALF, { n60: {} });
    expect(beatsOf(doc, at("0"))[1]!.notes.n60).toHaveProperty("tie", true);
    expect(beatsOf(doc, at("0", { bar: 1 }))[0]!.notes.n62).toHaveProperty("tie", true);
    expect(countSung(doc, at("0"))).toBe(4);
    expect(countSung(doc, at("1/4"))).toBe(3);
    expect(spreadLyrics(doc, at("0"), ["a", "b", "c", "d"]).written).toBe(4);
    const placed = [0, 1].map((bar) => beatsOf(doc, at("0", { bar })).flatMap(({ at: place, lyric }) => (lyric === undefined ? [] : [`${place} ${lyric}`])));
    expect(placed).toEqual([
      ["0 a", "3/4 b"],
      ["0 c", "1/2 d"],
    ]);
    // Typed on such a beat, the first goes there all the same.
    expect(countSung(doc, at("1/4"), true)).toBe(4);
    expect(spreadLyrics(doc, at("1/4"), ["x", "y"], "lyric2", true)).toEqual({ written: 2, left: 0, last: at("3/4"), next: at("0", { bar: 1 }) });
    expect(beatsOf(doc, at("0")).map(({ lyric2 }) => lyric2)).toEqual([undefined, "x", undefined, "y"]);
    // A rest is not sung even so.
    expect(countSung(doc, at("1/2"), true)).toBe(3);
  });

  test("over a selection go on its beats only, of the voice it started in", () => {
    const { doc, at } = editing({ parts: ["grand"], bars: 1 });
    for (const voice of ["0:0", "0:1", "1:0"]) typeNotes(doc, at("0", { voice }), Array.from({ length: 4 }, () => ({ n60: {} })));
    const upper = over(at("1/4"), at("1/2", { voice: "1:0" }));
    expect(countSung(doc, upper)).toBe(2);
    expect(firstSung(doc, upper)).toEqual(at("1/4"));
    expect(spreadLyrics(doc, upper, ["a", "b", "c"])).toEqual({ written: 2, left: 1, last: at("1/2"), next: null });
    expect(spreadLyrics(doc, over(at("0", { voice: "0:1" }), at("3/4", { voice: "0:1" })), ["x"])).toEqual({ written: 1, left: 0, last: at("0", { voice: "0:1" }), next: at("1/4", { voice: "0:1" }) });
    const sung = (voice: string) => beatsOf(doc, at("0", { voice })).map(({ lyric }) => lyric ?? "-").join(" ");
    expect(["0:0", "0:1", "1:0"].map(sung)).toEqual(["- a b -", "x - - -", "- - - -"]);
  });

  test("do not go on drums, which are not sung", () => {
    const { doc, at } = part("percussion");
    const transactions = transactionsOf(doc);
    expect(countSung(doc, at("0"))).toBe(0);
    expect(firstSung(doc, at("0"))).toBeNull();
    expect(spreadLyrics(doc, wholeBars(at("0")), ["la"])).toEqual({ written: 0, left: 1, last: null, next: null });
    expect(transactions.count).toBe(0);
    expect(lyricAt(doc, at("0"))).toBe("");
  });
});
