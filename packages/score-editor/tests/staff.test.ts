// Typing on a staff (docs/spec/commands.md, 5.1 and 5.8; docs/spec/keymap.md, 4.3): A to G write a note in the
// octave nearest the one before, spelled by the key, and go on; with Shift they add to the chord
// just written; the arrows, `+`, `-`, `=` and J change the notes selected.
import { describe, expect, test } from "vitest";

import { member, type MemberOptions, undoEach } from "./support";

const staff = (given?: MemberOptions["given"], options: MemberOptions = {}) => member({ parts: ["pitched"], ...(given !== undefined && { given }), ...options });
const inKeyOf = (fifths: number, written?: string): MemberOptions["given"] => (score) => {
  score.inKey({ fifths, mode: "major" });
  if (written) score.write(written);
};
/** The notes of the first beat, lowest first as they are named. */
const chord = (shown: string) => shown.split("/")[0]!.split("+").sort();

test("letters one after the other are notes one after the other, each in the octave nearest the last, one undo step each", () => {
  const { type, shown, place, session } = staff();
  type("N C E G C");
  expect(shown()).toBe("C5/4 E5/4 G5/4 C6/4 | ");
  expect(place()).toBe("1:0 @-4");
  undoEach(session, shown, ["C5/4 E5/4 G5/4 _/4 | ", "C5/4 E5/4 _/2 | ", "C5/4 _/4 _/2 | ", " | "]);
});

test("with Shift a letter is added to the beat just written, and typing goes on after it", () => {
  const { type, shown, place, session } = staff();
  type("N C Shift+E Shift+G D");
  expect(chord(shown())).toEqual(["C5", "E5", "G5"]);
  // The nearest D to C5, the lowest note of the chord.
  expect(shown().split(" ").slice(1).join(" ")).toBe("D5/4 _/2 | ");
  expect(place()).toMatch(/^0:1\/2 /);
  type("Ctrl+Z Ctrl+Z");
  expect(shown()).toBe("C5+E5/4 _/4 _/2 | ");
  // Undo goes back to where that was typed, on E5: Shift adds to the same beat again.
  type("Shift+B");
  expect(chord(shown())).toEqual(["B5", "C5", "E5"]);
  expect(shown().split(" ").slice(1).join(" ")).toBe("_/4 _/2 | ");
  expect(session.canRedo).toBe(false);
});

test("with Shift on a rest it is the letter alone; in normal mode it is added to the chord selected", () => {
  const { type, shown, mode } = staff("r/4 C5/4");
  type("N Shift+E");
  expect(shown()).toBe("E5/4 C5/4 _/2 | ");
  type("Esc → Shift+E");
  expect(shown()).toBe("E5/4 C5+E5/4 _/2 | ");
  expect(mode()).toBe("normal 4");
});

test("after a move the chord with Shift is the one at the cursor, not the one written before", () => {
  const { type, shown } = staff("C5/4 C5/4 C5/4");
  type("N D → Shift+E");
  expect(shown()).toBe("D5/4 C5/4 C5+E5/4 _/4 | ");
});

test("with Shift a letter goes above every note of the chord, as in MuseScore: fifths, sixths and sevenths from the root up, a letter it has an octave higher", () => {
  for (const [keys, notes] of [["C Shift+G", "C5+G5"], ["D Shift+A Shift+C", "A5+C6+D5"], ["C Shift+B", "B5+C5"], ["C Shift+C", "C5+C6"]] as const) {
    const { type, shown } = staff();
    type(`N ${keys}`);
    expect(chord(shown()).join("+")).toBe(notes);
  }
});

test("a letter is nearest the lowest note of the last notes before it, whatever is there now and whatever rests come between", () => {
  const { type, shown } = staff();
  type("N C Shift+E Shift+G A");
  expect(shown().split(" ")[1]).toBe("A4/4");
  const retyped = staff("C4/4 G5/4 E5/4");
  retyped.type("→ A");
  expect(retyped.shown()).toBe("C4/4 A3/4 E5/4 _/4 | ");
  const rested = staff("C6/4");
  rested.type("N Ctrl+End G");
  expect(rested.shown()).toBe("C6/4 _/4 _/2 | G5/4 _/4 _/2");
});

test("an accidental holds on its line for the rest of the bar, in both voices, until another; not in the next bar, another octave, or after a note tied in", () => {
  const { type, shown } = staff();
  type("N 5 + F F G F");
  expect(shown()).toBe("F#4/4 F#4/4 G4/4 F#4/4 | ");
  type("F");
  expect(shown()).toBe("F#4/4 F#4/4 G4/4 F#4/4 | F4/4 _/4 _/2");
  const voices = staff("F#4/4 F4/4 F5/2");
  voices.type("N 5 Ctrl+Alt+2 F F F");
  // The first at the time of the sharp itself; the second after it; the third after the natural.
  expect(voices.shown({ voice: "0:1" })).toBe("F4/4 F#4/4 F4/4 _/4 | ");
  const tied = staff("C5/2. F#4/2", { bars: 2 });
  expect(tied.shown()).toBe("C5/2. F#4/4 | ~F#4/4 _/4 _/2");
  tied.type("N 5 Ctrl+End F");
  expect(tied.shown()).toBe("C5/2. F#4/4 | ~F#4/4 _/4 F4/4 _/4");
});

test("in D major F is F♯ and C is C♯; in B♭ major B is B♭: the key of the cursor's bar spells the note", () => {
  const { type, shown, session, at } = staff(inKeyOf(2));
  type("N F C");
  expect(shown()).toBe("F#4/4 C#4/4 _/2 | ");
  session.moveTo(at("0", { bar: 1 }));
  session.setKeySig({ fifths: -2, mode: "major" });
  type("B");
  expect(shown()).toBe("F#4/4 C#4/4 _/2 | Bb3/4 _/4 _/2");
});

describe("the notes selected", () => {
  test("↑ and ↓ move the note of the cursor's line a semitone, spelled sharp up and flat down, each one undo step", () => {
    const { type, shown, place, session } = staff("D5+F5/4");
    type("Home Alt+↓");
    expect(place()).toBe("0:0 @2");
    type("↑");
    expect(chord(shown())).toEqual(["D#5", "F5"]);
    // From D♯ a semitone up is E, on the line above: the cursor goes there.
    type("↑");
    expect(chord(shown())).toEqual(["E5", "F5"]);
    expect(place()).toBe("0:0 @1");
    type("↓");
    expect(chord(shown())).toEqual(["Eb5", "F5"]);
    undoEach(session, () => chord(shown()), [["E5", "F5"], ["D#5", "F5"], ["D5", "F5"]]);
  });

  test("in input mode they move the note just written, and typing goes on after it, nearest to where it went", () => {
    const { type, shown, place, mode } = staff();
    type("N C ↑ Ctrl+↓ Alt+Shift+↑");
    // C5, C♯5, C♯4, then the next step of C major above C♯ is D.
    expect(shown()).toBe("D4/4 _/4 _/2 | ");
    expect(place()).toBe("0:1/4 @9");
    expect(mode()).toBe("input 4");
    type("E");
    expect(shown()).toBe("D4/4 E4/4 _/2 | ");
  });

  test("Ctrl+↑ and Ctrl+↓ move an octave, the spelling kept and the cursor with the note", () => {
    const { type, shown, place, session } = staff(inKeyOf(-3, "Eb5/4"));
    type("Ctrl+↓");
    expect(shown()).toBe("Eb4/4 _/4 _/2 | ");
    expect(place()).toBe("0:0 @8");
    undoEach(session, shown, ["Eb5/4 _/4 _/2 | "]);
  });

  test("Alt+Shift+↑ and Alt+Shift+↓ go by the steps of the key", () => {
    const { type, shown } = staff(inKeyOf(2, "E5/4"));
    type("Alt+Shift+↑ Alt+Shift+↑");
    expect(shown()).toBe("G5/4 _/4 _/2 | ");
    type("Alt+Shift+↓ Alt+Shift+↓ Alt+Shift+↓ Alt+Shift+↓");
    expect(shown()).toBe("C#5/4 _/4 _/2 | ");
  });

  test("+, - and = give an accidental, J the enharmonic, which changes no pitch", () => {
    const { type, shown, json, barIds } = staff("F5/4");
    const key = () => Object.keys(json().parts[0]!.content[barIds[0]!]!["0:0"]![0]!.notes)[0];
    type("+");
    expect(shown()).toBe("F#5/4 _/4 _/2 | ");
    const before = key();
    type("J");
    expect(shown()).toBe("Gb5/4 _/4 _/2 | ");
    expect(key()).toBe(before);
    type("J =");
    expect(shown()).toBe("F5/4 _/4 _/2 | ");
    type("-");
    expect(shown()).toBe("Fb5/4 _/4 _/2 | ");
  });

  test("over a selection all of its notes change, one step, and it stays selected", () => {
    const { type, shown, selected, session } = staff("C5/4 E5/4 G5/4");
    type("Shift+→");
    for (const [key, drawn] of [
      ["↑", "C#5/4 F5/4 G5/4 _/4 | "],
      ["Ctrl+↓", "C#4/4 F4/4 G5/4 _/4 | "],
      ["=", "C4/4 F4/4 G5/4 _/4 | "],
      ["Alt+Shift+↑", "D4/4 G4/4 G5/4 _/4 | "],
      ["Alt+3", "D4+F4/4 G4+B4/4 G5/4 _/4 | "],
      ["+", "D#4+F#4/4 G#4+B#4/4 G5/4 _/4 | "],
    ] as const) {
      type(key);
      expect(shown(), key).toBe(drawn);
      expect(selected(), key).toBe("0:0 – 0:1/4");
    }
    undoEach(session, shown, ["D4+F4/4 G4+B4/4 G5/4 _/4 | ", "D4/4 G4/4 G5/4 _/4 | ", "C4/4 F4/4 G5/4 _/4 | ", "C#4/4 F4/4 G5/4 _/4 | ", "C#5/4 F5/4 G5/4 _/4 | ", "C5/4 E5/4 G5/4 _/4 | "]);
  });
});

test("the accidental chosen in input mode is of one note, pressed again it is off, and Esc forgets it", () => {
  const { type, shown, mode } = staff();
  type("N +");
  expect(mode()).toBe("input 4 sharp");
  type("+");
  expect(mode()).toBe("input 4");
  type("+ -");
  expect(mode()).toBe("input 4 flat");
  type("E Shift+G");
  expect(shown()).toBe("Eb5+G5/4 _/4 _/2 | ");
  // A rest does not use it up; the next note does.
  type("+ 0");
  expect(mode()).toBe("input 4 sharp");
  type("F");
  expect(shown()).toBe("Eb5+G5/4 r/4 F#5/4 _/4 | ");
  expect(mode()).toBe("input 4");
  type("- Esc N");
  expect(mode()).toBe("input 4");
});

test("Alt+3 in input mode puts a third on the note just written, and again on the one it put", () => {
  const { type, shown, session } = staff();
  type("N C Alt+3 Alt+3");
  expect(chord(shown())).toEqual(["C5", "E5", "G5"]);
  expect(session.cursor).toMatchObject({ at: "1/4" });
  type("D");
  expect(shown().split(" ")[1]).toMatch(/^D\d\/4$/);
});

test("Delete takes off every note drawn on the cursor's line, C and C♯ together; the last gone, a rest stays, which goes as well", () => {
  const { type, shown, session } = staff("C5+C#5+E5/4");
  type("Home Alt+↓ Delete");
  expect(shown()).toBe("E5/4 _/4 _/2 | ");
  type("Delete");
  expect(shown()).toBe("r/4 _/4 _/2 | ");
  type("Delete");
  expect(shown()).toBe(" | ");
  undoEach(session, shown, ["r/4 _/4 _/2 | ", "E5/4 _/4 _/2 | ", "C5+C#5+E5/4 _/4 _/2 | "]);
});

test("the letters and the accidentals are not repeated when held, the arrows are; they are no keys of another kind of part", () => {
  const { press, shown, type } = staff("C5/4");
  type("N");
  for (const key of ["D", "Shift+D", "J", "Alt+3"]) expect(press(key, { repeat: true }), key).toBe(true);
  expect(shown()).toBe("C5/4 _/4 _/2 | ");
  type("Esc");
  press("↑", { repeat: true });
  press("↑", { repeat: true });
  expect(shown()).toBe("D5/4 _/4 _/2 | ");
  for (const [parts, keys] of [[["fretted"], ["C", "Shift+C", "Alt+3", "+", "-", "=", "J", "Shift+Enter"]], [["percussion"], ["Alt+3", "+", "-", "=", "J", "Ctrl+↑", "Shift+Enter"]]] as const) {
    const other = member({ parts: [...parts] });
    for (const key of keys) expect(other.press(key), `${key} on ${parts[0]}`).toBe(false);
  }
});

describe("a keyboard on two staves", () => {
  const keyboard = (given?: MemberOptions["given"]) => member({ parts: ["grand"], ...(given !== undefined && { given }) });

  test("Alt+↓ goes to the bass staff, where a letter is nearest its middle line, D3, and Alt+↑ back; each staff keeps its own", () => {
    const { type, shown, place } = keyboard();
    type("N Alt+↓");
    expect(place()).toBe("0/1:0 0:0 @4");
    type("F");
    expect(shown({ voice: "1:0" })).toBe("F3/4 _/4 _/2 | ");
    expect(shown()).toBe(" | ");
    // Nothing is written above yet: the start of the bar. The line stays, D5 there.
    type("Alt+↑");
    expect(place()).toBe("0:0 @2");
    type("C E");
    expect(shown()).toBe("C5/4 E5/4 _/2 | ");
    expect(shown({ voice: "1:0" })).toBe("F3/4 _/4 _/2 | ");
  });

  test("Ctrl+Alt+2 and Ctrl+Alt+1 keep the staff, at the same time, and what is typed goes into that voice", () => {
    const { type, shown, place, session, at } = keyboard();
    session.moveTo(at("0", { voice: "1:0" }));
    type("N C D Ctrl+Alt+2");
    expect(place()).toBe("0/1:1 0:1/2 @4");
    type("G");
    expect(shown({ voice: "1:1" })).toBe("_/2 G3/4 _/4 | ");
    type("Ctrl+Alt+1");
    expect(place()).toBe("0/1:0 0:1/2 @1");
    type("E");
    expect(shown({ voice: "1:0" })).toBe("C3/4 D3/4 E3/4 _/4 | ");
    expect(shown({ voice: "1:1" })).toBe("_/2 G3/4 _/4 | ");
    expect(shown()).toBe(" | ");
  });
});

test("a letter in a second voice is entered near its last notes, and R writes them again, past bars it has nothing in", () => {
  const given: MemberOptions["given"] = ({ write }) => ([0, 1, 2].forEach((bar) => write("C5/1", { bar })), write("C4/1", { voice: "0:1" }));
  const mine = member({ parts: ["pitched"], bars: 3, given });
  mine.session.moveTo(mine.at("0", { bar: 2, voice: "0:1", line: 0 }));
  mine.type("N 5 D");
  expect(mine.shown({ voice: "0:1" })).toBe("C4/1 |  | D4/4 _/4 _/2");
  mine.type("Ctrl+Z R");
  expect(mine.shown({ voice: "0:1" })).toBe("C4/1 |  | C4/4 _/4 _/2");
});
