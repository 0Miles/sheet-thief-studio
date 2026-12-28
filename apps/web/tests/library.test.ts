// What the pages of the library show (src/library.ts; docs/spec/library.md).
import type { Folder, ScoreSummary } from "@studio/contracts";
import { expect, test } from "vitest";

import { contentsOf, folderItem, found, lastDay, mayMoveInto, ownedInside, pathTo, placeOf, recentScores, scoreItem, sorted, suggestedFolders, suggestedScores, whenText } from "../src/library";

const LONG_AGO = "2026-01-01T00:00:00.000Z";
const score = (id: string, more: Partial<ScoreSummary> = {}): ScoreSummary => ({
  id,
  title: id,
  artist: null,
  role: "owner",
  owner: { accountId: "me", displayName: "我" },
  folderId: null,
  updatedAt: LONG_AGO,
  openedAt: null,
  addedAt: LONG_AGO,
  ...more,
});
const folder = (id: string, parentId: string | null = null, more: Partial<Folder> = {}): Folder => ({ id, name: id, parentId, createdAt: LONG_AGO, updatedAt: LONG_AGO, ...more });
const ids = (items: readonly { id: string }[]) => items.map(({ id }) => id);
const on = (day: number, hour = 12) => `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;

/** a holds b, b holds c; d is beside a. */
const TREE = [folder("a"), folder("b", "a"), folder("c", "b"), folder("d")];
/** What no server sends, yet no page may hang on: two folders in each other. */
const LOOP = [folder("x", "y"), folder("y", "x")];

test("a score is suggested for the last thing that happened to it", () => {
  const list = [
    score("opened", { openedAt: on(10), updatedAt: on(9) }),
    score("changed", { openedAt: on(10), updatedAt: on(12) }),
    score("shared", { role: "editor", addedAt: on(11), updatedAt: on(2) }),
    // Shared, and opened since: that it was shared is no news, whenever it was.
    score("sharedOpened", { role: "viewer", addedAt: on(20), openedAt: on(8), updatedAt: on(2) }),
    // My own is never "shared with me".
    score("mine", { addedAt: on(7), updatedAt: on(6) }),
  ];
  expect(suggestedScores(list).map(({ score: { id }, reason, at }) => [id, reason, at])).toEqual([
    ["changed", "changed", on(12)],
    ["shared", "shared", on(11)],
    ["opened", "opened", on(10)],
    ["sharedOpened", "opened", on(8)],
    ["mine", "changed", on(6)],
  ]);
});

test("at most 12 scores and 6 folders are suggested, the last ones", () => {
  const scores = Array.from({ length: 20 }, (_, day) => score(`s${day + 1}`, { updatedAt: on(day + 1) }));
  expect(ids(suggestedScores(scores).map((each) => each.score))).toEqual(Array.from({ length: 12 }, (_, at) => `s${20 - at}`));
  const folders = Array.from({ length: 9 }, (_, day) => folder(`f${day + 1}`, null, { createdAt: on(day + 1) }));
  expect(ids(suggestedFolders(folders, []).map((each) => each.folder))).toEqual(["f9", "f8", "f7", "f6", "f5", "f4"]);
});

test("a folder counts what happens in the folders it holds, and when it was made", () => {
  const folders = [...TREE, folder("new", null, { createdAt: on(5) })];
  const scores = [score("deep", { folderId: "c", updatedAt: on(9) }), score("old", { folderId: "new", updatedAt: on(4) })];
  expect(suggestedFolders(folders, scores).map(({ folder: { id }, reason, at }) => [id, reason, at])).toEqual([
    ["a", "active", on(9)],
    ["b", "active", on(9)],
    ["c", "active", on(9)],
    ["new", "made", on(5)],
    ["d", "made", LONG_AGO],
  ]);
  expect(suggestedFolders(LOOP, [score("in", { folderId: "x", updatedAt: on(3) })]).map(({ at }) => at)).toEqual([on(3), on(3)]);
});

test("what I opened is grouped by the days of the calendar, not by 24 hours", () => {
  const now = new Date(2026, 11, 28, 0, 30);
  const opened = (id: string, month: number, day: number, hour = 12) => score(id, { openedAt: new Date(2026, month - 1, day, hour).toISOString() });
  const list = [
    opened("older", 11, 27),
    opened("month", 11, 28),
    opened("monthToo", 12, 20),
    opened("week", 12, 21),
    opened("weekToo", 12, 26),
    // Half an hour ago, yet yesterday.
    opened("yesterday", 12, 27, 23),
    opened("today", 12, 28, 0),
    score("never"),
  ];
  expect(recentScores(list, now).map(({ group, scores }) => [group, ids(scores)])).toEqual([
    ["today", ["today"]],
    ["yesterday", ["yesterday"]],
    ["week", ["weekToo", "week"]],
    ["month", ["monthToo", "month"]],
    ["older", ["older"]],
  ]);
  // By a clock behind the server's, what was just opened is still today's.
  expect(recentScores([opened("ahead", 12, 29)], now).map(({ group }) => group)).toEqual(["today"]);
  expect(recentScores([score("never")], now)).toEqual([]);
});

test("the top has the folders in no other and the scores I own in none; a folder has all it holds", () => {
  const scores = [
    score("top"),
    score("inA", { folderId: "a" }),
    score("sharedInA", { folderId: "a", role: "viewer" }),
    score("sharedTop", { role: "editor" }),
    // In a folder that is no longer there: at the top, as its Owner has to find it somewhere.
    score("lost", { folderId: "gone" }),
  ];
  const folders = [...TREE, folder("orphan", "gone")];
  const top = contentsOf(null, folders, scores);
  expect([ids(top.folders), ids(top.scores)]).toEqual([["a", "d", "orphan"], ["top", "lost"]]);
  const inside = contentsOf("a", folders, scores);
  expect([ids(inside.folders), ids(inside.scores)]).toEqual([["b"], ["inA", "sharedInA"]]);
  expect(placeOf(scoreItem(scores[4]!), folders)).toBeNull();
  expect(placeOf(scoreItem(scores[1]!), folders)).toBe("a");
  expect(placeOf(folderItem(folders[4]!), folders)).toBeNull();
});

test("the path goes from the top down to the folder, and ends whatever the parents say", () => {
  expect(ids(pathTo("c", TREE))).toEqual(["a", "b", "c"]);
  expect(pathTo("gone", TREE)).toEqual([]);
  expect(pathTo(null, TREE)).toEqual([]);
  expect(ids(pathTo("orphan", [folder("orphan", "gone")]))).toEqual(["orphan"]);
  expect(ids(pathTo("x", LOOP))).toEqual(["y", "x"]);
});

test("a folder goes neither into itself nor into one it holds; a score goes into any", () => {
  const a = folderItem(TREE[0]!);
  expect(["a", "b", "c", "d", null, "gone"].map((target) => mayMoveInto(a, target, TREE))).toEqual([false, false, false, true, true, false]);
  expect(["a", "c", null, "gone"].map((target) => mayMoveInto(scoreItem(score("s")), target, TREE))).toEqual([true, true, true, false]);
});

test("only the scores I own go to the trash with a folder, those of the folders it holds too", () => {
  const scores = [score("deep", { folderId: "c" }), score("theirs", { folderId: "b", role: "editor" }), score("beside", { folderId: "d" }), score("top")];
  expect(ids(ownedInside("a", TREE, scores))).toEqual(["deep"]);
});

test("the search looks in titles, artists and names of folders, whatever the case", () => {
  const scores = [score("1", { title: "Autumn Leaves" }), score("2", { title: "練習曲", artist: "LEAFY 樂團" }), score("3", { title: "別的" })];
  const folders = [folder("f", null, { name: "leaf 夾" }), folder("g", null, { name: "別的" })];
  const result = found("  LeaF ", folders, scores);
  expect([ids(result.folders), ids(result.scores)]).toEqual([["f"], ["2"]]);
  expect(ids(found("lea", folders, scores).scores)).toEqual(["1", "2"]);
  expect(found("  ", folders, scores)).toEqual({ folders: [], scores: [] });
});

test("names are in the order of Chinese strokes, numbers by their value", () => {
  const names = ["第 10 首", "第 2 首", "三", "一", "二"].map((name) => folder(name));
  expect(ids(sorted(names, { by: "name", descending: false }))).toEqual(["一", "二", "三", "第 2 首", "第 10 首"]);
  expect(ids(sorted(names, { by: "name", descending: true }))).toEqual(["第 10 首", "第 2 首", "三", "二", "一"]);
  const scores = [score("old", { updatedAt: on(1) }), score("new", { updatedAt: on(3) }), score("mid", { updatedAt: on(2) })];
  expect(ids(sorted(scores, { by: "updated", descending: true }))).toEqual(["new", "mid", "old"]);
  const shared = [score("first", { addedAt: on(1), updatedAt: on(9) }), score("last", { addedAt: on(3), updatedAt: on(7) })];
  expect(ids(sorted(shared, { by: "added", descending: true }))).toEqual(["last", "first"]);
});

test("today's is told by its time, another day by the day, another year with the year", () => {
  const now = new Date(2026, 11, 28, 15);
  const at = (...when: [number, number, number, number, number]) => new Date(...when).toISOString();
  expect(whenText(at(2026, 11, 28, 9, 5), now)).toBe("09:05");
  expect(whenText(at(2026, 11, 27, 23, 0), now)).toBe("12月27日");
  expect(whenText(at(2025, 11, 27, 23, 0), now)).toBe("2025年12月27日");
  expect(lastDay(at(2026, 11, 28, 9, 5))).toBe("2027/1/27");
});
