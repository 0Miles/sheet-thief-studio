// Tuplets (docs/spec/commands.md, 5.3; docs/adr/0007): a length divided into some
// beats, each of which holds the time of all of it. Two of one ratio side by side: adjacentTuplets.test.ts.
import { describe, expect, test } from "vitest";

import {
  addNotes,
  changeLengthAt,
  changeLengths,
  deleteAt,
  docToJson,
  durationStep,
  flagsOf,
  makeTupletAt,
  placesOf,
  removeTuplet,
  setFret,
  setText,
  type TypedDuration,
  writeBeat,
  deleteSelection,
  fragmentOfRange,
  pasteRange,
} from "../src/index";
import { apart, EIGHTH, editing, fret, HALF, over, QUARTER, typeNotes, WHOLE } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

const DOTTED_QUARTER: TypedDuration = { value: 4, dots: 1 };

describe("making a tuplet", () => {
  test("the beat it is made on is its first, with all it holds, and the others are rests, in one undo step", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("0"), QUARTER, { s1: { fret: 1, accent: true } }, { dynamic: "f" });
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    expect(makeTupletAt(doc, at("0"), QUARTER, 3)).toBe(true);
    expect(transactions.count).toBe(1);
    expect(shown()).toBe("s1=1/8t r/8t r/8t _/4 _/2");
    const tuplet = { actual: 3, normal: 2, start: "0", end: "1/4" };
    expect(beatsOf(doc, at("0"))).toEqual([
      { at: "0", value: 8, dots: 0, tuplet, dynamic: "f", notes: { s1: { fret: 1, accent: true } } },
      { at: "1/12", value: 8, dots: 0, tuplet, notes: {} },
      { at: "1/6", value: 8, dots: 0, tuplet, notes: {} },
    ]);
    undo.undo();
    expect(shown()).toBe("s1=1/4 _/4 _/2");
  });

  test("on an empty place all its beats are rests, and it takes the place of what is in its time", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    typeNotes(doc, at("1/4"), [fret(2), fret(3)]);
    makeTupletAt(doc, at("0"), HALF, 3);
    expect(shown()).toBe("r/4t r/4t r/4t s1=3/4 _/4");
  });

  // As MuseScore finds them: the most beats of one plain value that fill the time, each longer than half its share.
  test.each<[string, TypedDuration, number, string]>([
    ["quarter", QUARTER, 3, "8 3:2"],
    ["quarter", QUARTER, 5, "16 5:4"],
    ["quarter", QUARTER, 6, "16 6:4"],
    ["quarter", QUARTER, 7, "16 7:4"],
    ["quarter", QUARTER, 9, "32 9:8"],
    ["dotted quarter", DOTTED_QUARTER, 2, "8 2:3"],
    ["dotted quarter", DOTTED_QUARTER, 4, "8 4:3"],
    ["dotted quarter", DOTTED_QUARTER, 5, "8 5:3"],
    ["dotted quarter", DOTTED_QUARTER, 7, "16 7:6"],
    ["half", HALF, 3, "4 3:2"],
    ["whole", WHOLE, 5, "4 5:4"],
  ])("a %s of %o divided into %i is %s", (_, duration, actual, wanted) => {
    const { doc, at } = editing();
    expect(makeTupletAt(doc, at("0"), duration, actual)).toBe(true);
    const beats = beatsOf(doc, at("0"));
    expect(beats).toHaveLength(actual);
    for (const { value, dots, tuplet } of beats) expect([`${value} ${tuplet!.actual}:${tuplet!.normal}`, dots]).toEqual([wanted, 0]);
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("where it would come out as plain beats, or as beats too short, none is made", () => {
    const { doc, at } = editing();
    const transactions = transactionsOf(doc);
    for (const actual of [2, 4, 8]) expect(makeTupletAt(doc, at("0"), QUARTER, actual)).toBe("notATuplet");
    for (const actual of [3, 6]) expect(makeTupletAt(doc, at("0"), DOTTED_QUARTER, actual)).toBe("notATuplet");
    expect(makeTupletAt(doc, at("0"), { value: 64 }, 3)).toBe("notATuplet");
    expect(transactions.count).toBe(0);
  });

  test("none is made inside another, past the end of the bar, or where nothing is", () => {
    const { doc, at } = editing();
    makeTupletAt(doc, at("0"), QUARTER, 3);
    const transactions = transactionsOf(doc);
    expect(makeTupletAt(doc, at("3/4"), HALF, 3)).toBe("pastBar");
    expect(makeTupletAt(doc, at("1/12"), EIGHTH, 3)).toBe("insideTuplet");
    expect(makeTupletAt(doc, at("0"), QUARTER, 5)).toBe("insideTuplet");
    expect(makeTupletAt(doc, { ...at("0"), barId: "gone" }, QUARTER, 3)).toBeNull();
    expect(makeTupletAt(doc, at("1"), QUARTER, 3)).toBeNull();
    expect(transactions.count).toBe(0);
  });

  test("made on a beat under a hairpin and slurred to the next, all of it is under it and the slur goes on through it", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), QUARTER, fret(1), { hairpin: "crescendo", slur: true });
    writeBeat(doc, at("1/4"), QUARTER, fret(2), { hairpin: "crescendo" });
    makeTupletAt(doc, at("0"), QUARTER, 3);
    expect(beatsOf(doc, at("0")).map(({ hairpin, slur }) => [hairpin, slur ?? null])).toEqual([
      ["crescendo", true],
      ["crescendo", true],
      ["crescendo", true],
      ["crescendo", null],
    ]);
  });
});

describe("writing in a tuplet", () => {
  test("typing goes from beat to beat of it, then out of it", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 3);
    expect(placesOf(doc, at("0"))).toEqual(["0", "1/12", "1/6", "1/4", "1/2"]);
    expect(typeNotes(doc, at("0"), [fret(1), fret(2), fret(3)], EIGHTH)).toEqual(at("1/4"));
    expect(shown()).toBe("s1=1/8t s1=2/8t s1=3/8t _/4 _/2");
    expect(typeNotes(doc, at("1/4"), [fret(4)], EIGHTH)).toEqual(at("3/8"));
    expect(shown()).toBe("s1=1/8t s1=2/8t s1=3/8t s1=4/8 _/8 _/2");
  });

  test("a duration longer than what is left of it goes up to its end only", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 3);
    expect(writeBeat(doc, at("1/12"), HALF, fret(3))).toEqual({ cursor: at("1/4"), written: at("1/12") });
    expect(shown()).toBe("r/8t s1=3/4t _/4 _/2");
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("a shorter one leaves a rest of the tuplet, stored as those it was made with are", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 5);
    writeBeat(doc, at("1/20"), { value: 32 }, fret(2));
    expect(shown()).toBe("r/16t s1=2/32t r/32t r/16t r/16t r/16t _/4 _/2");
    writeBeat(doc, at("1/20"), HALF, fret(2));
    expect(shown()).toBe("r/16t s1=2/4t _/4 _/2");
    changeLengthAt(doc, at("1/20"), { value: 16 });
    expect(shown()).toBe("r/16t s1=2/16t r/8t r/16t _/4 _/2");
    expect(beatsOf(doc, at("0"))).toHaveLength(4);
  });

  test("Q and W change its beats by its own share of a value, within it", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 5);
    typeNotes(doc, at("0"), [fret(1), fret(2)], { value: 16 });
    changeLengths(doc, over(at("0"), at("1/20")), durationStep(1));
    expect(shown()).toBe("s1=1/32t r/32t s1=2/32t r/32t r/16t r/16t r/16t _/4 _/2");
    changeLengthAt(doc, at("1/20"), QUARTER);
    expect(shown()).toBe("s1=1/32t r/32t s1=2/4t _/4 _/2");
  });

  test("a beat of it that comes to stand where a plain one could is of it still", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 3);
    // Halved, the second eighth of a triplet has a beat at an eighth of the bar: no two triplets of 16ths.
    writeBeat(doc, at("1/12"), { value: 16 }, fret(2));
    expect(shown()).toBe("r/8t s1=2/16t r/16t r/8t _/4 _/2");
    writeBeat(doc, at("1/12"), QUARTER, fret(3));
    expect(shown()).toBe("r/8t s1=3/4t _/4 _/2");
    removeTuplet(doc, at("1/12"));
    expect(shown()).toBe("s1=3/4 _/4 _/2");
  });

  test("a chord and a fret go on its beats as on any other", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 3);
    setFret(doc, at("1/6"), 7);
    addNotes(doc, at("1/6"), fret(8, 2));
    expect(shown()).toBe("r/8t r/8t s1=7+s2=8/8t _/4 _/2");
  });

  test("where none of its beats starts, no beat can be written", () => {
    const { doc, at } = editing();
    makeTupletAt(doc, at("0"), QUARTER, 3);
    const transactions = transactionsOf(doc);
    expect(writeBeat(doc, at("1/8"), EIGHTH, fret(1))).toBeNull();
    expect(writeBeat(doc, at("1/24"), EIGHTH, fret(1))).toBeNull();
    expect(transactions.count).toBe(0);
  });
});

describe("writing over a tuplet", () => {
  test("a note that ends inside one takes all of it away", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("1/4"), HALF, 3);
    typeNotes(doc, at("1/4"), [fret(5), fret(6), fret(7)]);
    writeBeat(doc, at("0"), HALF, fret(1));
    expect(shown()).toBe("s1=1/2 _/2");
  });

  test("a note over the barline that ends inside one of the next bar takes that one away", () => {
    const { doc, at, shown } = editing();
    makeTupletAt(doc, at("0", { bar: 1 }), HALF, 3);
    writeBeat(doc, at("3/4"), HALF, fret(1));
    expect(shown()).toBe("_/2 _/4 s1=1/4 | ~s1=1/4 _/4 _/2");
  });

  test("a note over all of one, or up to its start, leaves the rest of the bar as it is", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 3);
    makeTupletAt(doc, at("1/4"), QUARTER, 5);
    typeNotes(doc, at("1/2"), [fret(8), fret(9)]);
    writeBeat(doc, at("3/4"), QUARTER, fret(4));
    changeLengthAt(doc, at("1/2"), EIGHTH);
    expect(shown()).toBe("r/8t r/8t r/8t r/16t r/16t r/16t r/16t r/16t s1=8/8 _/8 s1=4/4");
  });
});

describe("removing a tuplet", () => {
  test("its first notes last as long as all of it did, from wherever in it the cursor is, in one undo step", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1), fret(2)]);
    makeTupletAt(doc, at("0"), QUARTER, 3);
    setText(doc, at("0"), "Am");
    setFret(doc, at("1/12"), 6);
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    expect(removeTuplet(doc, at("1/6"))).toBe(true);
    expect(transactions.count).toBe(1);
    expect(shown()).toBe("s1=1/4 s1=2/4 _/2");
    expect(beatsOf(doc, at("0"))[0]).toMatchObject({ text: "Am" });
    undo.undo();
    expect(shown()).toBe("s1=1/8t s1=6/8t r/8t s1=2/4 _/2");
  });

  test("the first beat that has notes is the one kept; of rests alone, a rest", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), HALF, 3);
    setFret(doc, at("1/3"), 5);
    removeTuplet(doc, at("0"));
    expect(shown()).toBe("s1=5/2 _/2");
    makeTupletAt(doc, at("1/2"), HALF, 3);
    removeTuplet(doc, at("1/2"));
    expect(shown()).toBe("s1=5/2 r/2");
  });

  test("one whose beats all stand where plain ones could goes whole too: a duplet or a quadruplet over a dotted quarter", () => {
    for (const actual of [2, 4]) {
      const { doc, at, shown } = editing({ bars: 1, timeSig: { numerator: 6, denominator: 8 } });
      makeTupletAt(doc, at("0"), DOTTED_QUARTER, actual);
      typeNotes(doc, at("0"), [fret(1), fret(2)], EIGHTH);
      expect(shown()).toBe(actual === 2 ? "s1=1/8t s1=2/8t _/4." : "s1=1/8t s1=2/8t r/8t r/8t _/4.");
      removeTuplet(doc, at("0"));
      expect(shown()).toBe("s1=1/4. _/4.");
    }
  });

  test("outside any tuplet nothing changes", () => {
    const { doc, at } = editing();
    makeTupletAt(doc, at("0"), QUARTER, 3);
    const transactions = transactionsOf(doc);
    expect(removeTuplet(doc, at("1/4"))).toBe(false);
    expect(removeTuplet(doc, at("0", { bar: 1 }))).toBe(false);
    expect(removeTuplet(doc, { ...at("0"), partId: "gone" })).toBe(false);
    expect(transactions.count).toBe(0);
  });
});

test("two members writing on different beats of one tuplet both keep their notes, and it stays whole", () => {
  const { doc, at, shown } = editing({ bars: 1 });
  makeTupletAt(doc, at("0"), QUARTER, 3);
  const docs = apart(
    doc,
    (mine) => writeBeat(mine, at("0"), EIGHTH, fret(1)),
    (theirs) => setFret(theirs, at("1/6"), 3),
  );
  for (const each of docs) expect(shown({}, each)).toBe("s1=1/8t r/8t s1=3/8t _/4 _/2");
});

test("a tuplet whose first beat is gone or written over, or that is written in by several at once, is still known by any beat it has", () => {
  const { doc, at, stored, shown } = editing({ bars: 1 });
  for (const place of ["0", "1/4"]) makeTupletAt(doc, at(place), QUARTER, 6);
  const [mine] = apart(
    doc,
    (each) => writeBeat(each, at("0"), QUARTER, fret(1)),
    (each) => writeBeat(each, at("1/8"), EIGHTH, fret(2)),
    (each) => writeBeat(each, at("1/3"), EIGHTH, fret(3)),
  );
  // What nobody's command leaves, but a client could: all but one beat of each gone.
  for (const place of ["0", "1/24", "1/12"]) stored().delete(place);
  writeBeat(doc, at("1/8"), EIGHTH, fret(2));
  for (const place of ["1/4", "7/24", "3/8", "5/12", "11/24"]) stored().delete(place);
  expect(shown()).toBe("_/8t _/16t s1=2/8t r/16t _/8t r/16t _/8t _/16t _/2");
  removeTuplet(doc, at("1/8"));
  expect(shown()).toBe("s1=2/4 _/8t r/16t _/8t _/16t _/2");
  removeTuplet(mine!, at("1/3"));
  expect(shown({}, mine)).toMatch(/ s1=3\/4 _\/2$/);
});

test("a tuplet one member writes over while another writes in it ends the same for both, its length flagged if not whole, and the next write there puts it right", () => {
  const { doc, at, shown } = editing({ bars: 1 });
  makeTupletAt(doc, at("0"), QUARTER, 3);
  const [mine, theirs] = apart(
    doc,
    (each) => writeBeat(each, at("0"), QUARTER, fret(9)) && removeTuplet(each, at("0")),
    (each) => writeBeat(each, at("1/12"), { value: 16 }, fret(2)),
  );
  expect(shown({}, theirs)).toBe(shown({}, mine));
  writeBeat(mine!, at("0"), HALF, fret(4));
  expect(shown({}, mine)).toBe("s1=4/2 _/2");
  expect(flagsOf(docToJson(mine!))).toEqual([]);
});

test("a note deleted in a tuplet leaves a rest of it, and Delete on that rest changes nothing: the tuplet is there as long as its beats are", () => {
  const { doc, at, shown } = editing({ bars: 1 });
  makeTupletAt(doc, at("0"), QUARTER, 3);
  typeNotes(doc, at("0"), [fret(1), fret(2), fret(3)], EIGHTH);
  deleteAt(doc, at("1/12"));
  expect(shown()).toBe("s1=1/8t r/8t s1=3/8t _/4 _/2");
  deleteAt(doc, at("1/12"));
  expect(shown()).toBe("s1=1/8t r/8t s1=3/8t _/4 _/2");
});

describe("a tuplet with a beat where a plain one could start, six over a quarter", () => {
  const SIXTEENTH: TypedDuration = { value: 16 };

  test("is one tuplet: three eighths typed fill it, and typing goes on out of it", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 6);
    expect(typeNotes(doc, at("0"), [fret(1), fret(2), fret(3)], EIGHTH)).toEqual(at("1/4"));
    expect(shown()).toBe("s1=1/8t s1=2/8t s1=3/8t _/4 _/2");
    typeNotes(doc, at("1/4"), [fret(4)]);
    expect(shown()).toBe("s1=1/8t s1=2/8t s1=3/8t s1=4/4 _/2");
  });

  test("goes whole, wherever in it the cursor is", () => {
    for (const place of ["0", "1/8", "5/24"]) {
      const { doc, at, shown } = editing({ bars: 1 });
      makeTupletAt(doc, at("0"), QUARTER, 6);
      setFret(doc, at("0"), 4);
      expect(removeTuplet(doc, at(place))).toBe(true);
      expect(shown()).toBe("s1=4/4 _/4 _/2");
    }
  });

  test("Delete over all of it leaves one rest of its length", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    makeTupletAt(doc, at("0"), QUARTER, 6);
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3), fret(4)], SIXTEENTH);
    deleteSelection(doc, over(at("0"), at("5/24")), at("0"));
    expect(shown()).toBe("r/4 _/4 _/2");
  });

  test("a note that ends in the middle of it takes all of it away, no other is made in it, and no range is pasted into it", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(9)], EIGHTH);
    const eighth = fragmentOfRange(docToJson(doc), over(at("0"), at("0")))!;
    makeTupletAt(doc, at("1/4"), QUARTER, 6);
    typeNotes(doc, at("1/4"), [fret(1), fret(2), fret(3), fret(4)], SIXTEENTH);
    expect(makeTupletAt(doc, at("3/8"), EIGHTH, 3)).toBe("insideTuplet");
    expect(pasteRange(doc, at("3/8"), eighth)).toBe("insideTuplet");
    writeBeat(doc, at("0"), { value: 4, dots: 1 }, fret(5));
    expect(shown()).toBe("s1=5/4. _/8 _/2");
  });

  test("a copy of it is not put over a barline", () => {
    const { doc, at } = editing();
    makeTupletAt(doc, at("0"), QUARTER, 6);
    setFret(doc, at("0"), 1);
    const range = fragmentOfRange(docToJson(doc), over(at("1/8"), at("1/8")))!;
    expect(range.length).toBe("1/4");
    writeBeat(doc, at("1/4"), EIGHTH, fret(2));
    expect(pasteRange(doc, at("7/8"), range)).toBe("tupletCrossesBar");
  });
});
