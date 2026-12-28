// A made-up older schema, for the migration tests only (docs/spec/schema.md section 10): no score
// was ever kept in one. Its parts have no `staves`, which come with the first of the two steps to
// the current schema, and its artist is a `band`, which the second one renames.
import * as Y from "yjs";

import { allParts, jsonToDoc, metaOf, type Migration, SCHEMA_VERSION, type ScoreJSON } from "../../src/index";

const OLDER_SCHEMA = SCHEMA_VERSION - 2;

const STAVES: Record<string, ScoreJSON["parts"][number]["staves"]> = { fretted: [{ clef: "tab" }], percussion: [{ clef: "neutral" }], pitched: [{ clef: "treble" }] };

/** The older score as it reads once it is brought to the current schema. */
export const OLDER_SCORE_NOW: ScoreJSON = {
  schemaVersion: SCHEMA_VERSION,
  title: "Old",
  artist: "The Band",
  bars: [
    { id: "b1", timeSig: { numerator: 4, denominator: 4 }, tempo: 100 },
    { id: "b2", timeSig: { numerator: 4, denominator: 4 } },
  ],
  parts: [
    {
      id: "gtr",
      name: "Guitar",
      kind: "fretted",
      tuning: [64, 59, 55, 50, 45, 40],
      capo: 0,
      program: 25,
      staves: [{ clef: "tab" }],
      content: { b1: { "0:0": [{ at: "0", value: 2, dots: 0, notes: { s6: { fret: 0 } } }] }, b2: { "0:0": [] } },
    },
    {
      id: "key",
      name: "Keys",
      kind: "pitched",
      tuning: [],
      capo: 0,
      program: 0,
      staves: [{ clef: "treble" }],
      content: { b1: { "0:0": [{ at: "0", value: 1, dots: 0, notes: { n60: { spell: "C" } } }] }, b2: { "0:0": [] } },
    },
  ],
};

/** A record without one of its fields. */
function without<Fields extends object>(fields: Fields, name: string): Fields {
  return Object.fromEntries(Object.entries(fields).filter(([each]) => each !== name)) as Fields;
}

/** The score as a version of the older schema holds it. */
export const OLDER_SCORE = {
  ...without(OLDER_SCORE_NOW, "artist"),
  schemaVersion: OLDER_SCHEMA,
  band: "The Band",
  parts: OLDER_SCORE_NOW.parts.map((part) => without(part, "staves")),
};

/** The same score as a document of the older schema. */
export function olderDoc(): Y.Doc {
  const doc = jsonToDoc(OLDER_SCORE_NOW);
  doc.transact(() => {
    const meta = metaOf(doc);
    meta.set("schemaVersion", OLDER_SCHEMA);
    meta.set("band", meta.get("artist"));
    meta.delete("artist");
    for (const part of allParts(doc).values()) part.delete("staves");
  });
  return doc;
}

/** The first step: every part gets the staves of its kind. */
export const givesStaves: Migration = {
  from: OLDER_SCHEMA,
  to: OLDER_SCHEMA + 1,
  doc(doc) {
    for (const part of allParts(doc).values()) part.set("staves", STAVES[part.get("kind") as string]);
  },
  json(json) {
    const score = json as typeof OLDER_SCORE;
    return { ...score, parts: score.parts.map((part) => ({ ...part, staves: STAVES[part.kind] })) };
  },
};

/** The second step: the band is the artist. */
const namesArtist: Migration = {
  from: OLDER_SCHEMA + 1,
  to: SCHEMA_VERSION,
  doc(doc) {
    metaOf(doc).set("artist", metaOf(doc).get("band"));
    metaOf(doc).delete("band");
  },
  json(json) {
    const score = json as { band: string };
    return { ...without(score, "band"), artist: score.band };
  },
};

/** Every step from the older schema to the current one, not in order: they find their own. */
export const OLDER_STEPS: readonly Migration[] = [namesArtist, givesStaves];
