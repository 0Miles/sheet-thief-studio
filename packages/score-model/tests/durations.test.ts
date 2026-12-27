// Changing how long beats last (docs/spec/commands.md, 5.3), at the cursor and over
// a selection: a shorter beat leaves a rest, a longer one is written over what follows.
import fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  changeBeatAt,
  changeLengthAt,
  changeLengths,
  docToJson,
  dotToggle,
  dottedStep,
  drawnBeatAt,
  durationStep,
  flagsOf,
  graceToggle,
  type LengthChange,
  lengthOf,
  lengthTo,
  metaOf,
  NOTE_VALUES,
  type PlainDuration,
  setDynamic,
  setText,
  setTitle,
  writeBeat,
} from "../src/index";
import { apart, EIGHTH, editing, fret, HALF, over, QUARTER, typeNotes, wholeBars, WHOLE } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

/** A guitar over two bars of 4/4, the first full of quarters: frets 1 to 4. */
function quarters() {
  const score = editing();
  typeNotes(score.doc, score.at("0"), [1, 2, 3, 4].map((number) => fret(number)));
  return score;
}

/** What a change makes of one duration, as text: "4." is a dotted quarter. */
function changed(change: LengthChange, value: PlainDuration["value"], dots: PlainDuration["dots"] = 0): string {
  const to = change([{ value, dots }])({ value, dots });
  return `${to.value}${".".repeat(to.dots)}`;
}

describe("what a key makes of a duration", () => {
  test("Q halves a note value and W doubles it, the dots kept; the values at either end stay", () => {
    expect([changed(durationStep(1), 4), changed(durationStep(1), 4, 1), changed(durationStep(1), 1), changed(durationStep(1), 64)]).toEqual(["8", "8.", "2", "64"]);
    expect([changed(durationStep(-1), 4), changed(durationStep(-1), 4, 2), changed(durationStep(-1), 64), changed(durationStep(-1), 1)]).toEqual(["2", "2..", "32", "1"]);
  });

  test("Shift+Q and Shift+W go through the values with and without a dot, one at a time", () => {
    const steps = (step: 1 | -1, from: PlainDuration) => {
      const seen: string[] = [];
      let at = from;
      for (let count = 0; count < 5; count++) {
        at = dottedStep(step)([at])(at);
        seen.push(`${at.value}${".".repeat(at.dots)}`);
      }
      return seen;
    };
    expect(steps(1, { value: 2, dots: 0 })).toEqual(["4.", "4", "8.", "8", "16."]);
    expect(steps(-1, { value: 8, dots: 0 })).toEqual(["8.", "4", "4.", "2", "2."]);
    // A second dot counts as the first.
    expect(changed(dottedStep(-1), 4, 2)).toBe("2");
    expect([changed(dottedStep(1), 64), changed(dottedStep(-1), 64), changed(dottedStep(1), 32), changed(dottedStep(-1), 1, 1)]).toEqual(["64", "32", "64", "1."]);
  });

  test("a dot goes on, or off when every duration has it; two dots, from the toolbar, alike", () => {
    expect([changed(dotToggle(1), 4), changed(dotToggle(1), 4, 1), changed(dotToggle(1), 4, 2)]).toEqual(["4.", "4", "4."]);
    expect([changed(dotToggle(2), 4), changed(dotToggle(2), 4, 1), changed(dotToggle(2), 4, 2)]).toEqual(["4..", "4..", "4"]);
    const mixed = dotToggle(1)([
      { value: 4, dots: 1 },
      { value: 8, dots: 0 },
    ]);
    expect(mixed({ value: 4, dots: 1 }).dots).toBe(1);
    expect(mixed({ value: 8, dots: 0 }).dots).toBe(1);
  });

  test("no duration ends between two 64ths, where no rest could go on: a 64th takes no dot, a 32nd one", () => {
    expect([changed(dotToggle(1), 64), changed(dotToggle(2), 64), changed(dotToggle(2), 32), changed(dotToggle(2), 16), changed(durationStep(1), 16, 2)]).toEqual(["64", "64", "32.", "16..", "32."]);
    expect(changed(lengthTo({ value: 64, dots: 2 }), 1)).toBe("64");
    for (const value of NOTE_VALUES) for (const dots of [1, 2] as const) expect((lengthOf(dotToggle(dots)([])({ value, dots: 0 })) * 64) % lengthOf({ value: 1, dots: 0 })).toBe(0);
  });
});

describe("at the cursor", () => {
  test("a beat made shorter leaves a rest after it, and one made longer covers what follows", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    typeNotes(doc, at("0"), [fret(1), fret(2)], HALF);
    expect(changeLengthAt(doc, at("0"), QUARTER)).toBe(true);
    expect(shown()).toBe("s1=1/4 _/4 s1=2/2");
    expect(changeLengthAt(doc, at("0"), { value: 2, dots: 1 })).toBe(true);
    expect(shown()).toBe("s1=1/2. s1=2/4");
  });

  test("Q leaves the second half of the beat's time a rest, W takes as much again from what follows, one undo step each", () => {
    const { doc, at, shown } = quarters();
    const undo = undoOf(doc);
    changeLengthAt(doc, at("1/4"), durationStep(1));
    expect(shown()).toBe("s1=1/4 s1=2/8 _/8 s1=3/4 s1=4/4 | ");
    changeLengthAt(doc, at("1/4"), durationStep(-1));
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4 | ");
    changeLengthAt(doc, at("1/4"), durationStep(-1));
    expect(shown()).toBe("s1=1/4 s1=2/2 s1=4/4 | ");
    undo.undo();
    undo.undo();
    expect(shown()).toBe("s1=1/4 s1=2/8 _/8 s1=3/4 s1=4/4 | ");
    undo.undo();
    expect(undo.canUndo()).toBe(false);
  });

  test("a dot taken by a beat is given by the one after it, and off again leaves a rest", () => {
    const { doc, at, shown } = quarters();
    changeLengthAt(doc, at("0"), dotToggle(1));
    expect(shown()).toBe("s1=1/4. s1=2/8 s1=3/4 s1=4/4 | ");
    changeLengthAt(doc, at("0"), dotToggle(1));
    expect(shown()).toBe("s1=1/4 _/8 s1=2/8 s1=3/4 s1=4/4 | ");
  });

  test("a beat made longer than its bar goes on tied into the next, keeping what it holds; what is over all of its time goes along", () => {
    const { doc, at, shown } = quarters();
    setText(doc, at("3/4"), "Am");
    changeBeatAt(doc, at("3/4"), graceToggle("acciaccatura"));
    doc.transact(() => {
      writeBeat(doc, at("0", { bar: 1 }), QUARTER, fret(9));
      changeBeatAt(doc, at("0", { bar: 1 }), setDynamic("ff"));
    });
    changeLengthAt(doc, at("3/4"), HALF);
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4 | ~s1=4/4 _/4 _/2");
    expect(beatsOf(doc, at("0"))[3]).toMatchObject({ text: "Am", grace: { type: "acciaccatura", notes: { s1: { fret: 4 } } } });
    // The beat written on in the next bar was there: it keeps its dynamic, and gets no text of its own.
    expect(beatsOf(doc, at("0", { bar: 1 }))).toEqual([{ at: "0", value: 4, dots: 0, dynamic: "ff", notes: { s1: { fret: 4, tie: true } } }]);
    expect(flagsOf(docToJson(doc))).toEqual([]);
  });

  test("a rest nobody wrote is stored with its new length; a stored one stays stored", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    expect(changeLengthAt(doc, at("0"), QUARTER)).toBe(true);
    expect(shown()).toBe("r/4 _/4 _/2");
    expect(changeLengthAt(doc, at("0"), EIGHTH)).toBe(true);
    expect(shown()).toBe("r/8 _/8 _/4 _/2");
  });

  test("a beat made shorter that is under a hairpin or slurred to the next leaves a stored rest, so that neither is broken off", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("0"), HALF, fret(1), { hairpin: "decrescendo", slur: true });
    writeBeat(doc, at("1/2"), HALF, fret(2));
    changeLengthAt(doc, at("0"), QUARTER);
    expect(shown()).toBe("s1=1/4 r/4 s1=2/2");
    expect(beatsOf(doc, at("0")).map(({ hairpin, slur }) => [hairpin, slur])).toEqual([
      ["decrescendo", true],
      ["decrescendo", true],
      [undefined, undefined],
    ]);
  });

  test("where a beat lasts so long already, or nothing starts, nothing changes", () => {
    const { doc, at } = quarters();
    const transactions = transactionsOf(doc);
    expect(changeLengthAt(doc, at("0"), QUARTER)).toBe(false);
    expect(changeLengthAt(doc, at("1/8"), QUARTER)).toBe(false);
    expect(changeLengthAt(doc, { ...at("0"), barId: "gone" }, QUARTER)).toBe(false);
    expect(transactions.count).toBe(0);
  });

  test("a beat at the end of the score that has no room to last longer stays as it is", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("1/2"), HALF, fret(1));
    changeLengthAt(doc, at("1/2"), WHOLE);
    expect(shown()).toBe("_/2 s1=1/2");
  });

  test("an empty second voice draws no rest to change", () => {
    const { doc, at } = editing({ parts: ["pitched"] });
    const transactions = transactionsOf(doc);
    expect(drawnBeatAt(doc, at("0", { voice: "0:1" }))).toBeNull();
    expect(changeLengthAt(doc, at("0", { voice: "0:1" }), QUARTER)).toBe(false);
    expect(transactions.count).toBe(0);
  });

  test("a beat another member wrote over the end of a longer one stays when that one is made shorter", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    const [mine] = apart(
      doc,
      (each) => writeBeat(each, at("0"), HALF, fret(1), { hairpin: "crescendo" }),
      (each) => writeBeat(each, at("1/4"), QUARTER, fret(2)),
    );
    changeLengthAt(mine!, at("0"), EIGHTH);
    // The rest that keeps the hairpin unbroken goes up to the other beat only.
    expect(shown({}, mine)).toBe("s1=1/8 r/8 s1=2/4 _/2");
  });
});

describe("what is drawn at the cursor", () => {
  test("a beat, a stored rest and a rest nobody wrote are told apart; between places nothing is", () => {
    const { doc, at } = editing({ bars: 1 });
    writeBeat(doc, at("0"), { value: 4, dots: 1 }, fret(1));
    writeBeat(doc, at("1/2"), QUARTER, {});
    expect(drawnBeatAt(doc, at("0"))).toEqual({ duration: { value: 4, dots: 1 }, rest: false, stored: true });
    expect(drawnBeatAt(doc, at("3/8"))).toEqual({ duration: { value: 8, dots: 0 }, rest: true, stored: false });
    expect(drawnBeatAt(doc, at("1/2"))).toEqual({ duration: { value: 4, dots: 0 }, rest: true, stored: true });
    expect(drawnBeatAt(doc, at("1/4"))).toBeNull();
  });
});

describe("over a selection", () => {
  test("Q and W change every beat, one undo step; notes and markings stay", () => {
    const { doc, at, shown } = quarters();
    changeBeatAt(doc, at("1/4"), setDynamic("p"));
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    expect(changeLengths(doc, over(at("0"), at("1/2")), durationStep(1))).toBe(true);
    expect(transactions.count).toBe(1);
    expect(shown()).toBe("s1=1/8 _/8 s1=2/8 _/8 s1=3/8 _/8 s1=4/4 | ");
    expect(beatsOf(doc, at("0"))[1]).toMatchObject({ dynamic: "p" });
    undo.undo();
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4 | ");
    expect(undo.canUndo()).toBe(false);
  });

  test("beats are made longer from the first to the last: one written over by the beat before it is passed over", () => {
    const { doc, at, shown } = quarters();
    changeLengths(doc, over(at("0"), at("3/4")), durationStep(-1));
    expect(shown()).toBe("s1=1/2 s1=3/2 | ");
  });

  test("over the barline too: what a beat was written into in the next bar is not changed again", () => {
    const { doc, at, shown } = quarters();
    typeNotes(doc, at("0", { bar: 1 }), [fret(5), fret(6), fret(7), fret(8)]);
    changeLengths(doc, over(at("3/4"), at("0", { bar: 1 })), HALF);
    expect(shown()).toBe("s1=1/4 s1=2/4 s1=3/4 s1=4/4 | ~s1=4/4 s1=6/4 s1=7/4 s1=8/4");
  });

  test("a dot goes on every beat that keeps its place, unless all have one: then off", () => {
    const { doc, at, shown } = editing({ bars: 1 });
    writeBeat(doc, at("0"), { value: 8, dots: 1 }, fret(1));
    writeBeat(doc, at("1/4"), EIGHTH, fret(2));
    changeLengths(doc, over(at("0"), at("1/4")), dotToggle(1));
    expect(shown()).toBe("s1=1/8. _/16 s1=2/8. _/16 _/2");
    changeLengths(doc, over(at("1/4"), at("0")), dotToggle(1));
    expect(shown()).toBe("s1=1/8 _/8 s1=2/8 _/8 _/2");
  });

  test("every voice of the staves selected is changed, from its own first beat", () => {
    const { doc, at, shown } = editing({ parts: ["fretted", "grand"], bars: 1 });
    typeNotes(doc, at("0"), [fret(1), fret(2)], HALF);
    writeBeat(doc, at("0", { part: 1 }), WHOLE, { n60: {} });
    writeBeat(doc, at("1/2", { part: 1, voice: "0:1" }), HALF, { n50: {} });
    writeBeat(doc, at("0", { part: 1, voice: "1:0" }), WHOLE, { n40: {} });
    changeLengths(doc, wholeBars(at("0"), at("0", { part: 1 })), QUARTER);
    expect([shown(), shown({ part: 1 }), shown({ part: 1, voice: "0:1" }), shown({ part: 1, voice: "1:0" })]).toEqual(["s1=1/4 _/4 s1=2/4 _/4", "n60/4 _/4 _/2", "_/2 n50/4 _/4", "n40/1"]);
  });

  test("the rests nobody wrote are passed over, unless nothing else is selected", () => {
    const { doc, at, shown } = editing();
    writeBeat(doc, at("1/4"), QUARTER, fret(1));
    changeLengths(doc, wholeBars(at("0")), EIGHTH);
    expect(shown()).toBe("_/4 s1=1/8 _/8 _/2 | ");
    changeLengths(doc, wholeBars(at("0", { bar: 1 })), QUARTER);
    expect(shown()).toBe("_/4 s1=1/8 _/8 _/2 | r/4 _/4 _/2");
  });

  test("in a bar nothing is written in a change starts from a quarter, not from the rest that stands for the bar: the next bar stays", () => {
    for (const change of [dotToggle(1), dottedStep(-1)]) {
      const { doc, at, shown } = editing();
      writeBeat(doc, at("0", { bar: 1 }), WHOLE, fret(5));
      expect(changeLengthAt(doc, at("0"), change)).toBe(true);
      expect(shown()).toBe("r/4. _/8 _/2 | s1=5/1");
    }
    const { doc, at, shown } = editing({ bars: 3 });
    writeBeat(doc, at("0", { bar: 2 }), WHOLE, fret(5));
    changeLengths(doc, wholeBars(at("0"), at("0", { bar: 1 })), dotToggle(1));
    expect(shown()).toBe("r/4. _/8 _/2 | r/4. _/8 _/2 | s1=5/1");
    // A quarter chosen is one to write; the length of the bar is there already.
    const other = editing({ bars: 1 });
    expect(changeLengths(other.doc, wholeBars(other.at("0")), WHOLE)).toBe(false);
    expect(changeLengths(other.doc, wholeBars(other.at("0")), QUARTER)).toBe(true);
    expect(other.shown()).toBe("r/4 _/4 _/2");
  });

  test("a beat reading leaves out is neither seen nor changed", () => {
    const { doc, at, shown, stored } = quarters();
    // A dot count no version has: the beat is left out when read.
    stored().get("0")!.set("dots", 3);
    const transactions = transactionsOf(doc);
    changeLengthAt(doc, at("1/8"), durationStep(1));
    expect(transactions.count).toBe(0);
    changeLengths(doc, over(at("0"), at("3/4")), dotToggle(1));
    expect(stored().get("0")!.get("dots")).toBe(3);
    // The third was written over in part by the second; the last goes on into the next bar.
    expect(shown()).toBe("_/4 s1=2/4. s1=3/8 s1=4/4 | ~s1=4/8 _/8 _/4 _/2");
  });

  test("a selection an end of which is gone, or whose beats last so long already, changes nothing", () => {
    const { doc, at } = quarters();
    const transactions = transactionsOf(doc);
    expect(changeLengths(doc, over(at("0"), { ...at("0"), barId: "gone" }), HALF)).toBe(false);
    expect(changeLengths(doc, over(at("0"), at("3/4")), QUARTER)).toBe(false);
    expect(transactions.count).toBe(0);
  });
});

test("a beat made any other length is as if it had been written so", () => {
  const duration = fc.record({ value: fc.constantFrom(...NOTE_VALUES), dots: fc.constantFrom(0 as const, 1 as const, 2 as const) });
  fc.assert(
    fc.property(duration, duration, fc.constantFrom("0", "1/4", "3/8", "7/8"), (first, second, place) => {
      const { doc, at, shown } = editing();
      writeBeat(doc, at(place), first, fret(1));
      // One beat, not a length written as several.
      fc.pre([0, 1].flatMap((bar) => beatsOf(doc, at("0", { bar }))).length === 1);
      changeLengthAt(doc, at(place), second);
      const direct = editing();
      writeBeat(direct.doc, direct.at(place), second, fret(1));
      expect(shown()).toBe(direct.shown());
      expect(flagsOf(docToJson(doc))).toEqual([]);
    }),
    { numRuns: 300 },
  );
});

test("the title is set in one command, between 1 and 100 characters; any other length is not set", () => {
  const { doc } = editing();
  expect(setTitle(doc, "新歌")).toBe(true);
  expect(docToJson(doc).title).toBe("新歌");
  const transactions = transactionsOf(doc);
  expect(setTitle(doc, "")).toBe(false);
  expect(setTitle(doc, "a".repeat(101))).toBe(false);
  expect(transactions.count).toBe(0);
  expect(metaOf(doc).get("title")).toBe("新歌");
});
