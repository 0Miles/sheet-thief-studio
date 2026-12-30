// Following playback on the page (docs/spec/playback.md, sections 4 and 9), on a stand-in engine
// that tells the page what the real one does, in its order.
import type { PlayerPosition, PlayerState, Rect, ScoreEngine } from "@studio/score-render";
import { expect, test, vi } from "vitest";
import { ref } from "vue";

import { correctLatency } from "../src/calibration";
import { useScorePlayback } from "../src/scorePlayback";

/** A bar of 100 ticks is a system 400 pixels down the one before; the page shows 300 pixels. */
function open(reading: boolean) {
  let heardNow: (position: PlayerPosition) => void = () => {};
  let stateNow: (state: PlayerState) => void = () => {};
  let finishedNow = () => {};
  const at = (tick: number): PlayerPosition => ({ tick, endTick: 1000, milliseconds: 0, endMilliseconds: 0 });
  const player = {
    state: "paused" as PlayerState,
    heard: at(0),
    barAt: (tick: number) => ({ barId: "", index: Math.floor(tick / 100) }),
    play: () => tell("playing"),
    stop: () => {},
    setLatencyCorrection: vi.fn(),
    onState: (listener: typeof stateNow) => (stateNow = listener),
    onHeard: (listener: typeof heardNow) => (heardNow = listener),
    onFinished: (listener: typeof finishedNow) => (finishedNow = listener),
  };
  const boundsAtTick = (tick: number): Rect => ({ x: 0, y: Math.floor(tick / 100) * 400, width: 10, height: 50 });
  const scroller = { scrollTop: 0, clientHeight: 300, scrollHeight: 4000 };
  const playback = useScorePlayback({ scroller: ref(scroller as unknown as HTMLElement), reserved: () => [], startTick: () => null, reading: () => reading });
  function tell(state: PlayerState): void {
    player.state = state;
    stateNow(state);
  }
  playback.attach({ player, renderer: { boundsAtTick } } as unknown as ScoreEngine);
  playback.stopped.value = !reading;
  const hear = (tick: number) => heardNow((player.heard = at(tick)));
  return { player, playback, scroller, hear, tell, finish: () => finishedNow() };
}

test("what is heard is by the delay the member measured", () => {
  expect(open(true).player.setLatencyCorrection).toHaveBeenCalledWith(correctLatency);
});

test("the Read view goes back to the start with playback, at the end or stopped", () => {
  const { playback, scroller, hear, tell, finish } = open(true);
  playback.play();
  hear(550);
  expect(scroller.scrollTop).toBe(1960);
  finish();
  hear(0);
  tell("paused");
  expect(scroller.scrollTop).toBe(0);
  expect(playback.playingBar.value).toBe(1);
});

test.each([true, false])("paused in a system that is only given out yet, it is on the page; the Read view: %s", (reading) => {
  const { playback, scroller, hear, tell } = open(reading);
  playback.play();
  hear(90);
  expect(scroller.scrollTop).toBe(0);
  hear(110);
  tell("paused");
  expect([playback.playingBar.value, playback.playheadRect.value?.y, scroller.scrollTop]).toEqual([2, 400, 360]);
});

test("stopped in an edit view, the page stays where it is", () => {
  const { playback, scroller, hear, tell } = open(false);
  playback.play();
  hear(550);
  playback.stop();
  hear(0);
  tell("paused");
  expect([playback.playheadRect.value, scroller.scrollTop]).toEqual([null, 1960]);
});
