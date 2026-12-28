// The start of each score, for its thumbnail (docs/spec/library.md, 2.1; docs/spec/routes.md, 3.3):
// written with every store, worked out for a row that has none, and only its members'.
import { PREVIEW_BARS, PREVIEW_BYTES, PREVIEW_PARTS } from "@studio/contracts";
import { addPart, allBars, type BeatJSON, jsonBytes, metaOf, type Migration, PART_PRESETS, positionKey, SCHEMA_VERSION, type ScoreJSON, scoreSchema, setTitle, UNITS } from "@studio/score-model";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { QueryTypes, type Sequelize } from "sequelize";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as Y from "yjs";

import { deepUpdate, nested } from "../../../packages/score-model/tests/fixtures/deep";
import { OLDER_SCORE, OLDER_SCORE_NOW, OLDER_STEPS, olderDoc } from "../../../packages/score-model/tests/fixtures/olderScore";
import { buildApp } from "../src/app";
import { Score, ScoreMember } from "../src/db/models";
import { apiCall, createMembers, createScore, freshDatabase, freshRedis, sessionOf, storedDoc, storedScore, testConfig } from "./support";

// The excerpt as it is, but where a test makes it fail.
let failing = false;
vi.mock("@studio/score-model", async (original) => {
  const actual = await original<typeof import("@studio/score-model")>();
  const scoreExcerpt: typeof actual.scoreExcerpt = (...args) => {
    if (failing) throw new Error("no excerpt");
    return actual.scoreExcerpt(...args);
  };
  return { ...actual, scoreExcerpt };
});

const PASSWORD = "a password long enough";

let sequelize: Sequelize;
let redis: Redis;
let app: FastifyInstance;
let ids: Record<string, string>;
let anna: string;
let ben: string;
let others: FastifyInstance[] = [];

beforeAll(async () => {
  sequelize = await freshDatabase();
  redis = await freshRedis();
  app = buildApp({ config: testConfig(), redis, logger: false });
  ids = await createMembers(["anna", "ben"], PASSWORD);
});

beforeEach(async () => {
  await redis.flushdb();
  await sequelize.query("TRUNCATE scores CASCADE");
  [anna, ben] = await Promise.all([sessionOf(app, "anna", PASSWORD), sessionOf(app, "ben", PASSWORD)]);
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const other of others) await other.close();
  others = [];
});

afterAll(async () => {
  await app.close();
  await redis.quit();
  await sequelize.close();
});

/** An app with these steps of the schema registered. */
function appWith(migrations: readonly Migration[]): FastifyInstance {
  const other = buildApp({ config: testConfig(), redis, logger: false, migrations });
  others.push(other);
  return other;
}

function preview(scoreId: string, session: string | null, from = app) {
  return apiCall(from, "GET", `/api/scores/${scoreId}/preview`, session);
}

/** The preview the API answers. */
async function previewed(scoreId: string, session = anna, from = app): Promise<ScoreJSON | null> {
  const response = await preview(scoreId, session, from);
  expect(response.statusCode).toBe(200);
  return (response.json() as { score: ScoreJSON | null }).score;
}

/** The row's preview, whether the database holds none, and when the score was last changed. */
async function row(scoreId: string) {
  const [found] = await sequelize.query<{ preview: ScoreJSON | null; missing: boolean; updated_at: Date }>("SELECT preview, preview IS NULL AS missing, updated_at FROM scores WHERE id = $1", { bind: [scoreId], type: QueryTypes.SELECT });
  return found!;
}

/** Store this document in the score's row as a server of before there were previews left it. */
async function storeWithout(scoreId: string, docState: Uint8Array, schemaVersion = SCHEMA_VERSION): Promise<void> {
  await Score.update({ docState: Buffer.from(docState), schemaVersion, preview: null }, { where: { id: scoreId }, silent: true });
}

test("each store writes the first bars and parts of the score beside it, and that is what its members are given", async () => {
  const response = await apiCall(app, "POST", "/api/scores", anna, { title: "長的", bars: PREVIEW_BARS + 4, parts: [{ preset: "guitar6", count: PREVIEW_PARTS }, { preset: "drums" }] });
  const { id } = response.json() as { id: string };
  await ScoreMember.create({ scoreId: id, accountId: ids.ben!, role: "viewer" });
  const whole = await storedScore(id);
  const start = await previewed(id);
  expect(scoreSchema.parse(start)).toEqual(start);
  expect(start?.bars).toEqual(whole.bars.slice(0, PREVIEW_BARS));
  expect(start?.parts.map((part) => part.name)).toEqual(["吉他 1", "吉他 2", "吉他 3"]);
  for (const part of start!.parts) expect(Object.keys(part.content).sort()).toEqual(start!.bars.map((bar) => bar.id).sort());
  expect((await row(id)).preview).toEqual(start);
  expect(await previewed(id, ben)).toEqual(start);

  await app.collab.change(id, (doc) => {
    setTitle(doc, "改過的");
    allBars(doc).get(whole.bars[0]!.id)!.set("section", "Intro");
  });
  expect(await previewed(id)).toMatchObject({ title: "改過的", bars: [{ section: "Intro" }, ...whole.bars.slice(1, PREVIEW_BARS).map(({ id }) => ({ id }))] });
});

/** Three bars, of which the one at this place holds more beats than a preview takes, most of them past its end. */
async function importOverfull(overfull: number): Promise<string> {
  const beats = Array.from({ length: 4000 }, (_, index): BeatJSON => ({ at: positionKey((index * UNITS) / 64), value: 64, dots: 0, notes: {} }));
  const score: ScoreJSON = {
    schemaVersion: SCHEMA_VERSION,
    title: "很滿的",
    bars: [0, 1, 2].map((index) => ({ id: `b${index}`, timeSig: { numerator: 4, denominator: 4 } })),
    parts: [{ id: "p1", name: "鍵盤", ...PART_PRESETS.keys, tuning: [], staves: [...PART_PRESETS.keys.staves], capo: 0, content: { b0: { "0:0": beats.slice(0, 1) }, [`b${overfull}`]: { "0:0": beats } } }],
  };
  const response = await apiCall(app, "POST", "/api/scores/import", anna, { score });
  if (response.statusCode !== 201) throw new Error(`the import answered ${response.statusCode} ${response.body}`);
  return (response.json() as { id: string }).id;
}

test("a preview takes only as many bars as fit in its size, none when the first alone does not, and is not worked out again", async () => {
  for (const overfull of [0, 1, 2]) {
    const id = await importOverfull(overfull);
    expect(jsonBytes(await storedScore(id))).toBeGreaterThan(PREVIEW_BYTES);
    const states = vi.spyOn(Score, "findOne");
    const start = await previewed(id);
    const kept = ["b0", "b1", "b2"].slice(0, overfull);
    expect(start?.bars.map((bar) => bar.id)).toEqual(kept);
    expect(start?.parts.map((part) => Object.keys(part.content).sort())).toEqual([kept]);
    expect(jsonBytes(start)).toBeLessThanOrEqual(PREVIEW_BYTES);
    expect((await row(id)).preview).toEqual(start);
    expect(states).not.toHaveBeenCalled();
    states.mockRestore();
  }
});

test("a preview is only for the members of a score that is not deleted", async () => {
  const id = await createScore(app, anna);
  const notFound = [404, { code: "not_found" }];
  for (const path of [id, "not-an-id"]) {
    const response = await preview(path, ben);
    expect([response.statusCode, response.json()]).toEqual(notFound);
  }
  expect((await preview(id, null)).statusCode).toBe(401);
  expect((await apiCall(app, "DELETE", `/api/scores/${id}`, anna)).statusCode).toBe(204);
  const response = await preview(id, anna);
  expect([response.statusCode, response.json()]).toEqual(notFound);
});

test("a row stored before there were previews gets one the first time it is asked for, and only then; the score is not changed", async () => {
  const id = await createScore(app, anna, "舊的");
  const { preview: made, updated_at: updatedAt } = await row(id);
  await storeWithout(id, Y.encodeStateAsUpdate(await storedDoc(id)));
  expect((await row(id)).missing).toBe(true);
  const states = vi.spyOn(Score, "findOne");

  expect(await previewed(id)).toEqual(made);
  expect(await row(id)).toMatchObject({ preview: made, updated_at: updatedAt });
  expect(states).toHaveBeenCalledTimes(1);
  // The document is not read again.
  expect(await previewed(id)).toEqual(made);
  expect(states).toHaveBeenCalledTimes(1);
});

test("a preview of an older schema is made again from the document, brought to the current one on a copy", async () => {
  const older = appWith(OLDER_STEPS);
  const id = await createScore(app, anna);
  const state = Buffer.from(Y.encodeStateAsUpdate(olderDoc()));
  await storeWithout(id, state, OLDER_SCORE.schemaVersion);
  await Score.update({ preview: { ...OLDER_SCORE, schemaVersion: OLDER_SCORE.schemaVersion } as ScoreJSON }, { where: { id }, silent: true });

  expect(await previewed(id, anna, older)).toEqual(OLDER_SCORE_NOW);
  expect((await row(id)).preview).toEqual(OLDER_SCORE_NOW);
  // The stored document waits for the score to be opened.
  const stored = (await Score.findByPk(id))!;
  expect([stored.docState.equals(state), stored.schemaVersion]).toEqual([true, OLDER_SCORE.schemaVersion]);
});

test("a score this server cannot read has no preview: null, and nothing written", async () => {
  const id = await createScore(app, anna);
  const newer = await storedDoc(id);
  metaOf(newer).set("schemaVersion", SCHEMA_VERSION + 1);
  for (const state of [Y.encodeStateAsUpdate(newer), Y.encodeStateAsUpdate(olderDoc()), deepUpdate(100_000, "meta", "deepest"), new Uint8Array([255, 1, 2])]) {
    await storeWithout(id, state);
    expect(await previewed(id)).toBeNull();
    expect((await row(id)).missing).toBe(true);
  }
});

test("a score holding values nested too deep has a preview without them", async () => {
  const id = await createScore(app, anna, "太深的");
  const doc = await storedDoc(id);
  metaOf(doc).set("later", JSON.parse(nested(70)));
  await storeWithout(id, Y.encodeStateAsUpdate(doc));
  expect(await previewed(id)).toMatchObject({ title: "太深的" });
});

test("a preview worked out while the score is stored does not take the place of the newer one", async () => {
  const id = await createScore(app, anna, "先前的");
  await storeWithout(id, Y.encodeStateAsUpdate(await storedDoc(id)));
  // The document is read, then a change is stored before the preview made of it is written.
  const find = Score.findOne.bind(Score);
  vi.spyOn(Score, "findOne").mockImplementationOnce(async (options) => {
    const found = await find(options);
    await app.collab.change(id, (doc) => setTitle(doc, "後來的"));
    return found;
  });
  expect(await previewed(id)).toMatchObject({ title: "先前的" });
  expect(await previewed(id)).toMatchObject({ title: "後來的" });
});

test("text Postgres holds in no JSON does not keep a score from being stored, nor from having a preview", async () => {
  const id = await createScore(app, anna);
  const json = await storedScore(id);
  const [bar] = json.bars;
  const text = "a\0b\uD800c\uDC00";
  await app.collab.change(id, (doc) => {
    addPart(doc, { name: text, kind: "fretted" });
    allBars(doc).get(bar!.id)!.set("section", `𝄞${text}`);
  });
  // The document keeps the text (half a character is none in UTF-8, which it is stored in).
  expect((await storedScore(id)).bars[0]?.section).toBe("𝄞a\0b\uFFFDc\uFFFD");
  const start = await previewed(id);
  expect([start?.bars[0]?.section, start?.parts[1]?.name]).toEqual(["𝄞a\uFFFDb\uFFFDc\uFFFD", "a\uFFFDb\uFFFDc\uFFFD"]);
});

test("a score whose preview cannot be made is stored all the same", async () => {
  const id = await createScore(app, anna, "之前");
  const logged = vi.spyOn(app.log, "error");
  failing = true;
  try {
    await app.collab.change(id, (server) => setTitle(server, "之後"));
  } finally {
    failing = false;
  }
  expect((await Score.findByPk(id))?.title).toBe("之後");
  expect((await row(id)).missing).toBe(true);
  expect(logged.mock.calls.map(([, message]) => message)).toEqual(["making the preview of a score failed"]);
  expect(await previewed(id)).toMatchObject({ title: "之後" });
});
