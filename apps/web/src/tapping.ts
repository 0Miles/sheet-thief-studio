// What a member's taps on a steady beat tell (docs/spec/playback.md, section 10): tapped once to a
// flash and once to a click, the difference is how much later the click is heard than the flash is
// seen. How early or late the member taps, and how long a press takes to arrive, are in both.
import { DELAY_MOST } from "./calibration";

/**
 * From one beat to the next, in milliseconds: longer than any delay, or it could not be told which
 * beat was tapped, by as much as the click may be tapped sooner than the flash. Who waits for the
 * flash and goes along with the click does so by up to some 200 ms, with a sound heard at once.
 */
export const BEAT = 1000;
/** Taps not counted: finding the beat, and headphones that sleep through the first clicks. */
export const TAPS_FIRST = 4;
/** Taps in all, those not counted too. */
export const TAPS = 16;
/** A press sooner than this after another is the same tap. */
export const TAP_AGAIN = 200;
/** Taps this near one of them, before or after it, are of the same beat, felt the same way. */
const STEADY = 120;
/** How much sooner than the flash the click may be tapped. */
const SOONEST = DELAY_MOST - BEAT;

/** Into the beat from `from` on. */
const within = (time: number, from: number): number => ((((time - from) % BEAT) + BEAT) % BEAT) + from;

/**
 * How long after the beat the member taps, somewhere in a beat; null when the taps are not steady.
 * The taps are times after any beat. Taps far from the others, on another beat or none, do not count.
 */
export function tapOffset(taps: readonly number[]): number | null {
  const offsets = taps.map((tap) => within(tap, 0));
  let best: number[] = [];
  for (const center of offsets) {
    const near = offsets.map((offset) => within(offset - center, -BEAT / 2)).filter((off) => Math.abs(off) <= STEADY);
    // Of as many, those nearer to the middle one.
    if (near.length > best.length || (near.length === best.length && spread(near) < spread(best))) best = near.map((off) => off + center);
  }
  if (best.length < Math.ceil((taps.length * 2) / 3) || best.length === 0) return null;
  return within(best.reduce((sum, offset) => sum + offset, 0) / best.length, 0);
}

const spread = (offsets: readonly number[]): number => {
  const mean = offsets.reduce((sum, offset) => sum + offset, 0) / offsets.length;
  return offsets.reduce((sum, offset) => sum + Math.abs(offset - mean), 0);
};

/** How much later the click is heard than the flash is seen, by the offsets of the taps to each. */
export function delayBetween(flash: number, click: number): number {
  return Math.max(Math.round(within(click - flash, SOONEST)), 0);
}
