// The shape of a score as plain data (docs/spec/schema.md, docs/adr/0007): what is legal and every limit.
import fc from "fast-check";
import { expect, test } from "vitest";

import { importedScoreSchema, MAX_BARS, MAX_IMPORT_BYTES, MAX_NON_PERCUSSION_PARTS, MAX_PARTS, SCHEMA_VERSION, type ScoreJSON, scoreSchema, type Tuplet } from "../src/index";
import { fraction, score } from "./arbitraries";

test("every legal score passes the schema", () => {
  fc.assert(
    fc.property(score(), (json) => {
      const parsed = scoreSchema.safeParse(json);
      expect(parsed.error?.issues ?? []).toEqual([]);
    }),
    { numRuns: 300 },
  );
});

/** A small legal score with one part of each kind; every case below breaks one rule of it. */
function band(): ScoreJSON {
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Demo",
    artist: "The Band",
    bars: [
      { id: "b1", timeSig: { numerator: 4, denominator: 4 }, tempo: 120, anacrusis: true },
      { id: "b2", timeSig: { numerator: 3, denominator: 4 }, keySig: { fifths: -3, mode: "minor" }, repeatStart: true, repeatEnd: 2, voltas: [1, 2], section: "Verse" },
    ],
    parts: [
      {
        id: "gtr",
        name: "Guitar",
        kind: "fretted",
        tuning: [64, 59, 55, 50, 45, 40],
        capo: 0,
        program: 25,
        staves: [{ clef: "tab" }],
        content: {
          b1: { "0:0": [{ at: "0", value: 4, dots: 0, notes: { s6: { fret: 3, palmMute: true }, s5: { dead: true, tenuto: true } }, stroke: "down", slap: true, fermata: true, slur: true }] },
          b2: { "0:0": [] },
        },
      },
      {
        id: "drm",
        name: "Drums",
        kind: "percussion",
        tuning: [],
        capo: 0,
        program: 0,
        staves: [{ clef: "neutral" }],
        content: { b1: { "0:0": [{ at: "0", value: 8, dots: 1, notes: { p36: {}, p127: { ghost: true } } }], "0:1": [{ at: "0", value: 2, dots: 0, notes: { p44: {} } }] }, b2: { "0:0": [] } },
      },
      {
        id: "key",
        name: "Keys",
        kind: "pitched",
        tuning: [],
        capo: 0,
        program: 0,
        staves: [{ clef: "treble" }, { clef: "bass" }],
        content: {
          b1: { "0:0": [{ at: "0", value: 4, dots: 0, tuplet: { actual: 3, normal: 2, start: "0", end: "1/2" }, notes: { n61: { spell: "Db", tie: true, marcato: true } }, lyric: "", lyric3: "la-", text: "Solo", chord: { name: "Dm7", diagram: { frets: [1, 1, 2, 0, -1, -1], firstFret: 1, barres: [1] } }, hairpin: "crescendo", grace: { type: "acciaccatura", notes: { n59: { spell: "B" } } } }], "1:0": [] },
          b2: { "0:0": [], "1:0": [], "1:1": [{ at: "0", value: 1, dots: 0, notes: { n0: {} }, dynamic: "ff" }] },
        },
      },
    ],
  };
}

type Part = ScoreJSON["parts"][number];
const guitar = (json: ScoreJSON) => json.parts[0] as Extract<Part, { kind: "fretted" }>;
const drums = (json: ScoreJSON) => json.parts[1] as Extract<Part, { kind: "percussion" }>;
const keys = (json: ScoreJSON) => json.parts[2] as Extract<Part, { kind: "pitched" }>;
const beatOf = (part: Part, bar = "b1", voice = "0:0") => part.content[bar]![voice]![0]!;
const diagramOf = (json: ScoreJSON) => beatOf(keys(json)).chord!.diagram!;
/** Make a part of each kind so that the score holds more of them. */
const copies = (part: Part, count: number, prefix: string) => Array.from({ length: count }, (_, index) => ({ ...part, id: `${prefix}${index}`, content: {} }));

test("the band itself is legal", () => {
  expect(scoreSchema.safeParse(band()).error?.issues ?? []).toEqual([]);
});

const broken: [string, (json: ScoreJSON) => void][] = [
  // meta
  ["a title of 101 characters", (json) => void (json.title = "a".repeat(101))],
  ["a title of 51 emoji (102 UTF-16 units)", (json) => void (json.title = "😀".repeat(51))],
  ["an artist of 101 characters", (json) => void (json.artist = "a".repeat(101))],
  ["an empty artist", (json) => void (json.artist = "")],
  ["a schema version that is not an integer", (json) => void (json.schemaVersion = 1.5)],
  // bars
  ["two bars with the same id", (json) => void (json.bars[1]!.id = "b1")],
  // A bar id is a key of the content of every part, and zod's records drop this one.
  [
    "a bar whose id is __proto__",
    (json) => {
      json.bars[1]!.id = "__proto__";
      for (const part of json.parts) delete part.content.b2;
    },
  ],
  ["a numerator of 33", (json) => void (json.bars[0]!.timeSig.numerator = 33)],
  ["a numerator of 0", (json) => void (json.bars[0]!.timeSig.numerator = 0)],
  ["a denominator of 3", (json) => void (json.bars[0]!.timeSig.denominator = 3 as 4)],
  ["a denominator of 64", (json) => void (json.bars[0]!.timeSig.denominator = 64 as 4)],
  ["a tempo of 19", (json) => void (json.bars[0]!.tempo = 19)],
  ["a tempo of 401", (json) => void (json.bars[0]!.tempo = 401)],
  ["a key of eight sharps", (json) => void (json.bars[1]!.keySig = { fifths: 8, mode: "major" })],
  ["a key of eight flats", (json) => void (json.bars[1]!.keySig = { fifths: -8, mode: "minor" })],
  ["a key in a mode other than major or minor", (json) => void (json.bars[1]!.keySig = { fifths: 0, mode: "dorian" as "major" })],
  ["a repeat played once", (json) => void (json.bars[1]!.repeatEnd = 1)],
  ["a repeat played 33 times", (json) => void (json.bars[1]!.repeatEnd = 33)],
  ["a repeat start that is not true", (json) => void (json.bars[1]!.repeatStart = false as true)],
  ["no volta in the list", (json) => void (json.bars[1]!.voltas = [])],
  ["voltas out of order", (json) => void (json.bars[1]!.voltas = [2, 1])],
  ["the same volta twice", (json) => void (json.bars[1]!.voltas = [1, 1])],
  ["a ninth volta", (json) => void (json.bars[1]!.voltas = [9])],
  ["a section of 65 characters", (json) => void (json.bars[1]!.section = "a".repeat(65))],
  ["an empty section", (json) => void (json.bars[1]!.section = "")],
  ["a pickup bar that is not the first", (json) => void (json.bars[1]!.anacrusis = true)],
  ["content for a bar that is not in the score", (json) => void (guitar(json).content.gone = { "0:0": [] })],
  // parts
  ["two parts with the same id", (json) => void (json.parts[1]!.id = "gtr")],
  ["a part name of 65 characters", (json) => void (json.parts[0]!.name = "a".repeat(65))],
  ["a part of an unknown kind", (json) => void (json.parts[0]!.kind = "brass" as "fretted")],
  ["a fretted part of three strings", (json) => void (guitar(json).tuning = [64, 59, 55])],
  ["a fretted part of eight strings", (json) => void (guitar(json).tuning = [64, 59, 55, 50, 45, 40, 35, 30])],
  ["an open string above MIDI 127", (json) => void (guitar(json).tuning[0] = 128)],
  ["a capo on fret 25", (json) => void (guitar(json).capo = 25)],
  ["a program of 128", (json) => void (guitar(json).program = 128)],
  ["a fretted part in standard notation", (json) => void (guitar(json).staves = [{ clef: "treble" as "tab" }])],
  ["drums with a tuning", (json) => void (drums(json).tuning = [36] as unknown as [])],
  ["drums with a capo", (json) => void (drums(json).capo = 1 as 0)],
  ["drums on a program other than 0", (json) => void (drums(json).program = 1 as 0)],
  ["a pitched part with a capo", (json) => void (keys(json).capo = 2 as 0)],
  ["a pitched part of three staves", (json) => void keys(json).staves.push({ clef: "treble" })],
  ["a pitched part with no staff", (json) => void (keys(json).staves = [])],
  ["a pitched part in tablature", (json) => void (keys(json).staves[0] = { clef: "tab" as "treble" })],
  // voices
  ["a voice on a staff the part does not have", (json) => void (guitar(json).content.b1!["1:0"] = [])],
  ["a third voice", (json) => void (guitar(json).content.b1!["0:2"] = [])],
  ["a voice key that is not staff:voice", (json) => void (guitar(json).content.b1!.main = [])],
  ["a voice whose beats are not in order", (json) => void guitar(json).content.b1!["0:0"]!.unshift({ at: "1/2", value: 4, dots: 0, notes: {} })],
  ["two beats at the same position", (json) => void guitar(json).content.b1!["0:0"]!.push({ at: "0", value: 8, dots: 0, notes: {} })],
  // beats
  ["a beat at no position", (json) => void delete (beatOf(guitar(json)) as { at?: string }).at],
  ["a position that is not in lowest terms", (json) => void (beatOf(guitar(json)).at = "2/8")],
  ["a position before the bar", (json) => void (beatOf(guitar(json)).at = "-1/4")],
  ["a position no beat can start at (a thirteenth)", (json) => void (beatOf(guitar(json)).at = "1/13")],
  ["an empty position", (json) => void (beatOf(guitar(json)).at = "")],
  ["a position written as a number", (json) => void (beatOf(guitar(json)).at = 0 as unknown as string)],
  ["a note value of 3", (json) => void (beatOf(guitar(json)).value = 3 as 4)],
  ["three dots", (json) => void (beatOf(guitar(json)).dots = 3 as 2)],
  ["a tuplet of 3 in the time of 3", (json) => void (beatOf(guitar(json)).tuplet = { actual: 3, normal: 3, start: "0", end: "1/4" })],
  ["a tuplet in the time of 0", (json) => void (beatOf(guitar(json)).tuplet = { actual: 3, normal: 0, start: "0", end: "1/4" })],
  ["a tuplet in the time of 13", (json) => void (beatOf(guitar(json)).tuplet = { actual: 12, normal: 13, start: "0", end: "1/4" })],
  ["a tuplet of 13", (json) => void (beatOf(guitar(json)).tuplet = { actual: 13, normal: 8, start: "0", end: "1/4" })],
  ["a tuplet that does not say its time", (json) => void (beatOf(guitar(json)).tuplet = { actual: 3, normal: 2 } as Tuplet)],
  ["a tuplet from no position on", (json) => void (beatOf(guitar(json)).tuplet = { actual: 3, normal: 2, start: "-1/4", end: "1/4" })],
  ["slap and pop on the same beat", (json) => void (beatOf(guitar(json)).pop = true)],
  ["a stroke on a drum beat", (json) => void (beatOf(drums(json)).stroke = "up")],
  ["a lyric of 33 characters", (json) => void (beatOf(keys(json)).lyric = "a".repeat(33))],
  ["a lyric of 33 characters in the fourth verse", (json) => void (beatOf(guitar(json)).lyric4 = "a".repeat(33))],
  ["a chord symbol with no name", (json) => void (beatOf(keys(json)).chord!.name = "")],
  ["a chord name of 33 characters", (json) => void (beatOf(keys(json)).chord!.name = "a".repeat(33))],
  ["a chord diagram of three strings", (json) => void (diagramOf(json).frets = [1, 1, 2])],
  ["a chord diagram of eight strings", (json) => void (diagramOf(json).frets = [1, 1, 1, 1, 1, 1, 1, 1])],
  ["a chord diagram with no string played", (json) => void (beatOf(keys(json)).chord!.diagram = { frets: [-1, -1, -1, -1], firstFret: 1 })],
  ["a chord diagram with a fret of -2", (json) => void (diagramOf(json).frets[0] = -2)],
  ["a chord diagram with a fret past the five it shows", (json) => void (diagramOf(json).frets[3] = 6)],
  ["a chord diagram with a fret before the first it shows", (json) => void (diagramOf(json).firstFret = 2)],
  ["a chord diagram from fret 0 on", (json) => void (diagramOf(json).firstFret = 0)],
  ["a barre one string is on", (json) => void (diagramOf(json).barres = [2])],
  ["barres out of order", (json) => void (beatOf(keys(json)).chord!.diagram = { frets: [1, 1, 3, 3], firstFret: 1, barres: [3, 1] })],
  ["the same barre twice", (json) => void (diagramOf(json).barres = [1, 1])],
  ["a beat text of 65 characters", (json) => void (beatOf(keys(json)).text = "a".repeat(65))],
  ["an empty beat text", (json) => void (beatOf(keys(json)).text = "")],
  ["a dynamic of fff", (json) => void (beatOf(keys(json)).dynamic = "fff" as "ff")],
  ["a fermata marked false", (json) => void (beatOf(keys(json)).fermata = false as true)],
  ["a hairpin of an unknown kind", (json) => void (beatOf(keys(json)).hairpin = "diminuendo" as "decrescendo")],
  ["a slur marked false", (json) => void (beatOf(keys(json)).slur = false as true)],
  ["a grace chord of an unknown type", (json) => void (beatOf(keys(json)).grace!.type = "grace" as "acciaccatura")],
  ["a grace chord with no note", (json) => void (beatOf(keys(json)).grace!.notes = {})],
  ["a grace note of another kind of part", (json) => void (beatOf(keys(json)).grace!.notes = { s1: { fret: 3 } })],
  ["a grace note on a string the part does not have", (json) => void (beatOf(guitar(json)).grace = { type: "appoggiatura", notes: { s7: { fret: 3 } } })],
  ["a grace note with a field its kind of part does not have", (json) => void (beatOf(keys(json)).grace!.notes.n59 = { fret: 3 })],
  // notes
  ["a note on string 7 of a six-string guitar", (json) => void (beatOf(guitar(json)).notes.s7 = { fret: 0 })],
  ["a note on string 0", (json) => void (beatOf(guitar(json)).notes.s0 = { fret: 0 })],
  ["a string key with a leading zero", (json) => void (beatOf(guitar(json)).notes.s01 = { fret: 0 })],
  ["a pitch key on a guitar", (json) => void (beatOf(guitar(json)).notes.n60 = {})],
  ["drum piece 128", (json) => void (beatOf(drums(json)).notes.p128 = {})],
  ["pitch 128", (json) => void (beatOf(keys(json)).notes.n128 = {})],
  ["fret 37", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 37 })],
  ["a fretted note with no fret that is not dead", (json) => void (beatOf(guitar(json)).notes.s6 = { palmMute: true })],
  ["a bend of five semitones", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 5, bend: { type: "bend", semitones: 5 } })],
  ["a bend of no semitones", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 5, bend: { type: "bend", semitones: 0 } })],
  ["a bend of a semitone and a half", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 5, bend: { type: "bend", semitones: 1.5 } })],
  ["a bend with no semitones given", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 5, bend: { type: "bend" } as never })],
  ["a bend of an unknown shape", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 5, bend: { type: "release" as "bend", semitones: 2 } })],
  ["a bend on a pitched note", (json) => void (beatOf(keys(json)).notes.n61 = { bend: { type: "bend", semitones: 2 } })],
  ["a slide of an unknown kind", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 5, slideOut: "down" as "shift" })],
  ["a harmonic of an unknown kind", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 12, harmonic: "tap" as "natural" })],
  ["a harmonic on a pitched note", (json) => void (beatOf(keys(json)).notes.n61 = { harmonic: "natural" })],
  ["a dead note marked false", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 5, dead: false as true })],
  ["a fret on a drum", (json) => void (beatOf(drums(json)).notes.p36 = { fret: 1 })],
  ["a palm mute on a drum", (json) => void (beatOf(drums(json)).notes.p36 = { palmMute: true })],
  ["palm mute on a pitched note", (json) => void (beatOf(keys(json)).notes.n61 = { palmMute: true })],
  ["a spelling on a guitar note", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 3, spell: "G" })],
  ["a tenuto on a drum", (json) => void (beatOf(drums(json)).notes.p36 = { tenuto: true })],
  ["a marcato marked false", (json) => void (beatOf(drums(json)).notes.p36 = { marcato: false as true })],
  ["an accent and a marcato on one note", (json) => void (beatOf(drums(json)).notes.p36 = { accent: true, marcato: true })],
  ["an accent and a tenuto on one note", (json) => void (beatOf(guitar(json)).notes.s6 = { fret: 3, accent: true, tenuto: true })],
  ["a marcato and a tenuto on one grace note", (json) => void (beatOf(keys(json)).grace!.notes.n59 = { marcato: true, tenuto: true })],
  ["the spelling H", (json) => void (beatOf(keys(json)).notes.n61 = { spell: "H" })],
  ["a spelling with three sharps", (json) => void (beatOf(keys(json)).notes.n61 = { spell: "C###" })],
];

test.each(broken)("the schema rejects %s", (_, breakIt) => {
  const json = band();
  breakIt(json);
  expect(scoreSchema.safeParse(json).success).toBe(false);
});

const crowded: [string, (json: ScoreJSON) => void][] = [
  [`more than ${MAX_BARS} bars`, (json) => void (json.bars = Array.from({ length: MAX_BARS + 1 }, (_, index) => ({ id: `b${index}`, timeSig: { numerator: 4, denominator: 4 } })))],
  ["17 parts", (json) => void json.parts.push(...copies(drums(json), 14, "d"))],
  ["16 parts that are not drums", (json) => void (json.parts = [...copies(guitar(json), 8, "g"), ...copies(keys(json), 8, "k")])],
];

test.each(crowded)("a score to import may not have %s; a version may (members adding at the same time)", (_, crowd) => {
  const json = band();
  crowd(json);
  expect(importedScoreSchema.safeParse(json).success).toBe(false);
  expect(scoreSchema.safeParse(json).success).toBe(true);
});

test("the band is a legal score to import, at the limits included", () => {
  const json = band();
  json.parts.push(...copies(guitar(json), 12, "g"), ...copies(keys(json), 1, "k"));
  json.bars.push(...Array.from({ length: MAX_BARS - json.bars.length }, (_, index) => ({ id: `more${index}`, timeSig: { numerator: 4, denominator: 4 as const } })));
  expect(json.parts.filter((part) => part.kind !== "percussion")).toHaveLength(MAX_NON_PERCUSSION_PARTS);
  expect([json.parts.length, json.bars.length]).toEqual([MAX_PARTS, MAX_BARS]);
  expect(importedScoreSchema.safeParse(json).error?.issues ?? []).toEqual([]);
});

test("lengths are counted in UTF-16 code units, at the limit included", () => {
  const json = band();
  json.title = "a".repeat(100);
  json.artist = "😀".repeat(50);
  json.bars[1]!.section = "😀".repeat(32);
  beatOf(keys(json)).lyric = "a".repeat(32);
  beatOf(keys(json)).chord!.name = "😀".repeat(16);
  expect(scoreSchema.safeParse(json).success).toBe(true);
});

test("a chord symbol and lyrics are legal on every kind of part, and a diagram for other strings than its part has", () => {
  const json = band();
  for (const part of [guitar(json), drums(json)]) Object.assign(beatOf(part), { chord: { name: "C", diagram: { frets: [0, 1, 0, 2], firstFret: 1 } }, lyric: "la", lyric4: "" });
  expect(scoreSchema.parse(json)).toEqual(json);
});

test("fields the schema does not know are left out, not refused", () => {
  const json = band() as ScoreJSON & { composer: string };
  json.composer = "Someone";
  beatOf(guitar(json)).notes.s6 = { fret: 3, futureTechnique: true } as never;
  const parsed = scoreSchema.parse(json);
  expect(parsed).not.toHaveProperty("composer");
  expect(beatOf(parsed.parts[0]!).notes.s6).toEqual({ fret: 3 });
});

test("beats that overlap, and beats past the end of their bar, are legal: a flag, not an error", () => {
  const json = band();
  const rest = { dots: 0, notes: {} } as const;
  // Over one another; past the end of a bar of 4/4, and right at it; a bar away; and none at the start.
  guitar(json).content.b1!["0:0"] = [{ at: "1/8", value: 1, ...rest }, { at: "1/4", value: 4, ...rest }, { at: "1", value: 4, ...rest }, { at: "9/4", value: 4, ...rest }];
  expect(scoreSchema.safeParse(json).error?.issues ?? []).toEqual([]);
});

test("the order of the beats is that of their positions, not that of their keys as text", () => {
  const json = band();
  const rest = { value: 16, dots: 0, notes: {} } as const;
  guitar(json).content.b1!["0:0"] = ["0", "1/12", "1/8", "3/16", "1/4", "5/16", "1"].map((at) => ({ at, ...rest }));
  expect(scoreSchema.safeParse(json).error?.issues ?? []).toEqual([]);
});

/** A legal score of 1000 bars whose beats carry 64 CJK characters of text each (3 bytes apiece in UTF-8). */
function wordy(beatsPerBar: number): ScoreJSON {
  const bars = Array.from({ length: MAX_BARS }, (_, index) => ({ id: `b${index}`, timeSig: { numerator: 4, denominator: 4 as const } }));
  const beats = Array.from({ length: beatsPerBar }, (_, index) => ({ at: fraction(index, 64), value: 64 as const, dots: 0 as const, notes: {}, text: "譜".repeat(64) }));
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Wordy",
    bars,
    parts: [{ id: "gtr", name: "Guitar", kind: "fretted", tuning: [64, 59, 55, 50, 45, 40], capo: 0, program: 25, staves: [{ clef: "tab" }], content: Object.fromEntries(bars.map(({ id }) => [id, { "0:0": beats }])) }],
  };
}

test("a score to import may take up to 5 MB once serialized, counted in UTF-8 bytes", () => {
  const large = wordy(22);
  // Every character is one byte but the 64 CJK characters of each beat, three bytes each.
  const characters = JSON.stringify(large).length;
  const bytes = characters + 2 * 64 * 22 * MAX_BARS;
  // Over 5 MB in UTF-8, though under it counted in JavaScript characters.
  expect(bytes).toBeGreaterThan(MAX_IMPORT_BYTES);
  expect(characters).toBeLessThan(MAX_IMPORT_BYTES);
  expect(scoreSchema.safeParse(large).success).toBe(true);
  expect(importedScoreSchema.safeParse(large).success).toBe(false);
  expect(importedScoreSchema.safeParse(wordy(20)).success).toBe(true);
});
