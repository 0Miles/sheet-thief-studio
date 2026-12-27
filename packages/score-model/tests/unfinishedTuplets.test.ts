// Tuplets some of whose beats are missing: schema 1 let a member stop in the middle of one, and what
// came after it then started between the positions plain beats have (docs/adr/0007). Old scores and
// old phrases hold such bars; members editing at once leave some too. What is not in the tuplet is
// never lost with it, and nothing goes past the bar for its sake.
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  changeLengthAt,
  changeLengths,
  type Cursor,
  deleteSelection,
  docToJson,
  flagsOf,
  fragmentOfBars,
  fragmentOfRange,
  fragmentToScore,
  lengthTo,
  makeTupletAt,
  migrateDoc,
  moveByBeat,
  pasteRange,
  placesOf,
  readScore,
  removeTuplet,
  repeatAt,
  scaleLengths,
  setFret,
  writeBeat,
  writeTied,
} from "../src/index";
import { EIGHTH, editing, fret, HALF, over, QUARTER, typeNotes, WHOLE } from "./editing";
import { docV1, guitarV1 } from "./fixtures/scoreV1";
import { accepted, beatsOf, drawn, transactionsOf } from "./support";

const TRIPLET = { actual: 3, normal: 2 };

/** A beat of schema 1: its value ("8", "4.", "8t" of a triplet) and its fret, none for a rest. */
function beatV1(text: string, number: number | undefined, index: number) {
  const [, value, dots, tuplet] = /^(\d+)(\.*)(t?)$/.exec(text)!;
  return { id: `x${index}`, value: Number(value), dots: dots!.length, ...(tuplet && { tuplet: TRIPLET }), notes: number === undefined ? {} : fret(number) };
}

/** A score of schema 1 with these beats in its first bar, brought up to date. */
function migrated(...beats: [string, number?][]) {
  const doc = docV1(guitarV1(beats.map(([text, number], index) => beatV1(text, number, index))));
  migrateDoc(doc);
  const at = (position: string, barId = "b1"): Cursor => ({ partId: "p1", barId, voice: "0:0", at: position, line: 1 });
  return { doc, at, shown: () => ["b1", "b2"].map((barId) => drawn(doc, at("0", barId))).join(" | ") };
}

const overfull = (doc: Y.Doc) => flagsOf(docToJson(doc)).filter(({ kind }) => kind === "overfull");

/** One eighth of a triplet, then three quarters. */
const cutShort = () => migrated(["8t", 1], ["4", 2], ["4", 3], ["4", 4]);

describe("reading", () => {
  test("a tuplet cut short is finished with rests of its own, and plain ones go on from its end", () => {
    const { doc, at, shown } = migrated(["8t", 1]);
    expect(shown()).toBe("s1=1/8t _/4t _/4 _/2 | ");
    setFret(doc, at("1/12"), 5);
    expect(shown()).toBe("s1=1/8t s1=5/4t _/4 _/2 | ");
  });

  test("after plain beats that go on from a tuplet cut short, the bar is filled to its end", () => {
    expect(cutShort().shown()).toBe("s1=1/8t s1=2/4 s1=3/4 s1=4/4 _/4t | ");
  });

  test("a gap before a beat in the middle of a tuplet is plain up to where the tuplet starts", () => {
    const { doc, at, stored } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1)]);
    makeTupletAt(doc, at("3/4"), QUARTER, 3);
    setFret(doc, at("11/12"), 7);
    // What another member's change can leave: the first beats of the tuplet gone.
    for (const key of ["3/4", "5/6"]) stored().delete(key);
    expect(drawn(doc, at("0"))).toBe("s1=1/4 _/4 _/4 _/4t s1=7/8t");
    expect(removeTuplet(doc, at("11/12"))).toBe(true);
    expect(drawn(doc, at("0"))).toBe("s1=1/4 _/4 _/4 s1=7/4");
  });
});

describe("removing a tuplet", () => {
  test("one the beats after it leave no room for is none that can be undone: nothing changes", () => {
    const { doc, at, shown } = cutShort();
    const before = shown();
    const transactions = transactionsOf(doc);
    for (const place of placesOf(doc, at("0"))) expect(removeTuplet(doc, at(place))).toBe(false);
    expect(transactions.count).toBe(0);
    expect(shown()).toBe(before);
  });

  test("with room for it, it goes as a whole one does, and the rest of the bar stays", () => {
    const { doc, at, shown } = migrated(["2", 1], ["8t", 2]);
    typeNotes(doc, at("3/4"), [fret(4)]);
    expect(removeTuplet(doc, at("1/2"))).toBe(true);
    expect(shown()).toBe("s1=1/2 s1=2/4 s1=4/4 | ");
  });

  test("one two members left with beats over one another takes no plain beat after it along", () => {
    const { doc, at, stored, shown } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3), fret(4)]);
    makeTupletAt(doc, at("0"), QUARTER, 3);
    // One made its first beat longer, over the second, which the other wrote on.
    stored().get("0")!.set("value", 4);
    expect(removeTuplet(doc, at("0"))).toBe(true);
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4");
  });
});

describe("writing", () => {
  test("a beat that starts between the plain positions is written over like any other", () => {
    for (const [place, wanted] of [
      ["1/12", "s1=1/8t s1=9/4 s1=3/4 s1=4/4 _/4t | "],
      ["1/3", "s1=1/8t s1=2/4 s1=9/4 s1=4/4 _/4t | "],
      ["7/12", "s1=1/8t s1=2/4 s1=3/4 s1=9/4 _/4t | "],
    ] as const) {
      const { doc, at, shown } = cutShort();
      expect(writeBeat(doc, at(place), QUARTER, fret(9))).toEqual({ cursor: moveByBeat(doc, at(place), 1), written: at(place) });
      expect(shown()).toBe(wanted);
    }
  });

  test("it can be shorter, which leaves the rest of the beat, or longer, up to the end of the bar", () => {
    const shorter = cutShort();
    writeBeat(shorter.doc, shorter.at("1/12"), EIGHTH, fret(9));
    expect(shorter.shown()).toBe("s1=1/8t s1=9/8 s1=2/8 s1=3/4 s1=4/4 _/4t | ");
    const longer = cutShort();
    expect(changeLengthAt(longer.doc, longer.at("1/12"), HALF)).toBe(true);
    expect(longer.shown()).toBe("s1=1/8t s1=2/2 s1=4/4 _/4t | ");
    writeBeat(longer.doc, longer.at("7/12"), HALF, fret(9));
    expect(longer.shown()).toBe("s1=1/8t s1=2/2 s1=9/2t ~s1=9/8t | ");
    expect(overfull(longer.doc)).toEqual([]);
  });

  test("a beat typed on the first beat of the unfinished tuplet is a plain one, and typing on puts the bar right", () => {
    const { doc, at, shown } = cutShort();
    writeBeat(doc, at("0"), QUARTER, fret(9));
    expect(shown()).toBe("s1=9/4 s1=2/8t s1=3/4 s1=4/4 _/4t | ");
    typeNotes(doc, at("1/4"), [fret(8), fret(7), fret(6)]);
    expect(shown()).toBe("s1=9/4 s1=8/4 s1=7/4 s1=6/4 | ");
  });

  test("a beat longer than what is left of the tuplet stops at the tuplet's end, though other beats are there already", () => {
    const { doc, at, shown } = migrated(["8t", 1], ["8t", 2], ["4", 3], ["4", 4]);
    writeBeat(doc, at("1/12"), { value: 1, dots: 1 }, fret(9));
    expect(shown()).toBe("s1=1/8t s1=9/4t s1=3/4t s1=4/4 _/2t | ");
    expect(overfull(doc)).toEqual([]);
  });

  test("the first beat made shorter leaves a rest of the tuplet, and made longer is a plain one", () => {
    const shorter = cutShort();
    changeLengthAt(shorter.doc, shorter.at("0"), { value: 16 });
    expect(shorter.shown()).toBe("s1=1/16t r/16t s1=2/4 s1=3/4 s1=4/4 _/4t | ");
    const longer = cutShort();
    changeLengthAt(longer.doc, longer.at("0"), QUARTER);
    expect(longer.shown()).toBe("s1=1/4 s1=2/8t s1=3/4 s1=4/4 _/4t | ");
  });

  test("a tuplet can be made on its first beat, not on the beats after it, which are of its time", () => {
    const { doc, at, shown } = cutShort();
    for (const place of ["1/12", "1/3", "7/12"]) expect(makeTupletAt(doc, at(place), QUARTER, 3)).toBe("insideTuplet");
    expect(makeTupletAt(doc, at("0"), QUARTER, 3)).toBe(true);
    expect(shown()).toBe("s1=1/8t r/8t r/8t s1=2/8t s1=3/4 s1=4/4 _/4t | ");
  });

  test.each<[string, (doc: Y.Doc, cursor: Cursor) => unknown]>([
    ["writing", (doc, cursor) => writeBeat(doc, cursor, { value: 1 }, fret(9))],
    ["repeating", (doc, cursor) => repeatAt(doc, cursor, null)],
    ["a longer duration", (doc, cursor) => changeLengthAt(doc, cursor, HALF)],
    ["a longer duration over a selection", (doc, cursor) => changeLengths(doc, over(cursor, cursor), HALF)],
    ["a tie on from the beat before", (doc, cursor) => writeTied(doc, cursor, HALF)],
  ])("at the end of a bar in an unfinished tuplet, %s goes no further than the bar", (_, change) => {
    const { doc, at } = migrated(["2", 2], ["4.", 13], ["8t"]);
    change(doc, at("7/8"));
    expect(overfull(doc)).toEqual([]);
    expect(beatsOf(doc, at("0", "b2"))).toEqual([]);
    expect(beatsOf(doc, at("0")).slice(0, 2).map(({ notes }) => notes)).toEqual([fret(2), fret(13)]);
  });
});

describe("copying", () => {
  test("a range holds every note of the bar where it was, and a cut and a paste give the bar back", () => {
    const { doc, at, shown } = cutShort();
    const fragment = fragmentOfRange(docToJson(doc), over(at("0"), at("7/12")))!;
    expect(fragment.length).toBe("1");
    expect(fragment.staves[0]!.voices[0]!.map(({ notes }) => notes.s1?.fret)).toEqual([1, 2, 3, 4, undefined]);
    accepted(pasteRange(doc, at("0", "b2"), fragment));
    const [first, second] = shown().split(" | ");
    expect(second!.replaceAll("r/", "_/")).toBe(first);
  });

  test("a range that would put such a time over a barline is refused, as a tuplet is", () => {
    const { doc, at } = cutShort();
    const fragment = fragmentOfRange(docToJson(doc), over(at("0"), at("7/12")))!;
    const transactions = transactionsOf(doc);
    expect(pasteRange(doc, at("1/2", "b2"), fragment)).toBe("tupletCrossesBar");
    expect(transactions.count).toBe(0);
  });

  test("R repeats such a bar whole", () => {
    const { doc, at, shown } = cutShort();
    const bar = over(at("0"), at("7/12"));
    expect(typeof repeatAt(doc, at("0"), bar)).toBe("object");
    expect(shown().split(" | ")[1]!.replaceAll("r/", "_/")).toBe("s1=1/8t s1=2/4 s1=3/4 s1=4/4 _/4t");
  });

  test("a phrase of such a bar has each note where it is in the score", () => {
    const { doc, at } = migrated(["8t", 1], ["4", 2]);
    writeBeat(doc, at("1/2"), QUARTER, fret(7));
    const phrase = fragmentToScore(fragmentOfBars(docToJson(doc), { partId: "p1", anchorBarId: "b1", focusBarId: "b1" })!);
    const where = (score: typeof phrase) => score.parts[0]!.content[score.bars[0]!.id]!["0:0"]!.flatMap(({ at: position, notes }) => (notes.s1 ? [[position, notes.s1.fret]] : []));
    expect(where(phrase)).toEqual([["0", 1], ["1/12", 2], ["1/2", 7]]);
    expect(where(docToJson(doc))).toEqual(where(phrase));
  });
});


describe("beats that say a tuplet they cannot be of", () => {
  /** A bar of triplet eighths, each where it says and of the time it says, from `start` to `end`. */
  function saying(...beats: [at: string, start: string, end: string][]) {
    const made = editing();
    beats.forEach(([position, start, end], index) => {
      const fields = { value: 8, dots: 0, tuplet: { ...TRIPLET, start, end }, notes: new Y.Map(Object.entries(fret(index))) };
      made.stored().set(position, new Y.Map<unknown>(Object.entries(fields)));
    });
    return made;
  }

  test.each<[string, Parameters<typeof saying>, drawn: string]>([
    ["that starts where no plain beat can", [["0", "1/12", "1/3"], ["1/12", "1/12", "1/3"], ["1/6", "1/12", "1/3"]], "s1=0/8t s1=1/8t s1=2/8t _/4 _/2"],
    ["that is over before it", [["1/4", "0", "1/4"], ["1/3", "0", "1/4"], ["5/12", "0", "1/4"]], "_/4 s1=0/8t s1=1/8t s1=2/8t _/2"],
    ["that ends where it starts, or before", [["0", "0", "0"], ["1/12", "1/4", "0"], ["1/6", "1/4", "0"]], "s1=0/8t s1=1/8t s1=2/8t _/4 _/2"],
  ])("one %s: each is read as it stands, unflagged, and written over as any other", (_, beats, shown) => {
    const made = saying(...beats);
    expect(made.shown()).toBe(`${shown} | `);
    expect(readScore(made.doc)).toMatchObject({ invalid: [] });
    writeBeat(made.doc, made.at("0"), WHOLE, fret(9));
    expect(made.shown()).toBe("s1=9/1 | ");
  });

  test("whatever they say, no command and nothing that reads them throws", () => {
    const place = fc.constantFrom("0", "1/12", "1/8", "1/6", "1/4", "1/3", "5/12", "1/2", "2/3", "7/8", "1", "9/4");
    fc.assert(
      fc.property(fc.uniqueArray(fc.tuple(place, place, place), { minLength: 1, maxLength: 5, selector: ([at]) => at }), place, (beats, where) => {
        const { doc, at } = saying(...beats);
        const everything = over(at("0"), at("0", { bar: 1 }));
        for (const change of [
          () => writeBeat(doc, at(where), EIGHTH, fret(9)),
          () => removeTuplet(doc, at(where)),
          () => makeTupletAt(doc, at(where), QUARTER, 3),
          () => changeLengthAt(doc, at(where), HALF),
          () => repeatAt(doc, at(where), null),
          () => fragmentOfRange(docToJson(doc), everything),
          () => scaleLengths(doc, everything, lengthTo(QUARTER)),
          () => deleteSelection(doc, everything, at(where)),
        ]) {
          change();
          flagsOf(docToJson(doc));
          drawn(doc, at("0"));
          moveByBeat(doc, at(where), 1);
        }
      }),
      { numRuns: 200 },
    );
  }, 60_000);
});
