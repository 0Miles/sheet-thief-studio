// Giving a score another title without opening it (docs/spec/routes.md, 3.3): its Owner and its
// Editors, through the document, so that whoever has it open sees it; never a frozen one.
import { metaOf, SCHEMA_VERSION } from "@studio/score-model";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Sequelize } from "sequelize";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as Y from "yjs";

import { buildApp } from "../src/app";
import { Score, ScoreMember } from "../src/db/models";
import { apiCall, createMembers, createScore, freshDatabase, freshRedis, listen, type OpenScore, openScore, sessionOf, storedDoc, storedScore, STORES_TIMEOUT, testConfig, ticketFor } from "./support";

vi.setConfig({ testTimeout: STORES_TIMEOUT });

const PASSWORD = "a password long enough";

let sequelize: Sequelize;
let redis: Redis;
let app: FastifyInstance;
let url: string;
let ids: Record<string, string>;
let anna: string;
let ben: string;
let id: string;
let opened: OpenScore[] = [];

beforeAll(async () => {
  sequelize = await freshDatabase();
  redis = await freshRedis();
  app = buildApp({ config: testConfig(), redis, logger: false });
  url = await listen(app);
  ids = await createMembers(["anna", "ben"], PASSWORD);
});

beforeEach(async () => {
  await redis.flushdb();
  await sequelize.query("TRUNCATE scores CASCADE");
  [anna, ben] = await Promise.all([sessionOf(app, "anna", PASSWORD), sessionOf(app, "ben", PASSWORD)]);
  id = await createScore(app, anna, "原本的");
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const { provider } of opened) provider.destroy();
  opened = [];
  await expect.poll(() => app.collab.loadedScores(), { timeout: 5000 }).toEqual([]);
});

afterAll(async () => {
  await app.close();
  await redis.quit();
  await sequelize.close();
});

async function rename(session: string | null, payload: object, scoreId = id) {
  const response = await apiCall(app, "PATCH", `/api/scores/${scoreId}`, session, payload);
  return [response.statusCode, response.body === "" ? null : response.json()] as unknown[];
}

/** The title on the score's row and in its stored document. */
async function titles() {
  return [(await Score.findByPk(id))?.title, (await storedScore(id)).title];
}

test("an Owner and an Editor give a score another title, stored once they are answered, a change of the score like any other", async () => {
  await ScoreMember.create({ scoreId: id, accountId: ids.ben!, role: "editor" });
  const before = (await Score.findByPk(id))!;
  expect(await rename(anna, { title: "  安娜改的 " })).toEqual([204, null]);
  expect(await titles()).toEqual(["安娜改的", "安娜改的"]);
  expect((await Score.findByPk(id))!.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  expect(await rename(ben, { title: "班改的" })).toEqual([204, null]);
  expect(await titles()).toEqual(["班改的", "班改的"]);
  // The title it has already is one like any other.
  expect(await rename(ben, { title: "班改的" })).toEqual([204, null]);
  expect(await titles()).toEqual(["班改的", "班改的"]);
});

test("whoever has the score open sees its new title", async () => {
  const member = await openScore(url, id, () => ticketFor(app, id, anna));
  opened.push(member);
  expect(await rename(anna, { title: "開著改的" })).toEqual([204, null]);
  await expect.poll(() => metaOf(member.doc).get("title")).toBe("開著改的");
});

/** The next store of a document fails, as when the database drops the connection. */
function failNextStore(): void {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(Score, "update").mockRejectedValueOnce(new Error("no database this time"));
}

test("a title that could not be stored is no success: 500, and the score keeps the one it had", async () => {
  failNextStore();
  expect((await rename(anna, { title: "沒存到的" }))[0]).toBe(500);
  expect(await titles()).toEqual(["原本的", "原本的"]);
  expect(await rename(anna, { title: "再改一次" })).toEqual([204, null]);
  expect(await titles()).toEqual(["再改一次", "再改一次"]);
});

test("a title that could not be stored while the score is open is a 500 too, and is stored with the next change", async () => {
  const member = await openScore(url, id, () => ticketFor(app, id, anna));
  opened.push(member);
  failNextStore();
  expect((await rename(anna, { title: "開著沒存到的" }))[0]).toBe(500);
  expect(await titles()).toEqual(["原本的", "原本的"]);
  await expect.poll(() => metaOf(member.doc).get("title")).toBe("開著沒存到的");
  await app.collab.change(id, (doc) => metaOf(doc).set("artist", "樂團"));
  expect(await titles()).toEqual(["開著沒存到的", "開著沒存到的"]);
});

test("a new score whose content could not be stored is a 500, and no empty score is left", async () => {
  failNextStore();
  expect((await apiCall(app, "POST", "/api/scores", anna, { title: "新的" })).statusCode).toBe(500);
  expect((await Score.findAll()).map((score) => score.id)).toEqual([id]);
});

test("a Viewer is refused with 403, anyone else with 404, and a title of no or too many characters with 400", async () => {
  expect(await rename(ben, { title: "不行" })).toEqual([404, { code: "not_found" }]);
  await ScoreMember.create({ scoreId: id, accountId: ids.ben!, role: "viewer" });
  expect(await rename(ben, { title: "不行" })).toEqual([403, { code: "forbidden" }]);
  expect(await rename(null, { title: "不行" })).toMatchObject([401, {}]);
  expect(await rename(anna, { title: "不行" }, "not-an-id")).toEqual([404, { code: "not_found" }]);
  for (const payload of [{}, { title: "" }, { title: "   " }, { title: "x".repeat(101) }, { title: 1 }]) expect(await rename(anna, payload)).toMatchObject([400, { code: "invalid_request" }]);
  expect(await titles()).toEqual(["原本的", "原本的"]);
  expect((await apiCall(app, "DELETE", `/api/scores/${id}`, anna)).statusCode).toBe(204);
  expect(await rename(anna, { title: "不行" })).toEqual([404, { code: "not_found" }]);
});

test("a frozen score keeps its title: 409", async () => {
  const doc = await storedDoc(id);
  metaOf(doc).set("schemaVersion", SCHEMA_VERSION + 1);
  const docState = Buffer.from(Y.encodeStateAsUpdate(doc));
  await Score.update({ docState, schemaVersion: SCHEMA_VERSION + 1 }, { where: { id } });
  expect(await rename(anna, { title: "不行" })).toEqual([409, { code: "score_read_only" }]);
  expect((await Score.findByPk(id))?.docState.equals(docState)).toBe(true);
});

test("who may is decided as the title is written: made a Viewer, removed, or the score deleted since the request came, nothing is written", async () => {
  const change = app.collab.change.bind(app.collab);
  const changes = {
    viewer: [() => ScoreMember.update({ role: "viewer" }, { where: { scoreId: id, accountId: ids.ben! } }), 403],
    removed: [() => ScoreMember.destroy({ where: { scoreId: id, accountId: ids.ben! } }), 404],
    deleted: [() => apiCall(app, "DELETE", `/api/scores/${id}`, anna), 404],
  } as const;
  for (const [meanwhile, code] of Object.values(changes)) {
    await ScoreMember.upsert({ scoreId: id, accountId: ids.ben!, role: "editor" });
    // Past the first check, before the document is loaded.
    vi.spyOn(app.collab, "change").mockImplementationOnce(async (...args) => {
      await meanwhile();
      return change(...args);
    });
    expect((await rename(ben, { title: "不行" }))[0]).toBe(code);
    expect(await titles()).toEqual(["原本的", "原本的"]);
  }
});
