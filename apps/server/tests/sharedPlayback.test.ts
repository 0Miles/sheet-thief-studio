// Playing a score together (docs/spec/playback.md, section 8; docs/spec/collab.md, section 2.3):
// who may start it and move it, what each tab is told, and when it is over; with stand-in
// connections and a clock of the test's own. Over real sockets: at the end.
import { SHARED_PLAYBACK_LEAD_MS, SHARED_PLAYBACK_MESSAGE_MAX, type SharedTransport } from "@studio/contracts";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Sequelize } from "sequelize";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { createAccount } from "../src/accounts";
import { buildApp } from "../src/app";
import { COUNTED_OVER, type Listener, MESSAGES_PER_SECOND, SharedPlaybacks } from "../src/sharedPlayback";
import { apiCall, createScore, freshDatabase, freshRedis, listen, openScore, ORIGIN, sessionOf, testConfig, ticketFor } from "./support";

const START: SharedTransport = { playing: false, place: { barId: "bar1", pass: 0, offset: 0 }, speed: 1 };
const PLAYING: SharedTransport = { playing: true, place: { barId: "bar2", pass: 1, offset: 480 }, speed: 0.5 };

let now = 0;
let playbacks: SharedPlaybacks;
/** The tabs on each score, those a broadcast reaches. */
let tabs: Map<string, Tab[]>;

interface Tab extends Listener {
  told: unknown[];
}

function tab(scoreId = "score"): Tab {
  const told: unknown[] = [];
  const sendStateless = (payload: string) => void told.push(JSON.parse(payload));
  const onScore = tabs.get(scoreId) ?? [];
  tabs.set(scoreId, onScore);
  const made = { told, sendStateless, document: { name: scoreId, broadcastStateless: (payload: string) => onScore.forEach((each) => each.sendStateless(payload)) } };
  onScore.push(made);
  return made;
}

const member = (from: Tab, message: object) => playbacks.receive(from, true, JSON.stringify(message));
const guest = (from: Tab, message: object) => playbacks.receive(from, false, JSON.stringify(message));
const shared = (transport: SharedTransport, at: number, listeners: number) => ({ type: "sharedPlayback", playback: { ...transport, at, listeners } });
const NONE = { type: "sharedPlayback", playback: null };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  now = 1000;
  tabs = new Map();
  playbacks = new SharedPlaybacks(() => now);
});

test("a member starts it where they are; every tab on the score is told, and no other score's", () => {
  const [anna, ben, elsewhere] = [tab(), tab(), tab("other")];
  member(anna, { type: "playbackJoin", from: START });
  expect([anna.told, ben.told, elsewhere.told]).toEqual([[shared(START, 1000, 1)], [shared(START, 1000, 1)], []]);
  // The next one joins what there is, wherever they are themselves.
  member(ben, { type: "playbackJoin", from: PLAYING });
  expect(ben.told.at(-1)).toEqual(shared(START, 1000, 2));
  // The others are told how many there are a moment later.
  expect(anna.told).toHaveLength(1);
  vi.advanceTimersByTime(COUNTED_OVER);
  expect(anna.told.at(-1)).toEqual(shared(START, 1000, 2));
});

test("playing starts a moment after the server is told, by its clock; a pause is at once", () => {
  const anna = tab();
  member(anna, { type: "playbackJoin", from: START });
  now = 2000;
  member(anna, { type: "playbackControl", to: PLAYING });
  expect(anna.told.at(-1)).toEqual(shared(PLAYING, 2000 + SHARED_PLAYBACK_LEAD_MS, 1));
  now = 5000;
  member(anna, { type: "playbackControl", to: { ...PLAYING, playing: false } });
  expect(anna.told.at(-1)).toEqual(shared({ ...PLAYING, playing: false }, 5000, 1));
});

test("a guest starts and moves nothing, but plays along with what there is", () => {
  const [anna, visitor] = [tab(), tab()];
  guest(visitor, { type: "playbackJoin", from: START });
  expect([visitor.told, anna.told]).toEqual([[NONE], []]);
  member(anna, { type: "playbackJoin", from: START });
  guest(visitor, { type: "playbackJoin", from: null });
  vi.advanceTimersByTime(COUNTED_OVER);
  expect(anna.told.at(-1)).toEqual(shared(START, 1000, 2));
  const before = anna.told.length;
  guest(visitor, { type: "playbackControl", to: PLAYING });
  expect(anna.told).toHaveLength(before);
});

test("told again where playback is already, the server keeps that time; not one far from its own, nor over what was done since", () => {
  const anna = tab();
  member(anna, { type: "playbackJoin", from: START });
  now = 50_000;
  member(anna, { type: "playbackMoved", of: 1000, to: PLAYING, at: 49_000 });
  expect(anna.told.at(-1)).toEqual(shared(PLAYING, 49_000, 1));
  const told = anna.told.length;
  member(anna, { type: "playbackMoved", of: 49_000, to: PLAYING, at: 1 });
  // Of what was before: somebody else told it, or paused, since. Nor a guest's.
  member(anna, { type: "playbackMoved", of: 1000, to: START, at: 50_000 });
  guest(anna, { type: "playbackMoved", of: 49_000, to: START, at: 50_000 });
  expect(anna.told).toHaveLength(told);
});

test("however often a guest joins and leaves, the others are told once in a while", () => {
  const [anna, visitor] = [tab(), tab()];
  member(anna, { type: "playbackJoin", from: START });
  for (let round = 0; round < 9; round++) {
    guest(visitor, { type: "playbackJoin", from: null });
    guest(visitor, { type: "playbackJoin", from: null });
    if (round < 8) guest(visitor, { type: "playbackLeave" });
    now += 200;
  }
  expect(anna.told).toHaveLength(1);
  vi.advanceTimersByTime(COUNTED_OVER);
  expect(anna.told.slice(1)).toEqual([shared(START, 1000, 2)]);
});

test("a connection found closed while the others are told: the last they hear is how it is then", () => {
  const [anna, ben, carl] = [tab(), tab(), tab()];
  member(anna, { type: "playbackJoin", from: START });
  member(ben, { type: "playbackJoin", from: null });
  // Told something, Ben's connection turns out to be closing.
  ben.sendStateless = () => playbacks.leave(ben);
  member(anna, { type: "playbackLeave" });
  vi.advanceTimersByTime(COUNTED_OVER);
  expect(carl.told.at(-1)).toEqual(NONE);
});

test("a member who does not play along moves nothing", () => {
  const [anna, ben] = [tab(), tab()];
  member(anna, { type: "playbackJoin", from: START });
  member(ben, { type: "playbackControl", to: PLAYING });
  expect(anna.told).toEqual([shared(START, 1000, 1)]);
});

test("it is over once the last tab leaves; a tab that connects is told only while there is some", () => {
  const [anna, ben] = [tab(), tab()];
  playbacks.welcome(ben);
  expect(ben.told).toEqual([]);
  member(anna, { type: "playbackJoin", from: START });
  member(ben, { type: "playbackJoin", from: null });
  member(anna, { type: "playbackLeave" });
  vi.advanceTimersByTime(COUNTED_OVER);
  expect(ben.told.at(-1)).toEqual(shared(START, 1000, 1));
  const carl = tab();
  playbacks.welcome(carl);
  expect(carl.told).toEqual([shared(START, 1000, 1)]);
  // Its connection closed: as if it left. Leaving twice tells nobody anything more.
  playbacks.leave(ben);
  playbacks.leave(ben);
  expect(carl.told.slice(1)).toEqual([NONE]);
});

test("a tab asks what time it is: answered to it alone, with the time it sent", () => {
  const [anna, ben] = [tab(), tab()];
  now = 1234.5;
  guest(anna, { type: "clock", sent: 77.25 });
  expect([anna.told, ben.told]).toEqual([[{ type: "clock", sent: 77.25, at: 1234.5 }], []]);
});

test("what is no message, too long, out of range, or more than a tab may send in a second is not heard", () => {
  const anna = tab();
  const join = JSON.stringify({ type: "playbackJoin", from: START });
  playbacks.receive(anna, true, "not JSON");
  playbacks.receive(anna, true, join + " ".repeat(SHARED_PLAYBACK_MESSAGE_MAX));
  member(anna, { type: "playbackJoin", from: { ...START, speed: 99 } });
  member(anna, { type: "playbackJoin", from: { ...START, place: { ...START.place, offset: -1 } } });
  member(anna, { type: "later" });
  expect(anna.told).toEqual([]);
  now += 1000;
  for (let sent = 0; sent <= MESSAGES_PER_SECOND; sent++) member(anna, { type: "clock", sent });
  expect(anna.told).toHaveLength(MESSAGES_PER_SECOND);
  now += 1000;
  member(anna, { type: "clock", sent: 0 });
  expect(anna.told).toHaveLength(MESSAGES_PER_SECOND + 1);
});

// --- Over real sockets ---

const PASSWORD = "a password long enough";
let sequelize: Sequelize;
let redis: Redis;
let app: FastifyInstance;

beforeAll(async () => {
  sequelize = await freshDatabase();
  redis = await freshRedis();
  for (const username of ["anna", "ben"]) await createAccount({ username, displayName: username, password: PASSWORD, isAdmin: false, mustChangePassword: false });
  app = buildApp({ config: testConfig(), redis, logger: false });
});

afterAll(async () => {
  await app.close();
  await redis.quit();
  await sequelize.close();
});

test("over /collab: a Viewer, whose changes the server drops, starts it for the Owner; it is over as their connection closes; a guest starts and moves nothing", async () => {
  vi.useRealTimers();
  const url = await listen(app);
  const [owner, viewer] = [await sessionOf(app, "anna", PASSWORD), await sessionOf(app, "ben", PASSWORD)];
  const id = await createScore(app, owner);
  expect((await apiCall(app, "POST", `/api/scores/${id}/members`, owner, { username: "ben", role: "viewer" })).statusCode).toBeLessThan(300);
  const [toldOwner, toldViewer]: [unknown[], unknown[]] = [[], []];
  const opened = await openScore(url, id, () => ticketFor(app, id, owner), (payload) => toldOwner.push(JSON.parse(payload)));
  const reading = await openScore(url, id, () => ticketFor(app, id, viewer), (payload) => toldViewer.push(JSON.parse(payload)));
  try {
    reading.provider.sendStateless(JSON.stringify({ type: "playbackJoin", from: START }));
    await expect.poll(() => toldOwner).toEqual([{ type: "sharedPlayback", playback: { ...START, at: expect.any(Number), listeners: 1 } }]);
    expect(toldViewer).toEqual(toldOwner);
    const { token } = (await apiCall(app, "POST", `/api/scores/${id}/link`, owner)).json<{ token: string }>();
    const toldGuest: { type: string }[] = [];
    const visiting = await openScore(url, id, async () => (await app.inject({ method: "POST", url: `/api/s/${token}`, headers: { origin: ORIGIN } })).json<{ ticket: string }>().ticket, (payload) => toldGuest.push(JSON.parse(payload) as { type: string }));
    visiting.provider.sendStateless(JSON.stringify({ type: "playbackJoin", from: null }));
    await expect.poll(() => toldOwner.at(-1)).toMatchObject({ playback: { listeners: 2 } });
    visiting.provider.sendStateless(JSON.stringify({ type: "playbackControl", to: PLAYING }));
    // Answered, so what was sent before was heard.
    visiting.provider.sendStateless(JSON.stringify({ type: "clock", sent: 1 }));
    await expect.poll(() => toldGuest.at(-1)?.type).toBe("clock");
    expect(toldOwner.at(-1)).toMatchObject({ playback: { ...START, listeners: 2 } });
    reading.provider.destroy();
    await expect.poll(() => toldOwner.at(-1)).toMatchObject({ playback: { listeners: 1 } });
    visiting.provider.destroy();
    await expect.poll(() => toldOwner.at(-1)).toEqual(NONE);
  } finally {
    opened.provider.destroy();
    reading.provider.destroy();
  }
});
