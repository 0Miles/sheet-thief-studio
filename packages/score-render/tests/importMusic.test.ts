// What an import makes of the rhythm and the marks of a file (docs/spec/import-export.md, section 2):
// where each beat stands in its bar, what of a file's rests is written, and grace chords, slurs,
// hairpins, fermatas and accents, into the score and out of it again.
import * as alphaTab from "@coderline/alphatab";
import { type BeatJSON, DYNAMICS, filledBeats, flagsOf, lengthOf, type NoteJSON, type PartJSON, positionKey, positionOf, SCHEMA_VERSION, type ScoreJSON, type TimeSignature, type Tuplet, type TupletRatio, UNITS } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { type ImportReportItem, importScore } from "../src/index";
import { type Projection, projectScore } from "../src/projection";
import { everythingIn, soundOf } from "./comparing";
import { ATTRIBUTES, musicXml, xmlOf } from "./musicXml";
import { again, imported, withoutIds } from "./roundTrip";

const C4: TimeSignature = { numerator: 4, denominator: 4 };
/** A tuplet that lasts a quarter, by its ratio and a position in it. */
const inQuarter = (ratio: TupletRatio, at: number): Tuplet => {
  const from = at - (at % (UNITS / 4));
  return { ...ratio, start: positionKey(from), end: positionKey(from + UNITS / 4) };
};
const triplet = (at: string) => inQuarter({ actual: 3, normal: 2 }, positionOf(at)!);

/** A score of one pitched part, each bar given as its voices. */
function score(bars: Record<string, BeatJSON[]>[], timeSig = C4): ScoreJSON {
  return scoreOf([{ kind: "pitched", bars }], timeSig);
}

function scoreOf(parts: { kind: "pitched" | "fretted" | "percussion"; bars: Record<string, BeatJSON[]>[] }[], timeSig = C4): ScoreJSON {
  const only = {
    fretted: { tuning: [64, 59, 55, 50, 45, 40], program: 25, staves: [{ clef: "tab" }] },
    percussion: { tuning: [], program: 0, staves: [{ clef: "neutral" }] },
    pitched: { tuning: [], program: 0, staves: [{ clef: "treble" }] },
  } as const;
  return {
    schemaVersion: SCHEMA_VERSION,
    title: "Music",
    bars: parts[0]!.bars.map((_, index) => ({ id: `b${index}`, timeSig, ...(index === 0 && { tempo: 120 }) })),
    parts: parts.map(({ kind, bars }, index) => ({ id: `p${index}`, name: kind, kind, capo: 0, ...only[kind], content: Object.fromEntries(bars.map((voices, bar) => [`b${bar}`, voices])) }) as PartJSON),
  };
}

const beat = (at: string, value: BeatJSON["value"], notes: Record<string, NoteJSON> = {}, more: Partial<BeatJSON> = {}): BeatJSON => ({ at, value, dots: 0, notes, ...more });
const C = { n60: { spell: "C" } };
const D = { n62: { spell: "D" } };

/** A note of a MusicXML file, a rest without a step. `parts` are the elements after the voice and before the notations. */
const note = (step: string | null, duration: number, type: string | null, { voice = 1, before = "", parts = "", notations = "" } = {}) =>
  `<note>${before}${step === null ? "<rest/>" : `<pitch><step>${step}</step><octave>4</octave></pitch>`}${duration > 0 ? `<duration>${duration}</duration>` : ""}<voice>${voice}</voice>` +
  `${type === null ? "" : `<type>${type}</type>`}${parts}${notations && `<notations>${notations}</notations>`}</note>`;

/** The bars of the first part read from a MusicXML file, and the report. */
function read(measures: string[]): { bars: Record<string, BeatJSON[]>[]; report: ImportReportItem[]; score: ScoreJSON } {
  const { score, report } = imported(importScore(xmlOf("Music", [measures.map((measure, index) => `<measure number="${index + 1}">${index === 0 ? ATTRIBUTES(1) : ""}${measure}</measure>`).join("")]), "music.musicxml"));
  return { bars: score.bars.map((bar) => score.parts[0]!.content[bar.id]!), report, score };
}

/** Where the notes of a voice stand. */
const places = (beats: BeatJSON[] | undefined) => (beats ?? []).map(({ at, notes }) => [at, ...Object.keys(notes)]);

/** A zip archive of files that are not compressed: what a compressed MusicXML file (`.mxl`) is. */
function zipOf(files: Record<string, Uint8Array>): Uint8Array {
  const parts = Object.entries(files).flatMap(([name, bytes]) => {
    const encoded = new TextEncoder().encode(name);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint32(18, bytes.length, true);
    header.setUint32(22, bytes.length, true);
    header.setUint16(26, encoded.length, true);
    return [new Uint8Array(header.buffer), encoded, bytes];
  });
  return new Uint8Array([...parts.flatMap((part) => [...part]), 0x50, 0x4b, 0x05, 0x06]);
}

describe("where the beats of a file stand", () => {
  test("what comes after a voice or a staff with nothing in it starts where the file goes back to, though alphaTab stays where it is", () => {
    const back = (divisions: number) => `<backup><duration>${divisions}</duration></backup>`;
    const forward = (divisions: number) => `<forward><duration>${divisions}</duration><voice>1</voice></forward>`;
    const C4 = note("C", 4, "quarter", { voice: 2 });
    const { bars, report, score } = read([
      note("G", 16, "whole") + back(16) + C4,
      `${forward(16)}${back(16)}${C4}`,
      // Part of the way back, in two steps, and not past the start of the bar.
      `${forward(16)}${back(4)}${back(4)}${C4}`,
      `${forward(4)}${back(16)}${C4}`,
      `${back(4)}${C4}${back(4)}${C4}`,
      // Not what a comment says. A cue note, which is not read, takes its time.
      `<!-- <note></note> -->${note("E", 16, "whole", { before: "<cue/>" })}${back(8)}${C4}`,
    ]);
    // The voice of the file that is written first in a bar is not always the first of the score.
    expect(bars.slice(1).map((voices) => Object.values(voices).flatMap(places))).toEqual([[["0", "n60"]], [["1/2", "n60"]], [["0", "n60"]], [["0", "n60"], ["1/4", "n60"]], [["1/2", "n60"]]]);
    expect(report).toEqual([{ loss: "cue", count: 1, bars: [6] }]);
    expect(flagsOf(score)).toEqual([]);
  });

  test("a first staff with nothing in a bar leaves the second where it is, in a file with the parts in its measures and in a compressed one too", () => {
    const measure = `${ATTRIBUTES(2)}<forward><duration>16</duration></forward><backup><duration>16</duration></backup>${note("C", 8, "half", { voice: 5, parts: "<staff>2</staff>" })}${note("D", 8, "half", { voice: 5, parts: "<staff>2</staff>" })}`;
    const partwise = xmlOf("Staves", [`<measure number="1">${measure}</measure>`]);
    const text = new TextDecoder().decode(partwise);
    const timewise = text.replaceAll("score-partwise", "score-timewise").replace('<part id="P1"><measure number="1">', '<measure number="1"><part id="P1">').replace("</measure></part>", "</part></measure>");
    const container = `<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>`;
    const compressed = zipOf({ "META-INF/container.xml": new TextEncoder().encode(container), "score.xml": partwise });
    for (const [name, bytes] of [["partwise.musicxml", partwise], ["timewise.musicxml", new TextEncoder().encode(timewise)], ["compressed.mxl", compressed]] as const) {
      const { score, report } = imported(importScore(bytes, name));
      expect(places(score.parts[0]!.content[score.bars[0]!.id]!["1:0"]), name).toEqual([["0", "n60"], ["1/2", "n62"]]);
      expect([report, flagsOf(score)], name).toEqual([[], []]);
    }
  });

  describe("cue notes, which are left out and reported", () => {
    const cue = (step: string | null, duration: number, type: string | null, more: Parameters<typeof note>[3] = {}) => note(step, duration, type, { ...more, before: `<cue/>${more.before ?? ""}` });
    const back = (divisions: number) => `<backup><duration>${divisions}</duration></backup>`;
    const chord = { before: "<chord/>" };

    test("they take their time, wherever in the bar they are: what comes after stays in its place", () => {
      const { bars, report, score } = read([
        cue("G", 8, "half") + note("D", 8, "half"),
        note("C", 4, "quarter") + cue("G", 4, "quarter") + cue("A", 4, "quarter") + note("D", 4, "quarter"),
        note("C", 8, "half") + cue("G", 8, "half"),
        note("C", 16, "whole"),
      ]);
      expect(bars.map((voices) => places(voices["0:0"]))).toEqual([[["1/2", "n62"]], [["0", "n60"], ["3/4", "n62"]], [["0", "n60"]], [["0", "n60"]]]);
      expect(report).toEqual([{ loss: "cue", count: 4, bars: [1, 2, 3] }]);
      expect(flagsOf(score)).toEqual([]);
    });

    test("a chord of them takes its time once, a grace note of them none; a rest among them takes its time and is no loss", () => {
      const { bars, report } = read([
        cue("G", 4, "quarter") + cue("B", 4, "quarter", chord) + cue("D", 4, "quarter", chord) + note("D", 4, "quarter"),
        // A grace note has no duration; one a program writes all the same is none.
        `<note><grace/><cue/><pitch><step>A</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type></note><note><grace/><cue/><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice></note>${cue("G", 4, "quarter")}${note("D", 4, "quarter")}`,
        cue(null, 8, "half") + note("D", 4, "quarter"),
      ]);
      expect(bars.map((voices) => places(voices["0:0"]))).toEqual([[["1/4", "n62"]], [["1/4", "n62"]], [["1/2", "n62"]]]);
      expect(report).toEqual([{ loss: "cue", count: 6, bars: [1, 2] }]);
    });

    test("those of a triplet take the time of one", () => {
      const parts = "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>";
      const { bars, report } = read([`<attributes><divisions>12</divisions></attributes>${cue("G", 4, "eighth", { parts })}${cue("A", 4, "eighth", { parts })}${note("D", 4, "eighth", { parts })}${note("E", 12, "quarter")}`]);
      expect(bars[0]!["0:0"]).toEqual([beat("1/6", 8, { n62: { spell: "D" } }, { tuplet: triplet("0") }), beat("1/4", 4, { n64: { spell: "E" } })]);
      expect(report).toEqual([{ loss: "cue", count: 2, bars: [1] }]);
    });

    test("in a chord with notes that are none, only they are left out, whichever is written first", () => {
      const { bars, report, score } = read([
        note("C", 4, "quarter") + note("D", 4, "quarter") + cue("F", 4, "quarter", chord) + note("E", 4, "quarter"),
        note("C", 4, "quarter") + cue("D", 4, "quarter") + cue("E", 4, "quarter", chord) + note("F", 4, "quarter", chord) + note("A", 4, "quarter", chord) + note("E", 4, "quarter"),
        cue("D", 4, "quarter") + note("F", 4, "quarter", chord) + back(4) + note("C", 4, "quarter", { voice: 2 }),
      ]);
      expect(places(bars[0]!["0:0"])).toEqual([["0", "n60"], ["1/4", "n62"], ["1/2", "n64"]]);
      expect(places(bars[1]!["0:0"])).toEqual([["0", "n60"], ["1/4", "n65", "n69"], ["1/2", "n64"]]);
      expect([places(bars[2]!["0:0"]), places(bars[2]!["0:1"])]).toEqual([[["0", "n65"]], [["0", "n60"]]]);
      expect(report).toEqual([{ loss: "cue", count: 4, bars: [1, 2, 3] }]);
      expect(flagsOf(score)).toEqual([]);
    });

    test("the voice and the staff written after them start where the file goes back to", () => {
      const lower = (step: string, duration: number, type: string) => note(step, duration, type, { voice: 5, parts: "<staff>2</staff>" });
      // A first voice of cue notes and a note, a second that starts with one, and a second staff; then a first staff of cue notes only.
      const measures = [
        cue("G", 8, "half") + note("D", 8, "half") + back(16) + cue("A", 4, "quarter", { voice: 2 }) + note("C", 4, "quarter", { voice: 2 }) + back(8) + lower("E", 8, "half") + lower("F", 8, "half"),
        cue("G", 8, "half") + cue("A", 8, "half") + back(16) + lower("E", 8, "half") + lower("F", 8, "half"),
        cue("G", 16, "whole") + back(16) + cue("A", 8, "half", { voice: 5, parts: "<staff>2</staff>" }) + lower("F", 8, "half"),
      ];
      const { score, report } = imported(importScore(xmlOf("Staves", [measures.map((measure, index) => `<measure number="${index + 1}">${index === 0 ? ATTRIBUTES(2) : ""}${measure}</measure>`).join("")]), "staves.musicxml"));
      const bars = score.bars.map((bar) => Object.fromEntries(Object.entries(score.parts[0]!.content[bar.id]!).map(([key, beats]) => [key, places(beats)])));
      const both = [["0", "n64"], ["1/2", "n65"]];
      expect(bars).toEqual([
        { "0:0": [["1/2", "n62"]], "0:1": [["1/4", "n60"]], "1:0": both },
        { "0:0": [], "1:0": both },
        { "0:0": [], "1:0": [["1/2", "n65"]] },
      ]);
      expect(report).toEqual([{ loss: "cue", count: 6, bars: [1, 2, 3] }]);
      expect(flagsOf(score)).toEqual([]);
    });

    test("each is counted once, in its own bar, in a file with its bars in the parts, with its parts in the bars, and in a compressed one", () => {
      // No bar number to go by, and a cue note in a comment is none.
      const first = [note("C", 16, "whole"), `<!-- <cue/> -->${cue("G", 8, "half")}${note("D", 8, "half")}`];
      const second = [cue("G", 8, "half") + note("D", 8, "half"), cue("G", 8, "half") + note("E", 8, "half")];
      const measures = [first, second].map((bars) => bars.map((bar, index) => (index === 0 ? ATTRIBUTES(1) : "") + bar));
      const partwise = xmlOf("Cues", measures.map((bars) => bars.map((bar) => `<measure number="X1">${bar}</measure>`).join("")));
      const [head] = new TextDecoder().decode(partwise).replace("score-partwise", "score-timewise").split('<part id="P1">');
      const timewise = `${head}${[0, 1].map((bar) => `<measure number="X1">${measures.map((bars, part) => `<part id="P${part + 1}">${bars[bar]}</part>`).join("")}</measure>`).join("")}</score-timewise>`;
      const container = `<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>`;
      const compressed = zipOf({ "META-INF/container.xml": new TextEncoder().encode(container), "score.xml": partwise });
      for (const [name, bytes] of [["partwise.musicxml", partwise], ["timewise.musicxml", new TextEncoder().encode(timewise)], ["compressed.mxl", compressed]] as const) {
        const { score, report } = imported(importScore(bytes, name));
        expect(score.parts.map((part) => score.bars.map((bar) => places(part.content[bar.id]!["0:0"]))), name).toEqual([
          [[["0", "n60"]], [["1/2", "n62"]]],
          [[["1/2", "n62"]], [["1/2", "n64"]]],
        ]);
        expect([report, flagsOf(score)], name).toEqual([[{ loss: "cue", count: 3, bars: [1, 2] }], []]);
      }
    });
  });

  test("a bar with too many beats keeps them all, the last past its end, and says so with a flag; one with too few is left with time in it", () => {
    const { bars, report, score } = read([
      ["C", "D", "E", "F", "G"].map((step) => note(step, 4, "quarter")).join(""),
      note("C", 4, "quarter") + note("D", 4, "quarter"),
    ]);
    expect(places(bars[0]!["0:0"])).toEqual([["0", "n60"], ["1/4", "n62"], ["1/2", "n64"], ["3/4", "n65"], ["1", "n67"]]);
    expect(places(bars[1]!["0:0"])).toEqual([["0", "n60"], ["1/4", "n62"]]);
    expect(report).toEqual([]);
    expect(flagsOf(score).map((flag) => [flag.kind, flag.barId])).toEqual([["overfull", score.bars[0]!.id]]);
    // And through Guitar Pro.
    expect(withoutIds(again(score).score)).toEqual(withoutIds(score));
  });

  test("beats one over another, as members writing at once leave them, are exported one after the other: no note is lost, and rests alone do not make the bar too full", () => {
    const over = score([{ "0:0": [beat("0", 2, C), beat("1/4", 4, D)] }]);
    const { score: back } = again(over);
    expect(Object.values(back.parts[0]!.content)[0]).toEqual({ "0:0": [beat("0", 2, C), beat("1/2", 4, D)] });
    expect(flagsOf(back)).toEqual([]);
  });

  test("a voice that starts later in the bar, or has time with nothing in it, stands where the file has it, after triplets too", () => {
    const eighths = ["C", "D", "E"].map((step) => note(step, 2, "eighth", { parts: "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>" }));
    const back = (divisions: number) => `<backup><duration>${divisions}</duration></backup>`;
    const forward = (divisions: number) => `<forward><duration>${divisions}</duration></forward>`;
    // Twelve divisions a quarter, so that a triplet comes out even.
    const inTwelfths = eighths.map((each) => each.replace("<duration>2<", "<duration>4<"));
    const { bars, report } = read([
      `<attributes><divisions>12</divisions></attributes>${note("G", 48, "whole")}${back(48)}${forward(24)}${note("C", 12, "quarter", { voice: 2 })}${back(36)}` +
        `${forward(4)}${inTwelfths.slice(1).join("").replaceAll("<voice>1<", "<voice>3<")}${note("F", 12, "quarter", { voice: 3 })}`,
      `<attributes><divisions>12</divisions></attributes>${forward(4)}${inTwelfths.slice(1).join("")}${forward(12)}${note("F", 12, "quarter")}`,
    ]);
    expect(places(bars[0]!["0:1"])).toEqual([["1/2", "n60"]]);
    expect(report).toEqual([{ loss: "voices", count: 1, bars: [1] }]);
    expect(places(bars[1]!["0:0"])).toEqual([["1/12", "n62"], ["1/6", "n64"], ["1/2", "n65"]]);
  });

  test("a beat with no note value in the file lasts as long as the file says", () => {
    const { bars, report } = read([note("C", 6, null) + note(null, 2, null) + note("D", 8, null)]);
    expect(bars[0]!["0:0"]).toEqual([beat("0", 4, C, { dots: 1 }), beat("1/2", 2, D)]);
    expect(report).toEqual([]);
  });

  test("a beat the score has no value for, or not all dots of, takes its time all the same: what comes after stays in its place", () => {
    const { bars, report } = read([
      `<attributes><divisions>32</divisions></attributes>${note("C", 1, "128th")}${note("D", 1, "128th")}${note("E", 2, "64th")}${note("F", 4, "32nd")}${note("G", 60, "quarter", { parts: "<dot/><dot/><dot/>" })}${note("A", 32, "quarter")}`,
    ]);
    expect(places(bars[0]!["0:0"])).toEqual([["1/64", "n64"], ["1/32", "n65"], ["1/16", "n67"], ["17/32", "n69"]]);
    expect(bars[0]!["0:0"]![2]).toMatchObject({ value: 4, dots: 2 });
    expect(report).toEqual([
      { loss: "duration", count: 2, bars: [1] },
      { loss: "dots", count: 1, bars: [1] },
    ]);
  });

  test("a rest for the whole bar with something on it is as long as its bar, in any time signature; with nothing on it, it is not written", () => {
    const text = "<direction><direction-type><words>Tacet</words></direction-type></direction>";
    const time = (beats: number) => `<attributes><time><beats>${beats}</beats><beat-type>4</beat-type></time></attributes>`;
    const rest = (quarters: number) => `<note><rest measure="yes"/><duration>${4 * quarters}</duration><voice>1</voice></note>`;
    const { bars, score } = read([time(3) + text + rest(3), rest(3), time(5) + text + rest(5)]);
    expect(bars.map((voices) => voices["0:0"])).toEqual([[beat("0", 2, {}, { dots: 1, text: "Tacet" })], [], [beat("0", 1, {}, { text: "Tacet" })]]);
    expect(flagsOf(score)).toEqual([]);
  });

  test("notes a file hides are read as any others, a beat of only hidden ones too", () => {
    const { bars, report } = read([note("C", 4, "quarter").replace("<note>", '<note print-object="no">') + note("D", 4, "quarter")]);
    expect(places(bars[0]!["0:0"])).toEqual([["0", "n60"], ["1/4", "n62"]]);
    expect(report).toEqual([]);
  });
});

describe("the rests of a file", () => {
  test("time with nothing written in it comes back so, not as rests members wrote", () => {
    const sparse = score([{ "0:0": [beat("1/4", 8, C), beat("3/4", 4, D)], "0:1": [beat("1/2", 4, C)] }, { "0:0": [] }, { "0:0": [beat("0", 16, C)] }]);
    expect(withoutIds(again(sparse).score)).toEqual(withoutIds(sparse));
  });

  test("rests written another way than the score fills the time with stay, and so do those of tuplets and those with something on them", () => {
    const rests = [beat("0", 8), beat("1/8", 8), beat("1/4", 4, C), beat("1/2", 8, D, { tuplet: triplet("1/2") }), beat("7/12", 8, {}, { tuplet: triplet("1/2") }), beat("2/3", 8, C, { tuplet: triplet("1/2") }), beat("3/4", 4, {}, { text: "wait" })];
    const written = score([{ "0:0": rests }]);
    expect(withoutIds(again(written).score)).toEqual(withoutIds(written));
  });

  test("the rests that fill a pickup bar up to its longest voice are not written; a rest that alone makes it so long is", () => {
    const pickup = (first: BeatJSON[], second: BeatJSON[]): ScoreJSON => {
      const json = score([{ "0:0": first, "0:1": second }, { "0:0": [beat("0", 1, { n62: { spell: "D" } })] }]);
      json.bars[0]!.anacrusis = true;
      return json;
    };
    const uneven = pickup([beat("0", 8, C)], [beat("0", 4, D), beat("1/4", 8, D)]);
    expect(withoutIds(again(uneven).score)).toEqual(withoutIds(uneven));
    const slurred = pickup([beat("0", 8, C, { slur: true })], [beat("0", 4, D), beat("1/4", 8, D)]);
    expect(withoutIds(again(slurred).score)).toEqual(withoutIds(slurred));
    const resting = pickup([beat("0", 8, C), beat("1/8", 8)], [beat("0", 8, D)]);
    expect(Object.values(again(resting).score.parts[0]!.content)[0]!["0:0"]).toEqual([beat("0", 8, C), beat("1/8", 8)]);
  });

  test("a dynamic written on a rest stays there, unless it is alphaTab's own f, which a file may not have on a rest: then it is on the next note, where it is drawn", () => {
    const marked = (dynamic: "p" | "f") => score([{ "0:0": [beat("0", 4, C, { dynamic: "mp" }), beat("1/4", 4, {}, { dynamic }), beat("1/2", 2, D)] }]);
    expect(withoutIds(again(marked("p")).score)).toEqual(withoutIds(marked("p")));
    expect(Object.values(again(marked("f")).score.parts[0]!.content)[0]!["0:0"]).toEqual([beat("0", 4, C, { dynamic: "mp" }), beat("1/2", 2, D, { dynamic: "f" })]);
  });
});

describe("the marks of a file", () => {
  test("accents, a wedge, slurs over a barline and a fermata are read from MusicXML", () => {
    const wedge = (type: string) => `<direction><direction-type><wedge type="${type}"/></direction-type></direction>`;
    const slur = (type: string) => `<slur number="1" type="${type}"/>`;
    const { bars, report } = read([
      wedge("crescendo") + note("C", 4, "quarter", { notations: "<articulations><tenuto/></articulations>" }) + note("D", 4, "quarter", { notations: "<articulations><strong-accent/></articulations>" }) + wedge("stop") +
        note("C", 4, "quarter", { notations: "<fermata/>" }) + note("D", 4, "quarter", { notations: slur("start") }),
      note("C", 8, "half") + note("D", 8, "half", { notations: slur("stop") }),
    ]);
    expect(bars.map((voices) => voices["0:0"])).toEqual([
      [
        beat("0", 4, { n60: { spell: "C", tenuto: true } }, { hairpin: "crescendo" }),
        beat("1/4", 4, { n62: { spell: "D", marcato: true } }, { hairpin: "crescendo" }),
        beat("1/2", 4, C, { fermata: true }),
        beat("3/4", 4, D, { slur: true }),
      ],
      [beat("0", 2, C, { slur: true }), beat("1/2", 2, D)],
    ]);
    expect(report).toEqual([]);
  });

  test("a slur the score cannot hold is reported: from a grace note to its own beat, into another voice; so are two that touch, which are one in the score", () => {
    const slur = (type: string, number = 1) => `<slur number="${number}" type="${type}"/>`;
    const grace = note("D", 0, "eighth", { before: "<grace/>", notations: slur("start") });
    const own = read([grace + note("C", 16, "whole", { notations: slur("stop") })]);
    expect(own.bars[0]!["0:0"]![0]!.slur).toBeUndefined();
    expect(own.report).toEqual([{ loss: "slur", count: 1, bars: [1] }]);

    const touching = read([note("C", 4, "quarter", { notations: slur("start") }) + note("D", 4, "quarter", { notations: slur("stop") + slur("start", 2) }) + note("C", 8, "half", { notations: slur("stop", 2) })]);
    expect(touching.bars[0]!["0:0"]!.map((each) => each.slur)).toEqual([true, true, undefined]);
    expect(touching.report).toEqual([{ loss: "slur", count: 1, bars: [1] }]);

    // The two notes of a chord have a slur each, from the same beat to the same.
    const second = (number: number, type: string) => note("E", 8, "half", { before: "<chord/>", notations: slur(type, number) });
    const chord = read([note("C", 8, "half", { notations: slur("start") }) + second(2, "start") + note("D", 8, "half", { notations: slur("stop") }) + second(2, "stop")]);
    expect(chord.bars[0]!["0:0"]!.map((each) => each.slur)).toEqual([true, undefined]);
    expect(chord.report).toEqual([]);
  });

  test("of several grace notes before a beat the last is kept; the others, and one with no beat after it, are reported", () => {
    const grace = (step: string, slash: string) => note(step, 0, "eighth", { before: `<grace slash="${slash}"/>` });
    const { bars, report } = read([grace("E", "yes") + grace("D", "yes") + note("C", 8, "half") + grace("E", "no") + note("D", 8, "half") + grace("E", "yes")]);
    expect(bars[0]!["0:0"]).toEqual([
      beat("0", 2, C, { grace: { type: "acciaccatura", notes: D } }),
      beat("1/2", 2, D, { grace: { type: "appoggiatura", notes: { n64: { spell: "E" } } } }),
    ]);
    expect(report).toEqual([{ loss: "grace", count: 2, bars: [1] }]);
  });

  test("the syllable under a grace note goes to its beat, which has the only one in the score", () => {
    const sung = (text: string) => ({ parts: `<lyric number="1"><text>${text}</text></lyric>` });
    const { bars } = read([note("D", 0, "eighth", { before: "<grace/>", ...sung("la") }) + note("C", 8, "half") + note("D", 0, "eighth", { before: "<grace/>", ...sung("oh") }) + note("C", 8, "half", sung("no"))]);
    expect(bars[0]!["0:0"]!.map(({ lyric }) => lyric)).toEqual(["la", "oh no"]);
  });

  test("a tenuto on a drum is reported, a marcato kept", () => {
    const json = scoreOf([{ kind: "percussion", bars: [{ "0:0": [beat("0", 2, { p38: {} }), beat("1/2", 2, { p38: {} })] }] }]);
    const { score: drums } = projectScore(json, new alphaTab.Settings());
    const [tenuto, marcato] = drums.tracks[0]!.staves[0]!.bars[0]!.voices[0]!.beats;
    tenuto!.notes[0]!.accentuated = alphaTab.model.AccentuationType.Tenuto;
    marcato!.notes[0]!.accentuated = alphaTab.model.AccentuationType.Heavy;
    const { score: back, report } = imported(importScore(new alphaTab.exporter.Gp7Exporter().export(drums, new alphaTab.Settings()), "drums.gp"));
    expect(Object.values(back.parts[0]!.content)[0]!["0:0"]!.map(({ notes }) => Object.values(notes)[0])).toEqual([{}, { marcato: true }]);
    expect(report).toEqual([{ loss: "technique", count: 1, bars: [1] }]);
  });
});

describe("fermatas in a Guitar Pro file, which has them by the time in the bar", () => {
  /** The places of the fermatas in the first bar of each part. */
  const fermatas = (json: ScoreJSON) => json.parts.map((part) => (part.content[json.bars[0]!.id]!["0:0"] ?? []).filter((each) => each.fermata).map(({ at }) => at));

  test("one is read on every staff that has a note there, as it is drawn; on a rest only when none has", () => {
    const quarters = (...held: string[]) => ["0", "1/4", "1/2", "3/4"].map((at) => beat(at, 4, C, held.includes(at) ? { fermata: true } : {}));
    const halves = [beat("0", 2, D), beat("1/2", 2, D)];
    const both = scoreOf([{ kind: "pitched", bars: [{ "0:0": halves }] }, { kind: "pitched", bars: [{ "0:0": quarters("1/4", "1/2") }] }]);
    const { score: back, report } = again(both);
    expect(fermatas(back)).toEqual([["1/2"], ["1/4", "1/2"]]);
    expect(report).toEqual([]);
    expect(withoutIds(again(back).score)).toEqual(withoutIds(back));
    const onRest = scoreOf([{ kind: "pitched", bars: [{ "0:0": [beat("0", 2, D), beat("1/2", 2, {}, { fermata: true })] }] }, { kind: "pitched", bars: [{ "0:0": [] }] }]);
    expect(withoutIds(again(onRest).score)).toEqual(withoutIds(onRest));
  });

  test("one inside a tuplet, and one on a beat with a grace chord, come back in their places, and on no beat of another part that starts when the held one sounds", () => {
    const tuplets = [
      { tuplet: { actual: 3, normal: 2 }, value: 8 },
      { tuplet: { actual: 5, normal: 4 }, value: 16 },
      { tuplet: { actual: 6, normal: 4 }, value: 16 },
    ] as const;
    for (const { tuplet, value } of tuplets) {
      const beats: BeatJSON[] = [];
      for (let at = 0; at < UNITS; at += lengthOf({ value, dots: 0, tuplet })) beats.push(beat(positionKey(at), value, C, { tuplet: inQuarter(tuplet, at), fermata: true, ...(beats.length % 5 === 1 && { grace: { type: "acciaccatura", notes: D } }) }));
      const json = score([{ "0:0": beats }]);
      const { score: back, report } = again(json);
      expect(withoutIds(back), `${tuplet.actual}`).toEqual(withoutIds(json));
      expect(report).toEqual([]);
    }
    // A grace chord on the beat takes a 32nd of it: the held note sounds with the other part's second.
    const run = Array.from({ length: 4 }, (_, index) => beat(positionKey((index * UNITS) / 32), 32, C));
    const graced = scoreOf([{ kind: "pitched", bars: [{ "0:0": [beat("0", 2, C, { fermata: true, grace: { type: "appoggiatura", notes: D } })] }] }, { kind: "pitched", bars: [{ "0:0": run }] }]);
    expect(fermatas(again(graced).score)).toEqual([["0"], ["0"]]);
  });

  test("a fermata after beats one over another, as members writing at once leave them, is where its beat is in the file, which has them one after the other", () => {
    const over = scoreOf([
      { kind: "pitched", bars: [{ "0:0": [beat("0", 2, C), beat("1/4", 4, D, { fermata: true }), beat("3/4", 4, C)] }] },
      { kind: "pitched", bars: [{ "0:0": [beat("0", 4, C), beat("1/4", 4, C), beat("1/2", 4, D, { fermata: true }), beat("3/4", 4, C)] }] },
    ]);
    const { score: back, report } = again(over);
    expect(back.parts[0]!.content[back.bars[0]!.id]!["0:0"]!.map(({ at, notes, fermata }) => [at, ...Object.keys(notes), fermata === true])).toEqual([["0", "n60", false], ["1/2", "n62", true], ["1", "n60", false]]);
    expect(fermatas(back)).toEqual([["1/2"], ["1/2"]]);
    expect(report).toEqual([]);
  });

  test("the writer has only whole eighths, sixths and fifths of a quarter: a fermata in a septuplet or on a 64th is not in the file, and everything else of the bar is; an upgrade that writes it shows here", () => {
    const septuplet = Array.from({ length: 7 }, (_, index) => beat(positionKey((index * UNITS) / 28), 16, C, { tuplet: { actual: 7, normal: 4, start: "0", end: "1/4" }, fermata: true }));
    const json = score([{ "0:0": [...septuplet, beat("1/4", 64, C, { fermata: true }), beat("17/64", 64, D, { fermata: true }), beat("3/4", 4, D, { fermata: true })] }]);
    const { score: back } = again(json);
    expect(fermatas(back)).toEqual([["0", "1/4", "3/4"]]);
    expect(places(Object.values(back.parts[0]!.content)[0]!["0:0"])).toEqual(places(json.parts[0]!.content.b0!["0:0"]));
  });

  test("one where nothing starts, and one of a kind the score has not, are reported", () => {
    const settings = new alphaTab.Settings();
    const { score: model } = projectScore(score([{ "0:0": [beat("0", 2, C), beat("1/2", 2, C)] }]), settings);
    const mark = (type: alphaTab.model.FermataType) => Object.assign(new alphaTab.model.Fermata(), { type });
    model.masterBars[0]!.addFermata(960, mark(alphaTab.model.FermataType.Medium));
    model.masterBars[0]!.addFermata(1920, mark(alphaTab.model.FermataType.Long));
    const { score: back, report } = imported(importScore(new alphaTab.exporter.Gp7Exporter().export(model, settings), "held.gp"));
    expect(fermatas(back)).toEqual([["1/2"]]);
    expect(report).toEqual([
      { loss: "fermata", count: 1, bars: [1] },
      { loss: "technique", count: 1, bars: [1] },
    ]);
  });
});

describe("a round trip through Guitar Pro 7", () => {
  test("a tied note keeps its pitch, with a grace chord before it and in a chord that alphaTab fingers another way than the one before", () => {
    const chord = (...pitches: [number, string][]) => Object.fromEntries(pitches.map(([pitch, spell]) => [`n${pitch}`, { spell }]));
    const tied: Record<string, NoteJSON> = { n60: { spell: "C", tie: true } };
    const ties = score([
      { "0:0": [beat("0", 4, C), beat("1/4", 4, tied, { grace: { type: "acciaccatura", notes: D } })] },
      // Every note a semitone or two from the next: C can stay on no one string.
      { "0:0": [beat("0", 4, chord([60, "C"], [62, "D"], [64, "E"])), beat("1/4", 4, { ...chord([57, "A"], [59, "B"]), ...tied }), beat("1/2", 4, { ...chord([58, "Bb"], [59, "B"], [62, "D"]), ...tied })] },
    ]);
    expect(withoutIds(again(ties).score)).toEqual(withoutIds(ties));
  });

  /** A projection as it is compared: ids are an import's own. */
  const drawnAndPlayed = (projection: Projection) => ({ ...everythingIn(projection), barIds: [], partIds: [], sound: soundOf(projection) });

  test("keeps many random scores: they are drawn and played the same, nothing is reported, and what is read stays so through another round", () => {
    // A fixed seed: the same scores every run.
    let seed = 7919;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
    const maybe = (chance: number, fields: Partial<BeatJSON>) => (random() < chance ? fields : {});
    const accent = () => pick<NoteJSON>([{}, {}, { accent: true }, { marcato: true }]);
    const notesOf = {
      pitched: () => ({ [pick(["n60", "n62"])]: {} }) as Record<string, NoteJSON>,
      fretted: () => {
        const fret = pick([3, 5]);
        return { [pick(["s2", "s3"])]: { ...pick<NoteJSON>([{ fret }, { fret, tie: true }, { fret, legato: true }, { fret, slideOut: "legato" }, { fret, tenuto: true }]) } } as Record<string, NoteJSON>;
      },
      percussion: () => ({ [pick(["p38", "p42"])]: { ...accent(), ...(random() < 0.3 && { tie: true as const }) } }) as Record<string, NoteJSON>,
    };
    const spelledPitches: Record<string, string> = { n60: "C", n62: "D" };
    const notes = (kind: keyof typeof notesOf) => {
      const made = notesOf[kind]();
      if (kind !== "pitched") return made;
      return Object.fromEntries(Object.keys(made).map((key) => [key, { ...pick<NoteJSON>([accent(), { tenuto: true }, { tie: true }]), spell: spelledPitches[key]! }]));
    };
    /** What takes a quarter, or a half: plain beats, and tuplets. */
    const groups: { value: BeatJSON["value"]; dots?: 0 | 1; tuplet?: TupletRatio }[][] = [
      [{ value: 4 }],
      [{ value: 2 }],
      [{ value: 8 }, { value: 8 }],
      [{ value: 8, dots: 1 }, { value: 16 }],
      Array.from({ length: 3 }, () => ({ value: 8, tuplet: { actual: 3, normal: 2 } })),
      // Those of one ratio one after the other, whatever their beats, stay apart.
      ([[8, 0], [16, 0], [8, 1]] as const).map(([value, dots]) => ({ value, dots, tuplet: { actual: 3, normal: 2 } })),
      ([[8, 1], [8, 0], [16, 0]] as const).map(([value, dots]) => ({ value, dots, tuplet: { actual: 3, normal: 2 } })),
      ([4, 8] as const).map((value) => ({ value, tuplet: { actual: 6, normal: 4 } })),
      Array.from({ length: 3 }, () => ({ value: 8, tuplet: { actual: 6, normal: 4 } })),
      Array.from({ length: 5 }, () => ({ value: 16, tuplet: { actual: 5, normal: 4 } })),
      Array.from({ length: 7 }, () => ({ value: 16, tuplet: { actual: 7, normal: 4 } })),
      Array.from({ length: 6 }, () => ({ value: 16, tuplet: { actual: 6, normal: 4 } })),
    ];
    /** Whether the writer has a place for a fermata there (the test above). */
    const writable = (at: number) => [5, 6, 8].some((share) => (at * share) % (UNITS / 4) === 0);
    /**
     * Beats at random places of a bar, plain ones left out here and there; `state` is the dynamic of the voice, which
     * is written where it changes only. No fermata is on a rest: read back, it may be on one that fills
     * a pickup bar of another part, and a tie over that ends.
     */
    const beats = (kind: keyof typeof notesOf, state: { dynamic: string }): BeatJSON[] => {
      const written: BeatJSON[] = [];
      let at = 0;
      while (at < UNITS) {
        const from = at;
        for (const { value, dots = 0, tuplet } of pick(groups)) {
          const start = at;
          at += lengthOf({ value, dots, ...(tuplet && { tuplet }) });
          if (at > UNITS || (tuplet === undefined && random() < 0.3)) continue;
          const rest = random() < 0.2;
          const dynamic = pick(DYNAMICS.filter((each) => each !== state.dynamic && !(rest && each === "f")));
          const marks = { ...maybe(0.15, { dynamic }), ...maybe(0.3, { slur: true }), ...maybe(0.3, { hairpin: pick(["crescendo", "decrescendo"] as const) }), ...(writable(start) && !rest && maybe(0.1, { fermata: true })) };
          if (marks.dynamic) state.dynamic = marks.dynamic;
          const grace = rest ? {} : maybe(0.2, { grace: { type: pick(["acciaccatura", "appoggiatura"] as const), notes: notes(kind) } });
          written.push({ at: positionKey(start), value, dots, ...(tuplet && { tuplet: inQuarter(tuplet, from) }), notes: rest ? {} : notes(kind), ...marks, ...grace });
        }
      }
      // A slur that ends on a rest has no end to draw: a rest has one only on the way to a note.
      written.forEach((each, index) => {
        const next = written[index + 1];
        const goesOn = next !== undefined && Object.keys(next.notes).length > 0 && positionOf(next.at) === (positionOf(each.at) as number) + lengthOf(each);
        if (Object.keys(each.notes).length === 0 && !goesOn) delete each.slur;
      });
      // A voice of nothing but rests is read as an empty one (`importScore.ts`).
      return written.some((each) => Object.keys(each.notes).length > 0 || Object.keys(each).some((field) => !["at", "value", "dots", "tuplet", "notes"].includes(field))) ? written : [];
    };
    const settings = new alphaTab.Settings();
    let count = 0;
    for (let round = 0; round < 20; round++) {
      const json = scoreOf(
        (["fretted", "pitched", "percussion"] as const).map((kind) => {
          const [first, second] = [{ dynamic: "f" }, { dynamic: "f" }];
          return {
            kind,
            bars: Array.from({ length: 4 }, () => {
              const voice = random() < 0.4 ? beats(kind, second) : [];
              return { "0:0": random() < 0.15 ? [] : beats(kind, first), ...(voice.length > 0 && { "0:1": voice }) };
            }),
          };
        }),
      );
      if (round % 2 === 1) json.bars[0]!.anacrusis = true;
      count += json.parts.flatMap((part) => Object.values(part.content).flatMap((voices) => Object.values(voices).flat())).length;
      const { score: back, report } = again(json);
      expect(report, `round ${round}`).toEqual([]);
      expect(drawnAndPlayed(projectScore(back, settings)), `round ${round}`).toEqual(drawnAndPlayed(projectScore(json, settings)));
      const second = again(back);
      expect(second.report).toEqual([]);
      expect(withoutIds(second.score), `round ${round}`).toEqual(withoutIds(back));
    }
    expect(count).toBeGreaterThan(1000);
  }, 30_000);

  test("a voice read back has the beats and rests it had, each at its place, and only what the score would not fill in itself is written", () => {
    const json = score([{ "0:0": [beat("1/8", 8, C), beat("1/4", 8, D, { tuplet: triplet("1/4") }), beat("1/3", 8, C, { tuplet: triplet("1/4") }), beat("5/12", 8, D, { tuplet: triplet("1/4") }), beat("5/8", 16, C)] }]);
    const back = again(json).score;
    const voice = Object.values(back.parts[0]!.content)[0]!["0:0"]!;
    expect(voice).toEqual(json.parts[0]!.content.b0!["0:0"]);
    const filled = filledBeats(voice, back.bars[0]!);
    expect(filled.reduce((end, each) => (positionOf(each.at) === end ? end + lengthOf(each) : NaN), 0)).toBe(UNITS);
  });
});

test("a file of nothing but rests is a score with nothing written in it", () => {
  const { score: empty, report } = imported(importScore(musicXml({}), "empty.musicxml"));
  expect(Object.values(empty.parts[0]!.content)).toEqual([{ "0:0": [] }]);
  expect(report).toEqual([]);
});
