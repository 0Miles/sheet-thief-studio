// Structural commands (docs/spec/commands.md, section 6): bars inserted and deleted for every
// part at once, time signatures and tempo changes. Each is one transaction, one undo step.
import { expect, test } from "vitest";
import * as Y from "yjs";

import {
  addPart,
  appendBar,
  barsOf,
  contentOf,
  createScore,
  type Cursor,
  cursorAt,
  DEFAULT_KEY_SIG,
  DEFAULT_TEMPO,
  deleteBarsAt,
  docToJson,
  flagsOf,
  insertBarAt,
  insertBars,
  keySigAt,
  keySigsOf,
  LOCAL,
  MAX_BARS,
  ordered,
  partsOf,
  readScore,
  type Selection,
  setFret,
  setKeySig,
  setRepeat,
  setSection,
  setTempo,
  setTimeSig,
  setVoltas,
  startOfScore,
  structuralRange,
  tempoAt,
  type TimeSignature,
  toggleAnacrusis,
  voltaRepeatTimes,
} from "../src/index";
import { over, wholeBars } from "./editing";
import { appendBeat, drawn, transactionsOf, undoOf } from "./support";

const THREE_FOUR: TimeSignature = { numerator: 3, denominator: 4 };
const SIX_EIGHT: TimeSignature = { numerator: 6, denominator: 8 };

/** A guitar and a keyboard on two staves over `count` bars of 4/4. */
function band(count = 3) {
  const doc = new Y.Doc();
  createScore(doc, "Band");
  const barIds = insertBars(doc, { after: null, count });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  const keys = addPart(doc, { name: "Keys", kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }] });
  const at = (bar: number, line = 2): Cursor => cursorAt(doc, guitar, barIds[bar]!, line);
  const bars = () => docToJson(doc).bars;
  const signatures = () => bars().map((bar) => `${bar.timeSig.numerator}/${bar.timeSig.denominator}`);
  return { doc, barIds, guitar, keys, at, bars, signatures };
}

const barRange = (partId: string, anchorBarId: string, focusBarId: string): Selection => {
  const inBar = (barId: string): Cursor => ({ partId, barId, voice: "0:0", at: "0", line: 1 });
  return wholeBars(inBar(anchorBarId), inBar(focusBarId));
};

/** The cursor a command gave, failing on a refusal. */
function cursorOf(result: Cursor | string | null): Cursor {
  if (result === null || typeof result === "string") throw new Error(`refused: ${result}`);
  return result;
}

test("a bar inserted before the cursor's bar, or after it, gets a place in every part in one transaction, and the cursor moves to its first place", () => {
  const { doc, barIds, guitar, keys, at, bars } = band(2);
  const transactions = transactionsOf(doc);
  const before = cursorOf(insertBarAt(doc, { ...at(1), line: 4 }, "before"));
  expect(transactions.count).toBe(1);
  const after = cursorOf(insertBarAt(doc, at(1), "after"));
  expect(transactions.count).toBe(2);
  expect(bars().map((bar) => bar.id)).toEqual([barIds[0], before.barId, barIds[1], after.barId]);
  // On the cursor's line, at the start of the bar.
  expect(before).toEqual({ partId: guitar, barId: before.barId, voice: "0:0", at: "0", line: 4 });
  for (const partId of [guitar, keys]) {
    for (const barId of [before.barId, after.barId]) expect(contentOf(partsOf(doc).get(partId)!).has(barId)).toBe(true);
  }
  expect([...contentOf(partsOf(doc).get(keys)!).get(after.barId)!.keys()].sort()).toEqual(["0:0", "0:1", "1:0", "1:1"]);
});

test("a new bar takes the time signature of the bar before it, and the first bar that of the bar after it", () => {
  const { doc, barIds, at, signatures } = band(2);
  barsOf(doc).get(barIds[0]!)!.set("timeSig", THREE_FOUR);
  barsOf(doc).get(barIds[1]!)!.set("timeSig", SIX_EIGHT);
  insertBarAt(doc, at(1), "before");
  expect(signatures()).toEqual(["3/4", "3/4", "6/8"]);
  insertBarAt(doc, at(0), "before");
  expect(signatures()).toEqual(["3/4", "3/4", "3/4", "6/8"]);
  insertBarAt(doc, at(1), "after");
  expect(signatures()).toEqual(["3/4", "3/4", "3/4", "6/8", "6/8"]);
});

test("a new bar takes only the time signature: not the tempo, nor any other change that holds from a bar on", () => {
  const { doc, barIds, at, bars } = band(1);
  const first = barsOf(doc).get(barIds[0]!)!;
  first.set("tempo", 90);
  first.set("keySig", { fifths: 2, mode: "major" });
  first.set("section", "Intro");
  insertBarAt(doc, at(0), "after");
  expect(bars()[1]).toEqual({ id: bars()[1]!.id, timeSig: { numerator: 4, denominator: 4 } });
});

test("a time signature that cannot be read is not copied: the new bar is in 4/4", () => {
  const { doc, barIds, at, signatures } = band(1);
  // Read through parsePlain: an inherited numerator is not one of its own.
  barsOf(doc).get(barIds[0]!)!.set("timeSig", Object.assign(Object.create({ numerator: 3 }) as object, { denominator: 4 }));
  insertBarAt(doc, at(0), "after");
  expect(signatures()).toEqual(["4/4", "4/4"]);
});

test("a bar inserted first takes the pickup away from the bar that was first, in the same transaction", () => {
  const { doc, barIds, at } = band(2);
  barsOf(doc).get(barIds[0]!)!.set("anacrusis", true);
  const transactions = transactionsOf(doc);
  insertBarAt(doc, at(0), "before");
  expect(transactions.count).toBe(1);
  expect(barsOf(doc).get(barIds[0]!)!.has("anacrusis")).toBe(false);
});

test("+bar appends a bar after the last one, the cursor in it", () => {
  const { doc, barIds, at, bars } = band(2);
  const cursor = cursorOf(appendBar(doc, at(0)));
  expect(bars().map((bar) => bar.id)).toEqual([...barIds, cursor.barId]);
  expect(cursor).toMatchObject({ at: "0", voice: "0:0" });
});

test(`no command makes a score of more than ${MAX_BARS} bars`, () => {
  const { doc, at, bars } = band(1);
  expect(insertBars(doc, { after: null, count: MAX_BARS })).toEqual([]);
  expect(insertBars(doc, { after: null, count: MAX_BARS - 1 })).toHaveLength(MAX_BARS - 1);
  const transactions = transactionsOf(doc);
  const cursor = cursorAt(doc, at(0).partId, bars()[0]!.id);
  expect(insertBarAt(doc, cursor, "before")).toBe("tooManyBars");
  expect(insertBarAt(doc, cursor, "after")).toBe("tooManyBars");
  expect(appendBar(doc, cursor)).toBe("tooManyBars");
  expect(transactions.count).toBe(0);
  expect(bars()).toHaveLength(MAX_BARS);
});

test("a bar is not inserted beside a bar that is gone", () => {
  const { doc, barIds, at, bars } = band(2);
  const cursor = at(1);
  barsOf(doc).delete(barIds[1]!);
  expect(insertBars(doc, { after: barIds[1]!, count: 1 })).toEqual([]);
  expect(insertBarAt(doc, cursor, "after")).toEqual(cursor);
  expect(bars()).toHaveLength(1);
});

test("Ctrl+Delete deletes the cursor's bar from every part, and the cursor moves to the first place of the bar after it", () => {
  const { doc, barIds, guitar, keys, at, bars } = band(3);
  setFret(doc, appendBeat(doc, at(2), { value: 4 }), 5);
  const transactions = transactionsOf(doc);
  // From the middle of the bar too.
  appendBeat(doc, at(1), { value: 2 });
  const cursor = deleteBarsAt(doc, { ...at(1), at: "1/2" }, null);
  expect(transactions.count).toBe(2);
  expect(bars().map((bar) => bar.id)).toEqual([barIds[0], barIds[2]]);
  for (const partId of [guitar, keys]) expect(contentOf(partsOf(doc).get(partId)!).has(barIds[1]!)).toBe(false);
  expect(cursor).toEqual(at(2));
  // The last bar: the cursor goes to the bar before.
  expect(deleteBarsAt(doc, at(2), null)).toEqual(at(0));
});

test("Ctrl+Delete deletes a bar range, and every bar a beat range touches", () => {
  const { doc, barIds, keys, at, bars } = band(5);
  expect(deleteBarsAt(doc, at(0), barRange(keys, barIds[3]!, barIds[1]!))).toEqual(at(4));
  expect(bars().map((bar) => bar.id)).toEqual([barIds[0], barIds[4]]);
  const typed = appendBeat(doc, at(4), { value: 4 });
  expect(deleteBarsAt(doc, at(0), over(typed, typed))).toEqual(at(0));
  expect(bars().map((bar) => bar.id)).toEqual([barIds[0]]);
  const more = insertBars(doc, { after: barIds[0]!, count: 3 });
  // From one bar into the next, backwards, in another part than the cursor's.
  expect(deleteBarsAt(doc, at(0), over(cursorAt(doc, keys, more[1]!), cursorAt(doc, keys, more[0]!)))).toEqual({ ...at(0), barId: more[2] });
  expect(bars().map((bar) => bar.id)).toEqual([barIds[0], more[2]]);
});

test("the last bar is never deleted: deleting every bar is refused, and nothing changes", () => {
  const { doc, barIds, keys, at, bars } = band(2);
  const transactions = transactionsOf(doc);
  expect(deleteBarsAt(doc, at(0), barRange(keys, barIds[0]!, barIds[1]!))).toBe("lastBar");
  deleteBarsAt(doc, at(0), null);
  expect(deleteBarsAt(doc, at(1), null)).toBe("lastBar");
  expect(transactions.count).toBe(1);
  expect(bars().map((bar) => bar.id)).toEqual([barIds[1]]);
});

test("undo brings deleted bars back with what they held then", () => {
  const { doc, at } = band(3);
  const undo = undoOf(doc);
  const typed = appendBeat(doc, at(1), { value: 2 });
  setFret(doc, typed, 7);
  const before = docToJson(doc);
  undo.stopCapturing();
  deleteBarsAt(doc, at(1), null);
  undo.undo();
  expect(docToJson(doc)).toEqual(before);
});

test("deleting bars while another member types in them: what they typed meanwhile is gone, and undo brings back only what the bars held when deleted", () => {
  const { doc: a, barIds, guitar, at } = band(3);
  const b = new Y.Doc();
  const send = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
  const sync = () => {
    send(a, b);
    send(b, a);
  };
  sync();
  const fretsIn = (doc: Y.Doc, barId: string) => docToJson(doc).parts[0]!.content[barId]?.["0:0"]?.map((beat) => beat.notes.s2?.fret);
  const undo = new Y.UndoManager([barsOf(a), partsOf(a)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 });
  // Anna's beat is in the bar when she deletes it.
  setFret(a, appendBeat(a, at(1), { value: 4 }), 1);
  sync();
  // Ben types in the same bar before Anna's deletion reaches him.
  setFret(b, appendBeat(b, cursorAt(b, guitar, barIds[1]!, 2), { value: 4 }), 2);
  deleteBarsAt(a, at(1), null);
  sync();
  // The explicit exception to "nothing disappears silently" (docs/adr/0002, addendum).
  expect(docToJson(a)).toEqual(docToJson(b));
  expect(docToJson(b).bars.map((bar) => bar.id)).toEqual([barIds[0], barIds[2]]);
  expect(fretsIn(b, barIds[1]!)).toBeUndefined();

  undo.undo();
  sync();
  expect(docToJson(a)).toEqual(docToJson(b));
  expect(docToJson(b).bars.map((bar) => bar.id)).toEqual(barIds);
  // What the bar held when Anna deleted it comes back; Ben's beat, which arrived after, does not.
  expect(fretsIn(b, barIds[1]!)).toEqual([1]);
});

test("a time signature set without a bar range changes the cursor's bar and the bars after it that had the same one, up to the next change", () => {
  const { doc, barIds, at, signatures } = band(5);
  barsOf(doc).get(barIds[3]!)!.set("timeSig", SIX_EIGHT);
  const transactions = transactionsOf(doc);
  expect(setTimeSig(doc, at(1), null, THREE_FOUR)).toBe(true);
  expect(transactions.count).toBe(1);
  expect(signatures()).toEqual(["4/4", "3/4", "3/4", "6/8", "4/4"]);
  // The bar before a change: that bar only.
  setTimeSig(doc, at(2), null, { numerator: 2, denominator: 2 });
  expect(signatures()).toEqual(["4/4", "3/4", "2/2", "6/8", "4/4"]);
  // From the first bar: up to the bar whose time signature differs, not past it to one that is the same again.
  setTimeSig(doc, at(0), null, SIX_EIGHT);
  expect(signatures()).toEqual(["6/8", "3/4", "2/2", "6/8", "4/4"]);
});

test("a time signature set with a bar range, or a beat range, changes those bars only", () => {
  const { doc, barIds, keys, at, signatures } = band(5);
  setTimeSig(doc, at(0), barRange(keys, barIds[3]!, barIds[1]!), THREE_FOUR);
  expect(signatures()).toEqual(["4/4", "3/4", "3/4", "3/4", "4/4"]);
  const typed = appendBeat(doc, at(4), { value: 4 });
  setTimeSig(doc, at(0), over(typed, typed), SIX_EIGHT);
  expect(signatures()).toEqual(["4/4", "3/4", "3/4", "3/4", "6/8"]);
  setTimeSig(doc, at(0), over(typed, at(3)), THREE_FOUR);
  expect(signatures()).toEqual(["4/4", "3/4", "3/4", "3/4", "3/4"]);
});

test("a time signature out of range is refused; one already there writes nothing", () => {
  const { doc, at, signatures } = band(2);
  const transactions = transactionsOf(doc);
  for (const wrong of [
    { numerator: 0, denominator: 4 },
    { numerator: 33, denominator: 4 },
    { numerator: 3, denominator: 3 },
    { numerator: 2.5, denominator: 4 },
  ]) {
    expect(setTimeSig(doc, at(0), null, wrong as TimeSignature)).toBe(false);
  }
  expect(setTimeSig(doc, at(0), null, { numerator: 4, denominator: 4 })).toBe(true);
  expect(transactions.count).toBe(0);
  expect(signatures()).toEqual(["4/4", "4/4"]);
});

test("a tempo is written on the cursor's bar only, and clearing it takes that change away", () => {
  const { doc, at, bars } = band(3);
  const transactions = transactionsOf(doc);
  expect(setTempo(doc, at(1), 90)).toBe(true);
  expect(bars().map((bar) => bar.tempo)).toEqual([undefined, 90, undefined]);
  expect(setTempo(doc, at(1), 90)).toBe(true);
  expect(transactions.count).toBe(1);
  expect(setTempo(doc, at(1), null)).toBe(true);
  expect(bars().map((bar) => bar.tempo)).toEqual([undefined, undefined, undefined]);
  expect(setTempo(doc, at(1), null)).toBe(true);
  expect(transactions.count).toBe(2);
});

test("a tempo out of 20 to 400 is refused", () => {
  const { doc, at, bars } = band(1);
  for (const wrong of [19, 401, Number.NaN, Number.POSITIVE_INFINITY]) expect(setTempo(doc, at(0), wrong)).toBe(false);
  expect(setTempo(doc, at(0), 20)).toBe(true);
  expect(setTempo(doc, at(0), 400)).toBe(true);
  expect(bars()[0]!.tempo).toBe(400);
});

test("structural commands on a bar that is gone change nothing", () => {
  const { doc, barIds, at } = band(2);
  const cursor = at(1);
  barsOf(doc).delete(barIds[1]!);
  const transactions = transactionsOf(doc);
  expect(setTimeSig(doc, cursor, null, THREE_FOUR)).toBe(false);
  expect(setTempo(doc, cursor, 90)).toBe(false);
  expect(deleteBarsAt(doc, cursor, null)).toEqual(cursor);
  expect(transactions.count).toBe(0);
});

test("a structural command reads a bar range as its bars, a beat range as the bars it touches, and no selection as none", () => {
  const { doc, barIds, guitar, keys } = band(4);
  expect(structuralRange(doc, barRange(keys, barIds[2]!, barIds[0]!))).toEqual(barIds.slice(0, 3));
  const inKeys = (bar: number, voice: string) => ({ ...cursorAt(doc, keys, barIds[bar]!), voice });
  expect(structuralRange(doc, over(inKeys(3, "0:0"), inKeys(3, "0:0")))).toEqual([barIds[3]]);
  // From the bass staff back up to the guitar: the staves do not matter, only the time.
  expect(structuralRange(doc, over(inKeys(3, "1:1"), cursorAt(doc, guitar, barIds[1]!)))).toEqual(barIds.slice(1));
  expect(structuralRange(doc, null)).toBeNull();
});

test("the start of the score is the first place of the first bar of the first part that can be drawn", () => {
  const { doc, barIds, guitar, keys } = band(2);
  expect(startOfScore(doc)).toEqual(cursorAt(doc, guitar, barIds[0]!));
  expect(startOfScore(doc, new Map([[guitar, 5]]))).toEqual(cursorAt(doc, guitar, barIds[0]!, 5));
  partsOf(doc).get(guitar)!.set("kind", "lute");
  expect(startOfScore(doc)).toEqual(cursorAt(doc, keys, barIds[0]!));
  expect(startOfScore(new Y.Doc())).toBeNull();
});

test("the tempo in force in a bar is that of the last bar up to it that changes it, else 120", () => {
  const { doc, barIds, at } = band(4);
  setTempo(doc, at(1), 90);
  setTempo(doc, at(3), 140);
  const score = docToJson(doc);
  expect(barIds.map((barId) => tempoAt(score, barId))).toEqual([DEFAULT_TEMPO, 90, 90, 140]);
  expect(tempoAt(score, "gone")).toBeUndefined();
});

/** Two members' copies of the band score, and a way to exchange their changes. */
function twoCopies(count = 3) {
  const first = band(count);
  const other = new Y.Doc();
  const send = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
  const sync = () => {
    send(first.doc, other);
    send(other, first.doc);
  };
  sync();
  return { ...first, other, sync };
}

/** Hand every member's changes to every other member. */
function syncAll(...docs: Y.Doc[]): void {
  for (const from of docs) for (const to of docs) if (from !== to) Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
}

/** The ordering keys of the bars of a document, in score order. */
const barKeys = (doc: Y.Doc) => ordered(barsOf(doc)).map((barId) => barsOf(doc).get(barId)!.get("order") as string);

/** Every key differs, and sorting them gives score order: no two items left to sort by id. */
function keysApart(doc: Y.Doc): void {
  const keys = barKeys(doc);
  expect(new Set(keys).size).toBe(keys.length);
  expect([...keys].sort()).toEqual(keys);
}

/** A bar inserted after every bar in turn, and before the first: none of them throws. */
function insertEverywhere(doc: Y.Doc, partId: string): void {
  for (const barId of ordered(barsOf(doc))) expect(typeof insertBarAt(doc, cursorAt(doc, partId, barId), "after")).toBe("object");
  expect(typeof insertBarAt(doc, cursorAt(doc, partId, ordered(barsOf(doc))[0]!), "before")).toBe("object");
}

test("bars two members insert at the same place at once get keys of their own, both right after that bar, the same for both", () => {
  const { doc: a, other: b, sync, barIds, guitar } = twoCopies(2);
  const anna = cursorOf(insertBarAt(a, cursorAt(a, guitar, barIds[0]!), "after"));
  const ben = cursorOf(insertBarAt(b, cursorAt(b, guitar, barIds[0]!), "after"));
  sync();
  expect(docToJson(a)).toEqual(docToJson(b));
  const order = ordered(barsOf(a));
  expect(order[0]).toBe(barIds[0]);
  expect(order.slice(1, 3).sort()).toEqual([anna.barId, ben.barId].sort());
  expect(order[3]).toBe(barIds[1]);
  keysApart(a);
  // Between the two, before the first, after the second: each lands where it was put.
  const [first, second] = order.slice(1, 3) as [string, string];
  const between = cursorOf(insertBarAt(b, cursorAt(b, guitar, second), "before"));
  const front = cursorOf(insertBarAt(b, cursorAt(b, guitar, first), "before"));
  const back = cursorOf(insertBarAt(a, cursorAt(a, guitar, second), "after"));
  sync();
  expect(ordered(barsOf(a))).toEqual([barIds[0], front.barId, first, between.barId, second, back.barId, barIds[1]]);
  expect(docToJson(a)).toEqual(docToJson(b));
  keysApart(b);
  insertEverywhere(a, guitar);
});

test("one member inserting after a bar while another inserts after the next, at once, both land where they were put: 200 times", () => {
  for (let run = 0; run < 200; run++) {
    const { doc: a, other: b, sync, barIds, guitar } = twoCopies(3);
    const [x, y] = barIds as [string, string, string];
    const anna = cursorOf(insertBarAt(a, cursorAt(a, guitar, x), "after"));
    const ben = cursorOf(insertBarAt(b, cursorAt(b, guitar, y), "after"));
    sync();
    expect(ordered(barsOf(a))).toEqual([x, anna.barId, y, ben.barId, barIds[2]]);
    expect(ordered(barsOf(b))).toEqual(ordered(barsOf(a)));
    keysApart(a);
  }
});

test("three members inserting at the same place at once, in either order of arrival, all land right after that bar, the same for all, and any insertion after goes where it is put", () => {
  const { doc: a, barIds, guitar } = band(2);
  const b = new Y.Doc();
  const c = new Y.Doc();
  syncAll(a, b, c);
  const made = [a, b, c].map((doc) => cursorOf(insertBarAt(doc, cursorAt(doc, guitar, barIds[0]!), "after")).barId);
  // Each hears of the others in another order.
  syncAll(c, b, a);
  for (const doc of [a, b, c]) {
    const order = ordered(barsOf(doc));
    expect(order[0]).toBe(barIds[0]);
    expect(order.slice(1, 4).sort()).toEqual([...made].sort());
    expect(order[4]).toBe(barIds[1]);
    expect(docToJson(doc)).toEqual(docToJson(a));
  }
  keysApart(a);
  // After each of them, by another member each time.
  const order = ordered(barsOf(a));
  const after = order.slice(1, 4).map((barId, i) => {
    const doc = [b, c, a][i]!;
    return cursorOf(insertBarAt(doc, cursorAt(doc, guitar, barId), "after")).barId;
  });
  syncAll(a, b, c);
  expect(ordered(barsOf(c))).toEqual([order[0], order[1], after[0], order[2], after[1], order[3], after[2], order[4]]);
  for (const doc of [a, b]) expect(docToJson(doc)).toEqual(docToJson(c));
  insertEverywhere(c, guitar);
});

test("where the key made between two bars is a prefix of the next bar's key (a1 below a1Y), two members inserting there at once still get keys of their own, below it: 50 times", () => {
  for (let run = 0; run < 50; run++) {
    const { doc: a, other: b, sync, barIds, guitar } = twoCopies(2);
    barsOf(a).get(barIds[0]!)!.set("order", "a0");
    barsOf(a).get(barIds[1]!)!.set("order", "a1Y");
    sync();
    const made = [a, b].map((doc) => cursorOf(insertBarAt(doc, cursorAt(doc, guitar, barIds[0]!), "after")).barId);
    sync();
    expect(ordered(barsOf(a))[0]).toBe(barIds[0]);
    expect(ordered(barsOf(a)).slice(1, 3).sort()).toEqual(made.sort());
    expect(ordered(barsOf(a))[3]).toBe(barIds[1]);
    keysApart(a);
  }
});

test("bars that share a key, as members inserted them before keys had a suffix, are left as they are: a bar inserted after the first goes after all of them, and nothing throws", () => {
  const { doc, barIds, guitar } = band(4);
  const [x, y] = [barIds[1]!, barIds[2]!];
  barsOf(doc).get(y)!.set("order", barsOf(doc).get(x)!.get("order"));
  const tied = ordered(barsOf(doc)).slice(1, 3);
  const keys = barKeys(doc);
  const added = cursorOf(insertBarAt(doc, cursorAt(doc, guitar, tied[0]!), "after"));
  expect(ordered(barsOf(doc))).toEqual([barIds[0], ...tied, added.barId, barIds[3]]);
  // No other bar's key was changed.
  expect(barKeys(doc).filter((key) => key !== barsOf(doc).get(added.barId)!.get("order"))).toEqual(keys);
  insertEverywhere(doc, guitar);
});

test("parts two members add at once get keys of their own, sort the same for both, and a part added after them comes last", () => {
  const { doc: a, other: b, sync, guitar, keys } = twoCopies(1);
  const bass = addPart(a, { name: "Bass", kind: "fretted", tuning: [43, 38, 33, 28] });
  const drums = addPart(b, { name: "Drums", kind: "percussion" });
  sync();
  expect(partsOf(a).get(bass)!.get("order")).not.toBe(partsOf(a).get(drums)!.get("order"));
  const order = docToJson(a).parts.map((part) => part.id);
  expect(order.slice(0, 2)).toEqual([guitar, keys]);
  expect(order.slice(2).sort()).toEqual([bass, drums].sort());
  expect(docToJson(b).parts.map((part) => part.id)).toEqual(order);
  const vocals = addPart(b, { name: "Vocals", kind: "pitched" });
  sync();
  expect(docToJson(a).parts.map((part) => part.id)).toEqual([...order, vocals]);
});

test("two members each deleting one of the last two bars leave a score of no bars: it still reads, and +bar makes its first bar again to type in", () => {
  const { doc: a, other: b, sync, barIds, guitar, keys } = twoCopies(2);
  expect(deleteBarsAt(a, cursorAt(a, guitar, barIds[0]!), null)).not.toBe("lastBar");
  expect(deleteBarsAt(b, cursorAt(b, guitar, barIds[1]!), null)).not.toBe("lastBar");
  sync();
  const { score, invalid } = readScore(a);
  expect(score.bars).toEqual([]);
  expect(score.parts.map((part) => [part.id, part.content])).toEqual([
    [guitar, {}],
    [keys, {}],
  ]);
  expect(flagsOf(score, invalid)).toEqual([]);
  expect(startOfScore(a)).toBeNull();

  const cursor = cursorOf(appendBar(a, null));
  const [bar] = docToJson(a).bars;
  expect(bar).toEqual({ id: cursor.barId, timeSig: { numerator: 4, denominator: 4 } });
  expect(cursor).toEqual(cursorAt(a, guitar, bar!.id));
  setFret(a, cursor, 3);
  sync();
  expect(docToJson(b).parts[0]!.content[bar!.id]!["0:0"]!.map((beat) => beat.notes)).toEqual([{ s1: { fret: 3 } }]);
});

test("undoing a bar one inserted takes away what another member typed in it meanwhile", () => {
  const { doc: a, other: b, sync, barIds, guitar } = twoCopies(2);
  const undo = new Y.UndoManager([barsOf(a), partsOf(a)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 });
  const added = cursorOf(insertBarAt(a, cursorAt(a, guitar, barIds[0]!), "after"));
  sync();
  setFret(b, appendBeat(b, cursorAt(b, guitar, added.barId, 2), { value: 4 }), 9);
  sync();
  expect(docToJson(a).parts[0]!.content[added.barId]!["0:0"]).toHaveLength(1);
  undo.undo();
  sync();
  // Yjs takes the bar's content away with the bar, whoever wrote in it (docs/spec/commands.md, section 9).
  expect(docToJson(b).bars.map((bar) => bar.id)).toEqual(barIds);
  expect(docToJson(b).parts[0]!.content[added.barId]).toBeUndefined();
  expect(docToJson(a)).toEqual(docToJson(b));
  // Done again, the bar comes back with that beat: redo restores what the undo removed.
  undo.redo();
  sync();
  expect(docToJson(b).parts[0]!.content[added.barId]?.["0:0"]?.map((beat) => beat.notes)).toEqual([{ s2: { fret: 9 } }]);
  expect(docToJson(a)).toEqual(docToJson(b));
});

// Keys, sections, repeats, voltas and the pickup bar (#23) ------------------------------------------

const G_MAJOR = { fifths: 1, mode: "major" } as const;
const E_MINOR = { fifths: 1, mode: "minor" } as const;
const C_MINOR = { fifths: -3, mode: "minor" } as const;

test("a key is written on the cursor's bar only and holds from there on; clearing it takes that change away", () => {
  const { doc, barIds, at, bars } = band(3);
  const transactions = transactionsOf(doc);
  expect(setKeySig(doc, at(1), G_MAJOR)).toBe(true);
  expect(bars().map((bar) => bar.keySig)).toEqual([undefined, G_MAJOR, undefined]);
  expect(barIds.map((barId) => keySigAt(docToJson(doc), barId))).toEqual([DEFAULT_KEY_SIG, G_MAJOR, G_MAJOR]);
  expect(setKeySig(doc, at(1), { fifths: 1, mode: "major" })).toBe(true);
  expect(transactions.count).toBe(1);
  expect(setKeySig(doc, at(1), E_MINOR)).toBe(true);
  expect(bars()[1]!.keySig).toEqual(E_MINOR);
  expect(setKeySig(doc, at(1), null)).toBe(true);
  expect(setKeySig(doc, at(1), null)).toBe(true);
  expect(transactions.count).toBe(3);
  expect(bars().map((bar) => bar.keySig)).toEqual([undefined, undefined, undefined]);
  expect(keySigAt(docToJson(doc), "gone")).toBeUndefined();
});

test("the key in force is a copy for each bar: changing one changes neither the default, nor the score, nor another bar", () => {
  const { doc, at } = band(3);
  setKeySig(doc, at(1), G_MAJOR);
  const score = docToJson(doc);
  const keys = keySigsOf(score.bars);
  expect(Object.isFrozen(DEFAULT_KEY_SIG)).toBe(true);
  keys[0]!.fifths = 5;
  keys[1]!.fifths = 6;
  expect(DEFAULT_KEY_SIG).toEqual({ fifths: 0, mode: "major" });
  expect(score.bars[1]!.keySig).toEqual(G_MAJOR);
  expect(keys[2]).toEqual(G_MAJOR);
  expect(keySigsOf(score.bars)[0]).toEqual(DEFAULT_KEY_SIG);
});

test("a key out of range is refused; a key that cannot be read is written over", () => {
  const { doc, barIds, at, bars } = band(1);
  for (const wrong of [
    { fifths: 8, mode: "major" },
    { fifths: -8, mode: "minor" },
    { fifths: 1.5, mode: "major" },
    { fifths: 0, mode: "dorian" },
  ]) {
    expect(setKeySig(doc, at(0), wrong as never)).toBe(false);
  }
  expect(bars()[0]!.keySig).toBeUndefined();
  // Read through parsePlain: an inherited mode is not one of its own.
  barsOf(doc).get(barIds[0]!)!.set("keySig", Object.assign(Object.create({ mode: "major" }) as object, { fifths: 1 }));
  expect(readScore(doc).invalid.map((flag) => flag.what)).toEqual(["bar.keySig"]);
  expect(setKeySig(doc, at(0), G_MAJOR)).toBe(true);
  expect(readScore(doc).invalid).toEqual([]);
  expect(bars()[0]!.keySig).toEqual(G_MAJOR);
});

test("a section name is written on the cursor's bar only, of 1 to 64 characters; clearing takes it away", () => {
  const { doc, at, bars } = band(2);
  expect(setSection(doc, at(1), "副歌")).toBe(true);
  expect(bars().map((bar) => bar.section)).toEqual([undefined, "副歌"]);
  expect(setSection(doc, at(1), "")).toBe(false);
  expect(setSection(doc, at(1), "x".repeat(65))).toBe(false);
  expect(setSection(doc, at(1), "x".repeat(64))).toBe(true);
  expect(setSection(doc, at(1), null)).toBe(true);
  expect(bars().map((bar) => bar.section)).toEqual([undefined, undefined]);
});

test("a repeat over a bar range starts on its first bar and ends on its last, played the times given in all, one transaction", () => {
  const { doc, barIds, keys, bars } = band(4);
  const undo = undoOf(doc);
  const transactions = transactionsOf(doc);
  const cursor = cursorAt(doc, keys, barIds[2]!);
  expect(setRepeat(doc, cursor, barRange(keys, barIds[2]!, barIds[1]!), { times: 3 })).toBe(true);
  expect(transactions.count).toBe(1);
  const marks = () => bars().map((bar) => [bar.repeatStart ?? null, bar.repeatEnd ?? null]);
  expect(marks()).toEqual([
    [null, null],
    [true, null],
    [null, 3],
    [null, null],
  ]);
  undo.undo();
  expect(marks()).toEqual([
    [null, null],
    [null, null],
    [null, null],
    [null, null],
  ]);
});

test("a repeat without a selection, or with a beat range in one bar, starts and ends on that one bar", () => {
  const { doc, barIds, keys, at, bars } = band(3);
  expect(setRepeat(doc, at(0), null, { times: 2 })).toBe(true);
  const last = cursorAt(doc, keys, barIds[2]!);
  expect(setRepeat(doc, at(0), over(last, last), { times: 4 })).toBe(true);
  expect(bars().map((bar) => [bar.repeatStart ?? null, bar.repeatEnd ?? null])).toEqual([
    [true, 2],
    [null, null],
    [true, 4],
  ]);
});

test("the start and the end of a repeat are cleared each alone, from the bar each is written on; nothing else changes", () => {
  const { doc, barIds, keys, at, bars } = band(4);
  setRepeat(doc, at(0), barRange(keys, barIds[0]!, barIds[3]!), { times: 2 });
  setRepeat(doc, at(1), barRange(keys, barIds[1]!, barIds[2]!), { times: 2 });
  const marks = () => bars().map((bar) => [bar.repeatStart ?? null, bar.repeatEnd ?? null]);
  expect(setRepeat(doc, at(1), barRange(keys, barIds[1]!, barIds[2]!), { clear: "end" })).toBe(true);
  expect(marks()).toEqual([
    [true, null],
    [true, null],
    [null, null],
    [null, 2],
  ]);
  expect(setRepeat(doc, at(0), null, { clear: "start" })).toBe(true);
  expect(marks()).toEqual([
    [null, null],
    [true, null],
    [null, null],
    [null, 2],
  ]);
  const transactions = transactionsOf(doc);
  // Clearing what is not there writes nothing.
  expect(setRepeat(doc, at(0), null, { clear: "end" })).toBe(true);
  expect(transactions.count).toBe(0);
});

test("a repeat played fewer than 2 or more than 32 times in all is refused", () => {
  const { doc, at, bars } = band(1);
  for (const wrong of [1, 33, 2.5, Number.NaN]) expect(setRepeat(doc, at(0), null, { times: wrong })).toBe(false);
  expect(bars()[0]).not.toHaveProperty("repeatStart");
  expect(setRepeat(doc, at(0), null, { times: 32 })).toBe(true);
  expect(bars()[0]!.repeatEnd).toBe(32);
});

test("voltas are written on every bar of the selection, else the cursor's, each one undo step; an empty list clears them", () => {
  const { doc, barIds, keys, at, bars } = band(4);
  const undo = undoOf(doc);
  expect(setVoltas(doc, at(1), barRange(keys, barIds[1]!, barIds[2]!), [1, 2])).toBe(true);
  expect(setVoltas(doc, at(3), null, [3])).toBe(true);
  expect(bars().map((bar) => bar.voltas)).toEqual([undefined, [1, 2], [1, 2], [3]]);
  expect(setVoltas(doc, at(1), barRange(keys, barIds[1]!, barIds[3]!), [])).toBe(true);
  expect(bars().map((bar) => bar.voltas)).toEqual([undefined, undefined, undefined, undefined]);
  undo.undo();
  expect(bars().map((bar) => bar.voltas)).toEqual([undefined, [1, 2], [1, 2], [3]]);
  undo.undo();
  undo.undo();
  expect(bars().map((bar) => bar.voltas)).toEqual([undefined, undefined, undefined, undefined]);
});

test("voltas not of 1 to 8 in increasing order are refused", () => {
  const { doc, at, bars } = band(1);
  for (const wrong of [[0], [9], [2, 1], [1, 1], [1.5]]) expect(setVoltas(doc, at(0), null, wrong)).toBe(false);
  expect(bars()[0]!.voltas).toBeUndefined();
  expect(setVoltas(doc, at(0), null, [1, 3, 8])).toBe(true);
  expect(bars()[0]!.voltas).toEqual([1, 3, 8]);
});

test("voltas belong to the repeat that ends among the bars with voltas around them, else just before them; without one, the score is played once", () => {
  const { doc, barIds, keys, at } = band(6);
  const times = (...bars: number[]) => voltaRepeatTimes(docToJson(doc), bars.map((bar) => barIds[bar]!));
  expect(times(2)).toBe(1);
  // Bars 2 to 3 played three times; bar 3 the first ending, bar 4 the second.
  setRepeat(doc, at(1), barRange(keys, barIds[1]!, barIds[2]!), { times: 3 });
  expect(times(2)).toBe(3);
  setVoltas(doc, at(2), null, [1]);
  expect(times(3)).toBe(3);
  // Another end on bar 4, after the first ending: the first end in the run of voltas still counts.
  setRepeat(doc, at(3), null, { times: 4 });
  setRepeat(doc, at(3), null, { clear: "start" });
  expect(times(3)).toBe(3);
  // Bar 6, far from any ending, with no voltas between: played once.
  expect(times(5)).toBe(1);
  expect(times()).toBe(1);
});

test("the pickup bar is toggled on the first bar only, one undo step each, and is refused on the second", () => {
  const { doc, at, bars } = band(2);
  const undo = undoOf(doc);
  const transactions = transactionsOf(doc);
  expect(toggleAnacrusis(doc, at(1))).toBe(false);
  expect(transactions.count).toBe(0);
  expect(toggleAnacrusis(doc, at(0))).toBe(true);
  expect(bars().map((bar) => bar.anacrusis)).toEqual([true, undefined]);
  expect(toggleAnacrusis(doc, at(0))).toBe(true);
  expect(bars().map((bar) => bar.anacrusis)).toEqual([undefined, undefined]);
  undo.undo();
  expect(bars()[0]!.anacrusis).toBe(true);
});

test("a pickup that cannot be read is no pickup: toggling it sets one", () => {
  const { doc, barIds, at, bars } = band(1);
  barsOf(doc).get(barIds[0]!)!.set("anacrusis", "yes");
  expect(bars()[0]!.anacrusis).toBeUndefined();
  expect(toggleAnacrusis(doc, at(0))).toBe(true);
  expect(bars()[0]!.anacrusis).toBe(true);
});

test("a first bar is filled with rests until it is a pickup, then only as long as what is in it; the other bars stay full", () => {
  const { doc, barIds, guitar, at } = band(2);
  for (const bar of [0, 1]) setFret(doc, appendBeat(doc, cursorAt(doc, guitar, barIds[bar]!, 2), { value: 4 }), 5);
  const shown = () => [0, 1].map((bar) => drawn(doc, at(bar)));
  expect(shown()).toEqual(["s2=5/4 _/4 _/2", "s2=5/4 _/4 _/2"]);
  toggleAnacrusis(doc, at(0));
  expect(shown()).toEqual(["s2=5/4", "s2=5/4 _/4 _/2"]);
  expect(flagsOf(docToJson(doc))).toEqual([]);
  toggleAnacrusis(doc, at(0));
  expect(shown()).toEqual(["s2=5/4 _/4 _/2", "s2=5/4 _/4 _/2"]);
});

test("a shorter time signature moves no beat: those past the end of the bar stay, flagged, until it is long enough again", () => {
  const { doc, barIds, guitar, at } = band(2);
  const beat = appendBeat(doc, at(0), { value: 2 });
  setFret(doc, beat, 5);
  setFret(doc, appendBeat(doc, beat, { value: 2 }), 7);
  const before = docToJson(doc).parts;
  setTimeSig(doc, at(0), barRange(guitar, barIds[0]!, barIds[0]!), THREE_FOUR);
  expect(docToJson(doc).parts).toEqual(before);
  expect(flagsOf(docToJson(doc))).toEqual([{ kind: "overfull", partId: guitar, barId: barIds[0], voice: "0:0" }]);
  setTimeSig(doc, at(0), barRange(guitar, barIds[0]!, barIds[0]!), { numerator: 5, denominator: 4 });
  expect(flagsOf(docToJson(doc))).toEqual([]);
  expect(drawn(doc, at(0))).toBe("s2=5/2 s2=7/2 _/4");
});

test("each of these commands on a bar that is gone changes nothing", () => {
  const { doc, barIds, at } = band(2);
  const cursor = at(0);
  barsOf(doc).delete(barIds[0]!);
  const transactions = transactionsOf(doc);
  expect(setKeySig(doc, cursor, G_MAJOR)).toBe(false);
  expect(setSection(doc, cursor, "A")).toBe(false);
  expect(setRepeat(doc, cursor, null, { times: 2 })).toBe(false);
  expect(setVoltas(doc, cursor, null, [1])).toBe(false);
  expect(toggleAnacrusis(doc, cursor)).toBe(false);
  expect(transactions.count).toBe(0);
});

test("two members setting repeats over bars that overlap, at once, keep both: unpaired or nested, they read with no flag", () => {
  const { doc: a, other: b, sync, barIds, keys } = twoCopies(4);
  setRepeat(a, cursorAt(a, keys, barIds[1]!), barRange(keys, barIds[1]!, barIds[2]!), { times: 2 });
  setRepeat(b, cursorAt(b, keys, barIds[0]!), barRange(keys, barIds[0]!, barIds[1]!), { times: 3 });
  // And an end with no start of its own.
  setRepeat(b, cursorAt(b, keys, barIds[3]!), null, { times: 2 });
  setRepeat(b, cursorAt(b, keys, barIds[3]!), null, { clear: "start" });
  sync();
  expect(docToJson(a)).toEqual(docToJson(b));
  const { score, invalid } = readScore(a);
  expect(score.bars.map((bar) => [bar.repeatStart ?? null, bar.repeatEnd ?? null])).toEqual([
    [true, null],
    [true, 3],
    [null, 2],
    [null, 2],
  ]);
  expect(flagsOf(score, invalid)).toEqual([]);
});

test("two members writing the repeat count, the voltas or the key of the same bar at once end with one of the two, the same for both, and legal", () => {
  const { doc: a, other: b, sync, barIds, guitar } = twoCopies(1);
  const anna = cursorAt(a, guitar, barIds[0]!);
  const ben = cursorAt(b, guitar, barIds[0]!);
  setRepeat(a, anna, null, { times: 2 });
  setRepeat(b, ben, null, { times: 5 });
  setVoltas(a, anna, null, [1, 2]);
  setVoltas(b, ben, null, [3]);
  setKeySig(a, anna, G_MAJOR);
  setKeySig(b, ben, C_MINOR);
  sync();
  const { score, invalid } = readScore(a);
  expect(docToJson(b)).toEqual(score);
  expect(invalid).toEqual([]);
  const [bar] = score.bars;
  expect([2, 5]).toContain(bar!.repeatEnd);
  expect([[1, 2], [3]]).toContainEqual(bar!.voltas);
  expect([G_MAJOR, C_MINOR]).toContainEqual(bar!.keySig);
});

test("a pickup set on the first bar while another member inserts a bar before it is ignored, unflagged; the new first bar can be made one", () => {
  const { doc: a, other: b, sync, barIds, guitar } = twoCopies(2);
  setFret(a, appendBeat(a, cursorAt(a, guitar, barIds[0]!, 2), { value: 4 }), 5);
  sync();
  expect(toggleAnacrusis(a, cursorAt(a, guitar, barIds[0]!))).toBe(true);
  const added = cursorOf(insertBarAt(b, cursorAt(b, guitar, barIds[0]!), "before"));
  sync();
  expect(docToJson(a)).toEqual(docToJson(b));
  const { score, invalid } = readScore(a);
  expect(score.bars.map((bar) => bar.anacrusis)).toEqual([undefined, undefined, undefined]);
  // Not first any more: rests fill it again, and nothing is flagged.
  expect(flagsOf(score, invalid)).toEqual([]);
  expect(drawn(a, cursorAt(a, guitar, barIds[0]!))).toBe("s2=5/4 _/4 _/2");
  expect(toggleAnacrusis(b, cursorAt(b, guitar, barIds[0]!))).toBe(false);
  expect(toggleAnacrusis(b, added)).toBe(true);
  sync();
  expect(docToJson(a).bars.map((bar) => bar.anacrusis)).toEqual([true, undefined, undefined]);
});
