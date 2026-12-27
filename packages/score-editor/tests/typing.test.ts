// Typing on a TAB (docs/spec/commands.md, 5.1; docs/spec/keymap.md, 4.1): frets on the cursor's
// string, two digits one fret within 600 ms, chords string by string, and what Delete takes off.
import { contentOf, partsOf, setFret, setTitle, writeBeat } from "@studio/score-model";
import { expect, test } from "vitest";
import * as Y from "yjs";

import { TWO_DIGIT_WINDOW } from "../src/index";
import { another, changesOf, member, undoEach } from "./support";

test("a digit in input mode makes a quarter with that fret on the cursor's string; the cursor stays until →", () => {
  const { type, shown, place } = member({ line: 6 });
  type("N 7");
  expect(shown()).toBe("s6=7/4 _/4 _/2 | ");
  expect(place()).toBe("0:0 @6");
  type("→ ↑ 9");
  expect(shown()).toBe("s6=7/4 s5=9/4 _/2 | ");
  expect(place()).toBe("0:1/4 @5");
});

test("a chord is typed string by string: a fret joins the beat there when that is as long as the duration chosen", () => {
  const { type, shown, session } = member({ line: 6 });
  type("N 3 ↑ 2 ↑ 0");
  expect(shown()).toMatch(/^\S+\/4 _\/4 _\/2 \| $/);
  expect(shown().split("/")[0]!.split("+").sort()).toEqual(["s4=0", "s5=2", "s6=3"]);
  undoEach(session, () => shown().split("/")[0]!.split("+").sort(), [["s5=2", "s6=3"], ["s6=3"], [" | "]]);
});

test("a fret of another length is written over the beat there", () => {
  const { type, shown } = member({ given: "s1=5+s2=6/2" });
  type("N Shift+5 ↓ ↓ 7");
  expect(shown()).toMatch(/^s3=7\/4 s1=5\+s2=6\/4 _\/2 \| $/);
});

test("on the string of a note its fret is changed, whatever is chosen for the next one and the rest of the beat staying", () => {
  const { type, shown } = member({ given: "s1=5+s2=6/4" });
  type("N 7");
  expect(shown()).toBe("s1=7+s2=6/4 _/4 _/2 | ");
});

test("two digits typed quickly are one fret; typed slowly, the second replaces the first", () => {
  const { type, press, shown } = member();
  type("N 1");
  press("2", { wait: TWO_DIGIT_WINDOW - 50 });
  expect(shown()).toBe("s1=12/4 _/4 _/2 | ");
  press("3", { wait: TWO_DIGIT_WINDOW + 50 });
  expect(shown()).toBe("s1=3/4 _/4 _/2 | ");
  // 9 then 9 would be fret 99: the second digit starts over instead.
  type("9 ~9");
  expect(shown()).toBe("s1=9/4 _/4 _/2 | ");
});

test("with the clock at 600 ms, 1 then 2 is fret 12 in one undo step; at 601 ms they are two entries, each its own step", () => {
  for (const wait of [0, TWO_DIGIT_WINDOW - 1, TWO_DIGIT_WINDOW]) {
    const quick = member();
    quick.type("N 1");
    quick.press("2", { wait });
    expect(quick.shown()).toBe("s1=12/4 _/4 _/2 | ");
    undoEach(quick.session, quick.shown, [" | "]);
  }
  const slow = member();
  slow.type("N 1");
  slow.press("2", { wait: TWO_DIGIT_WINDOW + 1 });
  expect(slow.shown()).toBe("s1=2/4 _/4 _/2 | ");
  undoEach(slow.session, slow.shown, ["s1=1/4 _/4 _/2 | ", " | "]);
});

test("in normal mode as well, on the note selected, and on every note of a selection: one step", () => {
  const one = member({ given: "s1=5/4 s1=7/4" });
  one.type("→ 1 ~5");
  expect(one.shown()).toBe("s1=5/4 s1=15/4 _/2 | ");
  undoEach(one.session, one.shown, ["s1=5/4 s1=7/4 _/2 | "]);
  const all = member({ given: "s1=5/4 s2=7+s3=8/4" });
  all.type("Shift+→ 1 ~5");
  expect(all.shown()).toBe("s1=15/4 s2=15+s3=15/4 _/2 | ");
  expect(all.selected()).toBe("0:0 – 0:1/4");
  undoEach(all.session, all.shown, ["s1=5/4 s2=7+s3=8/4 _/2 | "]);
});

test("a first digit that changed nothing leaves the second a step of its own, not one with the step before", () => {
  // A whole note goes to the end of the score, over a fret already that long.
  const { type, shown, session } = member({ bars: 1, given: "r/2" });
  type("→ N Shift+7 1");
  expect(shown()).toBe("r/2 s1=1/2");
  type("1 ~2");
  expect(shown()).toBe("r/2 s1=12/2");
  undoEach(session, shown, ["r/2 s1=1/2", "r/2 _/2"]);
});

test("4 then 5 is never 45: past the highest fret, the second digit is an entry of its own, and its own undo step", () => {
  const { type, shown, session } = member();
  type("N 4 ~5");
  expect(shown()).toBe("s1=5/4 _/4 _/2 | ");
  undoEach(session, shown, ["s1=4/4 _/4 _/2 | ", " | "]);
  // 3 then 6 is the highest fret there is; a third digit begins another.
  type("3 ~6");
  expect(shown()).toBe("s1=36/4 _/4 _/2 | ");
  type("1 ~2 ~3");
  expect(shown()).toBe("s1=3/4 _/4 _/2 | ");
});

test("a move, another string, a duration or a click between two digits ends the wait", () => {
  for (const between of ["→ ~←", "↓ ~↑", "Shift+5", "Esc ~N"]) {
    const { type, shown } = member();
    type(`N 1 ~${between} ~2`);
    expect(shown(), between).toBe("s1=2/4 _/4 _/2 | ");
  }
  const { type, session, shown } = member();
  type("N 1");
  session.moveTo(session.cursor);
  type("~2");
  expect(shown()).toBe("s1=2/4 _/4 _/2 | ");
});

test("a key that runs nothing does not", () => {
  const { type, press, shown } = member();
  type("N 1");
  // Ctrl on its own, then Ctrl+C: neither runs an action here.
  expect(press("ControlLeft", { wait: 100, ctrlKey: true })).toBe(false);
  expect(press("Ctrl+C", { wait: 100 })).toBe(false);
  expect(press("F5", { wait: 100 })).toBe(false);
  type("~2");
  expect(shown()).toBe("s1=12/4 _/4 _/2 | ");
});

test("a fret given at once, as the properties panel does, is that of the note there, and no digit joins it; where there is no note, nothing", () => {
  const { type, session, shown } = member({ given: "s1=5/4" });
  expect(session.run({ effect: "fret", fret: 12 })).toBe(true);
  expect(shown()).toBe("s1=12/4 _/4 _/2 | ");
  type("~3");
  expect(shown()).toBe("s1=3/4 _/4 _/2 | ");
  for (const fret of [-1, 37, 1.5, NaN]) expect(session.run({ effect: "fret", fret })).toBe(false);
  type("→");
  session.run({ effect: "fret", fret: 7 });
  expect(shown()).toBe("s1=3/4 _/4 _/2 | ");
});

test("in input mode too it leaves the chord and its rhythm, the length chosen and the fret typed last: a property is changed, nothing is typed", () => {
  const { type, session, shown, mode, at } = member({ given: "s2=7+s3=4/2" });
  type("N");
  session.run({ effect: "duration", value: 8 });
  session.moveTo(at("0", { line: 3 }));
  const chosen = mode();
  expect(session.run({ effect: "fret", fret: 5 })).toBe(true);
  expect(shown()).toBe("s2=7+s3=5/2 _/2 | ");
  expect(mode()).toBe(chosen);
  expect(session.noteOn(at("1/2", { line: 1 }))).not.toEqual({ fret: 5 });
});

test("over a selection a fret given at once is that of every note selected", () => {
  const { type, session, shown } = member({ given: "s1=5/4 s2=7/4 s3=8/2" });
  type("Shift+→");
  expect(session.run({ effect: "fret", fret: 2 })).toBe(true);
  expect(shown()).toBe("s1=2/4 s2=2/4 s3=8/2 | ");
});

test.each(["Delete", "Backspace"])("%s takes the note off the cursor's string; the last gone a rest as long stays, which goes as well; each is one undo step", (key) => {
  const { type, shown, place, session } = member({ given: "s5=3+s6=5/4 s5=7/4" });
  type(`Home Alt+↓ ${key}`);
  expect(shown()).toBe("s5=3/4 s5=7/4 _/2 | ");
  // On the note left, for Delete to go on with.
  expect(place()).toBe("0:0 @5");
  type(key);
  expect(shown()).toBe("r/4 s5=7/4 _/2 | ");
  type(key);
  expect(shown()).toBe("_/4 s5=7/4 _/2 | ");
  expect(place()).toBe("0:0 @5");
  // Nothing is written there any more: nothing to take off.
  type(key);
  undoEach(session, shown, ["r/4 s5=7/4 _/2 | ", "s5=3/4 s5=7/4 _/2 | ", "s5=3+s6=5/4 s5=7/4 _/2 | "]);
});

test("↑ and ↓ stop at the first and the last string in input mode, and at fret 0 and 36 in normal mode", () => {
  const { type, place, shown } = member({ given: "s1=35/4 s1=1/4" });
  type("N ↑");
  expect(place()).toBe("0:0 @1");
  type("↓ ↓ ↓ ↓ ↓ ↓ ↓");
  expect(place()).toBe("0:0 @6");
  type("Esc Home ↑ ↑ ↑ → ↓ ↓ ↓");
  expect(shown()).toBe("s1=36/4 s1=0/4 _/2 | ");
});

test("Ctrl+↑ and Ctrl+↓ go nowhere where the string has a note, the fret would be below 0, or there is no string: the member is told", () => {
  // String 2 is five semitones below string 1: fret 3 there would be -2 here.
  const { type, shown, hints } = member({ given: "s2=3/4 s1=5+s2=7/4 s6=2/4" });
  type("Ctrl+↑");
  type("→ Alt+↓ Ctrl+↑");
  type("→ Ctrl+↓");
  expect(shown()).toBe("s2=3/4 s1=5+s2=7/4 s6=2/4 _/4 | ");
  expect(hints).toEqual(["noString", "noString", "noString"]);
});

test("no key that moves the cursor makes a transaction, through empty, partly filled and full bars, in both modes", () => {
  for (const mode of ["", "N "]) {
    const { doc, type, place } = member({
      bars: 4,
      given: (score) => {
        score.write("s6=1/4 s6=2/4");
        score.write("s6=3/4 s6=4/4 s6=5/4 s6=6/4", { bar: 2 });
        score.write("s6=7/1", { bar: 3 });
      },
    });
    let transactions = 0;
    doc.on("afterTransaction", () => (transactions += 1));
    const places: string[] = [];
    if (mode) type("N");
    for (const [key, times] of [["→", 10], ["Alt+↓", 1], ["←", 10], ["Alt+↑", 1]] as const) {
      for (let i = 0; i < times; i++) {
        type(key);
        places.push(place()!.replace(/ @.*/, ""));
      }
    }
    expect(transactions).toBe(0);
    const there = ["0:1/4", "0:1/2", "1:0", "2:0", "2:1/4", "2:1/2", "2:3/4", "3:0"];
    expect(places.slice(0, 10)).toEqual([...there, "3:0", "3:0"]);
    expect(places.slice(11, 21)).toEqual([...there.slice(0, -1).reverse(), "0:0", "0:0", "0:0"]);
  }
});

test("a key that is not one of a TAB is left alone", () => {
  const { press, shown, session } = member();
  const before = session.cursor;
  for (const key of ["A", "F5", "Ctrl+C", "Shift+T", "=", "Numpad0"]) expect(press(key), key).toBe(false);
  expect(session.cursor).toBe(before);
  expect(shown()).toBe(" | ");
});

test("another member's change between the two digits does not split the fret's undo step; one of this member's own between them ends the wait", () => {
  const mine = member();
  const theirs = another(mine);
  mine.type("N 1");
  setFret(theirs.doc, theirs.at("0", { bar: 1, line: 6 }), 9);
  theirs.send();
  mine.type("~2");
  expect(mine.shown()).toMatch(/^s1=12\/4 _\/4 _\/2 \| s6=9\/1$/);
  mine.type("Ctrl+Z");
  expect(mine.shown()).toBe(" | s6=9/1");

  mine.type("1");
  setTitle(mine.doc, "改名");
  mine.type("~2");
  expect(mine.shown()).toMatch(/^s1=2\/4 /);
  mine.type("Ctrl+Z");
  expect(mine.shown()).toMatch(/^s1=1\/4 /);
  expect(mine.json().title).toBe("改名");
});

test("when another member writes a rest over the beat between the two digits, the second is an entry of its own", () => {
  const mine = member();
  mine.type("N 1");
  const theirs = another(mine);
  writeBeat(theirs.doc, theirs.at("0"), { value: 4 }, {});
  theirs.send();
  expect(mine.shown()).toBe("r/4 _/4 _/2 | ");
  mine.type("~2");
  expect(mine.shown()).toBe("s1=2/4 _/4 _/2 | ");
  mine.type("Ctrl+Z");
  expect(mine.shown()).toBe("r/4 _/4 _/2 | ");
});

test("when another member changes the same note between the two digits, the fret is still 12 in one step, and undo leaves their fret", () => {
  const mine = member({ given: "s1=5/4" });
  mine.type("1");
  const theirs = another(mine);
  setFret(theirs.doc, theirs.at("0"), 7);
  theirs.send();
  expect(mine.shown()).toBe("s1=7/4 _/4 _/2 | ");
  mine.type("~2");
  expect(mine.shown()).toBe("s1=12/4 _/4 _/2 | ");
  mine.type("Ctrl+Z");
  expect(mine.shown()).toBe("s1=7/4 _/4 _/2 | ");
  expect(mine.session.canUndo).toBe(false);
});

test("a fret typed on a note another member left nested too deep writes the note without what is too deep, for both (#102)", () => {
  const { doc, type, shown, partIds, barIds, session } = member({ given: "s1=5/4" });
  const notesIn = (from: Y.Doc) => contentOf(partsOf(from).get(partIds[0]!)!).get(barIds[0]!)!.get("0:0")!.get("0")!.get("notes") as Y.Map<unknown>;
  // 64 levels in all: a value may nest so deep. One more and the note is not one.
  const kept = `${'{"in":'.repeat(63)}1${"}".repeat(63)}`;
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  notesIn(other).set("s1", JSON.parse(`{"fret":5,"kept":${kept},"dropped":{"in":${kept}}}`));
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
  expect(shown()).toBe("r/4 _/4 _/2 | ");
  type("N 7");
  expect(session.cursor).toMatchObject({ at: "0", line: 1 });
  expect(shown()).toMatch(/^s1=7/);
  expect(JSON.stringify(notesIn(doc).get("s1"))).toBe(`{"fret":7,"kept":${kept}}`);
});

test("each key that changes the score makes one transaction that does, a second digit too", () => {
  const { doc, type } = member({ given: "s1=5/4 s1=7/4" });
  const changes = changesOf(doc);
  for (const [index, key] of ["N", "1", "~2", "→", "Shift+4", "3", "T", "R", "Shift+H", ";", "←", "Delete", "Esc", "Ctrl+Z"].entries()) {
    const before = changes.count;
    type(key);
    expect(changes.count - before, `${key} (${index})`).toBe(["N", "→", "←", "Shift+4", "Esc"].includes(key) ? 0 : 1);
  }
});

test("a fret over a selection that starts in the middle of tied notes is that of all of them", () => {
  const mine = member({ given: "s1=5/4 ~s1=5/4 s1=5/4 s1=7/4" });
  const before = mine.json();
  for (const change of [() => mine.type("9"), () => void mine.session.run({ effect: "fret", fret: 9 })]) {
    mine.session.moveTo(mine.at("1/4"));
    mine.type("Shift+→");
    change();
    expect(mine.shown()).toBe("s1=9/4 ~s1=9/4 s1=9/4 s1=7/4 | ");
    mine.type("Ctrl+Z");
    expect(mine.json()).toEqual(before);
  }
});

test("the fret of the properties panel goes on a dead note without one, selected by itself; among others it is left without", () => {
  const mine = member();
  mine.type("N Shift+7 Shift+X Esc Home Shift+End");
  expect(mine.shown()).toBe("s1{dead}/1 | ");
  expect(mine.session.run({ effect: "fret", fret: 5 })).toBe(true);
  expect(mine.shown()).toBe("s1=5{dead}/1 | ");
  expect(mine.selected()).toBe("0:0 – 0:0");
  mine.type("Ctrl+Z");
  expect(mine.shown()).toBe("s1{dead}/1 | ");

  const two = member();
  two.type("N Shift+6 Shift+X → 7 Esc Home Shift+End");
  two.session.run({ effect: "fret", fret: 5 });
  expect(two.shown()).toBe("s1{dead}/2 s1=5/2 | ");
});

test("the page is told when the note an action works on is another one now, though the cursor stays", () => {
  const mine = member({ parts: ["pitched"], given: "C5+E5/4" });
  const theirs = another(mine);
  let told = mine.session.target;
  mine.session.onPresence(() => (told = mine.session.target));
  mine.type("Home N");
  expect(told).toEqual(mine.session.target);
  const before = told!.line;
  mine.type("Delete");
  expect(mine.shown()).toMatch(/^(C5|E5)\/4 /);
  expect(mine.session.target!.line).not.toBe(before);
  expect(told).toEqual(mine.session.target);

  theirs.sync();
  theirs.type("Home Ctrl+↑");
  theirs.sync();
  expect(mine.shown()).toMatch(/^(C6|E6)\/4 /);
  expect(told).toEqual(mine.session.target);
});
