// How chords are held (docs/spec/schema.md, 6.1): diagrams, the voicings of a name on a tuning, and
// a chord moved or renamed with its diagram.
import fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  type ChordDiagramJSON,
  chordDiagram,
  chordDiagramSchema,
  chordShapes,
  type ChordSymbolJSON,
  chordTuning,
  diagramFor,
  type KeySignature,
  movedChord,
  parseChordName,
  renamedChord,
  STANDARD_GUITAR,
  tuningFor,
  usualShape,
} from "../src/index";

const C_MAJOR: KeySignature = { fifths: 0, mode: "major" };
/** The frets of a diagram as players write them, the lowest string first: "x32010". */
const written = ({ frets }: ChordDiagramJSON) => [...frets].reverse().map((fret) => (fret < 0 ? "x" : fret > 9 ? `(${fret})` : fret)).join("");
/** The frets of a diagram from the way players write them. */
const held = (text: string) => [...text].reverse().map((fret) => (fret === "x" ? -1 : Number(fret)));
const shapes = (name: string, tuning: readonly number[] = STANDARD_GUITAR) => chordShapes(name, tuning).map(written);

describe("a diagram", () => {
  test("has its barres in order, without those no two strings are on", () => {
    expect(chordDiagram(held("133211"), { barres: [3, 1, 1, 2, 0] })).toEqual({ frets: [1, 1, 2, 3, 3, 1], firstFret: 1, barres: [1, 3] });
    expect(chordDiagram(held("x32010"), { barres: [1] })).toEqual({ frets: [0, 1, 0, 2, 3, -1], firstFret: 1 });
  });

  test("starts at the fret given while it shows every fret, else at the lowest that does", () => {
    expect(chordDiagram(held("577655"), { firstFret: 5 })?.firstFret).toBe(5);
    expect(chordDiagram(held("577655"), { firstFret: 4 })?.firstFret).toBe(4);
    expect(chordDiagram(held("577655"), { firstFret: 1 })?.firstFret).toBe(3);
    expect(chordDiagram(held("577655"))?.firstFret).toBe(3);
    expect(chordDiagram(held("x3555x"))?.firstFret).toBe(1);
    expect(chordDiagram(held("000000"), { firstFret: 7 })?.firstFret).toBe(7);
    // One no diagram starts at, as a file can say, is no reason to have none.
    for (const firstFret of [0, -1, 1.5, 37, NaN]) expect([held("x32010"), held("000000")].map((frets) => chordDiagram(frets, { firstFret })?.firstFret)).toEqual([1, 1]);
  });

  test("is none when it cannot be drawn, or no string is played", () => {
    expect(chordDiagram(held("xxxxxx"))).toBeNull();
    expect(chordDiagram(held("1xxxx6"))).toBeNull();
    expect(chordDiagram(held("123"))).toBeNull();
    expect(chordDiagram([0, 0, 0, 37])).toBeNull();
    expect(chordDiagram([0, 0, 0, 1.5])).toBeNull();
    expect(chordDiagram([])).toBeNull();
  });

  test("is shown by a part with as many strings: a fretted one by its own, one on a staff by those of a guitar, drums by none", () => {
    const chord: ChordSymbolJSON = { name: "C", diagram: chordDiagram(held("x32010"))! };
    const bass = tuningFor("standard", 4);
    expect(chordTuning({ kind: "fretted", tuning: bass })).toEqual(bass);
    expect(chordTuning({ kind: "pitched", tuning: [] })).toEqual(STANDARD_GUITAR);
    expect(diagramFor(chord, { kind: "fretted", tuning: STANDARD_GUITAR })).toBe(chord.diagram);
    expect(diagramFor(chord, { kind: "pitched", tuning: [] })).toBe(chord.diagram);
    expect(diagramFor(chord, { kind: "fretted", tuning: bass })).toBeUndefined();
    expect(diagramFor(chord, { kind: "percussion", tuning: [] })).toBeUndefined();
    expect(diagramFor({ name: "C" }, { kind: "pitched", tuning: [] })).toBeUndefined();
  });
});

describe("the ways to hold a chord", () => {
  test.each([
    ["C", "x32010"],
    ["D", "xx0232"],
    ["E", "022100"],
    ["F", "133211"],
    ["G", "320003"],
    ["A", "x02220"],
    ["B", "x24442"],
    ["Bb", "x13331"],
    ["Ab", "466544"],
    ["Am", "x02210"],
    ["Bm", "x24432"],
    ["Cm", "x35543"],
    ["Dm", "xx0231"],
    ["Em", "022000"],
    ["Fm", "133111"],
    ["Gm", "355333"],
    ["F#m", "244222"],
    ["C7", "x32310"],
    ["D7", "xx0212"],
    ["E7", "020100"],
    ["F7", "131211"],
    ["G7", "320001"],
    ["A7", "x02020"],
    ["B7", "x21202"],
    ["Am7", "x02010"],
    ["Bm7", "x24232"],
    ["Dm7", "xx0211"],
    ["Em7", "020000"],
    ["Cmaj7", "x32000"],
    ["Fmaj7", "xx3210"],
    ["Gmaj7", "320002"],
    ["F#m7b5", "2x221x"],
    ["Bdim7", "x2313x"],
    ["C+", "x32110"],
    ["Dsus2", "xx0230"],
    ["Dsus4", "xx0233"],
    ["Asus4", "x02230"],
    ["Cadd9", "x32030"],
    ["Am6", "x02212"],
    ["C9", "x32333"],
    ["Dalt", "x54566"],
    ["A5", "x022xx"],
    ["G5", "355xxx"],
    ["C/G", "332010"],
    ["C/E", "032010"],
    ["D/F#", "200232"],
    ["G/B", "x20003"],
    ["Am/G", "302210"],
  ])("%s starts with the one every player knows, %s", (name, first) => {
    expect(shapes(name)[0]).toBe(first);
  });

  test("a power chord is on the low strings, whatever its root: not two notes high up", () => {
    const fives = (tuning?: readonly number[]) => ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].map((root) => shapes(`${root}5`, tuning)[0]);
    expect(fives()).toEqual(["x355xx", "x466xx", "xx02xx", "xx13xx", "022xxx", "133xxx", "244xxx", "355xxx", "466xxx", "x022xx", "x133xx", "x244xx"]);
    expect(fives(tuningFor("standard", 7))).toEqual(["133xxxx", "244xxxx", "xxx02xx", "466xxxx", "x022xxx", "x133xxx", "x244xxx", "x355xxx", "x466xxx", "xx022xx", "xx133xx", "022xxxx"]);
    expect(fives(tuningFor("drop", 6))).toEqual(["x355xx", "x466xx", "000xxx", "111xxx", "222xxx", "333xxx", "444xxx", "555xxx", "666xxx", "x022xx", "x133xx", "x244xx"]);
    // Tuned a semitone down, a C is held as a C#.
    expect(fives(STANDARD_GUITAR.map((pitch) => pitch - 1)).slice(0, 2)).toEqual(["x466xx", "xx02xx"]);
  });

  test("the barre of one held with a finger over the strings is told, and where up the neck it starts", () => {
    expect(chordShapes("F", STANDARD_GUITAR)[0]).toEqual({ frets: [1, 1, 2, 3, 3, 1], firstFret: 1, barres: [1] });
    expect(chordShapes("C9", STANDARD_GUITAR)[0]).toMatchObject({ barres: [3] });
    expect(chordShapes("A", STANDARD_GUITAR)[1]).toEqual({ frets: [5, 5, 6, 7, 7, 5], firstFret: 5, barres: [5] });
    expect(chordShapes("C", STANDARD_GUITAR)[0]).not.toHaveProperty("barres");
  });

  test("other tunings have their own", () => {
    const dropD = tuningFor("drop", 6);
    expect([shapes("D5", dropD)[0], shapes("G5", dropD)[0], shapes("C", dropD)[0]]).toEqual(["000xxx", "555xxx", "x32010"]);
    expect(shapes("D", dropD)).toContain("000232");
    expect(["C", "E", "G", "A7"].map((name) => shapes(name, tuningFor("standard", 4))[0])).toEqual(["x320", "0221", "3200", "5420"]);
    expect(["C", "E", "D"].map((name) => shapes(name, tuningFor("standard", 7))[0])).toEqual(["xx32010", "x022100", "xxx0232"]);
    // More tones than a bass has strings.
    expect(shapes("C7(b9,#11)", tuningFor("standard", 4))).toEqual([]);
  });

  test("the bass is the lowest note, not only the lowest string: not with an open string under it, and on a ukulele on any string", () => {
    // The open fifth string is a semitone under the sixth at the sixth fret.
    expect(shapes("D/Bb").filter((shape) => /^[6-9]0/.test(shape))).toEqual([]);
    expect(shapes("D/Bb").length).toBeGreaterThan(0);
    const ukulele = [69, 64, 60, 67];
    expect(shapes("C", ukulele)).toContain("0003");
    for (const name of ["C", "Am7", "G7/D"]) {
      const bass = parseChordName(name)!.bass === undefined ? parseChordName(name)!.classes[0] : 2;
      for (const { frets } of chordShapes(name, ukulele)) expect(Math.min(...frets.flatMap((fret, string) => (fret < 0 ? [] : [ukulele[string]! + fret]))) % 12).toBe(bass);
    }
  });

  test("the most usual one is the first of them, one of its own for each who asks", () => {
    const [first] = chordShapes("F", STANDARD_GUITAR);
    usualShape("F", STANDARD_GUITAR)!.frets[0] = 9;
    expect(usualShape("F", STANDARD_GUITAR)).toEqual(first);
    expect(usualShape("F", tuningFor("standard", 4))).toEqual(chordShapes("F", tuningFor("standard", 4))[0]);
    expect(usualShape("N.C.", STANDARD_GUITAR)).toBeUndefined();
  });

  test("as many as asked for; none for a name that is not understood, nor for a tuning no part has", () => {
    expect(chordShapes("C", STANDARD_GUITAR)).toHaveLength(12);
    expect(chordShapes("C", STANDARD_GUITAR, 3).map(written)).toEqual(shapes("C").slice(0, 3));
    expect(chordShapes("N.C.", STANDARD_GUITAR)).toEqual([]);
    expect(chordShapes("C", [])).toEqual([]);
    expect(chordShapes("C", STANDARD_GUITAR.slice(0, 3))).toEqual([]);
  });

  test("on any tuning each can be drawn and held, has its bass lowest and no note that is not in the chord", () => {
    const tuning = fc.array(fc.integer({ min: 23, max: 67 }), { minLength: 4, maxLength: 7 }).map((pitches) => pitches.sort((a, b) => b - a));
    const name = fc.tuple(fc.constantFrom("C", "F#", "Bb"), fc.constantFrom("", "m", "7", "maj7", "m7b5", "9", "13", "5", "6/9", "alt", "sus4"), fc.constantFrom("", "/E", "/Ab")).map((each) => each.join(""));
    fc.assert(
      fc.property(name, tuning, (chord, strings) => {
        const { classes, optional, bass } = parseChordName(chord)!;
        const lowest = bass === undefined ? classes[0]! : parseChordName(bass)!.classes[0]!;
        const found = chordShapes(chord, strings);
        expect(new Set(found.map(written)).size).toBe(found.length);
        for (const diagram of found) {
          expect(chordDiagramSchema.parse(diagram)).toEqual(diagram);
          const played = diagram.frets.flatMap((fret, string) => (fret < 0 ? [] : [(strings[string]! + fret) % 12]));
          expect(played.at(-1)).toBe(lowest);
          expect(Math.min(...diagram.frets.flatMap((fret, string) => (fret < 0 ? [] : [strings[string]! + fret]))) % 12).toBe(lowest);
          expect(new Set([...played, ...optional])).toEqual(new Set([...classes, lowest]));
          const fingers = diagram.frets.filter((fret) => fret > 0);
          expect(Math.max(0, ...fingers) - Math.min(...fingers, 99)).toBeLessThan(4);
          const underBarres = (diagram.barres ?? []).reduce((sum, barre) => sum + fingers.filter((fret) => fret === barre).length - 1, 0);
          expect(fingers.length - underBarres).toBeLessThanOrEqual(4);
        }
      }),
      { numRuns: 60 },
    );
  });
});

describe("a chord moved a semitone", () => {
  const chord = (name: string, frets?: string, more: Parameters<typeof chordDiagram>[1] = {}): ChordSymbolJSON => ({ name, ...(frets !== undefined && { diagram: chordDiagram(held(frets), more)! }) });
  const moved = (from: ChordSymbolJSON, by: 1 | -1, tuning: readonly number[] = STANDARD_GUITAR) => movedChord(from, by, C_MAJOR, tuning);

  test("slides its diagram along when no string is open, its barre too", () => {
    expect(moved(chord("F", "133211", { barres: [1] }), 1)).toEqual(chord("F#", "244322", { barres: [2] }));
    expect(moved(chord("A", "577655", { firstFret: 5, barres: [5] }), -1)).toEqual(chord("Ab", "466544", { firstFret: 4, barres: [4] }));
    // Off the nut, a diagram says where on the neck it is.
    expect(moved(chord("C", "x35553", { barres: [3] }), 1)).toEqual(chord("C#", "x46664", { firstFret: 4, barres: [4] }));
  });

  test("down from the first fret its strings are open", () => {
    expect(moved(chord("F", "133211", { barres: [1] }), -1)).toEqual(chord("E", "022100"));
  });

  test("with an open string takes the first way to hold the new name, and none when that has none", () => {
    expect(moved(chord("E", "022100"), 1)).toEqual({ name: "F", diagram: chordShapes("F", STANDARD_GUITAR)[0] });
    const bass = tuningFor("standard", 4);
    expect(moved(chord("C7(b9,#11)", "0000"), 1, bass)).toEqual({ name: "C#7(b9,#11)" });
    expect(moved(chord("D5", "xx02xx"), -1)).toEqual(chord("Db5", "x466xx", { firstFret: 4 }));
  });

  test("a diagram for other strings slides too, or goes: it never shows another chord than the name", () => {
    const bass = tuningFor("standard", 4);
    expect(moved(chord("F", "133211"), 1, bass)).toEqual(chord("F#", "244322"));
    expect(moved(chord("E", "022100"), 1, bass)).toEqual({ name: "F" });
  });

  test("a name alone stays a name alone, and what is not understood stays all it is", () => {
    expect(moved(chord("C/E"), -1)).toEqual({ name: "B/D#" });
    const solo = chord("Solo", "x32010");
    expect(moved(solo, 1)).toBe(solo);
  });
});

test("another name typed on a chord that shows a diagram shows its own; the same name keeps the one there, and an empty one takes the chord away", () => {
  const own: ChordSymbolJSON = { name: "Am7", diagram: chordDiagram(held("575555"), { firstFret: 5 })! };
  expect(renamedChord(own, " am7 ", STANDARD_GUITAR)).toBe(own);
  // Stored with another sign, as a file can bring it, it is the same name.
  expect(renamedChord({ ...own, name: "B♭m7" }, "B♭m7", STANDARD_GUITAR)).toEqual({ ...own, name: "Bbm7" });
  expect(renamedChord(own, "c", STANDARD_GUITAR)).toEqual({ name: "C", diagram: chordShapes("C", STANDARD_GUITAR)[0] });
  expect(renamedChord(own, "N.C.", STANDARD_GUITAR)).toEqual({ name: "N.C." });
  // One that is not shown, for a guitar on a bass, goes with the name.
  expect(renamedChord(own, "C", tuningFor("standard", 4))).toEqual({ name: "C" });
  expect(renamedChord({ name: "Am7" }, "C", STANDARD_GUITAR)).toEqual({ name: "C" });
  expect(renamedChord(undefined, "e♭", STANDARD_GUITAR)).toEqual({ name: "Eb" });
  expect(renamedChord(own, "  ", STANDARD_GUITAR)).toBeNull();
  expect(renamedChord(undefined, "", STANDARD_GUITAR)).toBeNull();
});
