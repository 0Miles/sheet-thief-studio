// The clipboard (docs/spec/phrases.md, section 2; docs/spec/commands.md, 5.6): the
// text a copy writes and a paste reads, and what a selection copies as. Ranges copied and pasted:
// ranges.test.ts. Bars pasted are dropped: drop.test.ts, and the editor's clipboard.test.ts.
import { expect, test } from "vitest";

import {
  barsFragmentSchema,
  CLIPBOARD_PREFIX,
  clipboardText,
  type Fragment,
  fragmentOfClipboard,
  fragmentOfSelection,
  isBarsFragment,
  MAX_FRAGMENT_BYTES,
  MAX_VALUE_DEPTH,
  type RangeFragment,
  rangeFragmentSchema,
  STANDARD_GUITAR,
  writeBeat,
} from "../src/index";
import { fraction } from "./arbitraries";
import { editing, fret, HALF, over, QUARTER, typeNotes, wholeBars } from "./editing";

/** Quarters on string 1, one per fret, as a fragment of a range of a guitar. */
function guitarRange(...frets: number[]): RangeFragment {
  return { kind: "range", length: fraction(frets.length, 4), staves: [{ kind: "fretted", tuning: [...STANDARD_GUITAR], voices: [frets.map((each) => ({ value: 4, dots: 0, notes: fret(each) }))] }] };
}

test("the clipboard's text is the prefix, a line feed and the fragment's JSON, and reads back as the fragment", () => {
  const range = guitarRange(5, 7);
  const text = clipboardText(range);
  expect(text).toBe(`sheet-thief-studio/fragment@2\n${JSON.stringify(range)}`);
  expect(fragmentOfClipboard(text)).toEqual(range);
  const bars: Fragment = { kind: "percussion", bars: [{ timeSig: { numerator: 3, denominator: 4 }, voices: { "0:0": [] } }] };
  expect(fragmentOfClipboard(clipboardText(bars))).toEqual(bars);
  // A clipboard of Windows may end the line with CR LF.
  expect(fragmentOfClipboard(`${CLIPBOARD_PREFIX}\r\n${JSON.stringify(range)}`)).toEqual(range);
});

test("text without the prefix, of another version, not JSON or not a fragment holds nothing to paste", () => {
  const json = JSON.stringify(guitarRange(5));
  for (const text of [
    json,
    "",
    "hello",
    // Version 1 had beats put in between others.
    `sheet-thief-studio/fragment@1\n${json}`,
    `sheet-thief-studio/fragment@2${json}`,
    `sheet-thief-studio/fragment@20\n${json}`,
    `sheet-thief-studioXfragment@2\n${json}`,
    ` ${CLIPBOARD_PREFIX}\n${json}`,
    `${CLIPBOARD_PREFIX}\n{not json`,
    `${CLIPBOARD_PREFIX}\n${JSON.stringify({ ...guitarRange(5), id: "x" })}`,
    `${CLIPBOARD_PREFIX}\n${JSON.stringify({ ...guitarRange(5), staves: [] })}`,
    `${CLIPBOARD_PREFIX}\n${JSON.stringify(guitarRange(5)).replace("s1", "s7")}`,
  ]) {
    expect(fragmentOfClipboard(text), text).toBeUndefined();
  }
});

/** The JSON text of a range of a guitar that holds one beat, itself given as JSON text. */
const rangeText = (beat: string) => `{"kind":"range","length":"1/4","staves":[{"kind":"fretted","tuning":[64,59,55,50,45,40],"voices":[[${beat}]]}]}`;

test("a field named __proto__ makes a record of notes or voices nothing to paste; on an object it is left out, the prototype untouched", () => {
  for (const json of [
    rangeText(`{"value":4,"dots":0,"notes":{"s1":{"fret":1},"__proto__":{"fret":2}}}`),
    `{"kind":"percussion","bars":[{"timeSig":{"numerator":4,"denominator":4},"voices":{"0:0":[],"__proto__":[]}}]}`,
  ]) {
    expect(fragmentOfClipboard(`${CLIPBOARD_PREFIX}\n${json}`), json).toBeUndefined();
  }
  const read = fragmentOfClipboard(`${CLIPBOARD_PREFIX}\n${JSON.stringify(guitarRange(1)).replace(/^\{/, '{"__proto__":{"kind":"percussion","polluted":true},')}`);
  expect(read).toEqual(guitarRange(1));
  expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
  expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
});

test("a value nested far deeper than MAX_VALUE_DEPTH is read without failing, and never kept", () => {
  // As JSON text: JSON.stringify of such a value would itself overflow the stack.
  const deep = `${'{"inner":'.repeat(MAX_VALUE_DEPTH * 1000)}1${"}".repeat(MAX_VALUE_DEPTH * 1000)}`;
  // Where the notes are: not notes.
  expect(fragmentOfClipboard(`${CLIPBOARD_PREFIX}\n${rangeText(`{"value":4,"dots":0,"notes":${deep}}`)}`)).toBeUndefined();
  // Where the tuplet is: not a tuplet.
  expect(fragmentOfClipboard(`${CLIPBOARD_PREFIX}\n${rangeText(`{"value":4,"dots":0,"tuplet":${deep},"notes":{}}`)}`)).toBeUndefined();
  // In a field the schema does not know, left out, however deep (docs/spec/phrases.md, 1.1).
  const fragment = JSON.stringify(guitarRange(3)).replace(/^\{/, `{"later":${deep},`);
  expect(fragmentOfClipboard(`${CLIPBOARD_PREFIX}\n${fragment}`)).toEqual(guitarRange(3));
});

test("more than a fragment's 1 MB is nothing to paste, and JSON longer than that is not even parsed", () => {
  const many = guitarRange(...Array.from({ length: Math.ceil(MAX_FRAGMENT_BYTES / 40) }, () => 5));
  expect(JSON.stringify(many).length).toBeGreaterThan(MAX_FRAGMENT_BYTES);
  expect(fragmentOfClipboard(clipboardText(many))).toBeUndefined();
  // Small once parsed, but past the limit as text: refused before JSON.parse.
  const padded = `${CLIPBOARD_PREFIX}\n${JSON.stringify(guitarRange(5))}${" ".repeat(MAX_FRAGMENT_BYTES)}`;
  const parse = JSON.parse;
  let parsed = 0;
  JSON.parse = (...args: Parameters<typeof JSON.parse>) => {
    parsed += 1;
    return parse(...args);
  };
  try {
    expect(fragmentOfClipboard(padded)).toBeUndefined();
  } finally {
    JSON.parse = parse;
  }
  expect(parsed).toBe(0);
  // Right at the limit, it is parsed.
  const fits = JSON.stringify(guitarRange(5));
  expect(fragmentOfClipboard(`${CLIPBOARD_PREFIX}\n${fits}${" ".repeat(MAX_FRAGMENT_BYTES - fits.length)}`)).toEqual(guitarRange(5));
});

test("beats selected copy as a range, in score order, without ids or positions; whole bars of one part as bars, a phrase", () => {
  const { doc, at } = editing({ parts: ["fretted", "percussion"], bars: 3 });
  typeNotes(doc, at("0"), [fret(1), fret(2), fret(3), fret(4)]);
  // Focus before anchor: the beats are taken in their order.
  const beats = fragmentOfSelection(doc, over(at("1/2"), at("1/4")))!;
  expect(beats).toEqual(guitarRange(2, 3));
  expect(isBarsFragment(beats)).toBe(false);
  expect(rangeFragmentSchema.safeParse(beats).success).toBe(true);

  const bars = fragmentOfSelection(doc, wholeBars(at("0", { bar: 1 }), at("0")))!;
  const quarters = [1, 2, 3, 4].map((each) => ({ value: 4, dots: 0, notes: fret(each) }));
  const timeSig = { numerator: 4, denominator: 4 };
  expect(bars).toEqual({ kind: "fretted", tuning: STANDARD_GUITAR, bars: [{ timeSig, voices: { "0:0": quarters } }, { timeSig, voices: { "0:0": [] } }] });
  expect(isBarsFragment(bars)).toBe(true);
  expect(barsFragmentSchema.safeParse(bars).success).toBe(true);

  // Drums: the kind alone, no tuning.
  writeBeat(doc, at("0", { part: 1, bar: 1 }), QUARTER, { p38: {} });
  expect(fragmentOfSelection(doc, over(at("0", { part: 1, bar: 1 }), at("0", { part: 1, bar: 1 })))).toEqual({
    kind: "range",
    length: "1/4",
    staves: [{ kind: "percussion", voices: [[{ value: 4, dots: 0, notes: { p38: {} } }]] }],
  });
});

test("whole bars of several parts, or of one staff of two, are no phrase: they copy as a range", () => {
  const { doc, at } = editing({ parts: ["grand", "fretted"], bars: 3 });
  writeBeat(doc, at("0"), HALF, { n60: {} });
  const kindsOf = (fragment: Fragment | undefined) => (fragment !== undefined && !isBarsFragment(fragment) ? fragment.staves.map((staff) => staff.kind) : "bars");
  expect(kindsOf(fragmentOfSelection(doc, wholeBars(at("0"), at("0", { voice: "1:0" }))))).toBe("bars");
  expect(kindsOf(fragmentOfSelection(doc, wholeBars(at("0"), at("0", { bar: 1 }))))).toEqual(["pitched"]);
  expect(kindsOf(fragmentOfSelection(doc, wholeBars(at("0"), at("0", { part: 1 }))))).toEqual(["pitched", "pitched", "fretted"]);
  expect(kindsOf(fragmentOfSelection(doc, wholeBars(at("0", { part: 1 }))))).toBe("bars");
});

test("a selection whose bar or part is gone copies nothing", () => {
  const { doc, at } = editing();
  expect(fragmentOfSelection(doc, over({ ...at("0"), barId: "gone" }, at("0")))).toBeUndefined();
  expect(fragmentOfSelection(doc, wholeBars({ ...at("0"), partId: "gone" }))).toBeUndefined();
});
