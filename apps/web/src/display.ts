// Each member's own display options (docs/spec/views.md, sections 6 and 7): the parts shown and
// the zoom of a score, the same in the three views, and the parts the narrow Read view shows.
// They live in this browser only (localStorage), one entry per score. Whether a member chose the
// Read view is each tab's own (sessionStorage).
import { readStored, writeStored } from "./storage";

/** The zooms offered, 1 being the score's own size. */
export const SCALES: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2];

export interface DisplayOptions {
  /** Parts hidden by the member: any part not in here is shown, parts added later included. */
  hidden: string[];
  scale: number;
}

/** Where a score's options are stored; the measure suite stores them there before opening it (e2e/measure/editView.ts). */
export const displayKey = (scoreId: string) => `studio.display.${scoreId}`;
const narrowKey = (scoreId: string) => `studio.narrowPart.${scoreId}`;
const viewKey = (scoreId: string) => `studio.view.${scoreId}`;

export function loadDisplay(scoreId: string): DisplayOptions {
  const stored = readStored(displayKey(scoreId)) as Partial<Record<keyof DisplayOptions, unknown>> | null;
  const hidden = Array.isArray(stored?.hidden) ? stored.hidden.filter((id): id is string => typeof id === "string") : [];
  const scale = typeof stored?.scale === "number" && SCALES.includes(stored.scale) ? stored.scale : 1;
  return { hidden, scale };
}

export function saveDisplay(scoreId: string, options: DisplayOptions): void {
  writeStored(displayKey(scoreId), options);
}

/** The parts to show, in the score's order: all but the hidden ones, or all of them when that leaves none. */
export function shownParts(partIds: readonly string[], hidden: readonly string[]): string[] {
  const shown = partIds.filter((id) => !hidden.includes(id));
  return shown.length > 0 ? shown : [...partIds];
}

/** The parts to hide for these to be shown: the others of the score, and those hidden before that it does not have now (an undo may bring them back). */
export function hiddenBut(partIds: readonly string[], shown: readonly string[], hidden: readonly string[]): string[] {
  return [...hidden.filter((id) => !partIds.includes(id)), ...partIds.filter((id) => !shown.includes(id))];
}

/**
 * The parts the narrow Read view shows, in the score's order: those chosen last for this score, as
 * far as they are still there; else the first. One id alone is what a page of before stored.
 */
export function loadNarrowParts(scoreId: string, partIds: readonly string[]): string[] {
  const stored = readStored(narrowKey(scoreId));
  const chosen: unknown[] = Array.isArray(stored) ? stored : [stored];
  const shown = partIds.filter((id) => chosen.includes(id));
  return shown.length > 0 ? shown : partIds.slice(0, 1);
}

export function saveNarrowParts(scoreId: string, partIds: readonly string[]): void {
  writeStored(narrowKey(scoreId), partIds);
}

/** The member chose the Read view for this score in this tab (docs/spec/views.md, section 1): kept through a reload. */
export function loadViewing(scoreId: string): boolean {
  try {
    return sessionStorage.getItem(viewKey(scoreId)) === "read";
  } catch {
    return false;
  }
}

export function saveViewing(scoreId: string, viewing: boolean): void {
  try {
    if (viewing) sessionStorage.setItem(viewKey(scoreId), "read");
    else sessionStorage.removeItem(viewKey(scoreId));
  } catch {
    // Storage blocked or full: the choice holds for this page only.
  }
}
