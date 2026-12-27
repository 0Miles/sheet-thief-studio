// Bringing documents and versions of an older schema up to date, on both sides with the same
// meaning (docs/spec/schema.md sections 9 and 10).
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import { contentOf, createScore, docToJson, isNewerSchema, jsonToDoc, metaOf, migrateDoc, migrateJson, MIGRATIONS, partsOf, positionOf, readScore, SCHEMA_VERSION, type ScoreJSON, scoreSchema, writeBeat, type YVoice } from "../src/index";
import { fraction, score } from "./arbitraries";
import { docV0, SCORE_V0, zeroToOne } from "./fixtures/scoreV0";
import { type BeatV1, docV1, guitarV1, type ScoreV1 } from "./fixtures/scoreV1";

test("an old document and an old version are both brought to the current schema, and read the same", () => {
  const doc = docV0();
  let transactions = 0;
  doc.on("afterTransaction", () => transactions++);
  expect(migrateDoc(doc, [...MIGRATIONS, zeroToOne])).toBe(true);
  expect(transactions).toBe(1);
  expect(metaOf(doc).get("schemaVersion")).toBe(SCHEMA_VERSION);

  const fromDoc = docToJson(doc);
  const fromJson = migrateJson(SCORE_V0, [...MIGRATIONS, zeroToOne]);
  expect(fromJson.schemaVersion).toBe(SCHEMA_VERSION);
  expect(scoreSchema.safeParse(fromDoc).success).toBe(true);
  expect(scoreSchema.safeParse(fromJson).success).toBe(true);
  expect(fromDoc).toEqual(fromJson);
  expect(fromDoc.parts.map((part) => part.staves)).toEqual([[{ clef: "tab" }], [{ clef: "treble" }]]);
  // Both steps ran: the beats know where they start, and nothing else of them changed.
  expect(fromDoc.parts.map((part) => part.content.b1!["0:0"])).toEqual([[{ at: "0", value: 2, dots: 0, notes: { s6: { fret: 0 } } }], [{ at: "0", value: 1, dots: 0, notes: { n60: { spell: "C" } } }]]);
});

test("a document or a version of the current schema is left as it is", () => {
  const doc = new Y.Doc();
  createScore(doc, "Now");
  let transactions = 0;
  doc.on("afterTransaction", () => transactions++);
  expect(migrateDoc(doc, [...MIGRATIONS, zeroToOne])).toBe(false);
  expect(migrateDoc(new Y.Doc())).toBe(false);
  expect(transactions).toBe(0);
  const json = docToJson(doc);
  expect(migrateJson(json)).toEqual(json);
});

test("a step missing from the migrations stops the migration and changes nothing", () => {
  const doc = docV0();
  const before = docToJson(doc);
  expect(() => migrateDoc(doc, [])).toThrow(/schema version 0/);
  expect(docToJson(doc)).toEqual(before);
  expect(() => migrateJson(SCORE_V0, [])).toThrow(/schema version 0/);
  // A step missing further on stops it too, before the first one runs.
  expect(() => migrateDoc(doc, [zeroToOne])).toThrow(/schema version 1/);
  expect(docToJson(doc)).toEqual(before);
  expect(metaOf(doc).get("schemaVersion")).toBe(0);
  expect(() => migrateJson(SCORE_V0, [zeroToOne])).toThrow(/schema version 1/);
});

test("a document of a newer schema than this code is told apart, and neither side migrates it", () => {
  const doc = new Y.Doc();
  createScore(doc, "Later");
  expect(isNewerSchema(doc)).toBe(false);
  expect(isNewerSchema(docV0())).toBe(false);
  expect(isNewerSchema(new Y.Doc())).toBe(false);
  metaOf(doc).set("schemaVersion", SCHEMA_VERSION + 1);
  expect(isNewerSchema(doc)).toBe(true);
  expect(migrateDoc(doc, [zeroToOne])).toBe(false);
  expect(metaOf(doc).get("schemaVersion")).toBe(SCHEMA_VERSION + 1);
  expect(() => migrateJson({ ...docToJson(doc), schemaVersion: SCHEMA_VERSION + 1 })).toThrow(/newer/);
});

test("a schema version that cannot be read is taken as the current one, as reading takes it: nothing to migrate, nothing locked", () => {
  for (const version of [-1, 0.5, "1", null]) {
    const doc = new Y.Doc();
    createScore(doc, "Odd");
    metaOf(doc).set("schemaVersion", version);
    expect(migrateDoc(doc, [zeroToOne])).toBe(false);
    expect(isNewerSchema(doc)).toBe(false);
    expect(migrateJson({ schemaVersion: version, title: "Odd", bars: [], parts: [] }).schemaVersion).toBe(SCHEMA_VERSION);
  }
  expect(migrateJson({ title: "No version", bars: [], parts: [] }).schemaVersion).toBe(SCHEMA_VERSION);
});

test("a version that does not pass the schema once migrated is refused", () => {
  expect(() => migrateJson({ ...SCORE_V0, title: 7 }, [...MIGRATIONS, zeroToOne])).toThrow();
  expect(() => migrateJson("not a score")).toThrow();
});

/** Fields but for some of them. */
function without(fields: object, ...names: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([name]) => !names.includes(name)));
}

describe("from schema 1 to 2: the beats of a list by where they start (docs/adr/0007)", () => {
  /** The guitar's first voice in the first bar of a score made with `guitarV1`, once its document is migrated. */
  const migrated = (beats: BeatV1[]) => {
    const doc = docV1(guitarV1(beats));
    expect(migrateDoc(doc)).toBe(true);
    return { doc, read: readScore(doc), beats: docToJson(doc).parts[0]!.content.b1!["0:0"]! };
  };
  const TRIPLET = { actual: 3, normal: 2 };

  test("a beat goes where those before it end; every rest stays, and a beat too many stays past the bar", () => {
    const beats: BeatV1[] = [
      { id: "a", value: 4, dots: 0, notes: { s1: { fret: 0 } } },
      { id: "b", value: 8, dots: 0, tuplet: TRIPLET, notes: {} },
      { id: "c", value: 8, dots: 0, tuplet: TRIPLET, notes: { s2: { fret: 2 } } },
      { id: "d", value: 8, dots: 0, tuplet: TRIPLET, notes: {} },
      { id: "e", value: 2, dots: 1, notes: { s1: { fret: 4 } } },
      { id: "f", value: 4, dots: 0, notes: {}, text: "Am" },
    ];
    const { read, beats: placed } = migrated(beats);
    expect(placed.map((beat) => beat.at)).toEqual(["0", "1/4", "1/3", "5/12", "1/2", "5/4"]);
    // Where it stands, and the time of its tuplet, is all that changed: no id is left, nothing else is gone.
    expect(placed).toEqual(beats.map((beat, index) => ({ ...without(beat, "id"), at: placed[index]!.at, ...("tuplet" in beat && { tuplet: { ...TRIPLET, start: "1/4", end: "1/2" } }) })));
    expect(read.invalid).toEqual([]);
    expect(migrateJson(guitarV1(beats)).parts[0]!.content.b1!["0:0"]).toEqual(placed);
  });

  test("a beat reading left out took no time and is not taken over; those after it stand as they were read", () => {
    const { read, beats } = migrated([
      { id: "a", value: 4, dots: "many", notes: { s1: { fret: 9 } } },
      { id: "b", value: 2, dots: 0, notes: { s1: { fret: 3 } } },
      // Lyrics are of pitched parts only.
      { id: "c", value: 8, dots: 0, lyric: "la", notes: { s1: { fret: 9 } } },
      { id: "d", value: 4, dots: 0, notes: { s1: { fret: 5 } } },
    ]);
    expect(beats).toEqual([
      { at: "0", value: 2, dots: 0, notes: { s1: { fret: 3 } } },
      { at: "1/2", value: 4, dots: 0, notes: { s1: { fret: 5 } } },
    ]);
    expect(read.invalid).toEqual([]);
  });

  test("a note reading left out stays in the document, unread, as does a field nobody knows; one with a name new in schema 2 does not begin to mean something", () => {
    const { doc, read, beats } = migrated([{ id: "a", value: 4, dots: 0, notes: { s1: { fret: 3, marcato: true, later: 1 }, s9: { fret: 1 } }, fermata: true, slur: true, later: "kept" }]);
    expect(beats).toEqual([{ at: "0", value: 4, dots: 0, notes: { s1: { fret: 3 } } }]);
    expect(read.invalid.map((flag) => [flag.noteKey, flag.what])).toEqual([["s9", "note"]]);
    const beat = contentOf(partsOf(doc).get("p1")!).get("b1")!.get("0:0")!.get("0")!;
    expect(beat.toJSON()).toEqual({ value: 4, dots: 0, notes: { s1: { fret: 3, later: 1 }, s9: { fret: 1 } }, later: "kept" });
  });

  test("slap and pop on one beat, which members could leave there, stay: it lasted as long as any", () => {
    const { beats } = migrated([
      { id: "a", value: 4, dots: 0, slap: true, pop: true, notes: {} },
      { id: "b", value: 4, dots: 0, notes: {} },
    ]);
    expect(beats.map(({ at, slap }) => [at, slap])).toEqual([["0", true], ["1/4", undefined]]);
  });

  test("a voice stored as something else than a list is no music in schema 2 either", () => {
    const doc = docV1(guitarV1([]));
    contentOf(partsOf(doc).get("p1")!).get("b1")!.set("0:0", new Y.Map([["0", new Y.Map<unknown>([["value", 4], ["dots", 0], ["notes", new Y.Map()]])]]) as YVoice);
    migrateDoc(doc);
    expect(docToJson(doc).parts[0]!.content.b1).toEqual({ "0:0": [] });
  });

  test("a migrated document is one to write in: every voice is there, empty ones too", () => {
    const { doc } = migrated([{ id: "a", value: 4, dots: 0, notes: { s1: { fret: 3 } } }]);
    const at = (barId: string, position: string) => ({ partId: "p1", barId, voice: "0:0", at: position, line: 1 });
    expect(writeBeat(doc, at("b1", "1/2"), { value: 4 }, { s1: { fret: 5 } })).not.toBeNull();
    expect(writeBeat(doc, at("b2", "0"), { value: 4 }, { s1: { fret: 7 } })).not.toBeNull();
    const { content } = docToJson(doc).parts[0]!;
    expect([content.b1!["0:0"]!.map(({ at: place }) => place), content.b2!["0:0"]!.map(({ at: place }) => place)]).toEqual([["0", "1/2"], ["0"]]);
  });

  test("what is not a score is refused, whatever it holds, not half migrated", () => {
    for (const odd of [null, 7, "x", {}, { parts: [null, { content: { b: { "0:0": [null, { value: 3 }] } } }] }]) {
      expect(() => migrateJson({ ...(typeof odd === "object" ? odd : { parts: odd }), schemaVersion: 1 })).toThrow();
      expect(MIGRATIONS[0]!.json(odd)).toEqual(odd);
    }
  });

  /** A beat whose tuplet says its ratio and not its time. */
  const ratioOnly = <Beat extends { tuplet?: { actual: number; normal: number } | undefined }>({ tuplet, ...beat }: Beat) => (tuplet ? { ...beat, tuplet: { actual: tuplet.actual, normal: tuplet.normal } } : beat);

  /** A legal score of today as schema 1 had it: its beats in lists, with ids, their tuplets by ratio, without what schema 2 brought. As parsed from JSON. */
  function asV1(json: ScoreJSON): ScoreV1 {
    let count = 0;
    const parts = json.parts.map((part) => ({
      ...part,
      content: Object.fromEntries(
        Object.entries(part.content).map(([barId, voices]) => [
          barId,
          Object.fromEntries(
            Object.entries(voices).map(([voice, beats]) => [
              voice,
              beats.map((beat): BeatV1 => ({
                id: `x${count++}`,
                ...without(ratioOnly(beat), "at", "fermata", "hairpin", "slur", "grace"),
                notes: Object.fromEntries(Object.entries(beat.notes).map(([key, note]) => [key, without(note, "tenuto", "marcato", ...(part.kind === "percussion" ? ["tie"] : []))])),
              })),
            ]),
          ),
        ]),
      ),
    }));
    return JSON.parse(JSON.stringify({ schemaVersion: 1, title: json.title, bars: json.bars, parts })) as ScoreV1;
  }

  /** How long a beat lasts, in 256ths of a tuplet of any number (its own arithmetic, not the model's). */
  const WHOLE = 256 * 27720;
  const lengthOf = (beat: BeatV1): number => {
    const { value, dots, tuplet } = beat as unknown as { value: number; dots: 0 | 1 | 2; tuplet?: { actual: number; normal: number } };
    return ((WHOLE / value) * (2 - 1 / 2 ** dots) * (tuplet?.normal ?? 1)) / (tuplet?.actual ?? 1);
  };

  test("any score of schema 1 migrates to the same score as a document and as a version, every beat right after the one before it", () => {
    fc.assert(
      fc.property(score(), (json) => {
        const old = asV1(json);
        const doc = docV1(old);
        migrateDoc(doc);
        const read = readScore(doc);
        expect(read.invalid).toEqual([]);
        expect(read.score).toEqual(migrateJson(old));
        expect(scoreSchema.safeParse(read.score).success).toBe(true);
        for (const [index, part] of old.parts.entries()) {
          for (const [barId, voices] of Object.entries(part.content)) {
            for (const [voice, beats] of Object.entries(voices)) {
              let end = 0;
              const expected = beats.map((beat) => {
                const at = fraction(end, WHOLE);
                end += lengthOf(beat);
                return { ...without(beat, "id"), at };
              });
              const placed = read.score.parts[index]!.content[barId]![voice]!;
              expect(placed.map(ratioOnly)).toEqual(expected);
              // Each in the time of the tuplet it got.
              for (const { at, tuplet } of placed) if (tuplet) expect([positionOf(tuplet.start)! <= positionOf(at)!, positionOf(at)! < positionOf(tuplet.end)!]).toEqual([true, true]);
            }
          }
        }
        // And it is a score of today: written again, it reads the same.
        expect(docToJson(jsonToDoc(read.score))).toEqual(read.score);
      }),
      { numRuns: 100 },
    );
  });
});
