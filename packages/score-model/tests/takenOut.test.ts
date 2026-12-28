// Bars and parts taken out of the score (docs/spec/schema.md, section 1): they are read nowhere,
// kept with all they hold, put back by the server when another member wrote in what undoing took
// out, and dropped once they have been out long enough.
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  addPart,
  addPresetPart,
  allBars,
  allParts,
  barsOf,
  canAddPart,
  createScore,
  type Cursor,
  cursorAt,
  deleteBarsAt,
  deletePart,
  docToJson,
  divisionsOf,
  dropTakenOut,
  fillMissingContent,
  insertBarAt,
  insertBars,
  isInScore,
  lastRestore,
  MAX_BARS,
  MAX_NON_PERCUSSION_PARTS,
  movePart,
  observeScore,
  ordered,
  partsOf,
  putBackWritten,
  restoresOf,
  readScore,
  replaceScore,
  saysOut,
  type ScoreChange,
  seenIn,
  setFret,
  setTempo,
  setTimeSig,
  setTitle,
  writeOutMark,
} from "../src/index";
import { nestMaps } from "./fixtures/deep";
import { appendBeat, transactionsOf } from "./support";

const hand = (from: Y.Doc, to: Y.Doc): void => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));

/** A score of three bars and a guitar, and a copy of it another member has. */
function score() {
  const doc = new Y.Doc();
  createScore(doc, "Band");
  const barIds = insertBars(doc, { after: null, count: 3 });
  const partId = addPart(doc, { name: "Guitar", kind: "fretted" });
  const other = new Y.Doc();
  hand(doc, other);
  const at = (bar: number): Cursor => cursorAt(doc, partId, barIds[bar]!, 1);
  const type = (on: Y.Doc, cursor: Cursor, fret: number) => void setFret(on, appendBeat(on, cursor), fret);
  return { doc, other, barIds, partId, at, type, sync: () => (hand(doc, other), hand(other, doc)), order: () => docToJson(doc).bars.map(({ id }) => id) };
}

/** Take out what a member adds, as undoing that does. */
const undone = (doc: Y.Doc, item: Y.Map<unknown>) => doc.transact(() => writeOutMark(item, "undo", { out: true, seen: seenIn(doc, item) }));

test("the last mark says whether a bar is in the score; of two made at once the higher id, and one that says nothing leaves it to the others", () => {
  expect(saysOut([])).toBe(false);
  expect(saysOut([["a", { out: true, at: 1 }], ["b", { out: false, at: 2 }]])).toBe(false);
  expect(saysOut([["b", { out: true, at: 2 }], ["a", { out: false, at: 2 }]])).toBe(true);
  expect(saysOut([["a", { out: true, at: 1 }], ["b", { at: 2, seen: {} }]])).toBe(true);
  expect(saysOut([["a", "odd"], ["b", null]])).toBe(false);
});

test("a mark counts from when it is written, whatever the clock of the member before said", () => {
  const { doc, barIds } = score();
  const bar = allBars(doc).get(barIds[0]!)!;
  (bar.get("out") as Y.Map<unknown>).set("ahead", { out: true, at: Date.now() + 1e9 });
  expect(isInScore(bar)).toBe(false);
  writeOutMark(bar, "back", { out: false });
  expect(isInScore(bar)).toBe(true);
});

test("what is taken out is in the document but in no reading of the score, and writing in it changes nothing there", () => {
  const { doc, other, barIds, partId, at, type } = score();
  const keys = addPart(doc, { name: "Keys", kind: "pitched" });
  hand(doc, other);
  const changes: ScoreChange[] = [];
  deleteBarsAt(doc, at(1), null);
  deletePart(doc, keys);
  observeScore(doc, (change) => changes.push(change));
  type(other, at(1), 7);
  hand(other, doc);
  expect(changes).toEqual([]);
  expect(barsOf(doc).keys()).toEqual([barIds[0], barIds[2]]);
  expect(barsOf(doc).get(barIds[1]!)).toBeUndefined();
  expect(partsOf(doc).keys()).toEqual([partId]);
  expect(docToJson(doc)).toMatchObject({ bars: [{ id: barIds[0] }, { id: barIds[2] }], parts: [{ id: partId }] });
  expect(Object.keys(docToJson(doc).parts[0]!.content)).toHaveLength(2);
  expect(readScore(doc).invalid).toEqual([]);
  expect([allBars(doc).size, allParts(doc).size]).toEqual([3, 2]);
});

describe("the limits and the names count what is in the score", () => {
  test("a bar deleted makes room for another", () => {
    const { doc, at, order } = score();
    insertBars(doc, { after: order()[2]!, count: MAX_BARS - 3 });
    expect(insertBarAt(doc, at(0), "after")).toBe("tooManyBars");
    deleteBarsAt(doc, at(1), null);
    expect(insertBarAt(doc, at(0), "after")).not.toBe("tooManyBars");
    expect(order()).toHaveLength(MAX_BARS);
  });

  test("so does a part, and its number is free", () => {
    const { doc } = score();
    const first = addPresetPart(doc, "vocals")!;
    for (let more = 2; more < MAX_NON_PERCUSSION_PARTS; more++) addPresetPart(doc, "bass4");
    expect(canAddPart(doc, "pitched")).toBe(false);
    deletePart(doc, first);
    const again = addPresetPart(doc, "vocals")!;
    expect(partsOf(doc).get(again)!.get("name")).toBe(allParts(doc).get(first)!.get("name"));
  });
});

test("a bar and a part made while the others are out have a place in one another when those come back", () => {
  const { doc, at, partId } = score();
  addPart(doc, { name: "Keys", kind: "pitched" });
  deletePart(doc, partId);
  deleteBarsAt(doc, { ...at(0), partId: ordered(partsOf(doc))[0]! }, null);
  insertBars(doc, { after: null, count: 1 });
  addPart(doc, { name: "Drums", kind: "percussion" });
  const transactions = transactionsOf(doc);
  fillMissingContent(doc);
  expect(transactions.count).toBe(0);
});

test("what is put after a bar goes after those taken out that stand between it and the next", () => {
  const { doc, at, barIds } = score();
  deleteBarsAt(doc, at(1), null);
  const [added] = insertBars(doc, { after: barIds[0]!, count: 1 });
  expect(ordered(allBars(doc))).toEqual([barIds[0], barIds[1], added, barIds[2]]);
  const parts = ["Bass", "Keys"].map((name) => addPart(doc, { name, kind: "pitched" }));
  const [guitar] = ordered(partsOf(doc));
  deletePart(doc, parts[0]!);
  movePart(doc, guitar!, parts[1]!);
  expect(ordered(allParts(doc))).toEqual([parts[0], parts[1], guitar]);
});

test.each([Infinity, NaN, 0.5, "1", null])("a mark another client made at %s is none: everyone reads the same, and the bar can be deleted", (at) => {
  const { doc, other, at: place, barIds, sync, order } = score();
  writeOutMark(allBars(doc).get(barIds[1]!)!, "a", { out: true });
  sync();
  (allBars(doc).get(barIds[1]!)!.get("out") as Y.Map<unknown>).set("0", { out: false, at });
  (allBars(other).get(barIds[1]!)!.get("out") as Y.Map<unknown>).set("zzzz", { out: false, at });
  sync();
  for (const each of [doc, other]) expect(docToJson(each).bars).toHaveLength(2);
  deleteBarsAt(doc, place(0), null);
  expect(order()).toEqual([barIds[2]]);
  // A restore is told of in the same way.
  restoresOf(doc).set("theirs", at as number);
  const last = lastRestore(doc);
  expect(last).toBe(0);
  replaceScore(doc, docToJson(other));
  expect(Number.isSafeInteger(lastRestore(doc))).toBe(true);
});

describe("putBackWritten", () => {
  test("maps another client put thousands deep in one another in a bar that goes put it back, and break nothing", () => {
    const { doc, barIds } = score();
    const bar = allBars(doc).get(barIds[0]!)!;
    nestMaps(bar, "theirs", 8000);
    writeOutMark(bar, "undone", { out: true, seen: {} });
    putBackWritten(doc);
    expect(barsOf(doc).has(barIds[0]!)).toBe(true);
  });

  test("a bar undoing took out comes back with what another wrote in it at the same moment", () => {
    const { doc, other, partId, at, type, sync, order } = score();
    type(doc, at(0), 5);
    const [added] = insertBars(doc, { after: at(0).barId, count: 1 });
    sync();
    type(other, { ...at(0), barId: added! }, 7);
    undone(doc, allBars(doc).get(added!)!);
    sync();
    expect(order()).not.toContain(added);
    putBackWritten(doc);
    expect(order().indexOf(added!)).toBe(1);
    expect(docToJson(doc).parts[0]!.content[added!]!["0:0"]).toMatchObject([{ notes: { s1: { fret: 7 } } }]);
    expect(allBars(doc).has(partId)).toBe(false);
    const transactions = transactionsOf(doc);
    putBackWritten(doc);
    expect(transactions.count).toBe(0);
  });

  test("so does one whose tempo they set, and a part they moved", () => {
    const { doc, other, at, sync, order } = score();
    const [added] = insertBars(doc, { after: at(2).barId, count: 1 });
    const part = addPart(doc, { name: "Keys", kind: "pitched" });
    sync();
    setTempo(other, { ...at(0), barId: added! }, 90);
    movePart(other, part, null);
    undone(doc, allBars(doc).get(added!)!);
    undone(doc, allParts(doc).get(part)!);
    sync();
    putBackWritten(doc);
    expect(order().at(-1)).toBe(added);
    expect(ordered(partsOf(doc))[0]).toBe(part);
  });

  test("so does one they wrote in before the member saw it, though that member has brought it back and taken it out again since", () => {
    const { doc, other, at, type, sync } = score();
    const [added] = insertBars(doc, { after: at(2).barId, count: 1 });
    sync();
    const bar = allBars(doc).get(added!)!;
    undone(doc, bar);
    type(other, { ...at(0), barId: added! }, 7);
    sync();
    doc.transact(() => writeOutMark(bar, "restore", { seen: seenIn(doc, bar) }));
    putBackWritten(doc);
    expect(barsOf(doc).has(added!)).toBe(true);
    // Deleted since by a member who sees what is in it, it stays out.
    deleteBarsAt(doc, { ...at(0), barId: added! }, null);
    putBackWritten(doc);
    expect(barsOf(doc).has(added!)).toBe(false);
  });

  test("not for what the member saw in it, nor for the places others make in it, nor one a member deleted", () => {
    const { doc, other, at, type, sync } = score();
    type(other, at(1), 7);
    sync();
    undone(doc, allBars(doc).get(at(1).barId)!);
    addPart(other, { name: "Keys", kind: "pitched" });
    deleteBarsAt(doc, at(0), null);
    type(other, at(0), 7);
    sync();
    const left = docToJson(doc);
    const transactions = transactionsOf(doc);
    putBackWritten(doc);
    expect(transactions.count).toBe(0);
    expect(docToJson(doc)).toEqual(left);
    expect(left.bars).toHaveLength(1);
  });
});

test("dropTakenOut drops what has been out since before a time, with what the parts held in it, and nothing else: not how the music is divided", () => {
  const { doc, at, type, partId, barIds } = score();
  const keys = addPart(doc, { name: "Keys", kind: "pitched" });
  type(doc, at(1), 7);
  deleteBarsAt(doc, at(1), null);
  deletePart(doc, keys);
  setTimeSig(doc, at(0), null, { numerator: 3, denominator: 4 });
  const left = docToJson(doc);
  const transactions = transactionsOf(doc);
  dropTakenOut(doc, Date.now() - 1000);
  expect(transactions.count).toBe(0);
  dropTakenOut(doc, Date.now() + 1000);
  expect([...allBars(doc).keys()].sort()).toEqual(left.bars.map(({ id }) => id).sort());
  expect(divisionsOf(doc).size).toBe(1);
  expect([...allParts(doc).keys()]).toEqual([partId]);
  expect((allParts(doc).get(partId)!.get("content") as Y.Map<unknown>).has(barIds[1]!)).toBe(false);
  expect(docToJson(doc)).toEqual(left);
});

describe("a version restored", () => {
  test("writes only what differs: a score restored time after time does not grow by a copy each time", () => {
    const { doc, at, type, order } = score();
    insertBars(doc, { after: order()[2]!, count: 27 });
    for (const bar of docToJson(doc).bars) type(doc, { ...at(0), barId: bar.id }, 5);
    const version = docToJson(doc);
    const size = () => Y.encodeStateAsUpdate(doc).length;
    const first = size();
    const ROUNDS = 60;
    for (let round = 0; round < ROUNDS; round++) {
      setTitle(doc, `Now ${round}`);
      deleteBarsAt(doc, { ...at(0), barId: order()[round % 30]! }, null);
      replaceScore(doc, version);
      expect(docToJson(doc)).toEqual(version);
    }
    // A title, two marks and the restore itself.
    expect((size() - first) / ROUNDS).toBeLessThan(first / 40);
  });

  test("leaves what another types at the same moment in a bar the version does not change", () => {
    const { doc, other, at, type, sync } = score();
    const version = docToJson(doc);
    setTitle(doc, "Now");
    sync();
    type(other, at(1), 7);
    replaceScore(doc, version);
    sync();
    expect(docToJson(doc).title).toBe("Band");
    expect(docToJson(doc).parts[0]!.content[at(1).barId]!["0:0"]).toHaveLength(1);
    expect(docToJson(other)).toEqual(docToJson(doc));
  });

  test("says when, later each time", () => {
    const { doc } = score();
    const version = docToJson(doc);
    expect(lastRestore(doc)).toBe(0);
    const times = Array.from({ length: 3 }, () => (replaceScore(doc, version), lastRestore(doc)));
    expect(times[0]).toBeGreaterThan(0);
    expect(times[1]).toBeGreaterThan(times[0]!);
    expect(times[2]).toBeGreaterThan(times[1]!);
  });
});
