// A time signature divides the music into other bars (docs/spec/commands.md, section 6): every beat
// keeps its time in the music, what goes over a new barline goes on tied after it, and what an old
// one had divided is one again.
import fc from "fast-check";
import { describe, expect, test, vi } from "vitest";
import * as Y from "yjs";

import {
  allBars,
  barLength,
  changeBeatAt,
  changeBeatsOnSelection,
  contentOf,
  type Cursor,
  deletePart,
  docToJson,
  fermataToggle,
  fillMissingContent,
  flagsOf,
  hairpinToggle,
  type KeySignature,
  lengthOf,
  makeTupletAt,
  MAX_BARS,
  type NoteJSON,
  partKindOf,
  partsOf,
  type PartKind,
  placeNow,
  placesOf,
  positionOf,
  putBackWritten,
  readScore,
  type ScoreJSON,
  type Selection,
  setChord,
  setKeySig,
  setLyric,
  setRepeat,
  setSection,
  setTempo,
  setTimeSig,
  setVoltas,
  slurToggle,
  tieContinues,
  tieNotes,
  type TimeSignature,
  toggleAnacrusis,
  type TypedDuration,
  writeBeat,
} from "../src/index";
import { apart, copyOf, type Editing, editing, eitherWay, EIGHTH, fret, HALF, over, QUARTER, typeNotes, WHOLE, wholeBars } from "./editing";
import { accepted, beatsOf, drawn, transactionsOf, undoOf } from "./support";

vi.setConfig({ testTimeout: 60_000 });

const sig = (text: string): TimeSignature => {
  const [numerator, denominator] = text.split("/").map(Number);
  return { numerator, denominator } as TimeSignature;
};
/** Set a time signature, failing on a refusal. */
function set(doc: Y.Doc, cursor: Cursor, timeSig: string, selection: Selection | null = null) {
  const done = accepted(setTimeSig(doc, cursor, selection, sig(timeSig)));
  if (done === null) throw new Error("nothing done");
  return done;
}
const barIdsOf = (doc: Y.Doc) => docToJson(doc).bars.map(({ id }) => id);
const signatures = (doc: Y.Doc) => docToJson(doc).bars.map(({ timeSig }) => `${timeSig.numerator}/${timeSig.denominator}`).join(" ");
/** What is drawn in every bar there is of a voice. */
const shown = (doc: Y.Doc, { partId, voice }: Cursor) => barIdsOf(doc).map((barId) => drawn(doc, { partId, barId, voice })).join(" | ");
const overfull = (doc: Y.Doc) => flagsOf(docToJson(doc)).filter(({ kind }) => kind === "overfull");
const quarters = (doc: Y.Doc, from: Cursor, count: number, first = 1) => typeNotes(doc, from, Array.from({ length: count }, (_, index) => fret(first + index)));

describe("the bars it divides", () => {
  test("from the cursor's bar up to the next with another time signature, the last filled with silence; the bars before and after stay", () => {
    const { doc, at, barIds } = editing({ bars: 5 });
    quarters(doc, at("0"), 20);
    set(doc, at("0", { bar: 3 }), "6/8", wholeBars(at("0", { bar: 3 }), at("0", { bar: 4 })));
    expect(signatures(doc)).toBe("4/4 4/4 4/4 6/8 6/8 6/8");
    const undo = undoOf(doc);
    const before = docToJson(doc);
    const transactions = transactionsOf(doc);
    set(doc, at("1/2", { bar: 1 }), "3/4");
    expect(transactions.count).toBe(1);
    expect(signatures(doc)).toBe("4/4 3/4 3/4 3/4 6/8 6/8 6/8");
    expect(shown(doc, at("0")).split(" | ").slice(0, 5)).toEqual(["s1=1/4 s1=2/4 s1=3/4 s1=4/4", "s1=5/4 s1=6/4 s1=7/4", "s1=8/4 s1=9/4 s1=10/4", "s1=11/4 s1=12/4 _/4", "s1=13/4 s1=14/4 s1=15/4"]);
    expect(barIdsOf(doc).slice(0, 3)).toEqual(barIds.slice(0, 3));
    undo.undo();
    expect(docToJson(doc)).toEqual(before);
  });

  test("the bars of a selection of several by themselves; one of a single bar is as none", () => {
    const { doc, at, barIds } = editing({ bars: 4 });
    quarters(doc, at("0"), 16);
    const single = copyOf(doc);
    const { selection } = set(doc, at("0"), "3/4", wholeBars(at("0", { bar: 2 }), at("0", { bar: 1 })));
    expect(signatures(doc)).toBe("4/4 3/4 3/4 3/4 4/4");
    expect(shown(doc, at("0"))).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4 | s1=5/4 s1=6/4 s1=7/4 | s1=8/4 s1=9/4 s1=10/4 | s1=11/4 s1=12/4 _/4 | s1=13/4 s1=14/4 s1=15/4 s1=16/4");
    // Still the same music, and the bar more.
    expect(selection).toMatchObject({ anchorBarId: barIdsOf(doc)[3], focusBarId: barIds[1] });
    set(single, at("0"), "3/4", over(at("0", { bar: 1 }), at("1/4", { bar: 1 })));
    expect(signatures(single)).toBe("4/4 3/4 3/4 3/4 3/4");
  });

  test("an old bar becomes the one that starts nearest to it; those left over are taken out, and new ones made", () => {
    const { doc, at, barIds } = editing({ bars: 4 });
    quarters(doc, at("0"), 16);
    set(doc, at("0"), "8/4");
    expect(barIdsOf(doc)).toEqual([barIds[0], barIds[2]]);
    expect(allBars(doc).size).toBe(4);
    set(doc, at("0"), "4/4");
    const [first, second, third, fourth] = barIdsOf(doc);
    expect([first, third]).toEqual([barIds[0], barIds[2]]);
    expect(barIds).not.toContain(second);
    expect(barIds).not.toContain(fourth);
    expect(shown(doc, at("0"))).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4 | s1=5/4 s1=6/4 s1=7/4 s1=8/4 | s1=9/4 s1=10/4 s1=11/4 s1=12/4 | s1=13/4 s1=14/4 s1=15/4 s1=16/4");
  });

  test("shorter bars take none away, and the time signature there was gives back the bars there were", () => {
    const { doc, at, barIds } = editing({ bars: 4 });
    quarters(doc, at("0"), 15);
    const before = docToJson(doc);
    for (const [timeSig, count] of [["3/4", 6], ["7/8", 5], ["2/4", 8]] as const) {
      const one = copyOf(doc);
      set(one, at("0"), timeSig);
      expect(barIdsOf(one)).toHaveLength(count);
      expect(barIdsOf(one)).toEqual(expect.arrayContaining(barIds));
      set(one, at("0"), "4/4");
      expect(docToJson(one).bars.slice(0, 4)).toEqual(before.bars);
    }
  });

  test("a pickup bar keeps what is in it; one longer than a bar is now is none any more", () => {
    const { doc, at } = editing({ bars: 2 });
    quarters(doc, at("0"), 3);
    quarters(doc, at("0", { bar: 1 }), 4, 5);
    toggleAnacrusis(doc, at("0"));
    const long = copyOf(doc);
    expect(set(doc, at("0"), "3/4").marksMoved).toBe(false);
    expect(shown(doc, at("0"))).toBe("s1=1/4 s1=2/4 s1=3/4 | s1=5/4 s1=6/4 s1=7/4 | s1=8/4 _/4 _/4");
    expect(docToJson(doc).bars[0]!.anacrusis).toBe(true);
    expect(set(long, at("0"), "2/4").marksMoved).toBe(true);
    expect(shown(long, at("0"))).toBe("s1=1/4 s1=2/4 | s1=3/4 s1=5/4 | s1=6/4 s1=7/4 | s1=8/4 _/4");
    expect(docToJson(long).bars[0]!.anacrusis).toBeUndefined();
  });

  test("a pickup bar with nothing in it stays so", () => {
    const { doc, at } = editing({ bars: 2 });
    toggleAnacrusis(doc, at("0"));
    quarters(doc, at("0", { bar: 1 }), 4);
    set(doc, at("0"), "3/4");
    expect(shown(doc, at("0"))).toBe(" | s1=1/4 s1=2/4 s1=3/4 | s1=4/4 _/4 _/4");
  });

  test("a score of too many bars, a time signature out of range and one the bars have change nothing", () => {
    const { doc, at } = editing({ bars: 900 });
    const transactions = transactionsOf(doc);
    expect(MAX_BARS).toBeLessThan(1200);
    expect(setTimeSig(doc, at("0"), null, sig("3/4"))).toBe("tooManyBars");
    for (const wrong of ["0/4", "33/4", "3/3", "2.5/4"]) expect(setTimeSig(doc, at("0"), null, sig(wrong))).toBeNull();
    expect(setTimeSig(doc, { ...at("0"), barId: "gone" }, null, sig("3/4"))).toBeNull();
    expect(set(doc, at("0"), "4/4").division).toBeUndefined();
    expect(transactions.count).toBe(0);
  });

  test("a bar not yet in every part waits for the server to fill it in", () => {
    const { doc, at, barIds, partIds } = editing({ bars: 2 });
    contentOf(partsOf(doc).get(partIds[0]!)!).delete(barIds[1]!);
    expect(setTimeSig(doc, at("0"), null, sig("3/4"))).toBeNull();
    fillMissingContent(doc);
    set(doc, at("0"), "3/4");
    expect(signatures(doc)).toBe("3/4 3/4 3/4");
  });
});

describe("the notes over a new barline", () => {
  test("go on tied after it, and are one again when it goes", () => {
    const { doc, at } = editing({ bars: 3 });
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3)], WHOLE);
    const before = shown(doc, at("0"));
    set(doc, at("0"), "3/4");
    expect(shown(doc, at("0"))).toBe("s1=1/2 ~s1=1/4 | ~s1=1/4 s1=2/4 ~s1=2/4 | ~s1=2/2 s1=3/4 | ~s1=3/2 ~s1=3/4");
    set(doc, at("0"), "4/4");
    expect(shown(doc, at("0"))).toBe(before);
  });

  test("on drums, in a second voice, on both staves", () => {
    const { doc, at } = editing({ parts: ["percussion", "grand"], bars: 1 });
    writeBeat(doc, at("0"), WHOLE, { p38: {} });
    writeBeat(doc, at("0", { part: 1, voice: "0:1" }), WHOLE, { n60: {}, n64: {} });
    writeBeat(doc, at("1/2", { part: 1, voice: "1:0" }), HALF, { n40: {} });
    set(doc, at("0"), "3/4");
    expect(shown(doc, at("0"))).toBe("p38/2 ~p38/4 | ~p38/4 _/4 _/4");
    expect(shown(doc, at("0", { part: 1, voice: "0:1" }))).toBe("n60+n64/2 ~n60+~n64/4 | ~n60+~n64/4 _/4 _/4");
    expect(shown(doc, at("0", { part: 1, voice: "1:0" }))).toBe("_/2 n40/4 | ~n40/4 _/4 _/4");
  });

  test("a dead note is over at once: it goes on in no other bar", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), WHOLE, { s1: { dead: true }, s2: { fret: 3 } });
    set(doc, at("0"), "3/4");
    expect(shown(doc, at("0"))).toBe("s1x+s2=3/2 ~s2=3/4 | ~s2=3/4 _/4 _/4");
  });

  test("what is said of a note's start stays on the first piece, the hairpin and the slur go through all, the link to the next is on the last", () => {
    const { doc, at } = editing({ bars: 2 });
    writeBeat(doc, at("0"), WHOLE, { s1: { fret: 5, legato: true, staccato: true } });
    writeBeat(doc, at("0", { bar: 1 }), WHOLE, fret(7));
    changeBeatAt(doc, at("0"), fermataToggle);
    setChord(doc, at("0"), { name: "Am" });
    setLyric(doc, at("0"), "la");
    changeBeatsOnSelection(doc, over(at("0"), at("0")), at("0"), hairpinToggle("crescendo"));
    changeBeatsOnSelection(doc, over(at("0"), at("0", { bar: 1 })), at("0"), slurToggle);
    const before = beatsOf(doc, at("0"));
    set(doc, at("0"), "3/4");
    const [first, second, third] = barIdsOf(doc).flatMap((barId) => beatsOf(doc, { ...at("0"), barId }));
    expect(first).toMatchObject({ fermata: true, chord: { name: "Am" }, lyric: "la", hairpin: "crescendo", slur: true, notes: { s1: { fret: 5, staccato: true } } });
    expect(first!.notes.s1).not.toHaveProperty("legato");
    const goesOn = { value: 4, dots: 0, hairpin: "crescendo", slur: true };
    expect(second).toEqual({ at: "1/2", ...goesOn, notes: { s1: { fret: 5, tie: true } } });
    expect(third).toEqual({ at: "0", ...goesOn, notes: { s1: { fret: 5, tie: true, legato: true } } });
    set(doc, at("0"), "4/4");
    expect(beatsOf(doc, at("0"))).toEqual(before);
  });

  test("a rest over one is not stored, unless something is written on it", () => {
    const { doc, at, stored } = editing({ bars: 1 });
    writeBeat(doc, at("0"), WHOLE, {});
    const bare = copyOf(doc);
    set(bare, at("0"), "3/4");
    expect(shown(bare, at("0"))).toBe(" | ");
    changeBeatAt(doc, at("0"), fermataToggle);
    set(doc, at("0"), "3/4");
    expect(stored().get("0")!.get("fermata")).toBe(true);
    expect(shown(doc, at("0"))).toBe("r/2 _/4 | ");
  });

  test("a tuplet it is in the middle of is two of the same ratio, and one again when it goes; any other refuses the whole of it", () => {
    const { doc, at } = editing({ bars: 1 });
    makeTupletAt(doc, at("1/2"), HALF, 3);
    typeNotes(doc, at("1/2"), [fret(1), fret(2), fret(3)]);
    expect(shown(doc, at("0"))).toBe("_/2 s1=1/4t s1=2/4t s1=3/4t");
    const transactions = transactionsOf(doc);
    expect(setTimeSig(doc, at("0"), null, sig("5/8"))).toBe("notDivisible");
    expect(transactions.count).toBe(0);
    set(doc, at("0"), "3/4");
    expect(shown(doc, at("0"))).toBe("_/2 s1=1/4t s1=2/8t | ~s1=2/8t s1=3/4t _/4 _/4");
    set(doc, at("0"), "4/4");
    expect(shown(doc, at("0"))).toBe("_/2 s1=1/4t s1=2/4t s1=3/4t | ");
  });
});

test.each<[string, count: number, each: TypedDuration, Record<string, NoteJSON>[], divided: string]>([
  ["a rest in the middle", 3, QUARTER, [fret(1), {}, fret(1)], "_/2 s1=1/4t r/8t | r/8t s1=1/4t _/4 _/4"],
  ["a dead note in the middle", 3, QUARTER, [fret(1), { s1: { dead: true } }, fret(1)], "_/2 s1=1/4t s1x/8t | r/8t s1=1/4t _/4 _/4"],
  ["the barline between two of its beats", 6, EIGHTH, [1, 2, 3, 4, 5, 6].map((number) => fret(number)), "_/2 s1=1/8t s1=2/8t s1=3/8t | s1=4/8t s1=5/8t s1=6/8t _/4 _/4"],
])("a tuplet divided in its middle is one again when the barline goes: %s", (_, count, each, notes, divided) => {
  const { doc, at } = editing({ bars: 1 });
  makeTupletAt(doc, at("1/2"), HALF, count);
  typeNotes(doc, at("1/2"), notes, each);
  const before = shown(doc, at("0"));
  set(doc, at("0"), "3/4");
  expect(shown(doc, at("0"))).toBe(divided);
  set(doc, at("0"), "4/4");
  expect(shown(doc, at("0"))).toBe(`${before} | `);
});

test("two tuplets of their own, one on each side of a barline that goes, stay two", () => {
  const { doc, at } = editing({ bars: 2 });
  for (const place of [at("3/4"), at("0", { bar: 1 })]) {
    makeTupletAt(doc, place, QUARTER, 3);
    typeNotes(doc, place, [fret(1), fret(2), fret(3)], EIGHTH);
  }
  set(doc, at("0"), "8/4");
  expect(shown(doc, at("0"))).toBe("_/2 _/4 s1=1/8t s1=2/8t s1=3/8t s1=1/8t s1=2/8t s1=3/8t _/4 _/2");
});

describe("what is written on bars", () => {
  const G: KeySignature = { fifths: 1, mode: "major" };
  test("a repeat and a volta stay where there still is a barline; undo brings back those that go", () => {
    const { doc, at } = editing({ bars: 6 });
    setRepeat(doc, at("0"), wholeBars(at("0"), at("0", { bar: 5 })), { times: 2 });
    const whole = copyOf(doc);
    expect(set(whole, at("0"), "3/4").marksMoved).toBe(false);
    expect(docToJson(whole).bars.map(({ repeatStart, repeatEnd }) => repeatStart ?? repeatEnd)).toEqual([true, undefined, undefined, undefined, undefined, undefined, undefined, 2]);
    setRepeat(doc, at("0", { bar: 1 }), wholeBars(at("0", { bar: 1 }), at("0", { bar: 2 })), { times: 3 });
    setVoltas(doc, at("0"), wholeBars(at("0", { bar: 3 }), at("0", { bar: 5 })), [1, 2]);
    const undo = undoOf(doc);
    const before = docToJson(doc);
    // Barlines after 3 bars of 4/4 are ones of 3/4 too; those after 1 and 2 are not.
    expect(set(doc, at("0"), "3/4").marksMoved).toBe(true);
    const { bars } = docToJson(doc);
    expect(bars.map(({ repeatStart }) => repeatStart ?? false)).toEqual([true, false, false, false, false, false, false, false]);
    expect(bars.map(({ repeatEnd }) => repeatEnd ?? 0)).toEqual([0, 0, 0, 3, 0, 0, 0, 2]);
    expect(bars.map(({ voltas }) => voltas !== undefined)).toEqual([false, false, false, false, true, true, true, true]);
    undo.undo();
    expect(docToJson(doc)).toEqual(before);
  });

  test("a tempo, a key and a section name go to the barline nearest to them, the later of two that meet; the notes are drawn as they were", () => {
    const { doc, at } = editing({ parts: ["pitched"], bars: 4 });
    typeNotes(doc, at("0"), Array.from({ length: 16 }, () => ({ n66: {} })));
    setTempo(doc, at("0", { bar: 1 }), 90);
    setSection(doc, at("0", { bar: 1 }), "A");
    setKeySig(doc, at("0", { bar: 1 }), G);
    const before = docToJson(doc);
    expect(set(doc, at("0"), "3/4").marksMoved).toBe(true);
    expect(docToJson(doc).bars[1]).toMatchObject({ tempo: 90, section: "A", keySig: G });
    // Back at the barline they came from.
    set(doc, at("0"), "4/4");
    expect(docToJson(doc).bars.slice(0, 2).map(({ tempo, keySig, section }) => ({ tempo, keySig, section }))).toEqual(before.bars.slice(0, 2).map(({ tempo, keySig, section }) => ({ tempo, keySig, section })));
    setTempo(doc, at("0", { bar: 2 }), 60);
    set(doc, at("0"), "8/4");
    expect(docToJson(doc).bars.map(({ tempo }) => tempo)).toEqual([undefined, 60, undefined]);
  });
});

test("a grace note in another key is drawn as it was, like the note it is before", () => {
  const { doc, at, partIds, barIds } = editing({ parts: ["pitched"], bars: 2 });
  writeBeat(doc, at("3/4"), QUARTER, { n63: {} });
  contentOf(partsOf(doc).get(partIds[0]!)!).get(barIds[0]!)!.get("0:0")!.get("3/4")!.set("grace", { type: "acciaccatura", notes: { n63: {} } });
  setKeySig(doc, at("0", { bar: 1 }), { fifths: -3, mode: "major" });
  set(doc, at("0"), "3/4");
  const [moved] = beatsOf(doc, at("0", { bar: 1 }));
  expect(moved).toMatchObject({ at: "0", notes: { n63: { spell: "D#" } }, grace: { notes: { n63: { spell: "D#" } } } });
});

test("a first bar that is a pickup bar with nothing in it stays the first, with what is written on it and the cursor on it", () => {
  for (const written of [false, true]) {
    const { doc, at, barIds } = editing({ bars: 4 });
    toggleAnacrusis(doc, at("0"));
    setTempo(doc, at("0"), 90);
    setSection(doc, at("0"), "Intro");
    if (written) {
      quarters(doc, at("0", { bar: 1 }), 4);
      setTempo(doc, at("0", { bar: 1 }), 120);
      setSection(doc, at("0", { bar: 1 }), "A");
    }
    const before = docToJson(doc).bars;
    const { division, marksMoved } = set(doc, at("0"), "3/4");
    expect(docToJson(doc).bars.slice(0, 2)).toEqual(before.slice(0, 2).map((bar) => ({ ...bar, timeSig: sig("3/4") })));
    expect(barIdsOf(doc).slice(0, 2)).toEqual(barIds.slice(0, 2));
    expect([marksMoved, placeNow(division!, at("0"))]).toEqual([false, at("0")]);
    if (written) expect(shown(doc, at("0")).split(" | ").slice(0, 3)).toEqual(["", "s1=1/4 s1=2/4 s1=3/4", "s1=4/4 _/4 _/4"]);
  }
});

describe("beats over one another, as members writing at once leave them", () => {
  test("each lasts up to the next, and no flag is left", () => {
    const { doc, at } = editing({ bars: 1 });
    const [both] = apart(
      doc,
      (one) => void writeBeat(one, at("0"), WHOLE, fret(1)),
      (other) => void writeBeat(other, at("1/2"), QUARTER, fret(2)),
    );
    expect(overfull(both!)).toHaveLength(1);
    set(both!, at("0"), "3/4");
    expect(overfull(both!)).toEqual([]);
    expect(shown(both!, at("0"))).toBe("s1=1/2 s1=2/4 | ");
  });

  test("in a tuplet they refuse", () => {
    const { doc, at } = editing({ bars: 1 });
    const [both] = apart(
      doc,
      (one) => {
        makeTupletAt(one, at("0"), HALF, 3);
        typeNotes(one, at("0"), [fret(1), fret(2), fret(3)]);
      },
      (other) => void writeBeat(other, at("1/4"), QUARTER, fret(2)),
    );
    const transactions = transactionsOf(both!);
    expect(setTimeSig(both!, at("0"), null, sig("3/4"))).toBe("beatsOverlap");
    expect(transactions.count).toBe(0);
  });
});

test("the cursor and what is selected stay on the music they were on", () => {
  const { doc, at, barIds } = editing({ bars: 2 });
  quarters(doc, at("0"), 8);
  const { division, selection } = set(doc, at("0", { bar: 1 }), "3/4", null);
  expect(placeNow(division!, at("1/4"))).toEqual(at("1/4"));
  expect(selection).toBeNull();
  const again = set(doc, at("0"), "3/4", over(at("0"), at("0", { bar: 1 })));
  expect(again.selection).toEqual(over(at("0"), { ...at("1/4"), barId: barIds[1] }));
  expect(placeNow(again.division!, at("0", { bar: 1 }))).toEqual({ ...at("1/4"), barId: barIds[1] });
});

test("a selection up to a note a barline divides is up to its last piece", () => {
  const { doc, at, barIds } = editing({ bars: 2 });
  typeNotes(doc, at("0"), [fret(1), fret(2)], WHOLE);
  const { selection } = set(doc, at("0"), "3/4", over(at("0", { bar: 1 }), at("0")));
  expect(selection).toEqual(over({ ...at("0"), barId: barIdsOf(doc)[2]! }, at("0")));
  expect(barIdsOf(doc)[1]).toBe(barIds[1]);
});

test("a part taken out of the score is divided too, as it may come back", () => {
  const { doc, at, partIds } = editing({ parts: ["fretted", "percussion"], bars: 1 });
  writeBeat(doc, at("0"), WHOLE, fret(1));
  const undo = undoOf(doc);
  deletePart(doc, partIds[0]!);
  const [divided] = apart(doc, (each) => void set(each, at("0", { part: 1 }), "3/4"));
  undo.undo();
  Y.applyUpdate(divided!, Y.encodeStateAsUpdate(doc));
  expect(shown(divided!, at("0"))).toBe("s1=1/2 ~s1=1/4 | ~s1=1/4 _/4 _/4");
});

describe("two members at once", () => {
  test("what one writes in the music the other divides is lost nowhere: where they wrote it, and flagged when the bar is too short for it", () => {
    for (const [timeSig, was, write, expected] of [
      ["3/4", "4/4", "3/4", "s1=1/4 s1=2/4 s1=3/4 s2=9/4 | s1=4/4 s1=5/4 s1=6/4 | s1=7/4 s1=8/4 _/4 | "],
      ["4/4", "3/4", "0", "s1=1/4 s1=2/4 s1=3/4 s1=4/4 | s2=9/4 _/2 | s1=5/4 s1=6/4 s1=7/4 s1=8/4"],
    ] as const) {
      const { doc, at } = editing({ bars: 3, timeSig: sig(was) });
      quarters(doc, at("0"), 8);
      const bar = was === "3/4" ? 1 : 0;
      for (const both of eitherWay(doc, (one) => void set(one, at("0"), timeSig), (other) => void writeBeat(other, at(write, { bar }), QUARTER, fret(9, 2)))) {
        putBackWritten(both);
        const notes = shown(both, at("0"));
        expect(notes).toContain("s2=9");
        if (was === "4/4") expect([notes, overfull(both).length]).toEqual([expected, 1]);
        for (let each = 1; each <= 8; each++) expect(notes).toMatch(new RegExp(`s1=${each}[/+]`));
      }
    }
  });

  test("both setting the same one do it once", () => {
    const { doc, at } = editing({ parts: ["fretted", "grand"], bars: 3 });
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3)], WHOLE);
    const alone = copyOf(doc);
    set(alone, at("0"), "3/4");
    for (const both of eitherWay(doc, (one) => void set(one, at("0"), "3/4"), (other) => void set(other, at("0"), "3/4"))) {
      putBackWritten(both);
      expect(docToJson(both)).toEqual(docToJson(alone));
    }
    for (const both of eitherWay(doc, (one) => void set(one, at("0"), "8/4"), (other) => void set(other, at("0"), "8/4"))) {
      putBackWritten(both);
      expect(signatures(both)).toBe("8/4 8/4");
    }
  });
});

/**
 * Every voice of a score, as what sounds in it: its notes, those tied to one another as one, each at
 * its time in the music; of a dead one only when it starts. With `after`, a bar silence comes after,
 * so long: what is past it so much later, and tied to nothing before.
 */
function music(json: ScoreJSON, after?: { barId: string; silence: number }): string[] {
  let from = 0;
  const starts = json.bars.map((bar) => {
    const start = from;
    if (bar.id === after?.barId) from += after.silence;
    const ends = json.parts.flatMap((part) => Object.values(part.content[bar.id] ?? {}).flatMap((beats) => beats.map((beat) => positionOf(beat.at)! + lengthOf(beat))));
    from += bar.anacrusis ? Math.max(0, ...ends) : barLength(bar.timeSig);
    return start;
  });
  return json.parts.flatMap((part) =>
    ["0:0", "0:1", "1:0", "1:1"].map((voice) => {
      const sounds: { at: number; end: number; key: string; note: NoteJSON }[] = [];
      json.bars.forEach((bar, index) => {
        for (const beat of part.content[bar.id]?.[voice] ?? []) {
          const at = starts[index]! + positionOf(beat.at)!;
          for (const [key, note] of Object.entries(beat.notes)) {
            const before = sounds.find((sound) => sound.key === key && sound.end === at);
            if (before !== undefined && note.tie && tieContinues(part.kind, note, before.note)) before.end = at + lengthOf(beat);
            else sounds.push({ at, end: at + lengthOf(beat), key, note });
          }
        }
      });
      return `${part.id} ${voice}: ${sounds.sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1)).map(({ at, end, key, note }) => `${key}=${note.fret ?? ""}@${at}${note.dead ? "x" : `-${end}`}`).join(" ")}`;
    }),
  );
}

const VOICES = [{ part: 0, voice: "0:0" }, { part: 0, voice: "0:1" }, { part: 1, voice: "0:0" }, { part: 2, voice: "0:0" }, { part: 2, voice: "0:1" }, { part: 2, voice: "1:0" }];
const DURATIONS: TypedDuration[] = [WHOLE, HALF, QUARTER, QUARTER, EIGHTH, { value: 4, dots: 1 }, { value: 16 }, { value: 8, dots: 1 }];
const step = fc.record({ command: fc.constantFrom("note", "note", "note", "rest", "tuplet", "dead", "tie", "fermata", "slur", "hairpin"), voice: fc.nat(VOICES.length - 1), bar: fc.nat(5), place: fc.nat(30), duration: fc.constantFrom(...DURATIONS), number: fc.nat(60) });
const SIGNATURES = ["2/4", "3/4", "4/4", "5/8", "6/8", "7/16"];

function act({ doc, at, barIds }: Editing, { command, voice, bar, place, duration, number }: (typeof step extends fc.Arbitrary<infer S> ? S : never)): void {
  const start = at("0", { ...VOICES[voice]!, bar: bar % barIds.length, line: 1 + (number % 3) });
  const places = placesOf(doc, start);
  const cursor = { ...start, at: places[place % places.length]! };
  const kind: PartKind = partKindOf(partsOf(doc).get(cursor.partId))!;
  const notes: Record<string, NoteJSON> = kind === "fretted" ? fret(number % 5, cursor.line) : kind === "percussion" ? { p38: {} } : { [`n${60 + (number % 5)}`]: {} };
  const markings: Record<string, () => unknown> = {
    note: () => writeBeat(doc, cursor, duration, notes),
    rest: () => writeBeat(doc, cursor, duration, {}),
    tuplet: () => makeTupletAt(doc, cursor, duration, 3 + (number % 4)),
    dead: () => kind === "fretted" && writeBeat(doc, cursor, duration, { s1: { dead: true } }),
    tie: () => tieNotes(doc, cursor, null),
    fermata: () => changeBeatAt(doc, cursor, fermataToggle),
    slur: () => changeBeatsOnSelection(doc, over(cursor, cursor), cursor, slurToggle),
    hairpin: () => changeBeatsOnSelection(doc, over(cursor, cursor), cursor, hairpinToggle("crescendo")),
  };
  markings[command]!();
}

test("whatever time signatures it is given one after the other, the music sounds the same, every bar is full, and undo brings back just what there was", () => {
  fc.assert(
    fc.property(fc.array(step, { minLength: 1, maxLength: 25 }), fc.boolean(), fc.array(fc.record({ bar: fc.nat(20), timeSig: fc.constantFrom(...SIGNATURES) }), { minLength: 1, maxLength: 5 }), (steps, pickup, changes) => {
      const score = editing({ parts: ["fretted", "percussion", "grand"], bars: 6 });
      const { doc, at } = score;
      if (pickup) toggleAnacrusis(doc, at("0"));
      for (const each of steps) act(score, each);
      const undo = undoOf(doc);
      const was = [docToJson(doc)];
      for (const { bar, timeSig } of changes) {
        const ids = barIdsOf(doc);
        const before = docToJson(doc);
        const transactions = transactionsOf(doc);
        const done = setTimeSig(doc, { ...at("0"), barId: ids[bar % ids.length]! }, null, sig(timeSig));
        const { score: now, invalid } = readScore(doc);
        expect(invalid).toEqual([]);
        if (typeof done === "string" || done?.division === undefined) {
          expect([now, transactions.count]).toEqual([before, 0]);
          expect(done).not.toBe("beatsOverlap");
          continue;
        }
        expect(transactions.count).toBe(1);
        expect(flagsOf(now).filter(({ kind }) => kind === "overfull")).toEqual([]);
        const { was: old, is } = done.division;
        const long = ({ bars: [first, ...others], pickup }: typeof is) => (pickup ?? barLength(first!.timeSig)) + others.reduce((sum, bar) => sum + barLength(bar.timeSig), 0);
        expect(music(now)).toEqual(music(before, { barId: old.bars.at(-1)!.id, silence: long(is) - long(old) }));
        was.push(now);
      }
      for (let index = was.length - 2; index >= 0; index--) {
        undo.undo();
        expect(docToJson(doc)).toEqual(was[index]);
      }
    }),
    { numRuns: 200 },
  );
});
