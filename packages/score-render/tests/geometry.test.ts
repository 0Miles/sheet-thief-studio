// Where the cursor is drawn and which areas no overlay may cover, read from a real alphaTab layout
// made without a browser (alphaTab lays out and draws SVG in Node).
import * as alphaTab from "@coderline/alphatab";
import { addPart, type BeatJSON, createScore, type Cursor, cursorAt, docToJson, DRUM_PIECES, extendSelection, insertBars, jsonToDoc, type NoteValue, placesOf, positionKey, type ScoreJSON, selectBars, type Selection, staffAndVoiceOf, toggleAnacrusis, UNITS } from "@studio/score-model";
import { expect, test } from "vitest";
import * as Y from "yjs";

import { barRangeRects, cursorRect, hitAt, noteHeads, type PartShape, playbackRect, reservedRects, selectionRects, type StaffMetrics } from "../src/geometry";
import { projectScore } from "../src/projection";
import type { HitOptions, Rect } from "../src/types";
import { write } from "./writing";

/** The part of alphaTab's layout that holds its attribution mark: not public, read here to check against. */
interface MarkedLayout {
  layout: {
    systems: {
      x: number;
      y: number;
      allStaves: { x: number; y: number; barRenderers: { x: number; y: number; attribution: { x: number; y: number; width: number; height: number } | null }[] }[];
    }[];
  };
}

/** Lay a score out as the edit view does (Page layout, 1200 px wide), showing the first `shown` parts. */
function layOut(score: ScoreJSON, shown = score.parts.length) {
  const settings = new alphaTab.Settings();
  settings.core.engine = "svg";
  settings.core.includeNoteBounds = true;
  settings.display.layoutMode = alphaTab.LayoutMode.Page;
  settings.notation.rhythmMode = alphaTab.TabRhythmMode.ShowWithBars;
  const projection = projectScore(score, settings);
  const renderer = new alphaTab.rendering.ScoreRenderer(settings);
  renderer.width = 1200;
  const tracks = score.parts.slice(0, shown).map((_, index) => index);
  renderer.renderScore(projection.score, tracks);
  const engraving = settings.display.resources.engravingSettings;
  const metrics: StaffMetrics = { staffSpace: engraving.oneStaffSpace, tabLineSpacing: engraving.tabLineSpacing, lineThickness: engraving.staffLineThickness };
  const parts = new Map<string, PartShape>(score.parts.map((part) => [part.id, { kind: part.kind, strings: part.tuning.length }]));
  const lookup = renderer.boundsLookup!;
  /** Where alphaTab put its mark, on the page; null when it drew none. */
  function mark(): Rect | null {
    for (const system of (renderer as unknown as MarkedLayout).layout.systems) {
      for (const staff of system.allStaves) {
        for (const bar of staff.barRenderers) {
          const glyph = bar.attribution;
          if (glyph === null) continue;
          return { x: system.x + staff.x + bar.x + glyph.x, y: system.y + staff.y + bar.y + glyph.y, width: glyph.width, height: glyph.height };
        }
      }
    }
    return null;
  }
  return {
    mark,
    rect: (cursor: Cursor, placing?: boolean) => cursorRect(lookup, projection, parts, cursor, metrics, placing),
    selected: (selection: Selection) => selectionRects(lookup, projection, parts, selection, metrics),
    structural: (anchorBarId: string, focusBarId: string) => barRangeRects(lookup, projection, parts, anchorBarId, focusBarId, metrics),
    reserved: () => reservedRects(lookup, { barCount: score.bars.length, trackCount: tracks.length }, settings.display.scale),
    played: (bar: number, offset: number) => playbackRect(lookup, bar, offset),
    heads: (cursor: Cursor) => noteHeads(lookup, projection, parts, cursor),
    hit: (x: number, y: number, options: HitOptions = {}) => hitAt(lookup, projection, parts, x, y, options, metrics),
    /** The bar drawn on a staff, by index, from its first line to its last. */
    staffBox: (bar: number, track = 0, staff = 0) => lookup.findMasterBarByIndex(bar)!.bars.find((item) => item.bar.staff.track.index === track && item.bar.staff.index === staff)!.visualBounds,
  };
}

function band(bars: number, parts: number) {
  const doc = new Y.Doc();
  createScore(doc, "Demo");
  const barIds = insertBars(doc, { after: null, count: bars });
  const partIds = Array.from({ length: parts }, (_, index) => addPart(doc, { name: `Guitar ${index + 1}`, kind: "fretted" }));
  return { doc, barIds, partIds };
}

const centreOf = (rect: Rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

function contains(outer: Rect, inner: Rect): boolean {
  return outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;
}

test.each([
  [12, 1, 1],
  [11, 2, 2],
  [10, 3, 3],
  [12, 3, 1],
])("with %i bars and %i parts, %i shown, the reserved area holds the mark the engine draws", (bars, parts, shown) => {
  const { doc } = band(bars, parts);
  const drawn = layOut(docToJson(doc), shown);
  const mark = drawn.mark();
  expect(mark).not.toBeNull();
  const reserved = drawn.reserved();
  expect(reserved).toHaveLength(1);
  expect(contains(reserved[0]!, mark!)).toBe(true);
});

test.each([
  [10, 1],
  [10, 2],
])("with %i bars and %i parts the engine draws no mark, and nothing is reserved", (bars, parts) => {
  const { doc } = band(bars, parts);
  const drawn = layOut(docToJson(doc));
  expect(drawn.mark()).toBeNull();
  expect(drawn.reserved()).toEqual([]);
});

/** A score of one guitar, its first bar with a quarter, nothing up to the last quarter of the bar, and a quarter there; its second empty. */
function withGap() {
  const { doc, barIds, partIds } = band(2, 1);
  const json = docToJson(doc);
  const quarter = (at: string): BeatJSON => ({ at, value: 4, dots: 0, notes: { s2: { fret: 5 } } });
  json.parts[0]!.content[barIds[0]!] = { "0:0": [quarter("0"), quarter("3/4")] };
  const at = (position: string, bar = 0): Cursor => ({ partId: partIds[0]!, barId: barIds[bar]!, voice: "0:0", at: position, line: 2 });
  return { json, at, drawn: layOut(json) };
}

test("inside a rest, one nobody wrote too, the cursor stands between the rest and what comes after it, in proportion to the time", () => {
  const { at, drawn } = withGap();
  // The rests from 1/4 to 3/4 are two quarters: a note could be written in the middle of either.
  const [first, inFirst, second, inSecond, last] = ["1/4", "3/8", "1/2", "9/16", "3/4"].map((position) => drawn.rect(at(position))!);
  const x = (rect: Rect | undefined) => centreOf(rect!).x;
  expect(x(inFirst)).toBeCloseTo((x(first) + x(second)) / 2, 3);
  expect(x(inSecond)).toBeCloseTo(x(second) + (x(last) - x(second)) / 4, 3);
  // On the line of the cursor, as on a beat.
  expect([inFirst!.y, inFirst!.height]).toEqual([first!.y, first!.height]);
  expect(inFirst!.width).toBeGreaterThan(0);
});

test("in a bar with nothing in it the cursor on its rest is on it, and the times after are spread from the start of the bar to its end", () => {
  const { at, drawn } = withGap();
  const bar = drawn.staffBox(1);
  const x = (position: string) => centreOf(drawn.rect(at(position, 1))!).x;
  // alphaTab draws a rest that lasts the bar in the middle of it.
  expect(x("0")).toBeGreaterThan(bar.x + bar.w * 0.35);
  const spread = ["1/4", "1/2", "3/4"].map(x);
  expect(spread[1]! - spread[0]!).toBeCloseTo(spread[2]! - spread[1]!, 3);
  // As far from the last quarter to the end of the bar as from one quarter to the next.
  expect(bar.x + bar.w - spread[2]!).toBeCloseTo(spread[2]! - spread[1]!, 3);
  expect(spread[0]!).toBeGreaterThan(bar.x);
  expect(spread[0]!).toBeLessThan(bar.x + bar.w * 0.4);
});

test("where a note placed in a bar with nothing in it goes, its places stand in the order of their times, a quarter as far from the first as from the next", () => {
  const { at, drawn } = withGap();
  const x = (position: string) => centreOf(drawn.rect(at(position, 1), true)!).x;
  const places = ["0", "1/4", "1/2", "3/4"].map(x);
  expect(places[1]! - places[0]!).toBeCloseTo(places[2]! - places[1]!, 3);
  expect(places[0]!).toBeGreaterThan(drawn.staffBox(1).x);
  expect(places[0]!).toBeLessThan(places[1]!);
  // The same line and size as the cursor's.
  const [placing, cursor] = [drawn.rect(at("0", 1), true)!, drawn.rect(at("0", 1))!];
  expect([placing.y, placing.height]).toEqual([cursor.y, cursor.height]);
  // On a beat, a rest of a part of the bar too, a note goes where the cursor is.
  for (const position of ["0", "1/4", "3/8", "3/4"]) expect(drawn.rect(at(position), true)).toEqual(drawn.rect(at(position)));
});

test("in the middle of a note the cursor is on the note: its beat is what sounds then", () => {
  const { at, drawn } = withGap();
  expect(drawn.rect(at("1/8"))).toEqual(drawn.rect(at("0")));
});

test("after the last beat of a pickup bar, where nothing is drawn and typing goes on, the cursor is between that beat and the barline", () => {
  const { doc, barIds, partIds } = band(2, 1);
  const cursor = write(doc, partIds[0]!, barIds[0]!, [[4, { s1: { fret: 3 } }]]);
  toggleAnacrusis(doc, cursor);
  const drawn = layOut(docToJson(doc));
  const last = drawn.rect(cursor)!;
  const after = drawn.rect({ ...cursor, at: "1/4" })!;
  const bar = drawn.staffBox(0);
  expect(after.width).toBeGreaterThan(0);
  expect(after.x).toBeGreaterThanOrEqual(last.x + last.width);
  expect(after.x + after.width).toBeLessThanOrEqual(bar.x + bar.w);
});

test("a cursor in a bar or a part not drawn, or at what is no position, has no place on the page", () => {
  const { doc, barIds, partIds } = band(2, 2);
  const drawn = layOut(docToJson(doc), 1);
  const cursor = cursorAt(doc, partIds[0]!, barIds[0]!, 1);
  expect(drawn.rect(cursor)).not.toBeNull();
  expect(drawn.rect({ ...cursor, barId: "gone" })).toBeNull();
  expect(drawn.rect({ ...cursor, partId: partIds[1]! })).toBeNull();
  expect(drawn.rect({ ...cursor, at: "soon" })).toBeNull();
});

test("at the start of every bar, playback is drawn where the cursor is in that empty bar, and as tall as its system", () => {
  const { doc, barIds, partIds } = band(12, 2);
  const drawn = layOut(docToJson(doc));
  const tops = new Set<number>();
  barIds.forEach((barId, index) => {
    const played = drawn.played(index, 0)!;
    expect(played, `bar ${index + 1}`).not.toBeNull();
    const first = drawn.rect(cursorAt(doc, partIds[0]!, barId, 1))!;
    const last = drawn.rect(cursorAt(doc, partIds[1]!, barId, 6))!;
    expect(played.x).toBeLessThanOrEqual(first.x);
    expect(played.x + played.width).toBeGreaterThanOrEqual(first.x + first.width);
    expect(played.y).toBeLessThanOrEqual(first.y);
    expect(played.y + played.height).toBeGreaterThanOrEqual(last.y + last.height);
    tops.add(played.y);
  });
  // Twelve bars do not fit on one system of 1200 px.
  expect(tops.size).toBeGreaterThan(1);
});

test("further into a bar, playback is drawn on the beat played then", () => {
  const { doc, barIds, partIds } = band(2, 1);
  const first = write(doc, partIds[0]!, barIds[0]!, [[2, { s1: { fret: 3 } }]]);
  const second = write(doc, partIds[0]!, barIds[0]!, [[2, { s1: { fret: 5 } }]]);
  const drawn = layOut(docToJson(doc));
  const centre = (rect: Rect) => rect.x + rect.width / 2;
  const inside = (rect: Rect, x: number) => rect.x <= x && x <= rect.x + rect.width;

  // A half note is 1920 ticks.
  expect(inside(drawn.played(0, 0)!, centre(drawn.rect(first)!))).toBe(true);
  expect(inside(drawn.played(0, 1919)!, centre(drawn.rect(first)!))).toBe(true);
  expect(inside(drawn.played(0, 1920)!, centre(drawn.rect(second)!))).toBe(true);
  expect(inside(drawn.played(0, 1920)!, centre(drawn.rect(first)!))).toBe(false);
});

test("a bar that is not drawn has no place for playback", () => {
  const { doc } = band(2, 1);
  expect(layOut(docToJson(doc)).played(2, 0)).toBeNull();
});

test("while a rest is played, playback is drawn on it; a grace chord has the beat before it until it sounds, and none before the start of its bar", () => {
  const { json, at } = withGap();
  const beats = json.parts[0]!.content[json.bars[0]!.id]!["0:0"]!;
  const grace = { type: "acciaccatura", notes: { s2: { fret: 3 } } } as const;
  beats[1]!.grace = grace;
  json.parts[0]!.content[json.bars[1]!.id] = { "0:0": [{ at: "0", value: 1, dots: 0, notes: { s2: { fret: 7 } }, grace }] };
  const drawn = layOut(json);
  const over = (bar: number, tick: number, cursor: Cursor) => {
    const { x, width } = drawn.played(bar, tick)!;
    const centre = centreOf(drawn.rect(cursor)!).x;
    return x <= centre && centre <= x + width;
  };
  expect(over(0, 960, at("1/4"))).toBe(true);
  expect(over(0, 2 * 960, at("1/2"))).toBe(true);
  expect(over(0, 3 * 960 - 121, at("1/2"))).toBe(true);
  // The chord sounds at the end of the rest, then its beat at its own time.
  expect(over(0, 3 * 960 - 120, at("1/2"))).toBe(false);
  expect(over(0, 3 * 960 - 120, at("3/4"))).toBe(false);
  expect(over(0, 3 * 960, at("3/4"))).toBe(true);
  expect(over(1, 0, at("0", 1))).toBe(true);
});

/** Two guitars of two bars, the first with four quarters in the first bar and the second with two halves. */
function twoGuitars() {
  const { doc, barIds, partIds } = band(2, 2);
  const quarters = [1, 2, 3, 4].map((fret) => write(doc, partIds[0]!, barIds[0]!, [[4, { s1: { fret } }]]));
  const halves = [5, 6].map((fret) => write(doc, partIds[1]!, barIds[0]!, [[2, { s1: { fret } }]]));
  return { doc, barIds, partIds, quarters, halves };
}

test("a beat range is drawn as one box around its beats, from the first to the last, over the whole staff of its part", () => {
  const { doc, barIds, partIds, quarters } = twoGuitars();
  const drawn = layOut(docToJson(doc));
  const boxes = drawn.selected(extendSelection(null, quarters[2]!, quarters[0]!, "beat"));
  expect(boxes).toHaveLength(1);
  const box = boxes[0]!;
  for (const line of [1, 6]) for (const beat of quarters.slice(0, 3)) expect(contains(box, drawn.rect({ ...beat, line })!), `line ${line}`).toBe(true);
  const fourth = drawn.rect(quarters[3]!)!;
  expect(box.x + box.width).toBeLessThanOrEqual(fourth.x);
  // Not over the staff of the other part: short of its first string.
  const below = drawn.rect(cursorAt(doc, partIds[1]!, barIds[0]!, 1))!;
  expect(box.y + box.height).toBeLessThan(below.y + below.height / 2);
});

test("a beat range over two parts is one box over the staves of both, around the beats of either that start in it", () => {
  const { doc, quarters, halves } = twoGuitars();
  const drawn = layOut(docToJson(doc));
  const boxes = drawn.selected(extendSelection(null, quarters[1]!, halves[1]!, "beat"));
  expect(boxes).toHaveLength(1);
  for (const beat of [quarters[1]!, quarters[2]!, quarters[3]!, halves[1]!]) for (const line of [1, 6]) expect(contains(boxes[0]!, drawn.rect({ ...beat, line })!)).toBe(true);
  // The first quarter, and the half that started with it, are before it.
  const first = drawn.rect(quarters[0]!)!;
  expect(boxes[0]!.x).toBeGreaterThanOrEqual(first.x + first.width);
});

test("a beat range over rests nobody wrote holds them, and one from system to system goes to the end of the first and from the start of the last", () => {
  const { doc, barIds, partIds } = band(12, 1);
  const from = write(doc, partIds[0]!, barIds[0]!, [[4, {}], [4, { s1: { fret: 1 } }]]);
  const drawn = layOut(docToJson(doc));
  const [inBar] = drawn.selected(extendSelection(null, from, { ...from, at: "1/2" }, "beat"));
  expect(contains(inBar!, drawn.rect({ ...from, at: "1/2" })!)).toBe(true);
  const before = drawn.rect({ ...from, at: "0" })!;
  expect(inBar!.x).toBeGreaterThanOrEqual(before.x + before.width);

  const last = cursorAt(doc, partIds[0]!, barIds[11]!, 1);
  const boxes = drawn.selected(extendSelection(null, last, from, "beat"));
  const whole = drawn.selected(extendSelection(null, last, from, "bar"));
  expect(boxes.length).toBeGreaterThan(1);
  expect(boxes).toHaveLength(whole.length);
  const right = (rect: Rect) => rect.x + rect.width;
  // From the first beat on the first system, and to the last beat on the last; whole systems between.
  expect(boxes[0]!.x).toBeGreaterThanOrEqual(before.x + before.width);
  expect(boxes.slice(0, -1).map(right)).toEqual(whole.slice(0, -1).map(right));
  expect(boxes.slice(1).map((box) => box.x)).toEqual(whole.slice(1).map((box) => box.x));
  expect(right(boxes.at(-1)!)).toBeLessThan(right(whole.at(-1)!));
  expect(contains(boxes.at(-1)!, drawn.rect(last)!)).toBe(true);
});

test("a bar range is drawn as one box for each system it is on, over its part only", () => {
  const { doc, barIds, partIds } = band(12, 2);
  const partId = partIds[1]!;
  const drawn = layOut(docToJson(doc));
  const boxes = drawn.selected(extendSelection(null, cursorAt(doc, partId, barIds[11]!), cursorAt(doc, partId, barIds[0]!), "bar"));
  // Twelve bars do not fit on one system of 1200 px.
  expect(boxes.length).toBeGreaterThan(1);
  for (const barId of barIds) {
    const inBar = [1, 6].map((line) => drawn.rect(cursorAt(doc, partId, barId, line))!);
    const holding = boxes.filter((box) => inBar.every((rect) => contains(box, rect)));
    expect(holding).toHaveLength(1);
    // Short of the last string of the part above.
    const above = drawn.rect(cursorAt(doc, partIds[0]!, barId, 6))!;
    expect(holding[0]!.y).toBeGreaterThan(above.y + above.height / 2);
  }
});

test("a bar range over several parts is one box for each system, over every staff between its ends that is drawn", () => {
  const { doc, barIds, partIds } = band(12, 3);
  const range = extendSelection(null, cursorAt(doc, partIds[2]!, barIds[0]!), cursorAt(doc, partIds[0]!, barIds[11]!), "bar");
  // All three parts drawn, then the first two only.
  for (const shown of [3, 2]) {
    const drawn = layOut(docToJson(doc), shown);
    const boxes = drawn.selected(range);
    expect(boxes).toHaveLength(drawn.structural(barIds[0]!, barIds[11]!).length);
    for (const barId of barIds) {
      const inBar = [drawn.rect(cursorAt(doc, partIds[0]!, barId, 1))!, drawn.rect(cursorAt(doc, partIds[shown - 1]!, barId, 6))!];
      expect(boxes.filter((box) => inBar.every((rect) => contains(box, rect)))).toHaveLength(1);
    }
  }
});

test("a selection of one staff of a piano is over that staff only, of both over both", () => {
  const { doc, barIds, piano } = staves();
  const drawn = layOut(docToJson(doc));
  const treble = cursorAt(doc, piano, barIds[0]!, 0);
  const bass: Cursor = { ...treble, voice: "1:0" };
  const holds = (selection: Selection) => {
    const boxes = drawn.selected(selection);
    expect(boxes).toHaveLength(1);
    return [treble, bass].map((cursor) => contains(boxes[0]!, drawn.rect({ ...cursor, line: 4 })!));
  };
  for (const step of ["beat", "bar"] as const) {
    expect(holds(extendSelection(null, treble, treble, step))).toEqual([true, false]);
    expect(holds(extendSelection(null, bass, bass, step))).toEqual([false, true]);
    expect(holds(extendSelection(null, bass, treble, step))).toEqual([true, true]);
  }
});

test("the bars of a structural command are drawn as one box for each system they are on, over every part drawn", () => {
  const { doc, barIds, partIds } = band(12, 3);
  const drawn = layOut(docToJson(doc), 2);
  const boxes = drawn.structural(barIds[11]!, barIds[0]!);
  expect(boxes.length).toBeGreaterThan(1);
  for (const barId of barIds) {
    // The first string of the first part and the last of the second, the last part drawn.
    const inBar = [drawn.rect(cursorAt(doc, partIds[0]!, barId, 1))!, drawn.rect(cursorAt(doc, partIds[1]!, barId, 6))!];
    expect(boxes.filter((box) => inBar.every((rect) => contains(box, rect)))).toHaveLength(1);
  }
  // One bar: one box, as wide as the bar.
  const [one] = drawn.structural(barIds[1]!, barIds[1]!);
  const inBar = drawn.rect(cursorAt(doc, partIds[0]!, barIds[1]!, 1))!;
  expect(contains(one!, inBar)).toBe(true);
  expect(one!.width).toBeLessThan(boxes[0]!.width);
  expect(drawn.structural("gone", barIds[0]!)).toEqual([]);
});

test("a selection whose part or bars are not drawn has no box", () => {
  const { doc, barIds, partIds } = band(2, 2);
  const drawn = layOut(docToJson(doc), 1);
  expect(drawn.selected(selectBars(cursorAt(doc, partIds[1]!, barIds[0]!)))).toEqual([]);
  const cursor = cursorAt(doc, partIds[0]!, barIds[0]!);
  const beats = extendSelection(null, cursor, cursor, "beat");
  expect(drawn.selected(beats)).toHaveLength(1);
  expect(drawn.selected({ ...beats, focusBarId: "gone" })).toEqual([]);
  expect(drawn.selected({ ...beats, anchorPartId: "gone" })).toEqual([]);
});

test("on a staff of five lines, the box of a selection holds the cursor on its top and bottom lines", () => {
  const doc = new Y.Doc();
  createScore(doc, "Demo");
  const barIds = insertBars(doc, { after: null, count: 2 });
  const partId = addPart(doc, { name: "Voice", kind: "pitched" });
  const drawn = layOut(docToJson(doc));
  const boxes = drawn.selected(extendSelection(null, cursorAt(doc, partId, barIds[0]!), cursorAt(doc, partId, barIds[1]!), "bar"));
  expect(boxes).toHaveLength(1);
  for (const barId of barIds) for (const line of [0, 8]) expect(contains(boxes[0]!, drawn.rect(cursorAt(doc, partId, barId, line))!), `line ${line}`).toBe(true);
});

test("the note heads of the cursor's beat are where alphaTab drew them, each under the cursor on its own string", () => {
  const { doc, barIds, partIds } = band(2, 1);
  const partId = partIds[0]!;
  const beat = write(doc, partId, barIds[0]!, [[4, { s2: { fret: 5 }, s5: { fret: 12 } }]]);
  const drawn = layOut(docToJson(doc));
  const heads = drawn.heads(beat);
  expect(heads.map((head) => head.key).sort()).toEqual(["s2", "s5"]);
  for (const { key, rect } of heads) {
    const cursor = drawn.rect({ ...beat, line: Number(key.slice(1)) })!;
    const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    expect(centre.x, key).toBeGreaterThanOrEqual(cursor.x);
    expect(centre.x, key).toBeLessThanOrEqual(cursor.x + cursor.width);
    expect(centre.y, key).toBeGreaterThanOrEqual(cursor.y);
    expect(centre.y, key).toBeLessThanOrEqual(cursor.y + cursor.height);
  }
});

test("the note heads of a drum beat and of a pitched beat carry the keys of the score", () => {
  const doc = new Y.Doc();
  createScore(doc, "Demo");
  const barIds = insertBars(doc, { after: null, count: 2 });
  const drums = addPart(doc, { name: "Drums", kind: "percussion" });
  const keys = addPart(doc, { name: "Keys", kind: "pitched" });
  const hit = write(doc, drums, barIds[0]!, [[4, { p38: {}, p36: {} }]]);
  const chord = write(doc, keys, barIds[0]!, [[4, { n61: { spell: "Db" }, n72: {} }]]);
  const drawn = layOut(docToJson(doc));
  expect(drawn.heads(hit).map((head) => head.key).sort()).toEqual(["p36", "p38"]);
  expect(drawn.heads(chord).map((head) => head.key).sort()).toEqual(["n61", "n72"]);
});

test("a rest, a place inside a beat, a beat not drawn and a part not drawn have no note heads; an empty second voice has not those of the first", () => {
  const { doc, barIds, partIds } = band(2, 2);
  const beat = write(doc, partIds[0]!, barIds[0]!, [[4, { s1: { fret: 3 } }]]);
  const hidden = write(doc, partIds[1]!, barIds[0]!, [[4, { s1: { fret: 3 } }]]);
  const drawn = layOut(docToJson(doc), 1);
  expect(drawn.heads(beat)).toHaveLength(1);
  expect(drawn.heads({ ...beat, at: "1/8" })).toEqual([]);
  expect(drawn.heads({ ...beat, at: "1/4" })).toEqual([]);
  expect(drawn.heads({ ...beat, voice: "0:1" })).toEqual([]);
  expect(drawn.heads(cursorAt(doc, partIds[0]!, barIds[1]!, 1))).toEqual([]);
  expect(drawn.heads({ ...beat, barId: "gone" })).toEqual([]);
  expect(drawn.heads(hidden)).toEqual([]);
});

test("the cursor on a beat with a grace chord is on the beat, not on the chord before it, whose heads are not the beat's", () => {
  const { json, at } = withGap();
  json.parts[0]!.content[json.bars[0]!.id]!["0:0"]![1]!.grace = { type: "acciaccatura", notes: { s1: { fret: 9 } } };
  const drawn = layOut(json);
  const heads = drawn.heads(at("3/4"));
  expect(heads.map(({ key }) => key)).toEqual(["s2"]);
  expect(Math.abs(centreOf(drawn.rect(at("3/4"))!).x - centreOf(heads[0]!.rect).x)).toBeLessThanOrEqual(1);
});

test("each of the 18 drum pieces is drawn on the line the table gives it, under the cursor on that line", () => {
  const doc = new Y.Doc();
  createScore(doc, "Kit");
  const pieces = Object.values(DRUM_PIECES);
  const [barId] = insertBars(doc, { after: null, count: 1, timeSig: { numerator: pieces.length, denominator: 4 } });
  const drums = addPart(doc, { name: "Drums", kind: "percussion" });
  const beats = pieces.map((piece) => ({ piece, beat: write(doc, drums, barId!, [[4, { [`p${piece.id}`]: {} }]]) }));
  const drawn = layOut(docToJson(doc));
  for (const { piece, beat } of beats) {
    const [head] = drawn.heads(beat);
    expect(head?.key, piece.name).toBe(`p${piece.id}`);
    const on = drawn.rect({ ...beat, line: piece.line })!;
    const centre = head!.rect.y + head!.rect.height / 2;
    expect(centre, piece.name).toBeGreaterThanOrEqual(on.y);
    expect(centre, piece.name).toBeLessThanOrEqual(on.y + on.height);
    // Not under the cursor a line away: the line is the piece's, not merely near it.
    for (const other of [piece.line - 1, piece.line + 1]) {
      const off = drawn.rect({ ...beat, line: other })!;
      expect(Math.abs(centre - (off.y + off.height / 2)), `${piece.name}, line ${other}`).toBeGreaterThan(Math.abs(centre - (on.y + on.height / 2)));
    }
  }
});

/**
 * A piano (a treble and a bass staff) with two voices on each, and a guitar written on a treble
 * clef an octave down; one bar of four quarters. Each note with the staff position it is drawn on,
 * worked out by hand from its clef (0 the top line, 8 the bottom one, a step a line or a space):
 * the treble staff's top line is F5, the bass staff's A3, that of the treble clef an octave down F4.
 * The same notes as `STAVES_VOICES` in apps/web/e2e/measure/scores.ts, which the browser
 * measurement (staves.spec.ts) uses: change both together.
 */
function staves() {
  const doc = new Y.Doc();
  createScore(doc, "Staves");
  const barIds = insertBars(doc, { after: null, count: 2 });
  const piano = addPart(doc, { name: "Piano", kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }] });
  const guitar = addPart(doc, { name: "Guitar", kind: "pitched", staves: [{ clef: "treble-8vb" }] });
  const voices: { partId: string; voice: string; value: NoteValue; notes: [pitch: number, position: number][] }[] = [
    // F5, C5, G5, D5.
    { partId: piano, voice: "0:0", value: 4, notes: [[77, 0], [72, 3], [79, -1], [74, 2]] },
    // E4, D4, F4, C4: under the first voice, never a second from it.
    { partId: piano, voice: "0:1", value: 4, notes: [[64, 8], [62, 9], [65, 7], [60, 10]] },
    // A3, F2, C4, E2.
    { partId: piano, voice: "1:0", value: 4, notes: [[57, 0], [41, 9], [60, -2], [40, 10]] },
    // C2, C3: halves.
    { partId: piano, voice: "1:1", value: 2, notes: [[36, 12], [48, 5]] },
    // E4, E3, B3, G3: drawn an octave over, E5, E4, B4, G4.
    { partId: guitar, voice: "0:0", value: 4, notes: [[64, 1], [52, 8], [59, 4], [55, 6]] },
  ];
  const beats = voices.flatMap(({ partId, voice, value, notes }) =>
    notes.map(([pitch, position]) => ({ cursor: write(doc, partId, barIds[0]!, [[value, { [`n${pitch}`]: {} }]], voice), pitch, position })),
  );
  return { doc, barIds, piano, guitar, beats };
}

test("on both staves of a piano and in the second voice of each, the cursor on a note's staff position is centred on its note head, to 1 px (#47)", () => {
  const { doc, beats } = staves();
  const drawn = layOut(docToJson(doc));
  for (const { cursor, pitch, position } of beats) {
    const name = `${cursor.voice} n${pitch}`;
    const heads = drawn.heads(cursor);
    expect(heads.map((head) => head.key), name).toEqual([`n${pitch}`]);
    const head = centreOf(heads[0]!.rect);
    const on = centreOf(drawn.rect({ ...cursor, line: position })!);
    expect(Math.abs(on.x - head.x), `${name}, x`).toBeLessThanOrEqual(1);
    expect(Math.abs(on.y - head.y), `${name}, y`).toBeLessThanOrEqual(1);
    // The position is the note's, not merely near it.
    for (const other of [position - 1, position + 1]) expect(Math.abs(centreOf(drawn.rect({ ...cursor, line: other })!).y - head.y), `${name}, line ${other}`).toBeGreaterThan(1);
  }
});

test("on a position of a staff with no note there, the cursor stands where a note on that line or space is drawn, on the second staff too (#47)", () => {
  const { doc, beats } = staves();
  const drawn = layOut(docToJson(doc));
  // Where the notes of each staff are drawn, by staff position.
  const drawnAt = new Map<string, number>();
  for (const { cursor, position } of beats) drawnAt.set(`${cursor.partId} ${cursor.voice[0]} ${position}`, centreOf(drawn.heads(cursor)[0]!.rect).y);
  let checked = 0;
  for (const { cursor, position: own } of beats) {
    for (const [key, y] of drawnAt) {
      const [partId, staff, position] = key.split(" ");
      if (partId !== cursor.partId || staff !== cursor.voice[0] || Number(position) === own) continue;
      expect(Math.abs(centreOf(drawn.rect({ ...cursor, line: Number(position) })!).y - y), `${cursor.voice} on ${position}`).toBeLessThanOrEqual(1);
      checked += 1;
    }
  }
  expect(checked).toBeGreaterThan(90);
});

test("an empty second voice has the places of the first voice of its staff, and an empty second staff is on its own (#47)", () => {
  const { doc, barIds, piano } = staves();
  const drawn = layOut(docToJson(doc));
  const at = (voice: string, position = "0", bar = 1): Cursor => ({ partId: piano, barId: barIds[bar]!, voice, at: position, line: 4 });
  for (const [voice, of] of [["0:1", "0:0"], ["1:1", "1:0"]] as const) {
    for (const position of ["0", "1/4", "5/8"]) expect(drawn.rect(at(voice, position)), `${voice} ${position}`).toEqual(drawn.rect(at(of, position)));
  }
  const upper = drawn.rect(at("0:0"))!;
  const lower = drawn.rect(at("1:0"))!;
  expect(Math.abs(lower.x - upper.x)).toBeLessThanOrEqual(1);
  expect(lower.y).toBeGreaterThan(upper.y + upper.height);
});

test("in an empty second voice, a time inside a note of the first is between that note and the next: the voice is a rest all through", () => {
  const { doc, barIds, partIds } = band(1, 1);
  const [first, second] = [3, 5].map((fret) => write(doc, partIds[0]!, barIds[0]!, [[2, { s1: { fret } }]]));
  const drawn = layOut(docToJson(doc));
  const x = (cursor: Cursor) => centreOf(drawn.rect(cursor)!).x;
  expect(x({ ...first!, voice: "0:1", at: "1/4" })).toBeCloseTo((x(first!) + x(second!)) / 2, 3);
  expect(x({ ...second!, voice: "0:1" })).toBe(x(second!));
});

test("a click on a note head puts the cursor on its beat, in its voice, on the note's position, on either staff (#47)", () => {
  const { doc, beats } = staves();
  const drawn = layOut(docToJson(doc));
  for (const { cursor, pitch, position } of beats) {
    const { x, y, width, height } = drawn.heads(cursor)[0]!.rect;
    // Its middle, and near its top and bottom, which are nearer the positions beside it.
    for (const part of [0.5, 0.1, 0.9]) expect(drawn.hit(x + width / 2, y + height * part), `${cursor.voice} n${pitch}`).toEqual({ cursor: { ...cursor, line: position }, onNote: true, empty: false });
  }
});

test("placing a note, a point on a head is on its beat but on the line nearest to the point, so that a second goes beside it", () => {
  const { doc, beats } = staves();
  const drawn = layOut(docToJson(doc));
  for (const { cursor, pitch, position } of beats) {
    const { x, y } = centreOf(drawn.heads(cursor)[0]!.rect);
    const step = drawn.rect(cursor)!.height / 2;
    const voice = staffAndVoiceOf(cursor.voice)[1] === 1 ? 1 : 0;
    // Just inside the head, above and below its middle.
    for (const by of [-0.9, 0, 0.9]) {
      const hit = drawn.hit(x, y + by * step, { voice, grid: UNITS / 4 });
      expect(hit, `${cursor.voice} n${pitch}, ${by}`).toEqual({ cursor: { ...cursor, line: position + Math.round(by) }, onNote: true, empty: false });
    }
  }
});

test("a click beside the notes is on the nearest beat and line: on the beat's glyph, or on nothing", () => {
  const { at, drawn } = withGap();
  const beat = drawn.rect(at("0"))!;
  const other = drawn.rect({ ...at("0"), line: 5 })!;
  // Another string of the same beat: no note there, but not off the beat.
  expect(drawn.hit(centreOf(other).x, centreOf(other).y)).toEqual({ cursor: { ...at("0"), line: 5 }, onNote: false, empty: false });
  // A rest nobody wrote is drawn, and hit, as any other.
  const rest = drawn.rect(at("1/2"))!;
  expect(drawn.hit(centreOf(rest).x, centreOf(rest).y)).toEqual({ cursor: at("1/2"), onNote: false, empty: false });
  // Between the two quarters' glyphs, nearer the first.
  const next = drawn.rect(at("1/4"))!;
  const between = beat.x + beat.width + (next.x - beat.x - beat.width) * 0.45;
  expect(drawn.hit(between, centreOf(beat).y)).toEqual({ cursor: at("0"), onNote: false, empty: true });
  // Over the staff: the first line, still on that beat's side, but on nothing.
  const staff = drawn.staffBox(0);
  expect(drawn.hit(centreOf(beat).x, staff.y - 15)).toEqual({ cursor: { ...at("0"), line: 1 }, onNote: false, empty: true });
  expect(drawn.hit(centreOf(beat).x, -50)).toBeNull();
});

test("in an empty bar only the rest is not empty: anywhere else a click is on the bar", () => {
  const { at, drawn } = withGap();
  const bar = drawn.staffBox(1);
  const rest = centreOf(drawn.rect(at("0", 1))!);
  expect(drawn.hit(rest.x, rest.y)).toEqual({ cursor: at("0", 1), onNote: false, empty: false });
  for (const x of [bar.x + 5, bar.x + bar.w - 5]) expect(drawn.hit(x, rest.y)).toEqual({ cursor: at("0", 1), onNote: false, empty: true });
});

test("a note under or over the staff is on its beat's glyph; the same distance off with no note there is empty", () => {
  const { doc, beats } = staves();
  const drawn = layOut(docToJson(doc));
  // C2, two ledger lines under the bass staff, and the empty place as far under the C3 after it.
  const [low, high] = beats.filter((beat) => beat.cursor.voice === "1:1");
  const head = centreOf(drawn.heads(low!.cursor)[0]!.rect);
  expect(drawn.hit(head.x, head.y)?.onNote).toBe(true);
  const beside = drawn.hit(centreOf(drawn.heads(high!.cursor)[0]!.rect).x, head.y)!;
  expect([beside.onNote, beside.empty, beside.cursor.line]).toEqual([false, true, 12]);
});

test("with a voice asked for, a click between notes is on that voice's beats; on a note of the other voice it is that note's, but not when placing one", () => {
  const { doc, beats } = staves();
  const drawn = layOut(docToJson(doc));
  const bass = beats.filter((beat) => beat.cursor.voice === "1:0");
  const halves = beats.filter((beat) => beat.cursor.voice === "1:1");
  // Under the staff at the second quarter: a quarter of the first voice, inside a half of the second.
  const second = centreOf(drawn.rect({ ...bass[1]!.cursor, line: 4 })!);
  expect(drawn.hit(second.x, second.y)!.cursor).toEqual({ ...bass[1]!.cursor, line: 4 });
  expect(drawn.hit(second.x, second.y, { voice: 0 })!.cursor).toEqual({ ...bass[1]!.cursor, line: 4 });
  const { voice, at } = drawn.hit(second.x, second.y, { voice: 1 })!.cursor;
  expect(voice).toBe("1:1");
  expect(halves.map((half) => half.cursor.at)).toContain(at);

  const head = centreOf(drawn.heads(bass[2]!.cursor)[0]!.rect);
  expect(drawn.hit(head.x, head.y, { voice: 1 })).toEqual({ cursor: { ...bass[2]!.cursor, line: bass[2]!.position }, onNote: true, empty: false });
  expect(drawn.hit(head.x, head.y, { voice: 1, grid: UNITS / 4 })).toEqual({ cursor: { ...halves[1]!.cursor, line: bass[2]!.position }, onNote: false, empty: false });
});

test("placing notes, a rest is divided by the length placed, from where it starts; the places are where the cursor is drawn", () => {
  const { at, drawn } = withGap();
  const places = (bar: number, grid: number) => {
    const { x, y, w, h } = drawn.staffBox(bar);
    const found = Array.from({ length: Math.floor(w) }, (_, step) => drawn.hit(x + step + 0.5, y + h / 2, { voice: 0, grid })!.cursor.at);
    return [...new Set(found)];
  };
  // The notes keep their own place; the rests between them, quarters, are divided.
  expect(places(0, UNITS / 4)).toEqual(["0", "1/4", "1/2", "3/4"]);
  expect(places(0, UNITS / 8)).toEqual(["0", "1/4", "3/8", "1/2", "5/8", "3/4"]);
  // Longer than the rest: where it starts.
  expect(places(0, UNITS)).toEqual(["0", "1/4", "1/2", "3/4"]);
  expect(places(1, UNITS / 4)).toEqual(["0", "1/4", "1/2", "3/4"]);
  expect(places(1, (UNITS / 8) * 3)).toEqual(["0", "3/8", "3/4"]);
  expect(places(1, UNITS)).toEqual(["0"]);
  // A click where the cursor is drawn inside a rest is on that time.
  for (const position of ["1/4", "1/2", "3/4"]) {
    const { x, y } = centreOf(drawn.rect(at(position, 1))!);
    expect(drawn.hit(x, y, { voice: 0, grid: UNITS / 4 })!.cursor).toEqual(at(position, 1));
  }
  // Without a length to place, only where something is drawn.
  const { x, y, w, h } = drawn.staffBox(1);
  expect(drawn.hit(x + w * 0.9, y + h / 2)!.cursor.at).toBe("0");
});

test("placing notes in a tuplet, its rests have their own places only, and in an empty second voice the notes of the first are divided", () => {
  const { json } = withGap();
  const barId = json.bars[0]!.id;
  const triplet = { actual: 3, normal: 2, start: "0", end: "1/2" };
  json.parts[0]!.content[barId] = { "0:0": [{ at: "0", value: 4, dots: 0, tuplet: triplet, notes: { s2: { fret: 5 } } }, { at: "1/6", value: 4, dots: 0, tuplet: triplet, notes: {} }, { at: "1/2", value: 2, dots: 0, notes: { s2: { fret: 7 } } }] };
  const drawn = layOut(json);
  const places = (voice: 0 | 1) => {
    const { x, y, w, h } = drawn.staffBox(0);
    const found = Array.from({ length: Math.floor(w) }, (_, step) => drawn.hit(x + step + 0.5, y + h, { voice, grid: UNITS / 16 })!.cursor);
    expect(new Set(found.map((cursor) => cursor.voice))).toEqual(new Set([`0:${voice}`]));
    return [...new Set(found.map((cursor) => cursor.at))];
  };
  expect(places(0)).toEqual(["0", "1/6", "1/3", "1/2"]);
  expect(places(1)).toEqual(["0", "1/6", "1/3", ...[8, 9, 10, 11, 12, 13, 14, 15].map((sixteenth) => positionKey((UNITS / 16) * sixteenth))]);
});

test("after the last beat of a pickup bar a click is on the place typing goes on at, so that notes placed there make the bar longer", () => {
  const { json, at } = withGap();
  json.bars[0]!.anacrusis = true;
  json.parts[0]!.content[json.bars[0]!.id] = { "0:0": [{ at: "0", value: 4, dots: 0, notes: { s2: { fret: 5 } } }] };
  const drawn = layOut(json);
  const { x, y } = centreOf(drawn.rect(at("1/4"))!);
  for (const options of [{}, { voice: 0 }, { voice: 0, grid: UNITS / 4 }] as const) expect(drawn.hit(x, y, options)).toEqual({ cursor: at("1/4"), onNote: false, empty: true });
  // In the second voice, with nothing in it, too: it has the places of the first.
  expect(drawn.hit(x, y, { voice: 1 })!.cursor).toEqual({ ...at("1/4"), voice: "0:1" });
  // The note is still what is under a point on it.
  const [head] = drawn.heads(at("0"));
  expect(drawn.hit(centreOf(head!.rect).x, centreOf(head!.rect).y, { voice: 0, grid: UNITS / 4 })).toEqual({ cursor: at("0"), onNote: true, empty: false });

  // As long as its time signature, there is no room after it.
  json.parts[0]!.content[json.bars[0]!.id] = { "0:0": [{ at: "0", value: 1, dots: 0, notes: { s2: { fret: 5 } } }] };
  const full = layOut(json);
  const box = full.staffBox(0);
  expect(full.hit(box.x + box.w - 2, y, { voice: 0, grid: UNITS / 4 })!.cursor.at).toBe("0");
});

test("anywhere in a pickup bar a click is on a place of the score, not on the rests drawn up to its longest voice; those are places to put notes", () => {
  const { doc, barIds, partIds } = band(2, 2);
  const score = docToJson(doc);
  score.bars[0]!.anacrusis = true;
  const note = (at: string, value: NoteValue): BeatJSON => ({ at, value, dots: 0, notes: { s2: { fret: 5 } } });
  score.parts[0]!.content[barIds[0]!] = { "0:0": [note("0", 8)] };
  score.parts[1]!.content[barIds[0]!] = { "0:0": [note("0", 4), note("1/4", 4), note("1/2", 8)] };
  const drawn = layOut(score);
  const placed = jsonToDoc(score);
  const across = (part: number, options: HitOptions) => {
    const { x, y, w, h } = drawn.staffBox(0, part);
    return [...new Set(Array.from({ length: Math.floor(w) }, (_, step) => drawn.hit(x + step + 0.5, y + h / 2, options)!.cursor.at))];
  };
  for (const part of [0, 1]) {
    for (const options of [{}, { voice: 0 }, { voice: 1 }] as const) {
      expect(across(part, options), `part ${part + 1}`).toEqual(placesOf(placed, { partId: partIds[part]!, barId: barIds[0]!, voice: "0:0" }));
    }
  }
  expect(across(0, {})).toEqual(["0", "1/8"]);
  expect(across(0, { voice: 0, grid: UNITS / 8 })).toEqual(["0", "1/8", "1/4", "3/8", "1/2", "5/8"]);
});

test.each(["percussion", "fretted"] as const)("a click on the head of a note on ledger lines is on that note, though another staff, or the %s part above, is nearer", (above) => {
  const nearer = new Set<string>();
  for (const voice of ["0:0", "1:0"]) {
    for (const pitch of [28, 36, 43, 48, 55, 57, 60, 65, 69, 76, 83, 84, 88, 93]) {
      const doc = new Y.Doc();
      createScore(doc, "Ledgers");
      const [barId] = insertBars(doc, { after: null, count: 1 });
      const first = addPart(doc, { name: "Above", kind: above });
      const piano = addPart(doc, { name: "Piano", kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }] });
      const cursor = write(doc, piano, barId!, [[4, { [`n${pitch}`]: {} }]], voice);
      const drawn = layOut(docToJson(doc));
      const { x, y } = centreOf(drawn.heads(cursor)[0]!.rect);
      const name = `${voice} n${pitch}`;
      for (const options of [{}, { voice: 0 }, { voice: 0, grid: UNITS / 4 }] as const) {
        const hit = drawn.hit(x, y, options)!;
        expect([hit.onNote, hit.empty], name).toEqual([true, false]);
        // On the line the head is drawn on.
        expect(hit.cursor, name).toEqual({ ...cursor, line: hit.cursor.line });
        expect(Math.abs(centreOf(drawn.rect(hit.cursor)!).y - y), name).toBeLessThanOrEqual(1);
      }
      // At the same height with no note there, it is the staff nearest that is hit.
      const beside = drawn.hit(x + 60, y)!.cursor;
      if (beside.partId === first) nearer.add(`${voice}, ${above}`);
      else if (beside.voice !== voice) nearer.add(`${voice}, ${beside.voice}`);
    }
  }
  // Heads nearer to another staff of the part, and to the other part, were among them.
  expect([...nearer].sort()).toEqual([`0:0, ${above}`, "0:0, 1:0", "1:0, 0:0"].sort());
});

test("a click on a grace chord is on the beat it comes before, not on a note of it", () => {
  const { json, at } = withGap();
  json.parts[0]!.content[json.bars[0]!.id]!["0:0"]![1]!.grace = { type: "acciaccatura", notes: { s4: { fret: 9 } } };
  const plain = layOut({ ...json, bars: json.bars.slice(0, 1) });
  const beat = plain.heads(at("3/4"))[0]!.rect.x;
  // The chord is drawn just before its beat: from the beat leftwards, the first place on something is the chord.
  const string4 = centreOf(plain.rect({ ...at("3/4"), line: 4 })!).y;
  const hits = Array.from({ length: 14 }, (_, step) => plain.hit(beat - 2 - step, string4)!).filter((hit) => !hit.empty);
  expect(hits.length).toBeGreaterThan(3);
  for (const hit of hits) expect(hit).toEqual({ cursor: { ...at("3/4"), line: 4 }, onNote: false, empty: false });
});
