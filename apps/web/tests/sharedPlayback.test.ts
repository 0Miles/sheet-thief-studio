// Playing together (docs/spec/playback.md, section 8), without a sound: each tab's player is a
// stand-in that takes some time to sound where it was sent, plays a little fast or slow, and tells
// where it is a little late, as alphaTab's does; the server is one of the test's, its messages some time
// on their way. What is compared is where the players sound.
import type { CollabNotice, PlaybackMessage, SharedPlayback } from "@studio/contracts";
import { SHARED_PLAYBACK_LEAD_MS } from "@studio/contracts";
import type { PlayerPosition, PlayerState, PlayPlace } from "@studio/score-render";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { LOST_AFTER, type SharedPlayer, TOLERANCE, useSharedPlayback, WAITS_FOR_MEMBER } from "../src/sharedPlayback";

/** At 125 quarter notes a minute, two ticks to a millisecond; bars of 4/4, 100 of them. */
const TICKS_IN_MS = 2;
const BAR = 3840;
const BEAT = 960;
const BARS = 100;
const END = BAR * BARS;
let serverAhead = 1_000_000;

interface Device {
  /** Milliseconds from being told to play somewhere to sounding there. */
  latency: number;
  /** How fast its audio clock runs: 1 is right. */
  rate: number;
  /** How late a position is told, at least and at most. */
  told: [number, number];
  /** What the latency is every other time instead. */
  latencyThen?: number;
}

/** The score's bars, by id. */
let bars: string[];

/** Change the bars of the score: every player goes on in the music it is in, as the engine does. */
function edit(change: () => void): void {
  const places = tabs.map(({ player }) => player.placeAt(Math.round(player.sounding())));
  change();
  tabs.forEach(({ player }, index) => player.moved(places[index]!));
}

class StandInPlayer implements SharedPlayer {
  state: PlayerState = "paused";
  countIn = true;
  speed = 1;
  /** The bars this one knows, where a change of the score has not reached it yet. */
  own: string[] | null = null;
  /** Until when its new sound is being made: it tells no position then. */
  private soundIn = 0;
  private slowFrom = Infinity;
  /** Every time it was sent somewhere, playing. */
  jumps = 0;
  private from = { tick: 0, at: 0 };
  private states: ((state: PlayerState) => void)[] = [];
  private positions: ((position: PlayerPosition) => void)[] = [];
  private late = 0;
  private puts = 0;

  constructor(private readonly device: Device) {
    setInterval(() => {
      if (this.state !== "playing" || performance.now() < this.soundIn) return;
      const tick = this.sounding();
      const [least, most] = device.told;
      this.late = (this.late + 7) % (most - least + 1);
      setTimeout(() => this.positions.forEach((listener) => listener({ ...this.position, tick })), least + this.late);
    }, 20);
  }

  /** The tick heard now. */
  sounding(): number {
    if (this.state !== "playing") return this.from.tick;
    return this.tickAtTime(this.timeAt(this.from.tick) + Math.max(performance.now() - this.from.at, 0) * this.device.rate * this.speed);
  }

  get position(): PlayerPosition {
    return { tick: Math.round(this.sounding()), endTick: END, milliseconds: 0, endMilliseconds: 0 };
  }

  /** Half the tempo from this tick on, heard at once: on in the same music. */
  slower(from: number): void {
    const tick = this.sounding();
    this.slowFrom = from;
    this.from = { tick, at: performance.now() };
  }

  private get bars(): string[] {
    return this.own ?? bars;
  }

  /** It has other bars from now on, and their sound after a while: on in the same music then. */
  reload(own: string[] | null, takes: number): void {
    const place = this.placeAt(Math.round(this.sounding()));
    this.own = own;
    this.soundIn = performance.now() + takes;
    this.from = { tick: this.tickAt(place) ?? this.sounding(), at: this.soundIn };
  }

  private put(tick: number): void {
    this.puts += 1;
    const { latency, latencyThen = latency } = this.device;
    this.from = { tick, at: Math.max(performance.now(), this.soundIn) + (this.puts % 2 === 0 ? latency : latencyThen) };
  }

  /** The score changed: on in the same music, or in what took its place. */
  moved(place: PlayPlace): void {
    const tick = this.tickAt(place) ?? this.sounding();
    this.from = { tick, at: performance.now() };
  }

  become(state: PlayerState): void {
    this.state = state;
    this.states.forEach((listener) => listener(state));
  }
  play(): void {
    this.put(this.from.tick);
    this.become("playing");
  }
  /** Paused a moment later, and only then back at the start of the beat it was in, as alphaTab does it. */
  pause(): void {
    if (this.state !== "playing") return;
    const tick = this.sounding();
    this.state = "paused";
    this.put(tick);
    setTimeout(() => {
      this.put(tick - (tick % BEAT));
      this.become("paused");
    }, 5);
  }
  seek(tick: number): void {
    if (this.state === "playing") this.jumps += 1;
    this.put(tick);
  }
  setSpeed(speed: number): void {
    if (speed === this.speed) return;
    this.put(this.sounding());
    this.speed = speed;
  }
  setCountIn(on: boolean): void {
    this.countIn = on;
  }
  placeAt(tick: number): PlayPlace {
    const bar = Math.min(Math.floor(tick / BAR), this.bars.length - 1);
    return { barId: this.bars[bar]!, pass: 0, offset: tick - bar * BAR };
  }
  tickAt({ barId, offset }: PlayPlace): number | null {
    const bar = this.bars.indexOf(barId);
    return bar < 0 ? null : bar * BAR + offset;
  }
  timeAt(tick: number): number {
    const within = Math.min(tick, this.bars.length * BAR);
    return (within + Math.max(within - this.slowFrom, 0)) / TICKS_IN_MS;
  }
  tickAtTime(milliseconds: number): number {
    const ticks = milliseconds * TICKS_IN_MS;
    return Math.min(Math.round(ticks <= this.slowFrom ? ticks : this.slowFrom + (ticks - this.slowFrom) / 2), this.bars.length * BAR);
  }
  onState(listener: (state: PlayerState) => void) {
    this.states.push(listener);
    return () => {};
  }
  onPosition(listener: (position: PlayerPosition) => void) {
    this.positions.push(listener);
    return () => {};
  }
}

interface Tab {
  isMember: boolean;
  player: StandInPlayer;
  shared: ReturnType<typeof useSharedPlayback>;
}

let tabs: (Tab & { joined: boolean; delay: number })[];
let playback: SharedPlayback | null;
let sentToServer: PlaybackMessage[];

const serverNow = () => performance.now() + serverAhead;
const stamped = (playing: boolean) => serverNow() + (playing ? SHARED_PLAYBACK_LEAD_MS : 0);

/** As the server's `SharedPlaybacks`, which its own tests are for. */
function serve(from: Tab, message: PlaybackMessage): void {
  sentToServer.push(message);
  const tab = tabs.find((each) => each.shared === from.shared)!;
  const reply = (notice: CollabNotice, to = tab) => void setTimeout(() => to.shared.hear(notice), to.delay);
  if (message.type === "clock") {
    reply({ type: "clock", sent: message.sent, at: serverNow() });
    return;
  }
  if (message.type === "playbackJoin") {
    if (playback === null && (message.from === null || !from.isMember)) {
      reply({ type: "sharedPlayback", playback: null });
      return;
    }
    playback ??= { ...message.from!, at: stamped(message.from!.playing), listeners: 1 };
    tab.joined = true;
  } else if (message.type === "playbackLeave") tab.joined = false;
  else if (message.type === "playbackMoved") {
    if (message.of !== playback?.at) return;
    playback = { ...message.to, at: message.at, listeners: 1 };
  } else playback = { ...message.to, at: stamped(message.to.playing), listeners: 1 };
  const listeners = tabs.filter((each) => each.joined).length;
  playback = playback && listeners > 0 ? { ...playback, listeners } : null;
  for (const each of tabs) reply({ type: "sharedPlayback", playback }, each);
}

/** A tab whose messages take `delay` milliseconds each way. */
function tab(device: Partial<Device> = {}, { delay = 20, isMember = true } = {}): Tab {
  const player = new StandInPlayer({ latency: 150, rate: 1, told: [2, 10], ...device });
  const made: Tab = {
    isMember,
    player,
    shared: useSharedPlayback({
      send: (message) => void setTimeout(() => serve(made, message), delay),
      isMember,
      own: () => ({ speed: 1, countIn: true }),
    }),
  };
  made.shared.attach(player);
  made.shared.connect();
  tabs.push({ ...made, joined: false, delay });
  return made;
}

const wait = (milliseconds: number) => vi.advanceTimersByTimeAsync(milliseconds);
/** How far apart two tabs sound, in milliseconds. */
const apart = (a: Tab, b: Tab) => Math.abs(a.player.sounding() - b.player.sounding()) / TICKS_IN_MS / a.player.speed;

beforeEach(() => {
  vi.useFakeTimers();
  tabs = [];
  bars = Array.from({ length: BARS }, (_, index) => `bar${index}`);
  playback = null;
  sentToServer = [];
});
afterEach(() => {
  for (const { shared } of tabs) shared.destroy();
  vi.useRealTimers();
});

async function together(...all: Tab[]): Promise<void> {
  for (const { shared } of all) {
    shared.join();
    await wait(100);
  }
  await wait(1000);
}

test("two tabs that joined play in step, however long each takes to sound; both paused at the same tick", async () => {
  const [anna, ben] = [tab({ latency: 40 }), tab({ latency: 400 }, { delay: 80 })];
  await together(anna, ben);
  expect([anna.player.state, ben.player.state, anna.shared.playback.value?.listeners]).toEqual(["paused", "paused", 2]);
  // One's count-in would part them.
  expect([anna.player.countIn, ben.player.countIn]).toEqual([false, false]);
  anna.shared.toggle();
  await wait(8000);
  expect([anna.player.state, ben.player.state]).toEqual(["playing", "playing"]);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
  ben.shared.toggle();
  await wait(500);
  expect([anna.player.state, ben.player.state]).toEqual(["paused", "paused"]);
  expect(anna.player.position.tick).toBe(ben.player.position.tick);
  expect(anna.player.position.tick).toBeGreaterThan(5000 * TICKS_IN_MS);
  // The latency is known by now: in step from the start the second time.
  anna.shared.toggle();
  await wait(1500);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
});

test("one whose audio clock is slow is put right now and then, not all the time", async () => {
  const [anna, slow] = [tab(), tab({ rate: 1 - 1000e-6 })];
  await together(anna, slow);
  anna.shared.toggle();
  await wait(10_000);
  const jumps = slow.player.jumps;
  // 1000 ppm: 180 ms in three minutes, were it left alone.
  await wait(170_000);
  expect(apart(anna, slow)).toBeLessThan(TOLERANCE + 15);
  expect(slow.player.jumps - jumps).toBeGreaterThan(0);
  expect(slow.player.jumps - jumps).toBeLessThanOrEqual(9);
});

test("one who joins while the others play comes in where they are", async () => {
  const [anna, late] = [tab(), tab({ latency: 300 })];
  await together(anna);
  anna.shared.toggle();
  await wait(20_000);
  late.shared.join();
  await wait(6000);
  expect(late.player.state).toBe("playing");
  expect(apart(anna, late)).toBeLessThan(TOLERANCE);
});

test("a seek, a speed and a stop are everyone's; a member's own speed and count-in are theirs again once they leave", async () => {
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(3000);
  ben.shared.seek(40 * BAR);
  await wait(6000);
  expect(anna.player.sounding()).toBeGreaterThan(40 * BAR);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
  const before = anna.player.sounding();
  anna.shared.setSpeed(0.5);
  await wait(6000);
  expect([anna.player.speed, ben.player.speed]).toEqual([0.5, 0.5]);
  // On from where they were, no jump back: 0.7 s at the old speed, the rest at the new one.
  expect((anna.player.sounding() - before) / TICKS_IN_MS).toBeCloseTo(700 + 5300 * 0.5, -2);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
  ben.shared.leave();
  await wait(100);
  expect([ben.player.state, ben.player.speed, ben.player.countIn, anna.player.state]).toEqual(["paused", 1, true, "playing"]);
  anna.shared.stop();
  await wait(100);
  expect([anna.player.state, anna.player.position.tick, ben.player.position.tick > 0]).toEqual(["paused", 0, true]);
});

test("a guest plays along and controls nothing; when nobody plays together, they start nothing", async () => {
  const [anna, visitor] = [tab(), tab({}, { isMember: false })];
  visitor.shared.join();
  sentToServer = [];
  tabs[1]!.shared.hear({ type: "sharedPlayback", playback: null });
  expect(visitor.shared.joined.value).toBe(false);
  await together(anna, visitor);
  visitor.shared.toggle();
  visitor.shared.seek(BAR);
  await wait(100);
  expect(sentToServer.filter(({ type }) => type === "playbackControl")).toEqual([]);
  expect(visitor.shared.canControl.value).toBe(false);
  anna.shared.toggle();
  await wait(5000);
  expect(apart(anna, visitor)).toBeLessThan(TOLERANCE);
});

test("played to the end, everyone is back at the start; playing again starts there", async () => {
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.seek(END - BAR);
  await wait(100);
  anna.shared.toggle();
  // A bar lasts 1.92 s. At the end every player goes back to the start by itself.
  await wait(5000);
  for (const { player } of [anna, ben]) {
    player.become("paused");
    player.seek(0);
  }
  ben.shared.toggle();
  await wait(3000);
  expect([anna.player.state, ben.player.state]).toEqual(["playing", "playing"]);
  expect(anna.player.sounding()).toBeLessThan(2 * BAR);
});

test("a tab whose connection goes plays on, controls nothing, and joins again where everyone is", async () => {
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(5000);
  ben.shared.disconnect();
  expect([ben.shared.joined.value, ben.shared.canControl.value, ben.player.state]).toEqual([true, false, "playing"]);
  tabs[1]!.joined = false;
  anna.shared.seek(50 * BAR);
  await wait(2000);
  ben.shared.disconnect();
  ben.shared.connect();
  await wait(6000);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
  // Alone there and cut off: it starts the playback again from where it is.
  anna.shared.leave();
  await wait(100);
  ben.shared.disconnect();
  playback = null;
  const at = ben.player.sounding();
  ben.shared.connect();
  await wait(3000);
  expect(ben.player.state).toBe("playing");
  expect(ben.player.sounding()).toBeGreaterThan(at + 2000 * TICKS_IN_MS);
});

test("a tab whose sound comes in late joins the others then", async () => {
  const [anna, ben] = [tab(), tab()];
  ben.player.become("loading");
  await together(anna, ben);
  anna.shared.toggle();
  await wait(3000);
  expect(ben.player.state).toBe("loading");
  ben.player.become("paused");
  await wait(6000);
  expect(ben.player.state).toBe("playing");
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
});

test("one that never sounds where it is sent is put right less and less often", async () => {
  const [anna, unsteady] = [tab(), tab({ latency: 50, latencyThen: 350 })];
  await together(anna, unsteady);
  anna.shared.toggle();
  await wait(180_000);
  // Every two seconds it would be some 80 times.
  expect(unsteady.player.jumps).toBeLessThan(20);
});

test("a long time without a connection: no question waits for it, and the clock is right after it", async () => {
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(5000);
  ben.shared.disconnect();
  tabs[1]!.joined = false;
  sentToServer = [];
  await wait(60_000);
  // Anna's alone: two bursts of six in ten seconds at most, none of Ben's.
  const questions = sentToServer.length;
  expect(questions).toBeLessThanOrEqual(36);
  ben.shared.connect();
  await wait(100);
  expect(sentToServer.slice(questions).filter(({ type }) => type === "playbackJoin")).toHaveLength(1);
  await wait(5000);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
});

test("bars put in before the music that is played move nobody: one who joins later comes in there too", async () => {
  const [anna, ben, late] = [tab(), tab({ told: [3, 48] }, { delay: 35 }), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(20_000);
  const jumps = [anna.player.jumps, ben.player.jumps];
  const before = anna.player.placeAt(Math.round(anna.player.sounding()));
  edit(() => bars.splice(1, 0, "new1", "new2"));
  await wait(3000);
  expect(anna.player.tickAt(before)! + 3000 * TICKS_IN_MS).toBeCloseTo(anna.player.sounding(), -2);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
  expect([anna.player.jumps, ben.player.jumps]).toEqual(jumps);
  late.shared.join();
  await wait(6000);
  expect(apart(anna, late)).toBeLessThan(TOLERANCE);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
});

test("the bar playback started from is deleted: it goes on, and can be paused and moved", async () => {
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(10_000);
  edit(() => bars.splice(0, 1));
  await wait(3000);
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
  ben.shared.toggle();
  await wait(200);
  expect([anna.player.state, ben.player.state]).toEqual(["paused", "paused"]);
  expect(anna.player.position.tick).toBe(ben.player.position.tick);
  expect(anna.player.position.tick).toBeGreaterThan(4 * BAR);
  // Deleted while paused: a click still moves everyone.
  edit(() => bars.splice(0, 20));
  anna.shared.seek(3 * BAR);
  await wait(200);
  expect([anna.player.position.tick, ben.player.position.tick]).toEqual([3 * BAR, 3 * BAR]);
});

test("the server started anew: a guest there before any member plays on, and joins once one is back; none back, it leaves", async () => {
  const [anna, visitor] = [tab(), tab({}, { isMember: false })];
  await together(anna, visitor);
  anna.shared.toggle();
  await wait(10_000);
  const restart = () => {
    for (const each of tabs) {
      each.joined = false;
      each.shared.disconnect();
    }
    playback = null;
  };
  restart();
  visitor.shared.connect();
  await wait(2000);
  expect([visitor.shared.joined.value, visitor.player.state]).toEqual([true, "playing"]);
  anna.shared.connect();
  await wait(6000);
  expect(anna.shared.playback.value?.listeners).toBe(2);
  expect(apart(anna, visitor)).toBeLessThan(TOLERANCE);
  restart();
  visitor.shared.connect();
  await wait(WAITS_FOR_MEMBER + 1000);
  expect([visitor.shared.joined.value, visitor.player.state, visitor.shared.playback.value]).toEqual([false, "paused", null]);
});

test("a member who joins as the last of the others leaves starts it again, not put out by the news of its end", async () => {
  const [anna, ben] = [tab(), tab()];
  await together(anna);
  anna.shared.leave();
  await wait(10);
  ben.shared.join();
  await wait(500);
  expect(ben.shared.joined.value).toBe(true);
  expect(ben.shared.playback.value?.listeners).toBe(1);
});

test("left while there is no connection, nothing is offered that may be over", async () => {
  const anna = tab();
  await together(anna);
  anna.shared.disconnect();
  anna.shared.leave();
  expect(anna.shared.playback.value).toBeNull();
});

test("a pause before the server's time is known does not send everyone back to where they started", async () => {
  const [anna, ben] = [tab(), tab({}, { delay: 300 })];
  await together(anna);
  anna.shared.toggle();
  await wait(20_000);
  ben.shared.join();
  await wait(620);
  ben.shared.toggle();
  await wait(1000);
  expect(anna.player.state).toBe("playing");
});

test("this device's clock stood still while it slept: told that everyone plays, it starts once it knows the time again", async () => {
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  ben.shared.disconnect();
  tabs[1]!.joined = false;
  serverAhead += 600_000;
  playback = { ...playback!, playing: true, at: serverNow() };
  ben.shared.connect();
  await wait(1000);
  expect(ben.player.state).toBe("paused");
  // The answers of before have made room for new ones by then.
  await wait(30_000);
  expect(ben.player.state).toBe("playing");
  const played = (serverNow() - playback.at) * TICKS_IN_MS;
  expect(Math.abs(ben.player.sounding() - played) / TICKS_IN_MS).toBeLessThan(TOLERANCE);
});

/** The bar this tab hears. */
const barOf = ({ player }: { player: StandInPlayer }): string => player.placeAt(Math.round(player.sounding())).barId;

test("so many bars deleted before the music played that it would be over: it goes on, and pauses there", async () => {
  bars = bars.slice(0, 30);
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(48_000);
  edit(() => bars.splice(1, 10));
  await wait(1000);
  anna.shared.toggle();
  await wait(500);
  expect([anna.player.state, ben.player.state]).toEqual(["paused", "paused"]);
  expect(barOf(anna)).toBe("bar25");
  expect(barOf(ben)).toBe("bar25");
});

test.each([0, 20, 60])("a change of the score taken %i ms after a pause or a seek undoes neither", async (later) => {
  const [anna, ben] = [tab({}, { delay: 40 }), tab({}, { delay: 40 })];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(20_000);
  anna.shared.seek(60 * BAR);
  await wait(later);
  edit(() => bars.splice(1, 0, "new1"));
  await wait(3000);
  expect([barOf(anna), barOf(ben)]).toEqual(["bar61", "bar61"]);
  anna.shared.toggle();
  await wait(later);
  edit(() => bars.splice(1, 0, "new2"));
  await wait(3000);
  expect([anna.player.state, ben.player.state]).toEqual(["paused", "paused"]);
});

test.each([false, true])("sent to a bar one tab has not got yet, it comes along once it has; playing before: %s", async (playing) => {
  const [anna, slow] = [tab(), tab()];
  await together(anna, slow);
  if (playing) {
    anna.shared.toggle();
    await wait(10_000);
  }
  slow.player.own = [...bars];
  bars.splice(40, 0, "new");
  anna.shared.seek(40 * BAR);
  await wait(100);
  if (!playing) anna.shared.toggle();
  await wait(900);
  slow.player.reload(null, 200);
  await wait(5000);
  expect([anna.player.state, slow.player.state]).toEqual(["playing", "playing"]);
  expect(apart(anna, slow)).toBeLessThan(TOLERANCE);
});

test("the bar sought is deleted before it starts: after a while a member's tab says where to go on, for who joins later too", async () => {
  const [anna, ben, late] = [tab(), tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(5000);
  anna.shared.seek(40 * BAR);
  await wait(300);
  edit(() => bars.splice(40, 1));
  await wait(LOST_AFTER + 3000);
  late.shared.join();
  await wait(5000);
  expect(late.player.state).toBe("playing");
  expect(apart(anna, ben)).toBeLessThan(TOLERANCE);
  expect(apart(anna, late)).toBeLessThan(TOLERANCE);
});

test("played to the end, bars added there do not wake it: one press plays from the start", async () => {
  bars = bars.slice(0, 5);
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(10_600);
  // By itself, as every player does at the end.
  for (const { player } of [anna, ben]) {
    player.become("paused");
    player.seek(0);
  }
  await wait(1000);
  edit(() => bars.push("new1", "new2", "new3"));
  await wait(500);
  expect(anna.shared.playback.value?.playing).toBe(false);
  anna.shared.toggle();
  await wait(1500);
  expect([anna.player.state, ben.player.state]).toEqual(["playing", "playing"]);
  expect([barOf(anna), barOf(ben)]).toEqual(["bar0", "bar0"]);
});

test.each(["pause", "speed", "reconnect"])("bars put in, their sound still being made: %s, and it is in the same music", async (what) => {
  const [anna, ben] = [tab(), tab()];
  await together(anna, ben);
  anna.shared.toggle();
  await wait(20_000);
  expect(barOf(anna)).toBe("bar10");
  const now = [bars[0]!, "new1", "new2", "new3", ...bars.slice(1)];
  for (const { player } of [anna, ben]) player.reload(now, 400);
  // Before this tab would have looked by itself.
  await wait(1);
  if (what === "pause") anna.shared.toggle();
  else if (what === "speed") anna.shared.setSpeed(0.75);
  else {
    for (const each of tabs) {
      each.joined = false;
      each.shared.disconnect();
    }
    playback = null;
    for (const each of tabs) each.shared.connect();
  }
  await wait(1500);
  expect(["bar10", "bar11"]).toContain(barOf(anna));
  expect(["bar10", "bar11"]).toContain(barOf(ben));
});

test.each([0, 400, 800])("a tab whose new sound takes %i ms is put right once", async (takes) => {
  const [anna, slow] = [tab(), tab()];
  await together(anna, slow);
  anna.shared.toggle();
  await wait(20_000);
  const now = [bars[0]!, "new1", ...bars.slice(1)];
  anna.player.reload(now, 50);
  slow.player.reload(now, takes);
  await wait(4000);
  expect(slow.player.jumps).toBeLessThanOrEqual(1);
  expect(apart(anna, slow)).toBeLessThan(TOLERANCE);
});

test("the tempo of the bar that is played changed, one tab's new sound later than the other's: only that one is put right", async () => {
  const [anna, late] = [tab(), tab()];
  await together(anna, late);
  anna.shared.toggle();
  await wait(700 + 11.5 * 1920);
  const jumps = anna.player.jumps;
  anna.player.slower(11 * BAR);
  await wait(300);
  late.player.slower(11 * BAR);
  await wait(4000);
  expect(anna.player.jumps).toBe(jumps);
  expect(apart(anna, late)).toBeLessThan(TOLERANCE);
});

test("sent elsewhere while its new sound is being made, it does not take that wait for its latency", async () => {
  const [anna, slow] = [tab(), tab()];
  await together(anna, slow);
  anna.shared.toggle();
  await wait(10_000);
  slow.player.reload([...bars], 1200);
  await wait(50);
  anna.shared.seek(30 * BAR);
  await wait(8000);
  // There, and right after the wait: not sent too far next.
  expect(slow.player.jumps).toBeLessThanOrEqual(2);
  expect(apart(anna, slow)).toBeLessThan(TOLERANCE);
});
