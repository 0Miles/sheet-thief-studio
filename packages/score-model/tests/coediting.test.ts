// Two or three members editing their own copy of the document, then exchanging their changes
// (docs/adr/0007). Every command, by one member and by two at once: invariants.test.ts.
import fc from "fast-check";
import { expect, test } from "vitest";
import * as Y from "yjs";

import {
  addPart,
  changeLengthAt,
  createScore,
  type Cursor,
  cursorAt,
  docToJson,
  fillMissingContent,
  flagsOf,
  insertBars,
  type NoteValue,
  placesOf,
  scoreSchema,
  setFret,
  settleCursor,
  writeBeat,
  makeTupletAt,
  migrateDoc,
  readScore,
} from "../src/index";
import { EIGHTH, fret, QUARTER, typeNotes, WHOLE, editing, eitherWay, copyOf } from "./editing";
import { docV1, guitarV1 } from "./fixtures/scoreV1";
import { beatsOf, drawn, transactionsOf, undoOf } from "./support";

/** A score and copies of it for each member, all in the same state. */
function members(count: number, bars = 2) {
  const first = new Y.Doc();
  createScore(first, "Demo");
  const barIds = insertBars(first, { after: null, count: bars });
  const partId = addPart(first, { name: "Guitar", kind: "fretted" });
  const docs = [first, ...Array.from({ length: count - 1 }, () => new Y.Doc())];
  sync(docs);
  return { docs, barIds, partId };
}

function send(from: Y.Doc, to: Y.Doc): void {
  Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
}

function sync(docs: Y.Doc[]): void {
  for (const from of docs) for (const to of docs) if (from !== to) send(from, to);
}

/** The frets on a string of a bar, with the positions of their beats. */
function onString(doc: Y.Doc, bar: Cursor, string: number): [string, number][] {
  return beatsOf(doc, bar).flatMap((beat) => {
    const held = beat.notes[`s${string}`]?.fret;
    return held === undefined ? [] : [[beat.at, held] as [string, number]];
  });
}

test("two members typing at different times of the same bar keep each all they typed, where they typed it", () => {
  const { docs, barIds, partId } = members(2);
  const [a, b] = docs as [Y.Doc, Y.Doc];
  const start = cursorAt(a, partId, barIds[0]!, 6);
  typeNotes(a, start, [1, 2, 3].map((each) => fret(each, 6)), EIGHTH);
  typeNotes(b, { ...start, at: "1/2", line: 1 }, [11, 12, 13].map((each) => fret(each, 1)), EIGHTH);
  sync(docs);

  expect(docToJson(a)).toEqual(docToJson(b));
  expect(onString(a, start, 6)).toEqual([["0", 1], ["1/8", 2], ["1/4", 3]]);
  expect(onString(a, start, 1)).toEqual([["1/2", 11], ["5/8", 12], ["3/4", 13]]);
  expect(flagsOf(docToJson(a))).toEqual([]);
  // Nothing either typed moved: the time neither wrote in is rests.
  expect(drawn(a, start)).toBe("s6=1/8 s6=2/8 s6=3/8 _/8 s1=11/8 s1=12/8 s1=13/8 _/8");
});

test("two members typing at the same time of an empty bar end with one beat at each place, the same for both", () => {
  const { docs, barIds, partId } = members(2);
  const [a, b] = docs as [Y.Doc, Y.Doc];
  const start = cursorAt(a, partId, barIds[0]!, 6);
  typeNotes(a, start, [1, 2, 3, 4, 5, 6].map((each) => fret(each, 6)), EIGHTH);
  typeNotes(b, { ...start, line: 1 }, [11, 12, 13].map((each) => fret(each, 1)), EIGHTH);
  sync(docs);

  expect(docToJson(a)).toEqual(docToJson(b));
  const all = beatsOf(a, start);
  expect(all.map((beat) => beat.at)).toEqual(["0", "1/8", "1/4", "3/8", "1/2", "5/8"]);
  all.forEach((beat, index) => expect([{ s6: { fret: index + 1 } }, ...(index < 3 ? [{ s1: { fret: index + 11 } }] : [])]).toContainEqual(beat.notes));
  expect(flagsOf(docToJson(a))).toEqual([]);
});

test("a member's cursor stays at its time while another member writes before it, and settles on what holds that time once it is written over", () => {
  const { docs, barIds, partId } = members(2);
  const [a, b] = docs as [Y.Doc, Y.Doc];
  const start = cursorAt(a, partId, barIds[0]!, 6);
  const anna = typeNotes(a, start, [fret(1, 6), fret(2, 6), fret(3, 6)]);
  expect(anna.at).toBe("3/4");
  sync(docs);
  // Ben makes eighths of the first beat: Anna's next beat still goes where she was.
  typeNotes(b, { ...start, line: 1 }, [fret(7), fret(8)], EIGHTH);
  sync(docs);
  expect(settleCursor(a, anna)).toEqual(anna);
  writeBeat(a, anna, QUARTER, fret(4, 6));
  sync(docs);
  expect(drawn(b, start)).toBe("s1=7/8 s1=8/8 s6=2/4 s6=3/4 s6=4/4");
  // A half over the place she stands at: her cursor goes to where it starts.
  writeBeat(b, { ...start, at: "1/2" }, { value: 2 }, fret(9));
  sync(docs);
  expect(settleCursor(a, anna)).toEqual({ ...anna, at: "1/2" });
  expect(docToJson(a)).toEqual(docToJson(b));
});

test("notes put on different strings of the same beat at the same time are both kept", () => {
  const { docs, barIds, partId } = members(2);
  const [a, b] = docs as [Y.Doc, Y.Doc];
  const cursor = writeBeat(a, cursorAt(a, partId, barIds[0]!, 6), QUARTER, {})!.written;
  sync(docs);
  setFret(a, cursor, 3);
  setFret(b, { ...cursor, line: 4 }, 5);
  sync(docs);
  expect(beatsOf(a, cursor)[0]!.notes).toEqual({ s6: { fret: 3 }, s4: { fret: 5 } });
  expect(docToJson(a)).toEqual(docToJson(b));
});

test("two frets put on the same string at the same time end as one of them, the same for everyone", () => {
  const { docs, barIds, partId } = members(2);
  const [a, b] = docs as [Y.Doc, Y.Doc];
  const cursor = writeBeat(a, cursorAt(a, partId, barIds[0]!, 6), QUARTER, {})!.written;
  sync(docs);
  setFret(a, cursor, 3);
  setFret(b, cursor, 12);
  sync(docs);
  expect(docToJson(a)).toEqual(docToJson(b));
  expect([3, 12]).toContain(beatsOf(a, cursor)[0]!.notes.s6!.fret);
});

test("undo takes back only what the member did", () => {
  const { docs, barIds, partId } = members(2);
  const [a, b] = docs as [Y.Doc, Y.Doc];
  const undo = undoOf(a);
  const cursor = writeBeat(a, cursorAt(a, partId, barIds[0]!, 6), QUARTER, {})!.written;
  sync(docs);
  setFret(a, cursor, 3);
  setFret(b, { ...cursor, line: 5 }, 5);
  sync(docs);

  undo.undo();
  sync(docs);
  expect(beatsOf(b, cursor)[0]!.notes).toEqual({ s5: { fret: 5 } });
  undo.redo();
  sync(docs);
  expect(beatsOf(b, cursor)[0]!.notes).toEqual({ s6: { fret: 3 }, s5: { fret: 5 } });
});

test("a bar and a part made at the same time miss each other until the server fills the gap", () => {
  const { docs, barIds } = members(2);
  const [a, b] = docs as [Y.Doc, Y.Doc];
  const [bar] = insertBars(a, { after: barIds[1]!, count: 1 });
  const bass = addPart(b, { name: "Bass", kind: "fretted", tuning: [43, 38, 33, 28] });
  sync(docs);
  const part = () => docToJson(b).parts.find((item) => item.id === bass)!;
  expect(part().content[bar!]).toBeUndefined();
  const there = cursorAt(b, bass, bar!);
  expect(placesOf(b, there)).toEqual([]);
  expect(writeBeat(b, there, QUARTER, fret(1))).toBeNull();

  fillMissingContent(a);
  sync(docs);
  expect(part().content[bar!]).toEqual({ "0:0": [] });
  expect(writeBeat(b, there, QUARTER, fret(1))).not.toBeNull();
  sync(docs);
  expect(docToJson(a)).toEqual(docToJson(b));
});

type Step =
  | { kind: "beat"; member: number; bar: number; place: number; value: NoteValue; fret: number }
  | { kind: "fret"; member: number; bar: number; place: number; line: number; fret: number }
  | { kind: "duration"; member: number; bar: number; place: number; value: NoteValue }
  | { kind: "send"; from: number; to: number };

const where = { member: fc.nat(2), bar: fc.nat(1), place: fc.nat(16) };
const noteValue = fc.constantFrom<NoteValue>(2, 4, 8, 16);
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant("beat" as const), ...where, value: noteValue, fret: fc.nat(24) }),
  fc.record({ kind: fc.constant("fret" as const), ...where, line: fc.integer({ min: 1, max: 6 }), fret: fc.nat(24) }),
  fc.record({ kind: fc.constant("duration" as const), ...where, value: noteValue }),
  fc.record({ kind: fc.constant("send" as const), from: fc.nat(2), to: fc.nat(2) }),
);

test("whatever three members do, in whatever order their changes arrive, they end with the same score, a legal one", () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 60 }), (steps) => {
      const { docs, barIds, partId } = members(3);
      for (const item of steps) {
        if (item.kind === "send") {
          send(docs[item.from]!, docs[item.to]!);
          continue;
        }
        const doc = docs[item.member]!;
        const start = cursorAt(doc, partId, barIds[item.bar]!, 6);
        const places = placesOf(doc, start);
        const cursor = { ...start, at: places[item.place % places.length]! };
        if (item.kind === "beat") writeBeat(doc, cursor, { value: item.value }, fret(item.fret, 6));
        else if (item.kind === "fret") setFret(doc, { ...cursor, line: item.line }, item.fret);
        else changeLengthAt(doc, cursor, { value: item.value });
      }
      sync(docs);
      sync(docs);
      const [first, ...others] = docs.map(docToJson);
      for (const other of others) expect(other).toEqual(first);
      expect(scoreSchema.safeParse(first).error?.issues ?? []).toEqual([]);
    }),
    { numRuns: 60 },
  );
});

test("two members writing at different times over one stored rest both keep their notes: what is left of a rest is not stored", () => {
  const { doc, at } = editing({ bars: 1 });
  writeBeat(doc, at("0"), WHOLE, {});
  for (const place of ["1/4", "1/2", "3/4"]) {
    const both = eitherWay(
      doc,
      (mine) => writeBeat(mine, at("0"), QUARTER, fret(5)),
      (theirs) => writeBeat(theirs, at(place), QUARTER, fret(7)),
    );
    for (const each of both) expect(onString(each, at("0"), 1)).toEqual([["0", 5], [place, 7]]);
  }
});

test("of two members changing how long one beat lasts at once, one wins all of it: value, dots and tuplet", () => {
  const { doc, at } = editing({ bars: 1 });
  typeNotes(doc, at("0"), [fret(1)]);
  const lengths = eitherWay(
    doc,
    (mine) => changeLengthAt(mine, at("0"), { value: 2, dots: 1 }),
    (theirs) => changeLengthAt(theirs, at("0"), EIGHTH),
  ).map((each) => beatsOf(each, at("0"))[0]!);
  expect(lengths.map(({ value, dots }) => [value, dots]).sort()).toEqual([[2, 1], [8, 0]]);
  const divided = eitherWay(
    doc,
    (mine) => makeTupletAt(mine, at("0"), QUARTER, 3),
    (theirs) => changeLengthAt(theirs, at("0"), { value: 16 }),
  ).map((each) => beatsOf(each, at("0"))[0]!);
  expect(divided.map(({ value, tuplet }) => `${value}${tuplet ? "t" : ""}`).sort()).toEqual(["16", "8t"]);
});

test("a bar added offline by a member still on schema 1 can be written in once the server has filled what is missing, with what was in it", () => {
  const doc = docV1(guitarV1([]));
  const old = copyOf(doc);
  old.getMap<Y.Map<unknown>>("bars").set("b3", new Y.Map<unknown>([["order", "a5"], ["timeSig", { numerator: 4, denominator: 4 }]]));
  const beat = new Y.Map<unknown>([["id", "x"], ["value", 4], ["dots", 0], ["notes", new Y.Map([["s1", { fret: 3 }]])]]);
  const content = old.getMap<Y.Map<unknown>>("parts").get("p1")!.get("content") as Y.Map<unknown>;
  content.set("b3", new Y.Map([["0:0", Y.Array.from([beat])], ["0:1", new Y.Array()]]));
  migrateDoc(doc);
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(old));

  fillMissingContent(doc);
  expect(readScore(doc).invalid).toEqual([]);
  const there: Cursor = { partId: "p1", barId: "b3", voice: "0:0", at: "0", line: 1 };
  expect(drawn(doc, there)).toBe("s1=3/4 _/4 _/2");
  expect(writeBeat(doc, { ...there, at: "1/4" }, QUARTER, fret(4))).not.toBeNull();
  expect(drawn(doc, there)).toBe("s1=3/4 s1=4/4 _/2");
  const transactions = transactionsOf(doc);
  fillMissingContent(doc);
  expect(transactions.count).toBe(0);
});
