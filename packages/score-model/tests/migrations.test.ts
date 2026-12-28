// Bringing documents and versions of an older schema up to date, on both sides with the same
// meaning (docs/spec/schema.md sections 9 and 10). There is no older schema yet: the steps are made up.
import { expect, test } from "vitest";
import * as Y from "yjs";

import { createScore, docToJson, isNewerSchema, metaOf, migrateDoc, migrateJson, MIGRATIONS, SCHEMA_VERSION, scoreSchema } from "../src/index";
import { givesStaves, OLDER_SCORE, OLDER_SCORE_NOW, OLDER_STEPS, olderDoc } from "./fixtures/olderScore";

test("an old document and an old version are both brought to the current schema, every step in order, and read the same", () => {
  const doc = olderDoc();
  let transactions = 0;
  doc.on("afterTransaction", () => transactions++);
  expect(migrateDoc(doc, OLDER_STEPS)).toBe(true);
  expect(transactions).toBe(1);
  expect(metaOf(doc).get("schemaVersion")).toBe(SCHEMA_VERSION);
  expect(docToJson(doc)).toEqual(OLDER_SCORE_NOW);
  expect(migrateJson(OLDER_SCORE, OLDER_STEPS)).toEqual(OLDER_SCORE_NOW);
  expect(scoreSchema.safeParse(OLDER_SCORE_NOW).success).toBe(true);
});

test("a document or a version of the current schema is left as it is", () => {
  const doc = new Y.Doc();
  createScore(doc, "Now");
  let transactions = 0;
  doc.on("afterTransaction", () => transactions++);
  expect(migrateDoc(doc, OLDER_STEPS)).toBe(false);
  expect(migrateDoc(new Y.Doc())).toBe(false);
  expect(transactions).toBe(0);
  const json = docToJson(doc);
  expect(migrateJson(json)).toEqual(json);
});

test("a step missing from the migrations stops the migration and changes nothing", () => {
  const doc = olderDoc();
  const before = docToJson(doc);
  // No score was ever kept in an older schema than the current one: the published list is empty.
  expect(MIGRATIONS).toEqual([]);
  expect(() => migrateDoc(doc)).toThrow(`schema version ${SCHEMA_VERSION - 2}`);
  expect(() => migrateJson(OLDER_SCORE)).toThrow(`schema version ${SCHEMA_VERSION - 2}`);
  // A step missing further on stops it too, before the first one runs.
  expect(() => migrateDoc(doc, [givesStaves])).toThrow(`schema version ${SCHEMA_VERSION - 1}`);
  expect(() => migrateJson(OLDER_SCORE, [givesStaves])).toThrow(`schema version ${SCHEMA_VERSION - 1}`);
  expect(docToJson(doc)).toEqual(before);
  expect(metaOf(doc).get("schemaVersion")).toBe(SCHEMA_VERSION - 2);
});

test("a document of a newer schema than this code is told apart, and neither side migrates it", () => {
  const doc = new Y.Doc();
  createScore(doc, "Later");
  expect(isNewerSchema(doc)).toBe(false);
  expect(isNewerSchema(olderDoc())).toBe(false);
  expect(isNewerSchema(new Y.Doc())).toBe(false);
  metaOf(doc).set("schemaVersion", SCHEMA_VERSION + 1);
  expect(isNewerSchema(doc)).toBe(true);
  expect(migrateDoc(doc, OLDER_STEPS)).toBe(false);
  expect(metaOf(doc).get("schemaVersion")).toBe(SCHEMA_VERSION + 1);
  expect(() => migrateJson({ ...docToJson(doc), schemaVersion: SCHEMA_VERSION + 1 })).toThrow(/newer/);
});

test("a schema version that cannot be read is taken as the current one, as reading takes it: nothing to migrate, nothing locked", () => {
  for (const version of [-1, 0.5, "1", null]) {
    const doc = new Y.Doc();
    createScore(doc, "Odd");
    metaOf(doc).set("schemaVersion", version);
    expect(migrateDoc(doc, OLDER_STEPS)).toBe(false);
    expect(isNewerSchema(doc)).toBe(false);
    expect(migrateJson({ schemaVersion: version, title: "Odd", bars: [], parts: [] }).schemaVersion).toBe(SCHEMA_VERSION);
  }
  expect(migrateJson({ title: "No version", bars: [], parts: [] }).schemaVersion).toBe(SCHEMA_VERSION);
});

test("a version that does not pass the schema once migrated is refused", () => {
  expect(() => migrateJson({ ...OLDER_SCORE, title: 7 }, OLDER_STEPS)).toThrow();
  expect(() => migrateJson("not a score")).toThrow();
});
