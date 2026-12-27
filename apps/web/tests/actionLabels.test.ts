// What the editor's actions are called (src/actionLabels.ts).
import type { EditorAction } from "@studio/score-editor";
import { ARTICULATIONS, BEND_TYPES, DRUM_PIECES, type DrumPieceName, DYNAMICS, GRACE_TYPES, HAIRPINS, HARMONICS, NOTE_VALUES, SLIDE_INS, SLIDE_OUTS } from "@studio/score-model";
import { expect, test } from "vitest";

import { actionName, actionTitle } from "../src/actionLabels";

const PIECES = Object.keys(DRUM_PIECES) as DrumPieceName[];

test("an action is called by what it does, with the value it does it with", () => {
  const names: [EditorAction, string][] = [
    [{ effect: "input" }, "輸入音符"],
    [{ effect: "legato" }, "搥弦、勾弦"],
    [{ effect: "duration", value: 64 }, "六十四分音符"],
    [{ effect: "dots", dots: 2 }, "雙附點"],
    [{ effect: "tuplet", actual: 3 }, "三連音"],
    [{ effect: "tuplet", actual: 11 }, "11 連音"],
    [{ effect: "voice", voice: 1 }, "第 2 聲線"],
    [{ effect: "fretDigit", digit: 0 }, "格號 0"],
    [{ effect: "fret", fret: 0 }, "空弦"],
    [{ effect: "fret", fret: 12 }, "第 12 格"],
    [{ effect: "pitch", letter: "C", chord: false }, "輸入 C"],
    [{ effect: "pitch", letter: "C", chord: true }, "把 C 加進和弦"],
    [{ effect: "drum", piece: "snare", chord: false }, "小鼓"],
    [{ effect: "drum", piece: "snare", chord: true }, "同一拍加上小鼓"],
    [{ effect: "interval", interval: 8 }, "往上加八度音"],
    [{ effect: "accidental", accidental: "natural" }, "還原記號"],
    [{ effect: "dynamic", dynamic: "mf" }, "力度 mf"],
    [{ effect: "setBend", bend: { type: "preBend", semitones: 2 } }, "預先推弦"],
  ];
  expect(names.map(([action]) => actionName(action))).toEqual(names.map(([, name]) => name));
});

test("taking a mark away is called so, whatever the mark", () => {
  const clearing: EditorAction[] = [
    { effect: "dynamic", dynamic: null },
    { effect: "setSlideOut", slide: null },
    { effect: "setSlideIn", slide: null },
    { effect: "setHarmonic", harmonic: null },
    { effect: "setBend", bend: null },
    { effect: "setStroke", stroke: null },
    { effect: "setSlapPop", slapPop: null },
  ];
  expect(clearing.map(actionName).filter((name) => !name.startsWith("清除"))).toEqual([]);
});

test("no two values of one mark are called the same", () => {
  const sets: EditorAction[][] = [
    NOTE_VALUES.map((value) => ({ effect: "duration", value })),
    [2, 3, 4, 5, 6, 7, 8, 9].map((actual) => ({ effect: "tuplet", actual })),
    [2, 3, 4, 5, 6, 7, 8].map((interval) => ({ effect: "interval", interval })),
    PIECES.map((piece) => ({ effect: "drum", piece, chord: false })),
    ARTICULATIONS.map((articulation) => ({ effect: "articulation", articulation })),
    [null, ...DYNAMICS].map((dynamic) => ({ effect: "dynamic", dynamic })),
    HAIRPINS.map((hairpin) => ({ effect: "hairpin", hairpin })),
    GRACE_TYPES.map((grace) => ({ effect: "grace", grace })),
    [null, ...SLIDE_OUTS].map((slide) => ({ effect: "setSlideOut", slide })),
    [null, ...SLIDE_INS].map((slide) => ({ effect: "setSlideIn", slide })),
    [null, ...HARMONICS].map((harmonic) => ({ effect: "setHarmonic", harmonic })),
    BEND_TYPES.map((type) => ({ effect: "setBend", bend: { type, semitones: 2 } })),
  ];
  for (const actions of sets) {
    const names = actions.map(actionName);
    expect(names).not.toContain("");
    expect(new Set(names).size, names.join()).toBe(actions.length);
  }
});

test("the tooltip has the key after the name, and the name alone where there is no key", () => {
  expect(actionTitle({ effect: "dots", dots: 1 }, ".")).toBe("附點（.）");
  expect(actionTitle({ effect: "dots", dots: 2 }, null)).toBe("雙附點");
});
