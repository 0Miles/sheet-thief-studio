// Dropping a phrase (docs/spec/commands.md, 5.7): a fragment of bars put in place of bars of a
// part, on real documents, one transaction and one undo step.
import { expect, test } from "vitest";
import * as Y from "yjs";

import {
  addPart,
  type BarsFragment,
  barsOf,
  COMMON_TIME,
  createScore,
  cursorAt,
  docToJson,
  dropFragment,
  flagsOf,
  insertBars,
  MAX_BARS,
  partsOf,
  setFret,
  STANDARD_GUITAR,
  type TimeSignature,
  type Tuplet,
  voiceIn,
  writeBeat,
} from "../src/index";
import { accepted, drawn, transactionsOf, undoOf } from "./support";

const THREE_FOUR: TimeSignature = { numerator: 3, denominator: 4 };
const BASS = [43, 38, 33, 28];

/** A guitar, a bass, drums and a keyboard on two staves, over `count` bars of 4/4. */
function band(count = 4) {
  const doc = new Y.Doc();
  createScore(doc, "Band");
  const barIds = insertBars(doc, { after: null, count });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted", tuning: STANDARD_GUITAR });
  const bass = addPart(doc, { name: "Bass", kind: "fretted", tuning: BASS });
  const drums = addPart(doc, { name: "Drums", kind: "percussion" });
  const keys = addPart(doc, { name: "Keys", kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }] });
  const content = (partId: string) => docToJson(doc).parts.find((part) => part.id === partId)!.content;
  return { doc, barIds, guitar, bass, drums, keys, content };
}

/** A quarter on each fret given, on a string. */
function quarters(string: number, frets: number[]) {
  return frets.map((fret) => ({ value: 4 as const, dots: 0 as const, notes: { [`s${string}`]: { fret } } }));
}

/** A fragment of a guitar part: each bar four quarters, on string 6, of the frets given. */
function guitarPhrase(...bars: number[][]): BarsFragment {
  return { kind: "fretted", tuning: [...STANDARD_GUITAR], bars: bars.map((frets) => ({ timeSig: { ...COMMON_TIME }, voices: { "0:0": quarters(6, frets) } })) };
}

/** The frets of a voice, beat by beat, on any string. */
function frets(beats: { notes: Record<string, { fret?: number }> }[] | undefined) {
  return (beats ?? []).map((beat) => Object.values(beat.notes).map((note) => note.fret));
}

test("a phrase of N bars takes the place of N bars of the part from the bar dropped on, every voice of them, and no other part", () => {
  const { doc, barIds, guitar, bass, content } = band(4);
  // What the guitar held there before, in both voices, and the bass in the same bars.
  writeBeat(doc, cursorAt(doc, guitar, barIds[1]!, 1), { value: 2 }, { s1: { fret: 9 } });
  writeBeat(doc, { ...cursorAt(doc, guitar, barIds[2]!, 1), voice: "0:1" }, { value: 1 }, { s1: { fret: 7 } });
  writeBeat(doc, cursorAt(doc, bass, barIds[1]!, 1), { value: 1 }, { s1: { fret: 5 } });
  const before = content(bass);

  const result = accepted(dropFragment(doc, { partId: guitar, barId: barIds[1]! }, guitarPhrase([1, 2, 3, 4], [5, 6, 7, 8])));

  expect(result).toEqual({ barIds: [barIds[1], barIds[2]], hints: [] });
  const after = content(guitar);
  expect(frets(after[barIds[1]!]!["0:0"])).toEqual([[1], [2], [3], [4]]);
  expect(frets(after[barIds[2]!]!["0:0"])).toEqual([[5], [6], [7], [8]]);
  // The voice the phrase has nothing in is emptied.
  expect(after[barIds[2]!]!["0:1"] ?? []).toEqual([]);
  // Bars before and after, and the other parts, are as they were.
  expect(after[barIds[0]!]).toEqual({ "0:0": [] });
  expect(after[barIds[3]!]).toEqual({ "0:0": [] });
  expect(content(bass)).toEqual(before);
});

test("the beats of a phrase stand one after the other from the start of their bar; what it leaves of the bar is a rest, what does not fit stands past its end, flagged", () => {
  const { doc, barIds, guitar, content } = band(3);
  const beat = (value: 2 | 4 | 8, fret: number, tuplet?: Tuplet) => ({ value, dots: 0 as const, ...(tuplet && { tuplet }), notes: { s1: { fret } } });
  const triplet = { actual: 3, normal: 2, start: "1/4", end: "1/2" };
  const phrase: BarsFragment = {
    kind: "fretted",
    tuning: [...STANDARD_GUITAR],
    bars: [
      { timeSig: { ...COMMON_TIME }, voices: { "0:0": [beat(4, 1), beat(8, 2, triplet), beat(8, 3, triplet), beat(8, 4, triplet)] } },
      // A phrase saved when a bar could hold more than it lasts.
      { timeSig: { ...COMMON_TIME }, voices: { "0:0": [beat(2, 5), beat(2, 6), beat(4, 7), beat(4, 8)] } },
    ],
  };
  accepted(dropFragment(doc, { partId: guitar, barId: barIds[0]! }, phrase));
  const places = (bar: number) => content(guitar)[barIds[bar]!]!["0:0"]!.map(({ at, notes }) => [at, notes.s1!.fret]);
  expect(places(0)).toEqual([["0", 1], ["1/4", 2], ["1/3", 3], ["5/12", 4]]);
  expect(drawn(doc, cursorAt(doc, guitar, barIds[0]!))).toBe("s1=1/4 s1=2/8t s1=3/8t s1=4/8t _/2");
  expect(places(1)).toEqual([["0", 5], ["1/2", 6], ["1", 7], ["5/4", 8]]);
  expect(flagsOf(docToJson(doc))).toEqual([{ kind: "overfull", partId: guitar, barId: barIds[1], voice: "0:0" }]);
});

test("a phrase dropped twice is two pieces of music: changing one leaves the other, and the phrase itself, as they were", () => {
  const { doc, barIds, guitar, content } = band(4);
  const phrase = guitarPhrase([1, 2, 3, 4]);
  dropFragment(doc, { partId: guitar, barId: barIds[0]! }, phrase);
  dropFragment(doc, { partId: guitar, barId: barIds[1]! }, phrase);
  setFret(doc, cursorAt(doc, guitar, barIds[0]!, 6), 12);
  expect(frets(content(guitar)[barIds[0]!]!["0:0"])).toEqual([[12], [2], [3], [4]]);
  expect(frets(content(guitar)[barIds[1]!]!["0:0"])).toEqual([[1], [2], [3], [4]]);
  expect(phrase).toEqual(guitarPhrase([1, 2, 3, 4]));
});

test("a note tied over the end of what a phrase takes the place of is a note of its own then; one tied from before it is not touched by it", () => {
  const { doc, barIds, guitar, content } = band(4);
  // A half from the last quarter of each of the first three bars on, over the barline.
  for (const [bar, fret] of [5, 7, 9].entries()) writeBeat(doc, { ...cursorAt(doc, guitar, barIds[bar]!, 6), at: "3/4" }, { value: 2 }, { s6: { fret } });
  expect(flagsOf(docToJson(doc))).toEqual([]);
  accepted(dropFragment(doc, { partId: guitar, barId: barIds[1]! }, guitarPhrase([1, 2, 3, 4])));
  expect(content(guitar)[barIds[2]!]!["0:0"]![0]!.notes).toEqual({ s6: { fret: 7 } });
  expect(content(guitar)[barIds[3]!]!["0:0"]![0]!.notes).toEqual({ s6: { fret: 9, tie: true } });
  expect(flagsOf(docToJson(doc))).toEqual([]);
});

test("the voices are written over where they are, not replaced: the bar's content and each voice stay the same Yjs types", () => {
  const { doc, barIds, guitar } = band(2);
  writeBeat(doc, cursorAt(doc, guitar, barIds[0]!, 1), { value: 1 }, { s1: { fret: 3 } });
  const barContent = () => (partsOf(doc).get(guitar)!.get("content") as Y.Map<Y.Map<unknown>>).get(barIds[0]!);
  const content = barContent();
  const voices = ["0:0", "0:1"].map((voice) => voiceIn(doc, { partId: guitar, barId: barIds[0]!, voice }));

  dropFragment(doc, { partId: guitar, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4]));

  expect(barContent()).toBe(content);
  ["0:0", "0:1"].forEach((voice, index) => expect(voiceIn(doc, { partId: guitar, barId: barIds[0]!, voice })).toBe(voices[index]));
  expect([...voices[0]!.keys()]).toEqual(["0", "1/4", "1/2", "3/4"]);
  expect(voices[1]!.size).toBe(0);
});

test("a phrase dropped past the end of the score appends the bars it needs, to every part, with the time signature of the last bar, and says so", () => {
  const { doc, barIds, guitar, bass, drums, keys, content } = band(3);
  barsOf(doc).get(barIds[2]!)!.set("timeSig", { ...THREE_FOUR });

  const result = accepted(dropFragment(doc, { partId: guitar, barId: barIds[2]! }, guitarPhrase([1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12])));

  const score = docToJson(doc);
  expect(score.bars).toHaveLength(5);
  expect(score.bars.slice(0, 3).map((bar) => bar.id)).toEqual(barIds);
  const appended = score.bars.slice(3).map((bar) => bar.id);
  expect(result).toEqual({ barIds: [barIds[2], ...appended], hints: ["barsAppended"] });
  // The bars appended take the time signature of the bar before, not the phrase's.
  expect(score.bars.slice(3).map((bar) => bar.timeSig)).toEqual([THREE_FOUR, THREE_FOUR]);
  expect(frets(content(guitar)[appended[1]!]!["0:0"])).toEqual([[9], [10], [11], [12]]);
  // Every part has a place, every voice, in the bars appended.
  expect(content(bass)[appended[0]!]).toEqual({ "0:0": [] });
  expect(content(drums)[appended[0]!]).toEqual({ "0:0": [] });
  expect(content(keys)[appended[1]!]).toEqual({ "0:0": [], "1:0": [] });
});

test("a drop that would leave the score with more than MAX_BARS bars is refused whole", () => {
  const { doc, guitar, content } = band(MAX_BARS - 1);
  const last = docToJson(doc).bars.at(-1)!.id;
  const before = docToJson(doc);
  const count = transactionsOf(doc);

  expect(dropFragment(doc, { partId: guitar, barId: last }, guitarPhrase([1], [2], [3]))).toBe("tooManyBars");
  expect(count.count).toBe(0);
  expect(docToJson(doc)).toEqual(before);

  // Up to MAX_BARS is fine.
  accepted(dropFragment(doc, { partId: guitar, barId: last }, guitarPhrase([1], [2])));
  expect(docToJson(doc).bars).toHaveLength(MAX_BARS);
  expect(frets(content(guitar)[last]!["0:0"])).toEqual([[1]]);
});

test("the score's time signatures stay; a phrase that does not fit them is flagged, not rewritten", () => {
  const { doc, barIds, guitar } = band(2);
  barsOf(doc).get(barIds[0]!)!.set("timeSig", { ...THREE_FOUR });

  accepted(dropFragment(doc, { partId: guitar, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4])));

  const score = docToJson(doc);
  expect(score.bars[0]!.timeSig).toEqual(THREE_FOUR);
  expect(flagsOf(score)).toContainEqual({ kind: "overfull", partId: guitar, barId: barIds[0], voice: "0:0" });
});

test("only a part of the same kind takes a phrase", () => {
  const { doc, barIds, drums, keys } = band(2);
  const before = docToJson(doc);
  const count = transactionsOf(doc);
  expect(dropFragment(doc, { partId: drums, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4]))).toBe("otherKind");
  expect(dropFragment(doc, { partId: keys, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4]))).toBe("otherKind");
  expect(count.count).toBe(0);
  expect(docToJson(doc)).toEqual(before);
});

test("a fretted phrase of another tuning goes in fret for fret, and the shell is told the tuning differs", () => {
  const { doc, barIds, bass, guitar, content } = band(2);
  // A bass phrase on string 4 into the guitar: frets as they are, same strings.
  const phrase: BarsFragment = { kind: "fretted", tuning: [...BASS], bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": quarters(4, [0, 2, 3, 5]) } }] };

  const result = accepted(dropFragment(doc, { partId: guitar, barId: barIds[0]! }, phrase));

  expect(result.hints).toEqual(["tuningDiffers"]);
  expect(content(guitar)[barIds[0]!]!["0:0"]!.map((beat) => beat.notes)).toEqual([{ s4: { fret: 0 } }, { s4: { fret: 2 } }, { s4: { fret: 3 } }, { s4: { fret: 5 } }]);
  // The same tuning says nothing.
  expect(accepted(dropFragment(doc, { partId: bass, barId: barIds[0]! }, phrase)).hints).toEqual([]);
});

test("a fretted phrase that uses a string the part has not is refused; one that only has more strings is not", () => {
  const { doc, barIds, bass, content } = band(2);
  const before = docToJson(doc);
  const onFifth: BarsFragment = { kind: "fretted", tuning: [...STANDARD_GUITAR], bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": quarters(5, [3, 3, 3, 3]) } }] };
  expect(dropFragment(doc, { partId: bass, barId: barIds[0]! }, onFifth)).toBe("tooManyStrings");
  expect(docToJson(doc)).toEqual(before);

  // Six strings in its tuning, but only the fourth used: the four-string bass takes it.
  const onFourth: BarsFragment = { ...onFifth, bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": quarters(4, [3, 3, 3, 3]) } }] };
  expect(accepted(dropFragment(doc, { partId: bass, barId: barIds[0]! }, onFourth)).hints).toEqual(["tuningDiffers"]);
  expect(frets(content(bass)[barIds[0]!]!["0:0"])).toEqual([[3], [3], [3], [3]]);

  // A grace note counts as any: the bass has no fifth string for one.
  const graced = { ...quarters(4, [3])[0]!, grace: { type: "acciaccatura" as const, notes: { s5: { fret: 2 } } } };
  expect(dropFragment(doc, { partId: bass, barId: barIds[0]! }, { ...onFourth, bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [graced] } }] })).toBe("tooManyStrings");
});

test("a chord diagram goes in as it is, for however many strings: it is not shown on others, and there again on as many", () => {
  const { doc, barIds, bass, content } = band(2);
  const chord = { name: "Am", diagram: { frets: [0, 1, 2, 2, 0, -1], firstFret: 1 } };
  const phrase: BarsFragment = { kind: "fretted", tuning: [...STANDARD_GUITAR], bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [{ ...quarters(4, [3])[0]!, chord, lyric2: "la" }] } }] };
  expect(accepted(dropFragment(doc, { partId: bass, barId: barIds[0]! }, phrase)).hints).toEqual(["tuningDiffers"]);
  expect(content(bass)[barIds[0]!]!["0:0"]![0]).toMatchObject({ chord, lyric2: "la" });
  expect(flagsOf(docToJson(doc)).filter(({ kind }) => kind === "invalidContent")).toEqual([]);
});

test("a fretted part whose tuning cannot be read takes a phrase on any string, and the shell is told the tuning differs", () => {
  const { doc, barIds, bass } = band(2);
  partsOf(doc).get(bass)!.set("tuning", "not a tuning");
  const onSixth: BarsFragment = { kind: "fretted", tuning: [...STANDARD_GUITAR], bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": quarters(6, [3, 5, 7, 8]) } }] };

  const result = accepted(dropFragment(doc, { partId: bass, barId: barIds[0]! }, onSixth));

  expect(result.hints).toEqual(["tuningDiffers"]);
  // Reading leaves out notes it cannot place on a string; the document holds them as dropped.
  const voice = voiceIn(doc, { partId: bass, barId: barIds[0]!, voice: "0:0" })!;
  expect([...voice.values()].map((beat) => (beat.get("notes") as Y.Map<{ fret: number }>).get("s6")?.fret)).toEqual([3, 5, 7, 8]);
});

test("a pitched phrase using a staff the part has not is refused; a staff the part has and the phrase has not is emptied", () => {
  const doc = new Y.Doc();
  createScore(doc, "Voices");
  const barIds = insertBars(doc, { after: null, count: 2 });
  const voice = addPart(doc, { name: "Voice", kind: "pitched" });
  const keys = addPart(doc, { name: "Keys", kind: "pitched", staves: [{ clef: "treble" }, { clef: "bass" }] });
  const content = (partId: string) => docToJson(doc).parts.find((part) => part.id === partId)!.content;
  const note = (pitch: number) => ({ value: 1 as const, dots: 0 as const, notes: { [`n${pitch}`]: {} } });
  const twoStaves: BarsFragment = {
    kind: "pitched",
    staves: [{ clef: "treble" }, { clef: "bass" }],
    bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [note(72)], "1:0": [note(48)] } }],
  };
  const before = docToJson(doc);

  expect(dropFragment(doc, { partId: voice, barId: barIds[0]! }, twoStaves)).toBe("otherStaves");
  expect(docToJson(doc)).toEqual(before);

  // Two staves in the phrase, the second empty: the one-staff part takes it.
  const secondEmpty: BarsFragment = { ...twoStaves, bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [note(72)], "1:0": [] } }] };
  accepted(dropFragment(doc, { partId: voice, barId: barIds[0]! }, secondEmpty));
  expect(content(voice)[barIds[0]!]!["0:0"]!.map((beat) => beat.notes)).toEqual([{ n72: {} }]);

  // The keyboard's bass staff holds a note; a phrase of one staff empties it.
  accepted(dropFragment(doc, { partId: keys, barId: barIds[1]! }, twoStaves));
  expect(content(keys)[barIds[1]!]!["1:0"]!.map((beat) => beat.notes)).toEqual([{ n48: {} }]);
  const oneStaff: BarsFragment = { kind: "pitched", staves: [{ clef: "treble" }], bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [note(76)] } }] };
  accepted(dropFragment(doc, { partId: keys, barId: barIds[1]! }, oneStaff));
  expect(content(keys)[barIds[1]!]).toEqual({ "0:0": [expect.objectContaining({ notes: { n76: {} } })], "1:0": [] });
});

test("drums take a drum phrase, both voices", () => {
  const { doc, barIds, drums, content } = band(2);
  const hit = (piece: number) => ({ value: 4 as const, dots: 0 as const, notes: { [`p${piece}`]: {} } });
  const phrase: BarsFragment = { kind: "percussion", bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [hit(36), hit(38), hit(36), hit(38)], "0:1": [hit(42)] } }] };
  accepted(dropFragment(doc, { partId: drums, barId: barIds[1]! }, phrase));
  expect(content(drums)[barIds[1]!]!["0:0"]!.map((beat) => Object.keys(beat.notes)[0])).toEqual(["p36", "p38", "p36", "p38"]);
  expect(content(drums)[barIds[1]!]!["0:1"]!.map((beat) => Object.keys(beat.notes)[0])).toEqual(["p42"]);
});

test("a part or bar that is gone, or a fragment that does not pass the schema, changes nothing", () => {
  const { doc, barIds, guitar } = band(2);
  const before = docToJson(doc);
  const count = transactionsOf(doc);
  expect(dropFragment(doc, { partId: "gone", barId: barIds[0]! }, guitarPhrase([1]))).toBe("gone");
  expect(dropFragment(doc, { partId: guitar, barId: "gone" }, guitarPhrase([1]))).toBe("gone");
  const withId = { ...guitarPhrase([1]), bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [{ ...quarters(6, [1])[0]!, id: "x" }] } }] };
  expect(dropFragment(doc, { partId: guitar, barId: barIds[0]! }, withId as unknown as BarsFragment)).toBe("invalid");
  const withPlace = { ...guitarPhrase([1]), bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [{ ...quarters(6, [1])[0]!, at: "0" }] } }] };
  expect(dropFragment(doc, { partId: guitar, barId: barIds[0]! }, withPlace as unknown as BarsFragment)).toBe("invalid");
  expect(dropFragment(doc, { partId: guitar, barId: barIds[0]! }, { ...guitarPhrase([1]), bars: [] } as unknown as BarsFragment)).toBe("invalid");
  expect(count.count).toBe(0);
  expect(docToJson(doc)).toEqual(before);
});

test("the whole drop, bars appended too, is one transaction and one undo step", () => {
  const { doc, barIds, guitar } = band(2);
  writeBeat(doc, cursorAt(doc, guitar, barIds[1]!, 1), { value: 1 }, { s1: { fret: 9 } });
  const before = docToJson(doc);
  const undo = undoOf(doc);
  const count = transactionsOf(doc);

  accepted(dropFragment(doc, { partId: guitar, barId: barIds[1]! }, guitarPhrase([1, 2, 3, 4], [5, 6, 7, 8], [9, 9, 9, 9])));
  expect(count.count).toBe(1);
  expect(docToJson(doc).bars).toHaveLength(4);

  undo.undo();
  expect(docToJson(doc)).toEqual(before);
  expect(undo.canUndo()).toBe(false);
});

function send(from: Y.Doc, to: Y.Doc): void {
  Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
}

/** The bar of the guitar as both members have it, once each has sent the other what they did: where its beats stand, with their frets. */
function agreed(a: Y.Doc, b: Y.Doc, partId: string, barId: string) {
  send(a, b);
  send(b, a);
  const score = docToJson(a);
  expect(docToJson(b)).toEqual(score);
  const beats = score.parts.find((part) => part.id === partId)!.content[barId]!["0:0"]!;
  return { score, beats: beats.map((beat) => [beat.at, Object.values(beat.notes)[0]!.fret!] as const) };
}

test("a beat another member types in a bar while a phrase is dropped on it stays where nothing of the phrase starts, and the bar is flagged overfull", () => {
  const { doc: a, barIds, guitar } = band(2);
  const b = new Y.Doc();
  send(a, b);
  // Ben has typed a beat there already, which the drop knows of; then both go on at once.
  const typed = writeBeat(b, cursorAt(b, guitar, barIds[0]!, 1), { value: 8 }, { s1: { fret: 12 } })!;
  send(b, a);

  accepted(dropFragment(a, { partId: guitar, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4])));
  expect(typed.cursor.at).toBe("1/8");
  writeBeat(b, typed.cursor, { value: 8 }, { s1: { fret: 7 } });

  const { score, beats } = agreed(a, b, guitar, barIds[0]!);
  // The beat the drop knew of goes with the bar's old content; the one typed meanwhile stays.
  expect(beats).toEqual([["0", 1], ["1/8", 7], ["1/4", 2], ["1/2", 3], ["3/4", 4]]);
  expect(flagsOf(score)).toContainEqual({ kind: "overfull", partId: guitar, barId: barIds[0], voice: "0:0" });
});

test("a beat another member types where one of the phrase starts, while it is dropped, leaves one of the two there, the same for both (docs/adr/0007)", () => {
  const { doc: a, barIds, guitar } = band(2);
  const b = new Y.Doc();
  send(a, b);
  accepted(dropFragment(a, { partId: guitar, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4])));
  writeBeat(b, cursorAt(b, guitar, barIds[0]!, 1), { value: 4 }, { s1: { fret: 9 } });

  const { score, beats } = agreed(a, b, guitar, barIds[0]!);
  expect([1, 9]).toContain(beats[0]![1]);
  expect(beats.slice(1)).toEqual([["1/4", 2], ["1/2", 3], ["3/4", 4]]);
  expect(flagsOf(score)).toEqual([]);
});

test("two members dropping phrases on the same bar at once end with one beat at each place, the same for both; those of a phrase where the other has none all stay", () => {
  const { doc: a, barIds, guitar } = band(2);
  const b = new Y.Doc();
  send(a, b);
  writeBeat(a, cursorAt(a, guitar, barIds[0]!, 1), { value: 1 }, { s1: { fret: 12 } });
  send(a, b);

  accepted(dropFragment(a, { partId: guitar, barId: barIds[0]! }, guitarPhrase([1, 2, 3, 4])));
  const halves: BarsFragment = { ...guitarPhrase([]), bars: [{ timeSig: { ...COMMON_TIME }, voices: { "0:0": [5, 6].map((fret) => ({ value: 2, dots: 0, notes: { s1: { fret } } })) } }] };
  accepted(dropFragment(b, { partId: guitar, barId: barIds[0]! }, halves));

  const { score, beats } = agreed(a, b, guitar, barIds[0]!);
  // The whole note both knew of is gone.
  expect(beats.map(([at]) => at)).toEqual(["0", "1/4", "1/2", "3/4"]);
  expect([1, 5]).toContain(beats[0]![1]);
  expect(beats[1]![1]).toBe(2);
  expect([3, 6]).toContain(beats[2]![1]);
  expect(beats[3]![1]).toBe(4);
  // Flagged when a half is over the quarter after it; quarters alone fill the bar.
  const overlaps = beats[0]![1] === 5 || beats[2]![1] === 6;
  expect(flagsOf(score)).toEqual(overlaps ? [{ kind: "overfull", partId: guitar, barId: barIds[0], voice: "0:0" }] : []);
});

test("two members dropping past the end of the score at once append each their bars together, one run after the other", () => {
  const { doc: a, barIds, guitar } = band(2);
  const b = new Y.Doc();
  send(a, b);
  const last = barIds[1]!;
  // Five bars each from the last: four appended by each, at the same place at once.
  const anna = accepted(dropFragment(a, { partId: guitar, barId: last }, guitarPhrase([1], [2], [3], [4], [5]))).barIds.slice(1);
  const ben = accepted(dropFragment(b, { partId: guitar, barId: last }, guitarPhrase([6], [7], [8], [9], [10]))).barIds.slice(1);
  expect(anna).toHaveLength(4);
  send(a, b);
  send(b, a);

  const order = docToJson(a).bars.map((bar) => bar.id);
  expect(docToJson(b).bars.map((bar) => bar.id)).toEqual(order);
  expect(order.slice(0, 2)).toEqual(barIds);
  // Each run in a row, in the order made, one after the other: never in turns.
  expect([
    [...anna, ...ben],
    [...ben, ...anna],
  ]).toContainEqual(order.slice(2));
});

test("bars inserted one after another at the same place by two members at once stay together too", () => {
  const { doc: a, barIds } = band(2);
  const b = new Y.Doc();
  send(a, b);
  const anna = insertBars(a, { after: barIds[0]!, count: 3 });
  const ben = insertBars(b, { after: barIds[0]!, count: 3 });
  send(a, b);
  send(b, a);
  const order = docToJson(a).bars.map((bar) => bar.id);
  expect(order[0]).toBe(barIds[0]);
  expect(order.at(-1)).toBe(barIds[1]);
  expect([
    [...anna, ...ben],
    [...ben, ...anna],
  ]).toContainEqual(order.slice(1, -1));
});
