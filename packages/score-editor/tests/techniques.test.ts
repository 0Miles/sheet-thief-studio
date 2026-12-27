// The marks of notes: the keys of the techniques of a TAB (docs/spec/keymap.md, section 3),
// on the note of the cursor's string or on every note of the selection, and what the palette and the
// properties panel set at once.
import { describe, expect, test } from "vitest";

import type { EditorAction } from "../src/index";
import { type Instrument, member, type MemberOptions, PLATFORMS, undoEach } from "./support";

/** The keys of the techniques that are on or off. */
const TOGGLES: [key: string, field: string][] = [
  ["Shift+X", "dead"],
  ["Shift+G", "ghost"],
  ["Shift+V", "accent"],
  ["Shift+S", "staccato"],
  ["Shift+Y", "vibrato"],
  ["Shift+P", "palmMute"],
  ["Shift+L", "letRing"],
  ["Shift+K", "tap"],
  ["Shift+H", "legato"],
];

/** The keys that go through the values of a mark, back to none. */
const CYCLES: [key: string, values: string[]][] = [
  ["Shift+D", ["slideOut=legato", "slideOut=shift", "slideOut=outUp", "slideOut=outDown"]],
  ["Shift+E", ["slideIn=inBelow", "slideIn=inAbove"]],
  ["Shift+B", ["bend=bend 2", "bend=bendRelease 2", "bend=preBend 2", "bend=preBendRelease 2"]],
  ["Shift+N", ["harmonic=natural", "harmonic=pinch", "harmonic=artificial"]],
];

const tab = (given: string, options: MemberOptions = {}) => member({ given, ...options });
const drawn = (mark: string | null) => `s1=5${mark ? `{${mark}}` : ""}/4 _/4 _/2 | `;

describe.each(PLATFORMS)("on %s", (platform) => {
  test.each(TOGGLES)("%s turns %s on the note of the cursor's string on, then off, one undo step each, in both modes", (key, field) => {
    for (const mode of ["", "N "]) {
      const { type, shown, session, place } = tab("s1=5/4", { platform });
      type(`${mode}${key}`);
      expect(shown()).toBe(drawn(field));
      type(key);
      expect(shown()).toBe(drawn(null));
      expect(place()).toBe("0:0 @1");
      undoEach(session, shown, [drawn(field), drawn(null)]);
    }
  });

  test.each(CYCLES)("%s goes through %j, back to none, one undo step each", (key, values) => {
    const { type, shown, session } = tab("s1=5/4", { platform });
    const states = [...values, null].map((value) => {
      type(key);
      expect(shown()).toBe(drawn(value));
      return shown();
    });
    undoEach(session, shown, [...states.slice(0, -1).reverse(), drawn(null)]);
  });
});

test("only the note of the cursor's string is changed, the others of the chord not", () => {
  const { type, shown } = tab("s1=5+s2=6+s3=7/4");
  type("Alt+↓ Shift+G Shift+D");
  expect(shown()).toBe("s1=5+s2=6{ghost,slideOut=legato}+s3=7/4 _/4 _/2 | ");
});

test("on a string with no note, Shift+X makes a dead note without a fret, on a rest as well, and the other keys do nothing", () => {
  const { session, type, shown, at } = tab("s1=5/4");
  session.moveTo(at("0", { line: 2 }));
  for (const [key] of [...TOGGLES.slice(1), ...CYCLES]) type(key);
  expect(shown()).toBe(drawn(null));
  expect(session.canUndo).toBe(false);
  type("Shift+X");
  expect(shown()).toBe("s1=5+s2{dead}/4 _/4 _/2 | ");
  type("→ Shift+X");
  expect(shown()).toBe("s1=5+s2{dead}/4 s2{dead}/4 _/2 | ");
});

describe("over a selection", () => {
  const open = () => tab("s1=1/4 s2=2+s3=3/4 r/4 s1=4/4");
  /** The marks of each note of each beat of the first bar. */
  const marksOf = (shown: string) => shown.split(" | ")[0]!.match(/(\{[^}]*\}|\S)+/g)!.map((beat) => [...beat.matchAll(/\{(.*?)\}/g)].map(([, mark]) => mark));

  test.each([...TOGGLES, ...CYCLES.map(([key, [first]]): [string, string] => [key, first!])])("%s puts %s on every note of it, a rest left alone, one undo step, and the selection stays", (key, mark) => {
    const { type, shown, selected, session } = open();
    type(`Shift+→ Shift+→ ${key}`);
    expect(marksOf(shown())).toEqual([[mark], [mark, mark], [], []]);
    expect(selected()).toBe("0:0 – 0:1/2");
    undoEach(session, () => marksOf(shown()), [[[], [], [], []]]);
  });

  test("where some have it and some not, all have it, then none; one of several values goes to the one after the first note's on all", () => {
    const { type, shown } = open();
    type("Shift+G Shift+D Shift+→ Shift+G");
    const with_ = (mark: string) => marksOf(shown()).flat().filter((marks) => marks!.includes(mark)).length;
    expect(with_("ghost")).toBe(3);
    type("Shift+G");
    expect(with_("ghost")).toBe(0);
    type("Shift+D");
    expect(with_("slideOut=shift")).toBe(3);
    type("Shift+D");
    expect(with_("slideOut=outUp")).toBe(3);
  });

  test("T ties each note of it to the one after it when that is the same, and changes no fret", () => {
    const { type, shown, selected } = tab("s1=1/4 s1=1/4 s1=2/4 s2=3/4");
    type("Shift+→ Shift+→ Shift+→ T");
    expect(selected()).toBe("0:0 – 0:3/4");
    expect(shown()).toBe("s1=1/4 ~s1=1/4 s1=2/4 s2=3/4 | ");
  });
});

test("held down, a technique key does not turn its technique on and off again", () => {
  const { type, press, shown } = tab("s1=5/4");
  type("Shift+Y");
  expect(press("Shift+Y", { repeat: true })).toBe(true);
  expect(shown()).toBe(drawn("vibrato"));
});

test("Alt+H and Alt+B are the same as Shift+H and Shift+B; the letters they had before are no keys", () => {
  const { type, shown, press } = tab("s1=5/4");
  type("Alt+H");
  expect(shown()).toBe(drawn("legato"));
  type("Shift+H Alt+B");
  expect(shown()).toBe(drawn("bend=bend 2"));
  type("Ctrl+Z");
  for (const key of ["Shift+A", "Shift+C", "Shift+T", "Shift+R"]) expect(press(key), key).toBe(false);
});

test("in input mode Shift+X on a string with no note writes a dead note as a digit writes a fret: as long as chosen, over a beat of another length, added to one of the same", () => {
  const empty = member();
  empty.type("N Shift+X");
  expect(empty.shown()).toBe("s1{dead}/4 _/4 _/2 | ");
  expect([empty.mode(), empty.place()]).toEqual(["input 4", "0:0 @1"]);
  empty.type("↓ Shift+X");
  expect(empty.shown()).toBe("s1{dead}+s2{dead}/4 _/4 _/2 | ");
  // There already: it goes, whatever is chosen for the next note.
  empty.type("Shift+4 Shift+X");
  expect(empty.shown()).toBe("s1{dead}/4 _/4 _/2 | ");
  for (const given of ["s1=5/4 r/4", "s1=5/4"]) {
    const { type, shown, session } = member({ given });
    const before = shown();
    type("N → Shift+4 Shift+X");
    expect(shown()).toBe("s1=5/4 s1{dead}/8 _/8 _/2 | ");
    undoEach(session, shown, [before]);
  }
  const over = member({ given: "s1=5/4" });
  over.type("N Shift+4 ↓ Shift+X");
  expect(over.shown()).toBe("s2{dead}/8 s1=5/8 _/4 _/2 | ");
});

test("in normal mode Shift+X in an empty bar writes a dead quarter, as a digit does, and the mode stays", () => {
  const { type, shown, mode } = member();
  type("Shift+X");
  expect(shown()).toBe("s1{dead}/4 _/4 _/2 | ");
  expect(mode()).toBe("normal 4");
});

test("they are no keys of a staff or of drums, but accent and staccato, on drums ghost with Shift+X, and on a staff Shift+N, which is tenuto there", () => {
  const own: Record<Exclude<Instrument, "fretted" | "grand">, string[]> = { pitched: ["Shift+V", "Shift+S", "Shift+N"], percussion: ["Shift+X", "Shift+V", "Shift+S"] };
  for (const instrument of ["pitched", "percussion"] as const) {
    // The letters a staff or a kit has with Shift are notes added there (staff.test.ts, drums.test.ts).
    const letters = instrument === "pitched" ? /^Shift\+[A-G]$/ : /^Shift\+[A-H]$/;
    const { press } = member({ parts: [instrument] });
    for (const [key] of [...TOGGLES, ...CYCLES].filter(([each]) => !letters.test(each))) expect(press(key), `${key} on ${instrument}`).toBe(own[instrument].includes(key));
  }
});

describe("the palette and the properties panel", () => {
  const SET: [EditorAction, string | null][] = [
    [{ effect: "setSlideOut", slide: "outUp" }, "slideOut=outUp"],
    [{ effect: "setSlideOut", slide: null }, null],
    [{ effect: "setSlideIn", slide: "inAbove" }, "slideIn=inAbove"],
    [{ effect: "setSlideIn", slide: null }, null],
    [{ effect: "setHarmonic", harmonic: "pinch" }, "harmonic=pinch"],
    [{ effect: "setHarmonic", harmonic: null }, null],
    [{ effect: "setBend", bend: { type: "preBend", semitones: 3 } }, "bend=preBend 3"],
    [{ effect: "setBend", bend: null }, null],
  ];

  test("set a mark to a value at once, whatever it was, or take it away; the same again changes nothing", () => {
    const { session, shown } = tab("s1=5/4");
    const states: string[] = [];
    for (const [action, mark] of SET) {
      states.unshift(shown());
      session.run(action);
      expect(shown(), JSON.stringify(action)).toBe(drawn(mark));
      session.run(action);
    }
    undoEach(session, shown, states);
  });

  test("set the stroke, a slap or a pop of the beat; never a slap and a pop both", () => {
    const { session, shown } = tab("s1=5/4");
    const beat = () => shown().split(" ")[0];
    const states = (
      [
        { effect: "setStroke", stroke: "up" },
        { effect: "setStroke", stroke: null },
        { effect: "setSlapPop", slapPop: "slap" },
        { effect: "setSlapPop", slapPop: "pop" },
        { effect: "setSlapPop", slapPop: null },
      ] as const
    ).map((action) => {
      session.run(action);
      return beat();
    });
    expect(states).toEqual(["s1=5/4{stroke=up}", "s1=5/4", "s1=5/4{slap}", "s1=5/4{pop}", "s1=5/4"]);
  });

  test("give a bend any semitones from 1 to 4, one undo step each, and none past the range", () => {
    const { session, type, shown } = tab("s1=5/4");
    type("Shift+B");
    for (const semitones of [1, 4]) {
      session.run({ effect: "setBend", bend: { type: "bend", semitones } });
      expect(/bend (\d)/.exec(shown())![1]).toBe(String(semitones));
    }
    undoEach(session, () => /bend (\d)/.exec(shown())?.[1] ?? null, ["1", "2", null]);
    for (const semitones of [0, 5, 2.5, NaN]) {
      const before = shown();
      expect(session.run({ effect: "setBend", bend: { type: "bend", semitones } }), String(semitones)).toBe(false);
      expect(shown()).toBe(before);
    }
  });

  test("over a selection they set every note of it, which stays selected", () => {
    const { session, type, shown, selected } = tab("s1=1/4 s1=2/4");
    type("Shift+→");
    session.run({ effect: "setHarmonic", harmonic: "natural" });
    expect(shown()).toBe("s1=1{harmonic=natural}/4 s1=2{harmonic=natural}/4 _/2 | ");
    expect(selected()).toBe("0:0 – 0:1/4");
  });

  test("put the articulations of every kind of part on it: tenuto and marcato have no key", () => {
    for (const [instrument, note] of [
      ["pitched", "C5"],
      ["fretted", "s1=5"],
    ] as const) {
      const { session, shown } = member({ parts: [instrument], given: `${note}/4` });
      for (const articulation of ["tenuto", "marcato"] as const) {
        session.run({ effect: "articulation", articulation });
        expect(shown()).toContain(articulation);
        session.run({ effect: "articulation", articulation });
        expect(shown()).toBe(`${note}/4 _/4 _/2 | `);
      }
    }
  });

  test("a technique of a TAB asked for on a staff puts nothing on it", () => {
    const { session, shown } = member({ parts: ["pitched"], given: "C5/4" });
    for (const [action] of SET) session.run(action);
    session.run({ effect: "palmMute" });
    session.run({ effect: "bend" });
    session.run({ effect: "tap" });
    expect(shown()).toBe("C5/4 _/4 _/2 | ");
    expect(session.canUndo).toBe(false);
  });
});
