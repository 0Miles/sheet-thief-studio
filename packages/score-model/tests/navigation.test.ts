// Moving the cursor (docs/spec/commands.md, section 3), over
// the places its voice has in each bar: where its beats and the rests between them start.
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  addPart,
  barsOf,
  changeLengthAt,
  type Cursor,
  cursorAt,
  deletePart,
  deleteSelection,
  docToJson,
  durationStep,
  insertBars,
  LOCAL,
  makeTupletAt,
  moveByBar,
  moveByBeat,
  moveByLine,
  moveByNote,
  moveByStaff,
  moveToBarEnd,
  moveToBarStart,
  moveToScoreEnd,
  moveToScoreStart,
  moveToVoice,
  observeScore,
  onNote,
  placesOf,
  type ScoreChange,
  setFret,
  setTimeSig,
  settleCursor,
  startLine,
  startOfScore,
  toggleAnacrusis,
  VOICE_NOT_OFFERED,
  writeBeat,
} from "../src/index";
import { copyOf, EIGHTH, editing, fret, HALF, QUARTER, typeNotes, wholeBars, WHOLE } from "./editing";
import { transactionsOf, undoOf } from "./support";

/**
 * A guitar over five bars: two quarters, nothing, a dotted half and a quarter, four quarters in a
 * bar then made 2/4 (two of them past its end), and one quarter.
 */
function score() {
  const made = editing({ bars: 5 });
  const { doc, at } = made;
  typeNotes(doc, at("0"), [fret(1), fret(2)]);
  typeNotes(doc, at("0", { bar: 2 }), [fret(3)], { value: 2, dots: 1 });
  typeNotes(doc, at("3/4", { bar: 2 }), [fret(4)]);
  typeNotes(doc, at("0", { bar: 3 }), [fret(5), fret(6), fret(7), fret(8)]);
  typeNotes(doc, at("0", { bar: 4 }), [fret(9)]);
  setTimeSig(doc, at("0", { bar: 3 }), wholeBars(at("0", { bar: 3 })), { numerator: 2, denominator: 4 });
  setTimeSig(doc, at("0", { bar: 4 }), wholeBars(at("0", { bar: 4 })), { numerator: 4, denominator: 4 });
  return made;
}

/** Where a cursor stands, as "bar:position". */
const placeOf = ({ barIds }: { barIds: string[] }, cursor: Cursor) => `${barIds.indexOf(cursor.barId)}:${cursor.at}`;

function walk(from: Cursor, move: (cursor: Cursor) => Cursor, times: number): Cursor[] {
  const seen = [from];
  for (let i = 0; i < times; i++) seen.push(move(seen.at(-1)!));
  return seen;
}

describe("the places of a bar", () => {
  test("every beat and every rest drawn between them; the start of the bar in an empty voice; beats past the end of the bar too", () => {
    const { doc, at } = score();
    expect([0, 1, 2, 3, 4].map((bar) => placesOf(doc, at("0", { bar })))).toEqual([["0", "1/4", "1/2"], ["0"], ["0", "3/4"], ["0", "1/4", "1/2", "3/4"], ["0", "1/4", "1/2"]]);
    expect(placesOf(doc, { ...at("0"), barId: "gone" })).toEqual([]);
    expect(placesOf(doc, at("0", { voice: "1:0" }))).toEqual([]);
  });

  test("an empty second voice has those of the first voice of its staff, and its own once it holds something", () => {
    const { doc, at } = editing({ parts: ["grand"] });
    typeNotes(doc, at("0"), [{ n60: {} }, { n62: {} }]);
    typeNotes(doc, at("0", { voice: "1:0" }), [{ n40: {} }], HALF);
    expect(placesOf(doc, at("0", { voice: "0:1" }))).toEqual(["0", "1/4", "1/2"]);
    expect(placesOf(doc, at("0", { voice: "1:1" }))).toEqual(["0", "1/2"]);
    writeBeat(doc, at("1/2", { voice: "0:1" }), QUARTER, { n50: {} });
    expect(placesOf(doc, at("0", { voice: "0:1" }))).toEqual(["0", "1/2", "3/4"]);
    expect(placesOf(doc, at("0", { bar: 1, voice: "0:1" }))).toEqual(["0"]);
  });

  test("a pickup bar, as long as what is in it, has one after its last beat, where typing goes on until the bar is full", () => {
    const { doc, at } = editing();
    toggleAnacrusis(doc, at("0"));
    expect(placesOf(doc, at("0"))).toEqual(["0"]);
    const next = typeNotes(doc, at("0"), [fret(1), fret(2)]);
    expect(next).toEqual(at("1/2"));
    expect(placesOf(doc, at("0"))).toEqual(["0", "1/4", "1/2"]);
    expect(settleCursor(doc, next)).toEqual(next);
    expect(moveByBeat(doc, next, 1)).toEqual(at("0", { bar: 1 }));
    expect(typeNotes(doc, next, [fret(3), fret(4)])).toEqual(at("0", { bar: 1 }));
    expect(placesOf(doc, at("0"))).toEqual(["0", "1/4", "1/2", "3/4"]);
  });
});

describe("along the staff", () => {
  test("→ goes through the beats and the rests of a bar, then to the first place of the next bar, on its line", () => {
    const made = score();
    const seen = walk(made.at("0", { line: 3 }), (cursor) => moveByBeat(made.doc, cursor, 1), 5);
    expect(seen.map((cursor) => placeOf(made, cursor))).toEqual(["0:0", "0:1/4", "0:1/2", "1:0", "2:0", "2:3/4"]);
    expect(seen.every((cursor) => cursor.line === 3)).toBe(true);
  });

  test("→ goes through the beats past the end of a bar too, then to the next bar; at the end of the score it stays", () => {
    const made = score();
    const seen = walk(made.at("1/4", { bar: 3 }), (cursor) => moveByBeat(made.doc, cursor, 1), 6);
    expect(seen.map((cursor) => placeOf(made, cursor))).toEqual(["3:1/4", "3:1/2", "3:3/4", "4:0", "4:1/4", "4:1/2", "4:1/2"]);
  });

  test("← goes to the last place of the bar before, and stays at the start of the score", () => {
    const made = score();
    const seen = walk(made.at("0", { bar: 2 }), (cursor) => moveByBeat(made.doc, cursor, -1), 5);
    expect(seen.map((cursor) => placeOf(made, cursor))).toEqual(["2:0", "1:0", "0:1/2", "0:1/4", "0:0", "0:0"]);
  });

  test("→ and ← go through the beats of a tuplet", () => {
    const made = editing();
    makeTupletAt(made.doc, made.at("1/4"), QUARTER, 3);
    const there = walk(made.at("0"), (cursor) => moveByBeat(made.doc, cursor, 1), 5);
    expect(there.map((cursor) => placeOf(made, cursor))).toEqual(["0:0", "0:1/4", "0:1/3", "0:5/12", "0:1/2", "1:0"]);
    const back = walk(there.at(-1)!, (cursor) => moveByBeat(made.doc, cursor, -1), 5);
    expect(back).toEqual([...there].reverse());
  });

  test("a move starts from the place that holds the cursor's position, though what was there is gone", () => {
    const made = score();
    expect(placeOf(made, moveByBeat(made.doc, made.at("1/3"), 1))).toBe("0:1/2");
    expect(placeOf(made, moveByBeat(made.doc, made.at("1/3"), -1))).toBe("0:0");
  });

  test("Home goes to the first place of the bar, End to the last", () => {
    const made = score();
    const ends = [0, 1, 2, 3].map((bar) => [placeOf(made, moveToBarStart(made.doc, made.at("1/2", { bar }))), placeOf(made, moveToBarEnd(made.doc, made.at("0", { bar })))]);
    expect(ends).toEqual([
      ["0:0", "0:1/2"],
      ["1:0", "1:0"],
      ["2:0", "2:3/4"],
      ["3:0", "3:3/4"],
    ]);
  });

  test("Ctrl+→ and Ctrl+← go to the first place of the next and the bar before, and stay at either end of the score", () => {
    const made = score();
    expect(placeOf(made, moveByBar(made.doc, made.at("1/4"), 1))).toBe("1:0");
    expect(placeOf(made, moveByBar(made.doc, made.at("3/4", { bar: 3 }), -1))).toBe("2:0");
    expect(moveByBar(made.doc, made.at("0"), -1)).toEqual(made.at("0"));
    expect(moveByBar(made.doc, made.at("1/4", { bar: 4 }), 1)).toEqual(made.at("1/4", { bar: 4 }));
  });

  test("Ctrl+Home and Ctrl+End go to the first and the last place of the score, in the voice of the cursor", () => {
    const { doc, at } = editing({ parts: ["grand"], bars: 3 });
    typeNotes(doc, at("0", { bar: 2, voice: "1:0" }), [{ n40: {} }]);
    const from = at("0", { bar: 1, voice: "1:0", line: 7 });
    expect(moveToScoreEnd(doc, from)).toEqual(at("1/2", { bar: 2, voice: "1:0", line: 7 }));
    expect(moveToScoreStart(doc, from)).toEqual(at("0", { voice: "1:0", line: 7 }));
    expect(moveToScoreEnd(doc, at("0"))).toEqual(at("0", { bar: 2 }));
  });

  test("a cursor whose bar is gone stays where it is, rather than jump to the first bar; no move writes anything", () => {
    const { doc, at, barIds } = score();
    const cursor = at("0", { bar: 2 });
    barsOf(doc).delete(barIds[2]!);
    const transactions = transactionsOf(doc);
    for (const step of [1, -1] as const) {
      expect(moveByBar(doc, cursor, step)).toEqual(cursor);
      expect(moveByBeat(doc, cursor, step)).toEqual(cursor);
      expect(moveByStaff(doc, cursor, step)).toEqual(cursor);
      expect(moveByNote(doc, cursor, step)).toEqual(cursor);
    }
    for (const move of [moveToBarStart, moveToBarEnd, moveToScoreStart, moveToScoreEnd]) expect(move(doc, cursor)).toEqual(cursor);
    expect(transactions.count).toBe(0);
  });
});

/**
 * A guitar, a keyboard on two staves and drums, over two bars of 4/4. The first bar: the guitar
 * holds a half and two quarters; the keyboard's upper staff four quarters, its lower staff a
 * whole, its upper staff's second voice a half; the drums nothing.
 */
function band() {
  const made = editing({ parts: ["fretted", "grand", "percussion"] });
  const { doc, at } = made;
  typeNotes(doc, at("0"), [fret(1)], HALF);
  typeNotes(doc, at("1/2"), [fret(2), fret(3)]);
  typeNotes(doc, at("0", { part: 1 }), [{ n77: {} }, { n77: {} }, { n77: {} }, { n77: {}, n64: {} }]);
  typeNotes(doc, at("0", { part: 1, voice: "0:1" }), [{ n60: {} }], HALF);
  typeNotes(doc, at("0", { part: 1, voice: "1:0" }), [{ n48: {} }], WHOLE);
  return made;
}

describe("across the staves", () => {
  test("a fretted part starts on its first string, the other kinds on the middle line of the staff", () => {
    expect(startLine("fretted")).toBe(1);
    expect(startLine("percussion")).toBe(4);
    expect(startLine("pitched")).toBe(4);
    const { doc, barIds, partIds } = band();
    expect(partIds.map((partId) => cursorAt(doc, partId, barIds[1]!).line)).toEqual([1, 4, 4]);
    expect(cursorAt(doc, partIds[0]!, barIds[0]!, 3)).toEqual({ partId: partIds[0], barId: barIds[0], voice: "0:0", at: "0", line: 3 });
  });

  test("going down a staff goes through those of a part, then to the first of the next part; up, back to the last of the one before; always at the same time", () => {
    const { doc, at } = band();
    const down = walk(at("3/4", { line: 3 }), (cursor) => moveByStaff(doc, cursor, 1), 4);
    expect(down).toEqual([
      at("3/4", { line: 3 }),
      at("3/4", { part: 1 }),
      at("0", { part: 1, voice: "1:0" }), // the whole that goes on at that time
      at("0", { part: 2 }),
      at("0", { part: 2 }), // the last staff of the last part: it stays
    ]);
    const up = walk(at("0", { part: 2 }), (cursor) => moveByStaff(doc, cursor, -1), 4);
    expect(up.map(({ partId, voice }) => [partId, voice])).toEqual([at("0", { part: 2 }), at("0", { part: 1, voice: "1:0" }), at("0", { part: 1 }), at("0"), at("0")].map(({ partId, voice }) => [partId, voice]));
  });

  test("moving to another part, the cursor takes the line it had there, else where the part starts, kept within its strings", () => {
    const { doc, at, barIds, partIds } = band();
    const bass = addPart(doc, { name: "Bass", kind: "fretted", tuning: [43, 38, 33, 28] });
    const onGuitar = at("0", { bar: 1, line: 6 });
    expect(moveByStaff(doc, onGuitar, 1, new Map([[partIds[1]!, 9]])).line).toBe(9);
    expect(moveByStaff(doc, onGuitar, 1).line).toBe(4);
    // From the drums to the bass, which has four strings.
    expect(moveByStaff(doc, at("0", { bar: 1, part: 2 }), 1, new Map([[bass, 6]]))).toEqual({ partId: bass, barId: barIds[1], voice: "0:0", at: "0", line: 4 });
    // Through the staves of one part the line stays.
    expect(moveByStaff(doc, at("0", { part: 1, line: 11 }), 1, new Map([[partIds[1]!, 2]]))).toEqual(at("0", { part: 1, voice: "1:0", line: 11 }));
  });

  test("the voice of the staff it leaves is kept where the part has it; a fretted part has only its first", () => {
    const { doc, at } = band();
    const second = at("0", { part: 1, voice: "0:1" });
    expect(moveByStaff(doc, second, 1)).toEqual(at("0", { part: 1, voice: "1:1" }));
    expect(moveByStaff(doc, second, -1)).toEqual(at("0"));
  });

  test("to the other voice the cursor goes at the same time: to the beat or the rest that holds it", () => {
    const { doc, at } = band();
    // The second quarter is inside the half of the second voice.
    expect(moveToVoice(doc, at("1/4", { part: 1 }), 1)).toEqual(at("0", { part: 1, voice: "0:1" }));
    // The last one is in the rest after it.
    expect(moveToVoice(doc, at("3/4", { part: 1 }), 1)).toEqual(at("1/2", { part: 1, voice: "0:1" }));
    expect(moveToVoice(doc, at("1/2", { part: 1, voice: "0:1" }), 0)).toEqual(at("1/2", { part: 1 }));
    // An empty second voice has the places of the first.
    expect(moveToVoice(doc, at("0", { part: 1, voice: "1:0" }), 1)).toEqual(at("0", { part: 1, voice: "1:1" }));
    typeNotes(doc, at("0", { bar: 1, part: 2 }), [{ p38: {} }, { p38: {} }]);
    expect(moveToVoice(doc, at("1/4", { bar: 1, part: 2 }), 1)).toEqual(at("1/4", { bar: 1, part: 2, voice: "0:1" }));
  });

  test("a voice the cursor is in already leaves it where it is; a fretted part's second voice is not offered", () => {
    const { doc, at } = band();
    expect(moveToVoice(doc, at("1/2"), 1)).toBe(VOICE_NOT_OFFERED);
    expect(moveToVoice(doc, at("1/2"), 0)).toEqual(at("1/2"));
  });
});

describe("across the lines", () => {
  test("the cursor moves across the strings of its part and stops at the outer ones; on a staff at four ledger positions", () => {
    const { doc, at } = band();
    expect(moveByLine(doc, at("0", { line: 5 }), 1).line).toBe(6);
    expect(moveByLine(doc, at("0", { line: 6 }), 1).line).toBe(6);
    expect(moveByLine(doc, at("0", { line: 1 }), -1).line).toBe(1);
    expect(moveByLine(doc, at("0", { part: 1, line: 12 }), 1).line).toBe(12);
    expect(moveByLine(doc, at("0", { part: 1, line: -4 }), -1).line).toBe(-4);
  });

  test("in normal mode the cursor goes onto a note of its beat: the line it has, else the nearest, the higher of two as near; on a rest it stays", () => {
    const { doc, at } = editing();
    writeBeat(doc, at("0"), QUARTER, { s2: { fret: 1 }, s4: { fret: 1 } });
    expect([1, 2, 3, 4, 6].map((line) => onNote(doc, at("0", { line })).line)).toEqual([2, 2, 2, 4, 4]);
    expect(onNote(doc, at("1/4", { line: 5 }))).toEqual(at("1/4", { line: 5 }));
  });

  test("a note above the lines the cursor moves over by itself takes the cursor there too", () => {
    const { doc, at } = editing({ parts: ["pitched"] });
    writeBeat(doc, at("0"), QUARTER, { n96: { spell: "C" } });
    expect(onNote(doc, at("0")).line).toBe(-11);
  });

  test("Alt+↓ and Alt+↑ go to the next note of the chord, then to the staff beside, onto its nearest note", () => {
    const { doc, at } = band();
    writeBeat(doc, at("3/4"), QUARTER, { s2: { fret: 1 }, s4: { fret: 1 } });
    const down = walk(at("3/4", { line: 2 }), (cursor) => moveByNote(doc, cursor, 1), 6);
    expect(down).toEqual([
      at("3/4", { line: 2 }),
      at("3/4", { line: 4 }),
      at("3/4", { part: 1, line: 0 }), // F5, the top note of the chord
      at("3/4", { part: 1, line: 8 }), // E4
      at("0", { part: 1, voice: "1:0", line: 5 }), // C3 on the bass staff
      at("0", { part: 2, line: 4 }), // a rest: where the part starts
      at("0", { part: 2, line: 4 }),
    ]);
    const up = walk(at("3/4", { part: 1, line: 8 }), (cursor) => moveByNote(doc, cursor, -1), 4);
    expect(up).toEqual([at("3/4", { part: 1, line: 8 }), at("3/4", { part: 1, line: 0 }), at("3/4", { line: 4 }), at("3/4", { line: 2 }), at("3/4", { line: 2 })]);
  });
});

describe("after a change", () => {
  test("a cursor whose beat another member removes stands on the place that holds its position", () => {
    const { doc, at, stored } = editing();
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3), fret(4)]);
    const theirs = copyOf(doc);
    deleteSelection(theirs, wholeBars(at("0")), at("0"));
    typeNotes(theirs, at("0"), [fret(5)], HALF);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(theirs));
    expect([...stored().keys()]).toEqual(["0"]);
    expect(settleCursor(doc, at("1/4", { line: 2 }))).toEqual(at("0", { line: 2 }));
    expect(settleCursor(doc, at("3/4", { line: 2 }))).toEqual(at("1/2", { line: 2 }));
    // One that stands on a place still stays, the same object.
    const still = at("1/2");
    expect(settleCursor(doc, still)).toBe(still);
  });

  test("in a voice another member empties it stands at the start of the bar", () => {
    const { doc, at, stored } = editing();
    typeNotes(doc, at("0"), [fret(1), fret(2)]);
    doc.transact(() => stored().clear(), "another");
    expect(settleCursor(doc, at("1/4"))).toEqual(at("0"));
  });

  test("after an undo of the beat it is on it stands on the rest drawn there", () => {
    const { doc, at } = editing();
    typeNotes(doc, at("0"), [fret(1), fret(2)]);
    const undo = undoOf(doc);
    const next = typeNotes(doc, at("1/2"), [fret(3)], EIGHTH);
    expect(settleCursor(doc, next)).toEqual(at("5/8"));
    undo.undo();
    expect(settleCursor(doc, next)).toEqual(at("1/2"));
  });

  test("once its part, its bar or its voice is gone, there is no place for it", () => {
    const { doc, at, partIds, barIds } = editing({ parts: ["fretted", "grand"] });
    expect(settleCursor(doc, at("0", { voice: "2:0" }))).toBeNull();
    deletePart(doc, partIds[1]!);
    expect(settleCursor(doc, at("0", { part: 1 }))).toBeNull();
    barsOf(doc).delete(barIds[1]!);
    expect(settleCursor(doc, at("0", { bar: 1 }))).toBeNull();
    // It then goes to the start of the score, on the line it had there last.
    expect(startOfScore(doc, new Map([[partIds[0]!, 5]]))).toEqual(at("0", { line: 5 }));
    expect(startOfScore(doc)).toEqual(at("0"));
    expect(startOfScore(new Y.Doc())).toBeNull();
  });

  test("a beat reading leaves out is no place of its own: its time is a rest", () => {
    const { doc, at, stored } = editing();
    typeNotes(doc, at("0"), [fret(1), fret(2), fret(3)]);
    stored().get("1/4")!.set("value", 3);
    expect(placesOf(doc, at("0"))).toEqual(["0", "1/4", "1/2", "3/4"]);
    typeNotes(doc, at("1/4"), [fret(2)], EIGHTH);
    stored().get("1/4")!.set("value", 3);
    expect(placesOf(doc, at("0"))).toEqual(["0", "1/4", "1/2", "3/4"]);
  });
});

test("a change inside bars names those bars; anything else is a change of structure", () => {
  const { doc, at, barIds } = score();
  const seen: ScoreChange[] = [];
  const stop = observeScore(doc, (change) => seen.push(change));

  setFret(doc, at("0"), 5);
  writeBeat(doc, at("0", { bar: 1 }), EIGHTH, {});
  doc.transact(() => {
    setFret(doc, at("0"), 7);
    changeLengthAt(doc, at("0", { bar: 2 }), durationStep(1));
  }, LOCAL);
  // Over the barline: both bars.
  writeBeat(doc, at("3/4"), HALF, fret(1));
  insertBars(doc, { after: barIds[4]!, count: 1 });
  addPart(doc, { name: "Bass", kind: "fretted" });
  stop();
  setFret(doc, at("0"), 9);

  expect(seen).toEqual([
    { kind: "content", barIds: new Set([barIds[0]]) },
    { kind: "content", barIds: new Set([barIds[1]]) },
    { kind: "content", barIds: new Set([barIds[0], barIds[2]]) },
    { kind: "content", barIds: new Set([barIds[0], barIds[1]]) },
    { kind: "structure" },
    { kind: "structure" },
  ]);
  expect(docToJson(doc).bars).toHaveLength(6);
});
