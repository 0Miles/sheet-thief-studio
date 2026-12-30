// Ranges copied and pasted, and R over a selection (docs/spec/commands.md, 5.1 and
// 5.6): any stretch of time, over barlines and staves, pasted at any place, on real documents.
// What the clipboard holds as text: clipboard.test.ts; whole bars dropped: drop.test.ts.
import { expect, test } from "vitest";

import {
  docToJson,
  flagsOf,
  type FragmentBeat,
  fragmentOfRange,
  makeTupletAt,
  pasteRange,
  fragmentOfBars,
  fragmentSchema,
  type RangeFragment,
  repeatAt,
  type Selection,
  scoreSchema,
  setFret,
  STANDARD_GUITAR,
  toggleAnacrusis,
  writeBeat,
  selectionRange,
  deleteSelection,
} from "../src/index";
import { type Editing, editing, EIGHTH, fret, HALF, over, QUARTER, typeNotes, WHOLE, wholeBars } from "./editing";
import { accepted, beatText, transactionsOf, undoOf } from "./support";

const THREE_FOUR = { numerator: 3, denominator: 4 } as const;
const key = (pitch: number) => ({ [`n${pitch}`]: {} });

/** What a selection copies as, a range. */
function copied({ doc }: Editing, selection: Selection): RangeFragment {
  const range = fragmentOfRange(docToJson(doc), selection);
  if (range === undefined) throw new Error("nothing copied");
  return range;
}

/** The voices of a range in short, staff by staff, as `drawn` has the beats of a bar. */
function voicesOf(range: RangeFragment): string[][] {
  return range.staves.map(({ voices }) => voices.map((voice) => voice.map((beat) => beatText(beat)).join(" ")));
}

/** A range of a guitar that holds these beats. */
function guitarRange(length: string, beats: FragmentBeat[], tuning: readonly number[] = STANDARD_GUITAR): RangeFragment {
  return { kind: "range", length, staves: [{ kind: "fretted", tuning: [...tuning], voices: [beats] }] };
}

const quarter = (notes: FragmentBeat["notes"]): FragmentBeat => ({ value: 4, dots: 0, notes });

test("a range is written over the time from the cursor on, over a barline, nothing after it moved; one transaction, one undo step, and it is selected", () => {
  const score = editing({ bars: 3 });
  const { doc, at, shown } = score;
  typeNotes(doc, at("0"), [1, 2, 3, 4, 5, 6, 7, 8].map((each) => fret(each)));
  const range = copied(score, over(at("1/4"), at("1/2")));
  expect(range).toEqual(guitarRange("1/2", [quarter(fret(2)), quarter(fret(3))]));

  const before = docToJson(doc);
  const undo = undoOf(doc);
  const transactions = transactionsOf(doc);
  expect(accepted(pasteRange(doc, at("3/4"), range))).toEqual({
    written: at("3/4"),
    cursor: at("1/4", { bar: 1 }),
    selection: over(at("3/4"), at("0", { bar: 1 })),
    hints: [],
  });
  expect(transactions.count).toBe(1);
  expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 s1=2/4 | s1=3/4 s1=6/4 s1=7/4 s1=8/4 | ");
  undo.undo();
  expect(docToJson(doc)).toEqual(before);
  expect(undo.canUndo()).toBe(false);
});

test("a note pasted over a barline is tied; what goes past the end of the score is cut and told, and the cursor stays where it was written", () => {
  const { doc, at, shown } = editing();
  const half = guitarRange("1/2", [{ value: 2, dots: 0, notes: fret(9) }]);
  expect(accepted(pasteRange(doc, at("3/4"), half)).hints).toEqual([]);
  expect(shown()).toBe("_/2 _/4 s1=9/4 | ~s1=9/4 _/4 _/2");
  const cut = accepted(pasteRange(doc, at("3/4", { bar: 1 }), half));
  expect(cut.hints).toEqual(["cutAtEnd"]);
  expect(cut.cursor).toEqual(cut.written);
  expect(shown()).toBe("_/2 _/4 s1=9/4 | ~s1=9/4 _/4 _/4 s1=9/4");
  expect(flagsOf(docToJson(doc))).toEqual([]);
});

test("a beat the edge of a range goes through is not copied from the middle: cut at its end, a rest from its start", () => {
  const score = editing({ parts: ["fretted", "fretted"] });
  const { doc, at } = score;
  // Quarters above two halves.
  typeNotes(doc, at("0"), [1, 2, 3, 4].map((each) => fret(each)));
  writeBeat(doc, at("0", { part: 1 }), HALF, fret(8));
  writeBeat(doc, at("1/2", { part: 1 }), HALF, fret(9));
  // Up to the end of what stands at its last place on the second part.
  const both = copied(score, over(at("1/4"), at("1/2", { part: 1 })));
  expect(both.length).toBe("3/4");
  expect(voicesOf(both)).toEqual([["s1=2/4 s1=3/4 s1=4/4"], ["r/4 s1=9/2"]]);
  // Its ends on two parts, the first of them the last in time.
  const cut = copied(score, over(at("0", { part: 1 }), at("1/2")));
  expect(cut.length).toBe("3/4");
  expect(voicesOf(cut)).toEqual([["s1=1/4 s1=2/4 s1=3/4"], ["s1=8/2 s1=9/4"]]);
});

test("an edge inside a tuplet takes the whole tuplet with it", () => {
  const score = editing();
  const { doc, at, shown } = score;
  typeNotes(doc, at("0"), [1, 2, 3, 4].map((each) => fret(each)));
  makeTupletAt(doc, at("1/4"), QUARTER, 3);
  setFret(doc, at("5/12"), 7);
  expect(shown()).toBe("s1=1/4 s1=2/8t r/8t s1=7/8t s1=3/4 s1=4/4 | ");
  const from = copied(score, over(at("1/3"), at("1/2")));
  expect(from.length).toBe("1/2");
  expect(voicesOf(from)).toEqual([["s1=2/8t r/8t s1=7/8t s1=3/4"]]);
  const to = copied(score, over(at("0"), at("1/3")));
  expect(to.length).toBe("1/2");
  expect(voicesOf(to)).toEqual([["s1=1/4 s1=2/8t r/8t s1=7/8t"]]);
});

test("a tuplet is pasted whole or not at all: not over a barline, nor inside another tuplet; what it is pasted into the middle of goes as a whole", () => {
  const { doc, at, shown } = editing();
  const triplet = [1, 2, 3].map((each): FragmentBeat => ({ value: 8, dots: 0, tuplet: { actual: 3, normal: 2, start: "0", end: "1/4" }, notes: fret(each) }));
  const range = guitarRange("1/4", triplet);
  accepted(pasteRange(doc, at("0"), range));
  expect(shown()).toBe("s1=1/8t s1=2/8t s1=3/8t _/4 _/2 | ");

  const transactions = transactionsOf(doc);
  expect(pasteRange(doc, at("1/12"), range)).toBe("insideTuplet");
  expect(pasteRange(doc, at("7/8"), range)).toBe("tupletCrossesBar");
  // The score ends there: no room for the whole of it either.
  expect(pasteRange(doc, at("7/8", { bar: 1 }), range)).toBe("tupletCrossesBar");
  expect(transactions.count).toBe(0);

  // Over the first beat of a tuplet: all of it goes, the time of its rest is empty.
  accepted(pasteRange(doc, at("0"), guitarRange("1/8", [{ value: 8, dots: 0, notes: fret(5) }])));
  expect(shown()).toBe("s1=5/8 _/8 _/4 _/2 | ");
  expect(flagsOf(docToJson(doc))).toEqual([]);
});

test("staves and voices are pasted in step: a voice the range holds empty is emptied over its length, one it does not hold stays", () => {
  const score = editing({ parts: ["grand"] });
  const { doc, at, shown } = score;
  writeBeat(doc, at("0"), QUARTER, key(60));
  writeBeat(doc, at("1/4"), QUARTER, key(62));
  writeBeat(doc, at("0", { voice: "0:1" }), WHOLE, key(50));
  writeBeat(doc, at("1/4", { voice: "1:0" }), HALF, key(40));
  // From the right hand down to the left one, whose half ends later.
  const range = copied(score, over(at("1/4"), at("1/4", { voice: "1:0" })));
  expect(range.length).toBe("1/2");
  // The second voice of the right hand is written in, its whole note starts before the range: silent here.
  expect(voicesOf(range)).toEqual([["n62/4", ""], ["n40/2"]]);

  writeBeat(doc, at("0", { bar: 1, voice: "0:1" }), WHOLE, key(70));
  writeBeat(doc, at("0", { bar: 1, voice: "1:1" }), WHOLE, key(30));
  accepted(pasteRange(doc, at("0", { bar: 1 }), range));
  const second = (voice: string) => shown({ voice }).split(" | ")[1];
  expect(second("0:0")).toBe("n62/4 _/4 _/2");
  // What is left of the whole note is what sounds after the range.
  expect(second("0:1")).toBe("_/2 n70/2");
  expect(second("1:0")).toBe("n40/2 _/2");
  expect(second("1:1")).toBe("n30/1");
});

test("a range goes only where all of it can: enough staves below, each of its kind, with the strings it uses; refused, nothing is written", () => {
  const { doc, at } = editing({ parts: ["grand", "fretted", "percussion"] });
  const seven = [70, ...STANDARD_GUITAR];
  const grand: RangeFragment = { kind: "range", length: "1/4", staves: [{ kind: "pitched", voices: [[quarter(key(60))]] }, { kind: "pitched", voices: [[quarter(key(40))]] }] };
  const transactions = transactionsOf(doc);
  // The second staff of the range would come to the guitar, then to nothing.
  expect(pasteRange(doc, at("0", { voice: "1:0" }), grand)).toBe("otherKind");
  expect(pasteRange(doc, at("0", { part: 2 }), grand)).toBe("notEnoughStaves");
  expect(pasteRange(doc, at("0", { part: 1 }), guitarRange("1/4", [quarter(fret(1, 7))], seven))).toBe("tooManyStrings");
  // A grace note counts as any.
  const graced: FragmentBeat = { ...quarter({}), grace: { type: "acciaccatura", notes: fret(1, 7) } };
  expect(pasteRange(doc, at("0", { part: 1 }), guitarRange("1/4", [graced], seven))).toBe("tooManyStrings");
  expect(pasteRange(doc, { ...at("0", { part: 1 }), barId: "gone" }, guitarRange("1/4", [quarter(fret(1))]))).toBe("gone");
  expect(pasteRange(doc, { ...at("0"), partId: "gone" }, grand)).toBe("gone");
  expect(pasteRange(doc, at("0"), { ...grand, length: "0" })).toBe("invalid");
  expect(pasteRange(doc, at("0", { part: 1 }), guitarRange("1/4", [{ ...quarter(fret(1)), at: "0" } as FragmentBeat]))).toBe("invalid");
  expect(transactions.count).toBe(0);

  // Another tuning, or strings it does not use: the frets as they are, told.
  expect(accepted(pasteRange(doc, at("0", { part: 1 }), guitarRange("1/4", [quarter(fret(1))], seven))).hints).toEqual(["tuningDiffers"]);
});

test("a range holds the marks of its beats, but no tie from before it and no slur past its end", () => {
  const score = editing({ bars: 3 });
  const { doc, at } = score;
  const diagram = { frets: [0, 1, 2, 2, 0, -1], firstFret: 1 };
  writeBeat(doc, at("3/4"), HALF, fret(5), { dynamic: "ff" });
  writeBeat(doc, at("1/4", { bar: 1 }), QUARTER, fret(6), { slur: true, text: "Solo", chord: { name: "Am", diagram }, lyric: "la" });
  writeBeat(doc, at("1/2", { bar: 1 }), QUARTER, fret(6));
  expect(copied(score, over(at("0", { bar: 1 }), at("1/4", { bar: 1 })))).toEqual(guitarRange("1/2", [quarter(fret(5)), { ...quarter(fret(6)), text: "Solo", chord: { name: "Am", diagram }, lyric: "la" }]));
  const whole = copied(score, over(at("3/4"), at("1/2", { bar: 1 })));
  expect(whole).toEqual(
    guitarRange("1", [
      { ...quarter(fret(5)), dynamic: "ff" },
      quarter({ s1: { fret: 5, tie: true } }),
      { ...quarter(fret(6)), slur: true, text: "Solo", chord: { name: "Am", diagram }, lyric: "la" },
      quarter(fret(6)),
    ]),
  );
  // And pasting gives all of it back.
  accepted(pasteRange(doc, at("0", { bar: 2 }), whole));
  expect(copied(score, wholeBars(at("0", { bar: 2 })))).toEqual(whole);
});

test("the time nothing is written in is copied as rests; a bar pasted as nothing but rests is left empty", () => {
  const score = editing({ parts: ["fretted", "fretted"], bars: 4, timeSig: THREE_FOUR });
  const { doc, at, shown } = score;
  writeBeat(doc, at("0"), QUARTER, fret(1));
  writeBeat(doc, at("1/2", { bar: 2 }), QUARTER, fret(2));
  const range = copied(score, wholeBars(at("0"), at("0", { bar: 2, part: 1 })));
  expect(range.length).toBe("9/4");
  expect(range.staves[1]!.voices).toEqual([[]]);

  const other = editing({ parts: ["fretted", "fretted"], bars: 4, timeSig: THREE_FOUR });
  accepted(pasteRange(other.doc, other.at("0", { bar: 1 }), range));
  const [empty, first, second, third] = other.shown().split(" | ");
  expect(empty).toBe(shown().split(" | ")[1]);
  expect(first).toMatch(/^s1=1\/4 /);
  expect(second).toBe(empty);
  expect(other.stored({ bar: 2 }).size).toBe(0);
  expect(third).toMatch(/ s1=2\/4$/);
  expect(flagsOf(docToJson(other.doc))).toEqual([]);
});

test("a pickup bar is as long in a range as what is in it", () => {
  const score = editing();
  const { doc, at } = score;
  toggleAnacrusis(doc, at("0"));
  writeBeat(doc, at("0"), QUARTER, fret(1));
  writeBeat(doc, at("0", { bar: 1 }), QUARTER, fret(2));
  expect(copied(score, over(at("0"), at("0", { bar: 1 })))).toEqual(guitarRange("1/2", [quarter(fret(1)), quarter(fret(2))]));
});

test("R over a selection writes it again right after it, and again after that, until the score ends", () => {
  const { doc, at, shown } = editing();
  writeBeat(doc, at("0"), QUARTER, fret(1));
  writeBeat(doc, at("1/4"), EIGHTH, fret(2, 3));
  const undo = undoOf(doc);
  const cursor = at("1/4", { line: 3 });
  let repeated = accepted(repeatAt(doc, cursor, over(at("0"), at("1/4")))!);
  expect(shown()).toBe("s1=1/4 s3=2/8 s1=1/4 s3=2/8 _/4 | ");
  expect(repeated.selection).toEqual(over(at("3/8"), at("5/8")));
  // The cursor keeps its string.
  expect(repeated.written).toEqual(at("3/8", { line: 3 }));

  repeated = accepted(repeatAt(doc, repeated.cursor, repeated.selection)!);
  expect(shown()).toBe("s1=1/4 s3=2/8 s1=1/4 s3=2/8 s1=1/4 | s3=2/8 _/8 _/4 _/2");
  undo.undo();
  expect(shown()).toBe("s1=1/4 s3=2/8 s1=1/4 s3=2/8 _/4 | ");
  undo.redo();
  const hints: string[][] = [];
  for (let next = repeatAt(doc, repeated.cursor, repeated.selection); next !== null; next = repeatAt(doc, repeated.cursor, repeated.selection)) {
    repeated = accepted(next);
    hints.push(repeated.hints);
  }
  // Two bars hold five times its three eighths, and one eighth more.
  expect(hints).toEqual([[], [], ["cutAtEnd"]]);
  expect(shown()).toBe("s1=1/4 s3=2/8 s1=1/4 s3=2/8 s1=1/4 | s3=2/8 s1=1/4 s3=2/8 s1=1/4 s3=2/8 s1=1/8");
  expect(flagsOf(docToJson(doc))).toEqual([]);
});

test("R over several staves repeats them in step; without a selection only the beat at the cursor", () => {
  const { doc, at, shown } = editing({ parts: ["grand"] });
  writeBeat(doc, at("0"), QUARTER, key(60));
  writeBeat(doc, at("0", { voice: "1:0" }), HALF, key(40));
  accepted(repeatAt(doc, at("0"), over(at("0"), at("0", { voice: "1:0" })))!);
  expect(shown()).toBe("n60/4 _/4 n60/4 _/4 | ");
  expect(shown({ voice: "1:0" })).toBe("n40/2 n40/2 | ");
  const repeated = accepted(repeatAt(doc, at("0"), null)!);
  expect(repeated.selection).toBeNull();
  expect(shown()).toBe("n60/4 n60/4 n60/4 _/4 | ");
  expect(shown({ voice: "1:0" })).toBe("n40/2 n40/2 | ");
});

/** A guitar with four quarters in its first bar, and a keyboard with one note there. */
function guitarAndKeys() {
  const score = editing({ parts: ["fretted", "pitched"] });
  typeNotes(score.doc, score.at("0"), [1, 2, 3, 4].map((each) => fret(each)));
  writeBeat(score.doc, score.at("0", { part: 1 }), QUARTER, key(40));
  return score;
}

test("what is pasted is selected and no more, on a last staff nothing is written in either", () => {
  const score = guitarAndKeys();
  const { doc, at, shown } = score;
  const selection = over(at("1/2"), at("1/2", { part: 1 }));
  const range = copied(score, selection);
  expect(range.length).toBe("1/2");
  typeNotes(doc, at("0", { bar: 1 }), [fret(7), fret(8)]);
  const pasted = accepted(pasteRange(doc, at("1/2", { bar: 1 }), range));
  expect(selectionRange(doc, pasted.selection!)).toMatchObject({ from: { at: "1/2" }, to: { at: "1" }, staves: { length: 2 } });
  deleteSelection(doc, pasted.selection!, at("0"));
  expect(shown().split(" | ")[1]).toBe("s1=7/4 s1=8/4 r/4 r/4");
});

test("R over staves of which the last is silent goes on right after what it wrote, again and again", () => {
  const { doc, at, shown } = guitarAndKeys();
  const first = repeatAt(doc, at("1/2"), over(at("1/2"), at("1/2", { part: 1 })));
  if (first === null || typeof first === "string") throw new Error("not repeated");
  expect(selectionRange(doc, first.selection!)).toMatchObject({ from: { at: "0" }, to: { at: "1/2" } });
  repeatAt(doc, first.cursor, first.selection);
  expect(shown().split(" | ")[1]).toBe("s1=3/4 s1=4/4 s1=3/4 s1=4/4");
});

test("a beat stored however far past any bar is copied right after the longest one, in a phrase of bars, a range and a pickup bar alike, not after a rest for every bar of the way", () => {
  for (const pickup of [false, true]) {
    const { doc, at, barIds } = editing({ parts: ["pitched"], bars: 1 });
    writeBeat(doc, at("0"), QUARTER, key(60));
    if (pickup) toggleAnacrusis(doc, at("0"));
    const score = docToJson(doc);
    const voice = score.parts[0]!.content[barIds[0]!]!["0:0"]!;
    // As an import may have it: two eighths, millions of bars on.
    voice.push({ at: "1000000001/2", value: 8, dots: 0, notes: key(62) }, { at: "1000000005/2", value: 8, dots: 0, notes: key(64) });
    expect(scoreSchema.safeParse(score).success).toBe(true);
    const bars = fragmentOfBars(score, { partId: score.parts[0]!.id, anchorBarId: barIds[0]!, focusBarId: barIds[0]! });
    const range = fragmentOfRange(score, wholeBars(at("0")));
    for (const fragment of [bars, range]) expect(fragmentSchema.safeParse(fragment).error?.issues ?? []).toEqual([]);
    for (const beats of [bars!.bars[0]!.voices["0:0"]!, range!.staves[0]!.voices[0]!]) {
      expect(beats.flatMap(({ notes }) => Object.keys(notes))).toEqual(["n60", "n62", "n64"]);
      expect(beats.length).toBeLessThan(50);
    }
  }
});
