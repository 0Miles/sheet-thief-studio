// Which beats of a tuplet a file says are together (docs/spec/import-export.md, 2.2): MusicXML by
// where each starts and stops, Guitar Pro 5 by where its bracket does. What it leaves out, and what
// makes no tuplet, is told from the lengths.
import * as alphaTab from "@coderline/alphatab";
import { type BeatJSON, lengthOf, positionKey, type TupletRatio, UNITS } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { importScore } from "../src/index";
import { fixture } from "./fixtures";
import { compressedXml, musicXml } from "./musicXml";
import { imported } from "./roundTrip";

/** The tuplets of the first voice of a file's first part, on its first staff or another: how many beats each has, from where to where. */
function tupletsOf(file: Uint8Array, name = "file.musicxml", staff = 0) {
  const { score } = imported(importScore(file, name));
  const beats = Object.values(score.parts[0]!.content)[0]![`${staff}:0`] ?? [];
  const groups = new Map<string, number>();
  for (const { tuplet } of beats) if (tuplet) groups.set(`${tuplet.start}-${tuplet.end}`, (groups.get(`${tuplet.start}-${tuplet.end}`) ?? 0) + 1);
  return [...groups].map(([time, count]) => `${count} in ${time}`);
}

const DIVISIONS = { half: 48, quarter: 24, eighth: 12, "16th": 6 };
const start = (number = 1) => `<tuplet type="start" number="${number}" bracket="yes"><tuplet-actual><tuplet-number>3</tuplet-number></tuplet-actual></tuplet>`;
const stop = (number = 1) => `<tuplet number='${number}' type='stop'/>`;

/** A note of a tuplet, with what a file says of it. */
function note(type: keyof typeof DIVISIONS, marks = "", { actual, normal }: TupletRatio = { actual: 3, normal: 2 }, chord = ""): string {
  const duration = (DIVISIONS[type] * normal) / actual;
  return (
    `<note>${chord}<pitch><step>${chord ? "E" : "C"}</step><octave>4</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${type}</type>` +
    `<time-modification><actual-notes>${actual}</actual-notes><normal-notes>${normal}</normal-notes></time-modification><stem>down</stem>` +
    (marks && `<notations>${marks}</notations>`) +
    `</note>`
  );
}

const file = (notes: string) => new TextEncoder().encode(new TextDecoder().decode(musicXml({ notes })).replace("<divisions>4<", "<divisions>24<"));
const many = (count: number, type: keyof typeof DIVISIONS, ratio?: TupletRatio) => Array.from({ length: count }, () => note(type, "", ratio));

describe("a MusicXML file says which beats of a tuplet are together", () => {
  test("six eighths in one, which the lengths take for two; in a chord, a compressed file and one by measures too", () => {
    const eighths = many(4, "eighth").join("");
    const one = file(note("eighth", start()) + eighths + note("eighth", stop()));
    expect(tupletsOf(file(many(6, "eighth").join("")))).toEqual(["3 in 0-1/4", "3 in 1/4-1/2"]);
    expect(tupletsOf(one)).toEqual(["6 in 0-1/2"]);
    expect(tupletsOf(compressedXml(one), "file.mxl")).toEqual(["6 in 0-1/2"]);
    expect(tupletsOf(file(note("eighth", start()) + note("eighth", "", undefined, "<chord/>") + eighths + note("eighth", stop()) + note("eighth", "", undefined, "<chord/>")))).toEqual(["6 in 0-1/2"]);
    const timewise = new TextDecoder().decode(one).replace(/<part id="P1">(<measure number="1">)(.*)<\/measure><\/part>/, `$1<part id="P1">$2</part></measure>`).replaceAll("score-partwise", "score-timewise");
    expect(tupletsOf(new TextEncoder().encode(timewise))).toEqual(["6 in 0-1/2"]);
  });

  test("six sixteenths of 6:4 in two, which the lengths take for one", () => {
    const ratio = { actual: 6, normal: 4 };
    const half = note("16th", start(), ratio) + note("16th", "", ratio) + note("16th", stop(), ratio);
    expect(tupletsOf(file(many(6, "16th", ratio).join("")))).toEqual(["6 in 0-1/4"]);
    expect(tupletsOf(file(half + half))).toEqual(["3 in 0-1/8", "3 in 1/8-1/4"]);
  });

  test("only for some of its tuplets: those it says nothing of are told from their lengths", () => {
    const said = note("eighth", start()) + many(4, "eighth").join("") + note("eighth", stop());
    expect(tupletsOf(file(many(3, "eighth").join("") + said + many(3, "eighth").join("")))).toEqual(["3 in 0-1/4", "6 in 1/4-3/4", "3 in 3/4-1"]);
  });

  test("not where what it says makes no tuplet: cut short, never started or ended, over another ratio or a gap, or on one note", () => {
    const [plain, other] = [note("eighth"), note("eighth", "", { actual: 6, normal: 4 })];
    const guess = ["3 in 0-1/4", "3 in 1/4-1/2"];
    const four = many(4, "eighth").join("");
    expect(tupletsOf(file(note("eighth", start()) + plain + plain + plain + note("eighth", stop()) + plain))).toEqual(guess);
    expect(tupletsOf(file(note("eighth", start()) + four + plain))).toEqual(guess);
    expect(tupletsOf(file(plain + four + note("eighth", stop())))).toEqual(guess);
    expect(tupletsOf(file(note("eighth", start() + stop()) + four + note("eighth", stop())))).toEqual(guess);
    expect(tupletsOf(file(note("eighth", start()) + plain + plain + other + other + note("eighth", stop(), { actual: 6, normal: 4 })))).toEqual(guess);
    const gap = `<forward><duration>24</duration></forward>`;
    expect(tupletsOf(file(note("eighth", start()) + plain + plain + gap + plain + plain + note("eighth", stop())))).toEqual(["3 in 0-1/4", "3 in 1/2-3/4"]);
  });

  test.each([true, false])("one with a note on another staff, a cue note or nothing in its middle is one, the file marking it: %s", (marked) => {
    const [first, last] = marked ? [start(), stop()] : ["", ""];
    const rest = `<note><pitch><step>C</step><octave>4</octave></pitch><duration>24</duration><voice>1</voice><type>quarter</type></note><note><rest/><duration>48</duration><voice>1</voice><type>half</type></note>`;
    const around = (middle: string) => file(note("eighth", first) + middle + note("eighth", last) + rest);
    expect(tupletsOf(around(`<forward><duration>8</duration></forward>`))).toEqual(["2 in 0-1/4"]);
    expect(tupletsOf(around(note("eighth").replace("<note>", "<note><cue/>")))).toEqual(["2 in 0-1/4"]);
    const on = (staff: number) => (text: string) => text.replaceAll("<stem>down</stem>", `<stem>down</stem><staff>${staff}</staff>`);
    const across = (staves: readonly [number, number, number]) => {
      const notes = [note("eighth", first), note("eighth"), note("eighth", last)].map((each, index) => on(staves[index]!)(each)).join("");
      return new TextEncoder().encode(new TextDecoder().decode(musicXml({ staves: 2, notes: notes + rest.replaceAll("</type>", "</type><staff>1</staff>") })).replace("<divisions>4<", "<divisions>24<"));
    };
    for (const staves of [[1, 2, 1], [2, 1, 1], [1, 1, 2]] as const) {
      const there = [0, 1].map((staff) => tupletsOf(across(staves), undefined, staff));
      expect(there, staves.join()).toEqual([["2 in 0-1/4"], ["1 in 0-1/4"]]);
    }
  });

  test("of one inside another the score has neither, as it has no such tuplets: they are told from their lengths", () => {
    const inner = { actual: 9, normal: 4 };
    const nested = (marks: boolean) => {
      const say = (text: string) => (marks ? text : "");
      return file(note("16th", say(start(1) + start(2)), inner) + note("16th", "", inner) + note("16th", say(stop(2)), inner) + note("eighth") + note("eighth", say(stop(1))));
    };
    expect(tupletsOf(nested(true))).toEqual(tupletsOf(nested(false)));
  });

  test("the way its stems go says nothing of them", () => {
    const upAndDown = (index: number) => note("eighth").replace("down", index % 2 === 0 ? "up" : "down");
    expect(tupletsOf(file(Array.from({ length: 6 }, (_, index) => upAndDown(index)).join("")))).toEqual(["3 in 0-1/4", "3 in 1/4-1/2"]);
  });
});

/** The Guitar Pro 5 sample with the first bar of its guitar two quarters and six triplet eighths, each with what `marks` says of its bracket. */
function guitarPro5(marks: readonly number[]): Uint8Array {
  const bytes = fixture("round-trip.gp5");
  // Where the flags of each beat that say it are read: they are the last of the beat.
  const flags: number[] = [];
  const { IOHelper } = alphaTab.io;
  const voice = alphaTab.model.Voice.prototype;
  const [readInt16LE, addBeat] = [IOHelper.readInt16LE, voice.addBeat];
  let beats = 0;
  voice.addBeat = function (beat) {
    beats += 1;
    addBeat.call(this, beat);
  };
  IOHelper.readInt16LE = (input) => {
    if (beats > 0) flags.push((input as unknown as { position: number }).position);
    return readInt16LE.call(IOHelper, input);
  };
  try {
    alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes);
  } finally {
    voice.addBeat = addBeat;
    IOHelper.readInt16LE = readInt16LE;
  }
  // Beats 0 to 6: two quarters, a dotted eighth, a sixteenth and three triplet eighths.
  const eighth = bytes.slice(flags[4]! + 2, flags[5]! + 2);
  const triplets = marks.map((mark) => {
    const beat = eighth.slice();
    new DataView(beat.buffer).setInt16(beat.length - 2, mark, true);
    return beat;
  });
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  let count = flags[0]!;
  while (view.getInt32(count, true) !== 7) count -= 1;
  const start = bytes.slice(0, flags[1]! + 2);
  new DataView(start.buffer).setInt32(count, 2 + marks.length, true);
  return new Uint8Array([...start, ...triplets.flatMap((beat) => [...beat]), ...bytes.slice(flags[6]! + 2)]);
}

describe("a Guitar Pro file", () => {
  const [START, STOP, UP, DOWN] = [0x200, 0x400, 8, 2];

  test("of version 5 says it where it sets the bracket", () => {
    expect(tupletsOf(guitarPro5([0, 0, 0, 0, 0, 0]), "file.gp5")).toEqual(["3 in 1/2-3/4", "3 in 3/4-1"]);
    expect(tupletsOf(guitarPro5([START, 0, 0, 0, 0, STOP]), "file.gp5")).toEqual(["6 in 1/2-1"]);
    // The way its stems go says nothing of it.
    expect(tupletsOf(guitarPro5([START | DOWN, 0, STOP | UP, UP, 0, DOWN]), "file.gp5")).toEqual(["3 in 1/2-3/4", "3 in 3/4-1"]);
    expect(tupletsOf(guitarPro5([UP, 0, 0, 0, 0, DOWN]), "file.gp5")).toEqual(["3 in 1/2-3/4", "3 in 3/4-1"]);
  });

  test("of another version has the ratio only: grouped as alphaTab does, which draws them as Guitar Pro, wherever that makes whole tuplets", () => {
    // alphaTab's rule: as many equal beats as the tuplet has, or as long as a plain note.
    const asAlphaTab = (beats: readonly BeatJSON[]): number[] | undefined => {
      const counts: number[] = [];
      let group: BeatJSON[] = [];
      for (const beat of beats) {
        group.push(beat);
        const { value, tuplet } = group[0]!;
        const length = group.reduce((sum, each) => sum + lengthOf(each), 0);
        const full = group.every((each) => each.value === value) ? group.length === tuplet!.actual : Number.isInteger(Math.log2(UNITS / length)) && length <= UNITS / 2;
        if (!full) continue;
        counts.push(group.length);
        group = [];
      }
      return group.length === 0 ? counts : undefined;
    };
    let compared = 0;
    for (const ratio of [{ actual: 3, normal: 2 }, { actual: 6, normal: 4 }, { actual: 5, normal: 4 }]) {
      for (let seed = 0; seed < 3 ** 5; seed++) {
        const types = Array.from({ length: 5 }, (_, index) => (["quarter", "eighth", "16th"] as const)[Math.floor(seed / 3 ** index) % 3]!);
        let at = 0;
        const beats = types.map((type) => {
          const beat = { at: positionKey(at), value: ({ quarter: 4, eighth: 8, "16th": 16 } as const)[type], dots: 0, tuplet: { ...ratio, start: "0", end: "1" }, notes: {} } as BeatJSON;
          at += lengthOf(beat);
          return beat;
        });
        const wanted = asAlphaTab(beats);
        if (wanted === undefined) continue;
        compared += 1;
        const groups = tupletsOf(file(types.map((type) => note(type, "", ratio)).join("")));
        expect(groups.map((group) => Number.parseInt(group, 10)), types.join(" ")).toEqual(wanted);
      }
    }
    expect(compared).toBeGreaterThan(20);
  });
});
