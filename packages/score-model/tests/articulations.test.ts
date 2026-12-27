// How a note is played (docs/spec/commands.md, 5.4): staccato, tenuto,
// accent and marcato. Of the last three a note has one at most: putting one on takes the others off.
import { describe, expect, test } from "vitest";

import { type Articulation, ARTICULATIONS, articulationToggle, addNotes, techniqueToggle, toggleKeysAt, toggleOnSelection, writeBeat } from "../src/index";
import { apart, editing, fret, over, QUARTER, typeNotes } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

/** A guitar with three quarters, the cursor on the first, and what articulations each note has. */
function guitar() {
  const made = editing({ bars: 1 });
  typeNotes(made.doc, made.at("0"), [fret(1), fret(2), fret(3)]);
  const seen = (doc = made.doc) => beatsOf(doc, made.at("0")).map(({ notes }) => ARTICULATIONS.filter((each) => notes.s1![each]));
  const put = (articulation: Articulation, doc = made.doc) => toggleKeysAt(doc, made.at("0"), ["s1"], articulationToggle(articulation));
  return { ...made, seen, put };
}

describe("at the cursor", () => {
  test.each(ARTICULATIONS)("%s goes on the note and off again, one undo step each", (articulation) => {
    const { doc, seen, put } = guitar();
    const undo = undoOf(doc);
    put(articulation);
    expect(seen()[0]).toEqual([articulation]);
    put(articulation);
    expect(seen()[0]).toEqual([]);
    undo.undo();
    expect(seen()[0]).toEqual([articulation]);
    undo.undo();
    expect(seen()[0]).toEqual([]);
  });

  test("accent, marcato and tenuto take one another's place, in one undo step; staccato goes with any of them", () => {
    const { doc, at, seen, put } = guitar();
    put("staccato");
    put("accent");
    const undo = undoOf(doc);
    put("marcato");
    expect(seen()[0]).toEqual(["staccato", "marcato"]);
    put("tenuto");
    expect(seen()[0]).toEqual(["staccato", "tenuto"]);
    put("accent");
    expect(seen()[0]).toEqual(["staccato", "accent"]);
    undo.undo();
    undo.undo();
    undo.undo();
    expect(seen()[0]).toEqual(["staccato", "accent"]);
    // The key of the accent, among the techniques, is the same.
    put("tenuto");
    toggleKeysAt(doc, at("0"), ["s1"], techniqueToggle("accent"));
    expect(seen()[0]).toEqual(["staccato", "accent"]);
  });

  test("off takes off the others members left on the note at once too, or one of those would show in its place", () => {
    const { doc, seen, put } = guitar();
    const [mine] = apart(
      doc,
      (each) => put("accent", each),
      (each) => put("tenuto", each),
    );
    expect(seen(mine)[0]).toHaveLength(1);
    const { doc: both, at, seen: read, stored } = guitar();
    addNotes(both, at("0"), { s1: { fret: 1, accent: true, marcato: true, tenuto: true } });
    expect(read()[0]).toEqual(["marcato"]);
    toggleKeysAt(both, at("0"), ["s1"], articulationToggle("marcato"));
    expect(read()[0]).toEqual([]);
    expect(stored().get("0")!.toJSON()).toMatchObject({ notes: { s1: { fret: 1 } } });
  });

  test("on an empty string or a rest it makes no note", () => {
    const { doc, at } = guitar();
    const transactions = transactionsOf(doc);
    for (const articulation of ARTICULATIONS) {
      toggleKeysAt(doc, at("0"), ["s2"], articulationToggle(articulation));
      toggleKeysAt(doc, at("3/4"), ["s1"], articulationToggle(articulation));
    }
    expect(transactions.count).toBe(0);
  });
});

describe("over a selection", () => {
  test("it goes on every note unless all have it, then off all of them, in one undo step, each losing the one it takes the place of", () => {
    const { doc, at, seen, put } = guitar();
    put("tenuto");
    toggleKeysAt(doc, at("1/4"), ["s1"], articulationToggle("accent"));
    const undo = undoOf(doc);
    const all = over(at("0"), at("1/2"));
    toggleOnSelection(doc, all, at("0"), articulationToggle("accent"));
    expect(seen()).toEqual([["accent"], ["accent"], ["accent"]]);
    toggleOnSelection(doc, all, at("0"), articulationToggle("accent"));
    expect(seen()).toEqual([[], [], []]);
    undo.undo();
    undo.undo();
    expect(seen()).toEqual([["tenuto"], ["accent"], []]);
  });

  test("drums have accent, marcato and no tenuto: over a guitar and drums, a tenuto goes on the guitar only", () => {
    const { doc, at } = editing({ parts: ["fretted", "percussion"], bars: 1 });
    writeBeat(doc, at("0"), QUARTER, fret(1));
    writeBeat(doc, at("0", { part: 1 }), QUARTER, { p38: {} });
    const all = over(at("0"), at("0", { part: 1 }));
    toggleOnSelection(doc, all, at("0"), articulationToggle("tenuto"));
    expect(beatsOf(doc, at("0", { part: 1 }))[0]!.notes).toEqual({ p38: {} });
    toggleOnSelection(doc, all, at("0"), articulationToggle("marcato"));
    expect([0, 1].map((part) => beatsOf(doc, at("0", { part }))[0]!.notes)).toEqual([{ s1: { fret: 1, marcato: true } }, { p38: { marcato: true } }]);
  });
});
