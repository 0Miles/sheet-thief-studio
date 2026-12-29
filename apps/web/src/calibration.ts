// How long the sound takes to be heard on this device, as the member measured it
// (docs/spec/playback.md, section 10): browsers leave out Bluetooth on some systems. One for the
// whole browser, as no page is told which output plays (only with the permission of the
// microphone), kept in localStorage; every score played from then on is drawn by it.
import { computed, readonly, ref, shallowRef } from "vue";

import { readStored, writeStored } from "./storage";

export interface Calibration {
  /** From what alphaTab tells the position of to the member's ears, in milliseconds. */
  delay: number;
  /** What of it the browser told then; 0 when it told nothing. */
  reported: number;
  /** Turned off, it is kept: for who goes between headphones and loudspeakers. */
  on: boolean;
}

export const CALIBRATION_KEY = "studio.calibration";
/** The longest delay that can be measured or chosen, in milliseconds. */
export const DELAY_MOST = 700;
/** The browser tells of another output, or of the same one in another way, when what it tells is further than this from then. */
export const REPORTED_CHANGED = 80;

/** The calibration as stored; null when there is none, or it cannot be read. */
export function loadCalibration(): Calibration | null {
  const stored = readStored(CALIBRATION_KEY);
  if (typeof stored !== "object" || stored === null) return null;
  const { delay, reported, on } = stored as Record<string, unknown>;
  if (typeof delay !== "number" || !(delay >= 0 && delay <= DELAY_MOST)) return null;
  if (typeof reported !== "number" || !(reported >= 0 && reported < Infinity)) return null;
  return { delay, reported, on: on !== false };
}

/** Whether what the browser tells now is still what it told then; with nothing to compare, it is taken to be. */
export function stillHolds({ reported: then }: Calibration, now: number): boolean {
  return then === 0 || now === 0 || Math.abs(now - then) <= REPORTED_CHANGED;
}

/**
 * How long the sound takes, where the browser tells `reported`. Once that has changed a lot, the
 * calibration is of something else, and what the browser tells is all there is to go by.
 */
export function delayBy(calibration: Calibration | null, reported: number): number {
  if (calibration === null || !calibration.on || !stillHolds(calibration, reported)) return reported;
  // What the browser told nothing of is in the delay already.
  if (calibration.reported === 0 || reported === 0) return calibration.delay;
  return Math.max(calibration.delay + reported - calibration.reported, 0);
}

const current = shallowRef(loadCalibration());
// Measured, or turned on or off, in another tab: here too. The key is null when all was cleared.
window.addEventListener("storage", ({ key }) => {
  if (key === CALIBRATION_KEY || key === null) current.value = loadCalibration();
});
/** What the browser told a player last; 0 while it told nothing. */
const reportedNow = ref(0);

/** The calibration in use, or turned off; null for none. */
export const calibration = readonly(current);
/** It is on, but not applied: the browser tells of another delay than it did then. */
export const outdated = computed(() => current.value !== null && current.value.on && !stillHolds(current.value, reportedNow.value));

/** How long the sound is taken to take now; 0 with nothing told. */
export const delayNow = (): number => delayBy(current.value, reportedNow.value);

/** What a player is to take for the delay (`ScorePlayer.setLatencyCorrection`). */
export function correctLatency(reported: number): number {
  reportedNow.value = reported;
  return delayBy(current.value, reported);
}

function keep(next: Calibration): void {
  current.value = next;
  writeStored(CALIBRATION_KEY, next);
}

/**
 * The member measured the delay, while the browser told `reported`: applied from now on. With 0,
 * nothing told yet, what a player was told last is taken: with none at all, no change of the output would be seen.
 */
export function calibrate(delay: number, reported: number): void {
  // What a player was told of the output before is not to put this one in doubt.
  if (reported > 0) reportedNow.value = reported;
  keep({ delay, reported: reportedNow.value, on: true });
}

/** Whether the delay can be measured here: some browsers cannot play. */
export const canCalibrate = (): boolean => typeof AudioContext !== "undefined";

export function applyCalibration(on: boolean): void {
  if (current.value !== null) keep({ ...current.value, on });
}
