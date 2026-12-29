// The delay of the sound from a member's taps (docs/spec/playback.md, section 10).
import { describe, expect, test } from "vitest";

import { BEAT, delayBetween, tapOffset } from "../src/tapping";

/** Taps on 12 beats, each so long after its beat. */
const tapped = (...offsets: number[]) => Array.from({ length: 12 }, (_, beat) => beat * BEAT + offsets[beat % offsets.length]!);

describe("where in a beat the member taps", () => {
  test("the mean of the taps, whichever beat they are after", () => {
    expect(tapOffset(tapped(210, 230, 250))).toBeCloseTo(230);
    expect(tapOffset(tapped(210, 230, 250).map((tap) => tap - 5 * BEAT))).toBeCloseTo(230);
  });

  test("taps around the beat itself, some before and some after", () => {
    expect(tapOffset(tapped(-20, -40))).toBeCloseTo(BEAT - 30);
    expect(tapOffset(tapped(-30, 30))! % BEAT).toBeCloseTo(0);
  });

  test("a beat left out, and a few taps elsewhere, change nothing", () => {
    const taps = tapped(100);
    taps.splice(3, 1);
    taps[5]! += 350;
    taps[8]! -= 300;
    expect(tapOffset(taps)).toBeCloseTo(100);
  });

  test("taps on no beat tell nothing", () => {
    expect(tapOffset(tapped(0, 330, 660))).toBeNull();
    expect(tapOffset(Array.from({ length: 12 }, (_, at) => at * 730))).toBeNull();
    expect(tapOffset([])).toBeNull();
  });
});

describe("the delay between the two", () => {
  test.each([
    [20, 270, 250],
    // Tapped before the flash, after the click.
    [BEAT - 40, 160, 200],
    [BEAT - 40, 650, 690],
    // Heard as soon as seen, or sooner: no delay.
    [30, 30, 0],
    [30, 10, 0],
    [10, BEAT - 30, 0],
    // The flash waited for, the click gone along with.
    [180, 20, 0],
    [220, BEAT - 50, 0],
  ])("flashes tapped at %i, clicks at %i: %i ms", (flash, click, delay) => {
    expect(delayBetween(flash, click)).toBe(delay);
  });
});
