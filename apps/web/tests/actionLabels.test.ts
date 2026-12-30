// What the editor's actions are called (src/actionLabels.ts).
import type { EditorAction } from "@studio/score-editor";
import { ARTICULATIONS, BEND_TYPES, DRUM_PIECES, type DrumPieceName, DYNAMICS, GRACE_TYPES, HAIRPINS, HARMONICS, NOTE_VALUES, type Mark, readMarks, SLIDE_INS, SLIDE_OUTS, voiceKeys } from "@studio/score-model";
import { expect, test } from "vitest";

import { EVERY_MARK } from "../../../packages/score-render/tests/fixtures/everyMark";
import { actionName, actionTitle, markName } from "../src/actionLabels";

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

test("a mark of a score is called by what puts it there, with its value", () => {
  const marks = readMarks(EVERY_MARK);
  const all = EVERY_MARK.parts.flatMap(({ id: partId, staves, content }) =>
    EVERY_MARK.bars.flatMap(({ id: barId }) => voiceKeys(staves.length).flatMap((voice) => (content[barId]?.[voice] ?? [{ at: "0" }]).flatMap(({ at }) => marks.at({ partId, barId, voice, at })))),
  );
  const namesOf = (kind: Mark["kind"]) => [...new Set(all.filter((mark) => mark.kind === kind).map((mark) => markName(EVERY_MARK, mark)))];
  expect(Object.fromEntries([...new Set(all.map(({ kind }) => kind))].sort().map((kind) => [kind, namesOf(kind)]))).toMatchInlineSnapshot(`
    {
      "accent": [
        "重音",
      ],
      "bend": [
        "推弦",
        "推弦後放回",
        "預先推弦",
      ],
      "chord": [
        "和弦 C",
        "和弦 Dm7/G",
      ],
      "clef": [
        "譜號",
        "高音譜號（低八度）",
        "高音譜號",
        "低音譜號",
      ],
      "dynamic": [
        "力度 f",
        "力度 pp",
        "力度 p",
        "力度 mp",
        "力度 ff",
      ],
      "fermata": [
        "延長記號",
      ],
      "grace": [
        "短倚音",
        "長倚音",
      ],
      "hairpin": [
        "漸弱",
        "漸強",
      ],
      "harmonic": [
        "自然泛音",
        "Pinch 泛音",
        "人工泛音",
      ],
      "keySig": [
        "D 大調（2 個升記號）",
        "C 大調（沒有升降記號）",
        "C 小調（3 個降記號）",
      ],
      "legato": [
        "搥弦、勾弦",
      ],
      "letRing": [
        "Let ring",
      ],
      "lyric": [
        "歌詞",
      ],
      "lyric2": [
        "歌詞（第 2 段）",
      ],
      "lyric3": [
        "歌詞（第 3 段）",
      ],
      "lyric4": [
        "歌詞（第 4 段）",
      ],
      "marcato": [
        "加強重音",
      ],
      "palmMute": [
        "手掌悶音",
      ],
      "pop": [
        "Pop",
      ],
      "repeatEnd": [
        "反覆，總共演奏 3 次",
        "反覆，總共演奏 2 次",
      ],
      "repeatStart": [
        "反覆開始",
      ],
      "section": [
        "段落「Intro」",
        "段落「Verse」",
      ],
      "slap": [
        "Slap",
      ],
      "slideIn": [
        "從下方滑入",
        "從上方滑入",
      ],
      "slideOut": [
        "滑到下一個音，不再撥弦",
        "滑到下一個音，再撥弦",
        "向上滑出",
        "向下滑出",
      ],
      "slur": [
        "圓滑線",
      ],
      "staccato": [
        "斷奏",
      ],
      "stroke": [
        "向下刷弦",
        "向上刷弦",
      ],
      "tap": [
        "點弦",
      ],
      "tempo": [
        "速度 120",
        "速度 90",
      ],
      "tenuto": [
        "保持音",
      ],
      "text": [
        "拍點文字",
      ],
      "tie": [
        "連結線",
      ],
      "timeSig": [
        "拍號 4/4",
        "拍號 3/4",
      ],
      "tuplet": [
        "三連音",
      ],
      "vibrato": [
        "揉弦",
      ],
      "voltas": [
        "跳房子，第 1、2 遍",
        "跳房子，第 3 遍",
      ],
    }
  `);
});
