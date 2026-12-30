// Notes moved to the other voice of their staff (docs/spec/commands.md, 5.9).
import { describe, expect, test } from "vitest";

import { changeBeatAt, cursorAt, docToJson, fermataToggle, flagsOf, makeTupletAt, moveNotesToVoice, removeTuplet, setChord, setDynamic, setLyric, setText, writeBeat } from "../src/index";
import { apart, editing, EIGHTH, fret, HALF, over, QUARTER, typeNotes, wholeBars } from "./editing";
import { transactionsOf, undoOf } from "./support";

const C = { n72: { spell: "C" } };
const D = { n74: { spell: "D" } };
const E = { n76: { spell: "E" } };
const FIRST = { voice: "0:0" };
const SECOND = { voice: "0:1" };

function staff() {
  const score = editing({ parts: ["pitched"] });
  return { ...score, both: () => [score.shown(FIRST), score.shown(SECOND)] };
}

describe("one beat", () => {
  test("goes where that voice has no note, with what it holds besides, a rest left behind; back again the score is as it was", () => {
    const { doc, at, both } = staff();
    typeNotes(doc, at("0"), [C, D]);
    changeBeatAt(doc, at("1/4"), setDynamic("mf"));
    setText(doc, at("1/4"), "Solo");
    setChord(doc, at("1/4"), { name: "Am" });
    setLyric(doc, at("1/4"), "la", "lyric3");
    const was = docToJson(doc);
    const transactions = transactionsOf(doc);
    expect(moveNotesToVoice(doc, at("1/4", { line: 2 }), null, 1)).toBe(true);
    expect(transactions.count).toBe(1);
    expect(both()).toEqual(["n72/4 _/4 _/2 | ", expect.stringMatching(/^_\/4 n74\/4\S* _\/2 \| $/)]);
    expect(docToJson(doc).parts[0]!.content[at("0").barId]!["0:1"]).toMatchObject([{ at: "1/4", dynamic: "mf", text: "Solo", chord: { name: "Am" }, lyric3: "la" }]);
    expect(moveNotesToVoice(doc, at("1/4", { ...SECOND, line: 2 }), null, 0)).toBe(true);
    expect(docToJson(doc)).toEqual(was);
  });

  test("the notes of the cursor's line only: the rest of the chord stays, with what the beat holds", () => {
    const { doc, at, both } = staff();
    writeBeat(doc, at("0"), HALF, { ...C, ...E });
    changeBeatAt(doc, at("0"), fermataToggle);
    moveNotesToVoice(doc, at("0", { line: 3 }), null, 1);
    expect(both()).toEqual([expect.stringMatching(/^n76\/2/), "n72/2 _/2 | "]);
    expect(docToJson(doc).parts[0]!.content[at("0").barId]!["0:1"]![0]).not.toHaveProperty("fermata");
  });

  test("joins a beat as long at the same time, whose own marks stay; where the rhythm is another it stays, nothing written", () => {
    const { doc, at, both } = staff();
    typeNotes(doc, at("0"), [C, D]);
    typeNotes(doc, at("0", SECOND), [E]);
    changeBeatAt(doc, at("0"), setDynamic("f"));
    changeBeatAt(doc, at("0", SECOND), setDynamic("p"));
    moveNotesToVoice(doc, at("0", { line: 3 }), null, 1);
    expect(both()).toEqual(["_/4 n74/4 _/2 | ", expect.stringMatching(/^n72\+n76\/4\S* _\/4 _\/2 \| $/)]);
    expect(docToJson(doc).parts[0]!.content[at("0").barId]!["0:1"]![0]).toMatchObject({ dynamic: "p" });
    writeBeat(doc, at("1/8", SECOND), EIGHTH, E);
    writeBeat(doc, at("3/8", SECOND), EIGHTH, E);
    const transactions = transactionsOf(doc);
    expect(moveNotesToVoice(doc, at("1/4", { line: 2 }), null, 1)).toBe(false);
    expect(transactions.count).toBe(0);
  });

  test("nothing moves on a rest, on a line without a note, in that voice already, or on a TAB, which has one", () => {
    const { doc, at } = staff();
    typeNotes(doc, at("0"), [C]);
    const tab = editing();
    writeBeat(tab.doc, tab.at("0"), QUARTER, fret(3));
    const transactions = [transactionsOf(doc), transactionsOf(tab.doc)];
    expect(moveNotesToVoice(doc, at("1/4"), null, 1)).toBe(false);
    expect(moveNotesToVoice(doc, at("0", { line: 0 }), null, 1)).toBe(false);
    expect(moveNotesToVoice(doc, at("0", { line: 3 }), null, 0)).toBe(false);
    expect(moveNotesToVoice(tab.doc, tab.at("0"), null, 1)).toBe(false);
    expect(moveNotesToVoice(tab.doc, tab.at("0"), wholeBars(tab.at("0")), 1)).toBe(false);
    expect(transactions.map(({ count }) => count)).toEqual([0, 0]);
  });
});

describe("a selection", () => {
  test("goes beat by beat, over bars, each where it can; one undo brings all of it back", () => {
    const { doc, at, both } = staff();
    typeNotes(doc, at("0"), [C, D, E, C, D]);
    writeBeat(doc, at("1/2", SECOND), HALF, C);
    const undo = undoOf(doc);
    expect(moveNotesToVoice(doc, at("0"), over(at("0"), at("0", { bar: 1 })), 1)).toBe(true);
    // The half is in the way of the third and the fourth.
    expect(both()).toEqual(["_/2 n76/4 n72/4 | ", "n72/4 n74/4 n72/2 | n74/4 _/4 _/2"]);
    undo.undo();
    expect(both()).toEqual(["n72/4 n74/4 n76/4 n72/4 | n74/4 _/4 _/2", "_/2 n72/2 | "]);
  });

  test("a tie goes along with both its notes, and comes off a note its other one does not go with", () => {
    const tied = () => {
      const score = staff();
      writeBeat(score.doc, score.at("3/4"), HALF, C);
      return score;
    };
    const together = tied();
    moveNotesToVoice(together.doc, together.at("3/4"), over(together.at("3/4"), together.at("0", { bar: 1 })), 1);
    expect(together.both()).toEqual([" | ", "_/2 _/4 n72/4 | ~n72/4 _/4 _/2"]);
    for (const [bar, position] of [[0, "3/4"], [1, "0"]] as const) {
      const alone = tied();
      moveNotesToVoice(alone.doc, alone.at(position, { bar, line: 3 }), null, 1);
      expect(alone.both().join(" ")).not.toContain("~");
      expect(flagsOf(docToJson(alone.doc))).toEqual([]);
    }
  });

  test("a tuplet goes whole, its rests with it, and joins the same tuplet when moved back; into another rhythm none of it goes", () => {
    const { doc, at, both } = staff();
    makeTupletAt(doc, at("0"), QUARTER, 3);
    writeBeat(doc, at("0"), EIGHTH, C);
    writeBeat(doc, at("1/6"), EIGHTH, E);
    const triplet = both()[0];
    const beats = over(at("0"), at("1/6"));
    moveNotesToVoice(doc, at("0"), beats, 1);
    expect(both()).toEqual(["r/8t r/8t r/8t _/4 _/2 | ", triplet]);
    moveNotesToVoice(doc, at("0", SECOND), beats, 0);
    expect(both()[0]).toBe(triplet);
    removeTuplet(doc, at("0", SECOND));
    writeBeat(doc, at("0", SECOND), QUARTER, D);
    const transactions = transactionsOf(doc);
    expect(moveNotesToVoice(doc, at("0"), beats, 1)).toBe(false);
    expect(transactions.count).toBe(0);
  });

  test("on two staves each keeps to its own, and a guitar between them keeps its notes", () => {
    const { doc, at, shown } = editing({ parts: ["pitched", "fretted", "percussion"] });
    writeBeat(doc, at("0"), QUARTER, C);
    writeBeat(doc, at("0", { part: 1 }), QUARTER, fret(3));
    writeBeat(doc, at("0", { part: 2 }), QUARTER, { p38: {} });
    moveNotesToVoice(doc, at("0"), over(at("0"), at("0", { part: 2 })), 1);
    expect([0, 1, 2].map((part) => shown({ part, voice: "0:1" }))).toEqual(["n72/4 _/4 _/2 | ", expect.any(String), "p38/4 _/4 _/2 | "]);
    expect(shown({ part: 1 })).toBe("s1=3/4 _/4 _/2 | ");
  });
});

test("what another member adds to the beat at the same time stays in the voice it was in, or goes with a beat that went whole; both have the same score", () => {
  const { doc, at, partIds, barIds } = staff();
  typeNotes(doc, at("0"), [C, D]);
  const [mine, theirs] = apart(
    doc,
    (mine) => moveNotesToVoice(mine, cursorAt(mine, partIds[0]!, barIds[0]!, 3), null, 1),
    (theirs) => writeBeat(theirs, at("1/4"), QUARTER, E),
  );
  expect(docToJson(theirs!)).toEqual(docToJson(mine!));
  const content = docToJson(mine!).parts[0]!.content[barIds[0]!]!;
  expect([content["0:0"], content["0:1"]].map((beats) => beats!.map((beat) => [beat.at, Object.keys(beat.notes)]))).toEqual([[["1/4", ["n76"]]], [["0", ["n72"]]]]);
});
