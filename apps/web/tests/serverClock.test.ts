// The server's time as a tab knows it (docs/spec/playback.md, section 8).
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createServerClock } from "../src/serverClock";

/** The server's clock is so far ahead of this tab's. */
const AHEAD = 5_000_000;
let asked: number[];
let ready: number;
const clockOf = () => createServerClock((sent) => asked.push(sent), () => (ready += 1));

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  ready = 0;
});
afterEach(() => void vi.useRealTimers());

/** The last question answered, `there` milliseconds on its way to the server and `back` on the way here. */
async function answer(clock: ReturnType<typeof clockOf>, there: number, back: number): Promise<void> {
  const sent = asked.at(-1)!;
  await vi.advanceTimersByTimeAsync(there);
  const at = performance.now() + AHEAD;
  await vi.advanceTimersByTimeAsync(back);
  clock.answered({ sent, at });
}

test("the answer that came fastest is believed; no time is told before three", async () => {
  const clock = clockOf();
  clock.start();
  await answer(clock, 10, 70);
  await vi.advanceTimersByTimeAsync(20);
  await answer(clock, 6, 4);
  expect([clock.now(), ready]).toEqual([null, 0]);
  await vi.advanceTimersByTimeAsync(90);
  await answer(clock, 50, 10);
  expect(ready).toBe(1);
  // 6 ms there and 4 back, taken as 5 each: 1 ms off, not the 30 of the slow one.
  expect(clock.now()! - performance.now() - AHEAD).toBeCloseTo(1, 5);
  clock.stop();
  expect(clock.now()).toBeNull();
});

test("it is asked six times in a row, then again after ten seconds, until it stops", async () => {
  const clock = clockOf();
  clock.start();
  await vi.advanceTimersByTimeAsync(5000);
  expect(asked).toHaveLength(6);
  await vi.advanceTimersByTimeAsync(6000);
  expect(asked).toHaveLength(12);
  clock.stop();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(asked).toHaveLength(12);
});

test("an answer to a question of before the last start is not believed", async () => {
  const clock = clockOf();
  clock.start();
  const old = asked[0]!;
  await vi.advanceTimersByTimeAsync(50);
  clock.start();
  for (let each = 0; each < 5; each++) clock.answered({ sent: old, at: 0 });
  expect([clock.now(), ready]).toEqual([null, 0]);
  clock.stop();
});
