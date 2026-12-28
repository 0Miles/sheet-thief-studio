// A note that goes on over a barline is one note to whoever typed it, though each bar holds a beat of
// its own (docs/spec/commands.md, 5.1 to 5.4): what is typed next, a change of its length and Delete
// take all of it, and no tie is left that goes on from nothing.
import { flagsOf, readScore } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { type Instrument, type Member, member } from "./support";

const dangling = ({ doc }: Member) => flagsOf(readScore(doc).score).filter(({ kind }) => kind === "danglingTie");

describe.each<[Instrument, note: string, type: string, rest: string]>([
  ["pitched", "C5", "N 5 C", "0"],
  ["fretted", "s1=5", "N Shift+5 5", ";"],
])("in input mode on a %s part, the note just typed over a barline", (part, note, typed) => {
  /** A quarter typed an eighth before the barline. */
  const typedOver = () => {
    const mine = member({ parts: [part], given: "r/2 r/4 r/8" });
    mine.session.moveTo(mine.at("7/8", { line: 1 }));
    mine.type(typed);
    expect(mine.shown()).toBe(`r/2 r/4 r/8 ${note}/8 | ~${note}/8 _/8 _/4 _/2`);
    return mine;
  };

  test.each([
    ["R", `${note}/8 | ~${note}/8 ${note}/4 _/8 _/2`],
    ["T", `${note}/8 | ~${note}/8 ~${note}/4 _/8 _/2`],
    ["Shift+Q", `${note}/8 | ~${note}/16 _/16 _/8 _/4 _/2`],
    ["Shift+Q Shift+Q", `${note}/8 | `],
    ["Shift+Q Shift+Q Shift+Q", `${note}/16. _/32 | `],
    ["Shift+W", `${note}/8 | ~${note}/4 _/4 _/2`],
    ["Shift+W Shift+W Shift+Q", `${note}/8 | ~${note}/4 _/4 _/2`],
    ["Delete", "r/8 | r/8 _/8 _/4 _/2"],
  ])("%s", (keys, left) => {
    const mine = typedOver();
    const before = mine.json();
    mine.type(keys);
    expect(mine.shown()).toBe(`r/2 r/4 r/8 ${left}`);
    expect(dangling(mine)).toEqual([]);
    mine.type(keys.replace(/\S+/g, "Ctrl+Z"));
    expect(mine.json()).toEqual(before);
  });

  test("cut and pasted, it is as long as it was typed", () => {
    const mine = typedOver();
    const cut = mine.session.cut()!;
    expect(mine.shown()).toBe("r/2 r/4 r/8 r/8 | r/8 _/8 _/4 _/2");
    mine.session.moveTo(mine.at("1/8", { bar: 1, line: 1 }));
    mine.session.paste(cut);
    expect(mine.shown()).toBe(`r/2 r/4 r/8 r/8 | r/8 ${note}/4 _/8 _/2`);
  });

  test("its length is the one chosen after Shift+Q and Shift+W, and typing goes on after all of it", () => {
    const mine = typedOver();
    mine.type("Shift+W");
    expect(mine.mode()).toBe("input 4.");
    mine.type("Shift+Q Shift+Q");
    expect(mine.mode()).toBe("input 8.");
    expect(mine.place()).toMatch(part === "pitched" ? /^1:1\/16 / : /^0:7\/8 /);
  });
});

describe("on a TAB, where the cursor stays on what was typed, the length chosen for the next note says nothing of how long it is", () => {
  const over = (keys: string) => {
    const mine = member();
    mine.type(`N Shift+6 ; Shift+5 ; Shift+4 ; Shift+5 5 ${keys}`);
    return mine;
  };
  test.each([
    ["Shift+4 R", "s1=5/8 | ~s1=5/8 s1=5/8 _/4 _/2"],
    ["Shift+4 T", "s1=5/8 | ~s1=5/8 ~s1=5/8 _/4 _/2"],
    ["Shift+4 Delete", "r/8 | r/8 _/8 _/4 _/2"],
    ["Shift+4 Shift+Q", "s1=5/8 | ~s1=5/16 _/16 _/8 _/4 _/2"],
    ["Shift+7 R", "s1=5/8 | ~s1=5/8 s1=5/8 ~s1=5/4 ~s1=5/2"],
    ["Ctrl+Z Ctrl+Y Shift+4 R", "s1=5/8 | ~s1=5/8 s1=5/8 _/4 _/2"],
    // A second digit, and another string looked at and left again: still the note typed.
    ["~1 Shift+4 Delete", "r/8 | r/8 _/8 _/4 _/2"],
    ["↓ ↑ Shift+4 Delete", "r/8 | r/8 _/8 _/4 _/2"],
  ])("%s", (keys, left) => {
    const mine = over(keys);
    expect(mine.shown()).toBe(`r/2 r/4 r/8 ${left}`);
    expect(dangling(mine)).toEqual([]);
  });

  test("cut", () => {
    const mine = over("Shift+4");
    mine.session.cut();
    expect(mine.shown()).toBe("r/2 r/4 r/8 r/8 | r/8 _/8 _/4 _/2");
  });

  test.each([
    ["R", "s1=5/8 ~s1=5/2", ["endOfScore"]],
    ["Delete", "r/8 r/2", []],
  ])("stopped at the end of the score, %s", (keys, left, hints) => {
    const mine = member({ bars: 1 });
    mine.type(`N Shift+4 ; Shift+5 ; Shift+7 5 ${keys}`);
    expect(mine.shown()).toBe(`r/8 r/4 ${left}`);
    expect(mine.hints).toEqual(hints);
  });
});

describe("a note tied to another by T is not one with it, whatever length is chosen", () => {
  test.each<[Instrument, note: string, typed: string]>([
    ["pitched", "C5", "N 5 C T 6 Ctrl+Home"],
    ["fretted", "s1=5", "N Shift+5 5 T Shift+6 ←"],
  ])("on a %s part", (part, note, typed) => {
    const mine = member({ parts: [part] });
    mine.type(typed);
    const before = mine.shown();
    expect(before).toBe(`${note}/4 ~${note}/4 _/2 | `);
    mine.type("Delete");
    expect(mine.shown()).toBe(`r/4 ${note}/4 _/2 | `);
    mine.type("Ctrl+Z Shift+Q");
    expect(mine.shown()).toBe(`${note}/8. _/16 ${note}/4 _/2 | `);
    mine.type("Ctrl+Z");
    mine.session.moveTo(mine.at("0", { line: mine.session.cursor!.line }));
    mine.session.cut();
    expect(mine.shown()).toBe(`r/4 ${note}/4 _/2 | `);
  });
});

test("made shorter, a note typed over a barline leaves no tie on what was tied to its end", () => {
  const mine = member({ parts: ["pitched"], bars: 4 });
  mine.type("N 7 . C T Ctrl+Home Shift+Q");
  expect(dangling(mine)).toEqual([]);
  // Typed again where it was: what was tied to it still is, until it no longer goes so far.
  const again = member({ parts: ["pitched"], bars: 4 });
  again.type("N 7 . C T Ctrl+Home 7 . C");
  expect(again.shown()).toBe("C5/1 | ~C5/2 ~C5/2 | ~C5/1 | ");
  again.type("Shift+Q");
  expect(again.shown()).toBe("C5/1 | _/2 C5/2 | ~C5/1 | ");
  expect(dangling(again)).toEqual([]);
});

describe("a note the end of the score cut to what no one value lasts", () => {
  const cut = (keys: string) => {
    const mine = member({ parts: ["pitched"], bars: 1 });
    mine.type(`N 3 0 7 C ${keys}`);
    return mine;
  };
  const AS_TYPED = "r/16 C5/16 ~C5/8 ~C5/4 ~C5/2";
  test("is no shorter after Shift+W: it goes on as far as it did, and makes no step", () => {
    const mine = cut("Shift+W");
    expect(mine.shown()).toBe(AS_TYPED);
    expect(mine.mode()).toBe("input 1");
    mine.type("Shift+W");
    expect(mine.mode()).toBe("input 1");
    mine.type("Ctrl+Z");
    expect(mine.shown()).toBe("r/16 _/16 _/8 _/4 _/2");
  });
  test("is the next shorter value after Shift+Q", () => {
    const mine = cut("Shift+Q");
    expect(mine.shown()).toBe("r/16 C5/2. _/16 _/8");
    expect(mine.mode()).toBe("input 2.");
    expect(dangling(mine)).toEqual([]);
  });
});

test("a note of drums typed over a barline is one with what of it is tied on: repeated after it, changed and deleted whole", () => {
  const mine = member({ parts: ["percussion"], given: "r/2 r/4 r/8" });
  mine.session.moveTo(mine.at("7/8"));
  mine.type("N 5 B");
  expect(mine.shown()).toBe("r/2 r/4 r/8 snare/8 | ~snare/8 _/8 _/4 _/2");
  mine.type("R");
  expect(mine.shown()).toBe("r/2 r/4 r/8 snare/8 | ~snare/8 snare/4 _/8 _/2");
  mine.type("Ctrl+Z Shift+Q");
  expect(mine.shown()).toBe("r/2 r/4 r/8 snare/8 | ~snare/16 _/16 _/8 _/4 _/2");
  expect(mine.mode()).toBe("input 8.");
  mine.type("Shift+W Shift+W");
  expect(mine.shown()).toBe("r/2 r/4 r/8 snare/8 | ~snare/4 _/4 _/2");
  mine.type("Delete");
  expect(mine.shown()).toBe("r/2 r/4 r/8 r/8 | r/4 _/4 _/2");
});

test("a note the member tied to another by T is not one with it: only the one worked on changes", () => {
  const mine = member({ parts: ["pitched"] });
  mine.type("N 5 C T Shift+Q");
  expect(mine.shown()).toBe("C5/4 ~C5/8. _/16 _/2 | ");
});

test("stopped at the end of the score, a note of several beats is still the last: a letter is not typed over its end", () => {
  const mine = member({ parts: ["pitched"], bars: 1, given: "r/4 r/8" });
  mine.session.moveTo(mine.at("3/8"));
  mine.type("N 7 C");
  expect(mine.shown()).toBe("r/4 r/8 C5/8 ~C5/2");
  mine.type("5 D R T");
  expect(mine.shown()).toBe("r/4 r/8 C5/8 ~C5/2");
  expect(mine.hints).toEqual(["endOfScore", "endOfScore", "endOfScore"]);
  mine.type("Delete");
  expect(mine.shown()).toBe("r/4 r/8 r/8 r/2");
});

describe("in a pickup bar, whose last beat goes on into the next bar, no tie is left on what it was tied to", () => {
  test.each<[Instrument, given: string, tied: string, keys: string, left: string]>([
    ["pitched", "C5/4", "C5/2", "Delete", "r/4 | C5/2 _/2"],
    ["pitched", "C5/4", "C5/2", "0", "r/4 | C5/2 _/2"],
    ["pitched", "C5/4", "C5/2", "N 5 D", "D5/4 | C5/2 _/2"],
    ["pitched", "C5/4", "C5/2", "Ctrl+3", "C5/8t3 r/8t3 r/8t3 | C5/2 _/2"],
    ["pitched", "C5/4", "C5/2", "→ 5 D", "C5/4 D5/4 | C5/2 _/2"],
    ["fretted", "s1=5/4", "s1=5/2", "Delete", "r/4 | s1=5/2 _/2"],
  ])("%s, %s tied on to %s, %s", (part, given, tied, keys, left) => {
    const mine = member({ parts: [part], given: ({ write }) => (write(given), write(tied, { bar: 1 })) });
    mine.session.toggleAnacrusis();
    mine.type("T");
    expect(mine.shown()).toBe(`${given} | ~${tied} _/2`);
    mine.type(keys);
    expect(mine.shown()).toBe(left);
    expect(dangling(mine)).toEqual([]);
  });

  test("cut", () => {
    const mine = member({ parts: ["pitched"], given: ({ write }) => (write("C5/4"), write("C5/2", { bar: 1 })) });
    mine.session.toggleAnacrusis();
    mine.type("T");
    expect(mine.session.cut()).not.toBeNull();
    expect(mine.shown()).toBe("r/4 | C5/2 _/2");
  });
});

test("T in input mode writes nothing where time without notes is between the note and the cursor, in a second voice too", () => {
  const mine = member({ parts: ["pitched"], given: ({ write }) => (write("C5/4 D5/4 E5/4 F5/4"), write("C5/4 D5/4 E5/4 F5/4", { bar: 1 }), write("C4/1", { voice: "0:1" })) });
  mine.session.moveTo(mine.at("1/4", { bar: 1 }));
  mine.type("Ctrl+Alt+2 N 5 T");
  expect(mine.shown({ voice: "0:1" })).toBe("C4/1 | ");
  mine.session.moveTo(mine.at("0", { bar: 1, voice: "0:1" }));
  mine.type("T");
  expect(mine.shown({ voice: "0:1" })).toBe("C4/1 | ~C4/4 _/4 _/2");
});

test.each(["Shift+X T", "T Shift+X"])("a dead note cut into by a shorter one leaves no tie on the note after it (%s)", (keys) => {
  const mine = member({ given: "s1=2/2 s1=2/2" });
  mine.type(`${keys} N Shift+4 9`);
  expect(mine.shown()).toBe("s1=9/8 s1=2{dead}/8 r/4 s1=2/2 | ");
  expect(dangling(mine)).toEqual([]);
});

// A tie goes on from the bar before: what comes between the two, or takes the first away, takes the tie off too (docs/spec/commands.md, section 6).
describe("a command on whole bars leaves no tie that goes on from nothing", () => {
  const FOUR_FOUR = "C5/1";
  const tiedOver = (first: string, bars = 3) => {
    const mine = member({ parts: ["pitched"], bars, given: first });
    mine.session.moveTo(mine.at("0"));
    return mine;
  };
  const tiedBars = () => {
    const mine = tiedOver(FOUR_FOUR);
    mine.write("~C5/1", { bar: 1 });
    mine.write("~C5/2", { bar: 2 });
    expect(mine.shown()).toBe("C5/1 | ~C5/1 | ~C5/2 _/2");
    expect(dangling(mine)).toEqual([]);
    return mine;
  };

  test.each<[string, (mine: Member) => void, string]>([
    ["a bar put between them", (mine) => mine.session.insertBar("after"), "C5/1 |  | C5/1 | ~C5/2 _/2"],
    ["the bar it goes on from deleted", (mine) => mine.session.deleteBars(), "C5/1 | ~C5/2 _/2"],
    ["the bars before divided into longer ones, by themselves: a rest comes between", (mine) => (mine.type("Ctrl+Shift+→"), mine.session.setTimeSig({ numerator: 5, denominator: 4 })), "C5/1 ~C5/4 | ~C5/2 ~C5/4 _/4 _/4 | C5/2 _/2"],
  ])("%s", (_, change, left) => {
    const mine = tiedBars();
    const before = mine.json();
    change(mine);
    expect(mine.shown()).toBe(left);
    expect(dangling(mine)).toEqual([]);
    mine.type("Ctrl+Z");
    expect(mine.json()).toEqual(before);
  });

  test("a bar taken out of the middle of a tied note leaves one tied note", () => {
    const mine = tiedBars();
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    mine.session.deleteBars();
    expect(mine.shown()).toBe("C5/1 | ~C5/2 _/2");
    expect(dangling(mine)).toEqual([]);
  });

  test("a pickup bar made a full one", () => {
    const mine = tiedOver("C5/4", 2);
    mine.session.toggleAnacrusis();
    mine.write("~C5/2", { bar: 1 });
    expect(dangling(mine)).toEqual([]);
    mine.session.toggleAnacrusis();
    expect(mine.shown()).toBe("C5/4 _/4 _/2 | C5/2 _/2");
    expect(dangling(mine)).toEqual([]);
  });

  test("a bar put before a pickup bar, which is a full one then", () => {
    const mine = tiedOver("C5/4", 2);
    mine.session.toggleAnacrusis();
    mine.write("~C5/4", { bar: 1 });
    expect(dangling(mine)).toEqual([]);
    mine.type("Insert");
    expect(mine.shown()).toBe(" | C5/4 _/4 _/2 | C5/4 _/4 _/2");
    expect(dangling(mine)).toEqual([]);
  });

  test("a tie that dangled before stays as it is, flagged", () => {
    const mine = tiedOver("D5/1", 2);
    mine.write("~C5/1", { bar: 1 });
    mine.session.insertBar("after");
    expect(mine.shown()).toBe("D5/1 |  | ~C5/1");
  });
});

describe("pasted, a tie goes on from a note there, or is none", () => {
  const selectBar = (mine: Member, bar: number) => {
    mine.session.moveTo(mine.at("0", { bar }));
    mine.session.moveTo(mine.at("0", { bar }), { extend: true, bar: true });
    expect(mine.selected()).toBe(`bars ${bar} – ${bar}`);
  };
  test("a bar whose first note went on from the bar before it, cut and put at the start of the score", () => {
    const mine = member({ parts: ["pitched"], timeSig: { numerator: 3, denominator: 4 } });
    mine.type("N 7 C Esc");
    expect(mine.shown()).toBe("C5/2 ~C5/4 | ~C5/4 _/4 _/4");
    selectBar(mine, 1);
    const cut = mine.session.cut()!;
    mine.session.moveTo(mine.at("0"));
    mine.session.paste(cut);
    expect(mine.shown()).toBe("C5/4 _/4 _/4 | ");
    expect(dangling(mine)).toEqual([]);
  });

  test("put after a note it goes on from, it stays tied", () => {
    const mine = member({ parts: ["pitched"], bars: 3, given: ({ write }) => (write("C5/1"), write("~C5/1", { bar: 1 })) });
    selectBar(mine, 1);
    const copied = mine.session.copy()!;
    mine.session.moveTo(mine.at("0", { bar: 2 }));
    mine.session.paste(copied);
    expect(mine.shown()).toBe("C5/1 | ~C5/1 | ~C5/1");
  });

  test("dead notes tied to one another, the first of them over a barline: it is over at once, and the second is one of its own", () => {
    const mine = member({ bars: 3, given: "s1=5/4 ~s1=5/4" });
    mine.type("Shift+→ Shift+X");
    const copied = mine.session.copy()!;
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    mine.type("N Shift+6 ; Shift+5 ; Shift+4 ;");
    mine.session.paste(copied);
    expect(mine.shown()).toMatch(/ \| r\/2 r\/4 r\/8 s1=5\{dead\}\/8 \| r\/8 s1=5\{dead\}\/4 _\/8 _\/2$/);
    expect(dangling(mine)).toEqual([]);
  });
});
