// Each account's folders and its trash (docs/spec/library.md, sections 4 and 5; docs/spec/routes.md,
// 3.3): private to the account, scores kept in them each member their own way, deleted softly with
// what is in them, restored together, deleted for good; and what two requests at once leave.
import { randomUUID } from "node:crypto";

import { Forbidden } from "@hocuspocus/common";
import { MAX_FOLDERS } from "@studio/contracts";
import { SCHEMA_VERSION } from "@studio/score-model";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { Op, type Sequelize, type Transaction } from "sequelize";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import { buildApp } from "../src/app";
import { Folder, Score, ScoreMember } from "../src/db/models";
import { purgeDeletedFolders, purgeDeletedScores } from "../src/deletion";
import { lockFolders } from "../src/folderTree";
import { apiCall, createMembers, createScore, freshDatabase, freshRedis, listen, type OpenScore, openScore, sessionOf, socketClosed, STORES_TIMEOUT, testConfig, ticketFor, warmPool } from "./support";

const PASSWORD = "a password long enough";

let sequelize: Sequelize;
let redis: Redis;
let app: FastifyInstance;
let url: string;
let ids: Record<string, string>;
let anna: string;
let ben: string;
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
  await sequelize.query("TRUNCATE scores, folders CASCADE");
  [anna, ben] = await Promise.all([sessionOf(app, "anna", PASSWORD), sessionOf(app, "ben", PASSWORD)]);
});

afterEach(() => {
  for (const { provider } of opened) provider.destroy();
  opened = [];
});

afterAll(async () => {
  await app.close();
  await redis.quit();
  await sequelize.close();
});

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** A call of the API as the pages make it, on a path under `/api/`. */
function call(method: Method, path: string, session: string | null, payload?: object) {
  return apiCall(app, method, `/api/${path}`, session, payload);
}

/** The same, of which only the status matters. */
async function status(method: Method, path: string, session: string | null, payload?: object): Promise<number> {
  return (await call(method, path, session, payload)).statusCode;
}

const NOT_FOUND = [404, { code: "not_found" }];

async function answer(method: Method, path: string, session: string | null, payload?: object) {
  const response = await call(method, path, session, payload);
  return [response.statusCode, response.body === "" ? null : response.json()] as unknown[];
}

/** A new folder made through the API; its id. */
async function makeFolder(session: string, name: string, parentId: string | null = null): Promise<string> {
  const response = await call("POST", "folders", session, { name, parentId });
  if (response.statusCode !== 201) throw new Error(`making a folder answered ${response.statusCode} ${response.body}`);
  return (response.json() as { id: string }).id;
}

/** A score of Anna's with Ben as its Editor; its id. */
async function sharedScore(title = "一起的", folderId: string | null = null): Promise<string> {
  const id = await createScore(app, anna, title, folderId);
  expect(await status("POST", `scores/${id}/members`, anna, { username: "ben" })).toBe(201);
  return id;
}

/** Every folder of mine not in the trash, by name, with the name of the one it is in. */
async function tree(session: string): Promise<Record<string, string | null>> {
  const { folders } = (await call("GET", "folders", session)).json() as { folders: { id: string; name: string; parentId: string | null }[] };
  return Object.fromEntries(folders.map(({ name, parentId }) => [name, folders.find(({ id }) => id === parentId)?.name ?? parentId]));
}

/** My scores not in the trash, by title, with the folder they are listed in. */
async function places(session: string): Promise<Record<string, string | null>> {
  const { scores } = (await call("GET", "scores", session)).json() as { scores: { title: string; folderId: string | null }[] };
  return Object.fromEntries(scores.map(({ title, folderId }) => [title, folderId]));
}

/** What the trash lists: the folders with how many scores went with each, and the scores deleted by themselves. */
async function trash(session: string) {
  const { folders } = (await call("GET", "folders/deleted", session)).json() as { folders: { name: string; scoreCount: number }[] };
  const { scores } = (await call("GET", "scores/deleted", session)).json() as { scores: { title: string }[] };
  return { folders: Object.fromEntries(folders.map(({ name, scoreCount }) => [name, scoreCount])), scores: scores.map(({ title }) => title) };
}

/** Make everything in the trash there for this long, by the clock of the database (an interval of Postgres, such as `29 days`). */
async function deletedFor(interval: string): Promise<void> {
  for (const table of ["scores", "folders"]) await sequelize.query(`UPDATE ${table} SET deleted_at = now() - $1::interval WHERE deleted_at IS NOT NULL`, { bind: [interval] });
}

/** Resolves once this many connections to the tests' database wait for a lock another one holds. */
async function waitForLocks(count: number): Promise<void> {
  await expect
    .poll(
      async () => {
        const [rows] = await sequelize.query("SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
        return (rows as { waiting: number }[])[0]!.waiting;
      },
      { interval: 10, timeout: 5000 },
    )
    .toBe(count);
}

/** Start these requests one after another while `hold` holds what they need, each waiting for it before the next starts; their statuses, once it lets go. Three at most: the pool has five connections. */
async function whileHeld(hold: (transaction: Transaction) => Promise<unknown>, requests: (() => Promise<number>)[]): Promise<number[]> {
  const asked: Promise<number>[] = [];
  await sequelize.transaction(async (transaction) => {
    await hold(transaction);
    for (const request of requests) {
      asked.push(request());
      await waitForLocks(asked.length);
    }
  });
  return Promise.all(asked);
}

test("a folder is made at the top or in another, listed by name, renamed and moved", async () => {
  const made = await call("POST", "folders", anna, { name: "  樂團  " });
  const id = (made.json() as { id: string }).id;
  expect([made.statusCode, made.json()]).toEqual([201, { id: expect.any(String), name: "樂團", parentId: null, createdAt: expect.any(String), updatedAt: expect.any(String) }]);
  const inside = await makeFolder(anna, "B 2027", id);
  // Two of the same name are two folders.
  const other = await makeFolder(anna, "A 樂團");
  await makeFolder(anna, "樂團");
  const { folders } = (await call("GET", "folders", anna)).json() as { folders: { id: string; name: string; parentId: string | null }[] };
  expect(folders.map(({ name, parentId }) => [name, parentId])).toEqual([
    ["A 樂團", null],
    ["B 2027", id],
    ["樂團", null],
    ["樂團", null],
  ]);

  const renamed = await call("PATCH", `folders/${inside}`, anna, { name: "B 2028" });
  expect([renamed.statusCode, renamed.json()]).toMatchObject([200, { id: inside, name: "B 2028", parentId: id }]);
  expect((await call("PATCH", `folders/${inside}`, anna, { parentId: other })).json()).toMatchObject({ name: "B 2028", parentId: other });
  expect((await call("PATCH", `folders/${inside}`, anna, { name: "B", parentId: null })).json()).toMatchObject({ name: "B", parentId: null });
});

test("a folder needs a name of 1 to 100 characters, a place that is a folder of mine, and is changed by something", async () => {
  const id = await makeFolder(anna, "x".repeat(100));
  for (const payload of [{}, { name: "" }, { name: "   " }, { name: "x".repeat(101) }, { name: "a", parentId: "top" }]) {
    expect(await answer("POST", "folders", anna, payload)).toMatchObject([400, { code: "invalid_request" }]);
    expect(await answer("PATCH", `folders/${id}`, anna, payload)).toMatchObject([400, { code: "invalid_request" }]);
  }
  expect(await answer("PATCH", `folders/${id}`, anna, { parentId: randomUUID() })).toEqual(NOT_FOUND);
  expect(await answer("POST", "folders", anna, { name: "a", parentId: randomUUID() })).toEqual(NOT_FOUND);
  expect(await Folder.count()).toBe(1);
});

test("a folder is moved neither into itself nor into one inside it", async () => {
  const a = await makeFolder(anna, "a");
  const b = await makeFolder(anna, "b", a);
  const c = await makeFolder(anna, "c", b);
  for (const parentId of [a, b, c]) {
    expect(await answer("PATCH", `folders/${a}`, anna, { name: "新的", parentId })).toEqual([400, { code: "invalid_request", params: { issues: [{ path: ["parentId"], code: "custom" }] } }]);
  }
  expect(await status("PATCH", `folders/${c}`, anna, { parentId: a })).toBe(200);
  expect(await tree(anna)).toEqual({ a: null, b: "a", c: "a" });
});

test(`an account has ${MAX_FOLDERS} folders at most, those in the trash counted, whatever the others have`, async () => {
  await Folder.bulkCreate(Array.from({ length: MAX_FOLDERS - 1 }, (_, index) => ({ ownerId: ids.anna!, name: `${index}`, deletedAt: index === 0 ? new Date() : null })));
  await warmPool(sequelize);
  // Two at once: one of them is the last there may be.
  const answers = await Promise.all(["一", "二"].map((name) => answer("POST", "folders", anna, { name })));
  expect(answers.map(([code]) => code).sort()).toEqual([201, 422]);
  expect(answers.find(([code]) => code === 422)?.[1]).toEqual({ code: "limit_exceeded", params: { limit: "folders" } });
  expect(await Folder.count({ where: { ownerId: ids.anna } })).toBe(MAX_FOLDERS);
  await makeFolder(ben, "班的");
});

test("a folder and the trash are nobody else's: to another account, and without one, they are not there", async () => {
  const id = await makeFolder(anna, "安娜的");
  const gone = await makeFolder(anna, "刪掉的");
  expect(await status("DELETE", `folders/${gone}`, anna)).toBe(204);
  const bens = await makeFolder(ben, "班的");
  const score = await sharedScore();
  const deleted = await createScore(app, anna, "刪掉的團譜");
  expect(await status("DELETE", `scores/${deleted}`, anna)).toBe(204);

  const others: [Method, string, object?][] = [
    ["PATCH", `folders/${id}`, { name: "搶來的" }],
    ["DELETE", `folders/${id}`],
    ["POST", `folders/${gone}/restore`],
    ["DELETE", `folders/deleted/${gone}`],
    ["PATCH", `folders/${bens}`, { parentId: id }],
    ["POST", "folders", { name: "裡面", parentId: id }],
    ["PUT", `scores/${score}/folder`, { folderId: id }],
    ["POST", "scores", { title: "放進別人的", folderId: id }],
    ["DELETE", `scores/deleted/${deleted}`],
  ];
  for (const [method, path, payload] of others) expect(await answer(method, path, ben, payload)).toEqual(NOT_FOUND);
  for (const [method, path] of [["PATCH", "folders/x"], ["DELETE", "folders/x"], ["POST", "folders/x/restore"], ["DELETE", "folders/deleted/x"]] as const) {
    expect(await answer(method, path, anna, { name: "x" })).toEqual(NOT_FOUND);
  }
  for (const [method, path, payload] of [...others, ["GET", "folders"], ["GET", "folders/deleted"], ["DELETE", "trash"]] as [Method, string, object?][]) {
    expect(await status(method, path, null, payload)).toBe(401);
  }
  // Ben empties his own trash: nothing of Anna's goes.
  expect(await status("DELETE", "trash", ben)).toBe(204);
  expect([await tree(anna), await tree(ben), await trash(anna), await trash(ben)]).toEqual([{ 安娜的: null }, { 班的: null }, { folders: { 刪掉的: 0 }, scores: ["刪掉的團譜"] }, { folders: {}, scores: [] }]);
  expect(await places(ben)).toEqual({ 一起的: null });
});

test("a score is made in a folder of mine, and each member keeps it where they like; a Viewer too", async () => {
  const annas = await makeFolder(anna, "安娜的");
  const id = await sharedScore("一起的", annas);
  expect(await places(anna)).toEqual({ 一起的: annas });
  expect(await places(ben)).toEqual({ 一起的: null });

  await ScoreMember.update({ role: "viewer" }, { where: { scoreId: id, accountId: ids.ben } });
  const bens = await makeFolder(ben, "班的");
  const before = await Score.findByPk(id);
  expect(await answer("PUT", `scores/${id}/folder`, ben, { folderId: bens })).toEqual([204, null]);
  expect([await places(anna), await places(ben)]).toEqual([{ 一起的: annas }, { 一起的: bens }]);
  expect(await status("PUT", `scores/${id}/folder`, anna, { folderId: null })).toBe(204);
  expect([await places(anna), await places(ben)]).toEqual([{ 一起的: null }, { 一起的: bens }]);
  // Keeping it elsewhere is no change of the score.
  expect((await Score.findByPk(id))?.updatedAt).toEqual(before?.updatedAt);

  // Handing it over changes nobody's place for it; leaving takes the place along.
  expect(await status("POST", `scores/${id}/transfer`, anna, { accountId: ids.ben })).toBe(204);
  expect(await places(ben)).toEqual({ 一起的: bens });
  expect(await status("PUT", `scores/${id}/folder`, anna, { folderId: annas })).toBe(204);
  expect(await status("POST", `scores/${id}/leave`, anna)).toBe(204);
  expect(await status("PUT", `scores/${id}/folder`, anna, { folderId: annas })).toBe(404);
  expect(await status("POST", `scores/${id}/members`, ben, { username: "anna" })).toBe(201);
  expect(await places(anna)).toEqual({ 一起的: null });
});

test("a score goes in no folder that is not there, in the trash or not named by an id, and nothing is made", async () => {
  const folder = await makeFolder(anna, "刪掉的");
  const id = await createScore(app, anna);
  expect(await status("DELETE", `folders/${folder}`, anna)).toBe(204);
  for (const folderId of [folder, randomUUID()]) {
    expect(await answer("PUT", `scores/${id}/folder`, anna, { folderId })).toEqual(NOT_FOUND);
    expect(await answer("POST", "scores", anna, { title: "新的", folderId })).toEqual(NOT_FOUND);
  }
  for (const payload of [{}, { folderId: "x" }, { folderId: 1 }]) expect(await status("PUT", `scores/${id}/folder`, anna, payload)).toBe(400);
  expect(await status("POST", "scores", anna, { title: "新的", folderId: "x" })).toBe(400);
  expect(await status("PUT", "scores/x/folder", anna, { folderId: null })).toBe(404);
  expect(await Score.count()).toBe(1);
});

test("a folder goes to the trash with every folder in it and my scores in them, at one moment, each deleted as by itself; restored, all of it is back in place", { timeout: STORES_TIMEOUT }, async () => {
  const a = await makeFolder(anna, "a");
  const b = await makeFolder(anna, "b", a);
  const c = await makeFolder(anna, "c", b);
  await makeFolder(anna, "別的");
  const deep = await sharedScore("深的", c);
  const high = await createScore(app, anna, "淺的", a);
  await createScore(app, anna, "外面的");
  const { token } = (await call("POST", `scores/${deep}/link`, anna)).json() as { token: string };
  const before = (await Score.findByPk(deep))!;
  // Ben has it open.
  const provider = await openScore(url, deep, () => ticketFor(app, deep, ben));
  opened.push(provider);
  const closed = socketClosed(provider.provider);

  expect(await answer("DELETE", `folders/${a}`, anna)).toEqual([204, null]);

  expect(await closed).toBe(Forbidden.code);
  expect(await tree(anna)).toEqual({ 別的: null });
  expect(await places(anna)).toEqual({ 外面的: null });
  expect(await places(ben)).toEqual({});
  expect(await status("GET", `scores/${deep}`, ben)).toBe(404);
  expect(await status("POST", `s/${token}`, null)).toBe(404);
  // Only the folder that was deleted is listed, with the scores of all of them counted.
  expect((await call("GET", "folders/deleted", anna)).json()).toEqual({ folders: [{ id: a, name: "a", deletedAt: expect.any(String), scoreCount: 2 }] });
  expect(await trash(anna)).toEqual({ folders: { a: 2 }, scores: [] });
  const moments = [...(await Folder.findAll({ where: { id: [a, b, c] } })), ...(await Score.findAll({ where: { id: [deep, high] } }))];
  expect(new Set(moments.map(({ deletedAt }) => deletedAt?.getTime())).size).toBe(1);
  expect(moments.map(({ deletedWith }) => deletedWith).sort()).toEqual([a, a, a, a, null].sort());
  // Deleted, it is changed no more, and neither is one that went with it by itself.
  for (const id of [a, b]) {
    expect(await status("DELETE", `folders/${id}`, anna)).toBe(404);
    expect(await status("PATCH", `folders/${id}`, anna, { name: "x" })).toBe(404);
  }
  expect(await status("POST", `folders/${b}/restore`, anna)).toBe(404);
  expect(await status("DELETE", `folders/deleted/${b}`, anna)).toBe(404);

  provider.provider.destroy();
  expect(await answer("POST", `folders/${a}/restore`, anna)).toEqual([204, null]);

  expect(await tree(anna)).toEqual({ a: null, b: "a", c: "b", 別的: null });
  expect(await places(anna)).toEqual({ 深的: c, 淺的: a, 外面的: null });
  expect(await places(ben)).toEqual({ 深的: null });
  expect(await trash(anna)).toEqual({ folders: {}, scores: [] });
  const after = (await Score.findByPk(deep))!;
  expect([after.updatedAt, after.linkToken, after.deletedWith]).toEqual([before.updatedAt, null, null]);
  expect(await Folder.count({ where: { deletedWith: { [Op.ne]: null } } })).toBe(0);
  expect(await status("POST", `folders/${a}/restore`, anna)).toBe(404);
});

test("what was deleted by itself before its folder stays by itself in the trash: restored first it is at the top, restored after it is in the folder", async () => {
  const a = await makeFolder(anna, "a");
  const b = await makeFolder(anna, "b", a);
  await createScore(app, anna, "b 的", b);
  const own = await createScore(app, anna, "a 的", a);
  expect(await status("DELETE", `folders/${b}`, anna)).toBe(204);
  expect(await status("DELETE", `scores/${own}`, anna)).toBe(204);
  expect(await status("DELETE", `folders/${a}`, anna)).toBe(204);
  expect(await trash(anna)).toEqual({ folders: { a: 0, b: 1 }, scores: ["a 的"] });

  // The folder first: what was in the trash already stays there, and comes back in its place.
  expect(await status("POST", `folders/${a}/restore`, anna)).toBe(204);
  expect(await tree(anna)).toEqual({ a: null });
  expect(await trash(anna)).toEqual({ folders: { b: 1 }, scores: ["a 的"] });
  expect(await status("POST", `folders/${b}/restore`, anna)).toBe(204);
  expect(await status("POST", `scores/${own}/restore`, anna)).toBe(204);
  expect(await tree(anna)).toEqual({ a: null, b: "a" });
  expect(await places(anna)).toEqual({ "a 的": a, "b 的": b });

  // They first, while the folder is still in the trash: to the top, and there they stay.
  for (const path of [`folders/${b}`, `scores/${own}`, `folders/${a}`]) expect(await status("DELETE", path, anna)).toBe(204);
  expect(await status("POST", `folders/${b}/restore`, anna)).toBe(204);
  expect(await status("POST", `scores/${own}/restore`, anna)).toBe(204);
  expect(await tree(anna)).toEqual({ b: null });
  expect(await places(anna)).toEqual({ "a 的": null, "b 的": b });
  expect(await status("POST", `folders/${a}/restore`, anna)).toBe(204);
  expect(await tree(anna)).toEqual({ a: null, b: null });
  expect(await places(anna)).toEqual({ "a 的": null, "b 的": b });
});

test("a score that went with a folder can be restored by itself, to the top, and no longer goes with it", async () => {
  const a = await makeFolder(anna, "a");
  const bens = await makeFolder(ben, "班的");
  const id = await sharedScore("一起的", a);
  expect(await status("PUT", `scores/${id}/folder`, ben, { folderId: bens })).toBe(204);
  expect(await status("DELETE", `folders/${a}`, anna)).toBe(204);
  expect(await status("POST", `scores/${id}/restore`, ben)).toBe(404);
  expect(await status("POST", `scores/${id}/restore`, anna)).toBe(204);
  // Ben keeps it where he did.
  expect([await places(anna), await places(ben)]).toEqual([{ 一起的: null }, { 一起的: bens }]);
  expect(await trash(anna)).toEqual({ folders: { a: 0 }, scores: [] });
  expect(await status("DELETE", `folders/deleted/${a}`, anna)).toBe(204);
  expect(await places(anna)).toEqual({ 一起的: null });
});

test("a score of someone else's in a folder deleted is untouched, at the top until the folder is restored, whoever owns it by then", async () => {
  const id = await sharedScore();
  const folder = await makeFolder(ben, "班的");
  expect(await status("PUT", `scores/${id}/folder`, ben, { folderId: folder })).toBe(204);
  expect(await status("DELETE", `folders/${folder}`, ben)).toBe(204);
  expect(await trash(ben)).toEqual({ folders: { 班的: 0 }, scores: [] });
  expect([await places(anna), await places(ben)]).toEqual([{ 一起的: null }, { 一起的: null }]);

  expect(await status("POST", `scores/${id}/transfer`, anna, { accountId: ids.ben })).toBe(204);
  expect(await status("POST", `folders/${folder}/restore`, ben)).toBe(204);
  expect(await places(ben)).toEqual({ 一起的: folder });
  // His own now: it goes with the folder.
  expect(await status("DELETE", `folders/${folder}`, ben)).toBe(204);
  expect([await places(anna), await places(ben)]).toEqual([{}, {}]);
});

test("a score of someone else's stays when the folder it is in is deleted for good", async () => {
  const id = await sharedScore();
  const folder = await makeFolder(ben, "班的");
  expect(await status("PUT", `scores/${id}/folder`, ben, { folderId: folder })).toBe(204);
  expect(await status("DELETE", `folders/${folder}`, ben)).toBe(204);
  // Even when it became his meanwhile: it is not in the trash.
  expect(await status("POST", `scores/${id}/transfer`, anna, { accountId: ids.ben })).toBe(204);
  expect(await status("DELETE", `folders/deleted/${folder}`, ben)).toBe(204);
  expect(await places(ben)).toEqual({ 一起的: null });
  expect((await ScoreMember.findOne({ where: { scoreId: id, accountId: ids.ben } }))?.folderId).toBeNull();
});

test("a folder in the trash is deleted for good with what went with it, and only that", async () => {
  const a = await makeFolder(anna, "a");
  const b = await makeFolder(anna, "b", a);
  const apart = await makeFolder(anna, "另外刪的", a);
  const inside = await createScore(app, anna, "裡面的", b);
  const own = await createScore(app, anna, "另外刪的團譜", a);
  expect(await answer("DELETE", `folders/deleted/${a}`, anna)).toEqual(NOT_FOUND);
  for (const path of [`folders/${apart}`, `scores/${own}`, `folders/${a}`]) expect(await status("DELETE", path, anna)).toBe(204);

  expect(await answer("DELETE", `folders/deleted/${a}`, anna)).toEqual([204, null]);
  expect(await Folder.count({ where: { id: [a, b] } })).toBe(0);
  expect(await Score.count({ where: { id: inside } })).toBe(0);
  expect(await trash(anna)).toEqual({ folders: { 另外刪的: 0 }, scores: ["另外刪的團譜"] });
  expect(await status("DELETE", `folders/deleted/${a}`, anna)).toBe(404);
  // What is left comes back at the top: the folder it was in is gone.
  expect(await status("POST", `folders/${apart}/restore`, anna)).toBe(204);
  expect(await status("POST", `scores/${own}/restore`, anna)).toBe(204);
  expect(await tree(anna)).toEqual({ 另外刪的: null });
  expect(await places(anna)).toEqual({ 另外刪的團譜: null });
});

test("emptying the trash deletes everything of mine in it for good, and nothing else", async () => {
  const a = await makeFolder(anna, "a");
  await makeFolder(anna, "b", a);
  await createScore(app, anna, "a 的", a);
  const own = await createScore(app, anna, "單獨刪的");
  await makeFolder(anna, "留著的");
  await createScore(app, anna, "留著的團譜");
  const bens = await createScore(app, ben, "班刪的");
  const shared = await sharedScore("安娜刪的");
  for (const [path, session] of [[`folders/${a}`, anna], [`scores/${own}`, anna], [`scores/${bens}`, ben], [`scores/${shared}`, anna]] as const) expect(await status("DELETE", path, session)).toBe(204);

  // Ben is a member of a score Anna deleted: it is not his to delete.
  expect(await status("DELETE", "trash", ben)).toBe(204);
  expect(await trash(ben)).toEqual({ folders: {}, scores: [] });
  expect(await trash(anna)).toEqual({ folders: { a: 1 }, scores: ["安娜刪的", "單獨刪的"] });

  expect(await answer("DELETE", "trash", anna)).toEqual([204, null]);
  expect(await trash(anna)).toEqual({ folders: {}, scores: [] });
  expect(await tree(anna)).toEqual({ 留著的: null });
  expect(await places(anna)).toEqual({ 留著的團譜: null });
  expect([await Folder.count(), await Score.count()]).toEqual([1, 1]);
  // An empty one is emptied too.
  expect(await status("DELETE", "trash", anna)).toBe(204);
});

test("a folder is kept in the trash for 30 days with what went with it, then deleted for good by the hourly job", async () => {
  const a = await makeFolder(anna, "a");
  await makeFolder(anna, "b", a);
  await createScore(app, anna, "a 的", a);
  const shared = await sharedScore();
  const bens = await makeFolder(ben, "班的");
  expect(await status("PUT", `scores/${shared}/folder`, ben, { folderId: bens })).toBe(204);
  for (const [id, session] of [[a, anna], [bens, ben]] as const) expect(await status("DELETE", `folders/${id}`, session)).toBe(204);

  await deletedFor("29 days");
  expect([await purgeDeletedScores(), await purgeDeletedFolders()]).toEqual([0, 0]);
  expect(await trash(anna)).toEqual({ folders: { a: 1 }, scores: [] });

  // Past the 30 days, before the job comes by: out of reach already.
  await deletedFor("30 days 1 minute");
  expect(await trash(anna)).toEqual({ folders: {}, scores: [] });
  expect(await status("POST", `folders/${a}/restore`, anna)).toBe(404);
  expect(await status("DELETE", `folders/deleted/${a}`, anna)).toBe(404);
  expect(await status("DELETE", "trash", anna)).toBe(204);
  expect(await Folder.count()).toBe(3);

  // The job runs as a server starts.
  const next = buildApp({ config: testConfig(), redis, logger: false });
  await next.ready();
  await next.close();
  expect([await Folder.count(), await Score.count()]).toEqual([0, 1]);
  expect(await places(ben)).toEqual({ 一起的: null });
});

test("two folders moved into each other at once: one move is made, the other refused", async () => {
  await warmPool(sequelize);
  for (let round = 0; round < 5; round += 1) {
    const [a, b] = [await makeFolder(anna, "a"), await makeFolder(anna, "b")];
    const statuses = await Promise.all([status("PATCH", `folders/${a}`, anna, { parentId: b }), status("PATCH", `folders/${b}`, anna, { parentId: a })]);
    expect(statuses.sort()).toEqual([200, 400]);
    expect(await Folder.count({ where: { parentId: null } })).toBe(1);
    await Folder.destroy({ where: {} });
  }
});

test("a folder deleted while a score or a folder is put in it: what came first counts", async () => {
  await warmPool(sequelize);
  const holdAnnas = (transaction: Transaction) => lockFolders(ids.anna!, transaction);
  const id = await createScore(app, anna, "放的");
  const first = await makeFolder(anna, "先刪");
  const place = (folderId: string) => () => status("PUT", `scores/${id}/folder`, anna, { folderId });
  expect(await whileHeld(holdAnnas, [() => status("DELETE", `folders/${first}`, anna), place(first), () => status("POST", "scores", anna, { title: "新的", folderId: first })])).toEqual([204, 404, 404]);
  expect(await status("POST", `folders/${first}/restore`, anna)).toBe(204);
  expect(await whileHeld(holdAnnas, [() => status("DELETE", `folders/${first}`, anna), () => status("POST", "folders", anna, { name: "裡面", parentId: first })])).toEqual([204, 404]);
  expect(await places(anna)).toEqual({ 放的: null });

  const second = await makeFolder(anna, "後刪");
  expect(await whileHeld(holdAnnas, [place(second), () => status("POST", "folders", anna, { name: "裡面", parentId: second }), () => status("DELETE", `folders/${second}`, anna)])).toEqual([204, 201, 204]);
  expect(await places(anna)).toEqual({});
  expect(await tree(anna)).toEqual({});
  expect((await trash(anna)).folders).toEqual({ 先刪: 0, 後刪: 1 });
});

test("a score being handed over as its folder is deleted belongs to whoever gets it: only its new Owner's folder takes it along", async () => {
  await warmPool(sequelize);
  const id = await sharedScore();
  const folder = { anna: await makeFolder(anna, "安娜的"), ben: await makeFolder(ben, "班的") };
  for (const [name, session] of [["anna", anna], ["ben", ben]] as const) expect(await status("PUT", `scores/${id}/folder`, session, { folderId: folder[name] })).toBe(204);
  /** Anna hands it to Ben: written, not committed yet. */
  const handOver = async (transaction: Transaction) => {
    await Score.findByPk(id, { attributes: ["id"], lock: transaction.LOCK.UPDATE, transaction });
    await ScoreMember.update({ role: "editor" }, { where: { scoreId: id, accountId: ids.anna }, transaction });
    await ScoreMember.update({ role: "owner" }, { where: { scoreId: id, accountId: ids.ben }, transaction });
  };
  expect(await whileHeld(handOver, [() => status("DELETE", `folders/${folder.anna}`, anna)])).toEqual([204]);
  expect(await trash(anna)).toEqual({ folders: { 安娜的: 0 }, scores: [] });
  expect(await places(ben)).toEqual({ 一起的: folder.ben });

  // Back to Anna's, and once more, Ben deleting his folder.
  expect(await status("POST", `scores/${id}/transfer`, ben, { accountId: ids.anna })).toBe(204);
  expect(await whileHeld(handOver, [() => status("DELETE", `folders/${folder.ben}`, ben)])).toEqual([204]);
  expect(await trash(ben)).toEqual({ folders: { 班的: 1 }, scores: [] });
  expect(await places(anna)).toEqual({});
});

test("two members deleting folders with the same scores in them at once, and each other's restored, never wait for one another", async () => {
  await warmPool(sequelize);
  const folder = { anna: await makeFolder(anna, "安娜的"), ben: await makeFolder(ben, "班的") };
  for (let index = 0; index < 6; index += 1) {
    const [owner, other, username] = index % 2 === 0 ? [anna, ben, "ben"] : [ben, anna, "anna"];
    const id = await createScore(app, owner, `${index}`, index % 2 === 0 ? folder.anna : folder.ben);
    expect(await status("POST", `scores/${id}/members`, owner, { username })).toBe(201);
    expect(await status("PUT", `scores/${id}/folder`, other, { folderId: index % 2 === 0 ? folder.ben : folder.anna })).toBe(204);
  }
  for (let round = 0; round < 5; round += 1) {
    expect(await Promise.all([status("DELETE", `folders/${folder.anna}`, anna), status("DELETE", `folders/${folder.ben}`, ben)])).toEqual([204, 204]);
    expect([await trash(anna), await trash(ben)]).toEqual([{ folders: { 安娜的: 3 }, scores: [] }, { folders: { 班的: 3 }, scores: [] }]);
    expect(await Promise.all([status("POST", `folders/${folder.anna}/restore`, anna), status("POST", `folders/${folder.ben}/restore`, ben)])).toEqual([204, 204]);
    expect(new Set(Object.values(await places(anna)))).toEqual(new Set([folder.anna]));
  }
});

test.each(["the whole trash", "a folder"])("two members deleting %s for good at once, each keeping the other's scores in there, never wait for one another", async (what) => {
  await warmPool(sequelize);
  const at = { deletedAt: new Date() };
  for (let round = 0; round < 8; round += 1) {
    const folder = { anna: await Folder.create({ ownerId: ids.anna!, name: "安娜的", ...at }), ben: await Folder.create({ ownerId: ids.ben!, name: "班的", ...at }) };
    for (let index = 0; index < 6; index += 1) {
      const [owner, other] = index % 2 === 0 ? (["anna", "ben"] as const) : (["ben", "anna"] as const);
      const score = await Score.create({ title: `${index}`, docState: Buffer.from([0, 0]), schemaVersion: SCHEMA_VERSION, deletedWith: folder[owner].id, ...at });
      await ScoreMember.create({ scoreId: score.id, accountId: ids[owner]!, role: "owner", folderId: folder[owner].id });
      await ScoreMember.create({ scoreId: score.id, accountId: ids[other]!, role: "editor", folderId: folder[other].id });
    }
    const path = (whose: Folder) => (what === "the whole trash" ? "trash" : `folders/deleted/${whose.id}`);
    expect(await Promise.all([status("DELETE", path(folder.anna), anna), status("DELETE", path(folder.ben), ben)])).toEqual([204, 204]);
    expect([await Score.count(), await Folder.count()]).toEqual([0, 0]);
  }
});
