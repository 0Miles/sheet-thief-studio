// Values with a key of their own named __proto__ (#78). The member who writes one holds it as a
// key; the others, who decode it (lib0's readAny assigns key by key), hold it as the prototype of
// the value. Every member must read the same score, and values nested without end must not make
// reading throw. Every member must also rewrite a note alike (#103). How deep a value may nest,
// and what reading and the commands do with one nested deeper: depth.test.ts (#102).
import { expect, test } from "vitest";
import * as Y from "yjs";

import {
  barsOf,
  bendCycle,
  contentOf,
  type Cursor,
  deadToggle,
  durationOf,
  fragmentSchema,
  harmonicCycle,
  importedScoreSchema,
  jsonToDoc,
  moveByBeat,
  parsePlain,
  partsOf,
  readBeatFields,
  readScore,
  SCHEMA_VERSION,
  type ScoreJSON,
  scoreSchema,
  setFret,
  slideInCycle,
  slideOutCycle,
  staffCountOf,
  techniqueToggle,
  tieNotes,
  timeSigSchema,
  toggleKeysAt,
  toggleOnSelection,
  type YBeat,
} from "../src/index";
import { wholeBars } from "./editing";
import { nested } from "./fixtures/deep";
import { transactionsOf } from "./support";

/** One bar of 4/4, a guitar with two quarter notes in it, and a piano with one. */
function band(): ScoreJSON {
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Demo",
    bars: [{ id: "b1", timeSig: { numerator: 4, denominator: 4 } }],
    parts: [
      {
        id: "gtr",
        name: "Guitar",
        kind: "fretted",
        tuning: [64, 59, 55, 50, 45, 40],
        capo: 0,
        program: 25,
        staves: [{ clef: "tab" }],
        content: {
          b1: {
            "0:0": [
              { at: "0", value: 4, dots: 0, notes: { s6: { fret: 3 } } },
              { at: "1/4", value: 4, dots: 0, notes: { s5: { fret: 5 } } },
            ],
          },
        },
      },
      { id: "pno", name: "Piano", kind: "pitched", tuning: [], capo: 0, program: 0, staves: [{ clef: "treble" }], content: { b1: { "0:0": [{ at: "0", value: 4, dots: 0, notes: { n60: {} } }] } } },
    ],
  };
}

/** A value as a member writes it: parsed from JSON, so that a __proto__ in it is a key of its own. */
function written(json: string): unknown {
  return JSON.parse(json);
}

/** Deep enough to tell a bounded check from one that follows the value down, and still a value the others can decode. */
const DEEP = nested(500);

interface Sides {
  writer: Y.Doc;
  receiver: Y.Doc;
}

/** The band as its writer holds it once `write` has changed it, and as a member who receives it does. */
function bothSides(write: (doc: Y.Doc) => void): Sides {
  const writer = jsonToDoc(band());
  write(writer);
  const receiver = new Y.Doc();
  Y.applyUpdate(receiver, Y.encodeStateAsUpdate(writer));
  return { writer, receiver };
}

function beatOf(doc: Y.Doc, at: string): YBeat {
  return contentOf(partsOf(doc).get("gtr")!).get("b1")!.get("0:0")!.get(at)!;
}

function notesOf(doc: Y.Doc, at: string): Y.Map<unknown> {
  return beatOf(doc, at).get("notes") as Y.Map<unknown>;
}

/** What the writer reads, the others reading the same score and the same flags. */
function readBySides({ writer, receiver }: Sides) {
  const read = readScore(writer);
  expect(readScore(receiver)).toEqual(read);
  return read;
}

test("a tuplet held under __proto__ makes its beat unreadable for the writer and for the others alike", () => {
  const sides = bothSides((doc) => beatOf(doc, "1/4").set("tuplet", written('{"__proto__":{"actual":3,"normal":2}}')));
  const { score, invalid } = readBySides(sides);
  expect(score.parts[0]!.content.b1!["0:0"]!.map((beat) => beat.at)).toEqual(["0"]);
  expect(invalid).toEqual([{ kind: "invalidContent", partId: "gtr", barId: "b1", voice: "0:0", at: "1/4", what: "beat" }]);
  for (const doc of [sides.writer, sides.receiver]) {
    expect(durationOf(beatOf(doc, "1/4"))).toBeUndefined();
    expect(readBeatFields("fretted", 6, beatOf(doc, "1/4"))).toBeUndefined();
  }
});

test("a tuplet with its own fields and a __proto__ reads as its own fields for everyone", () => {
  const sides = bothSides((doc) => beatOf(doc, "1/4").set("tuplet", written('{"actual":3,"normal":2,"start":"1/4","end":"1/2","__proto__":{"actual":5,"normal":4}}')));
  const { score, invalid } = readBySides(sides);
  expect(score.parts[0]!.content.b1!["0:0"]![1]!.tuplet).toEqual({ actual: 3, normal: 2, start: "1/4", end: "1/2" });
  expect(invalid).toEqual([]);
  for (const doc of [sides.writer, sides.receiver]) expect(durationOf(beatOf(doc, "1/4"))).toEqual({ value: 4, dots: 0, tuplet: { actual: 3, normal: 2, start: "1/4", end: "1/2" } });
});

test("the fields a note holds under __proto__ are not fields of the note, for anyone", () => {
  const sides = bothSides((doc) => {
    notesOf(doc, "0").set("s6", written('{"fret":3,"__proto__":{"ghost":true,"fret":9}}'));
    notesOf(doc, "1/4").set("s5", written('{"__proto__":{"fret":5}}'));
    notesOf(doc, "1/4").set("s4", written('{"fret":7,"bend":{"__proto__":{"type":"bend","semitones":2}}}'));
  });
  const { score, invalid } = readBySides(sides);
  const beats = score.parts[0]!.content.b1!["0:0"]!;
  expect(beats[0]!.notes).toEqual({ s6: { fret: 3 } });
  expect(beats[1]!.notes).toEqual({});
  expect(invalid.map((flag) => [flag.what, flag.noteKey])).toEqual([
    ["note", "s4"],
    ["note", "s5"],
  ]);
});

test("a grace chord and its notes read their own fields only, the same for everyone", () => {
  const sides = bothSides((doc) => {
    beatOf(doc, "0").set("grace", written('{"type":"acciaccatura","notes":{"s1":{"fret":3,"__proto__":{"ghost":true}},"__proto__":{"s2":{"fret":1}}}}'));
    beatOf(doc, "1/4").set("grace", written('{"__proto__":{"type":"acciaccatura","notes":{"s1":{"fret":3}}}}'));
  });
  const { score, invalid } = readBySides(sides);
  expect(score.parts[0]!.content.b1!["0:0"]!.map((beat) => [beat.at, beat.grace])).toEqual([["0", { type: "acciaccatura", notes: { s1: { fret: 3 } } }]]);
  expect(invalid.map((flag) => [flag.at, flag.what])).toEqual([["1/4", "beat"]]);
});

test("a time signature and a key signature under __proto__ read the same for everyone, and the cursor measures the bar the same", () => {
  const sides = bothSides((doc) => {
    const bar = barsOf(doc).get("b1")!;
    // A bar of 2/4 for those who would read the prototype: full after its two quarters.
    bar.set("timeSig", written('{"__proto__":{"numerator":2,"denominator":4}}'));
    bar.set("keySig", written('{"fifths":1,"__proto__":{"mode":"minor"}}'));
  });
  const { score, invalid } = readBySides(sides);
  expect(score.bars).toEqual([{ id: "b1", timeSig: { numerator: 4, denominator: 4 } }]);
  expect(invalid.map((flag) => flag.what)).toEqual(["bar.timeSig", "bar.keySig"]);
  // Two quarters do not fill the 4/4 the bar reads as: → reaches the rest after them.
  for (const doc of [sides.writer, sides.receiver]) expect(moveByBeat(doc, second, 1)).toMatchObject({ barId: "b1", at: "1/2" });
});

test("staves and a capo under __proto__ read the same, and every member counts as many staves", () => {
  const sides = bothSides((doc) => {
    partsOf(doc).get("pno")!.set("staves", written('[{"__proto__":{"clef":"treble"}},{"clef":"bass"}]'));
    partsOf(doc).get("gtr")!.set("capo", written('{"__proto__":2}'));
  });
  const { score, invalid } = readBySides(sides);
  expect(score.parts[1]!.staves).toEqual([{ clef: "treble" }]);
  expect(invalid.map((flag) => flag.what)).toEqual(["part.capo", "part.staves"]);
  for (const doc of [sides.writer, sides.receiver]) expect(staffCountOf(partsOf(doc).get("pno")!)).toBe(1);
});

test("a value nested without end where reading knows the field is unreadable for everyone, and reading does not throw", () => {
  const deep = DEEP;
  const sides = bothSides((doc) => {
    notesOf(doc, "0").set("s6", written(`{"fret":3,"bend":${deep}}`));
    beatOf(doc, "1/4").set("tuplet", written(deep));
    barsOf(doc).get("b1")!.set("timeSig", written(deep));
    partsOf(doc).get("pno")!.set("staves", written(`[${deep}]`));
    partsOf(doc).get("gtr")!.set("name", written(deep));
  });
  const { score, invalid } = readBySides(sides);
  expect(score.parts[0]!.content.b1!["0:0"]).toEqual([{ at: "0", value: 4, dots: 0, notes: {} }]);
  expect(invalid.map((flag) => flag.what)).toEqual(["bar.timeSig", "note", "beat", "part.name", "part.staves"]);
  for (const doc of [sides.writer, sides.receiver]) {
    expect(durationOf(beatOf(doc, "1/4"))).toBeUndefined();
    expect(staffCountOf(partsOf(doc).get("pno")!)).toBe(1);
  }
});

/** The note at `key` of the beat of the guitar at a position as its member stores it, as JSON: undefined for none. */
function storedNote(doc: Y.Doc, at: string, key: string): string | undefined {
  const note = notesOf(doc, at).get(key);
  return note === undefined ? undefined : JSON.stringify(note);
}

/** On the guitar's second beat, on the sixth string; its first beat holds a 3 there. */
const second: Cursor = { partId: "gtr", barId: "b1", voice: "0:0", at: "1/4", line: 6 };

interface NoteChange {
  name: string;
  /** The note put on the second beat's sixth string, as JSON. */
  note: string;
  change: (doc: Y.Doc) => void;
  /** What the second beat's sixth string holds after the change, as JSON, for everyone; undefined for no note. */
  after: string | undefined;
}

// Fields under __proto__ would make the receiver decide otherwise than the writer, and the writer
// would write the __proto__ back, which the receiver leaves out (#103).
const noteChanges: NoteChange[] = [
  { name: "ghost on", note: '{"fret":3,"__proto__":{"ghost":true}}', change: (doc) => toggleKeysAt(doc, second, ["s6"], techniqueToggle("ghost")), after: '{"fret":3,"ghost":true}' },
  { name: "dead off, on a dead note with no fret of its own", note: '{"dead":true,"__proto__":{"fret":5}}', change: (doc) => toggleKeysAt(doc, second, ["s6"], deadToggle), after: undefined },
  { name: "tied to from the note before", note: '{"fret":3,"__proto__":{"tie":true}}', change: (doc) => tieNotes(doc, { ...second, at: "0" }, null), after: '{"fret":3,"tie":true}' },
  { name: "a slide out", note: '{"fret":3,"__proto__":{"slideOut":"legato"}}', change: (doc) => toggleKeysAt(doc, second, ["s6"], slideOutCycle), after: '{"fret":3,"slideOut":"legato"}' },
  { name: "a slide in", note: '{"fret":3,"__proto__":{"slideIn":"inBelow"}}', change: (doc) => toggleKeysAt(doc, second, ["s6"], slideInCycle), after: '{"fret":3,"slideIn":"inBelow"}' },
  { name: "a harmonic", note: '{"fret":3,"__proto__":{"harmonic":"natural"}}', change: (doc) => toggleKeysAt(doc, second, ["s6"], harmonicCycle), after: '{"fret":3,"harmonic":"natural"}' },
  {
    name: "ghost on, a field reading does not know holding a __proto__ further down",
    note: '{"fret":3,"later":{"x":{"__proto__":{"a":1}}},"list":[{"__proto__":{"b":2}}]}',
    change: (doc) => toggleKeysAt(doc, second, ["s6"], techniqueToggle("ghost")),
    after: '{"fret":3,"later":{"x":{}},"list":[{}],"ghost":true}',
  },
  {
    name: "a bend of another shape, its own semitones kept",
    note: '{"fret":3,"bend":{"type":"bend","semitones":3,"__proto__":{"semitones":2}},"__proto__":{"bend":{"type":"preBend","semitones":1}}}',
    change: (doc) => toggleKeysAt(doc, second, ["s6"], bendCycle),
    after: '{"fret":3,"bend":{"type":"bendRelease","semitones":3}}',
  },
  { name: "a fret", note: '{"fret":3,"later":true,"__proto__":{"ghost":true}}', change: (doc) => setFret(doc, second, 5), after: '{"fret":5,"later":true}' },
  {
    name: "vibrato on, over a selection",
    note: '{"fret":3,"__proto__":{"vibrato":true}}',
    change: (doc) => toggleOnSelection(doc, wholeBars(second), second, techniqueToggle("vibrato")),
    after: '{"fret":3,"vibrato":true}',
  },
];

test.each(noteChanges)("a command that changes a note decides from its own fields and writes them, the same for everyone: $name", ({ note, change, after }) => {
  const sides = bothSides((doc) => notesOf(doc, "1/4").set("s6", written(note)));
  change(sides.writer);
  change(sides.receiver);
  expect(storedNote(sides.writer, "1/4", "s6")).toBe(after);
  expect(storedNote(sides.receiver, "1/4", "s6")).toBe(after);
  readBySides(sides);
});

test.each([
  { name: "with no slide of its own to take off", note: '{"fret":3,"__proto__":{"slideOut":"legato"}}', change: (doc: Y.Doc) => toggleKeysAt(doc, second, ["s6"], { ...slideOutCycle, decide: () => undefined }) },
])("a note with a __proto__ that is already what a command makes it is not written, by anyone: $name", ({ note, change }) => {
  const sides = bothSides((doc) => notesOf(doc, "1/4").set("s6", written(note)));
  for (const doc of [sides.writer, sides.receiver]) {
    const transactions = transactionsOf(doc);
    change(doc);
    expect(transactions.count).toBe(0);
  }
});

test("a note is tied to the one after it by its own fret only", () => {
  const sides = bothSides((doc) => {
    // With no fret of its own: the receiver would see the 7 of the note after it.
    notesOf(doc, "0").set("s6", written('{"dead":true,"__proto__":{"fret":7}}'));
    notesOf(doc, "1/4").set("s6", written('{"fret":7}'));
  });
  for (const doc of [sides.writer, sides.receiver]) tieNotes(doc, second, wholeBars(second));
  expect(storedNote(sides.writer, "1/4", "s6")).toBe('{"fret":7}');
  expect(storedNote(sides.receiver, "1/4", "s6")).toBe('{"fret":7}');
});

test.each([
  { name: "a string", value: "abc" },
  { name: "a list", value: [7, 8] },
  { name: "a number", value: 4 },
  { name: "a shared type", value: new Y.Map() },
])("a fret put on a value that is not the fields of a note keeps nothing of it: $name", ({ value }) => {
  const doc = jsonToDoc(band());
  notesOf(doc, "1/4").set("s6", value);
  setFret(doc, second, 5);
  expect(storedNote(doc, "1/4", "s6")).toBe('{"fret":5}');
});

test("parsePlain reads the fields a value has of its own, whatever its prototype", () => {
  const received = Object.create({ numerator: 3, denominator: 8 }) as object;
  expect(timeSigSchema.safeParse(received).success).toBe(true);
  expect(parsePlain(timeSigSchema, received).success).toBe(false);
  expect(parsePlain(timeSigSchema, written('{"numerator":3,"denominator":8,"__proto__":{"numerator":2}}')).data).toEqual({ numerator: 3, denominator: 8 });
  expect(parsePlain(timeSigSchema, new Y.Map()).success).toBe(false);
  expect(parsePlain(timeSigSchema, null).success).toBe(false);
});

test("a score with a note, a voice or a bar content keyed __proto__ is refused, not read without it", () => {
  const breaks: ((json: ScoreJSON) => void)[] = [
    (json) => Object.defineProperty(json.parts[0]!.content.b1!["0:0"]![0]!.notes, "__proto__", { value: { fret: 1 }, enumerable: true }),
    (json) => (json.parts[0]!.content.b1!["0:0"]![0]!.grace = Object.defineProperty({ type: "acciaccatura" as const, notes: { s1: { fret: 1 } } }, "notes", { value: written('{"s1":{"fret":1},"__proto__":{"fret":1}}'), enumerable: true })),
    (json) => Object.defineProperty(json.parts[0]!.content.b1, "__proto__", { value: [], enumerable: true }),
    (json) => Object.defineProperty(json.parts[0]!.content, "__proto__", { value: {}, enumerable: true }),
  ];
  for (const breakIt of breaks) {
    const json = band();
    breakIt(json);
    // As an imported file holds it: parsed from JSON.
    const imported = written(JSON.stringify(json));
    expect(JSON.stringify(imported)).toContain("__proto__");
    expect(scoreSchema.safeParse(imported).success).toBe(false);
    expect(importedScoreSchema.safeParse(imported).success).toBe(false);
  }
  expect(importedScoreSchema.safeParse(written(JSON.stringify(band()))).success).toBe(true);
});

test("a phrase fragment with a voice or a note keyed __proto__ is refused", () => {
  const fragment = (voices: string) => written(`{"kind":"pitched","staves":[{"clef":"treble"}],"bars":[{"timeSig":{"numerator":4,"denominator":4},"voices":${voices}}]}`);
  expect(fragmentSchema.safeParse(fragment('{"0:0":[{"value":4,"dots":0,"notes":{"n60":{}}}]}')).success).toBe(true);
  expect(fragmentSchema.safeParse(fragment('{"0:0":[{"value":4,"dots":0,"notes":{"n60":{},"__proto__":{}}}]}')).success).toBe(false);
  expect(fragmentSchema.safeParse(fragment('{"0:0":[{"value":4,"dots":0,"notes":{"n60":{}}}],"__proto__":[]}')).success).toBe(false);
  const range = (notes: string) => written(`{"kind":"range","length":"1/4","staves":[{"kind":"pitched","voices":[[{"value":4,"dots":0,"notes":${notes}}]]}]}`);
  expect(fragmentSchema.safeParse(range('{"n60":{}}')).success).toBe(true);
  expect(fragmentSchema.safeParse(range('{"n60":{},"__proto__":{}}')).success).toBe(false);
});
