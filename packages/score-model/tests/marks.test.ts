// The marks of a score one at a time (docs/spec/commands.md, 5.10): which there are at a beat, and
// taking one away. That each is drawn where it is found: packages/score-render/tests/marks.test.ts.
import { expect, test } from "vitest";

import {
  type BarJSON,
  type BeatJSON,
  cursorOfMark,
  docToJson,
  jsonToDoc,
  type Mark,
  type MarkKind,
  markNow,
  type NoteJSON,
  readMarks,
  removeMark,
  sameMark,
  SCHEMA_VERSION,
  type ScoreJSON,
  voiceKeys,
} from "../src/index";
import { transactionsOf, undoOf } from "./support";

type Fields = Partial<Omit<BeatJSON, "notes" | "at">>;
const beats = (...all: [BeatJSON["notes"], Fields?][]): BeatJSON[] => all.map(([notes, more], index) => ({ at: ["0", "1/4", "1/2", "3/4"][index]!, value: 4, dots: 0, notes, ...more }));
const on = (fret: number, more: NoteJSON = {}, string = 3): BeatJSON["notes"] => ({ [`s${string}`]: { fret, ...more } });
const n = (midi: number, more: NoteJSON = {}): BeatJSON["notes"] => ({ [`n${midi}`]: { spell: "C", ...more } });
const triplet = { actual: 3, normal: 2, start: "0", end: "1/4" };

const TIME: BarJSON["timeSig"] = { numerator: 4, denominator: 4 };

/** A guitar and a singer with two voices: every kind of mark there is. */
const every = (): ScoreJSON => docToJson(jsonToDoc({
  schemaVersion: SCHEMA_VERSION,
  title: "Marks",
  bars: [
    { id: "b0", timeSig: TIME, section: "Intro", keySig: { fifths: 2, mode: "major" }, repeatStart: true },
    { id: "b1", timeSig: TIME, voltas: [1, 2], tempo: 90 },
    { id: "b2", timeSig: TIME, voltas: [1, 2], repeatEnd: 3, keySig: { fifths: 2, mode: "minor" } },
    { id: "b3", timeSig: { numerator: 3, denominator: 4 }, voltas: [3] },
  ],
  parts: [
    {
      id: "guitar",
      name: "Guitar",
      kind: "fretted",
      tuning: [64, 59, 55, 50, 45, 40],
      capo: 0,
      program: 27,
      staves: [{ clef: "tab" }],
      content: {
        b0: { "0:0": beats([on(5, { legato: true }), { dynamic: "f", text: "Solo", chord: { name: "Am" }, stroke: "down" }], [on(7, { legato: true })], [on(5, { slideOut: "legato" })], [on(3, { bend: { type: "bend", semitones: 2 }, slideIn: "inBelow" })]) },
        b1: { "0:0": beats([on(5, { letRing: true }), { slap: true }], [{}], [on(4, { letRing: true }), { pop: true }], [on(7, { palmMute: true })]) },
        b2: { "0:0": beats([{ ...on(7), ...on(5, {}, 2) }], [{ ...on(5, { tie: true }, 2), ...on(7, { tie: true }) }, { fermata: true }], [on(4, { vibrato: true })], [on(12, { harmonic: "natural", tap: true })]) },
      },
    },
    {
      id: "singer",
      name: "Singer",
      kind: "pitched",
      tuning: [],
      capo: 0,
      program: 0,
      staves: [{ clef: "treble" }],
      content: {
        b0: {
          "0:0": beats([n(72, { staccato: true, accent: true }), { slur: true, lyric: "Hel-", lyric2: "Good", lyric3: "Fare", lyric4: "So", hairpin: "crescendo" }], [n(74, { tenuto: true }), { slur: true, lyric: "lo", hairpin: "crescendo" }], [n(76, { marcato: true })], [n(77), { grace: { type: "acciaccatura", notes: n(76) } }]),
          "0:1": beats([n(60), { text: "two" }]),
        },
        b1: {
          "0:0": (["0", "1/12", "1/6"] as const).map((at) => ({ at, value: 8, dots: 0, tuplet: triplet, notes: n(72) })),
        },
        // At the time of the guitar's.
        b2: { "0:0": beats([n(72)], [n(72), { fermata: true }]) },
      },
    },
  ],
}));
const EVERY = every();

function marksOf(json: ScoreJSON): Mark[] {
  const marks = readMarks(json);
  return json.parts.flatMap((part) =>
    voiceKeys(part.staves.length).flatMap((voice) =>
      json.bars.flatMap(({ id: barId }) => [...new Set(["0", ...(part.content[barId]?.[voice] ?? []).map(({ at }) => at)])].flatMap((at) => marks.at({ partId: part.id, barId, voice, at }))),
    ),
  );
}
const guitar = (kind: MarkKind, barId: string, at: string, more: Partial<Mark> = {}): Mark => ({ partId: "guitar", barId, voice: "0:0", at, kind, ...more });
const singer = (kind: MarkKind, barId: string, at: string, more: Partial<Mark> = {}): Mark => ({ ...guitar(kind, barId, at, more), partId: "singer" });

/** The marks, those drawn on every staff once. */
const once = (all: Mark[]): Mark[] => all.filter((mark, index) => all.findIndex((other) => sameMark(other, mark)) === index);
const said = ({ partId, barId, voice, at, kind, key }: Mark) => [kind, partId, barId, voice, at, key].filter((each) => each !== undefined).join(" ");

test("a beat has its marks in one order: what is written on the bar, on the beat, on its notes; one over several beats at the first", () => {
  const marks = readMarks(EVERY);
  const kindsAt = (partId: string, barId: string, at: string, voice = "0:0") => marks.at({ partId, barId, voice, at }).map(({ kind, key }) => (key ? `${kind} ${key}` : kind));
  expect(kindsAt("guitar", "b0", "0")).toEqual(["clef", "section", "tempo", "timeSig", "repeatStart", "dynamic", "chord", "text", "stroke", "legato"]);
  expect(kindsAt("guitar", "b0", "1/4")).toEqual(["legato"]);
  expect(kindsAt("guitar", "b0", "3/4")).toEqual(["slideIn s3", "bend s3"]);
  expect(kindsAt("singer", "b0", "0")).toEqual(["clef", "section", "tempo", "keySig", "timeSig", "repeatStart", "hairpin", "slur", "lyric", "lyric2", "lyric3", "lyric4", "staccato", "accent"]);
  expect(kindsAt("singer", "b1", "0")).toEqual(["tempo", "voltas", "tuplet"]);
  // The same key again is not drawn, and the bracket is the one from the bar before.
  expect(kindsAt("singer", "b2", "0")).toEqual(["repeatEnd"]);
  expect(kindsAt("guitar", "b2", "1/4")).toEqual(["fermata", "tie s2", "tie s3"]);
});

test("a mark is found from any beat it is on, and named by the first; one that is not there is none", () => {
  const { now, beatsOf, barsOf } = readMarks(EVERY);
  expect(now(singer("slur", "b0", "1/4"))).toEqual(singer("slur", "b0", "0"));
  expect(now(singer("tuplet", "b1", "1/6"))).toEqual(singer("tuplet", "b1", "0"));
  expect(now(guitar("letRing", "b1", "1/2"))).toEqual(guitar("letRing", "b1", "0"));
  expect(now(guitar("voltas", "b2", "0"))).toEqual(guitar("voltas", "b1", "0"));
  expect(beatsOf(guitar("letRing", "b1", "0")).map(({ at }) => at)).toEqual(["0", "1/2"]);
  expect(barsOf(guitar("voltas", "b1", "0"))).toEqual(["b1", "b2"]);
  for (const gone of [singer("slur", "b0", "1/2"), guitar("dynamic", "b1", "0"), guitar("tie", "b2", "1/4", { key: "s1" }), guitar("dynamic", "b9", "0"), singer("repeatEnd", "b1", "0"), { ...guitar("text", "b0", "0"), partId: "nobody" }]) {
    expect(now(gone), said(gone)).toBeNull();
  }
  // What a TAB is not drawn with.
  const accented = every();
  accented.parts[0]!.content["b0"]!["0:0"]![0]!.notes["s3"]!.accent = true;
  expect(readMarks(accented).now(guitar("accent", "b0", "0"))).toBeNull();
});

test("each mark is taken away by itself, one command that one undo takes back; the notes stay, and the other marks", () => {
  const all = once(marksOf(EVERY));
  expect([...new Set(all.map(({ kind }) => kind))]).toHaveLength(37);
  for (const mark of all.filter(({ kind, barId }) => !["clef", "timeSig", "tuplet"].includes(kind) && !(kind === "tempo" && barId === "b0"))) {
    const doc = jsonToDoc(EVERY);
    const undo = undoOf(doc);
    const changes = transactionsOf(doc);
    expect(removeMark(doc, docToJson(doc), mark), said(mark)).toBeNull();
    expect(changes.count, said(mark)).toBe(1);
    const left = once(marksOf(docToJson(doc)));
    // A repeat taken away leaves its voltas; a key of the bar after says itself again.
    const expected = all.filter((other) => !sameMark(other, mark));
    expect(left.map(said), said(mark)).toEqual(mark.kind === "keySig" ? [...expected, singer("keySig", "b2", "0")].map(said).sort(byOrderOf(left)) : expected.map(said));
    const notes = (score: ScoreJSON) => score.parts.map(({ content }) => Object.values(content).map((voices) => Object.values(voices).map((each) => each.map(({ at, value, notes: own }) => [at, value, Object.entries(own).map(([key, { fret }]) => [key, fret])]))));
    expect(notes(docToJson(doc)), said(mark)).toEqual(notes(EVERY));
    undo.undo();
    expect(docToJson(doc), said(mark)).toEqual(EVERY);
    expect(undo.canUndo()).toBe(false);
  }
});
/** In the order these are in. */
function byOrderOf(left: Mark[]) {
  const order = left.map(said);
  return (a: string, b: string) => order.indexOf(a) - order.indexOf(b);
}

test("a tuplet goes with its notes, as in MuseScore: a rest as long stays", () => {
  const doc = jsonToDoc(EVERY);
  const undo = undoOf(doc);
  expect(removeMark(doc, docToJson(doc), singer("tuplet", "b1", "0"))).toBeNull();
  expect(docToJson(doc).parts[1]!.content["b1"]!["0:0"]).toEqual([{ at: "0", value: 4, dots: 0, notes: {} }]);
  undo.undo();
  expect(docToJson(doc).parts[1]!.content["b1"]!["0:0"]).toHaveLength(3);
});

test("what has to be there stays, and says why: the time signature, the clef, a tempo nobody wrote", () => {
  const doc = jsonToDoc(EVERY);
  const changes = transactionsOf(doc);
  const refused = (mark: Mark) => removeMark(doc, docToJson(doc), mark);
  expect(refused(guitar("timeSig", "b3", "0"))).toBe("timeSigStays");
  expect(refused(singer("clef", "b0", "0"))).toBe("clefStays");
  expect(refused(singer("tempo", "b0", "0"))).toBe("tempoStays");
  expect(changes.count).toBe(0);
  expect(refused(singer("tempo", "b1", "0"))).toBeNull();
  expect(docToJson(doc).bars[1]!.tempo).toBeUndefined();
});

test("a fermata goes from every part at its time but those the member does not see", () => {
  const written = (score: ScoreJSON) => score.parts.map(({ content }) => content["b2"]!["0:0"]![1]!.fermata === true);
  const doc = jsonToDoc(EVERY);
  removeMark(doc, docToJson(doc), singer("fermata", "b2", "1/4"));
  expect(written(docToJson(doc))).toEqual([false, false]);
  const other = jsonToDoc(EVERY);
  expect(removeMark(other, docToJson(other), singer("fermata", "b2", "1/4"), ["guitar"])).toBeNull();
  expect(written(docToJson(other))).toEqual([true, false]);
  // It is drawn on the singer's staff all the same, and is another's.
  expect(removeMark(other, docToJson(other), singer("fermata", "b2", "1/4"), ["guitar"])).toBe("fermataHidden");
});

test.each(["palmMute", "letRing", "vibrato"] as const)("a line of %s is one mark over notes with and without a harmonic, and goes as one", (kind) => {
  const score = every();
  delete score.parts[0]!.content["b1"];
  score.parts[0]!.content["b2"]!["0:0"] = beats([on(5, { [kind]: true })], [on(7, { [kind]: true, harmonic: "natural" })], [on(9, { [kind]: true, harmonic: "pinch" })], [on(5)]);
  const line = guitar(kind, "b2", "0");
  const marks = readMarks(score);
  expect(marks.beatsOf(line).map(({ at }) => at)).toEqual(["0", "1/4", "1/2"]);
  expect(marks.now(guitar(kind, "b2", "1/2"))).toEqual(line);
  expect(marksOf(score).filter((mark) => mark.barId === "b2" && mark.partId === "guitar").map(({ kind: each, at }) => `${each} ${at}`)).toEqual(expect.arrayContaining(["harmonic 1/4", "harmonic 1/2"]));
  const doc = jsonToDoc(score);
  removeMark(doc, docToJson(doc), guitar(kind, "b2", "1/2"));
  expect(docToJson(doc).parts[0]!.content["b2"]!["0:0"]!.flatMap(({ notes }) => Object.values(notes).map((note) => note[kind]))).toEqual([undefined, undefined, undefined, undefined]);
});

test.each([
  ["legato", { legato: true }],
  ["harmonic", { harmonic: "natural" }],
] as const)("of a row of %s each is a mark by itself, and goes alone", (kind, field) => {
  const score = every();
  delete score.parts[0]!.content["b1"];
  score.parts[0]!.content["b2"]!["0:0"] = beats([on(5, field)], [on(7, field)], [on(9, field)], [on(5)]);
  const marks = readMarks(score);
  for (const at of ["0", "1/4", "1/2"]) {
    expect(marks.beatsOf(guitar(kind, "b2", at)).map((place) => place.at)).toEqual([at]);
    expect(marks.now(guitar(kind, "b2", at))).toEqual(guitar(kind, "b2", at));
  }
  const doc = jsonToDoc(score);
  removeMark(doc, docToJson(doc), guitar(kind, "b2", "1/4"));
  expect(docToJson(doc).parts[0]!.content["b2"]!["0:0"]!.flatMap(({ notes }) => Object.values(notes).map((note) => note[kind] !== undefined))).toEqual([true, false, true, false]);
});

test("a mark that is written but not drawn is none: nothing to select, nor to take away unseen", () => {
  const score = every();
  const kindsIn = (partId: string, barId: string, voice = "0:0") => marksOf(score).filter((mark) => mark.partId === partId && mark.barId === barId && mark.voice === voice && mark.at !== "0").map(({ kind, at }) => `${kind} ${at}`);
  const [guitarBars, singerBars] = score.parts.map(({ content }) => content) as [ScoreJSON["parts"][0]["content"], ScoreJSON["parts"][0]["content"]];
  delete guitarBars["b2"];
  // The dynamic of the note, not that of the rest before it; and none on the last rest of the score.
  singerBars["b2"]!["0:0"] = beats([n(72)], [{}, { dynamic: "p" }], [n(72), { dynamic: "f" }], [{}, { dynamic: "p" }]);
  expect(kindsIn("singer", "b2")).toEqual(["dynamic 1/2"]);
  singerBars["b2"]!["0:0"] = beats([n(72)], [{}, { dynamic: "p" }], [{}], [n(72)]);
  expect(kindsIn("singer", "b2")).toEqual(["dynamic 1/4"]);
  // The same of both voices at one place is drawn once.
  singerBars["b2"]!["0:1"] = beats([n(60)], [n(60)], [n(60)], [n(60), { dynamic: "p" }]);
  expect(kindsIn("singer", "b2", "0:1")).toEqual([]);
  singerBars["b2"]!["0:1"] = beats([n(60)], [n(60)], [n(60)], [n(60), { dynamic: "f" }]);
  expect(kindsIn("singer", "b2", "0:1")).toEqual(["dynamic 3/4"]);
  // A string that is up already goes up no more, and a note of a grace chord is between a note and its tie.
  guitarBars["b2"] = { "0:0": beats([on(5)], [on(5, { tie: true, bend: { type: "preBend", semitones: 2 } })], [on(5, { bend: { type: "preBend", semitones: 2 } })]) };
  expect(kindsIn("guitar", "b2")).toEqual(["tie 1/4", "bend 1/2"]);
  guitarBars["b2"]!["0:0"] = beats([on(5)], [on(5, { tie: true }), { grace: { type: "acciaccatura", notes: on(3) } }]);
  expect(kindsIn("guitar", "b2")).toEqual(["grace 1/4"]);
  // Nothing says of a slur that starts on a rest whether it is drawn, but what is drawn: it is there past the break of a system.
  singerBars["b2"] = { "0:0": beats([n(72)], [{}, { slur: true }], [n(72)]) };
  expect(kindsIn("singer", "b2")).toEqual([]);
  expect(readMarks(score).drawnAt(singer("slur", "b2", "1/4"))).toEqual(singer("slur", "b2", "1/4"));
  // A fermata is drawn over the first voices only.
  guitarBars["b2"] = { "0:0": [{ at: "0", value: 1, dots: 0, notes: on(5) }] };
  singerBars["b2"] = { "0:0": [{ at: "0", value: 1, dots: 0, notes: n(72) }], "0:1": beats([n(60)], [n(60), { fermata: true }]) };
  expect(kindsIn("singer", "b2", "0:1")).toEqual([]);
  singerBars["b2"]!["0:0"] = beats([n(72)]);
  expect(kindsIn("singer", "b2", "0:1")).toEqual(["fermata 1/4"]);
});

test("one put in the place of a mark is what is there of it now", () => {
  const score = every();
  const beat = score.parts[1]!.content["b0"]!["0:0"]![0]!;
  beat.notes = n(72, { staccato: true, marcato: true });
  expect(markNow(score, singer("accent", "b0", "0"))).toEqual(singer("marcato", "b0", "0"));
  beat.notes = n(72);
  expect(markNow(score, singer("accent", "b0", "0"))).toBeNull();
});

test("the cursor on a mark is on its note, or on the note nearest the line", () => {
  const doc = jsonToDoc(EVERY);
  expect(cursorOfMark(doc, guitar("tie", "b2", "1/4", { key: "s2" }), 6)).toEqual({ partId: "guitar", barId: "b2", voice: "0:0", at: "1/4", line: 2 });
  expect(cursorOfMark(doc, guitar("dynamic", "b0", "0"), 6)?.line).toBe(3);
  expect(cursorOfMark(doc, { ...guitar("dynamic", "b0", "0"), partId: "nobody" }, 6)).toBeNull();
  // One that not all the notes of a chord have, on those that do: C5, E5 and G5 with an accent, from the C.
  const chord = every();
  chord.parts[1]!.content["b0"]!["0:0"] = beats([{ ...n(72), ...n(76), ...n(79, { accent: true }) }]);
  const accent = cursorOfMark(jsonToDoc(chord), singer("accent", "b0", "0"), 3)!;
  expect(accent.line).toBe(cursorOfMark(jsonToDoc(chord), singer("dynamic", "b0", "0"), -10)!.line);
});
