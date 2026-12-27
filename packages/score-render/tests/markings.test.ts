// The marks of a beat and of its notes that alphaTab draws: grace chords, slurs, hairpins, fermatas
// and accents (docs/spec/commands.md, 5.4). What each becomes in the alphaTab model, and what
// alphaTab draws of it, on a staff and on a tablature, laid out and painted without a browser.
import * as alphaTab from "@coderline/alphatab";
import { addPart, type BeatJSON, createScore, docToJson, insertBars, type PartKind, type ScoreJSON } from "@studio/score-model";
import { expect, test } from "vitest";
import * as Y from "yjs";

import { addressOf, beatOf, placeOf, projectScore, timeOf } from "../src/projection";

const { AccentuationType, CrescendoType, GraceType } = alphaTab.model;

const NOTES = { fretted: { s2: { fret: 3 } }, pitched: { n72: {} }, percussion: { p38: {} } } satisfies Record<PartKind, BeatJSON["notes"]>;
const chord = (type: "acciaccatura" | "appoggiatura") => ({ type, notes: { n74: {} } });

/** Bars of four quarters for one part of each kind; `mark` gives the beat at an index of the score its fields, in the first part unless it looks at the second argument. */
function quarters(kinds: PartKind[], bars: number, mark: (index: number, part: number) => Partial<BeatJSON> = () => ({})): ScoreJSON {
  const doc = new Y.Doc();
  createScore(doc, "Marks");
  insertBars(doc, { after: null, count: bars });
  for (const kind of kinds) addPart(doc, { name: kind, kind });
  const json = docToJson(doc);
  json.parts.forEach((part, partIndex) =>
    json.bars.forEach((bar, barIndex) => {
      part.content[bar.id] = {
        "0:0": ["0", "1/4", "1/2", "3/4"].map((at, index): BeatJSON => ({ at, value: 4, dots: 0, notes: NOTES[part.kind], ...mark(4 * barIndex + index, partIndex) })),
      };
    }),
  );
  return json;
}

const settings = () => {
  const made = new alphaTab.Settings();
  made.core.engine = "svg";
  made.display.layoutMode = alphaTab.LayoutMode.Page;
  return made;
};

/** Every beat of the first voice of a part in the alphaTab model, bar after bar. */
function beatsIn(json: ScoreJSON, part = 0): alphaTab.model.Beat[] {
  return projectScore(json, settings()).score.tracks[part]!.staves[0]!.bars.flatMap((bar) => bar.voices[0]!.beats);
}

/** The SVG alphaTab draws for a score, every piece of it. */
function svgOf(json: ScoreJSON): string {
  const made = settings();
  const renderer = new alphaTab.rendering.ScoreRenderer(made);
  renderer.width = 1200;
  const pieces: string[] = [];
  const errors: unknown[] = [];
  renderer.error.on((error) => errors.push(error));
  renderer.partialLayoutFinished.on((result) => renderer.renderResult(result.id));
  renderer.partialRenderFinished.on((result) => {
    if (typeof result.renderResult === "string") pieces.push(result.renderResult);
  });
  renderer.renderScore(projectScore(json, made).score, json.parts.map((_, index) => index));
  expect(errors).toEqual([]);
  return pieces.join("");
}

/** What marks look like in alphaTab's SVG: a slur is a closed curve, a hairpin two lines from a point, the others glyphs of the music font. */
const LOOKS = {
  slur: /<path[^>]* d=" M[^"LZz]*C[^"LZz]*C[^"LZz]*z"/g,
  hairpin: /<path[^>]* d=" M[^"CZz]*L[^"CZz]*L[^"CZz]*"/g,
  fermata: /&#58560;/g,
  accent: /&#58528;/g,
  marcato: /&#58540;/g,
  tenuto: /&#58532;/g,
  /** The stroke through the stem of an acciaccatura. */
  slash: /&#58724;/g,
} as const;

const drawn = (json: ScoreJSON, look: keyof typeof LOOKS) => svgOf(json).match(LOOKS[look])?.length ?? 0;

test("with no marks alphaTab draws none of them", () => {
  const json = quarters(["pitched", "fretted"], 2);
  for (const look of Object.keys(LOOKS) as (keyof typeof LOOKS)[]) expect(drawn(json, look), look).toBe(0);
});

test("a grace chord is a beat of its own before its beat, which is one further on in alphaTab; every beat keeps its place in the bar", () => {
  const json = quarters(["pitched"], 1, (index) => (index === 1 ? { grace: chord("acciaccatura") } : index === 3 ? { grace: chord("appoggiatura") } : {}));
  const projection = projectScore(json, settings());
  const beats = projection.score.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats;
  expect(beats.map((beat) => [beat.index, beat.graceType])).toEqual([
    [0, GraceType.None],
    [1, GraceType.BeforeBeat],
    [2, GraceType.None],
    [3, GraceType.None],
    [4, GraceType.OnBeat],
    [5, GraceType.None],
  ]);
  expect(beats[1]!.notes.map((note) => note.realValue)).toEqual([74]);
  // Drawn, a grace chord takes no time: the beats are where they are without it.
  expect(beats.filter((beat) => beat.graceType === GraceType.None).map((beat) => [beat.displayStart, beat.displayDuration])).toEqual([0, 960, 1920, 2880].map((start) => [start, 960]));
  const at = (position: string) => ({ partId: json.parts[0]!.id, barId: json.bars[0]!.id, voice: "0:0", at: position });
  expect(["0", "1/4", "1/2", "3/4"].map((position) => addressOf(projection, at(position))!.beat)).toEqual([0, 2, 3, 5]);
  expect(beatOf(projection, at("1/4"))).toBe(beats[2]);
  // The chord is of the place of its beat.
  expect([placeOf(projection, beats[1]!), timeOf(projection, beats[1]!)?.grace]).toEqual([at("1/4"), true]);
});

test("an acciaccatura is drawn with a stroke through it, an appoggiatura without; a grace chord none of whose notes fit its part is none", () => {
  expect(drawn(quarters(["pitched"], 1, (index) => (index === 1 ? { grace: chord("acciaccatura") } : {})), "slash")).toBe(1);
  expect(drawn(quarters(["pitched"], 1, (index) => (index === 1 ? { grace: chord("appoggiatura") } : {})), "slash")).toBe(0);
  const unfit = beatsIn(quarters(["fretted"], 1, (index) => (index === 1 ? { grace: chord("acciaccatura") } : {})));
  expect(unfit.map((beat) => beat.graceType)).toEqual([0, 0, 0, 0]);
});

test("beats in a row with a slur, and the beat after them, are under one arc on a staff, over a barline and a grace chord too", () => {
  const slurred = (...on: number[]) => quarters(["pitched"], 2, (index) => (on.includes(index) ? { slur: true } : {}));
  expect(beatsIn(slurred(0, 1)).map((beat) => beat.isLegatoOrigin)).toEqual([true, true, false, false, false, false, false, false]);
  expect(drawn(slurred(0, 1), "slur")).toBe(1);
  expect(drawn(slurred(0, 2), "slur")).toBe(2);
  expect(drawn(slurred(2, 3, 4), "slur")).toBe(1);
  const over = quarters(["pitched"], 2, (index) => ({ ...(index >= 2 && index <= 4 && { slur: true }), ...(index === 4 && { grace: chord("acciaccatura") }) }));
  expect(beatsIn(over).map((beat) => beat.isLegatoOrigin)).toEqual([false, false, true, true, true, true, false, false, false]);
  expect(drawn(over, "slur")).toBe(1);
});

test("a slur with nothing after it to go to is drawn as none: on the last beat of the score, where alphaTab would fail, or onto a rest", () => {
  const last = quarters(["pitched"], 1, (index) => (index >= 2 ? { slur: true } : {}));
  expect(beatsIn(last).map((beat) => beat.isLegatoOrigin)).toEqual([false, false, true, false]);
  expect(drawn(last, "slur")).toBe(1);
  const toRest = quarters(["pitched"], 1, (index) => (index === 0 ? { slur: true } : index === 1 ? { notes: {} } : {}));
  expect(beatsIn(toRest).map((beat) => beat.isLegatoOrigin)).toEqual([false, false, false, false]);
  expect(drawn(toRest, "slur")).toBe(0);
  // Over a rest it goes on to the note after it.
  const overRest = quarters(["pitched"], 1, (index) => (index === 0 ? { slur: true } : index === 1 ? { slur: true, notes: {} } : {}));
  expect(beatsIn(overRest).map((beat) => beat.isLegatoOrigin)).toEqual([true, true, false, false]);
  expect(drawn(overRest, "slur")).toBe(1);
});

test("a hairpin is drawn under the beats in a row that have it, one alone too, each kind its own; a grace chord between them does not break it", () => {
  const under = (kinds: Record<number, "crescendo" | "decrescendo">, graceOn = -1) =>
    quarters(["pitched"], 1, (index) => ({ ...(kinds[index] && { hairpin: kinds[index] }), ...(index === graceOn && { grace: chord("acciaccatura") }) }));
  const both = under({ 0: "crescendo", 1: "crescendo", 2: "decrescendo" });
  expect(beatsIn(both).map((beat) => beat.crescendo)).toEqual([CrescendoType.Crescendo, CrescendoType.Crescendo, CrescendoType.Decrescendo, CrescendoType.None]);
  expect(drawn(both, "hairpin")).toBe(2);
  expect(drawn(under({ 1: "crescendo" }), "hairpin")).toBe(1);
  expect(drawn(under({ 0: "crescendo", 1: "crescendo", 2: "crescendo" }, 1), "hairpin")).toBe(1);
  expect(drawn(under({ 0: "crescendo", 2: "crescendo" }), "hairpin")).toBe(2);
});

test("accent, marcato and tenuto are each an accentuation of their own, drawn as such", () => {
  for (const [mark, accentuated] of [["accent", AccentuationType.Normal], ["marcato", AccentuationType.Heavy], ["tenuto", AccentuationType.Tenuto]] as const) {
    const json = quarters(["pitched"], 1, (index) => (index === 1 ? { notes: { n72: { [mark]: true } } } : {}));
    expect(beatsIn(json).map((beat) => beat.notes[0]!.accentuated), mark).toEqual([AccentuationType.None, accentuated, AccentuationType.None, AccentuationType.None]);
    for (const look of ["accent", "marcato", "tenuto"] as const) expect(drawn(json, look), `${mark}: ${look}`).toBe(look === mark ? 1 : 0);
  }
});

test("a fermata holds the band: whichever part it is written in, it is drawn once on each staff with a beat there, over a grace chord too", () => {
  for (const written of [0, 1]) {
    const json = quarters(["pitched", "fretted"], 1, (index, part) => (index === 1 && part === written ? { fermata: true, ...(written === 0 && { grace: chord("acciaccatura") }) } : {}));
    for (const part of [0, 1]) {
      const beats = beatsIn(json, part).filter((beat) => beat.graceType === GraceType.None);
      expect(beats.map((beat) => beat.fermata !== null), `written in ${written}, seen in ${part}`).toEqual([false, true, false, false]);
    }
    expect(drawn(json, "fermata")).toBe(2);
  }
});

test("a fermata on a rest, and at the start of a bar another part has nothing in, is drawn there as well", () => {
  const json = quarters(["pitched", "pitched"], 1, (index, part) => (index === 0 && part === 0 ? { fermata: true, notes: {} } : {}));
  json.parts[1]!.content[json.bars[0]!.id] = { "0:0": [] };
  expect(drawn(json, "fermata")).toBe(2);
});

test("on a tablature alphaTab draws hairpins and fermatas, but neither slurs nor accents: an upgrade that does shows here", () => {
  const json = quarters(["fretted"], 1, () => ({ slur: true, hairpin: "crescendo", fermata: true, notes: { s2: { fret: 3, accent: true } } }));
  expect(beatsIn(json).map((beat) => beat.isLegatoOrigin)).toEqual([true, true, true, false]);
  expect((["hairpin", "fermata", "slur", "accent"] as const).map((look) => drawn(json, look))).toEqual([1, 4, 0, 0]);
});
