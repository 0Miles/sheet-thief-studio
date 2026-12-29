// The delay of the sound as the member measured it, kept in this browser (docs/spec/playback.md, section 10).
import { beforeEach, describe, expect, test, vi } from "vitest";

const KEY = "studio.calibration";

/** The module as a page that loads anew has it. */
async function load() {
  vi.resetModules();
  return import("../src/calibration");
}

beforeEach(() => localStorage.clear());

test("none: what the browser tells", async () => {
  const { calibration, correctLatency, delayNow, outdated } = await load();
  expect([calibration.value, correctLatency(0), correctLatency(48), delayNow(), outdated.value]).toEqual([null, 0, 48, 48, false]);
});

test("measured: applied at once, and after the page is loaded again", async () => {
  const first = await load();
  first.calibrate(250, 50);
  expect(first.correctLatency(50)).toBe(250);
  const again = await load();
  expect(again.calibration.value).toEqual({ delay: 250, reported: 50, on: true });
  expect(again.correctLatency(50)).toBe(250);
});

describe("what the browser tells changes", () => {
  test("a little: as much in the delay, never below none", async () => {
    const { calibrate, correctLatency, outdated } = await load();
    calibrate(250, 50);
    expect([correctLatency(60), correctLatency(130), outdated.value]).toEqual([260, 330, false]);
    calibrate(10, 60);
    expect(correctLatency(20)).toBe(0);
  });

  test("a lot: what the browser tells alone, and the member is told; back again, the calibration", async () => {
    const { calibrate, correctLatency, outdated } = await load();
    calibrate(380, 50);
    expect([correctLatency(316), outdated.value]).toEqual([316, true]);
    expect([correctLatency(50), outdated.value]).toEqual([380, false]);
  });

  test("measured anew for the other output: no longer in doubt", async () => {
    const { calibrate, correctLatency, outdated } = await load();
    calibrate(380, 50);
    correctLatency(316);
    calibrate(390, 316);
    expect([outdated.value, correctLatency(316)]).toEqual([false, 390]);
  });

  test.each([
    ["then", 0, 48],
    ["now", 48, 0],
  ])("nothing told %s: the delay as measured", async (_, then, now) => {
    const { calibrate, correctLatency, outdated } = await load();
    calibrate(250, then);
    expect([correctLatency(now), outdated.value]).toEqual([250, false]);
  });
});

test("the browser told nothing while measuring: what a player was told last is kept with it", async () => {
  const { calibrate, calibration, correctLatency, outdated } = await load();
  correctLatency(160);
  calibrate(300, 0);
  expect(calibration.value).toEqual({ delay: 300, reported: 160, on: true });
  expect([correctLatency(20), outdated.value]).toEqual([20, true]);
});

test("measured in another tab: applied here too, and not written over from here", async () => {
  const { applyCalibration, calibrate, calibration } = await load();
  calibrate(100, 50);
  const theirs = JSON.stringify({ delay: 300, reported: 50, on: true });
  localStorage.setItem(KEY, theirs);
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: theirs }));
  expect(calibration.value?.delay).toBe(300);
  applyCalibration(false);
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ delay: 300, reported: 50, on: false });
});

test("turned off, it is kept, and in doubt no more", async () => {
  const { applyCalibration, calibrate, calibration, correctLatency, outdated } = await load();
  calibrate(250, 50);
  applyCalibration(false);
  expect([correctLatency(50), correctLatency(300), outdated.value]).toEqual([50, 300, false]);
  expect((await load()).calibration.value).toEqual({ delay: 250, reported: 50, on: false });
  applyCalibration(true);
  expect([calibration.value?.on, correctLatency(50)]).toEqual([true, 250]);
});

test.each(["{not json", "3", "null", '{"delay":-5,"reported":0}', '{"delay":9000,"reported":0}', '{"delay":"250","reported":0}', '{"delay":250}'])("stored as %s: none", async (stored) => {
  localStorage.setItem(KEY, stored);
  expect((await load()).calibration.value).toBeNull();
});
