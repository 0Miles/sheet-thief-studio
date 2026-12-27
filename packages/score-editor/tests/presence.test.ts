// The session on a plain Y.Doc, with other members' changes arriving as updates, as a provider
// would hand them over: the local presence, where the cursor and the beat just written are after
// their changes, and undo of only this member's commands.
import { deleteAt, deleteBarsAt, flagsOf, setFret, writeBeat } from "@studio/score-model";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import { createEditorSession, type LocalPresence } from "../src/index";
import { another, member, scoreOf, shownIn } from "./support";

const staff = (given?: string) => member({ parts: ["pitched"], ...(given !== undefined && { given }) });

describe("the local presence", () => {
  test("is the cursor and the selection, told each time either changes, and not when neither does", () => {
    const { session, type } = member({ given: "s1=5/4 s2=7/4" });
    const told: LocalPresence[] = [];
    session.onPresence((presence) => told.push(presence));
    // A fret changed where the cursor is, and back to the first place while on it: nothing moves.
    type("6 Home");
    expect(told).toEqual([]);
    type("→");
    expect(told).toHaveLength(1);
    expect(told.at(-1)).toEqual({ cursor: session.cursor, selection: null });
    type("Shift+←");
    expect(told).toHaveLength(2);
    expect(session.presence()).toEqual({ cursor: session.cursor, selection: session.selection });
    expect(told.at(-1)).toEqual(session.presence());
    session.moveTo(null);
    expect(told.at(-1)).toEqual({ cursor: null, selection: null });
  });

  test("is told once for a key, where the cursor ends, not where it passes during the change", () => {
    const { session, type } = staff();
    type("N");
    const told: (string | undefined)[] = [];
    session.onPresence(({ cursor }) => told.push(cursor?.at));
    type("C Shift+E D");
    // C5 leaves the cursor after it; E is added there, on another line; then after the D.
    expect(told).toEqual(["1/4", "1/4", "1/2"]);
  });

  test("is told no more once the one listening left, or the session ended", () => {
    const mine = member({ given: "s1=5/4 s2=7/4" });
    let told = 0;
    const leave = mine.session.onPresence(() => (told += 1));
    mine.type("→");
    leave();
    mine.type("←");
    expect(told).toBe(1);
    mine.session.onPresence(() => (told += 1));
    mine.type("→");
    mine.session.destroy();
    const before = mine.session.cursor;
    const theirs = another(mine);
    deleteBarsAt(theirs.doc, theirs.at("0"), null);
    theirs.send();
    expect(told).toBe(2);
    expect(mine.session.cursor).toBe(before);
  });
});

describe("another member's change", () => {
  test("merges in with no provider, and undo takes back only this member's", () => {
    const mine = member({ line: 6 });
    mine.type("5");
    const theirs = another(mine);
    writeBeat(theirs.doc, theirs.at("0", { bar: 1 }), { value: 8 }, { s1: { fret: 3 } });
    theirs.send();
    mine.type("7");
    expect(mine.shown()).toBe("s6=7/4 _/4 _/2 | s1=3/8 _/8 _/4 _/2");
    mine.type("Ctrl+Z Ctrl+Z");
    expect(mine.shown()).toBe(" | s1=3/8 _/8 _/4 _/2");
    expect(mine.session.canUndo).toBe(false);
    mine.type("Ctrl+Y");
    expect(mine.shown()).toBe("s6=5/4 _/4 _/2 | s1=3/8 _/8 _/4 _/2");
  });

  test("that takes the notes under the cursor leaves it at that time, on what is there now", () => {
    const mine = member({ given: "s1=1/4 s1=2/4 s1=3/4 s1=4/4" });
    mine.type("→ →");
    const told: LocalPresence[] = [];
    mine.session.onPresence((presence) => told.push(presence));
    const theirs = another(mine);
    // Its note deleted: a rest is there, at the same time.
    deleteAt(theirs.doc, theirs.at("1/2"));
    theirs.send();
    expect(mine.place()).toBe("0:1/2 @1");
    expect(told).toEqual([]);
    // A half over it: the cursor is on the beat that holds its time.
    writeBeat(theirs.doc, theirs.at("1/4"), { value: 2 }, { s2: { fret: 9 } });
    theirs.send();
    expect(mine.place()).toMatch(/^0:1\/4 /);
    expect(told).toHaveLength(1);
    expect(mine.mode()).toBe("normal 2");
  });

  test("that moves or deletes the note selected leaves the cursor on the nearest note of its beat, for the next key to work on; not in input mode", () => {
    for (const [change, after, raised] of [
      ["↑ ↑ ↑", "D#5+G5", "E5+G5"],
      ["Delete", "G5", "G#5"],
      // A rest first, then other notes.
      ["Delete Delete C", "C6", "C#6"],
    ] as const) {
      const mine = staff("C5+G5/4");
      mine.session.moveTo(mine.at("0", { line: 3 }));
      const told: LocalPresence[] = [];
      mine.session.onPresence((presence) => told.push(presence));
      const theirs = another(mine, { cursor: mine.at("0", { line: 3 }) });
      for (const key of change.split(" ")) {
        theirs.type(key);
        theirs.send();
      }
      const notes = () => mine.shown().split("/")[0]!.split("+").sort();
      expect(notes()).toEqual(after.split("+"));
      expect(told.at(-1)).toEqual(mine.session.presence());
      mine.type("↑");
      expect(notes()).toEqual(raised.split("+"));
    }
    const typing = staff("C5/4");
    typing.type("N");
    const place = typing.place();
    const theirs = another(typing);
    theirs.type("Ctrl+↑");
    theirs.send();
    expect(typing.place()).toBe(place);
  });

  test("leaves the cursor on a string this member chose for a note, where there is none", () => {
    const mine = member({ given: "s1=5/4" });
    mine.session.moveTo(mine.at("0", { line: 4 }));
    const theirs = another(mine);
    theirs.type("7");
    theirs.send();
    expect(mine.place()).toBe("0:0 @4");
    mine.session.moveTo(mine.at("1/4", { line: 6 }));
    theirs.type("→ 3");
    theirs.send();
    expect(mine.place()).toBe("0:1/4 @6");
    mine.type("9");
    expect(mine.shown().split(" ")[1]!.split("/")[0]!.split("+").sort()).toEqual(["s1=3", "s6=9"]);
  });

  test("before the cursor, in its bar or by a bar inserted, leaves it where it is", () => {
    const mine = staff("C5/4 D5/4 E5/4");
    mine.type("N → →");
    const theirs = another(mine);
    theirs.session.insertBar("before");
    writeBeat(theirs.doc, theirs.at("0"), { value: 8 }, { n60: { spell: "C" } });
    theirs.send();
    expect(mine.place()).toMatch(/^1:1\/2 /);
    mine.type("G");
    expect(mine.shown()).toBe(" | C4/8 C5/8 D5/4 G5/4 _/4 | ");
  });

  test("on the beat just written: Shift and a letter adds to it while its note is there, and writes at the cursor once it is not", () => {
    const mine = staff();
    mine.type("N C");
    const theirs = another(mine);
    theirs.type("Shift+E");
    theirs.send();
    mine.type("Shift+G");
    expect(mine.shown().split("/")[0]!.split("+").sort()).toEqual(["C5", "E5", "G5"]);

    const other = staff();
    other.type("N C");
    const eraser = another(other);
    writeBeat(eraser.doc, eraser.at("0"), { value: 4 }, {});
    eraser.send();
    other.type("Shift+G");
    expect(other.shown()).toMatch(/^r\/4 G\d\/4 _\/2 \| $/);
  });

  test("in the bar this member types in at once: both have the same score, every note of it, the bar flagged where they overlap; a note written over it makes it right again", () => {
    const mine = staff();
    const theirs = another(mine);
    mine.type("N 6 G");
    theirs.type("N 4");
    for (const position of ["1/4", "3/8"]) expect(theirs.session.placeNote(theirs.at(position, { line: 4 }))).toBe(true);
    theirs.sync();
    expect(theirs.json()).toEqual(mine.json());
    // A half from the start of the bar, and two eighths in it (docs/adr/0007).
    expect(mine.shown()).toBe("G4/2 B4/8 B4/8 _/2 | ");
    const flags = () => flagsOf(mine.json()).map(({ kind }) => kind);
    expect(flags()).toEqual(["overfull"]);
    mine.type("Home 7 C");
    expect(mine.shown()).toBe("C5/1 | ");
    expect(flags()).toEqual([]);
  });
});

test("two sessions on one document, one typing on each staff of it: each keeps its own cursor, mode, and what it told", () => {
  const score = scoreOf({ parts: ["pitched", "fretted"] });
  const one = member({ score });
  const two = member({ score, cursor: score.at("0", { part: 1 }) });
  one.type("N 4 C D");
  two.type("5");
  one.type("E");
  expect(one.shown()).toBe("C5/8 D5/8 E5/8 _/8 _/2 | ");
  expect(two.shown({ part: 1 })).toBe("s1=5/4 _/4 _/2 | ");
  expect(one.mode()).toBe("input 8");
  expect(two.mode()).toBe("input 4");
  // The bar gone, both cursors settle at the start of the score (docs/spec/commands.md, section 2).
  one.type("Ctrl+Delete");
  expect(one.place()).toMatch(/^0:0 /);
  expect(two.place()).toBe("0:0 @4");
});

test("a session started on a place that has not arrived yet settles there once it does", () => {
  const { doc, at, write } = scoreOf({ bars: 1 });
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  const session = createEditorSession(other, { platform: "other", cursor: at("1/2") });
  write("s1=1/4 s1=2/4 s1=3/4 s1=4/4");
  setFret(doc, at("1/2", { line: 3 }), 7);
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc, Y.encodeStateVector(other)));
  expect(session.cursor).toMatchObject({ at: "1/2", line: 1 });
  expect(session.press({ code: "Digit9" })).toBe(true);
  expect(shownIn(other)).toBe("s1=1/4 s1=2/4 s1=9+s3=7/4 s1=4/4");
});
