// Where a cursor is on the drawn page, and which cursor is under a point: both read alphaTab's
// bounds lookup. Coordinates are those of alphaTab's drawing surface, in CSS pixels.
//
// What alphaTab gives: for every drawn bar of a staff a box whose top edge is the first staff
// line and whose height is the staff (BarBounds.visualBounds), and for every beat its box in x
// plus the x of its notes (BeatBounds.onNotesX). It gives no position for a line without a note,
// so the y of a string or staff position is computed from the top line and the line spacing of
// alphaTab's engraving settings.
import type * as alphaTab from "@coderline/alphatab";
import { barLength, type Cursor, type PartKind, placesIn, positionKey, positionOf, type Selection, selectionRange, staffAndVoiceOf, voiceKey } from "@studio/score-model";

import { type BeatTime, drawnVoiceKey, type Projection, timeOf, timesOf } from "./projection";
import type { Hit, HitOptions, NoteHead, Rect } from "./types";

type BoundsLookup = alphaTab.rendering.BoundsLookup;
type BarBounds = alphaTab.rendering.BarBounds;
type BeatBounds = alphaTab.rendering.BeatBounds;

/** What the geometry needs to know about a part. */
export interface PartShape {
  kind: PartKind;
  /** Fretted parts: how many strings. */
  strings: number;
}

/** Line spacings of the drawing, already multiplied by its scale. */
export interface StaffMetrics {
  /** Distance between two lines of a five-line staff. */
  staffSpace: number;
  /** Distance between two string lines of a tablature. */
  tabLineSpacing: number;
  /** Thickness of a staff line: the top edge of a bar's box is half of it below the first line's centre. */
  lineThickness: number;
}

/** Half the width of the cursor on a beat with nothing drawn (a rest in tablature) or inside a rest, per staff space. */
const MIN_HALF_WIDTH = 0.9;

/** Distance between two cursor lines of a part: a string for tablature, half a staff space otherwise. */
function lineStep(shape: PartShape, metrics: StaffMetrics): number {
  return shape.kind === "fretted" ? metrics.tabLineSpacing : metrics.staffSpace / 2;
}

/** The y offset of the centre of a cursor line from the top of its bar's box. Strings count from 1, staff positions from 0. */
function lineOffset(shape: PartShape, line: number, metrics: StaffMetrics): number {
  return (shape.kind === "fretted" ? line - 1 : line) * lineStep(shape, metrics) - metrics.lineThickness / 2;
}

/** Height of the cursor: a string for tablature, a staff space otherwise. */
function cursorHeight(shape: PartShape, metrics: StaffMetrics): number {
  return shape.kind === "fretted" ? metrics.tabLineSpacing : metrics.staffSpace;
}

function barBoundsOf(lookup: BoundsLookup, barIndex: number, track: number, staff: number): BarBounds | null {
  const masterBar = lookup.findMasterBarByIndex(barIndex);
  return masterBar?.bars.find((item) => item.bar.staff.track.index === track && item.bar.staff.index === staff) ?? null;
}

/** A stretch of the page in x. */
interface Span {
  left: number;
  right: number;
}

/** The box of the cursor on a drawn beat, in x: centred on its notes, at least as wide as a rest's. */
function beatSpan(beat: BeatBounds, metrics: StaffMetrics): Span {
  const half = Math.max(beat.visualBounds.w / 2, MIN_HALF_WIDTH * metrics.staffSpace);
  return { left: beat.onNotesX - half, right: beat.onNotesX + half };
}

/** A drawn beat and the time it stands for. */
interface DrawnBeat {
  beat: BeatBounds;
  time: BeatTime;
}

/** The beats of a voice as they are drawn, in order. */
interface DrawnVoice {
  beats: DrawnBeat[];
  /** Nothing is written in the voice, a second one: the beats are those of the first voice of the staff. */
  borrowed: boolean;
}

/** The beats a voice of a drawn bar is found by, but the grace chords, which are no place of the score. */
function voiceIn(projection: Projection, bar: BarBounds, voice: number): DrawnVoice {
  const { staff, index } = bar.bar;
  const found = timesOf(projection, staff.track.index, staff.index, index, voice);
  const drawn = new Map(bar.beats.filter((item) => item.beat.voice.index === found.voice).map((item) => [item.beat.index, item]));
  const beats = found.times.flatMap((time, beatIndex) => {
    const beat = drawn.get(beatIndex);
    return beat === undefined || time.grace ? [] : [{ beat, time }];
  });
  return { beats, borrowed: found.voice !== voice };
}

/** Where the time of a beat starts on the page: at its notes, though alphaTab draws one that lasts its whole bar in the middle of it. */
function startX({ realBounds, visualBounds, onNotesX }: BeatBounds): number {
  return realBounds.x + (onNotesX - visualBounds.x);
}

function rightOf(bar: BarBounds): number {
  return bar.visualBounds.x + bar.visualBounds.w;
}

/** The x of a time inside the beat at `index` of a voice, in proportion between it and the one after it, or the end of the bar. */
function xInside(bar: BarBounds, beats: readonly DrawnBeat[], index: number, at: number): number {
  const { beat, time } = beats[index] as DrawnBeat;
  const next = beats[index + 1];
  const start = startX(beat);
  const end = next === undefined ? rightOf(bar) : startX(next.beat);
  const length = (next === undefined ? time.end : next.time.at) - time.at;
  return length <= 0 ? start : start + ((end - start) * (at - time.at)) / length;
}

/**
 * The box of the cursor at a position of a voice, in x: that of the beat that starts there, or the
 * note that is still held. Inside a rest, or anywhere in a second voice with nothing written in it,
 * it stands where that time is between the beats drawn. After the last beat of a pickup bar, where
 * nothing is drawn, it is between that beat and the end of the bar.
 *
 * With `placing`, where a note placed there goes: at the start of a bar with nothing in it, whose
 * rest is drawn in the middle, past the bar's second beat.
 */
function spanAt(bar: BarBounds, { beats, borrowed }: DrawnVoice, at: number, metrics: StaffMetrics, placing = false): Span | null {
  const index = beats.filter(({ time }) => time.at <= at).length - 1;
  const held = beats[index];
  if (held === undefined) return null;
  const span = beatSpan(held.beat, metrics);
  const half = MIN_HALF_WIDTH * metrics.staffSpace;
  if (held.time.at === at) return placing && held.beat.beat.isFullBarRest ? { left: startX(held.beat) - half, right: startX(held.beat) + half } : span;
  if (at >= held.time.end && index === beats.length - 1) {
    const left = Math.min(span.right, rightOf(bar));
    const middle = (left + rightOf(bar)) / 2;
    const reach = Math.min(half, middle - left);
    return { left: middle - reach, right: middle + reach };
  }
  if (!held.beat.beat.isRest && !borrowed) return span;
  const x = xInside(bar, beats, index, at);
  return { left: x - half, right: x + half };
}

/** The drawn bar of the cursor's part, staff and bar, with the part's shape and the cursor's voice; null when it is not drawn. */
function drawnBarOf(lookup: BoundsLookup, projection: Projection, parts: ReadonlyMap<string, PartShape>, cursor: Cursor): { bar: BarBounds; shape: PartShape; voice: number } | null {
  const track = projection.partIndex.get(cursor.partId);
  const barIndex = projection.barIndex.get(cursor.barId);
  const shape = parts.get(cursor.partId);
  if (track === undefined || barIndex === undefined || shape === undefined) return null;
  const [staff, voice] = staffAndVoiceOf(cursor.voice);
  const bar = barBoundsOf(lookup, barIndex, track, staff);
  return bar === null ? null : { bar, shape, voice };
}

/**
 * The rectangle of a cursor, on its line: on the beat that starts at its position, or where its
 * time is among the beats drawn (`spanAt`). A second voice with nothing written in it, which draws
 * nothing, has the places of the first voice of its staff. Null when the bar or the part is not
 * drawn. With `placing`, where a note placed there goes.
 */
export function cursorRect(lookup: BoundsLookup, projection: Projection, parts: ReadonlyMap<string, PartShape>, cursor: Cursor, metrics: StaffMetrics, placing = false): Rect | null {
  const place = drawnBarOf(lookup, projection, parts, cursor);
  const at = positionOf(cursor.at);
  if (place === null || at === undefined) return null;
  const { bar, shape, voice } = place;
  const span = spanAt(bar, voiceIn(projection, bar, voice), at, metrics, placing);
  if (span === null) return null;
  const height = cursorHeight(shape, metrics);
  return { x: span.left, y: bar.visualBounds.y + lineOffset(shape, cursor.line, metrics) - height / 2, width: span.right - span.left, height };
}

/** The key of a note of the score as alphaTab has it: strings count from the highest there, from the lowest in alphaTab. */
export function noteKeyOf(note: alphaTab.model.Note, shape: PartShape): string {
  if (shape.kind === "fretted") return `s${shape.strings - note.string + 1}`;
  if (shape.kind === "percussion") return `p${note.percussionArticulation}`;
  return `n${note.octave * 12 + note.tone}`;
}

/**
 * The note heads of the beat that starts where the cursor is, where alphaTab reports it drew them
 * (fret numbers, in tablature), without those of its grace chord. Diagnostic: the measurements
 * compare them with `cursorRect`. None where no beat of the cursor's own voice starts, or when it is not drawn.
 */
export function noteHeads(lookup: BoundsLookup, projection: Projection, parts: ReadonlyMap<string, PartShape>, cursor: Cursor): NoteHead[] {
  const place = drawnBarOf(lookup, projection, parts, cursor);
  if (place === null) return [];
  const { beats, borrowed } = voiceIn(projection, place.bar, place.voice);
  const at = positionOf(cursor.at);
  const drawn = borrowed ? undefined : beats.find(({ time }) => time.at === at);
  return (drawn?.beat.notes ?? []).map(({ note, noteHeadBounds: box }) => ({ key: noteKeyOf(note, place.shape), rect: { x: box.x, y: box.y, width: box.w, height: box.h } }));
}

/** Bars drawn on one system, and the box over them. */
interface SystemBox {
  /** Bar indexes. */
  first: number;
  last: number;
  rect: Rect;
}

/**
 * One box for each system the bars from one index to another are on, from the first of them there
 * to the last, over the staves `covers` takes, from the topmost to the lowest, and as far above and
 * below them as the cursor on their outer lines (strings or staff lines) reaches.
 */
function systemBoxes(lookup: BoundsLookup, projection: Projection, parts: ReadonlyMap<string, PartShape>, from: number, to: number, metrics: StaffMetrics, covers: (bar: BarBounds) => boolean): SystemBox[] {
  const bySystem = new Map<unknown, { bars: number[]; boxes: Rect[] }>();
  for (let index = from; index <= to; index++) {
    const masterBar = lookup.findMasterBarByIndex(index);
    if (masterBar === null) continue;
    for (const item of masterBar.bars) {
      const shape = parts.get(projection.partIds[item.bar.staff.track.index] ?? "");
      if (shape === undefined || !covers(item)) continue;
      // Half the cursor's height (`cursorRect`) past the line's centre, which is half a line thinner than the box's edge.
      const margin = cursorHeight(shape, metrics) / 2 + metrics.lineThickness;
      const { x, y, w, h } = item.visualBounds;
      const system = bySystem.get(masterBar.staffSystemBounds) ?? { bars: [], boxes: [] };
      bySystem.set(masterBar.staffSystemBounds, system);
      system.bars.push(index);
      system.boxes.push({ x, y: y - margin, width: w, height: h + 2 * margin });
    }
  }
  return [...bySystem.values()].map(({ bars, boxes }) => {
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    return { first: Math.min(...bars), last: Math.max(...bars), rect: { x: left, y: top, width: right - left, height: bottom - top } };
  });
}

/**
 * Where a selection is drawn (docs/spec/commands.md, section 4): one box for each system it is on,
 * over every staff it covers that is drawn, whatever the parts between its ends. Whole bars are
 * covered from barline to barline; a range of beats from the first beat that starts in it to the
 * last, on any of its staves. None when its parts or bars are gone or not drawn.
 */
export function selectionRects(lookup: BoundsLookup, projection: Projection, parts: ReadonlyMap<string, PartShape>, selection: Selection, metrics: StaffMetrics): Rect[] {
  const range = selectionRange(projection.json, selection);
  const from = range && projection.barIndex.get(range.from.barId);
  const to = range && projection.barIndex.get(range.to.barId);
  if (range === null || typeof from !== "number" || typeof to !== "number") return [];
  const covered = new Set(range.staves.map(({ partId, staff }) => `${projection.partIndex.get(partId)}:${staff}`));
  const covers = ({ bar: { staff } }: BarBounds) => covered.has(`${staff.track.index}:${staff.index}`);
  const boxes = systemBoxes(lookup, projection, parts, from, to, metrics, covers);
  if (selection.kind === "bars") return boxes.map(({ rect }) => rect);

  const start = positionOf(range.from.at) ?? 0;
  const end = positionOf(range.to.at) ?? 0;
  /** The boxes of the beats that start in the range in one of its bars, on the staves drawn. */
  const spansIn = (index: number): Span[] => {
    const bars = (lookup.findMasterBarByIndex(index)?.bars ?? []).filter(covers);
    const voices = bars.flatMap((bar) => bar.bar.voices.map((voice) => ({ bar, voice: voiceIn(projection, bar, voice.index) }))).filter(({ voice }) => !voice.borrowed);
    const spans = voices.flatMap(({ voice }) => voice.beats.filter(({ time }) => (index > from || time.at >= start) && (index < to || time.at < end)).map(({ beat }) => beatSpan(beat, metrics)));
    // Nothing starts in it: at the end of a pickup bar.
    return spans.length > 0 ? spans : voices.slice(0, 1).flatMap(({ bar, voice }) => spanAt(bar, voice, index === from ? start : end, metrics) ?? []);
  };
  return boxes.map(({ first, last, rect }) => {
    const left = first === from ? Math.min(...spansIn(from).map((span) => span.left)) : rect.x;
    const right = last === to ? Math.max(...spansIn(to).map((span) => span.right)) : rect.x + rect.width;
    return { ...rect, x: left, width: right - left };
  });
}

/**
 * Where a structural command's bars are drawn (docs/spec/commands.md, section 6): one box for each
 * system they are on, from the first bar to the last there, over every part drawn, so that it
 * shows the command works on all of them. None when neither end is drawn.
 */
export function barRangeRects(lookup: BoundsLookup, projection: Projection, parts: ReadonlyMap<string, PartShape>, anchorBarId: string, focusBarId: string, metrics: StaffMetrics): Rect[] {
  const anchor = projection.barIndex.get(anchorBarId);
  const focus = projection.barIndex.get(focusBarId);
  if (anchor === undefined || focus === undefined) return [];
  return systemBoxes(lookup, projection, parts, Math.min(anchor, focus), Math.max(anchor, focus), metrics, () => true).map(({ rect }) => rect);
}

/**
 * Where playback is on the page, `offset` ticks into a bar (by index): the beat of the top staff
 * drawn that is played then, a rest too, as tall as the system the bar is on. At the start of a bar
 * it is the bar's first beat, though its grace chord sounds before it. Null when the bar is not drawn.
 */
export function playbackRect(lookup: BoundsLookup, barIndex: number, offset: number): Rect | null {
  const masterBar = lookup.findMasterBarByIndex(barIndex);
  if (masterBar === null) return null;
  // The bar's box spans its whole system in y, from the top of the system to its bottom.
  const system = masterBar.realBounds;
  // The beats of the first voice: the last of them started by then.
  let played: BeatBounds | undefined;
  for (const beat of masterBar.bars[0]?.beats ?? []) {
    if (beat.beat.voice.index !== 0) continue;
    // A chord before the beat that is played at the start of a bar has started in the bar before.
    if (beat.beat.playbackStart < 0) continue;
    if (played === undefined || beat.beat.playbackStart <= offset) played = beat;
  }
  const box = played?.realBounds ?? system;
  return { x: box.x, y: system.y, width: box.w, height: system.h };
}

/** alphaTab draws its mark on scores of more than this many bars ... */
const MARK_FREE_BARS = 10;
/** ... or when it draws more than this many tracks (`ScoreLayout._resolveShowAttribution`). */
const MARK_FREE_TRACKS = 2;
/** How wide the mark is at scale 1 (`AttributionGlyph`: about 68.3 px), rounded up. */
const MARK_WIDTH = 70;

/** How much of the score a drawing shows: all its bars, and the tracks drawn. */
export interface DrawnExtent {
  barCount: number;
  trackCount: number;
}

/**
 * The areas no overlay may cover (docs/adr/0003, docs/spec/views.md section 9): where alphaTab
 * draws its attribution mark, above the last bar of the first system, ending at its barline.
 * The mark has no element of its own, so the room above the right end of that bar's top staff is
 * reserved, from the top of the system down to the first staff line, as wide as the mark. None when alphaTab draws no mark: `barCount` bars in the score, `trackCount` tracks drawn.
 */
export function reservedRects(lookup: BoundsLookup, { barCount, trackCount }: DrawnExtent, scale: number): Rect[] {
  if (barCount <= MARK_FREE_BARS && trackCount <= MARK_FREE_TRACKS) return [];
  const system = lookup.staffSystems[0];
  const last = system?.bars.at(-1);
  if (system === undefined || last === undefined) return [];
  const right = last.realBounds.x + last.realBounds.w;
  const left = right - MARK_WIDTH * scale;
  const top = system.realBounds.y;
  const firstLine = Math.min(...last.bars.map((bar) => bar.visualBounds.y));
  return [{ x: left, y: top, width: right - left, height: Math.max(firstLine - top, 0) }];
}

function distanceToSpan(value: number, start: number, length: number): number {
  return value < start ? start - value : value > start + length ? value - (start + length) : 0;
}

/** The bar under a point, on the system it is on, as each staff has it, the staff nearest in y first; none outside any. */
function barsAtPoint(lookup: BoundsLookup, x: number, y: number): BarBounds[] {
  const systems = lookup.staffSystems.filter((system) => distanceToSpan(y, system.realBounds.y, system.realBounds.h) === 0);
  const masterBars = systems.flatMap((system) => system.bars).filter((masterBar) => distanceToSpan(x, masterBar.realBounds.x, masterBar.realBounds.w) === 0);
  const distance = ({ visualBounds }: BarBounds) => distanceToSpan(y, visualBounds.y, visualBounds.h);
  return masterBars.flatMap((masterBar) => masterBar.bars).sort((a, b) => distance(a) - distance(b));
}

function within({ x, y, w, h }: alphaTab.rendering.Bounds, atX: number, atY: number): boolean {
  return distanceToSpan(atX, x, w) === 0 && distanceToSpan(atY, y, h) === 0;
}

/** Whether a point is on a beat as it is drawn: over its glyphs in x, and in y on its staff, or up to its notes above or below that. */
function onGlyph(bar: BarBounds, beat: BeatBounds, x: number, y: number, margin: number): boolean {
  if (distanceToSpan(x, beat.visualBounds.x, beat.visualBounds.w) > 0) return false;
  const boxes = [bar.visualBounds, ...(beat.notes ?? []).map((note) => note.noteHeadBounds)];
  const top = Math.min(...boxes.map((box) => box.y)) - margin;
  const bottom = Math.max(...boxes.map((box) => box.y + box.h)) + margin;
  return distanceToSpan(y, top, bottom - top) === 0;
}

/** A place of a voice a point can be nearest to. */
interface Slot {
  at: number;
  x: number;
  voice: number;
}

/**
 * The places of a voice as the score has them (`placesIn`): where its beats start, and the end of
 * the last of a pickup bar, though not the rests drawn after it up to the longest voice of the bar.
 *
 * With `grid` (units) those rests too, and every so far inside any rest, but not one of a tuplet,
 * whose places are its own. In a second voice with nothing written in it, which is a rest all
 * through, so far inside the beats of the first voice as well. And the end of a pickup bar shorter
 * than its time signature, where it can be made longer.
 */
function slotsOf(projection: Projection, bar: BarBounds, voice: number, grid: number | undefined, metrics: StaffMetrics): Slot[] {
  const { staff, index: barIndex } = bar.bar;
  const barJson = projection.json.bars[barIndex];
  if (barJson === undefined) return [];
  const drawn = voiceIn(projection, bar, voice);
  const { beats, borrowed } = drawn;
  /** At the beat that starts there, or, at the end of a pickup bar, where the cursor is drawn. */
  const slotAt = (at: number): Slot[] => {
    const span = beats.some(({ time }) => time.at === at) ? undefined : spanAt(bar, drawn, at, metrics);
    const x = span ? (span.left + span.right) / 2 : beats.find(({ time }) => time.at === at)?.beat.onNotesX;
    return x === undefined ? [] : [{ at, x, voice }];
  };
  if (grid === undefined || grid <= 0) {
    const voices = projection.json.parts[staff.track.index]?.content[barJson.id] ?? {};
    return placesIn(voices, voiceKey(staff.index, voice), barJson).flatMap((place) => slotAt(positionOf(place) ?? 0));
  }
  const inBeats = beats.flatMap(({ beat, time }, index) => {
    if (time.tuplet || !(borrowed || beat.beat.isRest)) return [{ at: time.at, x: beat.onNotesX, voice }];
    const end = Math.min(time.end, beats[index + 1]?.time.at ?? time.end);
    const steps = Math.max(Math.ceil((end - time.at) / grid), 1);
    return Array.from({ length: steps }, (_, step) => ({ at: time.at + step * grid, x: xInside(bar, beats, index, time.at + step * grid), voice }));
  });
  const end = Math.max(0, ...beats.map(({ time }) => time.end));
  return barIndex === 0 && barJson.anacrusis && end < barLength(barJson.timeSig) ? [...inBeats, ...slotAt(end)] : inBeats;
}

/** A note head under a point. */
interface HeadHit {
  bar: BarBounds;
  voice: number;
  time: BeatTime;
  /** The middle of the head. */
  y: number;
}

/** The note heads of a drawn bar of a staff that a point is on, those of grace chords too. */
function headsAt(projection: Projection, bar: BarBounds, x: number, y: number): HeadHit[] {
  return bar.beats.flatMap(({ beat, notes }) => {
    const time = timeOf(projection, beat);
    if (time === undefined) return [];
    return (notes ?? []).filter(({ noteHeadBounds }) => within(noteHeadBounds, x, y)).map(({ noteHeadBounds: box }) => ({ bar, voice: beat.voice.index, time, y: box.y + box.h / 2 }));
  });
}

/**
 * What is under a point: in the bar there, the note whose head it is on, whichever staff that is of,
 * as one on ledger lines can be nearer to another staff than to its own; else the staff nearest in
 * y, its nearest place and line.
 *
 * `voice` prefers a voice: the place is one of its, unless the point is on a note of the other.
 * `grid`, for placing notes, makes places inside the rests too (`slotsOf`), and with it a note of
 * the other voice does not count: what is placed goes in the voice asked for.
 */
export function hitAt(lookup: BoundsLookup, projection: Projection, parts: ReadonlyMap<string, PartShape>, x: number, y: number, { voice, grid }: HitOptions, metrics: StaffMetrics): Hit | null {
  const bars = barsAtPoint(lookup, x, y);
  const heads = bars.flatMap((each) => headsAt(projection, each, x, y)).filter((each) => grid === undefined || voice === undefined || each.voice === voice);
  const head = heads.find((each) => each.voice === voice) ?? heads[0];
  const bar = head?.bar ?? bars[0];
  if (bar === undefined) return null;
  const { staff, index } = bar.bar;
  const partId = projection.partIds[staff.track.index];
  const barId = projection.barIds[index];
  const shape = partId === undefined ? undefined : parts.get(partId);
  if (partId === undefined || barId === undefined || shape === undefined) return null;

  const cursorOn = (voiceIndex: number, at: number, atY: number): Cursor => {
    // Just over the top line rounds to -0: the top line is 0 (`|| 0`), as the cursor's line is written.
    const position = Math.round((atY - bar.visualBounds.y + metrics.lineThickness / 2) / lineStep(shape, metrics)) || 0;
    const line = shape.kind === "fretted" ? Math.min(Math.max(position + 1, 1), Math.max(shape.strings, 1)) : position;
    return { partId, barId, voice: voiceKey(staff.index, voiceIndex), at: positionKey(at), line };
  };

  // The notes of a grace chord are not on a line of its beat that the cursor could be on: its beat is what is under the point.
  // A note being placed goes on the line of the point: a head reaches over the lines beside its own, where a second goes.
  if (head !== undefined) return { cursor: cursorOn(head.voice, head.time.at, grid === undefined ? head.y : y), onNote: !head.time.grace, empty: false };

  const written = bar.bar.voices.map((each) => each.index).filter((each) => each === 0 || projection.times.get(drawnVoiceKey(staff.track.index, staff.index, index, each))?.length);
  const slots = (voice === undefined ? written : [voice]).flatMap((each) => slotsOf(projection, bar, each, grid, metrics));
  let nearest: Slot | undefined;
  for (const slot of slots) if (nearest === undefined || Math.abs(slot.x - x) < Math.abs(nearest.x - x)) nearest = slot;
  if (nearest === undefined) return null;
  const margin = cursorHeight(shape, metrics) / 2;
  const onBeat = bar.beats.some((beat) => timeOf(projection, beat.beat) !== undefined && onGlyph(bar, beat, x, y, margin));
  return { cursor: cursorOn(nearest.voice, nearest.at, y), onNote: false, empty: !onBeat };
}
