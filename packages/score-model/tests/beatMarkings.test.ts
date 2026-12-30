// The markings of a beat a key sets (docs/spec/commands.md, 5.4 and 5.5): stroke, slap or pop,
// dynamic, text and lyric, at the cursor and over a selection. The lines and signs a stretch of
// beats has (slur, hairpin, fermata, grace chord) are in linesAndGraces.test.ts; chord symbols and
// lyrics spread over many beats in chordsAndLyrics.test.ts.
import { describe, expect, test } from "vitest";
import type * as Y from "yjs";

import {
  type BeatJSON,
  changeBeatAt,
  changeBeatsOnSelection,
  type Cursor,
  dynamicCycle,
  fermataToggle,
  LYRIC_FIELDS,
  lyricAt,
  type PartKind,
  readScore,
  setDynamic,
  setLyric,
  setText,
  slapPopCycle,
  strokeCycle,
  sungBeatFrom,
  textAt,
} from "../src/index";
import { apart, editing, fret, HALF, over, typeNotes, wholeBars } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

/** A part over two bars; the first holds `count` quarters, each with a note (frets 1, 2… on the first string of a guitar). */
function part(kind: PartKind = "fretted", count = 3) {
  const score = editing({ parts: [kind] });
  typeNotes(
    score.doc,
    score.at("0"),
    Array.from({ length: count }, (_, index) => (kind === "fretted" ? fret(index + 1) : { [kind === "pitched" ? "n60" : "p38"]: {} })),
  );
  const on = (index: number): Cursor => score.at(["0", "1/4", "1/2", "3/4"][index]!);
  const beats = () => beatsOf(score.doc, score.at("0"));
  const beatAt = (index: number): Y.Map<unknown> => score.stored().get(on(index).at)!;
  /** One field of each beat, null where it has none. */
  const all = <F extends keyof BeatJSON>(field: F) => beats().map((beat) => beat[field] ?? null);
  return { ...score, on, beats, beatAt, all };
}

describe("a key that steps through a marking", () => {
  test("strokes the beat of the cursor down, then up, then not at all, one undo step each", () => {
    const { doc, on, all, beats } = part();
    const undo = undoOf(doc);
    changeBeatAt(doc, on(1), strokeCycle);
    expect(all("stroke")).toEqual([null, "down", null]);
    changeBeatAt(doc, on(1), strokeCycle);
    expect(all("stroke")).toEqual([null, "up", null]);
    expect(changeBeatAt(doc, on(1), strokeCycle)).toEqual(on(1));
    expect(all("stroke")).toEqual([null, null, null]);
    expect("stroke" in beats()[1]!).toBe(false);
    undo.undo();
    expect(all("stroke")).toEqual([null, "up", null]);
    undo.undo();
    expect(all("stroke")).toEqual([null, "down", null]);
    undo.undo();
    expect(all("stroke")).toEqual([null, null, null]);
    expect(undo.canUndo()).toBe(false);
    // The notes are as they were.
    expect(beats().map((beat) => beat.notes.s1?.fret)).toEqual([1, 2, 3]);
  });

  test("slaps the beat, then pops it, then neither, never both, one undo step each", () => {
    const { doc, on, beats } = part();
    const undo = undoOf(doc);
    const state = () => [beats()[0]!.slap ?? null, beats()[0]!.pop ?? null];
    changeBeatAt(doc, on(0), slapPopCycle);
    expect(state()).toEqual([true, null]);
    changeBeatAt(doc, on(0), slapPopCycle);
    expect(state()).toEqual([null, true]);
    changeBeatAt(doc, on(0), slapPopCycle);
    expect(state()).toEqual([null, null]);
    undo.undo();
    expect(state()).toEqual([null, true]);
    undo.undo();
    expect(state()).toEqual([true, null]);
    undo.undo();
    expect(state()).toEqual([null, null]);
  });

  test("takes a beat slapped and popped by two members at once, which reads as slapped, to pop alone", () => {
    const { doc, on, beats, beatAt } = part();
    beatAt(0).set("slap", true);
    beatAt(0).set("pop", true);
    expect(readScore(doc).invalid.map((flag) => flag.what)).toEqual(["beat.pop"]);
    changeBeatAt(doc, on(0), slapPopCycle);
    expect(beatAt(0).get("slap")).toBeUndefined();
    expect(beats()[0]).toMatchObject({ pop: true });
    expect(readScore(doc).invalid).toEqual([]);
  });

  test("steps the dynamic from none through pp to ff and back to none", () => {
    const { doc, on, all } = part();
    const seen = Array.from({ length: 8 }, () => {
      changeBeatAt(doc, on(2), dynamicCycle);
      return all("dynamic")[2];
    });
    expect(seen).toEqual(["pp", "p", "mp", "mf", "f", "ff", null, "pp"]);
    expect(all("dynamic")).toEqual([null, null, "pp"]);
  });

  test("over a selection takes every beat to the value after the one of its first beat, rests written there too, but a dynamic only the first, in one undo step", () => {
    const { doc, on, all, beatAt } = part();
    (beatAt(1).get("notes") as Y.Map<unknown>).clear();
    changeBeatAt(doc, on(0), strokeCycle);
    changeBeatAt(doc, on(2), setDynamic("p"));
    const undo = undoOf(doc);
    changeBeatsOnSelection(doc, over(on(0), on(2)), on(0), strokeCycle);
    expect(all("stroke")).toEqual(["up", "up", "up"]);
    expect(changeBeatsOnSelection(doc, over(on(2), on(0)), on(0), dynamicCycle)).toEqual(on(0));
    expect(all("dynamic")).toEqual(["pp", null, "p"]);
    changeBeatsOnSelection(doc, over(on(0), on(2)), on(0), slapPopCycle);
    expect(all("slap")).toEqual([true, true, true]);
    for (let step = 0; step < 3; step++) undo.undo();
    expect([all("stroke"), all("dynamic"), all("slap")]).toEqual([
      ["down", null, null],
      [null, null, "p"],
      [null, null, null],
    ]);
  });
});

describe("a dynamic picked", () => {
  test("goes on the beat, or on the first note of a selection, one undo step; none takes it away; the same again writes nothing", () => {
    const { doc, on, all } = part();
    const undo = undoOf(doc);
    changeBeatAt(doc, on(1), setDynamic("ff"));
    changeBeatsOnSelection(doc, wholeBars(on(0)), on(0), setDynamic("mf"));
    expect(all("dynamic")).toEqual(["mf", "ff", null]);
    const transactions = transactionsOf(doc);
    changeBeatsOnSelection(doc, wholeBars(on(0)), on(0), setDynamic("mf"));
    expect(transactions.count).toBe(0);
    changeBeatsOnSelection(doc, wholeBars(on(0)), on(0), setDynamic(null));
    expect(all("dynamic")).toEqual([null, "ff", null]);
    undo.undo();
    undo.undo();
    expect(all("dynamic")).toEqual([null, "ff", null]);
  });
});

describe("what a part's beats can hold", () => {
  test.each(["percussion", "pitched"] as const)("a dynamic goes on a beat of a %s part too; stroke, slap and pop do not, and change nothing there", (kind) => {
    const { doc, on, beats } = part(kind);
    const transactions = transactionsOf(doc);
    changeBeatAt(doc, on(0), strokeCycle);
    changeBeatAt(doc, on(0), slapPopCycle);
    changeBeatsOnSelection(doc, wholeBars(on(0)), on(0), strokeCycle);
    expect(transactions.count).toBe(0);
    changeBeatAt(doc, on(0), dynamicCycle);
    expect(beats()[0]).toMatchObject({ dynamic: "pp" });
    // Still read: nothing was written that this kind cannot hold.
    expect(beats()).toHaveLength(3);
  });

  test("over parts of several kinds, those whose beats can hold it change, by the first of them", () => {
    const { doc, at } = editing({ parts: ["pitched", "fretted"], bars: 1 });
    typeNotes(doc, at("0"), [{ n60: {} }, { n62: {} }], HALF);
    typeNotes(doc, at("0", { part: 1 }), [fret(1), fret(2)], HALF);
    changeBeatAt(doc, at("0", { part: 1 }), strokeCycle);
    changeBeatsOnSelection(doc, over(at("0"), at("1/2", { part: 1 })), at("0"), strokeCycle);
    expect(beatsOf(doc, at("0", { part: 1 })).map(({ stroke }) => stroke)).toEqual(["up", "up"]);
    expect(beatsOf(doc, at("0")).map(({ stroke }) => stroke)).toEqual([undefined, undefined]);
  });
});

describe("on a rest nobody wrote", () => {
  test("a marking stores the rest first, as long as it is drawn, with the marking on it, in one undo step", () => {
    const { doc, on, at, shown, beats } = part();
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    changeBeatAt(doc, on(3), setDynamic("f"));
    expect(transactions.count).toBe(1);
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 r/4 | ");
    expect(beats()[3]).toEqual({ at: "3/4", value: 4, dots: 0, dynamic: "f", notes: {} });
    undo.undo();
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 _/4 | ");
    // The rest of a whole empty bar.
    setText(doc, at("0", { bar: 1 }), "Solo");
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 _/4 | r/1");
    expect(textAt(doc, at("0", { bar: 1 }))).toBe("Solo");
  });

  test("taking away a marking it has not writes nothing", () => {
    const { doc, on } = part();
    const transactions = transactionsOf(doc);
    changeBeatAt(doc, on(3), setDynamic(null));
    setText(doc, on(3), "");
    expect(transactions.count).toBe(0);
  });

  test("over a selection those rests are passed over, unless nothing else is selected", () => {
    const { doc, on, at, shown, all } = part("fretted", 2);
    changeBeatsOnSelection(doc, over(on(0), at("0", { bar: 1 })), on(0), fermataToggle);
    expect(all("fermata")).toEqual([true, true]);
    expect(shown()).toBe("s1=1/4 s1=2/4 _/2 | ");
    changeBeatsOnSelection(doc, over(on(2), on(2)), on(2), setDynamic("f"));
    expect(shown()).toBe("s1=1/4 s1=2/4 r/2 | ");
    expect(all("dynamic")).toEqual([null, null, "f"]);
  });

  test("in a second voice nothing is written in, which draws nothing, there is no beat to mark", () => {
    const { doc, at } = part("pitched");
    const transactions = transactionsOf(doc);
    const second = at("1/4", { voice: "0:1" });
    changeBeatAt(doc, second, setDynamic("f"));
    expect(setText(doc, second, "C")).toBe(true);
    expect(textAt(doc, second)).toBeNull();
    expect(transactions.count).toBe(0);
  });
});

describe("a text", () => {
  test("goes over the cursor's beat in one undo step, an empty one takes it away, and one of 65 characters is refused", () => {
    const { doc, on, beats, all } = part("pitched");
    const undo = undoOf(doc);
    expect(setText(doc, on(1), "Am7")).toBe(true);
    expect(textAt(doc, on(1))).toBe("Am7");
    expect(textAt(doc, on(0))).toBe("");
    expect(setText(doc, on(1), "a".repeat(64))).toBe(true);
    expect(beats()[1]!.text).toHaveLength(64);
    const transactions = transactionsOf(doc);
    expect(setText(doc, on(1), "a".repeat(65))).toBe(false);
    // The same text again, and none on a beat without one: nothing to write.
    expect(setText(doc, on(1), "a".repeat(64))).toBe(true);
    expect(setText(doc, on(0), "")).toBe(true);
    expect(transactions.count).toBe(0);
    expect(setText(doc, on(1), "")).toBe(true);
    expect("text" in beats()[1]!).toBe(false);
    undo.undo();
    expect(beats()[1]!.text).toHaveLength(64);
    undo.undo();
    expect(beats()[1]).toMatchObject({ text: "Am7" });
    undo.undo();
    expect(all("text")).toEqual([null, null, null]);
  });
});

describe("a syllable", () => {
  test("goes on the cursor's beat in one undo step: with its -, empty for a melisma, null takes it away, and one of 33 characters is refused", () => {
    const { doc, on, beats, all } = part("pitched");
    const undo = undoOf(doc);
    expect(setLyric(doc, on(0), "Hel-")).toBe(true);
    expect(setLyric(doc, on(1), "lo")).toBe(true);
    expect(setLyric(doc, on(2), "")).toBe(true);
    expect(all("lyric")).toEqual(["Hel-", "lo", ""]);
    expect([0, 1, 2].map((index) => lyricAt(doc, on(index)))).toEqual(["Hel-", "lo", ""]);
    const transactions = transactionsOf(doc);
    expect(setLyric(doc, on(1), "a".repeat(33))).toBe(false);
    // The same syllable again: nothing to write.
    expect(setLyric(doc, on(1), "lo")).toBe(true);
    expect(transactions.count).toBe(0);
    expect(setLyric(doc, on(1), "a".repeat(32))).toBe(true);
    expect(setLyric(doc, on(1), null)).toBe(true);
    expect("lyric" in beats()[1]!).toBe(false);
    expect(lyricAt(doc, on(1))).toBe("");
    undo.undo();
    expect(beats()[1]!.lyric).toHaveLength(32);
    undo.undo();
    undo.undo();
    undo.undo();
    expect(all("lyric")).toEqual(["Hel-", null, null]);
  });

  test("goes on a beat of a guitar too, not on one of drums: refused, and nothing written", () => {
    const { doc: guitar, on: onGuitar, all } = part("fretted");
    expect(setLyric(guitar, onGuitar(0), "la")).toBe(true);
    expect(all("lyric")).toEqual(["la", null, null]);
    const { doc, on } = part("percussion");
    const transactions = transactionsOf(doc);
    expect(setLyric(doc, on(0), "la")).toBe(false);
    expect(transactions.count).toBe(0);
    expect(lyricAt(doc, on(0))).toBe("");
    expect(lyricAt(doc, { ...on(0), barId: "gone" })).toBeNull();
  });

  test("each verse has its own, told apart by its field", () => {
    const { doc, on, beats } = part("pitched");
    expect(setLyric(doc, on(0), "one")).toBe(true);
    expect(setLyric(doc, on(0), "two", "lyric2")).toBe(true);
    expect(setLyric(doc, on(0), "four", "lyric4")).toBe(true);
    expect(LYRIC_FIELDS.map((field) => lyricAt(doc, on(0), field))).toEqual(["one", "two", "", "four"]);
    setLyric(doc, on(0), null, "lyric2");
    expect(beats()[0]).toEqual({ at: "0", value: 4, dots: 0, notes: { n60: {} }, lyric: "one", lyric4: "four" });
  });

  test("lyrics mode goes on to the next sung beat of the voice, past rests, written or not, and on into later bars; none after the last", () => {
    const { doc, on, at, beatAt } = part("pitched");
    (beatAt(1).get("notes") as Y.Map<unknown>).clear();
    // The second bar: half a bar nobody wrote in, then a note.
    typeNotes(doc, at("1/2", { bar: 1 }), [{ n62: {} }]);
    const later = at("1/2", { bar: 1 });
    expect(sungBeatFrom(doc, on(0), "next")).toEqual(on(2));
    expect(sungBeatFrom(doc, on(0), "here")).toEqual(on(0));
    // From a rest: the next sung beat, itself not.
    expect(sungBeatFrom(doc, on(1), "here")).toEqual(on(2));
    expect(sungBeatFrom(doc, on(2), "next")).toEqual(later);
    expect(sungBeatFrom(doc, on(3), "here")).toEqual(later);
    expect(sungBeatFrom(doc, later, "next")).toBeNull();
    expect(sungBeatFrom(doc, later, "here")).toEqual(later);
    expect(sungBeatFrom(doc, { ...later, barId: "gone" }, "here")).toBeNull();
  });
});

test("a marking keeps the fields of the beat this version does not know, and a beat reading leaves out is not changed", () => {
  const { doc, on, beatAt, beats } = part();
  beatAt(0).set("future", 1);
  // A dynamic no version has: the beat is left out when read.
  beatAt(1).set("dynamic", "ffff");
  changeBeatAt(doc, on(0), dynamicCycle);
  changeBeatAt(doc, on(1), dynamicCycle);
  setText(doc, on(1), "C");
  changeBeatsOnSelection(doc, over(on(0), on(2)), on(0), strokeCycle);
  expect(beatAt(0).get("future")).toBe(1);
  expect(beatsOf(doc, on(0)).map(({ at, dynamic, stroke }) => [at, dynamic ?? null, stroke ?? null])).toContainEqual(["0", "pp", "down"]);
  expect(beats().at(-1)).toMatchObject({ at: "1/2", stroke: "down" });
});

test("two members marking one beat at once each keep their marking, and the notes a third puts there stay", () => {
  const { doc, on, at, shown } = part();
  const docs = apart(
    doc,
    (each) => changeBeatAt(each, on(0), setDynamic("f")),
    (each) => setText(each, on(0), "E"),
    (each) => typeNotes(each, at("0"), [{ ...fret(9), ...fret(8, 2) }]),
  );
  for (const each of docs) {
    expect(beatsOf(each, on(0))[0]).toMatchObject({ dynamic: "f", text: "E" });
    expect(shown({}, each)).toBe("s1=9+s2=8/4 s1=2/4 s1=3/4 _/4 | ");
  }
});
