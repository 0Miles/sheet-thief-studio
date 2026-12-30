// The two modes (docs/spec/commands.md, section 1) on every kind of part: how each is
// entered and left, where typing starts, what the duration is of, and that a button of the toolbar
// does what its key does. What is written where: rhythm.test.ts, and the file of each kind of part.
import { describe, expect, test } from "vitest";

import { type InputState, KEY_BINDINGS, type SessionBinding } from "../src/index";
import { type Instrument, INSTRUMENTS, kindOf, member, scoreOf } from "./support";

/** Two notes of each kind of part, and the key that writes a third. */
const TYPED: Record<Instrument, { X: string; Y: string; key: string; Z: string }> = {
  pitched: { X: "C5", Y: "E5", key: "D", Z: "D5" },
  grand: { X: "C5", Y: "E5", key: "D", Z: "D5" },
  fretted: { X: "s1=5", Y: "s1=7", key: "3", Z: "s1=3" },
  percussion: { X: "kick", Y: "snare", key: "C", Z: "hiHatClosed" },
};

describe.each(INSTRUMENTS)("on a part of kind %s", (instrument) => {
  const { X, Y, key, Z } = TYPED[instrument];
  const text = (written: string) => written.replaceAll("X", X).replaceAll("Y", Y).replaceAll("Z", Z);
  const open = (given = "", options = {}) => member({ parts: [instrument], ...(given !== "" && { given: text(given) }), ...options });

  test("a score is opened in normal mode, with nothing selected, on the first note; N types from there", () => {
    const { session, mode, selected, type, shown, press } = open("X/8 Y/8");
    expect(mode()).toBe("normal 8");
    expect(selected()).toBeNull();
    // On the note: a mark goes on it at once.
    type("Shift+V");
    expect(shown()).toBe(text("X{accent}/8 Y/8 _/4 _/2 | "));
    type("N");
    expect(session.cursor).toMatchObject({ at: "0" });
    press(key);
    // A fret typed on a string that has one already is that note's, whose marks stay.
    expect(shown()).toBe(text(instrument === "fretted" ? "Z{accent}/8 Y/8 _/4 _/2 | " : "Z/8 Y/8 _/4 _/2 | "));
  });

  test("in input mode a note written moves the cursor on, but on a TAB, where → does; each is as long as the duration chosen", () => {
    const { type, press, shown, place, mode } = open();
    type("N");
    const tab = instrument === "fretted";
    press(key);
    expect(place()).toMatch(tab ? /^0:0 / : /^0:1\/4 /);
    if (tab) type("→");
    type(tab ? "Shift+4" : "4");
    expect(mode()).toBe("input 8");
    press(key);
    expect(shown()).toBe(text("Z/4 Z/8 _/8 _/2 | "));
    expect(place()).toMatch(tab ? /^0:1\/4 / : /^0:3\/8 /);
  });

  test("input mode starts on what is selected: at the start of the selection, which ends, as long as the beat there", () => {
    const { type, press, shown, place, mode, selected } = open("X/2 Y/8 X/8 Y/4");
    // Selected backwards: the cursor is on its start already; and forwards, on its end.
    type("→ → → Shift+← Shift+← N");
    expect(place()).toMatch(/^0:1\/2 /);
    expect(selected()).toBeNull();
    expect(mode()).toBe("input 8");
    type("Esc Home → Shift+→ Shift+→ N");
    expect(place()).toMatch(/^0:1\/2 /);
    press(key);
    expect(shown()).toBe(text("X/2 Z/8 X/8 Y/4 | "));
  });

  test("Shift+→, Shift+click and a click on a bar leave input mode: what is selected is worked on, not typed over", () => {
    const { type, mode, selected, session, at } = open("X/4 Y/4 X/4 Y/4");
    type("N Shift+→");
    expect(mode()).toBe("normal 4");
    expect(selected()).toBe("0:0 – 0:1/4");
    type("Esc Home N");
    session.moveTo(at("1/2"), { extend: true });
    expect(mode()).toBe("normal 4");
    expect(selected()).toBe("0:0 – 0:1/2");
    type("N");
    session.moveTo(at("0", { bar: 1 }), { bar: true });
    expect(mode()).toBe("normal 4");
    expect(selected()).toBe("bars 1 – 1");
  });

  test("in input mode a duration key is of the next note only; in normal mode it changes what is selected, and the next note with it", () => {
    const { type, press, shown, mode } = open("X/4 Y/4");
    const eighth = instrument === "fretted" ? "Shift+4" : "4";
    type(`N ${eighth} .`);
    expect(mode()).toBe("input 8.");
    expect(shown()).toBe(text("X/4 Y/4 _/2 | "));
    // Another duration is a plain one, as in MuseScore.
    type(eighth);
    expect(mode()).toBe("input 8");
    type(`Esc ${eighth}`);
    expect(shown()).toBe(text("X/8 _/8 Y/4 _/2 | "));
    type("N");
    expect(mode()).toBe("input 8");
    press(key);
    expect(shown()).toBe(text("Z/8 _/8 Y/4 _/2 | "));
  });

  test("the duration chosen in input mode stays when the cursor goes over other beats; in normal mode it is that of the beat selected", () => {
    const { type, mode } = open("X/2 Y/8 X/8.");
    const modes = (keys: string) =>
      keys.split(" ").map((each) => {
        type(each);
        return mode();
      });
    expect(modes("→ → ←")).toEqual(["normal 8", "normal 8.", "normal 8"]);
    expect(modes("N ← →")).toEqual(["input 8", "input 8", "input 8"]);
  });

  test("the key of a note in normal mode writes it, as long as what is selected, and input mode begins; on a TAB it is the fret of the note there", () => {
    const { type, press, shown, mode, place } = open("X/4 Y/8 X/8");
    type("→");
    press(key);
    expect(shown()).toBe(text("X/4 Z/8 X/8 _/2 | "));
    if (instrument === "fretted") {
      expect(mode()).toBe("normal 8");
      expect(place()).toBe("0:1/4 @1");
      // Where there is no note, a digit starts input mode as well.
      type("End 4");
      expect(shown()).toBe("s1=5/4 s1=3/8 s1=5/8 s1=4/2 | ");
      expect(mode()).toBe("input 2");
    } else {
      expect(mode()).toBe("input 8");
      expect(place()).toMatch(/^0:3\/8 /);
    }
  });

  test("a note typed over a selection goes to its start, one note, and input mode begins; on a TAB it is the fret of every note of it", () => {
    const { type, press, shown, selected, mode } = open("X/4 Y/4 X/4 Y/4");
    type("→ Shift+→ Shift+→");
    press(key);
    if (instrument === "fretted") {
      expect(shown()).toBe("s1=5/4 s1=3/4 s1=3/4 s1=3/4 | ");
      expect(selected()).toBe("0:1/4 – 0:3/4");
      expect(mode()).toBe("normal 4");
    } else {
      expect(shown()).toBe(text("X/4 Z/4 X/4 Y/4 | "));
      expect(selected()).toBeNull();
      expect(mode()).toBe("input 4");
    }
  });

  test("Esc after a note typed selects it: a mark or Delete then is of that note", () => {
    const { type, press, shown, place, mode } = open("X/4 Y/4 X/4 Y/4");
    type("N");
    press(key);
    type("Esc");
    expect(place()).toMatch(/^0:0 /);
    expect(mode()).toBe("normal 4");
    type("Shift+V");
    expect(shown()).toBe(text("Z{accent}/4 Y/4 X/4 Y/4 | "));
    type("Delete");
    expect(shown()).toBe(text("r/4 Y/4 X/4 Y/4 | "));
  });

  test("Delete in input mode takes back the note just written, and the next goes there", () => {
    const { type, press, shown, place, mode } = open();
    type("N");
    press(key);
    type("Delete");
    expect(shown()).toBe("r/4 _/4 _/2 | ");
    expect(place()).toMatch(/^0:0 /);
    expect(mode()).toBe("input 4");
    press(key);
    expect(shown()).toBe(text("Z/4 _/4 _/2 | "));
  });

  test("the mode, the duration and the accidental are told each time one changes, and not when none does; the score is not told of them", () => {
    const { type, session, doc } = open();
    const told: InputState[] = [];
    session.onInput((input) => told.push(input));
    let transactions = 0;
    doc.on("afterTransaction", () => (transactions += 1));
    type(instrument === "fretted" ? "N Shift+4 Shift+4 . → Esc Esc" : "N 4 4 . → Esc Esc");
    expect(told).toEqual([
      { mode: "input", value: 4, dots: 0, accidental: null },
      { mode: "input", value: 8, dots: 0, accidental: null },
      { mode: "input", value: 8, dots: 1, accidental: null },
      { mode: "normal", value: 4, dots: 0, accidental: null },
    ]);
    expect(session.input).toEqual(told.at(-1));
    expect(transactions).toBe(0);
  });

  /** Every action the keymap has for this kind of part, by its key as shown in the table. */
  const actions = KEY_BINDINGS.filter((binding): binding is SessionBinding => binding.action !== undefined && (binding.context === "score" || binding.context === kindOf(instrument)));

  test.each([
    ["in normal mode", "→"],
    ["in input mode", "N →"],
    ["over a selection", "→ Shift+→"],
  ])("a button does what the key of its action does, %s: the score, the cursor, the selection, the mode, what the member is told", (_, before) => {
    expect(actions.length).toBeGreaterThan(50);
    for (const { action, keymap } of actions) {
      const [key, button] = [true, false].map((byKey) => {
        const mine = member({ score: scoreOf({ parts: [instrument, "percussion"] }), given: text("X/4 X/8 Y/8 X+Y/2") });
        mine.type(before);
        const asked: unknown[] = [];
        mine.session.onEditText(({ cursor, text: held }) => asked.push([cursor.at, held]));
        mine.session.onEditChord(({ cursor, name }) => asked.push([cursor.at, name]));
        mine.session.onEditLyric(({ cursor, field, lyric }) => asked.push([cursor.at, field, lyric]));
        if (byKey) {
          const [combo, ...held] = keymap.other[0]!.split("+").reverse();
          expect(mine.session.press({ code: combo!, ctrlKey: held.includes("Ctrl"), altKey: held.includes("Alt"), shiftKey: held.includes("Shift") })).toBe(true);
        } else mine.session.run(action);
        return [mine.shown(), mine.shown({ voice: "0:1" }), mine.shown({ part: 1 }), mine.place(), mine.selected(), mine.mode(), mine.hints, asked, mine.session.canUndo];
      });
      expect(button, `${JSON.stringify(action)} after ${before}`).toEqual(key);
    }
  });
});
