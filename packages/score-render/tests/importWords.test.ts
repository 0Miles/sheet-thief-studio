// What an import makes of the chord symbols and the lyrics of a file (docs/spec/import-export.md, 2.2):
// their names, diagrams and places, the verses, and what is reported of them.
import * as alphaTab from "@coderline/alphatab";
import { type BeatJSON, type ChordSymbolJSON, parseChordName, type PartJSON, type PartKind, SCHEMA_VERSION, type ScoreJSON } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { usualChordName } from "../src/fileChords";
import { type ImportReportItem, importScore } from "../src/index";
import { musicXmlWords } from "../src/musicXmlWords";
import { projectScore } from "../src/projection";
import { fixture } from "./fixtures";
import { ATTRIBUTES, xmlOf } from "./musicXml";
import { again, imported } from "./roundTrip";

const NOTES = { fretted: { s3: { fret: 0 } }, pitched: { n60: { spell: "C" } }, percussion: { p38: {} } };
const AT = ["0", "1/4", "1/2", "3/4"];
const OPEN_C: ChordSymbolJSON = { name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } };

/** A score of one part, a bar of four quarters for each list of what is on them. */
function scoreOf(kind: PartKind, bars: Partial<BeatJSON>[][], tuning = [64, 59, 55, 50, 45, 40]): ScoreJSON {
  const only = { fretted: { tuning, staves: [{ clef: "tab" }] }, pitched: { tuning: [], staves: [{ clef: "treble" }] }, percussion: { tuning: [], staves: [{ clef: "neutral" }] } }[kind];
  const quarters = (more: Partial<BeatJSON>[]): BeatJSON[] => AT.map((at, index) => ({ at, value: 4, dots: 0, notes: NOTES[kind], ...more[index] }));
  const content = Object.fromEntries(bars.map((beats, index) => [`b${index}`, { "0:0": quarters(beats) }]));
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Words",
    bars: bars.map((_, index) => ({ id: `b${index}`, timeSig: { numerator: 4, denominator: 4 }, ...(index === 0 && { tempo: 120 }) })),
    parts: [{ id: "p", name: "Part", kind, capo: 0, program: kind === "fretted" ? 25 : 0, ...only, content } as unknown as PartJSON],
  };
}

interface Read {
  beats: BeatJSON[][];
  report: ImportReportItem[];
}
const beatsIn = ({ score, report }: { score: ScoreJSON; report: ImportReportItem[] }, part = 0, voice = "0:0"): Read => ({ beats: score.bars.map(({ id }) => score.parts[part]!.content[id]![voice] ?? []), report });

/** What an import reads of a score whose projection is changed as `change` does, written as a Guitar Pro 7 file. */
function readChanged(json: ScoreJSON, change: (beats: alphaTab.model.Beat[], staff: alphaTab.model.Staff) => void): Read {
  const settings = new alphaTab.Settings();
  const { score } = projectScore(json, settings);
  const staff = score.tracks[0]!.staves[0]!;
  change(staff.bars.flatMap((bar) => bar.voices[0]!.beats), staff);
  return beatsIn(imported(importScore(new alphaTab.exporter.Gp7Exporter().export(score, settings), "changed.gp")));
}

const chordsOf = ({ beats }: Read) => beats.map((bar) => bar.flatMap(({ at, chord }) => (chord ? [[at, chord.name]] : [])));

test.each([
  ["C△", "Cmaj7"], ["C△9", "Cmaj9"], ["C∆7", "Cmaj7"], ["C7M", "Cmaj7"], ["Cm△", "Cm(maj7)"], ["Em7M", "Em(maj7)"],
  ["Cø", "Cm7b5"], ["F♯ø7", "F#m7b5"], ["C°", "Cdim"], ["C○7", "Cdim7"], ["Bø/D", "Bm7b5/D"],
  ["B♭m7", "Bbm7"], ["C major 7", "Cmaj7"], ["C minor", "Cm"], ["C7 (b9)", "C7(b9)"], ["Ａｍ７", "Am7"],
  // Written so here too, and what no chord is.
  ["CM7", "CM7"], ["C-7", "C-7"], ["Gsus", "Gsus"], ["N.C.", "N.C."], [" Riff \n A ", "Riff A"],
])("the chord name %j is written %j", (written, usual) => {
  expect(usualChordName(written)).toBe(usual);
});

describe("a Guitar Pro file", () => {
  test.each(["fretted", "pitched"] as const)("chord symbols with a diagram, with barres and with none come back as they were, in both voices, on a rest too (%s)", (kind) => {
    const json = scoreOf(kind, [[{ chord: OPEN_C }, { chord: { name: "F", diagram: { frets: [1, 1, 2, 3, 3, 1], firstFret: 1, barres: [1] } } }, { chord: { name: "Bm", diagram: { frets: [7, 7, 7, 9, 9, 7], firstFret: 5, barres: [7] } } }, { chord: { name: "N.C." }, notes: {} }]]);
    json.parts[0]!.content.b0!["0:1"] = [{ at: "0", value: 1, dots: 0, notes: NOTES[kind], chord: { name: "Am7", diagram: { frets: [0, 1, 0, 2, 0, -1], firstFret: 1 } } }];
    const { score, report } = again(json);
    expect(report).toEqual([]);
    expect(Object.values(score.parts[0]!.content)).toEqual(Object.values(json.parts[0]!.content));
  });

  test("a diagram of another number of strings than the part has, or one over too many frets, is left out and reported; the name stays", () => {
    const read = readChanged(scoreOf("fretted", [[{ chord: OPEN_C }, { chord: { ...OPEN_C, name: "D" } }, { chord: { ...OPEN_C, name: "E" } }]]), ([first, second, third]) => {
      first!.chord!.strings = [0, 0, 0, 3];
      second!.chord!.strings = [1, 9, 0, 0, 0, 0];
      // One with no string played says nothing.
      third!.chord!.strings = [-1, -1, -1, -1, -1, -1];
    });
    expect(read.beats[0]!.map(({ chord }) => chord)).toEqual([{ name: "C" }, { name: "D" }, { name: "E" }, undefined]);
    expect(read.report).toEqual([{ loss: "chordDiagram", count: 2, bars: [1] }]);
  });

  test("a name too long is cut; a chord with no name, and one on drums, are left out", () => {
    const long = `C${"x".repeat(40)}`;
    const { beats, report } = readChanged(scoreOf("fretted", [[{ chord: OPEN_C }, { chord: { name: "D" } }]]), ([first, second]) => {
      first!.chord!.name = long;
      second!.chord!.name = " ";
    });
    expect(beats[0]!.map(({ chord }) => chord)).toEqual([{ ...OPEN_C, name: long.slice(0, 32) }, undefined, undefined, undefined]);
    expect(report).toEqual([
      { loss: "chordTruncated", count: 1, bars: [1] },
      { loss: "chord", count: 1, bars: [1] },
    ]);
    const drums = beatsIn(again(scoreOf("percussion", [[], [{ chord: { name: "C" }, lyric: "boom" }]])));
    expect(drums.beats[1]![0]).toEqual({ at: "0", value: 4, dots: 0, notes: { p38: {} } });
    expect(drums.report).toEqual([
      { loss: "lyricOnUnpitched", count: 1, bars: [2] },
      { loss: "chord", count: 1, bars: [2] },
    ]);
  });

  test("the chord symbol of a grace beat goes to its beat, when that has no other", () => {
    const grace = { type: "acciaccatura", notes: { s3: { fret: 2 } } } as const;
    const { beats, report } = readChanged(scoreOf("fretted", [[{ grace }, { grace, chord: { name: "D" } }, { grace, chord: { name: "E" } }]]), (all, staff) => {
      const graces = all.filter(({ graceType }) => graceType !== alphaTab.model.GraceType.None);
      const named = (name: string) => Object.assign(new alphaTab.model.Chord(), { name, showDiagram: false });
      for (const [index, name] of ["C", "F", "E"].entries()) {
        const chord = named(name);
        staff.addChord(chord.uniqueId, chord);
        graces[index]!.chordId = chord.uniqueId;
      }
    });
    expect(beats[0]!.map(({ chord }) => chord?.name)).toEqual(["C", "D", "E", undefined]);
    expect(report).toEqual([{ loss: "chord", count: 1, bars: [1] }]);
  });

  test("four verses come back on either kind of part and in both voices; a melisma is one in every verse that is sung", () => {
    for (const kind of ["fretted", "pitched"] as const) {
      const json = scoreOf(kind, [[{ lyric: "Hel-", lyric2: "Good", lyric4: "x" }, { lyric: "lo", lyric3: "y" }, { lyric: "", lyric2: "", lyric3: "", lyric4: "" }, { lyric2: "bye" }]]);
      json.parts[0]!.content.b0!["0:1"] = [{ at: "0", value: 1, dots: 0, notes: NOTES[kind], lyric: "low", lyric2: "er" }];
      const { score, report } = again(json);
      expect(report).toEqual([]);
      expect(Object.values(score.parts[0]!.content)).toEqual(Object.values(json.parts[0]!.content));
    }
  });

  test("of version 5, whose grace notes are no beats of their own: the lyrics of the file pass over them", () => {
    // The sample with its lyrics on the guitar from its last bar on: a note, a rest, and a note after a grace note.
    const bytes = fixture("round-trip.gp5");
    const words = new TextEncoder().encode("Hel-lo world oh");
    const start = bytes.findIndex((_, index) => words.every((byte, place) => bytes[index + place] === byte));
    const numbers = new DataView(bytes.buffer);
    const [track, bar] = [start - 12, start - 8];
    expect([numbers.getInt32(track, true), numbers.getInt32(bar, true)]).toEqual([3, 1]);
    numbers.setInt32(track, 1, true);
    numbers.setInt32(bar, 4, true);
    const { beats } = beatsIn(imported(importScore(bytes, "grace.gp5")));
    expect(beats[3]!.map(({ grace, lyric }) => [grace !== undefined, lyric])).toEqual([[false, "Hel-"], [true, "lo"]]);
  });

  test("a fifth verse is reported, the four before it kept", () => {
    const { beats, report } = readChanged(scoreOf("pitched", [[{ lyric: "a" }]]), ([first]) => (first!.lyrics = ["1", "2", "3", "4", "5", "6"]));
    expect(beats[0]![0]).toMatchObject({ lyric: "1", lyric2: "2", lyric3: "3", lyric4: "4" });
    expect(report).toEqual([{ loss: "lyricLines", count: 1, bars: [1] }]);
  });
});

/** A part of a MusicXML file, given as the measures of each of its parts. */
function readXml(measures: string[][], voice = "0:0", part = 0): Read {
  const xml = xmlOf("Words", measures.map((each) => each.map((measure, index) => `<measure number="${index + 1}">${index === 0 ? ATTRIBUTES(1) : ""}${measure}</measure>`).join("")));
  return beatsIn(imported(importScore(xml, "words.musicxml")), part, voice);
}
const root = (name: string, element = "root") => `<${element}><${element}-step>${name[0]}</${element}-step>${name.length > 1 ? `<${element}-alter>${name[1] === "#" ? 1 : -1}</${element}-alter>` : ""}</${element}>`;
const degree = (value: number, alter: number, type: string) => `<degree><degree-value>${value}</degree-value><degree-alter>${alter}</degree-alter><degree-type>${type}</degree-type></degree>`;
const harmony = (name: string, kind = "major", more = "", text?: string, attributes = "") => `<harmony>${root(name)}<kind${text === undefined ? "" : ` text="${text}"`}${attributes}>${kind}</kind>${more}</harmony>`;
const note = (duration: number, type: string, more = "", before = "") => `<note>${before}<pitch><step>C</step><octave>4</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type>${more}</note>`;
const quarter = (more = "") => note(4, "quarter", more);
const rest = (duration: number, type: string) => `<note><rest/><duration>${duration}</duration><voice>1</voice><type>${type}</type></note>`;

describe("the chord symbols of a MusicXML file", () => {
  test.each([
    ["C/G", harmony("C", "major", root("G", "bass"))],
    ["F#m7b5", harmony("F#", "half-diminished")],
    ["Cm7b5", harmony("C", "minor-seventh", degree(5, -1, "alter"))],
    ["C7(b9)", harmony("C", "dominant", degree(9, -1, "add"))],
    ["C7(b9,#11)/E", harmony("C", "dominant", degree(9, -1, "add") + degree(11, 1, "add") + root("E", "bass"))],
    ["C7#5", harmony("C", "dominant", degree(5, 1, "alter"))],
    ["Cadd9", harmony("C", "major", degree(9, 0, "add"))],
    ["Cm(maj7)", harmony("C", "major-minor")],
    ["Bbmaj7", harmony("Bb", "major-seventh", "", "△7")],
    ["Cno3", harmony("C", "major", degree(3, 0, "subtract"))],
    // A seventh added to a suspended chord is one of its own.
    ["C7sus4", harmony("C", "suspended-fourth", degree(7, 0, "add"), "7sus4")],
    ["C9sus4", harmony("C", "suspended-fourth", degree(7, 0, "add") + degree(9, 0, "add"), "9sus4")],
    ["C13sus4/G", harmony("C", "suspended-fourth", degree(7, 0, "add") + degree(9, 0, "add") + degree(13, 0, "add") + root("G", "bass"))],
    ["C7sus4(b9)", harmony("C", "suspended-fourth", degree(7, 0, "add") + degree(9, -1, "add"), "7sus4")],
    ["Cmaj7sus2", harmony("C", "suspended-second", degree(7, 1, "add"))],
    ["Csus4add9", harmony("C", "suspended-fourth", degree(9, 0, "add"))],
    // Written with a symbol, the text is what comes after it.
    ["Cmaj7", harmony("C", "major-seventh", "", "7", ' use-symbols="yes"')],
    ["Cm7", harmony("C", "minor-seventh", "", "7", ' use-symbols="yes"')],
    ["Cdim7", harmony("C", "diminished-seventh", "", "7", ' use-symbols="yes"')],
    ["Cm7b5", harmony("C", "half-diminished", "", "7", ' use-symbols="yes"')],
    ["Caug7", harmony("C", "augmented-seventh", "", "7", ' use-symbols="yes"')],
    ["Cmaj9", harmony("C", "major-ninth", "", "9", ' use-symbols="yes"')],
    ["Cm(maj7)", harmony("C", "major-minor", "", "maj7", ' use-symbols="yes"')],
    ["C7", harmony("C", "dominant", "", "7", ' use-symbols="yes"')],
    ["Cm7(b9)", harmony("C", "minor-seventh", "", "7(b9)", ' use-symbols="yes"')],
    // What the text says more than the kind.
    ["C7(b9)", harmony("C", "dominant", "", "7(b9)")],
    ["C7alt", harmony("C", "other", "", "7alt")],
    ["C", harmony("C", "major", root("C", "bass"))],
    ["N.C.", `<harmony><root><root-step text="">C</root-step></root><kind text="N.C.">none</kind></harmony>`],
    ["N.C.", harmony("C", "none")],
    ["Riff & A", `<harmony><root><root-step text="">C</root-step></root><kind text="Riff &amp; A">other</kind></harmony>`],
  ])("%s, whole", (name, element) => {
    const read = readXml([[element + note(16, "whole")]]);
    expect(chordsOf(read)).toEqual([[["0", name]]]);
    expect(read.report).toEqual([]);
  });

  test("every kind there is has a name the score understands, of the tones the kind says", () => {
    const tones: Record<string, number[]> = {
      major: [0, 4, 7], minor: [0, 3, 7], augmented: [0, 4, 8], diminished: [0, 3, 6], dominant: [0, 4, 7, 10], "major-seventh": [0, 4, 7, 11], "minor-seventh": [0, 3, 7, 10],
      "diminished-seventh": [0, 3, 6, 9], "augmented-seventh": [0, 4, 8, 10], "half-diminished": [0, 3, 6, 10], "major-minor": [0, 3, 7, 11], "major-sixth": [0, 4, 7, 9], "minor-sixth": [0, 3, 7, 9],
      "dominant-ninth": [0, 2, 4, 7, 10], "major-ninth": [0, 2, 4, 7, 11], "minor-ninth": [0, 2, 3, 7, 10], "dominant-11th": [0, 2, 4, 5, 7, 10], "major-11th": [0, 2, 4, 5, 7, 11], "minor-11th": [0, 2, 3, 5, 7, 10],
      "dominant-13th": [0, 2, 4, 5, 7, 9, 10], "major-13th": [0, 2, 4, 5, 7, 9, 11], "minor-13th": [0, 2, 3, 5, 7, 9, 10], "suspended-second": [0, 2, 7], "suspended-fourth": [0, 5, 7], power: [0, 7],
    };
    for (const [kind, expected] of Object.entries(tones)) {
      const { beats } = readXml([[harmony("C", kind) + note(16, "whole")]]);
      const parsed = parseChordName(beats[0]![0]!.chord!.name)!;
      // The score need not count the eleventh of a thirteenth chord, nor the third of an eleventh.
      const said = new Set([...parsed.classes, ...parsed.optional]);
      expect(expected.filter((each) => !said.has(each) && !(/1[13]th/.test(kind) && [4, 5].includes(each))), kind).toEqual([]);
      expect([...parsed.classes].filter((each) => !expected.includes(each)), kind).toEqual([]);
    }
  });

  test("a frame is the diagram: the highest string first, those it does not name not played", () => {
    const at = (string: number, fret: number, more = "") => `<frame-note><string>${string}</string><fret>${fret}</fret>${more}</frame-note>`;
    const frame = (notes: string, strings = 6) => `<frame><frame-strings>${strings}</frame-strings><frame-frets>4</frame-frets><first-fret>5</first-fret>${notes}</frame>`;
    const barred = frame(at(6, 5, '<barre type="start"/>') + at(5, 7) + at(4, 7) + at(3, 6) + at(2, 5) + at(1, 5, '<barre type="stop"/>'));
    const read = readXml([[harmony("A", "major", barred) + note(8, "half") + harmony("D", "major", frame(at(1, 5) + at(2, 7), 4)) + note(8, "half")]]);
    expect(read.beats[0]!.map(({ chord }) => chord)).toEqual([{ name: "A", diagram: { frets: [5, 5, 6, 7, 7, 5], firstFret: 5, barres: [5] } }, { name: "D" }]);
    expect(read.report).toEqual([{ loss: "chordDiagram", count: 1, bars: [1] }]);
  });

  test("one of an instrument that transposes is moved with its notes, spelled as they are, staff by staff and from where the file says", () => {
    const transposed = (transpose: string, name: string, more = "") => {
      const { beats, report } = readXml([[`<attributes>${transpose}</attributes>${harmony(name, "minor-seventh", more)}${note(16, "whole")}`]]);
      return { name: beats[0]![0]!.chord!.name, pitch: Object.keys(beats[0]![0]!.notes)[0], report: report.map(({ loss }) => loss) };
    };
    const by = (chromatic: number, diatonic?: number, more = "") => `<transpose>${diatonic === undefined ? "" : `<diatonic>${diatonic}</diatonic>`}<chromatic>${chromatic}</chromatic>${more}</transpose>`;
    // In B flat, E flat, A and F; a guitar's, an octave down, is written as it sounds.
    expect(transposed(by(-2, -1), "D", root("F#", "bass"))).toEqual({ name: "Cm7/E", pitch: "n58", report: ["transposition"] });
    expect(["G", "Bb", "F#"].map((name) => transposed(by(-2), name).name)).toEqual(["Fm7", "Abm7", "Em7"]);
    expect(["C", "F", "C#"].map((name) => transposed(by(-9, -5), name).name)).toEqual(["Ebm7", "Abm7", "Em7"]);
    expect(["C", "Eb"].map((name) => transposed(by(-3), name).name)).toEqual(["Am7", "Cm7"]);
    expect(["C", "Gb"].map((name) => transposed(by(-7), name).name)).toEqual(["Fm7", "Bm7"]);
    expect(transposed(by(0, 0, "<octave-change>-1</octave-change>"), "D")).toEqual({ name: "Dm7", pitch: "n48", report: ["transposition"] });

    const attributes = (transpose: string) => `<attributes>${transpose}</attributes>`;
    const later = readXml([[attributes(by(-2)) + harmony("D") + quarter() + harmony("G") + quarter() + attributes(by(0)) + harmony("D") + note(8, "half"), harmony("D") + note(16, "whole")]]);
    expect(chordsOf(later)).toEqual([[["0", "C"], ["1/4", "F"], ["1/2", "D"]], [["0", "D"]]]);
    const staves = xmlOf("Words", [`<measure number="1">${ATTRIBUTES(2)}${attributes(by(-2).replace("<transpose>", '<transpose number="2">'))}${harmony("D", "major", "<staff>1</staff>")}${note(16, "whole", "<staff>1</staff>")}<backup><duration>16</duration></backup>${harmony("D", "major", "<staff>2</staff>")}${note(16, "whole", "<staff>2</staff>").replace("<voice>1", "<voice>5")}</measure>`]);
    const read = imported(importScore(staves, "words.musicxml"));
    expect([chordsOf(beatsIn(read)), chordsOf(beatsIn(read, 0, "1:0"))]).toEqual([[[["0", "D"]]], [[["0", "C"]]]]);
  });

  test("the frame of a chord moved with a staff is of another chord than its name: it is left out and reported, but on a TAB, whose frets sound as they are", () => {
    const frame = `<frame><frame-strings>6</frame-strings>${[[4, 0], [3, 2], [2, 3], [1, 2]].map(([string, fret]) => `<frame-note><string>${string}</string><fret>${fret}</fret></frame-note>`).join("")}</frame>`;
    const read = readXml([[`<attributes><transpose><chromatic>-2</chromatic></transpose></attributes>${harmony("D", "major", frame)}${note(16, "whole")}`]]);
    expect(read.beats[0]![0]!.chord).toEqual({ name: "C" });
    expect(read.report).toEqual([{ loss: "transposition", count: 1, bars: [] }, { loss: "chordDiagram", count: 1, bars: [1] }]);
    // A guitar tuned a tone lower, its chords written as they are held.
    const tunings = ["D2", "G2", "C3", "F3", "A3", "D4"].map((open, index) => `<staff-tuning line="${index + 1}"><tuning-step>${open[0]}</tuning-step><tuning-octave>${open[1]}</tuning-octave></staff-tuning>`).join("");
    const tab = `<attributes><clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>${tunings}</staff-details><transpose><chromatic>-2</chromatic></transpose></attributes>`;
    const fretted = note(16, "whole", "<notations><technical><string>4</string><fret>0</fret></technical></notations>");
    const lower = readXml([[tab + harmony("D", "major", frame) + fretted]]);
    expect(lower.beats[0]![0]).toMatchObject({ notes: { s4: { fret: 0 } }, chord: { name: "C", diagram: { frets: [2, 3, 2, 0, -1, -1] } } });
    expect(lower.report).toEqual([]);
  });

  test("a > in the value of an attribute ends no tag; a name that never ends takes no longer to read than any other text", () => {
    const read = readXml([[`<harmony font-family='a>b'>${root("C")}<kind text="a>b"/></harmony>` + note(8, "half") + harmony("G") + note(8, "half", '<lyric name="a>b"><text>la</text></lyric>')]]);
    expect(chordsOf(read)).toEqual([[["0", "Ca>b"], ["1/2", "G"]]]);
    expect(read.beats[0]![1]!.lyric).toBe("la");
    // Every way to cut the name in two was tried: a million of them.
    const endless = `<score-partwise><harmony/><${"a".repeat(200_000)}`;
    expect(musicXmlWords(endless)).toEqual({ text: endless, chords: [] });
  }, 5_000);

  test("one after the last note of a pickup bar goes to the beat before and is reported, and makes the bar no longer", () => {
    const pickup = (measures: string[][], part = 0) => {
      const xml = xmlOf("Words", measures.map(([first, ...others]) => `<measure number="0" implicit="yes">${ATTRIBUTES(1)}${first}</measure>${others.map((measure, index) => `<measure number="${index + 1}">${measure}</measure>`).join("")}`));
      const { score, report } = imported(importScore(xml, "words.musicxml"));
      expect(score.bars[0]!.anacrusis).toBe(true);
      return beatsIn({ score, report }, part);
    };
    const after = pickup([[quarter() + harmony("G"), note(16, "whole")]]);
    expect(after.beats[0]!.map(({ at, chord }) => [at, chord?.name])).toEqual([["0", "G"]]);
    expect(after.report).toEqual([{ loss: "chord", count: 1, bars: [1] }]);
    // As long as the longest part: there is room over the rest of another, one for the whole bar none of it.
    const beside = [[quarter() + quarter(), note(16, "whole")], [quarter() + harmony("G"), note(16, "whole")]];
    expect(pickup(beside, 1).beats[0]!.map(({ at, chord }) => [at, chord?.name])).toEqual([["0", undefined], ["1/4", "G"]]);
    expect(pickup(beside, 1).report).toEqual([]);
    const measureRest = `<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>`;
    expect(pickup([[quarter() + harmony("G"), note(16, "whole")], [measureRest, note(16, "whole")]]).beats[0]).toHaveLength(1);
    // In a pickup bar of nothing else, all of it.
    expect(chordsOf(pickup([[harmony("C"), note(16, "whole")]]))[0]).toEqual([["0", "C"]]);
    // One over the rest for the whole bar itself leaves that no longer than the bar; past the end of the bar it goes there too.
    const over = (chord: string) => {
      const { beats, report } = pickup([[quarter(), note(16, "whole")], [chord + measureRest, note(16, "whole")]], 1);
      return [beats[0]!.map(({ at, value, chord: on }) => [at, value, on?.name]), report];
    };
    expect(over(harmony("C"))).toEqual([[["0", 4, "C"]], []]);
    expect(over(harmony("C", "major", "<offset>8</offset>"))).toEqual([[["0", 4, "C"]], [{ loss: "chord", count: 1, bars: [1] }]]);
  });

  test("one goes on the beat it stands on, or on a rest cut in two there, and is no loss", () => {
    const read = readXml([[
      harmony("C") + rest(16, "whole"),
      harmony("C") + rest(8, "half") + harmony("G") + quarter() + quarter(),
      // Over the middle of a rest, and by an offset from where the file is.
      note(8, "half") + harmony("F", "major", "<offset>4</offset>") + rest(8, "half"),
      // Two over one rest.
      harmony("C") + harmony("D", "major", "<offset>8</offset>") + rest(16, "whole"),
      note(16, "whole"),
    ]]);
    expect(chordsOf(read)).toEqual([[["0", "C"]], [["0", "C"], ["1/2", "G"]], [["3/4", "F"]], [["0", "C"], ["1/2", "D"]], []]);
    expect(read.beats[2]!.map(({ at, value }) => [at, value])).toEqual([["0", 2], ["3/4", 4]]);
    expect(read.report).toEqual([]);
  });

  test("one over a note held on goes to the nearest beat with none, and is reported; none goes to another bar or part", () => {
    const read = (part: number) => readXml([
      [harmony("C") + note(12, "half", "<dot/>") + harmony("G", "major", "<offset>-2</offset>") + quarter(), note(16, "whole") + harmony("F"), quarter() + rest(12, "half")],
      [note(16, "whole"), note(16, "whole"), note(16, "whole")],
    ], "0:0", part);
    expect(chordsOf(read(0))).toEqual([[["0", "C"], ["3/4", "G"]], [["0", "F"]], []]);
    expect(chordsOf(read(1))).toEqual([[], [], []]);
    expect(read(0).report).toEqual([{ loss: "chord", count: 2, bars: [1, 2] }]);
  });

  test("a second one on a beat is reported, unless it is the same; so is one with no name", () => {
    const read = readXml([[harmony("C") + harmony("C") + note(8, "half") + harmony("D") + harmony("G") + note(8, "half"), `<harmony><function>V</function><kind>major</kind></harmony>${note(16, "whole")}`]]);
    expect(chordsOf(read)).toEqual([[["0", "C"], ["1/2", "D"]], []]);
    expect(read.report).toEqual([{ loss: "chord", count: 2, bars: [1, 2] }]);
  });

  test("a file ordered by measures, and a second staff, have theirs in their places", () => {
    const part = (id: string, measure: string) => `<part id="${id}">${measure}</part>`;
    const measures = [part("P1", ATTRIBUTES(2) + harmony("C", "major", "<staff>2</staff>") + `<note><pitch><step>C</step><octave>5</octave></pitch><duration>16</duration><voice>1</voice><type>whole</type><staff>1</staff></note><backup><duration>16</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>`) + part("P2", ATTRIBUTES(1) + note(16, "whole")), part("P1", rest(16, "whole")) + part("P2", harmony("G") + note(16, "whole"))];
    const xml = `<?xml version="1.0"?><score-timewise version="4.0"><part-list><score-part id="P1"><part-name>A</part-name></score-part><score-part id="P2"><part-name>B</part-name></score-part></part-list>${measures.map((each, index) => `<measure number="${index + 1}">${each}</measure>`).join("")}</score-timewise>`;
    const result = imported(importScore(new TextEncoder().encode(xml), "timewise.musicxml"));
    expect(chordsOf(beatsIn(result, 0, "1:0"))).toEqual([[["0", "C"]], []]);
    expect(chordsOf(beatsIn(result, 0))).toEqual([[], []]);
    expect(chordsOf(beatsIn(result, 1))).toEqual([[], [["0", "G"]]]);
    expect(result.report).toEqual([]);
  });
});

describe("the lyrics of a MusicXML file", () => {
  const lyric = (inside: string, number?: string) => `<lyric${number === undefined ? "" : ` number="${number}"`}>${inside}</lyric>`;
  const said = (text: string, number?: string, syllabic = "single") => lyric(`<syllabic>${syllabic}</syllabic><text>${text}</text>`, number);
  const versesOf = ({ beats }: Read) => beats.flat().map(({ lyric: one, lyric2, lyric3, lyric4 }) => [one, lyric2, lyric3, lyric4]);

  test("a syllable whose word goes on ends in a -; two on one note are one syllable; what the file escapes is itself", () => {
    const read = readXml([[quarter(said("Hel", "1", "begin")) + quarter(said("lo", "1", "end")) + quarter(said("rock &amp; roll", "1")) + quarter(lyric("<syllabic>end</syllabic><text>a</text><elision/><syllabic>begin</syllabic><text>be-</text>"))]]);
    expect(versesOf(read).map(([first]) => first)).toEqual(["Hel-", "lo", "rock & roll", "a‿be-"]);
    expect(read.report).toEqual([]);
  });

  test("the number of a verse says its line, whichever comes first in the file; from the fifth on they are reported", () => {
    const read = readXml([[quarter(said("two", "2")) + quarter(said("four", "4") + said("one", "1")) + quarter(said("none")) + quarter(said("five", "5") + said("three", "3"))]]);
    expect(versesOf(read)).toEqual([[undefined, "two", undefined, undefined], ["one", undefined, undefined, "four"], ["none", undefined, undefined, undefined], [undefined, undefined, "three", undefined]]);
    expect(read.report).toEqual([{ loss: "lyricLines", count: 1, bars: [1] }]);
  });

  test("verses with names are in the order they come in", () => {
    expect(versesOf(readXml([[quarter(said("a", "verse") + said("b", "chorus")) + quarter(said("c", "chorus")) + note(8, "half", said("d", "verse"))]]))).toEqual([["a", "b", undefined, undefined], [undefined, "c", undefined, undefined], ["d", undefined, undefined, undefined]]);
  });

  test("a syllable held on is a melisma where no verse has another", () => {
    const held = (number: string) => lyric("<extend/>", number);
    expect(versesOf(readXml([[quarter(said("la", "1") + said("li", "2")) + quarter(held("1") + held("2")) + quarter(held("1") + said("lo", "2")) + quarter()]]))).toEqual([["la", "li", undefined, undefined], ["", "", undefined, undefined], [undefined, "lo", undefined, undefined], [undefined, undefined, undefined, undefined]]);
  });
});
