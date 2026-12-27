// Moving through a score with the session's keys (docs/spec/keymap.md, section 2;
// docs/spec/commands.md, section 3): place by place, by bar, to either end of the bar and of the
// score, note by note through the staves and parts, and between voices, on both platforms.
import { DRUM_PIECES } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { Key } from "../src/index";
import { band, DRUMS, GUITAR, KEYS, KEYS_LOWER, KEYS_SECOND } from "./band";
import { member, PLATFORMS } from "./support";

/** The place without its line. */
const placeOf = ({ place }: ReturnType<typeof member>) => place()!.replace(/ @.*/, "");

describe.each(PLATFORMS)("on %s", (platform) => {
  /** Where the cursor is after each of the keys, pressed one after the other. */
  const through = (mine: ReturnType<typeof member>, keys: string) =>
    keys.split(" ").map((key) => {
      mine.type(key);
      return placeOf(mine);
    });

  test("→ and ← go from place to place, over rests nobody wrote and barlines, and stay at either end of the score, in both modes", () => {
    for (const mode of [[], ["N"]]) {
      const mine = band({ platform });
      mode.forEach((key) => mine.type(key));
      expect(through(mine, "→ → → → → ←")).toEqual(["0:1/2", "0:3/4", "1:0", "2:0", "2:0", "1:0"]);
      expect(through(mine, "← ← ← ←")).toEqual(["0:3/4", "0:1/2", "0:0", "0:0"]);
    }
  });

  test("Home and End go to the first and the last place of the bar, in a bar of one place nowhere", () => {
    const mine = band({ platform });
    expect(through(mine, "End Home")).toEqual(["0:3/4", "0:0"]);
    mine.session.moveTo(mine.at("1/4", { ...KEYS, bar: 2 }));
    expect(through(mine, "Home End")).toEqual(["1/0:0 2:0", "1/0:0 2:1/2"]);
    mine.session.moveTo(mine.at("0", KEYS_LOWER));
    expect(through(mine, "End Home")).toEqual(["1/1:0 0:0", "1/1:0 0:0"]);
    mine.session.moveTo(mine.at("0", { ...DRUMS, bar: 1 }));
    expect(through(mine, "End Home")).toEqual(["2/0:0 1:0", "2/0:0 1:0"]);
  });

  test("Ctrl+→ and Ctrl+← go to the first place of the bar beside, in the same voice, and stay in the last and the first bar", () => {
    const mine = band({ platform });
    expect(through(mine, "→ Ctrl+→ Ctrl+→ Ctrl+→")).toEqual(["0:1/2", "1:0", "2:0", "2:0"]);
    mine.session.moveTo(mine.at("0", { ...KEYS_LOWER, bar: 2 }));
    expect(through(mine, "Ctrl+← Ctrl+← Ctrl+←")).toEqual(["1/1:0 1:0", "1/1:0 0:0", "1/1:0 0:0"]);
  });

  test("Ctrl+Home and Ctrl+End go to the first and the last place of the score, in the same part and staff", () => {
    const mine = band({ platform });
    mine.session.moveTo(mine.at("1/4", KEYS));
    expect(through(mine, "Ctrl+End Ctrl+Home")).toEqual(["1/0:0 2:1/2", "1/0:0 0:0"]);
  });

  test("Alt+↓ and Alt+↑ go note by note through a chord, then to the staff beside, onto the place that holds the time", () => {
    const mine = band({ platform });
    // The half's second beat: the third quarter starts there, the whole of the lower staff holds it.
    mine.type("→");
    expect(through(mine, "Alt+↓ Alt+↓ Alt+↓ Alt+↓")).toEqual(["1/0:0 0:1/2", "1/1:0 0:0", "2/0:0 0:0", "2/0:0 0:0"]);
    expect(through(mine, "Alt+↑ Alt+↑ Alt+↑ Alt+↑")).toEqual(["1/1:0 0:0", "1/0:0 0:0", "0:0", "0:0"]);

    const chord = member({ platform, given: "s1=5+s3=7+s6=2/4" });
    const strings = "Alt+↓ Alt+↓ Alt+↓ Alt+↑ Alt+↑ Alt+↑".split(" ").map((key) => {
      chord.type(key);
      return chord.session.cursor!.line;
    });
    expect(strings).toEqual([3, 6, 6, 3, 1, 1]);
  });

  test("in input mode Alt+↓ and Alt+↑ go through the chord just written, typing going on after it, and only then to the staff beside", () => {
    const { type, place, shown } = member({ platform, parts: ["grand"] });
    type("N C Shift+E Alt+↓");
    expect(place()).toBe("0:1/4 @3");
    type("↑");
    expect(shown().split("/")[0]!.split("+").sort()).toEqual(["C#5", "E5"]);
    type("↓ Alt+↑ ↑");
    expect(shown().split("/")[0]!.split("+").sort()).toEqual(["C5", "F5"]);
    type("↓ D");
    expect(shown().split(" ").slice(1)).toEqual(["D5/4", "_/2", "|", ""]);
    // To the staff below, at the time of the note gone from: what is typed there sounds with it.
    type("Alt+↓");
    expect(place()).toMatch(/^0\/1:0 0:0 /);
    type("Alt+↑ Esc Home N G Alt+↓ C");
    expect(shown({ voice: "1:0" })).toMatch(/^C\d\/4 _\/4 _\/2 \| $/);

    const drums = member({ platform, parts: ["percussion"] });
    drums.type("N B Shift+E Alt+↓ Shift+V");
    expect(drums.shown()).toMatch(/snare\{accent\}/);
    expect(drums.shown()).not.toMatch(/crash\{/);
  });

  test("Ctrl+Alt+2 and Ctrl+Alt+1 go to the second and the first voice of the staff, onto the place that holds the time", () => {
    const mine = band({ platform });
    mine.session.moveTo(mine.at("1/4", KEYS));
    // The half of the second voice holds the second quarter; it starts the bar.
    expect(through(mine, "Ctrl+Alt+2 Ctrl+Alt+1 Ctrl+Alt+1")).toEqual(["1/0:1 0:0", "1/0:0 0:0", "1/0:0 0:0"]);
    mine.session.moveTo(mine.at("0", KEYS_LOWER));
    expect(through(mine, "Ctrl+Alt+2")).toEqual(["1/1:1 0:0"]);
    // An empty second voice has the places of the first.
    mine.session.moveTo(mine.at("1/4", { ...DRUMS, bar: 2 }));
    expect(through(mine, "Ctrl+Alt+2 → ← Ctrl+Alt+1")).toEqual(["2/0:1 2:1/4", "2/0:1 2:1/2", "2/0:1 2:1/4", "2/0:0 2:1/4"]);
    expect(mine.hints).toEqual([]);
  });

  test("in normal mode what is selected goes to the voice with the cursor, one undo step, and stays selected; in input mode only the cursor goes", () => {
    const mine = member({ platform, parts: ["pitched"], given: "C5/4 D5/4 E5/2" });
    const second = () => mine.shown({ voice: "0:1" });
    mine.type("→ Ctrl+Alt+2");
    expect([mine.shown(), second()]).toEqual(["C5/4 _/4 E5/2 | ", "_/4 D5/4 _/2 | "]);
    expect(placeOf(mine)).toBe("0/0:1 0:1/4");
    mine.type("Ctrl+Alt+1 Home Shift+→ Ctrl+Alt+2");
    expect([mine.shown(), second()]).toEqual(["_/2 E5/2 | ", "C5/4 D5/4 _/2 | "]);
    expect(mine.selected()).toBe("0/0:1 0:0 – 0/0:1 0:1/4");
    mine.type("↑");
    expect(second()).toBe("C#5/4 D#5/4 _/2 | ");
    mine.type("Ctrl+Z Ctrl+Z");
    expect([mine.shown(), second()]).toEqual(["C5/4 D5/4 E5/2 | ", " | "]);
    mine.type("Home N Ctrl+Alt+2");
    expect([mine.shown(), second()]).toEqual(["C5/4 D5/4 E5/2 | ", " | "]);
    expect(mine.mode()).toMatch(/^input/);
    // The same time is selected, by the beats where they are now: the rest left behind lasts longer.
    const longer = member({ platform, parts: ["pitched"], given: "C5/4 D5/4 E5/8" });
    longer.type("→ Shift+→ Ctrl+Alt+2");
    expect(longer.selected()).toBe("0/0:1 0:1/4 – 0/0:1 0:1/2");
    // And so with all of a bar, which leaves nothing behind.
    const all = member({ platform, parts: ["pitched"], given: "C5/2 D5/2" });
    all.type("Shift+→ Ctrl+Alt+2");
    expect(all.selected()).toBe("0/0:1 0:0 – 0/0:1 0:1/2");
  });

  test("a fretted part has one voice: Ctrl+Alt+2 moves nothing and the member is told, and the selection stays with either key", () => {
    const mine = band({ platform });
    mine.type("Shift+→ Ctrl+Alt+2");
    expect(mine.hints).toEqual(["oneVoice"]);
    expect(mine.selected()).toBe("0:0 – 0:1/2");
    mine.type("Ctrl+Alt+1");
    expect(mine.hints).toEqual(["oneVoice"]);
    expect(mine.selected()).toBe("0:0 – 0:1/2");
    expect(placeOf(mine)).toBe("0:1/2");
  });

  test.each(["→", "←", "Home", "End", "Ctrl+→", "Ctrl+←", "Ctrl+Home", "Ctrl+End", "Alt+↓", "Alt+↑"])("%s ends the selection", (key) => {
    const mine = band({ platform });
    mine.session.moveTo(mine.at("0", KEYS));
    mine.type("Shift+→");
    expect(mine.selected()).not.toBeNull();
    mine.type(key);
    expect(mine.selected()).toBeNull();
  });
});

test("in normal mode the cursor is on a note wherever there is one, the nearest to the line it was on; in input mode it keeps its line", () => {
  const { type, place, session, at } = member({ given: "s1=5/4 s3=5+s6=5/4 s4=5/4 r/4" });
  const lines = "→ → → ← ←".split(" ").map((key) => {
    type(key);
    return place();
  });
  // On the rest it keeps the line it had.
  expect(lines).toEqual(["0:1/4 @3", "0:1/2 @4", "0:3/4 @4", "0:1/2 @4", "0:1/4 @3"]);
  session.moveTo(at("0", { line: 2 }));
  type("N → →");
  expect(place()).toBe("0:1/2 @2");
});

test("in each part the cursor comes back on the line it had there; the first time, on the part's first string or middle line", () => {
  const mine = member({ parts: ["fretted", "percussion", "pitched"] });
  const { type, session } = mine;
  const line = () => session.cursor!.line;
  type("N ↓ ↓");
  expect(line()).toBe(3);
  type("Alt+↓");
  expect(line()).toBe(4);
  type("↓ ↓ Alt+↓");
  expect(line()).toBe(4);
  type("Alt+↑");
  expect(line()).toBe(6);
  type("Alt+↑");
  expect(line()).toBe(3);
});

test("on a Mac, Ctrl with the arrows is not a key (macOS takes it), nor Cmd with ← and → (back and forward); on Windows and Linux, Alt with ← and → is not either", () => {
  const mac = band({ platform: "mac" });
  for (const code of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) expect(mac.session.press({ code, ctrlKey: true })).toBe(false);
  for (const code of ["ArrowLeft", "ArrowRight"]) expect(mac.session.press({ code, metaKey: true })).toBe(false);
  expect(placeOf(mac)).toBe("0:0");
  const other = band();
  for (const code of ["ArrowLeft", "ArrowRight"]) expect(other.session.press({ code, altKey: true })).toBe(false);
  expect(placeOf(other)).toBe("0:0");
});

test("keys are matched on where they are, whatever they type: Option+Cmd+1 types ¡ on a Mac, N is B's place on Dvorak, the key of Z types я", () => {
  const typed = (key: string, code: string, modifiers: Omit<Key, "code"> = {}): Key => {
    const sent = { key, code, ...modifiers };
    return sent;
  };
  const mac = band({ platform: "mac" });
  mac.session.moveTo(mac.at("1/4", KEYS));
  expect(mac.session.press(typed("™", "Digit2", { altKey: true, metaKey: true }))).toBe(true);
  expect(placeOf(mac)).toBe("1/0:1 0:0");
  expect(mac.session.press(typed("¡", "Digit1", { altKey: true, metaKey: true }))).toBe(true);
  expect(placeOf(mac)).toBe("1/0:0 0:0");

  const dvorak = band();
  // The key in the place of N types b there: it is N all the same; the key that types n, in the place of L, is not.
  expect(dvorak.session.press(typed("b", "KeyN"))).toBe(true);
  expect(dvorak.mode()).toBe("input 2");
  expect(dvorak.session.press(typed("n", "KeyL"))).toBe(false);
  dvorak.type("Esc 7");
  expect(dvorak.session.press(typed("я", "KeyZ", { ctrlKey: true }))).toBe(true);
  expect(dvorak.shown(GUITAR)).toMatch(/^s1=5\/2 /);
});

test("moving never changes the score; held down it runs again", () => {
  const mine = band();
  let transactions = 0;
  mine.doc.on("afterTransaction", () => (transactions += 1));
  mine.type("End Home → ← Ctrl+→ Ctrl+← Alt+↓ Alt+↑ Ctrl+End Ctrl+Home N Ctrl+Alt+2 ↓ ↑ Esc Shift+→ Ctrl+Shift+→ Shift+↓");
  expect(transactions).toBe(0);
  mine.type("Ctrl+Home");
  const start = placeOf(mine);
  for (let count = 0; count < 2; count++) expect(mine.press("Ctrl+→", { repeat: true })).toBe(true);
  expect([start, placeOf(mine)].map((place) => place.split(" ").at(-1))).toEqual(["0:0", "2:0"]);
});

test("the second voice of the keyboard's upper staff keeps its places as it is gone through", () => {
  const mine = band();
  mine.session.moveTo(mine.at("0", KEYS_SECOND));
  expect(["→", "→", "→"].map((key) => (mine.type(key), placeOf(mine)))).toEqual(["1/0:1 0:1/2", "1/0:1 1:0", "1/0:1 2:0"]);
});

test("↑ and ↓ on the drums go from line to line, the pieces of the beat or none on it", () => {
  const mine = band();
  mine.session.moveTo(mine.at("0", { ...DRUMS, bar: 2, line: DRUM_PIECES.snare.line }));
  mine.type("↓ ↓ ↓ ↓");
  expect(mine.place()).toBe(`2/0:0 2:0 @${DRUM_PIECES.kick.line}`);
  mine.type("↑");
  expect(mine.place()).toBe(`2/0:0 2:0 @${DRUM_PIECES.kick.line - 1}`);
});
