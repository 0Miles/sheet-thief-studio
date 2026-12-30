// Playback positions and bars: which bar is played at a tick, and how long after the start. It reads the tick lookup alphaTab
// builds with the sound of a score, so that a bar played twice (a repeat) is found where it
// sounds, not where it is written. (The tick a bar starts at is alphaTab's `getMasterBarStart`.)
import type * as alphaTab from "@coderline/alphatab";

type MidiTickLookup = alphaTab.midi.MidiTickLookup;
type MasterBarTickLookup = alphaTab.midi.MasterBarTickLookup;

/** A bar of the score by its index, and how many ticks into it. */
export interface TickInBar {
  index: number;
  offset: number;
}

/** The bar played at a tick: the last one started by then (past the end, the last bar). Null for a score with no bars. */
export function barAtTick(lookup: MidiTickLookup, tick: number): TickInBar | null {
  const bars = lookup.masterBars;
  // The played bars are sorted by time: the last one starting at or before the tick.
  let low = 0;
  let high = bars.length - 1;
  if (high < 0) return null;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((bars[middle] as MasterBarTickLookup).start <= tick) low = middle;
    else high = middle - 1;
  }
  const played = bars[low] as MasterBarTickLookup;
  return { index: played.masterBar.index, offset: Math.max(tick - played.start, 0) };
}

/** A place in the music: a bar by its index, which time it is played (0 the first), and how many ticks into it. */
export interface PlayedPlace {
  index: number;
  pass: number;
  offset: number;
}

/** The place played at a tick; null for a score with no bars. */
export function placeAtTick(lookup: MidiTickLookup, tick: number): PlayedPlace | null {
  const bars = lookup.masterBars;
  let played = -1;
  for (let at = 0; at < bars.length && (bars[at] as MasterBarTickLookup).start <= tick; at++) played = at;
  if (played < 0) played = bars.length > 0 ? 0 : -1;
  const lookupAt = bars[played];
  if (lookupAt === undefined) return null;
  const index = lookupAt.masterBar.index;
  const pass = bars.slice(0, played).filter((bar) => bar.masterBar.index === index).length;
  return { index, pass, offset: Math.max(tick - lookupAt.start, 0) };
}

/** The tempo playback takes from a tick on, in quarter notes a minute, and the time it gets there in, at that tempo. */
interface TempoFrom {
  tick: number;
  tempo: number;
  milliseconds: number;
}

const TICKS_IN_QUARTER = 960;
const lasting = (ticks: number, tempo: number): number => (ticks * 60_000) / (Math.max(tempo, 1) * TICKS_IN_QUARTER);

/** Every tempo of the bars as they are played, in order: at least one for a score with bars. */
function temposOf(lookup: MidiTickLookup): TempoFrom[] {
  const tempos: TempoFrom[] = [];
  for (const bar of lookup.masterBars) {
    for (const { tick, tempo } of bar.tempoChanges) {
      const last = tempos.at(-1);
      if (last?.tempo === tempo) continue;
      tempos.push({ tick, tempo, milliseconds: last ? last.milliseconds + lasting(tick - last.tick, last.tempo) : 0 });
    }
  }
  return tempos;
}

/** Tempos and end of a lookup, found once: it is asked for at every position playback reports. */
const timelines = new WeakMap<MidiTickLookup, { bars: number; tempos: TempoFrom[]; endTick: number }>();

function timelineOf(lookup: MidiTickLookup): { tempos: TempoFrom[]; endTick: number } | null {
  const last = lookup.masterBars.at(-1);
  if (last === undefined) return null;
  const known = timelines.get(lookup);
  if (known?.bars === lookup.masterBars.length) return known;
  const made = { bars: lookup.masterBars.length, tempos: temposOf(lookup), endTick: last.end };
  timelines.set(lookup, made);
  return made.tempos.length === 0 ? null : made;
}

/** The last tempo that has started, or the first one. */
function tempoWhere(tempos: TempoFrom[], started: (from: TempoFrom) => boolean): TempoFrom {
  let at = tempos.length - 1;
  while (at > 0 && !started(tempos[at] as TempoFrom)) at--;
  return tempos[at] as TempoFrom;
}

/**
 * How long playback takes from the start of the score to a tick, in milliseconds at the tempo of
 * the score (speed 1), no further than its end; null for a score with no bars.
 */
export function millisecondsAtTick(lookup: MidiTickLookup, tick: number): number | null {
  const timeline = timelineOf(lookup);
  if (timeline === null) return null;
  const within = Math.min(Math.max(tick, 0), timeline.endTick);
  const from = tempoWhere(timeline.tempos, (tempo) => tempo.tick <= within);
  return from.milliseconds + lasting(within - from.tick, from.tempo);
}

/** The tick playback is at so many milliseconds from the start, at the tempo of the score, no further than its end. */
export function tickAtMilliseconds(lookup: MidiTickLookup, milliseconds: number): number | null {
  const timeline = timelineOf(lookup);
  if (timeline === null) return null;
  const time = Math.max(milliseconds, 0);
  const from = tempoWhere(timeline.tempos, (tempo) => tempo.milliseconds <= time);
  return Math.min(from.tick + Math.round((time - from.milliseconds) / lasting(1, from.tempo)), timeline.endTick);
}

/**
 * The tick of a place in another lookup (of a score changed since): the same pass of the bar, or
 * its last one when it is played fewer times now; no further into it than it lasts. Null when the
 * bar is not played at all.
 */
export function tickAtPlace(lookup: MidiTickLookup, place: PlayedPlace): number | null {
  const passes = lookup.masterBars.filter((bar) => bar.masterBar.index === place.index);
  const played = passes[Math.min(place.pass, passes.length - 1)];
  if (played === undefined) return null;
  return played.start + Math.min(place.offset, Math.max(played.end - played.start - 1, 0));
}
