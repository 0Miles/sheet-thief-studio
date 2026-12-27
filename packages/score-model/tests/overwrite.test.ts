// Writing over the time of a voice (docs/spec/commands.md, 5.1), alone and by two
// members at once (docs/adr/0007).
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  addNotes,
  barLength,
  type BeatJSON,
  changeBeatAt,
  changeLengthAt,
  type Cursor,
  docToJson,
  filledBeats,
  flagsOf,
  graceToggle,
  lengthOf,
  makeTupletAt,
  MAX_VALUE_DEPTH,
  type NoteJSON,
  placesOf,
  positionKey,
  positionOf,
  setDynamic,
  setFret,
  setText,
  type TimeSignature,
  UNITS,
  writeBeat,
  writeTied,
} from "../src/index";
import { apart, EIGHTH, editing, fret, HALF, QUARTER, typeNotes, WHOLE } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

const FOUR: TimeSignature = { numerator: 4, denominator: 4 };

/** The bars of a voice whose beats overlap, or go past the end of their bar. */
const overfull = (doc: Y.Doc) => flagsOf(docToJson(doc)).filter((flag) => flag.kind === "overfull");

describe("overwriting", () => {
  test("a note in an empty bar leaves rests nobody wrote around it, and typing goes on after it", () => {
    const { doc, at, shown } = editing();
    expect(writeBeat(doc, at("1/4"), QUARTER, fret(5))).toEqual({ cursor: at("1/2"), written: at("1/4") });
    expect(shown()).toBe("_/4 s1=5/4 _/2 | ");
    expect(beatsOf(doc, at("0"))).toEqual([{ at: "1/4", value: 4, dots: 0, notes: { s1: { fret: 5 } } }]);
  });

  test("a note takes the place of what it covers; what it covers in part keeps its notes for the rest of its time", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1), fret(2)], HALF);
    // A quarter over the start of a half leaves the other quarter of it, sounding.
    writeBeat(doc, at("0"), QUARTER, fret(3));
    expect(shown()).toBe("s1=3/4 s1=1/4 s1=2/2");
    // A half over the end of nothing and the start of another half.
    writeBeat(doc, at("1/4"), HALF, fret(4));
    expect(shown()).toBe("s1=3/4 s1=4/2 s1=2/4");
    writeBeat(doc, at("0"), WHOLE, fret(5));
    expect(shown()).toBe("s1=5/1");
  });

  test("a note over the end of a longer one makes that one shorter", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("0"), HALF, { s1: { fret: 7, accent: true } });
    writeBeat(doc, at("1/4"), HALF, fret(9));
    expect(shown()).toBe("s1=7/4 s1=9/2 _/4");
    expect(beatsOf(doc, at("0"))[0]!.notes).toEqual({ s1: { fret: 7, accent: true } });
  });

  test("a note in the middle of a long one leaves what is before and after it; a length no one beat lasts is tied", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("0"), WHOLE, fret(7));
    writeBeat(doc, at("1/4"), QUARTER, fret(9));
    expect(shown()).toBe("s1=7/4 s1=9/4 s1=7/2");
    writeBeat(doc, at("0"), WHOLE, { s1: { fret: 7, accent: true }, s2: { dead: true }, s3: { fret: 5, dead: true } });
    writeBeat(doc, at("3/4"), QUARTER, fret(9));
    // A dead note is over at once, fret or not: nothing of it goes on.
    expect(shown()).toBe("s1=7+s2x+s3=5x/2 ~s1=7/4 s1=9/4");
  });

  test("a rest is written over as a note is, and what is left of a stored one is a rest nobody wrote", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("0"), HALF, {});
    writeBeat(doc, at("0"), QUARTER, fret(1));
    expect(shown()).toBe("s1=1/4 _/4 _/2");
    writeBeat(doc, at("0"), QUARTER, {});
    expect(shown()).toBe("r/4 _/4 _/2");
  });

  test("a note longer than the bar goes on tied into the next, without what is played only as it starts", () => {
    const { doc, at, shown } = editing();
    const written = writeBeat(doc, at("3/4"), HALF, { s1: { fret: 5, accent: true, letRing: true } });
    expect(shown()).toBe("_/2 _/4 s1=5/4 | ~s1=5/4 _/4 _/2");
    expect(beatsOf(doc, at("0", { bar: 1 }))[0]!.notes).toEqual({ s1: { fret: 5, tie: true } });
    expect(written).toEqual({ cursor: at("1/4", { bar: 1 }), written: at("3/4") });
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("it goes on over as many bars as it lasts", () => {
    const { doc, at, shown } = editing({ bars: 4, timeSig: { numerator: 1, denominator: 4 } });
    writeBeat(doc, at("0"), { value: 2, dots: 1 }, fret(5));
    expect(shown()).toBe("s1=5/4 | ~s1=5/4 | ~s1=5/4 | ");
  });

  test("a note on a staff goes on tied as it is spelled", () => {
    const { doc, at } = editing({ parts: ["pitched"] });
    writeBeat(doc, at("3/4"), HALF, { n61: { spell: "Db", staccato: true } });
    expect(beatsOf(doc, at("0", { bar: 1 }))[0]!.notes).toEqual({ n61: { spell: "Db", tie: true } });
  });

  test("a note too long for the bar takes the place of what the next bar holds, up to where it ends", () => {
    const { doc, at, shown } = editing();
    typeNotes(doc, at("0", { bar: 1 }), [fret(1), fret(2)], HALF);
    writeBeat(doc, at("3/4"), HALF, fret(5));
    expect(shown()).toBe("_/2 _/4 s1=5/4 | ~s1=5/4 s1=1/4 s1=2/2");
  });

  test("it stops at the end of the score: no bar is added, and the cursor stays on it", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    expect(writeBeat(doc, at("1/2"), WHOLE, fret(5))).toEqual({ cursor: at("1/2"), written: at("1/2") });
    expect(shown()).toBe("_/2 s1=5/2");
    expect(docToJson(doc).bars).toHaveLength(1);
  });

  test("a rest is stored as one, and drums go on into the next bar tied, as any notes do", () => {
    const { doc, at, shown } = editing({ parts: ["percussion"] });
    writeBeat(doc, at("0"), QUARTER, {});
    writeBeat(doc, at("3/4"), HALF, { p38: {} });
    expect(shown()).toBe("r/4 _/4 _/4 p38/4 | ~p38/4 _/4 _/2");
  });

  test("in a compound meter a length is split where the dotted beats are", () => {
    const { doc, at, shown } = editing({ timeSig: { numerator: 6, denominator: 8 } });
    writeBeat(doc, at("1/8"), EIGHTH, fret(1));
    expect(shown()).toBe("_/8 s1=1/8 _/8 _/4. | ");
    writeBeat(doc, at("3/8"), WHOLE, fret(2));
    expect(shown()).toBe("_/8 s1=1/8 _/8 s1=2/4. | ~s1=2/4. ~s1=2/4 _/8");
  });

  test("a voice nothing is written in draws nothing; written in, its other time in that bar is rests", () => {
    const { doc, at, shown } = editing({ parts: ["pitched"] });
    typeNotes(doc, at("0"), [{ n60: {} }], WHOLE);
    expect(shown({ voice: "0:1" })).toBe(" | ");
    writeBeat(doc, at("1/2", { voice: "0:1" }), QUARTER, { n48: {} });
    expect(shown({ voice: "0:1" })).toBe("_/2 n48/4 _/4 | ");
    expect(shown()).toBe("n60/1 | ");
  });

  test("a beat written over keeps its markings but its grace chord, in one step to undo", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("0"), QUARTER, fret(1));
    changeBeatAt(doc, at("0"), setDynamic("mf"));
    changeBeatAt(doc, at("0"), graceToggle("acciaccatura"));
    const undo = undoOf(doc);
    const before = docToJson(doc);
    const transactions = transactionsOf(doc);
    writeBeat(doc, at("0"), HALF, fret(2));
    expect(transactions.count).toBe(1);
    expect(beatsOf(doc, at("0"))).toEqual([{ at: "0", value: 2, dots: 0, dynamic: "mf", notes: { s1: { fret: 2 } } }]);
    undo.undo();
    expect(docToJson(doc)).toEqual(before);
    expect(shown()).toBe("s1=1/4 _/4 _/2 | ");
  });

  test("markings given are exactly what the beat holds then; one the kind of part has not is refused", () => {
    const { doc, at } = editing({ parts: ["fretted", "percussion"] });
    writeBeat(doc, at("0"), QUARTER, fret(1));
    setText(doc, at("0"), "Am");
    writeBeat(doc, at("0"), QUARTER, fret(1), { dynamic: "ff", stroke: "up" });
    expect(beatsOf(doc, at("0"))).toEqual([{ at: "0", value: 4, dots: 0, dynamic: "ff", stroke: "up", notes: { s1: { fret: 1 } } }]);
    const transactions = transactionsOf(doc);
    expect(writeBeat(doc, at("0", { part: 1 }), QUARTER, { p38: {} }, { stroke: "up" })).toBeNull();
    expect(transactions.count).toBe(0);
  });

  test("the time left of a beat under a hairpin stays under it, and a slur from the beat goes on from the last of it", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), WHOLE, fret(1), { hairpin: "crescendo", slur: true, dynamic: "p" });
    writeBeat(doc, at("0", { bar: 1 }), WHOLE, fret(2));
    const lines = () => beatsOf(doc, at("0")).map(({ at: place, hairpin, slur, dynamic }) => [place, hairpin, slur, dynamic]);
    // The start of it written over: the new note is on the beat that was there, and so holds what it did.
    writeBeat(doc, at("0"), QUARTER, fret(3));
    expect(lines()).toEqual([
      ["0", "crescendo", true, "p"],
      ["1/4", "crescendo", true, undefined],
      ["1/2", "crescendo", true, undefined],
    ]);
    // Its end written over: what is left takes two beats.
    writeBeat(doc, at("0"), WHOLE, fret(1), { hairpin: "crescendo", slur: true });
    writeBeat(doc, at("3/4"), QUARTER, fret(4));
    expect(lines()).toEqual([
      ["0", "crescendo", true, undefined],
      ["1/2", "crescendo", true, undefined],
      ["3/4", undefined, undefined, undefined],
    ]);
  });

  test("an empty second voice takes no beat where only a tuplet of the first has a place", () => {
    const { doc, at, stored } = editing({ parts: ["percussion"], bars: 1 });
    // Eight 16ths over a dotted quarter, one of them halved: its second half starts between two 64ths.
    makeTupletAt(doc, at("0"), { value: 4, dots: 1 }, 8);
    changeLengthAt(doc, at("3/64"), { value: 32 });
    const second = at("9/128", { voice: "0:1" });
    expect(placesOf(doc, second)).toContain("9/128");
    expect(writeBeat(doc, second, QUARTER, { p38: {} })).toBeNull();
    expect(addNotes(doc, second, { p38: {} })).toBe(false);
    expect(makeTupletAt(doc, second, QUARTER, 3)).toBe("insideTuplet");
    expect(stored({ voice: "0:1" }).size).toBe(0);
    expect(writeBeat(doc, { ...second, at: "3/64" }, QUARTER, { p38: {} })).not.toBeNull();
  });

  test("where no beat can start, nothing changes: past the bar, off the plain positions, a voice, bar or part that is not there", () => {
    const { doc, at, shown } = editing();
    const transactions = transactionsOf(doc);
    const gone: Cursor[] = [at("1"), at("2/8"), at("nowhere"), at("1/12"), at("0", { voice: "3:0" }), { ...at("0"), barId: "gone" }, { ...at("0"), partId: "gone" }];
    for (const place of gone) expect(writeBeat(doc, place, QUARTER, fret(1))).toBeNull();
    expect(transactions.count).toBe(0);
    expect(shown()).toBe(" | ");
  });

  test("a note nested deeper than a value may be is not written, nor what is written with it", () => {
    const { doc, at } = editing();
    let deep: unknown = 1;
    for (let depth = 0; depth <= MAX_VALUE_DEPTH; depth++) deep = { deep };
    const transactions = transactionsOf(doc);
    const notes = { ...fret(1), s2: { fret: 2, future: deep } as NoteJSON };
    expect(writeBeat(doc, at("0"), QUARTER, notes)).toBeNull();
    expect(addNotes(doc, at("0"), notes)).toBe(false);
    expect(transactions.count).toBe(0);
  });

  test("a beat reading leaves out is written over as if nothing were there; one elsewhere stays as it is", () => {
    const { doc, at, shown, stored } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3), fret(4)]);
    // A dynamic no version has: the beats are left out when read.
    for (const key of ["0", "1/4", "3/4"]) stored().get(key)!.set("dynamic", "loud");
    writeBeat(doc, at("0"), HALF, fret(7));
    expect(shown()).toBe("s1=7/2 s1=3/4 _/4");
    expect([...stored().keys()].sort()).toEqual(["0", "1/2", "3/4"]);
  });
});

describe("ties over what is written", () => {
  test("what is left of a tied note is no longer tied: what it went on from is gone", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), { value: 2, dots: 1 }, fret(5));
    expect(shown()).toBe("_/2 _/4 s1=5/4 | ~s1=5/2 _/2");
    writeBeat(doc, at("0", { bar: 1 }), QUARTER, fret(6));
    expect(shown()).toBe("_/2 _/4 s1=5/4 | s1=6/4 s1=5/4 _/2");
  });

  test("the start of a tied note written over leaves the rest of it a note of its own", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), HALF, fret(5));
    writeBeat(doc, at("3/4"), QUARTER, {});
    expect(shown()).toBe("_/2 _/4 r/4 | s1=5/4 _/4 _/2");
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("a note written before a tied one of the same fret keeps the tie: it goes on from the new one", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("3/4"), HALF, fret(5));
    writeBeat(doc, at("3/4"), QUARTER, { s1: { fret: 5, accent: true } });
    expect(shown()).toBe("_/2 _/4 s1=5/4 | ~s1=5/4 _/4 _/2");
  });

  test("T in input mode writes the notes before the cursor once more, tied, for the duration selected", () => {
    const { doc, at, shown } = editing();
    const { cursor } = writeBeat(doc, at("0"), QUARTER, { s1: { fret: 5, accent: true }, s2: { fret: 6 }, s3: { dead: true } })!;
    expect(writeTied(doc, cursor, EIGHTH)).toEqual({ cursor: at("3/8"), written: at("1/4") });
    expect(shown()).toBe("s1=5+s2=6+s3x/4 ~s1=5+~s2=6/8 _/8 _/2 | ");
    expect(flagsOf(docToJson(doc))).toEqual([]);
    // Over the barline too.
    writeBeat(doc, at("3/4"), QUARTER, fret(9));
    writeTied(doc, at("0", { bar: 1 }), WHOLE);
    expect(shown()).toBe("s1=5+s2=6+s3x/4 ~s1=5+~s2=6/8 _/8 _/4 s1=9/4 | ~s1=9/1");
  });

  test("T in input mode writes nothing after a rest or at the start of the score; on drums it ties as anywhere", () => {
    const { doc, at, shown } = editing({ parts: ["fretted", "percussion"] });
    writeBeat(doc, at("0", { part: 1 }), QUARTER, { p38: {} });
    const transactions = transactionsOf(doc);
    expect(writeTied(doc, at("0"), QUARTER)).toBeNull();
    expect(writeTied(doc, at("0", { bar: 1 }), QUARTER)).toBeNull();
    expect(transactions.count).toBe(0);
    expect(writeTied(doc, at("1/4", { part: 1 }), QUARTER)).not.toBeNull();
    expect(shown({ part: 1 })).toBe("p38/4 ~p38/4 _/2 | ");
  });
});

describe("adding to a chord", () => {
  test("notes are added to the beat at the cursor, which keeps its length and its markings; one with the same key is replaced", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), HALF, fret(1), { dynamic: "f" });
    const transactions = transactionsOf(doc);
    expect(addNotes(doc, at("0"), { ...fret(9), ...fret(2, 3) })).toBe(true);
    expect(transactions.count).toBe(1);
    expect(beatsOf(doc, at("0"))).toEqual([{ at: "0", value: 2, dots: 0, dynamic: "f", notes: { s1: { fret: 9 }, s3: { fret: 2 } } }]);
  });

  test("where nothing is written they make a beat as long as the rest drawn there", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("1/4"), QUARTER, fret(1));
    expect(addNotes(doc, at("1/2"), fret(3))).toBe(true);
    expect(shown()).toBe("_/4 s1=1/4 s1=3/2 | ");
    // A whole bar of 5/4 is no one beat.
    const five = editing({ timeSig: { numerator: 5, denominator: 4 } });
    addNotes(five.doc, five.at("0"), fret(3));
    expect(five.shown()).toBe("s1=3/1 ~s1=3/4 | ");
    expect(flagsOf(docToJson(five.doc))).toEqual([]);
  });

  test("where no beat or rest starts, and with no notes, nothing is added", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), HALF, fret(1));
    const transactions = transactionsOf(doc);
    expect(addNotes(doc, at("1/4"), fret(3))).toBe(false);
    expect(addNotes(doc, at("0"), {})).toBe(false);
    expect(transactions.count).toBe(0);
  });
});

describe("two members at once", () => {
  test("each in their own part of an empty bar: both are kept, and the bar is full", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    const docs = apart(
      doc,
      (mine) => typeNotes(mine, at("0"), [fret(1), fret(2)]),
      (theirs) => typeNotes(theirs, at("1/2"), [fret(3), fret(4)]),
    );
    for (const each of docs) expect(shown({}, each)).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4");
  });

  test("on one beat already there: notes on different strings are both kept, and so are a note and a marking", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), QUARTER, {});
    const docs = apart(
      doc,
      (mine) => writeBeat(mine, at("0"), QUARTER, fret(1)),
      (theirs) => writeBeat(theirs, at("0"), QUARTER, fret(2, 2)),
      (third) => changeBeatAt(third, at("0"), setDynamic("ff")),
    );
    for (const each of docs) expect(beatsOf(each, at("0"))[0]).toMatchObject({ dynamic: "ff", notes: { s1: { fret: 1 }, s2: { fret: 2 } } });
  });

  test("on the same empty place: one of them is kept, the same for both", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    const [one, other] = apart(
      doc,
      (mine) => writeBeat(mine, at("0"), QUARTER, fret(1)),
      (theirs) => writeBeat(theirs, at("0"), QUARTER, fret(2)),
    );
    expect(shown({}, one)).toMatch(/^s1=[12]\/4 _\/4 _\/2$/);
    expect(shown({}, other)).toBe(shown({}, one));
  });

  test("over one another: both are kept and flagged, and the next write there puts it right", () => {
    const { doc, at, barIds, partIds, shown } = editing({ bars: 1 });
    const [mine] = apart(
      doc,
      (each) => writeBeat(each, at("0"), HALF, fret(1)),
      (each) => writeBeat(each, at("1/4"), QUARTER, fret(2)),
    );
    expect(beatsOf(mine!, at("0")).map((beat) => beat.notes.s1!.fret)).toEqual([1, 2]);
    expect(overfull(mine!)).toEqual([{ kind: "overfull", partId: partIds[0], barId: barIds[0], voice: "0:0" }]);
    writeBeat(mine!, at("0"), QUARTER, fret(3));
    expect(shown({}, mine)).toBe("s1=3/4 s1=2/4 _/2");
    expect(overfull(mine!)).toEqual([]);
  });

  /** A bar with a triplet over it, or over its first quarter, whose first beat another member made a plain one of some length at the same time. */
  function brokenTuplet(over: typeof WHOLE, plain: typeof WHOLE) {
    const made = editing({ bars: 1 });
    makeTupletAt(made.doc, made.at("0"), over, 3);
    const first = made.stored().get("0")!;
    made.doc.transact(() => {
      first.delete("tuplet");
      first.set("value", plain.value);
      first.set("dots", plain.dots ?? 0);
    }, "another");
    return made;
  }

  test("what is left of a tuplet has rests before it up to its beats, whatever is written where the rest of it was: the bar is full", () => {
    for (const plain of [{ value: 32 }, { value: 32, dots: 1 }, { value: 8 }, { value: 4 }] as const) {
      const { doc, at } = brokenTuplet(WHOLE, plain);
      const [bar] = docToJson(doc).bars;
      const beats = filledBeats(beatsOf(doc, at("0")), bar!);
      expect(beats.reduce((sum, beat) => sum + lengthOf(beat), 0)).toBe(barLength(FOUR));
      expect(beats.filter(({ gap }) => !gap).map((beat) => beat.at)).toEqual(["0", "1/3", "2/3"]);
      // One after the other, with nothing between.
      beats.reduce((end, beat) => (expect(beat.at).toBe(positionKey(end)), end + lengthOf(beat)), 0);
    }
  });

  test("of a beat over what is left of a tuplet, a write into that makes the tuplet whole again, with no plain beat inside it", () => {
    const { doc, at, shown } = brokenTuplet(QUARTER, WHOLE);
    expect(overfull(doc)).toHaveLength(1);
    setFret(doc, at("0"), 5);
    // Into the time the triplet's second beat takes of the whole note.
    writeBeat(doc, at("1/12"), EIGHTH, fret(7));
    expect(shown()).toBe("s1=5/8t s1=7/8t r/8t _/4 _/2");
    writeBeat(doc, at("0"), WHOLE, fret(9));
    expect(shown()).toBe("s1=9/4t ~s1=9/8t _/4 _/2");
    expect(overfull(doc)).toEqual([]);
  });

  test("undo takes back what this member wrote, and leaves what another wrote elsewhere in the bar", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    const undo = undoOf(doc);
    writeBeat(doc, at("0"), QUARTER, fret(1));
    const theirs = new Y.Doc();
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(doc));
    writeBeat(theirs, at("1/2"), QUARTER, fret(2));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(theirs));
    undo.undo();
    expect(shown()).toBe("_/2 s1=2/4 _/4");
  });
});

const typedDuration = fc.record({ value: fc.constantFrom(1 as const, 2 as const, 4 as const, 8 as const, 16 as const), dots: fc.constantFrom(0 as const, 1 as const) });
const step = fc.record({ bar: fc.nat(2), place: fc.nat(40), duration: typedDuration, actual: fc.constantFrom(0, 0, 0, 2, 3, 5, 6, 7), change: fc.boolean() });

/** The time a voice takes, its rests among it. */
const lengthShown = (beats: BeatJSON[], timeSig: TimeSignature) => filledBeats(beats, { timeSig }).reduce((sum, beat) => sum + lengthOf(beat), 0);

test("whatever is written, every bar stays exactly full, with nothing over anything", () => {
  fc.assert(
    fc.property(fc.constantFrom<TimeSignature>(FOUR, { numerator: 3, denominator: 4 }, { numerator: 6, denominator: 8 }, { numerator: 7, denominator: 8 }), fc.array(step, { minLength: 1, maxLength: 25 }), (timeSig, steps) => {
      const { doc, at } = editing({ bars: 3, timeSig });
      steps.forEach(({ bar, place, duration, actual, change }, index) => {
        const places = placesOf(doc, at("0", { bar }));
        const where = at(places[place % places.length]!, { bar });
        if (actual > 0) makeTupletAt(doc, where, duration, actual);
        else if (change) changeLengthAt(doc, where, duration);
        else expect(writeBeat(doc, where, duration, fret(index % 24))).not.toBeNull();
        expect(overfull(doc)).toEqual([]);
        for (const each of [0, 1, 2]) {
          const beats = beatsOf(doc, at("0", { bar: each }));
          if (beats.length > 0) expect(lengthShown(beats, timeSig)).toBe(barLength(timeSig));
        }
      });
    }),
    { numRuns: 300 },
  );
});

/** What sounds in a bar: for each 16th, the frets of the beat it is in; null in a rest. */
function soundOf(doc: Y.Doc, cursor: Cursor): (number | null)[] {
  return Array.from({ length: 16 }, (_, index) => {
    const time = (UNITS / 16) * index;
    const beat = beatsOf(doc, cursor).filter((each) => positionOf(each.at)! <= time && time < positionOf(each.at)! + lengthOf(each)).at(-1);
    return beat?.notes.s1?.fret ?? null;
  });
}

test("a write changes what sounds in its own time and nowhere else", () => {
  const write = fc.record({ at: fc.nat(15), duration: typedDuration });
  fc.assert(
    fc.property(fc.array(write, { maxLength: 6 }), write, (before, last) => {
      const { doc, at } = editing({ bars: 1 });
      const place = ({ at: sixteenth }: { at: number }) => at(positionKey((UNITS / 16) * sixteenth));
      before.forEach((each, index) => writeBeat(doc, place(each), each.duration, fret(index)));
      const was = soundOf(doc, at("0"));
      writeBeat(doc, place(last), last.duration, fret(20));
      // A dotted 16th ends in the middle of the 16th after it: that one starts with it.
      const end = Math.ceil(last.at + lengthOf(last.duration) / (UNITS / 16));
      const starts = last.at;
      expect(soundOf(doc, at("0"))).toEqual(was.map((sound, index) => (index >= starts && index < end ? 20 : sound)));
    }),
    { numRuns: 300 },
  );
});

test("members writing apart in a bar end with the same bar, and each keeps what they wrote where the other wrote nothing", () => {
  const writes = fc.array(fc.record({ at: fc.nat(7), length: fc.constantFrom(1, 2) }), { maxLength: 5 });
  fc.assert(
    fc.property(writes, writes, (ones, others) => {
      const { doc, at } = editing({ bars: 1 });
      // Each in their own half of the bar: nothing they write is in the other's time.
      const write = (steps: typeof ones, first: number, half: number) => (each: Y.Doc) =>
        steps.forEach(({ at: sixteenth, length }, index) => writeBeat(each, at(positionKey((UNITS / 16) * (half * 8 + Math.min(sixteenth, 8 - length)))), length === 1 ? { value: 16 } : EIGHTH, fret(first + index)));
      const [mine, theirs] = apart(doc, write(ones, 0, 0), write(others, 12, 1)) as [Y.Doc, Y.Doc];
      expect(docToJson(theirs)).toEqual(docToJson(mine));
      const alone = [write(ones, 0, 0), write(others, 12, 1)].map((change) => {
        const [each] = apart(doc, change);
        return soundOf(each!, at("0"));
      });
      expect(soundOf(mine, at("0"))).toEqual([...alone[0]!.slice(0, 8), ...alone[1]!.slice(8)]);
      expect(overfull(mine)).toEqual([]);
    }),
    { numRuns: 300 },
  );
});

test("members writing over one another anywhere end with the same score", () => {
  const writes = fc.array(fc.record({ at: fc.nat(15), duration: typedDuration }), { maxLength: 6 });
  fc.assert(
    fc.property(writes, writes, (ones, others) => {
      const { doc, at } = editing();
      const write = (steps: typeof ones, first: number) => (each: Y.Doc) => steps.forEach((one, index) => writeBeat(each, at(positionKey((UNITS / 16) * one.at)), one.duration, fret(first + index)));
      const [mine, theirs] = apart(doc, write(ones, 0), write(others, 12));
      expect(docToJson(theirs!)).toEqual(docToJson(mine!));
    }),
  );
});
