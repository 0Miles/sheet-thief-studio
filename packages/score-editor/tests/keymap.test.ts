// The keymap against the tables of docs/spec/keymap.md, sections 2 to 4, in both directions:
// every key written there is bound to what the table says, on both platforms, and every key bound
// is written there, or is one of the few that stand beside one that is. What each row does to a
// score: rows.test.ts. The platform layer itself: platform.test.ts.
import { describe, expect, test } from "vitest";

import { type EditorAction, FORBIDDEN_KEYS, KEY_BINDINGS, type KeyPlatform, type NativeEffect, type PageEffect } from "../src/index";
import { comboName, comboOf, matchKey } from "../src/keys";
import { PLATFORMS } from "./support";
import { IMPOSSIBLE_KEYS, keysIn, macByRule, macKeysOf, spelledOut, TABLE_ROWS, type TableContext } from "./tables";

type Meaning = EditorAction | PageEffect | NativeEffect;

/** The keys of a row, one after the other, with what each does. */
const each = (keys: string, ...meanings: Meaning[]): [string, Meaning][] => {
  const written = keys.split(" ");
  if (written.length !== meanings.length) throw new Error(`${keys}: ${meanings.length} meanings`);
  return written.map((key, index) => [key, meanings[index]!]);
};
const all = (keys: string, meaning: Meaning): [string, Meaning][] => keys.split(" ").map((key) => [key, meaning]);

const DURATIONS = ([64, 32, 16, 8, 4, 2, 1] as const).map((value): EditorAction => ({ effect: "duration", value }));
const LETTERS = ["A", "B", "C", "D", "E", "F", "G"] as const;
const PIECES = ["kick", "snare", "hiHatClosed", "hiHatOpen", "crash", "ride", "tomHigh", "tomFloor"] as const;
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** What the tables say each key does, read by a person: the second column, in the words of the actions. */
const MEANINGS: Record<TableContext, [string, Meaning][]> = {
  score: [
    ...each("N Esc .", { effect: "input" }, { effect: "escape" }, { effect: "dots", dots: 1 }),
    ...each("Q W Shift+Q Shift+W", { effect: "shorter" }, { effect: "longer" }, { effect: "shorterDotted" }, { effect: "longerDotted" }),
    ...each("T R", { effect: "tie" }, { effect: "repeat" }),
    ...[2, 3, 4, 5, 6, 7, 8, 9].map((actual): [string, Meaning] => [`Ctrl+${actual}`, { effect: "tuplet", actual }]),
    ...each("Ctrl+Alt+1 Ctrl+Alt+2", { effect: "voice", voice: 0 }, { effect: "voice", voice: 1 }),
    ...each("← → Ctrl+← Ctrl+→", { effect: "previousBeat" }, { effect: "nextBeat" }, { effect: "previousBar" }, { effect: "nextBar" }),
    ...each("Ctrl+Home Ctrl+End Home End", { effect: "scoreStart" }, { effect: "scoreEnd" }, { effect: "barStart" }, { effect: "barEnd" }),
    ...each("Alt+↑ Alt+↓", { effect: "noteAbove" }, { effect: "noteBelow" }),
    ...each("[ ]", { effect: "previousMark" }, { effect: "nextMark" }),
    ...each("Shift+← Shift+→ Ctrl+Shift+← Ctrl+Shift+→", { effect: "selectPreviousBeat" }, { effect: "selectNextBeat" }, { effect: "selectPreviousBar" }, { effect: "selectNextBar" }),
    ...each("Shift+↑ Shift+↓", { effect: "selectStaffAbove" }, { effect: "selectStaffBelow" }),
    ...each("Shift+Home Shift+End Ctrl+Shift+Home Ctrl+Shift+End", { effect: "selectBarStart" }, { effect: "selectBarEnd" }, { effect: "selectScoreStart" }, { effect: "selectScoreEnd" }),
    ...each("Ctrl+A", { effect: "selectAll" }),
    ...all("Delete Backspace", { effect: "delete" }),
    ...all("Ctrl+Delete Ctrl+Backspace", { effect: "deleteBars" }),
    ...each("Insert Ctrl+B", { effect: "insertBarBefore" }, { effect: "appendBar" }),
    ...each("Shift+S Shift+V", { effect: "articulation", articulation: "staccato" }, { effect: "articulation", articulation: "accent" }),
    ...each("Shift+O S /", { effect: "articulation", articulation: "marcato" }, { effect: "slur" }, { effect: "grace", grace: "acciaccatura" }),
    ...each("Shift+, Shift+.", { effect: "hairpin", hairpin: "crescendo" }, { effect: "hairpin", hairpin: "decrescendo" }),
    ...each("Ctrl+D", { effect: "nextDynamic" }),
    ...each("Enter", { effect: "text" }),
    ...each("Ctrl+Z Ctrl+Y Ctrl+Shift+Z", { effect: "undo" }, { effect: "redo" }, { effect: "redo" }),
    ...each("Ctrl+C Ctrl+X Ctrl+V", "copy", "cut", "paste"),
    ...each("Space F7 F8 F9 F10 Shift+F8 F4", "playPause", "partsPanel", "properties", "palette", "mixer", "nextFlag", "phraseSidebar"),
  ],
  pitched: [
    ...each("1 2 3 4 5 6 7 0", ...DURATIONS, { effect: "rest" }),
    ...LETTERS.map((letter): [string, Meaning] => [letter, { effect: "pitch", letter, chord: false }]),
    ...LETTERS.map((letter): [string, Meaning] => [`Shift+${letter}`, { effect: "pitch", letter, chord: true }]),
    ...[2, 3, 4, 5, 6, 7, 8, 9].map((interval): [string, Meaning] => [`Alt+${interval}`, { effect: "interval", interval }]),
    ...each("+ - =", { effect: "accidental", accidental: "sharp" }, { effect: "accidental", accidental: "flat" }, { effect: "accidental", accidental: "natural" }),
    ...each("↑ ↓ Alt+Shift+↑ Alt+Shift+↓ Ctrl+↑ Ctrl+↓", { effect: "up" }, { effect: "down" }, { effect: "stepUp" }, { effect: "stepDown" }, { effect: "octaveUp" }, { effect: "octaveDown" }),
    ...each("J Shift+N", { effect: "respell" }, { effect: "articulation", articulation: "tenuto" }),
    ...all("K Ctrl+K", { effect: "chord" }),
    ...all("Ctrl+L Shift+Enter", { effect: "lyrics" }),
  ],
  fretted: [
    ...DIGITS.map((digit): [string, Meaning] => [String(digit), { effect: "fretDigit", digit }]),
    ...DURATIONS.map((duration, index): [string, Meaning] => [`Shift+${index + 1}`, duration]),
    ...each("; ↑ ↓ Ctrl+↑ Ctrl+↓", { effect: "rest" }, { effect: "up" }, { effect: "down" }, { effect: "stringUp" }, { effect: "stringDown" }),
    ...all("Alt+H Shift+H", { effect: "legato" }),
    ...all("Alt+B Shift+B", { effect: "bend" }),
    ...each("Shift+X Shift+D Shift+Y Shift+L Shift+E", { effect: "dead" }, { effect: "slideOut" }, { effect: "vibrato" }, { effect: "letRing" }, { effect: "slideIn" }),
    ...each("Shift+P Shift+G Shift+N Shift+K Shift+U Shift+J", { effect: "palmMute" }, { effect: "ghost" }, { effect: "harmonic" }, { effect: "tap" }, { effect: "stroke" }, { effect: "slapPop" }),
    ...all("K Ctrl+K", { effect: "chord" }),
    ...all("Ctrl+L Shift+Enter", { effect: "lyrics" }),
  ],
  percussion: [
    ...each("1 2 3 4 5 6 7 0", ...DURATIONS, { effect: "rest" }),
    ...PIECES.map((piece, index): [string, Meaning] => ["ABCDEFGH"[index]!, { effect: "drum", piece, chord: false }]),
    ...PIECES.map((piece, index): [string, Meaning] => [`Shift+${"ABCDEFGH"[index]!}`, { effect: "drum", piece, chord: true }]),
    ...each("O Shift+X ↑ ↓", "drumPads", { effect: "ghost" }, { effect: "up" }, { effect: "down" }),
  ],
};

/** The keys that are in no cell of the tables, by their codes: each does what the key named beside it does. */
const BESIDE: Record<TableContext, [code: string, sameAs: string][]> = {
  score: [
    ["NumpadDecimal", "."],
    ["NumpadEnter", "Enter"],
    // Windows' older cut and paste, for which the browser fires the same events (keymap.md, 1.1).
    ["Shift+Delete", "Ctrl+X"],
    ["Shift+Insert", "Ctrl+V"],
  ],
  // 「數字鍵盤相同」, and on drums 「同五線譜」; the rest and the accidentals with them.
  pitched: [...DIGITS.slice(0, 8).map((digit): [string, string] => [`Numpad${digit}`, String(digit)]), ["NumpadAdd", "+"], ["NumpadSubtract", "-"]],
  // 「或數字鍵盤的數字」: no Shift there.
  fretted: DIGITS.slice(1, 8).map((digit) => [`Numpad${digit}`, `Shift+${digit}`]),
  percussion: DIGITS.slice(0, 8).map((digit) => [`Numpad${digit}`, String(digit)]),
};

const CONTEXTS = Object.keys(MEANINGS) as TableContext[];
const kindOfContext = (context: TableContext) => (context === "score" ? undefined : context);

/** What a key does on a platform, by its name (`comboOf`); undefined for one the keymap does not have. */
function meaningOn(platform: KeyPlatform, key: string, context: TableContext): Meaning | undefined {
  const binding = matchKey(comboOf(key, platform), platform, kindOfContext(context));
  return binding?.action ?? binding?.page ?? binding?.native;
}

const keysOf = (written: string, platform: KeyPlatform) => (platform === "mac" ? macKeysOf(written) : [spelledOut(written)]);
/** A key with its modifiers always in one order. */
const inOrder = (key: string, platform: KeyPlatform) => comboName(comboOf(key, platform), platform);

test.each(CONTEXTS)("the test knows every key of the tables of the %s keys, and no other", (context) => {
  const written = TABLE_ROWS.filter((row) => row.context === context).flatMap((row) => row.keys);
  expect(written.length).toBeGreaterThan(20);
  expect(MEANINGS[context].map(([key]) => key).sort()).toEqual([...written].sort());
});

test("where a Mac's key is not Cmd for Ctrl and Option for Alt, the remark of the row says so", () => {
  const own = TABLE_ROWS.filter(({ keys, mac }) => keys.some((key, index) => mac[index] !== macByRule(key)));
  expect(own.map(({ keys }) => keys.join(" "))).toEqual(["Ctrl+← Ctrl+→", "Ctrl+Shift+← Ctrl+Shift+→", "Insert", "Ctrl+Z Ctrl+Y Ctrl+Shift+Z"]);
  for (const { keys, remark } of own) expect(remark, keys.join(" ")).toContain("macOS");
});

describe.each(PLATFORMS)("on %s", (platform) => {
  test.each(CONTEXTS)("every key in the tables of the %s keys does what the table says", (context) => {
    for (const [written, meaning] of MEANINGS[context]) {
      for (const key of keysOf(written, platform)) expect(meaningOn(platform, key, context), key).toEqual(meaning);
    }
  });

  test.each(CONTEXTS)("every key bound for the %s keys is in the tables, or stands beside one that is and does the same", (context) => {
    const meanings = new Map(MEANINGS[context]);
    const beside = BESIDE[context].filter(([code]) => platform === "other" || !/^Shift\+(Delete|Insert)$/.test(code));
    for (const [code, sameAs] of beside) expect(meaningOn(platform, code, context), code).toEqual(meanings.get(sameAs));
    const documented = [...MEANINGS[context].flatMap(([written]) => keysOf(written, platform)), ...beside.map(([code]) => code)];
    const bound = KEY_BINDINGS.filter((binding) => binding.context === context).flatMap((binding) => binding.keymap[platform]);
    expect(bound.map((key) => inOrder(key, platform)).sort()).toEqual(documented.map((key) => inOrder(key, platform)).sort());
  });

  test("the keys the tables mark 「待實測」 are the ones marked untried, and each has another way that is sure where the tables name a key", () => {
    /** The keys of a row the remark says it of: those it names right before, else all of them. */
    const untried = TABLE_ROWS.flatMap(({ context, keys, remark }) => {
      if (!remark.includes("待實測")) return [];
      const named = keysIn(remark.slice(0, remark.indexOf("待實測")));
      return (named.length > 0 ? named : keys).map((key) => ({ context, key, fallback: keysIn(/備援：`[^`]+`/.exec(remark)?.[0] ?? "")[0] }));
    });
    expect(untried.length).toBeGreaterThan(20);
    const marked = KEY_BINDINGS.filter((binding) => binding.untried).flatMap((binding) => binding.keymap[platform].map((key) => `${binding.context} ${inOrder(key, platform)}`));
    expect(marked.sort()).toEqual(untried.flatMap(({ context, key }) => keysOf(key, platform).map((each) => `${context} ${inOrder(each, platform)}`)).sort());
    for (const { context, key, fallback } of untried) {
      if (fallback === undefined) continue;
      const other = matchKey(comboOf(keysOf(fallback, platform)[0]!, platform), platform, kindOfContext(context));
      expect(other?.untried, fallback).toBeUndefined();
      expect(other?.action, fallback).toEqual(meaningOn(platform, keysOf(key, platform)[0]!, context));
    }
  });

  test("the keys of MuseScore a page cannot have are kept from the keymap", () => {
    expect(IMPOSSIBLE_KEYS).toEqual(["Ctrl+T", "Ctrl+Shift+T", "Ctrl+Shift+W"]);
    for (const written of IMPOSSIBLE_KEYS) {
      const [key] = keysOf(written, platform);
      expect(FORBIDDEN_KEYS[platform]).toContain(key);
      for (const context of CONTEXTS) expect(meaningOn(platform, key!, context)).toBeUndefined();
    }
  });
});
