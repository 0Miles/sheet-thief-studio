// Chord symbols and lyrics, projected and drawn (docs/spec/schema.md, section 8), with the real
// alphaTab. Where they are found on the page is in marks.test.ts.
import * as alphaTab from "@coderline/alphatab";
import { type BeatJSON, type ChordSymbolJSON, type PartJSON, SCHEMA_VERSION, type ScoreJSON } from "@studio/score-model";
import { expect, test, vi } from "vitest";

import { drawPreview } from "../src/index";
import { projectScore, replaceBars } from "../src/projection";
import { everythingIn } from "./comparing";
import { beat, on } from "./fixtures/everyMark";

const GUITAR = [64, 59, 55, 50, 45, 40];
const OPEN_C: ChordSymbolJSON = { name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } };
const settings = new alphaTab.Settings();

/** A score of a bar for each list of beats, in a part of `kind`. */
function scoreOf(bars: BeatJSON[][], kind: PartJSON["kind"] = "fretted", tuning: number[] = kind === "fretted" ? GUITAR : []): ScoreJSON {
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "",
    bars: bars.map((_, index) => ({ id: `b${index}`, timeSig: { numerator: 4, denominator: 4 } })),
    parts: [{ id: "p", name: "", kind, tuning, capo: 0, program: 0, staves: [{ clef: { fretted: "tab", pitched: "treble", percussion: "neutral" }[kind] }], content: Object.fromEntries(bars.map((beats, index) => [`b${index}`, { "0:0": beats }])) } as unknown as PartJSON],
  };
}

const firstBeats = (json: ScoreJSON) => projectScore(json, settings).score.tracks[0]!.staves[0]!.bars.flatMap((bar) => bar.voices[0]!.beats);
const chordIn = ({ chord }: alphaTab.model.Beat) => chord && { name: chord.name, isShown: chord.showDiagram, frets: chord.strings, firstFret: chord.firstFret, barres: chord.barreFrets };

test("a chord symbol is alphaTab's chord, with its diagram when that has as many strings as the chords of its part", () => {
  const barred: ChordSymbolJSON = { name: "Bm", diagram: { frets: [7, 7, 7, 9, 9, 7], firstFret: 7, barres: [7] } };
  const chords = [OPEN_C, barred, { name: "N.C." }].map((chord, index) => beat(["0", "1/4", "1/2"][index]!, on(3), { chord }));
  const nameOnly = (name: string) => ({ name, isShown: false, frets: [], firstFret: 1, barres: [] });
  expect(firstBeats(scoreOf([chords])).map(chordIn)).toEqual([
    { name: "C", isShown: true, frets: [0, 1, 0, 2, 3, -1], firstFret: 1, barres: [] },
    { name: "Bm", isShown: true, frets: [7, 7, 7, 9, 9, 7], firstFret: 7, barres: [7] },
    nameOnly("N.C."),
    null,
  ]);
  // A staff written as notes has a guitar's; a bass and drums do not.
  const one = [beat("0", {}, { chord: OPEN_C })];
  expect(chordIn(firstBeats(scoreOf([one], "pitched"))[0]!)).toMatchObject({ isShown: true });
  expect(chordIn(firstBeats(scoreOf([one], "fretted", [43, 38, 33, 28]))[0]!)).toEqual(nameOnly("C"));
  expect(chordIn(firstBeats(scoreOf([one], "percussion"))[0]!)).toEqual(nameOnly("C"));
});

test("a bar replaced has its new chord symbols and verses, as a new projection of the score does", () => {
  const before = scoreOf([[beat("0", on(3), { chord: OPEN_C, lyric: "a" })], [beat("0", on(3))]]);
  const projection = projectScore(before, settings);
  const after = structuredClone(before);
  after.parts[0]!.content.b1 = { "0:0": [beat("0", on(3), { chord: { name: "G" }, lyric2: "b" })] };
  replaceBars(projection, after, ["b1"], settings);
  expect(everythingIn(projection)).toEqual(everythingIn(projectScore(after, settings)));
  expect(projection.score.tracks[0]!.staves[0]!.bars[1]!.voices[0]!.beats[0]!.chord?.name).toBe("G");
});

test("each verse keeps its line; a beat with only empty syllables, or none, has no lyrics", () => {
  const beats = [{ lyric: "a", lyric2: "b", lyric3: "c", lyric4: "d" }, { lyric3: "c" }, { lyric: "a", lyric2: "" }, { lyric: "", lyric4: "" }].map((words, index) => beat(["0", "1/4", "1/2", "3/4"][index]!, on(3), words));
  expect(firstBeats(scoreOf([beats])).map(({ lyrics }) => lyrics)).toEqual([["a", "b", "c", "d"], ["", "", "c"], ["a"], null]);
});

const OPTIONS = { fontDirectory: "/font/", colors: { notation: "#010203", secondary: "#040506", staffLines: "#070809", barLines: "#0A0B0C" }, textFont: "sans-serif" };
/** The texts of a picture, without the signs of the music font, and the boxes in it, as [width, height]. */
async function drawn(chord: ChordSymbolJSON) {
  const markup = (await drawPreview(scoreOf([[beat("0", {}, { chord })]]), OPTIONS))!;
  const attribute = (tag: string, name: string) => Number(new RegExp(` ${name}="([^"]*)"`).exec(tag)![1]);
  return {
    texts: [...markup.matchAll(/<text[^>]*>([^<]*)</g)].map(([, text]) => text!).filter((text) => !text.startsWith("&#")),
    boxes: [...markup.matchAll(/<rect[^>]*>/g)].map(([tag]) => [attribute(tag, "width"), attribute(tag, "height")] as const),
  };
}

test("over a diagram is its name only, not how far down the strings are held; the number of its first fret is beside one that starts further down", async () => {
  const plain = (await drawn({ name: "C" })).texts;
  expect((await drawn(OPEN_C)).texts.sort()).toEqual(plain.sort());
  const barred = await drawn({ name: "C", diagram: { frets: [8, 8, 9, 10, 10, 8], firstFret: 8 } });
  expect(barred.texts.sort()).toEqual([...plain, "8"].sort());
});

test("a barre is drawn over the strings it holds, not over one that sounds lower between them, nor for one string", async () => {
  const widths = async (frets: number[], barre: number) => {
    const without = (await drawn({ name: "C", diagram: { frets, firstFret: 1 } })).boxes.map(String);
    const { boxes } = await drawn({ name: "C", diagram: { frets, firstFret: 1, barres: [barre] } });
    return boxes.filter((box) => !without.includes(String(box))).map(([width]) => width);
  };
  // Over five spaces between strings: F as 133211.
  const [whole, ...others] = await widths([1, 1, 2, 3, 3, 1], 1);
  expect(others).toEqual([]);
  // C9 as x32333, over two; G as 320033, over one, and none for the string at the other side.
  const [c9, ...othersOfC9] = await widths([3, 3, 3, 2, 3, -1], 3);
  expect(c9! / whole!).toBeCloseTo(2 / 5, 2);
  expect(othersOfC9).toEqual([]);
  const [g, ...othersOfG] = await widths([3, 3, 0, 0, 2, 3], 3);
  expect(g! / whole!).toBeCloseTo(1 / 5, 2);
  expect(othersOfG).toEqual([]);
});

/** The page of a score `width` wide, as alphaTab lays it out for the views, painted. */
function pageOf(score: ScoreJSON, width: number, prepared: (renderer: alphaTab.rendering.ScoreRenderer) => void = () => {}): string {
  const paged = new alphaTab.Settings();
  paged.core.engine = "svg";
  paged.display.layoutMode = alphaTab.LayoutMode.Page;
  const renderer = new alphaTab.rendering.ScoreRenderer(paged);
  renderer.width = width;
  const pages: string[] = [];
  renderer.partialLayoutFinished.on(({ id }) => pages.push(id));
  const draw = () => renderer.renderScore(projectScore(score, paged).score, [0]);
  draw();
  prepared(renderer);
  pages.length = 0;
  draw();
  const pieces: unknown[] = [];
  renderer.partialRenderFinished.on(({ renderResult }) => pieces.push(renderResult));
  for (const id of pages) renderer.renderResult(id);
  return pieces.join("");
}

test("where a bar is wider than the page its diagrams are drawn smaller, each apart from the next; elsewhere all are as large as each other", () => {
  const at = (index: number) => ["0", "1/4", "1/2", "3/4"][index]!;
  const shape = (frets: number[], firstFret = 1) => ({ frets, firstFret });
  const held = [shape([0, 0, 1, 2, 2, 0]), shape([2, 3, 2, 4, 2, -1]), shape([3, 0, 0, 0, 2, 3]), shape([5, 5, 6, 7, 5, -1], 5)];
  const score = scoreOf([held.map((diagram, index) => beat(at(index), on(3), { chord: { name: "ABCD"[index]!, diagram } }))]);
  /** Where the strings of each diagram are, from the left: the lines down it are the only tall and narrow boxes of one height, six a diagram. */
  const grids = (width: number) => {
    const boxes = [...pageOf(score, width).matchAll(/<rect x="([^"]*)" y="[^"]*" width="([^"]*)" height="([^"]*)"/g)].map((match) => match.slice(1).map(Number) as [number, number, number]);
    const lines = boxes.filter(([, wide, high]) => wide < 2 && high > 20 && boxes.filter((other) => other[1] === wide && other[2] === high).length === 24).map(([x]) => x);
    expect(lines).toHaveLength(24);
    return held.map((_, index) => lines.slice(index * 6, index * 6 + 6)).map((strings) => [Math.min(...strings), Math.max(...strings)] as const);
  };
  const widthsOf = (all: ReturnType<typeof grids>) => all.map(([left, right]) => right - left);
  const wide = widthsOf(grids(1200));
  expect(Math.max(...wide) - Math.min(...wide)).toBeLessThan(0.01);
  const narrow = grids(330);
  // As small as each other, and a string apart at least.
  expect(Math.max(...widthsOf(narrow)) - Math.min(...widthsOf(narrow))).toBeLessThan(0.01);
  expect(widthsOf(narrow)[0]!).toBeLessThan(wide[0]!);
  narrow.slice(1).forEach(([left], index) => expect(left - narrow[index]![1]).toBeGreaterThan(widthsOf(narrow)[0]! / 5));
});

test("a verse is on one line from beat to beat, however high the letters of the verses over it are", () => {
  const words = [{ lyric: "月", lyric2: "one" }, { lyric: "yes", lyric2: "two" }, { lyric2: "three" }, { lyric: "oo", lyric2: "four" }];
  const score = scoreOf([words.map((each, index) => beat(["0", "1/4", "1/2", "3/4"][index]!, on(3), each))]);
  // In a browser a text is measured as high as its letters are; without one they all are of one height.
  const page = pageOf(score, 900, (renderer) => {
    let canvas = (renderer as unknown as { canvas: alphaTab.platform.ICanvas }).canvas;
    while (!Object.hasOwn(canvas, "measureText")) canvas = Object.getPrototypeOf(canvas) as typeof canvas;
    const { measureText } = canvas;
    const highest = (text: string) => (/\p{Script=Han}/u.test(text) ? 14 : /[ygpfth]/.test(text) ? 12 : 8);
    vi.spyOn(canvas, "measureText").mockImplementation(function (this: typeof canvas, text) {
      const { width } = measureText.call(this, text);
      return Object.assign(new alphaTab.platform.MeasuredText(width, 0), { height: highest(text) });
    });
  });
  vi.restoreAllMocks();
  const rows = ["one", "two", "three", "four"].map((word) => new RegExp(`<text x="[^"]*" y="([^"]*)"[^>]*>${word}<`).exec(page)![1]);
  expect(new Set(rows).size).toBe(1);
});
