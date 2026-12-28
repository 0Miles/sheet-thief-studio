// The thumbnails of the library (docs/spec/library.md, 2.1): drawn one at a time, only those still
// asked for, drawn again only for another content or another theme, and tried again after a failure
// that may pass.
import { SCHEMA_VERSION, type ScoreJSON } from "@studio/score-model";
import { afterEach, expect, test, vi } from "vitest";

import { ApiError } from "../src/api";
import { createPreviews, type PreviewOf, type PreviewTheme } from "../src/previews";

const COLOR = "rgb(0, 0, 0)";
const theme = (name: string): PreviewTheme => ({ name, colors: { notation: COLOR, secondary: COLOR, staffLines: COLOR, barLines: COLOR }, textFont: "sans-serif" });
const LIGHT = theme("light");
const DARK = theme("dark");
const of = (id: string, updatedAt = "1"): PreviewOf => ({ id, updatedAt });
const scoreOf = (title: string): ScoreJSON => ({ schemaVersion: SCHEMA_VERSION, title, bars: [], parts: [] });

/** Thumbnails whose drawings end when told to: `finish` ends the one under way with its picture, or with a failure. */
function drawnByHand(limit?: { scores: number; length: number }) {
  const reads: string[] = [];
  const drawings: string[] = [];
  let end: ((failure?: Error) => void) | null = null;
  const read = vi.fn(async (id: string): Promise<ScoreJSON | null> => {
    reads.push(id);
    if (id === "gone") throw new Error("404");
    return id === "unreadable" ? null : scoreOf(id);
  });
  const draw = (score: ScoreJSON, { name }: PreviewTheme) => {
    expect(end, "one drawing at a time").toBeNull();
    const picture = `${score.title} ${name}`;
    drawings.push(picture);
    return new Promise<string>((resolve, reject) => {
      end = (failure) => {
        end = null;
        if (failure) reject(failure);
        else resolve(picture);
      };
    });
  };
  const finish = async (failure?: Error) => {
    await settled();
    end!(failure);
    await settled();
  };
  return { reads, drawings, finish, previews: createPreviews({ read, draw }, limit) };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
});

/** Thumbnails of scores whose reads the test answers, drawn at once; `pass` lets time go by. */
function readByHand(read: (id: string, time: number) => Promise<ScoreJSON | null>, draw = async (score: ScoreJSON): Promise<string | null> => score.title) {
  vi.useFakeTimers();
  const reads: Record<string, number> = {};
  const previews = createPreviews({ read: (id) => read(id, (reads[id] = (reads[id] ?? 0) + 1)), draw });
  return { previews, reads, pass: (milliseconds: number) => vi.advanceTimersByTimeAsync(milliseconds) };
}
const never = () => new Promise<never>(() => {});

test("the cards are drawn one after the other in the order they asked, each told its own picture", async () => {
  const { previews, drawings, finish } = drawnByHand();
  const [a, b] = [vi.fn(), vi.fn()];
  previews.ask(of("a"), LIGHT, a);
  previews.ask(of("b"), LIGHT, b);
  await settled();
  expect(drawings).toEqual(["a light"]);
  await finish();
  expect(a.mock.calls).toEqual([["a light"]]);
  expect(b).not.toHaveBeenCalled();
  expect(drawings).toEqual(["a light", "b light"]);
  await finish();
  expect(b.mock.calls).toEqual([["b light"]]);
});

test("a card that leaves before its turn is not drawn; one that leaves while it is drawn is told nothing, and its picture is kept", async () => {
  const { previews, drawings, finish } = drawnByHand();
  const told = vi.fn();
  const leaveA = previews.ask(of("a"), LIGHT, told);
  const leaveB = previews.ask(of("b"), LIGHT, told);
  previews.ask(of("c"), LIGHT, () => {});
  await settled();
  leaveA();
  leaveB();
  await finish();
  expect(told).not.toHaveBeenCalled();
  expect(drawings).toEqual(["a light", "c light"]);
  await finish();
  previews.ask(of("a"), LIGHT, told);
  expect(told.mock.calls).toEqual([["a light"]]);
});

test("a card that leaves while it is drawn and comes back is told the picture, drawn once", async () => {
  const { previews, drawings, finish } = drawnByHand();
  const told = vi.fn();
  const leave = previews.ask(of("a"), LIGHT, () => {});
  await settled();
  leave();
  previews.ask(of("a"), LIGHT, told);
  await finish();
  expect(told.mock.calls).toEqual([["a light"]]);
  expect(drawings).toEqual(["a light"]);
});

test("two cards of one score share a drawing, and a picture kept is told at once", async () => {
  const { previews, drawings, reads, finish } = drawnByHand();
  const [one, other, later] = [vi.fn(), vi.fn(), vi.fn()];
  const leave = previews.ask(of("a"), LIGHT, one);
  previews.ask(of("a"), LIGHT, other);
  leave();
  await finish();
  expect(one).not.toHaveBeenCalled();
  expect(other.mock.calls).toEqual([["a light"]]);
  previews.ask(of("a"), LIGHT, later);
  expect(later.mock.calls).toEqual([["a light"]]);
  expect(drawings).toEqual(["a light"]);
  expect(reads).toEqual(["a"]);
});

test("another theme draws the score it has read again, another updatedAt reads it anew", async () => {
  const { previews, drawings, reads, finish } = drawnByHand();
  previews.ask(of("a"), LIGHT, () => {});
  await finish();
  previews.ask(of("a"), DARK, () => {});
  await finish();
  expect(drawings).toEqual(["a light", "a dark"]);
  expect(reads).toEqual(["a"]);
  previews.ask(of("a", "2"), DARK, () => {});
  await finish();
  expect(drawings).toEqual(["a light", "a dark", "a dark"]);
  expect(reads).toEqual(["a", "a"]);
});

test("a score the server cannot read has no picture, once and for all", async () => {
  const { previews, drawings, reads } = drawnByHand();
  const told = vi.fn();
  previews.ask(of("unreadable"), LIGHT, told);
  await settled();
  previews.ask(of("unreadable"), LIGHT, told);
  expect(told.mock.calls).toEqual([[null], [null]]);
  expect(reads).toEqual(["unreadable"]);
  expect(drawings).toEqual([]);
});

test("what fails tells nothing, holds up nobody, and is tried again when asked for again", async () => {
  const { previews, drawings, reads, finish } = drawnByHand();
  const [gone, broken, fine] = [vi.fn(), vi.fn(), vi.fn()];
  previews.ask(of("gone"), LIGHT, gone);
  previews.ask(of("broken"), LIGHT, broken);
  previews.ask(of("fine"), LIGHT, fine);
  await finish(new Error("no font"));
  await finish();
  expect(gone).not.toHaveBeenCalled();
  expect(broken).not.toHaveBeenCalled();
  expect(fine.mock.calls).toEqual([["fine light"]]);
  previews.ask(of("gone"), LIGHT, gone);
  previews.ask(of("broken"), LIGHT, broken);
  await finish();
  expect(broken.mock.calls).toEqual([["broken light"]]);
  expect(drawings).toEqual(["broken light", "fine light", "broken light"]);
  // A score read is not read again, one that could not be is.
  expect(reads).toEqual(["gone", "broken", "fine", "gone"]);
});

test("only the pictures looked at last are kept", async () => {
  const { previews, drawings, finish } = drawnByHand({ scores: 2, length: 1000 });
  for (const id of ["a", "b"]) {
    previews.ask(of(id), LIGHT, () => {});
    await finish();
  }
  // Looked at again: "b" is now the one that goes.
  previews.ask(of("a"), LIGHT, () => {});
  previews.ask(of("c"), LIGHT, () => {});
  await finish();
  const [a, b] = [vi.fn(), vi.fn()];
  previews.ask(of("a"), LIGHT, a);
  expect(a).toHaveBeenCalledOnce();
  previews.ask(of("b"), LIGHT, b);
  expect(b).not.toHaveBeenCalled();
  await finish();
  expect(drawings).toEqual(["a light", "b light", "c light", "b light"]);
});

test("the pictures kept are no longer than the limit in all, but for the one drawn last", async () => {
  // "a light" and "b light" fit, a third does not.
  const { previews, drawings, finish } = drawnByHand({ scores: 200, length: 14 });
  for (const id of ["a", "b", "c", "much longer than all"]) {
    previews.ask(of(id), LIGHT, () => {});
    await finish();
    const told = vi.fn();
    previews.ask(of(id), LIGHT, told)();
    expect(told).toHaveBeenCalledWith(`${id} light`);
    if (id !== "c") continue;
    previews.ask(of("b"), LIGHT, told)();
    expect(told).toHaveBeenLastCalledWith("b light");
    previews.ask(of("a"), LIGHT, told)();
    expect(told).toHaveBeenCalledTimes(2);
  }
  const told = vi.fn();
  previews.ask(of("b"), LIGHT, told);
  expect(told).not.toHaveBeenCalled();
  await finish();
  expect(drawings).toEqual(["a light", "b light", "c light", "much longer than all light", "b light"]);
});

test("one picture of a score is kept: another theme, or another updatedAt, takes its place", async () => {
  const { previews, drawings, finish } = drawnByHand();
  for (const [asked, name] of [[of("a"), DARK], [of("a"), LIGHT], [of("a", "2"), LIGHT], [of("a"), LIGHT]] as const) {
    const told = vi.fn();
    previews.ask(asked, name, told);
    expect(told).not.toHaveBeenCalled();
    await finish();
    expect(told).toHaveBeenCalledOnce();
  }
  expect(drawings).toHaveLength(4);
});

test("cleared, it has no picture and no question left, and what was under way is not kept", async () => {
  const { previews, drawings, reads, finish } = drawnByHand();
  const told = vi.fn();
  previews.ask(of("a"), LIGHT, () => {});
  await finish();
  const leave = previews.ask(of("b"), LIGHT, told);
  previews.ask(of("c"), LIGHT, told);
  await settled();
  previews.clear();
  leave();
  await finish();
  expect(told).not.toHaveBeenCalled();
  expect(drawings).toEqual(["a light", "b light"]);
  for (const id of ["a", "b"]) {
    previews.ask(of(id), LIGHT, told);
    expect(told).not.toHaveBeenCalled();
    await finish();
    expect(told).toHaveBeenLastCalledWith(`${id} light`);
    told.mockClear();
  }
  expect(reads).toEqual(["a", "b", "c", "a", "b"]);
});

test("a read that never ends holds up nobody, whether its card stays or leaves, and is given up in time", async () => {
  const { previews, reads, pass } = readByHand((id, time) => (id.startsWith("hang") && time === 1 ? never() : Promise.resolve(scoreOf(id))));
  const [hang, b, c] = [vi.fn(), vi.fn(), vi.fn()];
  previews.ask(of("hang"), LIGHT, hang);
  const leaves = [1, 2, 3].map((each) => previews.ask(of(`hang ${each}`), LIGHT, hang));
  previews.ask(of("b"), LIGHT, b);
  await pass(0);
  // As many as are read ahead hang; the place of one that leaves is free.
  expect(b).not.toHaveBeenCalled();
  for (const leave of leaves) leave();
  await pass(0);
  expect(b.mock.calls).toEqual([["b"]]);
  previews.ask(of("c"), LIGHT, c);
  await pass(0);
  expect(c.mock.calls).toEqual([["c"]]);
  expect(reads.hang).toBe(1);
  await pass(60_000);
  expect(hang.mock.calls).toEqual([["hang"]]);
  expect(reads.hang).toBe(2);
});

test("a drawing that never ends is given up in time", async () => {
  let drawings = 0;
  const { previews, pass } = readByHand(async (id) => scoreOf(id), async ({ title }) => (++drawings === 1 ? never() : title));
  const [a, b] = [vi.fn(), vi.fn()];
  previews.ask(of("a"), LIGHT, a);
  previews.ask(of("b"), LIGHT, b);
  await pass(60_000);
  expect([a.mock.calls, b.mock.calls]).toEqual([[["a"]], [["b"]]]);
});

test("what fails is read once in its turn, tried again a few times while a card asks, then when the network is back", async () => {
  let down = true;
  const { previews, reads, pass } = readByHand(async (id) => {
    if (down && id.startsWith("x")) throw new Error("offline");
    return scoreOf(id);
  });
  const told = vi.fn();
  for (const id of ["a", "b", "c"]) previews.ask(of(id), LIGHT, () => {});
  previews.ask(of("x1"), LIGHT, told);
  const leave = previews.ask(of("x2"), LIGHT, told);
  await pass(0);
  expect(reads).toEqual({ a: 1, b: 1, c: 1, x1: 1, x2: 1 });
  leave();
  await pass(600_000);
  expect(reads).toEqual({ a: 1, b: 1, c: 1, x1: 3, x2: 1 });
  expect(told).not.toHaveBeenCalled();
  down = false;
  previews.retry();
  await pass(0);
  expect(told.mock.calls).toEqual([["x1"]]);
  expect(reads.x1).toBe(4);
});

test("what the server refuses is not tried again; a fault of the server or too many requests is", async () => {
  const failures = { gone: new ApiError(404, "not_found"), busy: new ApiError(429, "rate_limited"), fault: new ApiError(500, "internal_error") };
  const { previews, reads, pass } = readByHand(async (id, time) => {
    if (time === 1) throw failures[id as keyof typeof failures];
    return scoreOf(id);
  });
  const told = vi.fn();
  for (const id of Object.keys(failures)) previews.ask(of(id), LIGHT, told);
  await pass(60_000);
  previews.retry();
  await pass(0);
  expect(reads).toEqual({ gone: 1, busy: 2, fault: 2 });
  expect(told.mock.calls).toEqual([["busy"], ["fault"]]);
});
