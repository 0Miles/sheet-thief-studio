// The editor session on its own: which keys it takes on each kind of part, and how it matches them
// (docs/spec/keymap.md).
import { partsOf } from "@studio/score-model";
import { expect, test } from "vitest";

import { TWO_DIGIT_WINDOW } from "../src/index";
import { keyOf, member, PLATFORMS } from "./support";

test("shortcuts with a modifier are matched on where the key is, not on what it types", () => {
  const { session, type, shown } = member();
  type("7");
  // A Russian layout: the key in the place of Z types я.
  const russian = { key: "я", code: "KeyZ", ctrlKey: true };
  expect(session.press(russian)).toBe(true);
  expect(shown()).toBe(" | ");
  // A French layout: the key that types z is where W is.
  const french = { key: "z", code: "KeyW", ctrlKey: true };
  expect(session.press(french)).toBe(false);
  expect(session.press({ code: "KeyY", ctrlKey: true })).toBe(true);
  expect(shown()).toBe("s1=7/4 _/4 _/2 | ");
});

test("on a part whose kind cannot be read, digits are not keys and nothing throws", () => {
  const { doc, session, press, partIds } = member();
  partsOf(doc).get(partIds[0]!)!.set("kind", "banjo");
  expect(press("5")).toBe(false);
  for (const key of ["→", "N", "Delete", "Ctrl+Z", "Shift+→", "R", "T", "."]) expect(() => press(key), key).not.toThrow();
  expect(() => session.run({ effect: "pitch", letter: "C", chord: false })).not.toThrow();
});

test("the digits of a TAB are frets with an input method on, durations with Shift and on the numeric keypad", () => {
  const { session, shown, mode, type } = member();
  type("N");
  // Zhuyin on: the key of 5 types ㄓ.
  const zhuyin = { key: "ㄓ", code: "Digit5" };
  expect(session.press(zhuyin)).toBe(true);
  expect(shown()).toBe("s1=5/4 _/4 _/2 | ");
  expect(session.press({ code: "Numpad4" })).toBe(true);
  expect(mode()).toBe("input 8");
  // Shift+5 types % on a US keyboard, 5 on a French one: a quarter on both.
  const shifted = { key: "%", code: "Digit5", shiftKey: true };
  expect(session.press(shifted)).toBe(true);
  expect(mode()).toBe("input 4");
  expect(session.press({ code: "NumpadDecimal" })).toBe(true);
  expect(mode()).toBe("input 4.");
  expect(shown()).toBe("s1=5/4 _/4 _/2 | ");
});

test("on a staff and on drums the digits, the keypad's too, are durations", () => {
  for (const instrument of ["pitched", "percussion"] as const) {
    const { session, type, mode } = member({ parts: [instrument] });
    type("N 3");
    expect(mode()).toBe("input 16");
    session.press({ code: "Numpad6" });
    expect(mode()).toBe("input 2");
  }
});

test("on Windows and Linux, a key with one more modifier held is not that key", () => {
  const { session, type, shown, place } = member();
  type("7");
  for (const key of [
    // The Windows key is metaKey.
    { code: "KeyZ", ctrlKey: true, altKey: true },
    { code: "KeyZ", metaKey: true },
    { code: "KeyZ", ctrlKey: true, metaKey: true },
    { code: "Delete", altKey: true },
    { code: "ArrowRight", altKey: true },
    { code: "KeyN", ctrlKey: true },
  ]) {
    expect(session.press(key), JSON.stringify(key)).toBe(false);
  }
  expect(shown()).toBe("s1=7/4 _/4 _/2 | ");
  expect(place()).toBe("0:0 @1");
});

test("Shift+Delete and Shift+Insert are left to the browser, which cuts and pastes with them", () => {
  const { press, shown, type } = member();
  type("7");
  expect([press("Shift+Delete"), press("Shift+Insert")]).toEqual([false, false]);
  expect(shown()).toBe("s1=7/4 _/4 _/2 | ");
});

test("on a Mac, Cmd undoes and redoes and Shift+I inserts a bar; Ctrl+Z, Cmd+Y and Insert are not keys", () => {
  const { session, press, shown } = member({ platform: "mac" });
  press("7");
  for (const key of [{ code: "KeyZ", ctrlKey: true }, { code: "Insert" }, { code: "KeyY", metaKey: true }]) expect(session.press(key)).toBe(false);
  expect(session.press({ code: "KeyI", shiftKey: true })).toBe(true);
  expect(shown()).toBe(" | s1=7/4 _/4 _/2 | ");
  expect(session.press({ code: "KeyZ", metaKey: true })).toBe(true);
  expect(shown()).toBe("s1=7/4 _/4 _/2 | ");
  expect(session.press({ code: "KeyZ", metaKey: true, shiftKey: true })).toBe(true);
  expect(shown()).toBe(" | s1=7/4 _/4 _/2 | ");
});

test.each(PLATFORMS)("on %s, copy, cut and paste are left to the browser, and run no other key", (platform) => {
  const { press, type, shown } = member({ platform });
  type("7");
  // false: the shell does not call preventDefault, and the browser fires copy, cut and paste.
  for (const key of ["Ctrl+C", "Ctrl+X", "Ctrl+V"]) expect(press(key)).toBe(false);
  expect(shown()).toBe("s1=7/4 _/4 _/2 | ");
});

test("a key that goes to an input method runs nothing, the keydown that ends the composition included", () => {
  const { session, type, press, shown, place, mode } = member({ parts: ["pitched"] });
  const was = [shown(), place(), mode()];
  for (const key of ["C", "N", "→", "Insert", "Delete", ".", "Ctrl+Z", "Enter"]) {
    expect(session.press({ ...keyOf(key), isComposing: true }), key).toBe(false);
    expect(session.press({ ...keyOf(key), keyCode: 229 }), key).toBe(false);
  }
  expect([shown(), place(), mode()]).toEqual(was);
  expect(press("C")).toBe(true);
  type("D");
  expect(shown()).toBe("C5/4 D5/4 _/2 | ");
});

test("held down, a move, a selection and the lengths repeat; a note, a rest, N, T, R, Insert, Delete, undo and redo do not", () => {
  const { type, press, shown, place, mode, selected } = member({ given: "s1=5/4 s1=6/4 s1=7/4 s1=8/4" });
  const held = (key: string) => press(key, { repeat: true });
  type("9");
  // A repeat is still the session's key: it is not handed to the browser.
  for (const key of ["1", ";", "N", "T", "R", "Insert", "Delete", "Ctrl+Z", "Ctrl+Y", "Shift+X", "Ctrl+B", "Ctrl+Delete"]) expect(held(key), key).toBe(true);
  expect(shown()).toBe("s1=9/4 s1=6/4 s1=7/4 s1=8/4 | ");
  expect(mode()).toBe("normal 4");
  for (const key of ["→", "→", "←"]) held(key);
  expect(place()).toBe("0:1/4 @1");
  held("Q");
  held("Q");
  expect(mode()).toBe("normal 16");
  held("W");
  expect(mode()).toBe("normal 8");
  held("↑");
  held("↑");
  expect(shown()).toBe("s1=9/4 s1=8/8 _/8 s1=7/4 s1=8/4 | ");
  held("Shift+→");
  held("Shift+→");
  expect(selected()).toBe("0:1/4 – 0:1/2");
});

test("without a clock of its own, the session waits for a second digit by the page's", () => {
  // No `now` given: two digits typed at once are one fret.
  const { session, shown } = member({ now: undefined as never });
  session.press({ code: "Digit1" });
  session.press({ code: "Digit2" });
  expect(shown()).toBe("s1=12/4 _/4 _/2 | ");
  expect(TWO_DIGIT_WINDOW).toBe(600);
});

test("the listeners are told no more once the session ended, and its undo is over", () => {
  const { session, at } = member({ given: "s1=5/4" });
  let told = 0;
  const count = () => (told += 1);
  session.onInput(count);
  session.onHistory(count);
  session.onHint(count);
  session.onRefused(count);
  session.onEditText(count);
  session.destroy();
  session.moveTo(at("1/4"));
  session.run({ effect: "input" });
  session.run({ effect: "voice", voice: 1 });
  expect(told).toBe(0);
});
