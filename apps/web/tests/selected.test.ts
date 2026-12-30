// What is selected, as the toolbar, the palette and the properties panel show it (src/selected.ts).
import type { BarJSON, BeatJSON, Cursor, NoteJSON, PartJSON, ScoreJSON, Selection } from "@studio/score-model";
import { scoreSchema } from "@studio/score-model";
import { expect, test } from "vitest";

import { alterOf, MIXED, noteName, selectedSummary } from "../src/selected";

type Beat = Partial<BeatJSON> & Pick<BeatJSON, "at">;
/** Voices by bar, then by voice. */
type Content = Record<string, Record<string, Beat[]>>;

const beat = (given: Beat): BeatJSON => ({ value: 4, dots: 0, notes: {}, ...given });
const filled = (content: Content): PartJSON["content"] =>
  Object.fromEntries(BARS.map((barId) => [barId, Object.fromEntries(Object.entries({ "0:0": [], "0:1": [], ...content[barId] }).map(([voice, beats]) => [voice, beats.map(beat)]))]));

const BARS = ["a", "b"];
const guitar = (content: Content, id = "guitar"): PartJSON => ({ id, name: "", kind: "fretted", tuning: [64, 59, 55, 50, 45, 40], capo: 0, program: 25, staves: [{ clef: "tab" }], content: filled(content) }) as PartJSON;
const voice = (content: Content, id = "voice"): PartJSON => ({ id, name: "", kind: "pitched", tuning: [], capo: 0, program: 0, staves: [{ clef: "treble" }], content: filled(content) }) as PartJSON;
const drums = (content: Content, id = "drums"): PartJSON => ({ id, name: "", kind: "percussion", tuning: [], capo: 0, program: 0, staves: [{ clef: "neutral" }], content: filled(content) }) as PartJSON;

const score = (parts: PartJSON[], bar: Partial<BarJSON> = {}): ScoreJSON => ({ schemaVersion: 2, title: "", bars: BARS.map((id, index) => ({ id, timeSig: { numerator: 4, denominator: 4 }, ...(index === 0 && bar) })), parts }) as ScoreJSON;
const at = (partId: string, position = "0", line = 1, more: Partial<Cursor> = {}): Cursor => ({ partId, barId: "a", voice: "0:0", at: position, line, ...more });
const from = (anchor: Cursor, focus: Cursor): Selection => ({
  kind: "beats",
  anchorPartId: anchor.partId,
  anchorVoice: anchor.voice,
  anchorBarId: anchor.barId,
  anchorAt: anchor.at,
  focusPartId: focus.partId,
  focusVoice: focus.voice,
  focusBarId: focus.barId,
  focusAt: focus.at,
});
const barsFrom = (anchor: Cursor, focus: Cursor): Selection => {
  const { anchorPartId, anchorVoice, anchorBarId, focusPartId, focusVoice, focusBarId } = from(anchor, focus);
  return { kind: "bars", anchorPartId, anchorVoice, anchorBarId, focusPartId, focusVoice, focusBarId };
};
const atCursor = (json: ScoreJSON, cursor: Cursor) => selectedSummary(json, { cursor, selection: null });
const over = (json: ScoreJSON, anchor: Cursor, focus: Cursor) => selectedSummary(json, { cursor: focus, selection: from(anchor, focus) });
const fret = (number: number, more: NoteJSON = {}): NoteJSON => ({ fret: number, ...more });

const NOTHING = { kind: null, partId: null, voice: 0, barCount: 0, beats: null, notes: null };

test("the scores of these tests are scores the model takes", () => {
  const json = score([guitar({ a: { "0:0": [{ at: "0", notes: { s1: fret(3) } }] } }), voice({}), drums({})]);
  expect(scoreSchema.safeParse(json).error).toBeUndefined();
});

test("nothing is selected without a score, without a cursor, or with a cursor on a part or a bar that is gone", () => {
  const json = score([guitar({})]);
  expect(selectedSummary(null, { cursor: at("guitar"), selection: null })).toEqual(NOTHING);
  expect(selectedSummary(json, { cursor: null, selection: null })).toEqual(NOTHING);
  expect(atCursor(json, at("gone"))).toEqual(NOTHING);
  expect(atCursor(json, at("guitar", "0", 1, { barId: "gone" }))).toEqual(NOTHING);
});

test("at the cursor it is the beat there and the one note on its string, the others of the chord left out", () => {
  const chord = { s1: fret(3, { accent: true }), s2: fret(5, { vibrato: true, bend: { type: "bend", semitones: 2 } }) } satisfies BeatJSON["notes"];
  const json = score([guitar({ a: { "0:0": [{ at: "0", value: 8, dots: 1, dynamic: "mf", text: "Am", notes: chord }] } })]);
  const { kind, partId, barCount, beats, notes } = atCursor(json, at("guitar", "0", 2));
  expect({ kind, partId, barCount }).toEqual({ kind: "fretted", partId: "guitar", barCount: 0 });
  expect(beats).toMatchObject({ count: 1, value: 8, dots: 1, tuplet: undefined, rest: false, fields: { dynamic: "mf", text: "Am", fermata: undefined } });
  expect(notes).toMatchObject({ count: 1, key: "s2", fields: { fret: 5, vibrato: true, accent: undefined, bend: { type: "bend", semitones: 2 } } });
  // Every field of a note is told, those none has too.
  expect(Object.keys(notes!.fields)).toContain("harmonic");
  // On an empty string of the same beat there is a beat, and no note.
  expect(atCursor(json, at("guitar", "0", 6))).toMatchObject({ beats: { rest: false }, notes: null });
});

test("on a rest nobody wrote the cursor has the rest drawn there, with nothing on it", () => {
  const json = score([guitar({ a: { "0:0": [{ at: "0", notes: { s1: fret(3) } }] } })]);
  expect(atCursor(json, at("guitar", "1/4"))).toMatchObject({ beats: { count: 1, value: 4, dots: 0, rest: true }, notes: null });
  expect(atCursor(json, at("guitar", "1/2"))).toMatchObject({ beats: { count: 1, value: 2, dots: 0, rest: true }, notes: null });
});

test("an empty bar is the rest of its length; one no single value lasts as long as, the first of its rests", () => {
  expect(atCursor(score([guitar({})]), at("guitar")).beats).toMatchObject({ value: 1, dots: 0, rest: true });
  expect(atCursor(score([guitar({})], { timeSig: { numerator: 3, denominator: 4 } }), at("guitar")).beats).toMatchObject({ value: 2, dots: 1, rest: true });
  expect(atCursor(score([guitar({})], { timeSig: { numerator: 5, denominator: 4 } }), at("guitar")).beats).toMatchObject({ value: 1, dots: 0, rest: true });
});

test("a cursor between two places has the beat that holds its time", () => {
  const json = score([guitar({ a: { "0:0": [{ at: "0", value: 2, notes: { s1: fret(3) } }] } })]);
  expect(atCursor(json, at("guitar", "1/4"))).toMatchObject({ beats: { value: 2, rest: false }, notes: { key: "s1" } });
});

test("in an empty second voice, and after the last beat of a pickup bar, the cursor stands on nothing", () => {
  const sung = voice({ a: { "0:0": [{ at: "0", notes: { n60: {} } }] } });
  expect(atCursor(score([sung]), at("voice", "0", 0, { voice: "0:1" }))).toEqual({ kind: "pitched", partId: "voice", voice: 1, barCount: 0, beats: null, notes: null });
  const pickup = score([sung], { anacrusis: true });
  expect(atCursor(pickup, at("voice", "0")).beats).toMatchObject({ rest: false });
  expect(atCursor(pickup, at("voice", "1/4")).beats).toBeNull();
});

test("a second voice with something in it has its own beats and its own rests", () => {
  const json = score([voice({ a: { "0:0": [{ at: "0", value: 1, notes: { n72: {} } }], "0:1": [{ at: "1/2", notes: { n60: {} } }] } })]);
  expect(atCursor(json, at("voice", "0", 0, { voice: "0:1" }))).toMatchObject({ voice: 1, beats: { value: 2, rest: true } });
  expect(atCursor(json, at("voice", "1/2", 10, { voice: "0:1" }))).toMatchObject({ voice: 1, beats: { value: 4, rest: false }, notes: { key: "n60" } });
});

test("on a staff the note is found by the line it is drawn on: by its spelling, its clef and the key in force", () => {
  const notes = { n61: {} };
  const sharp = score([voice({ a: { "0:0": [{ at: "0", notes }] } })]);
  // C♯4 is on the ledger line of C4, ten half spaces under the top line of a treble staff.
  expect(atCursor(sharp, at("voice", "0", 10)).notes?.key).toBe("n61");
  expect(atCursor(sharp, at("voice", "0", 9)).notes).toBeNull();
  // In a key of flats the same pitch is D♭4, a step above.
  const flat = score([voice({ a: { "0:0": [{ at: "0", notes }] } })], { keySig: { fifths: -5, mode: "major" } });
  expect(atCursor(flat, at("voice", "0", 9)).notes?.key).toBe("n61");
  // Two notes on one line are both selected, and what differs is mixed.
  const both = score([voice({ a: { "0:0": [{ at: "0", notes: { n60: { accent: true }, n61: { spell: "C#" } } }] } })]);
  expect(atCursor(both, at("voice", "0", 10)).notes).toMatchObject({ count: 2, key: undefined, fields: { accent: MIXED, staccato: undefined } });
});

test("on drums every piece on the cursor's line is selected, and none for a piece the interface does not offer", () => {
  const json = score([drums({ a: { "0:0": [{ at: "0", notes: { p38: { ghost: true }, p37: { ghost: true }, p36: {}, p60: {} } }] } })]);
  expect(atCursor(json, at("drums", "0", 3)).notes).toMatchObject({ count: 2, fields: { ghost: true } });
  expect(atCursor(json, at("drums", "0", 7)).notes).toMatchObject({ count: 1, key: "p36", fields: { ghost: undefined } });
});

test("a selection holds every beat drawn from one end to the other, and all the notes in them", () => {
  const json = score([
    guitar({
      a: { "0:0": [{ at: "0", value: 8, notes: { s1: fret(1), s2: fret(1) } }, { at: "1/8", value: 8, notes: { s1: fret(1) } }, { at: "1/4", value: 4, notes: { s1: fret(7) } }] },
    }),
  ]);
  const both = over(json, at("guitar", "0"), at("guitar", "1/8"));
  expect(both).toMatchObject({ kind: "fretted", partId: "guitar", barCount: 0, beats: { count: 2, value: 8, dots: 0 }, notes: { count: 3, key: undefined, fields: { fret: 1 } } });
  // Backwards it is the same.
  expect(over(json, at("guitar", "1/8"), at("guitar", "0"))).toEqual(both);
  const three = over(json, at("guitar", "0"), at("guitar", "1/4"));
  expect(three).toMatchObject({ beats: { count: 3, value: MIXED, dots: 0 }, notes: { count: 4, fields: { fret: MIXED } } });
  // One note alone in it has its key.
  expect(over(json, at("guitar", "1/8"), at("guitar", "1/8")).notes).toMatchObject({ count: 1, key: "s1" });
});

test("a selection goes over the barline, up to its last beat", () => {
  const json = score([guitar({ a: { "0:0": [{ at: "3/4", notes: { s1: fret(1) } }] }, b: { "0:0": [{ at: "0", notes: { s1: fret(2) } }, { at: "1/4", notes: { s1: fret(3) } }] } })]);
  expect(over(json, at("guitar", "3/4"), at("guitar", "0", 1, { barId: "b" }))).toMatchObject({ barCount: 0, beats: { count: 2 }, notes: { count: 2 } });
});

test("the rests nobody wrote count as beats, but a mark is told of the beats that are written, as its command goes", () => {
  const json = score([guitar({ a: { "0:0": [{ at: "0", fermata: true, dynamic: "p", notes: { s1: fret(1) } }] } })]);
  const { beats } = over(json, at("guitar", "0"), at("guitar", "1/2"));
  expect(beats).toMatchObject({ count: 3, value: MIXED, rest: false, fields: { fermata: true, dynamic: "p", hairpin: undefined } });
  // The dots too: they are taken off when all that is written has them.
  const dotted = score([guitar({ a: { "0:0": [{ at: "0", value: 2, dots: 1, notes: { s1: fret(1) } }] } })]);
  expect(over(dotted, at("guitar", "0"), at("guitar", "3/4")).beats).toMatchObject({ count: 2, value: MIXED, dots: 1 });
  // Of rests nobody wrote alone, there is nothing on them.
  expect(over(json, at("guitar", "1/4"), at("guitar", "1/2")).beats).toMatchObject({ count: 2, rest: true, fields: { fermata: undefined } });
});

test("a hairpin breaks off at a rest nobody wrote, so the whole stretch is under it only when that is written too", () => {
  const under = (beats: Beat[]) => over(score([guitar({ a: { "0:0": beats } })]), at("guitar", "0"), at("guitar", "1/4")).beats?.fields.hairpin;
  const note = { at: "0", hairpin: "crescendo", notes: { s1: fret(1) } } satisfies Beat;
  expect(under([note])).toBe(MIXED);
  expect(under([note, { at: "1/4", hairpin: "crescendo" }])).toBe("crescendo");
  expect(under([note, { at: "1/4", hairpin: "decrescendo" }])).toBe(MIXED);
});

test("a dynamic over the selection is told of the first note of each voice, whatever the others have", () => {
  const f = (position: string, dynamic?: BeatJSON["dynamic"]): Beat => ({ at: position, notes: { s1: fret(1) }, ...(dynamic && { dynamic }) });
  const told = (first: Beat[], second: Beat[] = []) => over(score([guitar({ a: { "0:0": first, "0:1": second } })]), at("guitar", "0"), at("guitar", "1/2")).beats?.fields.dynamic;
  expect(told([f("0", "f"), f("1/4"), f("1/2", "pp")])).toBe("f");
  expect(told([f("0"), f("1/4", "f"), f("1/2", "f")])).toBeUndefined();
  // A rest it starts with does not count beside notes, but alone it does.
  expect(told([{ at: "0", dynamic: "pp" }, f("1/4", "f")])).toBe("f");
  expect(told([{ at: "0", dynamic: "pp" }])).toBe("pp");
  // Each voice starts by itself.
  expect(told([f("0", "f"), f("1/4")], [f("1/4", "f"), f("1/2")])).toBe("f");
  expect(told([f("0", "f"), f("1/4")], [f("1/4"), f("1/2", "f")])).toBe(MIXED);
});

test("a slur over the selection is told of the beats it can go on from: not of the last note", () => {
  const slur = (...slurs: (true | undefined)[]) => {
    const beats = slurs.map((on, index): Beat => ({ at: ["0", "1/4", "1/2"][index]!, notes: { s1: fret(1) }, ...(on && { slur: on }) }));
    return over(score([guitar({ a: { "0:0": beats } })]), at("guitar", "0"), at("guitar", "1/2")).beats?.fields.slur;
  };
  expect(slur(true, true, undefined)).toBe(true);
  expect(slur(true, undefined, undefined)).toBe(MIXED);
  expect(slur(undefined, undefined, undefined)).toBeUndefined();
  // Of one beat, whether it goes on from it.
  expect(atCursor(score([guitar({ a: { "0:0": [{ at: "0", slur: true, notes: { s1: fret(1) } }] } })]), at("guitar")).beats?.fields.slur).toBe(true);
});

test("a grace chord is told by its kind, of the beats with notes: two with other notes are alike", () => {
  const grace = (type: "acciaccatura" | "appoggiatura", number: number) => ({ type, notes: { s1: fret(number) } });
  const beats = (second: Partial<BeatJSON>): PartJSON[] => [guitar({ a: { "0:0": [{ at: "0", notes: { s1: fret(1) }, grace: grace("acciaccatura", 1) }, { at: "1/4", notes: { s1: fret(1) }, ...second }] } })];
  const told = (second: Partial<BeatJSON>) => over(score(beats(second)), at("guitar", "0"), at("guitar", "1/2")).beats?.fields.grace;
  expect(told({ grace: grace("acciaccatura", 9) })).toBe("acciaccatura");
  expect(told({ grace: grace("appoggiatura", 1) })).toBe(MIXED);
  expect(told({})).toBe(MIXED);
  expect(told({ notes: {} })).toBe("acciaccatura");
});

test("values made of several fields are the same when each of them is, in whatever order; tuplets when their ratio is", () => {
  const ratio = { actual: 3, normal: 2 };
  const triplet = { ...ratio, start: "0", end: "1/4" };
  const json = (second: Partial<BeatJSON>) =>
    score([guitar({ a: { "0:0": [{ at: "0", value: 8, tuplet: triplet, notes: { s1: fret(1, { bend: { type: "bend", semitones: 2 } }) } }, { at: "1/12", value: 8, notes: { s1: fret(1, { bend: { semitones: 2, type: "bend" } }) }, ...second }] } })]);
  const told = (second: Partial<BeatJSON>) => over(json(second), at("guitar", "0"), at("guitar", "1/12"));
  expect(told({ tuplet: { start: "1/4", end: "1/2", normal: 2, actual: 3 } })).toMatchObject({ beats: { count: 2, tuplet: ratio }, notes: { fields: { bend: { type: "bend", semitones: 2 } } } });
  expect(told({ tuplet: triplet, notes: { s1: fret(1, { bend: { type: "bend", semitones: 1 } }) } }).notes?.fields.bend).toBe(MIXED);
  expect(told({ tuplet: triplet, notes: { s1: fret(1) } }).notes?.fields.bend).toBe(MIXED);
});

test("both voices of the staves selected are in it, an empty second one adding nothing", () => {
  const first = [{ at: "0", value: 1, notes: { n72: { accent: true } } }] satisfies Beat[];
  const alone = over(score([voice({ a: { "0:0": first } })]), at("voice"), at("voice"));
  expect(alone).toMatchObject({ voice: 0, beats: { count: 1 }, notes: { count: 1, fields: { accent: true } } });
  const both = over(score([voice({ a: { "0:0": first, "0:1": [{ at: "0", value: 1, notes: { n60: {} } }] } })]), at("voice"), at("voice"));
  expect(both).toMatchObject({ voice: 0, beats: { count: 2, value: 1 }, notes: { count: 2, fields: { accent: MIXED } } });
  // The voice is the cursor's.
  expect(over(score([voice({ a: { "0:0": first } })]), at("voice"), at("voice", "0", 0, { voice: "0:1" })).voice).toBe(1);
});

test("over several parts there is no one part; the kind is theirs when they are alike", () => {
  const json = score([guitar({}, "one"), guitar({}, "two"), voice({})]);
  expect(over(json, at("one"), at("two"))).toMatchObject({ kind: "fretted", partId: null });
  expect(over(json, at("two"), at("voice"))).toMatchObject({ kind: null, partId: null });
});

test("a mark only some kinds of parts have is told of those alone", () => {
  const json = score([
    guitar({ a: { "0:0": [{ at: "0", value: 1, stroke: "down", notes: { s1: fret(1, { vibrato: true, accent: true }) } }] } }),
    voice({ a: { "0:0": [{ at: "0", value: 1, lyric: "la", notes: { n60: { accent: true, spell: "C" } } }] } }),
  ]);
  const { beats, notes } = over(json, at("guitar"), at("voice"));
  expect(beats?.fields).toMatchObject({ stroke: "down" });
  expect(notes?.fields).toMatchObject({ vibrato: true, spell: "C", fret: 1, accent: true });
});

test("chords and lyrics are of the strings and the staves, not of drums, though a file can have put them there", () => {
  const words = { chord: { name: "Am" }, lyric: "la" };
  const kick = { p36: {} };
  const json = score([
    guitar({ a: { "0:0": [{ at: "0", value: 1, notes: { s1: fret(1) } }] } }),
    voice({ a: { "0:0": [{ at: "0", value: 1, ...words, notes: { n60: {} } }] } }),
    drums({ a: { "0:0": [{ at: "0", value: 1, lyric: "lo", notes: kick }] } }),
  ]);
  // The guitar could have them too, and has not.
  expect(over(json, at("guitar"), at("voice")).beats?.fields).toMatchObject({ chord: MIXED, lyric: MIXED });
  expect(over(json, at("voice"), at("drums")).beats?.fields).toMatchObject(words);
  expect(atCursor(json, at("drums")).beats?.fields).toMatchObject({ chord: undefined, lyric: undefined });
});

test("a chord is told with the diagram its part shows, equal ones as one, and whether each has one that could", () => {
  const C = { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 };
  const beats = (...chords: BeatJSON["chord"][]) => {
    const json = score([guitar({ a: { "0:0": chords.map((chord, index) => ({ at: ["0", "1/4", "1/2"][index]!, notes: { s1: fret(1) }, ...(chord && { chord }) })) } })]);
    const { chord, diagrams } = over(json, at("guitar"), at("guitar", ["0", "1/4", "1/2"][chords.length - 1]!)).beats!.fields;
    return { chord, diagrams };
  };
  expect(beats({ name: "C", diagram: C }, { name: "C", diagram: { ...C, frets: [...C.frets] } })).toEqual({ chord: { name: "C", diagram: C }, diagrams: true });
  expect(beats({ name: "C", diagram: C }, { name: "C" })).toEqual({ chord: MIXED, diagrams: MIXED });
  // A name no shape is known for could not have one.
  expect(beats({ name: "C", diagram: C }, { name: "N.C." })).toEqual({ chord: MIXED, diagrams: true });
  // One for four strings is not drawn on six.
  expect(beats({ name: "C", diagram: { frets: [3, 0, 0, 0], firstFret: 1 } })).toEqual({ chord: { name: "C" }, diagrams: undefined });
  expect(beats(undefined, undefined)).toEqual({ chord: undefined, diagrams: undefined });
});

test("whole bars selected are counted, with every beat in them, those past the end of the bar too", () => {
  const json = score([guitar({ a: { "0:0": [{ at: "0", value: 1, notes: { s1: fret(1) } }, { at: "1", value: 4, notes: { s1: fret(2) } }] } })]);
  const cursor = at("guitar");
  expect(selectedSummary(json, { cursor, selection: barsFrom(cursor, cursor) })).toMatchObject({ barCount: 1, beats: { count: 2 }, notes: { count: 2 } });
  expect(selectedSummary(json, { cursor, selection: barsFrom(cursor, { ...cursor, barId: "b" }) })).toMatchObject({ barCount: 2, beats: { count: 3 } });
});

test("a selection whose end is gone is none: what is at the cursor is selected", () => {
  const json = score([guitar({ a: { "0:0": [{ at: "0", notes: { s1: fret(1) } }] } })]);
  const cursor = at("guitar");
  expect(selectedSummary(json, { cursor, selection: from(cursor, { ...cursor, barId: "gone" }) })).toEqual(atCursor(json, cursor));
});

test("a pitched note is named as it is written: by its own spelling, else the key's, an octave going from C to B", () => {
  const major = (fifths: number) => ({ fifths, mode: "major" }) as const;
  expect(["n60", "n59", "n61", "n70"].map((key) => noteName(key, undefined, major(0)))).toEqual(["C4", "B3", "C♯4", "A♯4"]);
  expect(noteName("n70", undefined, major(-2))).toBe("B♭4");
  expect(noteName("n60", "B#", major(0))).toBe("B♯3");
  expect(noteName("n59", "Cb", major(0))).toBe("C♭4");
  expect(noteName("n67", "Fx", major(0))).toBe("F♯♯4");
  expect(noteName("n69", "Bbb", major(0))).toBe("B♭♭4");
  // One that does not name the pitch is not the one drawn.
  expect(noteName("n60", "D", major(0))).toBe("C4");
  expect([alterOf("n61", undefined, major(-3)), alterOf("n61", undefined, major(1)), alterOf("n60", "B#", major(0)), alterOf("n60", undefined, major(0))]).toEqual([-1, 1, 1, 0]);
});
