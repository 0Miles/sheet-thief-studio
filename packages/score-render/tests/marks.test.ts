// Which mark is drawn where (docs/spec/views.md, 2.2), with the real alphaTab, laid out and
// painted without a browser. What src/ink.ts reads of its layout is not in its types: every kind
// of mark is found here, so that an alphaTab that has it otherwise fails. The ink goes through what a
// worker's messages go through, on its way to the page.
import * as alphaTab from "@coderline/alphatab";
import { type BeatJSON, type Mark, type MarkKind, type NoteJSON, type PartKind, readMarks, sameMark, SCHEMA_VERSION, type ScoreJSON, voiceKeys } from "@studio/score-model";
import { expect, test } from "vitest";

import type { PartShape } from "../src/geometry";
import { inkOf, type LaidOut } from "../src/ink";
import { type DrawnMarks, drawnMarks } from "../src/marks";
import { projectScore } from "../src/projection";
import type { Rect } from "../src/types";
import { beat, EVERY_MARK as EVERY, type Fields, n, on } from "./fixtures/everyMark";

/** A slur, a fall and a let ring from bar `from` to bar `to` of a score of long bars. */
function long(count: number, from: number, to: number): ScoreJSON {
  const ids = Array.from({ length: count }, (_, index) => `b${index}`);
  const eighths = (notes: () => BeatJSON["notes"], more: Fields): BeatJSON[] => ["0", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8"].map((at) => beat(at, notes(), { value: 8, ...more }));
  const within = (index: number) => index >= from && index <= to;
  const part = { capo: 0, program: 0 } as const;
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Long",
    bars: ids.map((id, index) => ({ id, timeSig: { numerator: 4, denominator: 4 }, ...(index === 0 && { keySig: { fifths: 1, mode: "major" as const } }) })),
    parts: [
      { ...part, id: "voice", name: "Voice", kind: "pitched", tuning: [], staves: [{ clef: "treble" }], content: Object.fromEntries(ids.map((id, index) => [id, { "0:0": eighths(() => n(72), within(index) ? { slur: true, hairpin: "decrescendo" } : {}) }])) },
      { ...part, id: "guitar", name: "Guitar", kind: "fretted", tuning: [64, 59, 55, 50, 45, 40], staves: [{ clef: "tab" }], content: Object.fromEntries(ids.map((id, index) => [id, { "0:0": eighths(() => on(5, within(index) ? { letRing: true } : {}), {}) }])) },
    ],
  };
}

/** The pieces of the page as alphaTab paints them, but for its own sign, whose outline is another each time. */
function paintedBy(renderer: alphaTab.rendering.ScoreRenderer, pages: readonly string[]): string {
  const pieces: unknown[] = [];
  const stop = renderer.partialRenderFinished.on((result) => pieces.push(result.renderResult));
  for (const id of pages) renderer.renderResult(id);
  stop();
  return pieces.join("").replace(/<path[^>]*fill="[^"]*"[^>]*>/g, "");
}

/** `untouched` gets the page as it is painted before any ink is looked for. */
function layOut(json: ScoreJSON, { width = 1200, scale = 1, shown = json.parts.map(({ id }) => id), untouched }: { width?: number; scale?: number; shown?: string[]; untouched?: (painted: string) => void } = {}) {
  const settings = new alphaTab.Settings();
  settings.core.engine = "svg";
  settings.core.includeNoteBounds = true;
  settings.display.layoutMode = alphaTab.LayoutMode.Page;
  settings.display.scale = scale;
  settings.notation.rhythmMode = alphaTab.TabRhythmMode.ShowWithBars;
  const projection = projectScore(json, settings);
  const renderer = new alphaTab.rendering.ScoreRenderer(settings);
  renderer.width = width;
  const pages: string[] = [];
  renderer.partialLayoutFinished.on(({ id }) => pages.push(id));
  renderer.renderScore(
    projection.score,
    shown.map((id) => projection.partIndex.get(id)!),
  );
  untouched?.(paintedBy(renderer, pages));
  const parts = new Map<string, PartShape>(json.parts.map((part) => [part.id, { kind: part.kind, strings: part.tuning.length }]));
  const laidOut = renderer as unknown as LaidOut;
  const systems = laidOut.layout.systems.map((system) => {
    const ink = structuredClone(inkOf(system, laidOut));
    return { y: system.y, height: system.height, ink: () => ink };
  });
  return { renderer, pages, layout: laidOut.layout, systems, marks: drawnMarks(systems, scale, projection, parts) };
}

/** The marks of a score that start in it, part after part. */
function marksOf(json: ScoreJSON, partIds = json.parts.map(({ id }) => id)): Mark[] {
  const marks = readMarks(json);
  const { bars, parts } = json;
  const all = parts
    .filter(({ id }) => partIds.includes(id))
    .flatMap((part) =>
      voiceKeys(part.staves.length).flatMap((voice) =>
        bars.flatMap(({ id: barId, timeSig: { numerator, denominator } }) => {
          const places = new Set(["0", ...(part.content[barId]?.[voice] ?? []).map(({ at }) => at)]);
          return voice.endsWith(":1") && !part.content[barId]?.[voice] ? [] : [...places].filter((at) => at !== `${numerator}/${denominator}`).flatMap((at) => marks.at({ partId: part.id, barId, voice, at }));
        }),
      ),
    );
  return all.filter((mark, index) => all.findIndex((each) => sameMark(each, mark)) === index);
}

const named = ({ kind, partId, barId, voice, at, key }: Mark) => [kind, partId, barId, voice, at, key ?? ""].join(" ");

/** The marks `at` finds over a page, a point every `step` pixels of the boxes of some marks. */
function clicked(marks: DrawnMarks, of: readonly Mark[], step = 1): Mark[] {
  const found: Mark[] = [];
  for (const mark of of) {
    for (const { x, y, width, height } of marks.boundsOf(mark)) {
      for (let atX = x; atX <= x + width; atX += Math.max(step, width / 12)) {
        for (let atY = y; atY <= y + height; atY += Math.max(step, height / 8)) {
          const under = marks.at(atX, atY);
          if (under !== null && !found.some((each) => sameMark(each, under))) found.push(under);
        }
      }
    }
  }
  return found;
}

test.each([1, 0.5, 2])("every mark of a score is found where it is drawn, and none that is not there (scale %f)", (scale) => {
  const { layout, marks } = layOut(EVERY, { scale });
  const all = marksOf(EVERY);
  expect(all.filter((mark) => marks.boundsOf(mark).length === 0).map(named)).toEqual([]);
  const found = clicked(marks, all);
  // The clefs are drawn anew on every system, each found as that of the bar it stands in.
  const systemStarts = layout.systems.map(({ allStaves }) => `b${allStaves[0]!.barRenderers[0]!.bar.index}`);
  expect(found.filter((mark) => !all.some((each) => sameMark(each, mark)) && !(mark.kind === "clef" && systemStarts.includes(mark.barId))).map(named)).toEqual([]);
  const missed = all.filter((mark) => !found.some((each) => sameMark(each, mark)));
  expect(missed.map(named)).toEqual([]);
  // Every kind but those of a note that is one of them (a dead one, a ghost note).
  const kinds: MarkKind[] = ["clef", "section", "tempo", "keySig", "timeSig", "repeatStart", "voltas", "repeatEnd", "tuplet", "grace", "dynamic", "hairpin", "slur", "fermata", "chord", "text", "lyric", "lyric2", "lyric3", "lyric4", "stroke", "slap", "pop"];
  const ofNotes: MarkKind[] = ["tie", "staccato", "tenuto", "accent", "marcato", "legato", "slideIn", "slideOut", "bend", "vibrato", "letRing", "palmMute", "harmonic", "tap"];
  expect([...new Set(all.map(({ kind }) => kind))].sort()).toEqual([...kinds, ...ofNotes].sort());
}, 60_000);

test("a mark over several systems has a box on each, the whole of one it goes on over too, and is found on each; it ends where it ends", () => {
  const json = long(10, 1, 7);
  const { layout, marks } = layOut(json, { width: 500 });
  const bars = layout.systems.map(({ allStaves }) => allStaves[0]!.barRenderers.map(({ bar }) => bar.index));
  const systemsTo = (last: number) => bars.filter((each) => each.some((index) => index >= 1 && index <= last)).length;
  expect(systemsTo(7)).toBeGreaterThan(3);
  const ofBar = (kind: MarkKind, partId: string, barId: string): Mark => ({ kind, partId, barId, voice: "0:0", at: "0" });
  for (const [kind, partId] of [["slur", "voice"], ["hairpin", "voice"], ["letRing", "guitar"]] as const) {
    // A slur ends on the note after its last beat.
    const crossed = systemsTo(kind === "slur" ? 8 : 7);
    const mark = ofBar(kind, partId, "b1");
    expect(marks.boundsOf(mark), kind).toHaveLength(crossed);
    // Asked for from any of its beats.
    expect(marks.boundsOf(ofBar(kind, partId, "b5"))).toEqual(marks.boundsOf(mark));
    expect(clicked(marks, [mark]).filter((each) => each.kind === kind)).toEqual([mark]);
    // Each piece by itself leads to all of it.
    for (const { x, y, width, height } of marks.boundsOf(mark)) {
      const under = Array.from({ length: 200 }, (_, step) => marks.at(x + width * ((step % 20) / 20), y + height * (Math.floor(step / 20) / 10)));
      expect(under.filter((each) => each?.kind === kind)[0]).toEqual(mark);
    }
  }
  // The key is drawn anew on every system: always that of the bar it is written on.
  expect(marks.boundsOf(ofBar("keySig", "voice", "b0"))).toHaveLength(layout.systems.length);
});

test("a dynamic written on a rest is found on the note it is drawn on; what a point is under but not on is not found", () => {
  const { marks } = layOut(EVERY);
  const [dynamic] = marks.boundsOf({ kind: "dynamic", partId: "voice", barId: "b1", voice: "0:0", at: "0" });
  expect(marks.at(dynamic!.x + dynamic!.width / 2, dynamic!.y + dynamic!.height / 2)).toMatchObject({ kind: "dynamic", barId: "b1", at: "0" });
  // Under the arc of a long slur, where the notes are.
  const { marks: ofLong } = layOut(long(2, 0, 0));
  const slur = ofLong.boundsOf({ kind: "slur", partId: "voice", barId: "b0", voice: "0:0", at: "0" })[0]!;
  expect(ofLong.at(slur.x + slur.width / 2, slur.y + slur.height + 8)).toBeNull();
  expect(ofLong.at(-50, 100)).toBeNull();
  expect(ofLong.at(100, 100_000)).toBeNull();
});

test("the stem, the flag and the slash of a grace note are the grace note's: they are in its box, and found", () => {
  const { marks } = layOut(EVERY);
  const graces = marksOf(EVERY).filter(({ kind, partId }) => kind === "grace" && EVERY.parts.find(({ id }) => id === partId)!.kind !== "fretted");
  expect(graces).toHaveLength(2);
  for (const grace of graces) {
    const [box, ...others] = marks.boundsOf(grace);
    expect(others).toEqual([]);
    // A note head is about a space high: the stem goes on over it.
    expect(box!.height).toBeGreaterThan(20);
    const [right, top] = [box!.x + box!.width, box!.y];
    for (let down = 1; down < box!.height; down += 2) {
      const under = Array.from({ length: Math.ceil(box!.width) }, (_, left) => marks.at(right - left, top + down)).filter((each) => each !== null);
      expect(under, `${grace.partId}, ${down} down`).not.toEqual([]);
      expect(under.every((each) => sameMark(each, grace))).toBe(true);
    }
  }
});

const OPEN_C = { name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } };
const GRACE: Record<PartKind, BeatJSON["notes"]> = { fretted: on(3, {}, 1), percussion: { p38: {} }, pitched: n(72) };

/** A guitar, drums and a voice, two voices each, with marks put on anything at random. */
function scattered(seed: number, bars = 4): ScoreJSON {
  let state = seed;
  const random = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  const maybe = <T extends object>(chance: number, fields: T): Partial<T> => (random() < chance ? fields : {});
  const ids = Array.from({ length: bars }, (_, index) => `b${index}`);
  const noteOf = (kind: PartKind): NoteJSON => ({
    ...maybe(0.3, { tie: true }),
    ...maybe(0.1, { accent: true }),
    ...maybe(0.1, { staccato: true }),
    ...(kind === "fretted" && {
      ...maybe(0.3, { legato: true }),
      ...maybe(0.15, { slideOut: pick(["legato", "shift", "outUp", "outDown"] as const) }),
      ...maybe(0.1, { slideIn: pick(["inBelow", "inAbove"] as const) }),
      ...maybe(0.2, { bend: { type: pick(["bend", "bendRelease", "preBend", "preBendRelease"] as const), semitones: 2 } }),
      ...maybe(0.3, { vibrato: true }),
      ...maybe(0.3, { letRing: true }),
      ...maybe(0.3, { palmMute: true }),
      ...maybe(0.2, { harmonic: pick(["natural", "pinch"] as const) }),
      ...maybe(0.1, { tap: true }),
    }),
  });
  const notesOf = (kind: PartKind): BeatJSON["notes"] => {
    const keys = { fretted: ["s1", "s2", "s5"], percussion: ["p38", "p42"], pitched: ["n72", "n76"] }[kind].filter(() => random() < 0.45);
    return Object.fromEntries(keys.map((key) => [key, { ...(kind === "fretted" && { fret: pick([5, 7]) }), ...(kind === "pitched" && { spell: key === "n72" ? "C" : "E" }), ...noteOf(kind) }]));
  };
  const beatsOf = (kind: PartKind): BeatJSON[] =>
    (random() < 0.5 ? ["0", "1/4", "1/2", "3/4"] : ["0", "1/8", "1/4", "1/2", "3/4"]).flatMap((at, index, all): BeatJSON[] => {
      if (random() < 0.15) return [];
      const notes = notesOf(kind);
      const strikes = Object.keys(notes).length > 0;
      return [beat(at, notes, {
        value: all.length === 5 && index < 2 ? 8 : 4,
        ...maybe(0.25, { dynamic: pick(["p", "f"] as const) }),
        ...maybe(0.3, { hairpin: pick(["crescendo", "decrescendo"] as const) }),
        ...maybe(0.2, { fermata: true }),
        ...maybe(0.1, { text: "a" }),
        ...maybe(0.3, { slur: true }),
        ...maybe(0.15, { chord: pick([{ name: "Am" }, OPEN_C]) }),
        ...maybe(0.2, { lyric: pick(["la", ""]) }),
        ...maybe(0.1, { lyric2: "li" }),
        ...maybe(0.1, { lyric4: "lu" }),
        ...(strikes && kind === "fretted" && maybe(0.1, { stroke: pick(["down", "up"] as const) })),
        ...(strikes && kind === "fretted" && maybe(0.2, pick([{ slap: true }, { pop: true }]))),
        ...(strikes && maybe(0.15, { grace: { type: pick(["acciaccatura", "appoggiatura"] as const), notes: GRACE[kind] } })),
      })];
    });
  const content = (kind: PartKind) => Object.fromEntries(ids.map((barId) => [barId, { "0:0": beatsOf(kind), ...(random() < 0.5 && { "0:1": beatsOf(kind) }) }]));
  const part = { capo: 0, program: 0 } as const;
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Scattered",
    bars: ids.map((id) => ({ id, timeSig: { numerator: 4, denominator: 4 } })),
    parts: [
      { ...part, id: "guitar", name: "Guitar", kind: "fretted", tuning: [64, 59, 55, 50, 45, 40], staves: [{ clef: "tab" }], content: content("fretted") },
      { ...part, id: "drums", name: "Drums", kind: "percussion", tuning: [], staves: [{ clef: "neutral" }], content: content("percussion") },
      { ...part, id: "voice", name: "Voice", kind: "pitched", tuning: [], staves: [{ clef: "treble" }], content: content("pitched") },
    ],
  };
}

test("wherever marks are written, those the score says it has are those drawn", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const json = scattered(seed);
    const { marks } = layOut(json);
    expect(marksOf(json).filter((mark) => marks.boundsOf(mark).length === 0).map(named), `seed ${seed}`).toEqual([]);
  }
}, 120_000);

test("a chord symbol is one mark, its name and all of its diagram; each verse is one by itself", () => {
  const json = structuredClone(EVERY);
  json.parts[0]!.content.b10 = { "0:0": [beat("0", on(3), { chord: OPEN_C, lyric: "one", lyric2: "two", lyric3: "three", lyric4: "four" }), beat("1/4", on(3), { lyric3: "alone" }), beat("1/2", on(3), { chord: { name: "Am" } })] };
  const { marks } = layOut(json);
  const mark = (kind: MarkKind, at = "0"): Mark => ({ kind, partId: "guitar", barId: "b10", voice: "0:0", at });
  const [chord, ...others] = marks.boundsOf(mark("chord"));
  expect(others).toEqual([]);
  // Between the strings and the frets too.
  expect(clicked(marks, [mark("chord")])).toEqual([mark("chord")]);
  for (let x = chord!.x + 1; x < chord!.x + chord!.width; x += 3) for (let y = chord!.y + 1; y < chord!.y + chord!.height; y += 3) expect(marks.at(x, y), `${x} ${y}`).toEqual(mark("chord"));
  // A name alone is as high as a name.
  expect(chord!.height).toBeGreaterThan(90);
  expect(marks.boundsOf(mark("chord", "1/2"))[0]!.height).toBeLessThan(20);
  const verses = (["lyric", "lyric2", "lyric3", "lyric4"] as const).map((kind) => marks.boundsOf(mark(kind))[0]!);
  for (const [index, verse] of verses.entries()) {
    expect(marks.at(verse.x + verse.width / 2, verse.y + verse.height / 2)?.kind).toBe(["lyric", "lyric2", "lyric3", "lyric4"][index]);
    if (index > 0) expect(verse.y).toBeGreaterThan(verses[index - 1]!.y);
  }
  // Under the staff, in the row of its verse though the others have nothing there.
  expect(verses[0]!.y).toBeGreaterThan(chord!.y + chord!.height);
  expect(marks.boundsOf(mark("lyric3", "1/4"))[0]!.y).toBeCloseTo(verses[2]!.y, 0);
  expect(marks.boundsOf(mark("lyric", "1/4"))).toEqual([]);
});

test("the chord symbols of short beats keep out of one another's way, with a diagram and without", () => {
  const json = structuredClone(EVERY);
  const places = ["0", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8"];
  for (const chord of [OPEN_C, { name: "F#m7b5/C" }]) {
    json.parts[0]!.content.b10 = { "0:0": places.map((at) => beat(at, on(3), { value: 8, chord })) };
    const { marks } = layOut(json);
    const boxes = places.map((at) => marks.boundsOf({ kind: "chord", partId: "guitar", barId: "b10", voice: "0:0", at })[0]!);
    boxes.slice(1).forEach(({ x }, index) => expect(x).toBeGreaterThanOrEqual(boxes[index]!.x + boxes[index]!.width));
  }
});

test("two brackets drawn one over the other are the first voice's, wherever a point is on them", () => {
  const json = structuredClone(EVERY);
  const three = (string: number): BeatJSON[] => ["0", "1/12", "1/6"].map((at) => beat(at, on(5, {}, string), { value: 8, tuplet: { actual: 3, normal: 2, start: "0", end: "1/4" } }));
  json.parts[0]!.content.b6 = { "0:0": three(1), "0:1": three(5) };
  const { marks } = layOut(json);
  const first: Mark = { kind: "tuplet", partId: "guitar", barId: "b6", voice: "0:0", at: "0" };
  expect(marks.boundsOf({ ...first, voice: "0:1" })).toEqual(marks.boundsOf(first));
  expect(clicked(marks, [first]).filter(({ kind }) => kind === "tuplet")).toEqual([first]);
});

test("only what is drawn is found: not the marks of a part that is not shown, nor one that is gone", () => {
  const { marks } = layOut(EVERY, { shown: ["voice", "keys"] });
  expect(marks.boundsOf({ kind: "text", partId: "guitar", barId: "b0", voice: "0:0", at: "0" })).toEqual([]);
  expect(marksOf(EVERY, ["voice", "keys"]).filter((mark) => marks.boundsOf(mark).length === 0).map(named)).toEqual([]);
  expect(marks.boundsOf({ kind: "text", partId: "voice", barId: "b0", voice: "0:0", at: "1/4" })).toEqual([]);
  expect(marks.boundsOf({ kind: "text", partId: "voice", barId: "gone", voice: "0:0", at: "0" })).toEqual([]);
});

test("looking for the marks leaves alphaTab's drawing as it was", () => {
  let before = "";
  const { renderer, pages, marks } = layOut(EVERY, { untouched: (painted) => (before = painted) });
  expect(before.length).toBeGreaterThan(10_000);
  for (const mark of marksOf(EVERY)) marks.boundsOf(mark);
  // The chord diagrams too, which have a way to be painted of their own (alphaTabModel.ts).
  expect(paintedBy(renderer, pages)).toBe(before);
});

/** The outline of alphaTab's own mark as it is painted, on the page: the one path that is staff lines and more. */
function attributionOf({ renderer, pages, layout }: ReturnType<typeof layOut>): Rect | null {
  const { attribution, y } = layout.systems.flatMap((system) => system.allStaves.flatMap(({ barRenderers }) => barRenderers.map((each) => ({ y: system.y, attribution: each.attribution })))).find((each) => each.attribution) ?? {};
  if (!attribution || y === undefined) return null;
  const ends: { x: number; y: number }[] = [];
  const { appendTo } = attribution;
  const end = (...at: number[]) => ends.push({ x: at.at(-2)!, y: at.at(-1)! });
  attribution.appendTo = (_path, ...at) => appendTo.call(attribution, { moveTo: end, lineTo: end, bezierCurveTo: end, closePath: () => {} }, ...at);
  for (const id of pages) renderer.renderResult(id);
  attribution.appendTo = appendTo;
  const { scale } = renderer.settings.display;
  const [xs, ys] = [ends.map((each) => each.x * scale), ends.map((each) => (each.y + y) * scale)];
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

test.each([0.5, 1, 2])("alphaTab's own mark is known to the pixel, and what is drawn of the score there is all under it (scale %f)", (scale) => {
  for (let seed = 1; seed <= 60; seed++) {
    const json = scattered(seed, 12);
    // Each of the parts on top in its turn.
    json.parts.push(...json.parts.splice(0, seed % 3));
    const drawn = layOut(json, { scale, width: 1200 * scale });
    const painted = attributionOf(drawn)!;
    const known = drawn.marks.attribution()!;
    for (const side of ["x", "y", "width", "height"] as const) expect(known[side], side).toBeCloseTo(painted[side], 1);
    const { attribution, marks } = drawn.systems[0]!.ink();
    // A pixel of the page around it, and one for the stroke of a box, to a tenth of one: alphaTab leaves four at scale 1, less what the outline of the mark and the box of a sign are off by.
    const bottom = attribution!.y + attribution!.height + 1.9 / scale;
    const over = marks.filter(({ ink }) => ink.some(({ points }) => points.some(({ x, y }) => x > attribution!.x - 2 / scale && y < bottom)));
    expect(over.map(({ kind, drawnFor: { bar, beat: at } }) => `${kind} b${bar} ${at?.index}`), `seed ${seed}`).toEqual([]);
  }
}, 120_000);

test("nothing is known of alphaTab's own mark where it draws none", () => {
  const drawn = layOut({ ...scattered(1, 10), parts: scattered(1, 10).parts.slice(0, 2) });
  expect(attributionOf(drawn)).toBeNull();
  expect(drawn.marks.attribution()).toBeNull();
});

/** A bar of quarters on the first string of the guitar. */
const quarters = (...of: NoteJSON[]): BeatJSON[] => of.map((note, index) => beat(["0", "1/4", "1/2", "3/4"][index]!, { s1: { fret: 5 + index, ...note } }));

test.each(["legato", "harmonic"] as const)("of a row of %s, drawn as one line, a point is on the nearest", (kind) => {
  const mark = kind === "legato" ? { legato: true as const } : { harmonic: "natural" as const };
  const json = structuredClone(EVERY);
  json.parts[0]!.content.b6 = { "0:0": quarters(mark, mark, mark, {}) };
  const { marks } = layOut(json);
  const all = ["0", "1/4", "1/2"].map((at): Mark => ({ kind, partId: "guitar", barId: "b6", voice: "0:0", at }));
  const boxes = all.map((each) => marks.boundsOf(each));
  expect(boxes.map(({ length }) => length)).toEqual([1, 1, 1]);
  boxes.forEach(([box], index) => {
    // The line is at the height of all of them, each beside the one before.
    expect(box!.x).toBeGreaterThanOrEqual(index === 0 ? 0 : boxes[index - 1]![0]!.x + boxes[index - 1]![0]!.width - 0.01);
  });
  for (const each of all) expect(clicked(marks, [each])).toContainEqual(each);
});

test("a slur from a rest is found on the piece alphaTab draws of it, past the break of a system", () => {
  const json = long(10, 0, 9);
  json.parts[0]!.content.b0!["0:0"]!.splice(0, 7);
  json.parts[0]!.content.b0!["0:0"]![0]!.notes = {};
  for (const id of ["b3", "b4", "b5", "b6", "b7", "b8", "b9"]) for (const each of json.parts[0]!.content[id]!["0:0"]!) delete each.slur;
  const { layout, marks } = layOut(json, { width: 500 });
  const slur: Mark = { kind: "slur", partId: "voice", barId: "b0", voice: "0:0", at: "7/8" };
  const last = layout.systems.findIndex(({ allStaves }) => allStaves[0]!.barRenderers.some(({ bar }) => bar.index === 3));
  expect(last).toBeGreaterThan(0);
  const boxes = marks.boundsOf(slur);
  expect(boxes).toHaveLength(1);
  expect(boxes[0]!.y).toBeGreaterThan(layout.systems[last]!.y);
  expect(clicked(marks, [slur]).filter(({ kind }) => kind === "slur")).toEqual([slur]);
});
