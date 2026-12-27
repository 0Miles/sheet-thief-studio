// A document of schema 1, the first published schema, for the migration tests: the beats of a
// voice in a list, each with an id, and nothing filling its bar (docs/adr/0007). Written the way
// schema 1 wrote it, not with the code of today.
import * as Y from "yjs";

/** A score of schema 1 as a version holds it, as far as its tests need its shape. */
export interface ScoreV1 {
  schemaVersion: 1;
  title: string;
  bars: ({ id: string } & Record<string, unknown>)[];
  parts: ({ id: string; kind: string; content: Record<string, Record<string, BeatV1[]>> } & Record<string, unknown>)[];
}

/** A beat of schema 1. */
export type BeatV1 = { id: string; notes: Record<string, unknown> } & Record<string, unknown>;

/** A beat of schema 1 as its documents held it: its notes in a map of their own. */
function beatToYV1({ notes, ...fields }: BeatV1): Y.Map<unknown> {
  return new Y.Map<unknown>([...Object.entries(fields), ["notes", new Y.Map(Object.entries(notes))]]);
}

/** A score as a document of schema 1, voices it leaves out not in it either. */
export function docV1(score: ScoreV1): Y.Doc {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getMap("meta").set("schemaVersion", 1);
    doc.getMap("meta").set("title", score.title);
    score.bars.forEach(({ id, ...fields }, index) => {
      doc.getMap("bars").set(id, new Y.Map(Object.entries({ order: `a${index}`, ...fields })));
    });
    score.parts.forEach(({ id, content, ...fields }, index) => {
      const bars = Object.entries(content).map(([barId, voices]): [string, Y.Map<Y.Array<Y.Map<unknown>>>] => [
        barId,
        new Y.Map(Object.entries(voices).map(([voice, beats]): [string, Y.Array<Y.Map<unknown>>] => [voice, Y.Array.from(beats.map(beatToYV1))])),
      ]);
      doc.getMap("parts").set(id, new Y.Map<unknown>([...Object.entries({ order: `a${index}`, ...fields }), ["content", new Y.Map(bars)]]));
    });
  });
  return doc;
}

/** A 4/4 bar of a guitar in schema 1 with these beats in its first voice, and an empty bar after it: bars "b1" and "b2", part "p1". */
export function guitarV1(beats: BeatV1[]): ScoreV1 {
  const timeSig = { numerator: 4, denominator: 4 };
  return {
    schemaVersion: 1,
    title: "Old",
    bars: [
      { id: "b1", timeSig },
      { id: "b2", timeSig },
    ],
    parts: [
      {
        id: "p1",
        name: "Guitar",
        kind: "fretted",
        tuning: [64, 59, 55, 50, 45, 40],
        capo: 0,
        program: 25,
        staves: [{ clef: "tab" }],
        content: { b1: { "0:0": beats, "0:1": [] }, b2: { "0:0": [], "0:1": [] } },
      },
    ],
  };
}
