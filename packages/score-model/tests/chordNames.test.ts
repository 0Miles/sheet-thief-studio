// The names of chord symbols (docs/spec/schema.md, 6.1): what a name says, how it is written, and the
// chord a semitone away.
import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { type KeySignature, MAX_CHORD_NAME, normalChordName, parseChordName, transposedChordName } from "../src/index";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** The tones a name says, the root first. */
const tones = (name: string) => parseChordName(name)?.classes.map((each) => NOTES[each]).join(" ") ?? null;

describe("what a chord name says", () => {
  test.each([
    ["C", "C E G"],
    ["Cmaj", "C E G"],
    ["CM", "C E G"],
    ["Am", "A C E"],
    ["A-", "A C E"],
    ["Amin", "A C E"],
    ["A5", "A E"],
    ["Cdim", "C D# F#"],
    ["C°", "C D# F#"],
    ["CDIM7", "C D# F# A"],
    ["C+", "C E G#"],
    ["Caug", "C E G#"],
    ["C(b5)", "C E F#"],
    ["C-5", "C E F#"],
    ["Csus4", "C F G"],
    ["Csus", "C F G"],
    ["C4", "C F G"],
    ["Csus2", "C D G"],
    ["Csus2sus4", "C D F G"],
    ["Dadd9", "D E F# A"],
    ["C2", "C D E G"],
    ["Cm(add9)", "C D D# G"],
    ["Cmadd9", "C D D# G"],
    ["CMadd9", "C D E G"],
    ["C6", "C E G A"],
    ["Cm6", "C D# G A"],
    ["G6/9", "G A B D E"],
    ["G69", "G A B D E"],
    ["C7", "C E G A#"],
    ["Bbmaj7", "A# D F A"],
    ["BbM7", "A# D F A"],
    ["C7M", "C E G B"],
    ["CMaj7", "C E G B"],
    ["CMA7", "C E G B"],
    ["C△", "C E G B"],
    ["CΔ7", "C E G B"],
    ["Am7", "A C E G"],
    ["AMI7", "A C E G"],
    ["C−7", "C D# G A#"],
    ["Bdim7", "B D F G#"],
    ["Bo7", "B D F G#"],
    ["F#m7b5", "F# A C E"],
    ["F♯m7♭5", "F# A C E"],
    ["F#-7-5", "F# A C E"],
    ["Cø", "C D# F# A#"],
    ["Cø7", "C D# F# A#"],
    ["Cm(maj7)", "C D# G B"],
    ["CmM7", "C D# G B"],
    ["CmMaj9", "C D D# G B"],
    ["C+7", "C E G# A#"],
    ["C7+", "C E G# A#"],
    ["C7#5", "C E G# A#"],
    ["C7+5", "C E G# A#"],
    ["Caug7", "C E G# A#"],
    ["C7sus4", "C F G A#"],
    ["C9sus4", "C D F G A#"],
    ["C9", "C D E G A#"],
    ["Cmaj9", "C D E G B"],
    ["Cm9", "C D D# G A#"],
    ["Cm7(9)", "C D D# G A#"],
    ["Cm11", "C D D# F G A#"],
    ["Cm7add11", "C D# F G A#"],
    ["C13", "C D E G A A#"],
    ["C7(9,13)", "C D E G A A#"],
    ["E7#9", "E G G# B D"],
    ["E7+9", "E G G# B D"],
    ["C7b9", "C C# E G A#"],
    ["C7(b9,#11)", "C C# E F# G A#"],
    ["C7(b9, #11)", "C C# E F# G A#"],
    ["C7b9#11", "C C# E F# G A#"],
    ["C13b9", "C C# E G A A#"],
    ["Cmaj7#11", "C E F# G B"],
    ["Cmaj7(#11)", "C E F# G B"],
    ["Dalt", "D F F# A# C"],
    ["D7alt", "D F F# A# C"],
    ["C7no5", "C E A#"],
    ["C7(no3)", "C G A#"],
    ["Cm(b6)", "C D# G G#"],
    // A flat belongs to the root where the rest can be read so.
    ["Bb", "A# D F"],
    ["Cb5", "B F#"],
    ["Abb5", "G# C D"],
    ["Ebbm", "D F A"],
  ])("%s", (name, expected) => {
    expect(tones(name)?.split(" ").sort()).toEqual(expected.split(" ").sort());
    // The root first.
    expect(tones(name)?.split(" ")[0]).toBe(expected.split(" ")[0]);
  });

  test("the bass after a slash is a note of its own, but the slash of 6/9 and the root itself are none", () => {
    expect(parseChordName("C/G")).toMatchObject({ root: "C", suffix: "", bass: "G", classes: [0, 4, 7] });
    expect(parseChordName("Dm7/G")).toMatchObject({ root: "D", suffix: "m7", bass: "G" });
    expect(parseChordName("G6/9/B♭")).toMatchObject({ root: "G", suffix: "6/9", bass: "Bb" });
    expect(parseChordName("G6/9")).not.toHaveProperty("bass");
    expect(parseChordName("C/C")).not.toHaveProperty("bass");
  });

  test("the root is told in ASCII, what comes after it as it was written", () => {
    expect(parseChordName("B♭△7")).toMatchObject({ root: "Bb", suffix: "△7" });
    expect(parseChordName("F𝄪m7♭5/C♯")).toMatchObject({ root: "F##", suffix: "m7♭5", bass: "C#" });
  });

  test("a player leaves out the fifth of four tones or more, and what an eleventh or a thirteenth is stacked on", () => {
    const optional = (name: string) => parseChordName(name)?.optional.map((each) => NOTES[each]).sort().join(" ");
    expect(["C", "C7", "C7b5", "C9", "C11", "Cm11", "C13", "C5"].map(optional)).toEqual(["", "G", "", "G", "D E G", "D G", "D G", ""]);
  });

  test.each(["", "N.C.", "NC", "Intro", "Coda", "Bass", "Go", "Do", "Fade", "H", "am", "C/", "C/H", "C7/", "C()", "C(9", "C9)", "Cm5", "C79", "C713", "C7maj7", "C b5", "Cfoo", "C7b10", "C7#13", "C,", "C%", "Cm7♮9"])("%o is no chord", (name) => {
    expect(parseChordName(name)).toBeNull();
  });

  test("any text can be asked about", () => {
    fc.assert(fc.property(fc.oneof(fc.string(), fc.string({ unit: fc.constantFrom(..."CDb#m7M(/,)9+-△øsuadg513") })), (name) => void parseChordName(name)));
  });
});

test("a name is written with its letters in capitals and ASCII accidentals once it is understood, else as typed", () => {
  const written = [
    ["am7", "Am7"],
    ["  Am7 ", "Am7"],
    ["b", "B"],
    ["bb", "Bb"],
    ["bbm7", "Bbm7"],
    ["c/g", "C/G"],
    ["f#m7b5/bb", "F#m7b5/Bb"],
    ["e♭maj7", "Ebmaj7"],
    ["C7♭9", "C7b9"],
    ["g6/9", "G6/9"],
    ["CMaj7", "CMaj7"],
    ["n.c.", "n.c."],
    ["intro", "intro"],
    ["dim", "dim"],
    [" 副歌 ", "副歌"],
    ["", ""],
  ];
  expect(written.map(([typed]) => normalChordName(typed!))).toEqual(written.map(([, name]) => name));
});

describe("a chord a semitone away", () => {
  const key = (fifths: number): KeySignature => ({ fifths, mode: "major" });

  test("in C major its root goes up to a sharp and down to a flat, but to E♭ and B♭ both ways", () => {
    const all = (by: 1 | -1) => ["C", "D", "Eb", "F", "G", "A", "B"].map((name) => transposedChordName(name, by, key(0)));
    expect(all(1)).toEqual(["C#", "Eb", "E", "F#", "G#", "Bb", "C"]);
    expect(all(-1)).toEqual(["B", "Db", "D", "E", "Gb", "Ab", "Bb"]);
  });

  test("in a key with sharps or flats it is spelled as the key has it, whichever way it goes", () => {
    expect([1, -1].map((by) => transposedChordName(by === 1 ? "Fm" : "Gm", by as 1 | -1, key(2)))).toEqual(["F#m", "F#m"]);
    expect([1, -1].map((by) => transposedChordName(by === 1 ? "Fm" : "Gm", by as 1 | -1, key(-2)))).toEqual(["Gbm", "Gbm"]);
    // D♯ and A♯ only where the key has them.
    expect([3, 4, 5].map((fifths) => transposedChordName("D", 1, key(fifths)))).toEqual(["Eb", "D#", "D#"]);
    expect([3, 4, 5].map((fifths) => transposedChordName("A", 1, key(fifths)))).toEqual(["Bb", "Bb", "A#"]);
  });

  test("its bass is spelled as the interval it is over the root", () => {
    expect(transposedChordName("C/E", -1, key(0))).toBe("B/D#");
    expect(transposedChordName("D/F#", -1, key(0))).toBe("Db/F");
    expect(transposedChordName("Am/C", 1, key(0))).toBe("Bbm/Db");
    expect(transposedChordName("F/A", 1, key(0))).toBe("F#/A#");
    expect(transposedChordName("Dm7/G", 1, key(0))).toBe("Ebm7/Ab");
  });

  test("what comes after the root stays as it was written; a name that is not understood has none, nor one that would be too long", () => {
    expect(transposedChordName("B♭△7(♯11)", 1, key(0))).toBe("B△7(♯11)");
    expect(transposedChordName("Abb5", -1, key(0))).toBe("G(b5)");
    expect(transposedChordName("N.C.", 1, key(0))).toBeNull();
    const long = `C7${"(b9)".repeat(7)}#9`;
    expect(long).toHaveLength(MAX_CHORD_NAME);
    expect(transposedChordName(long, -1, key(0))).toHaveLength(MAX_CHORD_NAME);
    expect(transposedChordName(long, 1, key(0))).toBeNull();
  });

  test("up and down again it has the same tones, in every key", () => {
    const root = fc.tuple(fc.constantFrom(..."ABCDEFG"), fc.constantFrom("", "#", "b")).map((each) => each.join(""));
    const suffix = fc.constantFrom("", "m", "7", "maj7", "m7b5", "6/9", "sus4", "7(b9,#11)", "°7");
    fc.assert(
      fc.property(root, suffix, fc.option(root, { nil: undefined }), fc.integer({ min: -7, max: 7 }), fc.constantFrom(1 as const, -1 as const), (note, rest, bass, fifths, by) => {
        const name = note + rest + (bass === undefined ? "" : `/${bass}`);
        const back = transposedChordName(transposedChordName(name, by, key(fifths))!, by === 1 ? -1 : 1, key(fifths))!;
        const sounds = (each: string) => {
          const parsed = parseChordName(each)!;
          return [parsed.suffix, parsed.classes, parsed.bass && parseChordName(parsed.bass)!.classes[0]];
        };
        expect(sounds(back)).toEqual(sounds(name));
      }),
    );
  });
});
