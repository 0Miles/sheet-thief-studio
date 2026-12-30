// Undo of members who write in one score (docs/spec/commands.md, section 8): whoever undoes takes
// back what is theirs. What two wrote at the same moment goes back to what it was before both, and
// what another wrote later on a beat one typed, or in a bar or a part one put in the score, stays.
import { contentOf, docToJson, fillMissingContent, flagsOf, partsOf, readScore } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { EditorSession } from "../src/index";
import { another, type Member, member, type MemberOptions, shownIn } from "./support";

/** Two members of one score, the first of whom wins where both write the same at once, or the second. */
function two(options: MemberOptions, firstWins: boolean) {
  const mine = member(options);
  const theirs = another(mine);
  mine.doc.clientID = firstWins ? 2 : 1;
  theirs.doc.clientID = firstWins ? 1 : 2;
  return { mine, theirs, winner: firstWins ? mine : theirs, loser: firstWins ? theirs : mine };
}

/** Both have the same score, and nothing in it is left out. */
function whole(mine: Member, theirs: Member): void {
  expect(docToJson(theirs.doc)).toEqual(docToJson(mine.doc));
  expect(readScore(mine.doc).invalid).toEqual([]);
}

const run = (action: Parameters<EditorSession["run"]>[0]) => (each: Member) => void each.session.run(action);

describe.each([true, false])("what two members change at the same moment, the first of them winning: %s", (firstWins) => {
  test.each<[string, MemberOptions, (each: Member) => void, (each: Member) => void]>([
    ["the length of a beat", { given: "s1=5/4" }, run({ effect: "duration", value: 8 }), run({ effect: "duration", value: 2 })],
    ["the fret on a string", { given: "s1=5/4" }, (each) => each.type("7"), (each) => each.type("9")],
    ["the title", {}, (each) => each.session.setTitle("甲"), (each) => each.session.setTitle("乙")],
    ["the tuning of a part", { given: "s1=5/4" }, (each) => each.session.setTuning(each.partIds[0]!, [62, 57, 53, 48, 43, 38]), (each) => each.session.setTuning(each.partIds[0]!, [64, 59, 55, 50, 45, 38])],
  ])("%s is as it was before them once the one who won undoes it, and as it won once they redo it", (_, options, one, other) => {
    const { mine, theirs, winner, loser } = two(options, firstWins);
    const before = mine.json();
    one(mine);
    other(theirs);
    theirs.sync();
    const merged = mine.json();
    whole(mine, theirs);
    winner.type("Ctrl+Z");
    theirs.sync();
    expect(mine.json()).toEqual(before);
    whole(mine, theirs);
    winner.type("Ctrl+Y");
    theirs.sync();
    expect(mine.json()).toEqual(merged);
    winner.type("Ctrl+Z");
    theirs.sync();
    loser.type("Ctrl+Z");
    theirs.sync();
    expect(mine.json()).toEqual(before);
    whole(mine, theirs);
  });

  test("notes typed over one beat: the beat stays one, and what the other typed on it, until they undo that too", () => {
    const { mine, theirs, winner, loser } = two({ parts: ["pitched"], given: "C5/4" }, firstWins);
    const before = mine.json();
    mine.type("N 4 E");
    theirs.type("N 6 G");
    theirs.sync();
    winner.type("Ctrl+Z");
    theirs.sync();
    // The eighth typed left the rest of the C after it, which the one the other brings back ends at.
    expect(mine.shown()).toBe(firstWins ? "G4+C5/4 _/4 _/2 | " : "C5+E5/8 C5/8 _/4 _/2 | ");
    whole(mine, theirs);
    loser.type("Ctrl+Z");
    theirs.sync();
    expect(mine.json()).toEqual(before);
    whole(mine, theirs);
  });

  test("a version both restored: the score is the one before it once the one who won undoes that", () => {
    const { mine, theirs, winner } = two({ given: "s1=5/4 s1=7/4" }, firstWins);
    const version = mine.json();
    mine.type("9");
    theirs.receive();
    const before = mine.json();
    for (const each of [mine, theirs]) each.session.replaceScore(version);
    theirs.sync();
    expect(mine.json()).toEqual(version);
    winner.type("Ctrl+Z");
    theirs.sync();
    expect(mine.json()).toEqual(before);
    whole(mine, theirs);
  });

  test("the one who lost taking theirs back leaves what won", () => {
    const { mine, theirs, winner, loser } = two({ given: "s1=5/4" }, firstWins);
    winner.type("9");
    loser.type("7");
    theirs.sync();
    expect(mine.shown()).toBe("s1=9/4 _/4 _/2 | ");
    loser.type("Ctrl+Z");
    theirs.sync();
    expect(mine.shown()).toBe("s1=9/4 _/4 _/2 | ");
  });

  test("steps before the one both made are undone after it", () => {
    const { mine, theirs, winner } = two({ given: "s1=5/4" }, firstWins);
    winner.type("6");
    theirs.sync();
    mine.type("7");
    theirs.type("9");
    theirs.sync();
    winner.type("Ctrl+Z");
    theirs.sync();
    expect(mine.shown()).toBe("s1=6/4 _/4 _/2 | ");
    winner.type("Ctrl+Z");
    theirs.sync();
    expect(mine.shown()).toBe("s1=5/4 _/4 _/2 | ");
    whole(mine, theirs);
  });
});

describe("what another member wrote since on a beat this one typed stays when that is undone", () => {
  test.each<[string, MemberOptions, string, (theirs: Member) => void, added: string, left: string]>([
    ["a note on another string", {}, "N 5", (theirs) => (theirs.session.moveTo(theirs.at("0", { line: 2 })), theirs.type("7")), "s1=5+s2=7/4 _/4 _/2 | ", "s2=7/4 _/4 _/2 | "],
    ["another fret on the same string", {}, "N 5", (theirs) => theirs.type("9"), "s1=9/4 _/4 _/2 | ", "s1=9/4 _/4 _/2 | "],
    ["a note added to a chord", { parts: ["pitched"] }, "N C Shift+E", (theirs) => theirs.type("Shift+G"), "C5+E5+G5/4 _/4 _/2 | ", "C5+G5/4 _/4 _/2 | "],
    ["a mark on it, which a rest keeps", {}, "N 5", (theirs) => void theirs.session.run({ effect: "dynamic", dynamic: "ff" }), "s1=5/4{dynamic=ff} _/4 _/2 | ", "r/4{dynamic=ff} _/4 _/2 | "],
  ])("%s", (_, options, typed, write, added, left) => {
    const mine = member(options);
    const theirs = another(mine);
    mine.type(typed);
    theirs.receive();
    write(theirs);
    theirs.sync();
    expect(mine.shown()).toBe(added);
    mine.type("Ctrl+Z");
    theirs.sync();
    expect(mine.shown()).toBe(left);
    whole(mine, theirs);
  });

  test("and the note undone comes back beside it with redo", () => {
    const mine = member();
    const theirs = another(mine);
    mine.type("N 5");
    theirs.receive();
    theirs.session.moveTo(theirs.at("0", { line: 2 }));
    theirs.type("7");
    theirs.sync();
    mine.type("Ctrl+Z Ctrl+Y");
    theirs.sync();
    expect(mine.shown()).toBe("s1=5+s2=7/4 _/4 _/2 | ");
    whole(mine, theirs);
  });

  test("what only goes with the notes does not hold the beat: a length, a slur", () => {
    const mine = member();
    const theirs = another(mine);
    mine.type("N 5");
    theirs.receive();
    theirs.session.run({ effect: "duration", value: 2 });
    theirs.session.run({ effect: "slur" });
    theirs.sync();
    mine.type("Ctrl+Z");
    theirs.sync();
    expect(shownIn(mine.doc)).toBe(" | ");
    whole(mine, theirs);
  });

  test("a value another wrote over this one's later, and this one over that again, is theirs after both steps are undone", () => {
    const mine = member({ given: "s1=5/4" });
    const theirs = another(mine);
    mine.type("7");
    theirs.receive();
    theirs.type("9");
    theirs.sync();
    mine.type("1 1 Ctrl+Z Ctrl+Z");
    expect(mine.shown()).toBe("s1=9/4 _/4 _/2 | ");
    mine.type("Ctrl+Z");
    expect(mine.shown()).toBe("s1=9/4 _/4 _/2 | ");
  });
});

/** Two members who always see what the other did before they do something themselves. */
function inTurns(options: MemberOptions) {
  const mine = member(options);
  const theirs = another(mine);
  const turn = (each: Member, act: string | (() => void)): void => {
    if (typeof act === "string") each.type(act);
    else act();
    theirs.sync();
  };
  return { mine, theirs, turn };
}

const overfull = ({ doc }: Member) => flagsOf(readScore(doc).score).filter(({ kind }) => kind === "overfull");

test.each<[string, string, string, (theirs: Member) => void]>([
  ["the bar they are in deleted", "Ctrl+Delete Ctrl+Z", "Shift+G Ctrl+Z Shift+A", (theirs) => theirs.session.deleteBars()],
  ["the beat they are on written over", "← 6 Ctrl+Z", "Shift+G Ctrl+Z Shift+A", (theirs) => theirs.type("N 6 B")],
])("steps on something brought back, then taken away by another member (%s), are passed over, and those before them undone", (_, broughtBack, more, takeAway) => {
  const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/4" });
  turn(mine, () => mine.session.setTitle("first"));
  mine.session.moveTo(mine.at("1/4"));
  turn(mine, "N 4 E Esc");
  turn(mine, broughtBack);
  mine.session.moveTo(mine.at("1/4"));
  turn(mine, more);
  turn(theirs, () => takeAway(theirs));
  const left = mine.shown();
  for (let step = 0; mine.session.canUndo; step++) {
    expect(step).toBeLessThan(5);
    turn(mine, "Ctrl+Z");
  }
  expect(mine.json().title).toBe("Demo");
  expect(mine.shown()).toBe(left);
  whole(mine, theirs);
});

describe("what another member wrote since on beats a step put in the place of others stays, when it is undone and when it is done again", () => {
  const solo = (theirs: Member) => void theirs.session.setText(theirs.session.cursor!, "solo");
  test.each<[string, (mine: Member) => void, at: string, (theirs: Member) => void, added: string, left: string]>([
    ["pasted, a note added", (mine) => pasteFirstBar(mine), "1/2", (theirs) => theirs.type("Shift+G"), "C5/4 D5/4 E5+G5/4 F5/4", "G5/4 A5/4 G5/4 C6/4"],
    ["pasted, a text written", (mine) => pasteFirstBar(mine), "1/2", solo, "C5/4 D5/4 E5/4{text=solo} F5/4", "G5/4 A5/4 r/4{text=solo} C6/4"],
    ["Q, a note added", (mine) => mine.type("Ctrl+Shift+→ Q"), "1/4", (theirs) => theirs.type("Shift+C"), "G5/8 A5/8 B5+C6/8 C6/8 _/2", "G5/4 C6/8 _/8 B5/4 C6/4"],
    ["W, a text written", (mine) => mine.type("Shift+→ W"), "1/2", solo, "G5/2 A5/2{text=solo}", "G5/4 A5/4 r/2{text=solo}"],
    ["a triplet, a note put on one of its rests", (mine) => mine.type("Ctrl+3"), "1/12", (theirs) => theirs.type("N C"), "G5/8t3 C6/8t3 r/8t3 A5/4 B5/4 C6/4", "G5/8t3 C6/8t3 _/8t3 A5/4 B5/4 C6/4"],
  ])("%s", (_, act, at, write, added, left) => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: ({ write: give }) => (give("C5/4 D5/4 E5/4 F5/4"), give("G5/4 A5/4 B5/4 C6/4", { bar: 1 })) });
    const second = (each: Member) => each.shown().split(" | ")[1];
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    turn(mine, () => act(mine));
    theirs.session.moveTo(theirs.at(at, { bar: 1 }));
    turn(theirs, () => write(theirs));
    expect(second(mine)).toBe(added);
    turn(mine, "Ctrl+Z");
    expect(second(mine)).toBe(left);
    turn(mine, "Ctrl+Y");
    expect(second(mine)).toBe(added);
    turn(mine, "Ctrl+Z");
    turn(theirs, "Ctrl+Z");
    // What they put on it was theirs, and is gone with their own undo.
    expect(second(mine)).not.toMatch(/solo/);
    expect(overfull(mine)).toEqual([]);
    whole(mine, theirs);
  });

  const pasteFirstBar = (mine: Member): void => {
    const start = mine.session.cursor!;
    mine.session.moveTo(mine.at("0"));
    mine.type("Shift+End");
    const copied = mine.session.copy()!;
    mine.session.moveTo(start);
    mine.session.paste(copied);
  };

  test("the notes that were on the beat before the step stay too, when they add one since", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/8" });
    turn(theirs, "Shift+E");
    // The bar pasted over itself: its beats are written anew, though they read the same.
    mine.type("Ctrl+A");
    const copied = mine.session.copy()!;
    turn(mine, () => mine.session.paste(copied));
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, "Shift+G");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5+E5+G5/8 _/8 _/4 _/2 | ");
    whole(mine, theirs);
  });

  test("a longer note done again over a beat they changed since: theirs stays, and the note goes up to it", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/4 D5/4 E5/2" });
    turn(mine, "6");
    expect(mine.shown()).toBe("C5/2 E5/2 | ");
    turn(mine, "Ctrl+Z");
    theirs.session.moveTo(theirs.at("1/4"));
    turn(theirs, "Shift+F");
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("C5/4 F5/4 E5/2 | ");
    whole(mine, theirs);
  });
});

test.each([
  ["written over", (mine: Member) => (mine.session.moveTo(mine.at("0")), mine.type("6 Ctrl+Z"))],
  ["in a bar deleted", (mine: Member) => mine.type("Ctrl+Delete Ctrl+Z")],
])("a note taken off a beat that was %s and brought back since does not come back over what another member wrote on its string", (_, bringBack) => {
  const { mine, theirs, turn } = inTurns({ given: "s1=1/4 s1=5+s2=3/4" });
  mine.session.moveTo(mine.at("1/4"));
  turn(mine, "Delete");
  turn(mine, () => bringBack(mine));
  theirs.session.moveTo(theirs.at("1/4", { line: 1 }));
  turn(theirs, "9");
  expect(mine.shown()).toBe("s1=1/4 s1=9+s2=3/4 _/2 | ");
  turn(mine, "Ctrl+Z");
  expect(mine.shown()).toBe("s1=1/4 s1=9+s2=3/4 _/2 | ");
  whole(mine, theirs);
});

describe("what an undo brings back gives way to what others wrote since: the bar stays just full", () => {
  test("a note cut short by one another member added to goes up to that beat again, no further", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"] });
    turn(mine, "N 6 C 5");
    turn(mine, () => void mine.session.placeNote(mine.at("1/4", { line: 3 })));
    expect(mine.shown()).toBe("C5/4 C5/4 _/2 | ");
    theirs.session.moveTo(theirs.at("1/4"));
    turn(theirs, "Shift+G");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/4 G5/4 _/2 | ");
    whole(mine, theirs);
    turn(theirs, "Ctrl+Z");
    expect(overfull(mine)).toEqual([]);
  });

  test("a beat does not come back under a longer one another member made", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/4 E5/8 D5/8 F5/2" });
    turn(mine, ".");
    expect(mine.shown()).toBe("C5/4. D5/8 F5/2 | ");
    turn(theirs, "7");
    expect(mine.shown()).toBe("C5/1 | ");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/1 | ");
    turn(theirs, "Ctrl+Z");
    expect(overfull(mine)).toEqual([]);
    whole(mine, theirs);
  });

  test("beats that overlapped before the step overlap again: it is taken back whole", () => {
    const { mine, theirs } = two({ parts: ["pitched"] }, true);
    mine.type("N 7 C");
    theirs.session.moveTo(theirs.at("0"));
    theirs.session.run({ effect: "input" });
    theirs.session.placeNote(theirs.at("1/2"));
    theirs.sync();
    const before = mine.json();
    expect(overfull(mine)).toHaveLength(1);
    mine.session.moveTo(mine.at("0"));
    mine.type("Esc 4 Ctrl+Z");
    expect(mine.json()).toEqual(before);
  });
});

describe("a note another made shorter, over a longer one", () => {
  test.each([["Home 3", "G5/1", "G5/1"], ["Home N 3 C Esc", "G5/16 C6/16 G5/8 ~G5/4 ~G5/2", "G5/8 G5/8 ~G5/4 ~G5/2"]])("by %s, and undone: the longer one sounds in all the time nobody wrote in, and once both are undone", (keys, undone, bothUndone) => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], bars: 1, given: "G5/1" });
    turn(mine, "N 4 C Esc");
    expect(mine.shown()).toBe("C6/8 G5/8 ~G5/4 ~G5/2");
    turn(theirs, keys);
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(undone);
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe(bothUndone);
    whole(mine, theirs);
  });
});

test.each(["N 6 C Esc", "N 5 C D E Esc"])("the same notes (%s) typed again by another over a version, and that all undone: they are those of who typed them first again, to undo", (keys) => {
  const { mine, theirs, turn } = inTurns({ parts: ["pitched"], bars: 1, given: "G5/1" });
  const version = mine.json();
  turn(mine, keys);
  const typed = mine.json();
  turn(theirs, () => void theirs.session.replaceScore(version));
  turn(theirs, `Home ${keys}`);
  expect(mine.json()).toEqual(typed);
  undoAll(theirs, turn);
  expect(mine.json()).toEqual(typed);
  undoAll(mine, turn);
  expect(mine.json()).toEqual(version);
});

const danglingTies = ({ doc }: Member) => flagsOf(readScore(doc).score).filter(({ kind }) => kind === "danglingTie");

/** Undo all there is to undo of a member, each seeing it at once. */
function undoAll(each: Member, turn: (each: Member, act: string) => void): void {
  for (let step = 0; each.session.canUndo; step++) {
    expect(step).toBeLessThan(20);
    turn(each, "Ctrl+Z");
  }
}

describe("a note an undo brought back up to what another member wrote since is still that of the steps before", () => {
  test.each<[string, given: string, mine: string, where: string, theirs: string, undone: string[]]>([
    ["typed, then made shorter", "", "N 7 C Esc 3", "5/16", "N 3", ["C5/4 ~C5/16 C5/16 _/8 _/2 | ", "_/4 _/16 C5/16 _/8 _/2 | "]],
    ["made longer, then shorter", "C5/16", "7 3", "5/16", "N 3", ["C5/4 ~C5/16 C5/16 _/8 _/2 | ", "C5/16 _/16 _/8 _/16 C5/16 _/8 _/2 | "]],
    // Brought back, it would last no longer than it does: the step before is undone at once.
    ["made longer, then half as long", "C5/16", "5 4", "1/8", "N 4", ["C5/16 _/16 C5/8 _/4 _/2 | "]],
    ["made longer, moved, then shorter", "B4/16", "7 ↑ 3", "5/16", "N 3", ["C5/4 ~C5/16 C5/16 _/8 _/2 | ", "B4/4 ~B4/16 C5/16 _/8 _/2 | ", "B4/16 _/16 _/8 _/16 C5/16 _/8 _/2 | "]],
  ])("%s", (_, given, acts, where, theirKeys, undone) => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], ...(given && { given }) });
    for (const act of acts.split(" ")) turn(mine, act);
    turn(theirs, theirKeys);
    turn(theirs, () => void theirs.session.placeNote(theirs.at(where, { line: 3 })));
    const states = [mine.shown()];
    for (const state of undone) {
      turn(mine, "Ctrl+Z");
      expect(mine.shown()).toBe(state);
      expect(danglingTies(mine)).toEqual([]);
      states.push(state);
    }
    expect(mine.session.canUndo).toBe(false);
    // And as often as one likes, there and back again.
    for (let round = 0; round < 2; round++) {
      for (const state of states.slice(0, -1).reverse()) {
        turn(mine, "Ctrl+Y");
        expect(mine.shown()).toBe(state);
      }
      expect(mine.session.canRedo).toBe(false);
      for (const state of undone) {
        turn(mine, "Ctrl+Z");
        expect(mine.shown()).toBe(state);
      }
    }
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe(given ? `${given} _/16 _/8 _/4 _/2 | ` : " | ");
    whole(mine, theirs);
  });
});

test("what comes back gives way to a beat that gave way itself, once another member wrote on it", () => {
  const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "G5/2" });
  turn(mine, "N 5 C Esc");
  mine.session.moveTo(mine.at("1/4"));
  turn(mine, "3");
  turn(theirs, "N 3");
  turn(theirs, () => void theirs.session.placeNote(theirs.at("3/8", { line: 3 })));
  turn(mine, "Ctrl+Z");
  expect(mine.shown()).toBe("C6/4 G5/8 C5/16 _/16 _/2 | ");
  theirs.session.moveTo(theirs.at("1/4"));
  turn(theirs, "Shift+A");
  turn(mine, "Ctrl+Z");
  expect(mine.shown()).toBe("G5/4 A5/8 C5/16 _/16 _/2 | ");
  turn(mine, "Ctrl+Y");
  expect(mine.shown()).toBe("C6/4 G5+A5/8 C5/16 _/16 _/2 | ");
  whole(mine, theirs);
});

describe("what another member's note covers the start of only comes back after it", () => {
  test("it is not lost, for all that both undo and do again", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "D5/4 E5/2" });
    turn(mine, "6");
    expect(mine.shown()).toBe("D5/2 E5/4 _/4 | ");
    turn(theirs, "5");
    turn(theirs, ".");
    expect(mine.shown()).toBe("D5/4. _/8 E5/4 _/4 | ");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("D5/4. E5/8 ~E5/4 _/4 | ");
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("D5/4. _/8 E5/4 _/4 | ");
    turn(mine, "Ctrl+Z");
    undoAll(theirs, turn);
    expect(mine.shown()).toMatch(/E5/);
    expect(overfull(mine)).toEqual([]);
    whole(mine, theirs);
  });

  test("it goes with the step that wrote it, wherever it starts now", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "D5/4" });
    mine.session.moveTo(mine.at("1/4"));
    turn(mine, "N 6 E Esc");
    mine.session.moveTo(mine.at("0"));
    turn(mine, "6");
    turn(theirs, "5");
    turn(theirs, ".");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("D5/4. E5/8 ~E5/4 _/4 | ");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("D5/4. _/8 _/2 | ");
    expect(mine.session.canUndo).toBe(false);
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("D5/4. E5/8 ~E5/4 _/4 | ");
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("D5/4. _/8 E5/4 _/4 | ");
    whole(mine, theirs);
  });
});

describe("a step whose notes another member took away or wrote over is passed over: nothing older comes back in their place", () => {
  test.each<[string, MemberOptions, mine: string[], theirs: string[], left: string]>([
    ["a letter over a letter", { parts: ["pitched"], given: "C5/4" }, ["N D"], ["N E"], "E5/4 _/4 _/2 | "],
    ["↓ twice", { parts: ["pitched"], given: "C5/4" }, ["↓"], ["↓"], "Bb4/4 _/4 _/2 | "],
    ["pieces of a drum kit", { parts: ["percussion"], given: "hiHatClosed/4" }, ["N B"], ["N C"], "hiHatClosed/4 _/4 _/2 | "],
    ["over a chord", { parts: ["pitched"], given: "C5+E5/4" }, ["N G"], ["N A"], "A4/4 _/4 _/2 | "],
    ["a fret deleted", { given: "s1=5/4" }, ["7"], ["Delete"], "r/4 _/4 _/2 | "],
  ])("%s", (_, options, acts, theirActs, left) => {
    const { mine, theirs, turn } = inTurns(options);
    turn(mine, () => mine.session.setTitle("first"));
    for (const act of acts) turn(mine, act);
    for (const act of theirActs) turn(theirs, act);
    expect(mine.shown()).toBe(left);
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(left);
    // The step before it is undone at once.
    expect(mine.json().title).toBe("Demo");
    undoAll(theirs, turn);
    whole(mine, theirs);
  });

  test("what is left of the note it was written over stays, after theirs", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/2" });
    turn(mine, "N 5 D");
    turn(theirs, "N 5 E");
    expect(mine.shown()).toBe("E5/4 C5/4 _/2 | ");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("E5/4 C5/4 _/2 | ");
    undoAll(theirs, turn);
    whole(mine, theirs);
  });

  test("a note made a rest, and another written there", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/4" });
    turn(mine, "0");
    turn(theirs, "N E");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("E5/4 _/4 _/2 | ");
    whole(mine, theirs);
  });

  test("a value they cleared stays cleared: a tempo, a text", () => {
    const { mine, theirs, turn } = inTurns({ given: "s1=5/4" });
    for (const tempo of [100, 120]) turn(mine, () => mine.session.setTempo(tempo));
    turn(theirs, () => theirs.session.setTempo(null));
    turn(mine, "Ctrl+Z");
    expect(mine.json().bars[0]!.tempo).toBeUndefined();
    for (const text of ["a", "b"]) turn(mine, () => mine.session.setText(mine.session.cursor!, text));
    turn(theirs, () => theirs.session.setText(theirs.session.cursor!, ""));
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("s1=5/4 _/4 _/2 | ");
  });
});

describe("a step passed over takes none of the others with it: what was undone is done again", () => {
  test("bars pasted where they were, deleted, and one of them written over by another member", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: ({ write }) => (write("C5/4"), write("D5/4 ~D5/4", { bar: 1 })) });
    turn(mine, "Ctrl+A");
    const copied = mine.session.copy()!;
    turn(mine, () => mine.session.paste(copied));
    turn(mine, "Ctrl+A");
    turn(mine, "Delete");
    theirs.session.moveTo(theirs.at("0", { bar: 1 }));
    turn(theirs, "N 7 E");
    expect(mine.shown()).toBe(" | E5/1");
    undoAll(mine, turn);
    expect(mine.shown()).toBe("C5/4 _/4 _/2 | E5/1");
    while (mine.session.canRedo) turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe(" | E5/1");
    whole(mine, theirs);
  });

  test("all of a selection made rests again, though a paste before it was passed over", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], bars: 3, given: ({ write }) => (write("C5/4 E5+G5/8. D5/16 F5/2"), write("C5/4 D5/4 ~D5/2", { bar: 1 })) });
    const select = (from: string, to: string, bar: number) => {
      mine.session.moveTo(mine.at(from));
      mine.session.moveTo(mine.at(to, { bar }), { extend: true });
    };
    select("0", "0", 2);
    const copied = mine.session.copy()!;
    turn(mine, () => mine.session.paste(copied));
    select("0", "1/4", 1);
    turn(mine, "0");
    theirs.session.moveTo(theirs.at("0", { bar: 1 }));
    turn(theirs, "N 7 E");
    const left = mine.shown();
    undoAll(mine, turn);
    expect(mine.shown()).toBe("C5/4 E5+G5/8. D5/16 F5/2 | E5/1 | ");
    while (mine.session.canRedo) turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe(left);
    whole(mine, theirs);
  });
});

describe("a restored version undone after another member wrote in it", () => {
  test("theirs stays, and is theirs to undo", () => {
    const { mine, theirs, turn } = inTurns({ given: "s1=5/4" });
    const version = mine.json();
    turn(mine, "7");
    turn(mine, () => mine.session.replaceScore(version));
    theirs.session.moveTo(theirs.at("0", { bar: 1, line: 1 }));
    turn(theirs, "N 9 → 8 → 7");
    turn(theirs, () => theirs.session.setTempo(90));
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("s1=7/4 _/4 _/2 | s1=9/4 s1=8/4 s1=7/4 _/4");
    expect(mine.json().bars[1]!.tempo).toBe(90);
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("s1=5/4 _/4 _/2 | s1=9/4 s1=8/4 s1=7/4 _/4");
    // The step before the restore, too.
    turn(mine, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("s1=5/4 _/4 _/2 | s1=9/4 s1=8/4 s1=7/4 _/4");
    undoAll(theirs, turn);
    expect(mine.shown()).toBe("s1=5/4 _/4 _/2 | ");
    whole(mine, theirs);
  });

  test("where both have something in one time, what comes back gives way", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"] });
    const version = mine.json();
    turn(mine, "N 7 C Esc");
    turn(mine, () => mine.session.replaceScore(version));
    turn(theirs, () => void theirs.session.run({ effect: "input" }));
    turn(theirs, () => void theirs.session.placeNote(theirs.at("1/2", { line: 3 })));
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/2 C5/4 _/4 | ");
    whole(mine, theirs);
  });
});

describe("a part added stays, once another member wrote in it, when that is undone", () => {
  /** The first adds a part, after a step before it; the other is in its first bar. */
  function partAdded(preset: Parameters<EditorSession["addPart"]>[0] = "vocals") {
    const members = inTurns({ given: "s1=5/4" });
    const { mine, theirs, turn } = members;
    turn(mine, () => mine.session.setTitle("first"));
    turn(mine, () => mine.session.addPart(preset));
    const { id: partId } = mine.json().parts[1]!;
    theirs.session.moveTo({ ...theirs.at("0"), partId, line: 3 });
    return { ...members, partId };
  }

  test.each<[string, Parameters<EditorSession["addPart"]>[0], (theirs: Member, partId: string) => void]>([
    ["notes", "vocals", (theirs) => theirs.type("N C D E")],
    ["a rest", "vocals", (theirs) => theirs.type("N 0")],
    ["notes in a bar they added since", "vocals", (theirs) => (theirs.session.appendBar(), theirs.type("N C"))],
    ["its name", "vocals", (theirs, partId) => theirs.session.setPartName(partId, "主唱")],
    ["its clef", "vocals", (theirs, partId) => theirs.session.setClef(partId, 0, "bass")],
    ["its tuning", "guitar6", (theirs, partId) => theirs.session.setTuning(partId, [62, 57, 53, 48, 43, 38])],
    ["its place", "vocals", (theirs, partId) => theirs.session.movePart(partId, null)],
  ])("%s", (_, preset, write) => {
    const { mine, theirs, turn, partId } = partAdded(preset);
    const added = mine.json();
    turn(theirs, () => write(theirs, partId));
    const written = mine.json();
    expect(written).not.toEqual(added);
    turn(mine, "Ctrl+Z");
    // Nothing else is undone in its place, and the member is told.
    expect(mine.json()).toEqual(written);
    expect(mine.hints).toEqual(["othersWrote"]);
    expect(theirs.hints).toEqual([]);
    expect(mine.session.canRedo).toBe(false);
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual({ ...written, title: "Demo" });
    expect(mine.session.canUndo).toBe(false);
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(written);
    // What they wrote is still theirs to undo, and to do again.
    undoAll(theirs, turn);
    expect(mine.json()).toEqual(added);
    while (theirs.session.canRedo) turn(theirs, "Ctrl+Y");
    expect(mine.json()).toEqual(written);
    whole(mine, theirs);
  });

  test("not for what the server filled in, nor for what they took back; redo brings it back", () => {
    const { mine, theirs, turn, partId } = partAdded();
    const before = mine.json();
    // A bar that came as the part did has no place in it until the server makes one.
    contentOf(partsOf(theirs.doc).get(partId)!).delete(theirs.barIds[1]!);
    fillMissingContent(theirs.doc);
    turn(theirs, "N C");
    turn(theirs, "Ctrl+Z");
    turn(theirs, () => theirs.session.setPartName(partId, "主唱"));
    turn(theirs, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.json().parts).toHaveLength(1);
    expect(mine.hints).toEqual([]);
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(before);
    whole(mine, theirs);
  });

  test("what the member wrote in it too is undone, and done again once", () => {
    const { mine, theirs, turn } = partAdded();
    mine.session.moveTo({ ...theirs.session.cursor!, at: "0" });
    turn(mine, "N C Esc");
    theirs.session.moveTo({ ...theirs.session.cursor!, barId: theirs.barIds[1]! });
    turn(theirs, "N D");
    turn(mine, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.shown({ part: 1 })).toBe(" | D5/4 _/4 _/2");
    expect(mine.hints).toEqual(["othersWrote"]);
    turn(mine, "Ctrl+Y");
    expect(mine.shown({ part: 1 })).toBe("C5/4 _/4 _/2 | D5/4 _/4 _/2");
    expect(mine.session.canRedo).toBe(false);
    whole(mine, theirs);
  });

  test("so does a part brought back by undoing its deletion, when it is deleted again by redo", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["fretted", "pitched"], given: "s1=5/4" });
    turn(mine, () => mine.session.deletePart(mine.partIds[1]!));
    turn(mine, "Ctrl+Z");
    theirs.session.moveTo(theirs.at("0", { part: 1 }));
    turn(theirs, "N C");
    const written = mine.json();
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(written);
    expect(mine.hints).toEqual(["othersWrote"]);
  });
});

describe("a bar inserted stays, once another member wrote in it in any part, when that is undone", () => {
  test.each<[string, (theirs: Member) => void]>([
    ["a note in the part of the cursor", (theirs) => theirs.type("N 9")],
    ["a note in another part", (theirs) => (theirs.session.moveTo({ ...theirs.at("0", { part: 1 }), barId: theirs.session.cursor!.barId }), theirs.type("N C"))],
    ["a note in a part they added since", (theirs) => (theirs.session.addPart("vocals"), theirs.session.moveTo({ ...theirs.session.cursor!, partId: theirs.json().parts.at(-1)!.id }), theirs.type("N C"))],
    ["a tempo", (theirs) => theirs.session.setTempo(90)],
  ])("%s", (_, write) => {
    const { mine, theirs, turn } = inTurns({ parts: ["fretted", "pitched"], given: "s1=5/4" });
    const before = mine.json();
    turn(mine, "Insert");
    theirs.session.moveTo(mine.session.cursor);
    turn(theirs, () => write(theirs));
    const written = mine.json();
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(written);
    expect(mine.hints).toEqual(["othersWrote"]);
    undoAll(theirs, turn);
    expect(mine.json().bars).toHaveLength(before.bars.length + 1);
    whole(mine, theirs);
  });

  test("a note tied over the barline before is not tied over the bar that stays, but over none that goes", () => {
    const tiedOver = () => inTurns({ parts: ["pitched"], given: ({ write }) => (write("C5/1"), write("~C5/1", { bar: 1 })) });
    const goes = tiedOver();
    goes.mine.session.insertBar("after");
    expect(goes.mine.shown()).toBe("C5/1 |  | C5/1");
    goes.turn(goes.mine, "Ctrl+Z");
    expect(goes.mine.shown()).toBe("C5/1 | ~C5/1");

    const { mine, theirs, turn } = tiedOver();
    turn(mine, () => mine.session.insertBar("after"));
    theirs.session.moveTo(mine.session.cursor);
    turn(theirs, "N D");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/1 | D5/4 _/4 _/2 | C5/1");
  });

  test("deleted again by redo, the tie from it stays while it does", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: ({ write }) => (write("C5/1"), write("~C5/1", { bar: 1 })) });
    turn(mine, () => mine.session.deleteBars());
    expect(mine.shown()).toBe("C5/1");
    turn(mine, "Ctrl+Z");
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, () => theirs.session.setTempo(90));
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("C5/1 | ~C5/1");
    expect(mine.hints).toEqual(["othersWrote"]);
  });

  test("a bar put before the pickup leaves it no pickup while it stays", () => {
    const { mine, theirs, turn } = inTurns({ given: "s1=5/4" });
    turn(mine, () => mine.session.toggleAnacrusis());
    turn(mine, "Insert");
    turn(theirs, () => (theirs.session.moveTo(mine.session.cursor), theirs.type("N 9")));
    turn(mine, "Ctrl+Z");
    turn(theirs, () => theirs.session.deleteBars());
    expect(mine.json().bars.map((bar) => bar.anacrusis)).toEqual([undefined, undefined]);
  });

  test("of several that came with bars pasted, those written in stay, and the rest of the step is undone and done again", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], bars: 3, given: ({ write }) => [0, 1, 2].forEach((bar) => write(`${"CDE"[bar]}5/1`, { bar })) });
    turn(mine, "Ctrl+A");
    const copied = mine.session.copy()!;
    mine.session.moveTo(mine.at("0", { bar: 2 }));
    turn(mine, () => mine.session.paste(copied));
    expect(mine.shown()).toBe("C5/1 | D5/1 | C5/1 | D5/1 | E5/1");
    theirs.session.moveTo({ ...theirs.at("0"), barId: mine.json().bars[4]!.id });
    turn(theirs, () => void theirs.session.run({ effect: "dynamic", dynamic: "ff" }));
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/1 | D5/1 | E5/1 | E5/1{dynamic=ff}");
    expect(mine.hints).toEqual(["othersWrote"]);
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("C5/1 | D5/1 | C5/1 | D5/1 | E5/1{dynamic=ff}");
    whole(mine, theirs);
  });
});

describe("a bar and a part that only a restored version has", () => {
  /** A version with a bar and a part more than the score, which the first restores. */
  function restored() {
    const members = inTurns({ parts: ["pitched"], given: ({ write }) => (write("C5/1"), write("D5/1", { bar: 1 })) });
    const { mine, turn } = members;
    const before = mine.json();
    turn(mine, () => mine.session.appendBar());
    turn(mine, "N G");
    turn(mine, () => mine.session.addPart("vocals"));
    const version = mine.json();
    undoAll(mine, turn);
    expect(mine.json()).toEqual(before);
    turn(mine, () => mine.session.replaceScore(version));
    expect(mine.json()).toEqual(version);
    return { ...members, before, version, barId: version.bars[2]!.id, partId: version.parts[1]!.id };
  }

  test("go when the restore is undone", () => {
    const { mine, turn, before, version } = restored();
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(before);
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(version);
    expect(mine.hints).toEqual([]);
  });

  test("the bar stays with all the version has in it, though only its tempo was written since", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/4 D5/4 E5/2" });
    const version = mine.json();
    turn(mine, "N 6 G Esc");
    mine.session.moveTo(mine.at("0"));
    turn(mine, () => mine.session.deleteBars());
    turn(mine, () => mine.session.replaceScore(version));
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, () => theirs.session.setTempo(90));
    turn(mine, "Ctrl+Z");
    expect(mine.hints).toEqual(["othersWrote"]);
    expect(mine.json()).toEqual({ ...version, bars: version.bars.map((bar, index) => (index === 0 ? { ...bar, tempo: 90 } : bar)) });
  });

  test("the bar stays where it was, whole, once another member wrote in it", () => {
    const { mine, theirs, turn, before, version, barId, partId } = restored();
    theirs.session.moveTo({ ...theirs.at("1/4"), barId });
    turn(theirs, "N A");
    const written = mine.json();
    turn(mine, "Ctrl+Z");
    expect(mine.json().bars).toEqual(version.bars);
    expect(mine.shown()).toBe("C5/1 | D5/1 | G5/4 A5/4 _/2");
    expect(mine.json().parts).toHaveLength(before.parts.length);
    expect(mine.hints).toEqual(["othersWrote"]);
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(written);
    expect(mine.json().parts[1]!.id).toBe(partId);
    turn(mine, "Ctrl+Z");
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/1 | D5/1 | G5/4 _/4 _/2");
    whole(mine, theirs);
  });

  test("the part stays, once another member wrote in it", () => {
    const { mine, theirs, turn, before, partId } = restored();
    theirs.session.moveTo({ ...theirs.at("0"), partId });
    turn(theirs, "N A");
    const written = mine.json();
    turn(mine, "Ctrl+Z");
    expect(mine.json().bars).toEqual(before.bars);
    expect(mine.json().parts.map(({ id }) => id)).toEqual([mine.partIds[0], partId]);
    expect(mine.shown({ part: 1 })).toBe("A4/4 _/4 _/2 | ");
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(written);
    whole(mine, theirs);
  });
});

test.each<[string, (mine: Member) => void]>([
  ["a bar", (mine) => mine.session.deleteBars()],
  ["a part", (mine) => mine.session.deletePart(mine.partIds[0]!)],
])("undoing the deletion of %s brings back what it held then, and what another member sent into it meanwhile", (_, remove) => {
  const mine = member({ parts: ["fretted", "pitched"], given: "s1=5/4" });
  const theirs = another(mine);
  mine.type("7");
  theirs.receive();
  const before = mine.json();
  theirs.session.moveTo(theirs.at("1/2"));
  theirs.type("N 9");
  remove(mine);
  theirs.sync();
  const deleted = mine.json();
  expect(deleted).not.toEqual(before);
  whole(mine, theirs);
  mine.type("Ctrl+Z");
  theirs.sync();
  expect(mine.shown()).toBe("s1=7/4 _/4 s1=9/2 | ");
  expect(mine.hints).toEqual([]);
  theirs.type("Ctrl+Z");
  theirs.sync();
  expect(mine.json()).toEqual(before);
  whole(mine, theirs);
});

test("a tie another member wrote stays, flagged, when a note an undo would bring back in front of it stays away", () => {
  const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/4 D5/4 E5/2" });
  mine.session.moveTo(mine.at("1/4"));
  turn(mine, "6");
  mine.session.moveTo(mine.at("3/4"));
  turn(mine, "0");
  turn(mine, "N 5 E Esc");
  theirs.session.moveTo(theirs.at("3/4"));
  turn(theirs, "N 5 → T Esc");
  expect(mine.shown()).toBe("C5/4 D5/2 E5/4 | ~E5/4 _/4 _/2");
  turn(mine, "Ctrl+Z");
  theirs.session.moveTo(theirs.at("1/4"));
  turn(theirs, "6 .");
  const left = mine.shown();
  expect(left).toBe("C5/4 D5/2. | ~E5/4 _/4 _/2");
  turn(mine, "Ctrl+Z");
  expect(mine.shown()).toBe(left);
  expect(danglingTies(mine)).toHaveLength(1);
  whole(mine, theirs);
});

describe("a step stays this member's after another takes away what it left and brings it back", () => {
  const TITLED = (mine: Member) => mine.session.setTitle("X");
  test.each<[string, MemberOptions, mine: string, theirs: (theirs: Member) => void, left: string, undone: string]>([
    ["a fret changed", { given: "s1=5/4" }, "7", (theirs) => theirs.type("9"), "s1=7/4 _/4 _/2 | ", "s1=5/4 _/4 _/2 | "],
    ["a note deleted", { given: "s1=5/4" }, "7", (theirs) => theirs.type("Delete"), "s1=7/4 _/4 _/2 | ", "s1=5/4 _/4 _/2 | "],
    ["its bar deleted", {}, "N 5", (theirs) => theirs.session.deleteBars(), "s1=5/4 _/4 _/2 | ", " | "],
    ["a bar with a chord in it deleted", { parts: ["pitched"], given: "C5+E5/4" }, "Shift+G", (theirs) => theirs.session.deleteBars(), "C5+E5+G5/4 _/4 _/2 | ", "C5+E5/4 _/4 _/2 | "],
    ["written over", { parts: ["pitched"], given: "C5/4 D5/4" }, "→ ↑", (theirs) => (theirs.session.moveTo(theirs.at("0")), theirs.type("6")), "C5/4 C#5/4 _/2 | ", "C5/4 D5/4 _/2 | "],
  ])("%s", (_, options, act, takeAway, left, undone) => {
    const { mine, theirs, turn } = inTurns(options);
    turn(mine, () => TITLED(mine));
    turn(mine, act);
    const typed = mine.shown();
    turn(theirs, () => takeAway(theirs));
    expect(mine.shown()).not.toBe(typed);
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe(typed);
    expect(left.length).toBeGreaterThan(0);
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(undone);
    expect(mine.json().title).toBe("X");
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe(typed);
    whole(mine, theirs);
  });
});

describe("a tuplet another member made since keeps its time, and can be taken away", () => {
  test.each<[string, MemberOptions, mine: () => string, where: string, typed: string, tuplet: number, added: string, undone: string, both: string]>([
    ["on the rest of a whole note typed over", { parts: ["pitched"], given: "C5/1" }, () => "0", "1/4", "N 5 D Esc", 3, "D5/4 C5/8t3 r/8t3 r/8t3 C5/2 | ", "C5/4 C5/8t3 r/8t3 r/8t3 C5/2 | ", "C5/4 C5/4 ~C5/2 | "],
    ["a quintuplet there", { parts: ["pitched"], given: "C5/1" }, () => "0", "1/4", "N 5 D Esc", 5, "D5/4 C5/16t5 r/16t5 r/16t5 r/16t5 r/16t5 C5/2 | ", "C5/4 C5/16t5 r/16t5 r/16t5 r/16t5 r/16t5 C5/2 | ", "C5/4 C5/4 ~C5/2 | "],
    ["on drums", { parts: ["percussion"], given: "crash/2 crash/2" }, () => "1/2", "3/4", "N 5 B Esc", 3, "crash/2 snare/4 crash/8t3 r/8t3 r/8t3 | ", "crash/2 crash/4 crash/8t3 r/8t3 r/8t3 | ", "crash/2 crash/4 crash/4 | "],
  ])("%s", (_, options, at, where, typed, tuplet, added, undone, both) => {
    const { mine, theirs, turn } = inTurns(options);
    const line = mine.session.cursor!.line;
    mine.session.moveTo(mine.at(at(), { line }));
    turn(mine, typed);
    theirs.session.moveTo(theirs.at(where, { line }));
    turn(theirs, `Ctrl+${tuplet}`);
    expect(mine.shown()).toBe(added);
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(undone);
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe(added);
    turn(mine, "Ctrl+Z");
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe(both);
    whole(mine, theirs);
  });

  test("on a note pasted over a longer one, which goes with the paste: the rests of the tuplet stay", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: ({ write }) => (write("C5/1"), write("D5/4 E5/4", { bar: 1 })) });
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    mine.type("Shift+→");
    const copied = mine.session.copy()!;
    mine.session.moveTo(mine.at("0"));
    turn(mine, () => mine.session.paste(copied));
    theirs.session.moveTo(theirs.at("1/4"));
    turn(theirs, "Ctrl+3");
    expect(mine.shown()).toBe("D5/4 E5/8t3 r/8t3 r/8t3 C5/2 | D5/4 E5/4 _/2");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/4 _/8t3 r/8t3 r/8t3 C5/2 | D5/4 E5/4 _/2");
    theirs.session.moveTo(theirs.at("1/3"));
    turn(theirs, () => void theirs.session.run({ effect: "removeTuplet" }));
    expect(mine.shown()).toBe("C5/4 r/4 C5/2 | D5/4 E5/4 _/2");
  });

  test("made again over a note they made shorter since, it does not come back as rests alone", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/4 D5/4 E5/2" });
    turn(mine, "Ctrl+3");
    turn(mine, "Ctrl+Z");
    turn(theirs, "4");
    expect(mine.shown()).toBe("C5/8 _/8 D5/4 E5/2 | ");
    turn(mine, "Ctrl+Y");
    expect(mine.shown()).toBe("C5/8 _/8 D5/4 E5/2 | ");
    expect(mine.session.canRedo).toBe(false);
    whole(mine, theirs);
  });

  test("notes of a tuplet that come back beside a note of theirs in its time can be made a plain one", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"] });
    turn(mine, "N 5 Ctrl+3 C D E Esc");
    turn(mine, "Ctrl+Shift+→ Delete");
    theirs.type("N 4");
    turn(theirs, () => void theirs.session.placeNote(theirs.at("1/8", { line: 7 })));
    expect(mine.shown()).toBe("_/8 F4/8 _/4 _/2 | ");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/8t3 D5/16t3 F4/8 _/4 _/2 | ");
    mine.session.moveTo(mine.at("0"));
    turn(mine, () => void mine.session.run({ effect: "removeTuplet" }));
    expect(mine.shown()).toBe("C5/8 F4/8 _/4 _/2 | ");
    whole(mine, theirs);
  });
});

describe("a bar and a part taken away by two members come back with what the part held in the bar, in whatever order", () => {
  type Who = "bar" | "part";
  test.each<[string, removed: Who[], undone: Who[]]>([
    ["the bar first", ["bar", "part"], ["bar", "part"]],
    ["the bar first, the part back first", ["bar", "part"], ["part", "bar"]],
    ["the part first", ["part", "bar"], ["part", "bar"]],
    ["the part first, the bar back first", ["part", "bar"], ["bar", "part"]],
  ])("%s; done again and undone again too, and nobody is told that the other wrote", (_, removed, undone) => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched", "fretted"], bars: 3, given: ({ write }) => (write("C5/4"), write("D5/4", { bar: 1 }), write("s1=5/4", { part: 1 })) });
    const before = mine.json();
    const members = { bar: mine, part: theirs };
    const take = { bar: () => mine.session.deleteBars(), part: () => theirs.session.deletePart(theirs.partIds[0]!) };
    for (const each of removed) turn(members[each], take[each]);
    const gone = mine.json();
    for (const each of undone) turn(members[each], "Ctrl+Z");
    expect(mine.json()).toEqual(before);
    for (const order of [undone, [...undone].reverse()]) {
      for (const each of order) turn(members[each], "Ctrl+Y");
      expect(mine.json()).toEqual(gone);
      for (const each of order) turn(members[each], "Ctrl+Z");
      expect(mine.json()).toEqual(before);
      for (const each of order) {
        turn(members[each], "Ctrl+Y");
        turn(members[each], "Ctrl+Z");
        expect(mine.json()).toEqual(before);
      }
    }
    expect([...mine.hints, ...theirs.hints]).toEqual([]);
    whole(mine, theirs);
  });

  test("nor is it gone when a version brought both, and only the part stayed: all undone, and done again", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched", "fretted"], bars: 3, given: "C5/4 D5/4 E5/2" });
    const version = mine.json();
    const [pitched, fretted] = mine.partIds as [string, string];
    turn(theirs, () => theirs.session.deletePart(pitched));
    mine.session.moveTo({ ...mine.at("0"), partId: fretted, line: 1 });
    turn(mine, () => mine.session.deleteBars());
    turn(mine, () => mine.session.replaceScore(version));
    theirs.session.moveTo({ ...theirs.at("0", { bar: 2 }), partId: pitched, line: 4 });
    turn(theirs, "N 5 F Esc");
    const before = mine.json();
    turn(mine, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    turn(mine, "Ctrl+Y");
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(before);
    whole(mine, theirs);
  });

  test.each([[[]], [["Ctrl+Z", "Ctrl+Y"]]])("a version restored under another's waits for that one to be undone, and then brings back what it took out (%j)", (between: string[]) => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched", "fretted"], given: "C5/4 D5/4 E5/2" });
    const before = mine.json();
    const { bars, parts, ...rest } = before;
    const version = (ids: readonly string[]) => ({
      ...rest,
      bars: bars.slice(1),
      parts: parts.flatMap((part) => (ids.includes(part.id) ? [{ ...part, content: { [bars[1]!.id]: part.content[bars[1]!.id]! } }] : [])),
    });
    const [pitched, fretted] = mine.partIds as [string, string];
    turn(mine, () => mine.session.replaceScore(version([fretted])));
    turn(theirs, () => theirs.session.replaceScore(version([pitched, fretted])));
    for (const keys of between) turn(theirs, keys);
    const restored = mine.json();
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(restored);
    expect(mine.session.canUndo).toBe(false);
    turn(theirs, "Ctrl+Z");
    expect(mine.session.canUndo).toBe(true);
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(before);
    expect([...mine.hints, ...theirs.hints]).toEqual([]);
    whole(mine, theirs);
  });

  test("a version that brings the bar again, of a part that came back without it, is undone though another member took a note away in it", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched", "fretted"], given: "C5/4 D5/4 E5/2" });
    const version = mine.json();
    const [pitched, fretted] = mine.partIds as [string, string];
    turn(theirs, () => theirs.session.deletePart(pitched));
    mine.session.moveTo({ ...mine.at("0"), partId: fretted, line: 1 });
    turn(mine, () => mine.session.deleteBars());
    turn(theirs, "Ctrl+Z");
    const before = mine.json();
    turn(mine, () => mine.session.replaceScore(version));
    theirs.session.moveTo({ ...theirs.at("0"), partId: pitched, line: 3 });
    turn(theirs, "Delete");
    expect(mine.shown()).toBe("r/4 D5/4 E5/2 | ");
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(before);
    // The note they took away does not come back with the bar.
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("r/4 D5/4 E5/2 | ");
    whole(mine, theirs);
  });

  test("the bar stays, deleted again by redo, once another member wrote in the part since it came back", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched", "fretted"], given: "C5/4" });
    turn(theirs, () => theirs.session.deletePart(theirs.partIds[0]!));
    turn(mine, () => mine.session.deleteBars());
    turn(theirs, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    theirs.session.moveTo(theirs.at("1/4"));
    turn(theirs, "N D");
    const written = mine.json();
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(written);
    expect(mine.hints).toEqual(["othersWrote"]);
  });
});

describe("a bar or a part brought back stands where it stood, though another member restored a version meanwhile", () => {
  const BARS: MemberOptions = { parts: ["pitched"], bars: 5, given: ({ write }) => [0, 1, 2, 3, 4].forEach((bar) => write(`${"CDEFG"[bar]}5/1`, { bar })) };
  const inOrder = "C5/1 | D5/1 | E5/1 | F5/1 | G5/1";
  // The keys of a restored version fall anywhere: often enough, by chance, in the right place.
  const TIMES = Array.from({ length: 10 }, (_, time) => time);

  test.each(TIMES)("a bar deleted before it (%i)", () => {
    const { mine, theirs, turn } = inTurns(BARS);
    mine.session.moveTo(mine.at("0", { bar: 2 }));
    turn(mine, () => mine.session.deleteBars());
    turn(theirs, () => theirs.session.replaceScore(theirs.json()));
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(inOrder);
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe(inOrder);
    turn(theirs, "Ctrl+Y");
    expect(mine.shown()).toBe(inOrder);
    whole(mine, theirs);
  });

  test.each(TIMES)("bars deleted after it, back after it was undone (%i)", () => {
    const { mine, theirs, turn } = inTurns(BARS);
    turn(theirs, () => theirs.session.replaceScore(theirs.json()));
    mine.session.moveTo(mine.at("0", { bar: 2 }));
    mine.session.moveTo(mine.at("0", { bar: 3 }), { extend: true, bar: true });
    turn(mine, () => mine.session.deleteBars());
    expect(mine.shown()).toBe("C5/1 | D5/1 | G5/1");
    turn(theirs, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(inOrder);
    whole(mine, theirs);
  });

  test.each(TIMES)("a part deleted after it (%i)", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched", "fretted", "percussion"] });
    turn(theirs, () => theirs.session.replaceScore(theirs.json()));
    turn(mine, () => mine.session.deletePart(mine.partIds[1]!));
    turn(theirs, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.json().parts.map(({ id }) => id)).toEqual(mine.partIds);
  });

  test.each(TIMES)("a part brought back among parts restored more than once, whatever is undone and done again (%i)", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched", "fretted", "percussion"] });
    const [first, second, third] = mine.partIds as [string, string, string];
    turn(mine, () => mine.session.deletePart(first));
    const version = theirs.json();
    turn(theirs, () => theirs.session.replaceScore(version));
    turn(theirs, () => theirs.session.movePart(second, third));
    turn(theirs, () => theirs.session.replaceScore(version));
    turn(mine, "Ctrl+Z");
    const order = () => mine.json().parts.map(({ id }) => id);
    expect(order()).toEqual(mine.partIds);
    for (const keys of ["Ctrl+Z", "Ctrl+Y"]) for (let step = 0; step < 3; step++) turn(theirs, keys);
    expect(order()).toEqual(mine.partIds);
  });
});

test("a note that gave way to another's comes back no longer than it has room for, though they wrote on it too", () => {
  const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "r/4 r/8 r/8 C5/4 E5/4" });
  mine.session.moveTo(mine.at("1/2"));
  mine.type("Shift+End");
  const copied = mine.session.copy()!;
  mine.session.moveTo(mine.at("0"));
  turn(mine, () => mine.session.paste(copied));
  expect(mine.shown()).toBe("C5/4 E5/4 C5/4 E5/4 | ");
  mine.session.moveTo(mine.at("0"));
  turn(mine, "N 5 . D Esc");
  theirs.type("N 4");
  turn(theirs, () => void theirs.session.placeNote(theirs.at("3/8", { line: 7 })));
  turn(mine, "Ctrl+Z");
  expect(mine.shown()).toBe("C5/4 E5/8 F4/8 C5/4 E5/4 | ");
  theirs.type("Esc");
  theirs.session.moveTo(theirs.at("1/4"));
  turn(theirs, "Shift+G");
  turn(mine, "Ctrl+Z");
  expect(overfull(mine)).toEqual([]);
  expect(mine.shown()).toBe("r/4 G5/8 F4/8 C5/4 E5/4 | ");
});

describe("a tie taken off by what another member put before it does not make a note theirs", () => {
  test("a note typed over a barline goes whole with its undo, though a bar is inserted in the middle of it", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], bars: 3 });
    turn(mine, "N 6 . E 6 F Esc");
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, () => theirs.session.insertBar("after"));
    expect(mine.shown()).toBe("E5/2. F5/4 |  | F5/4 _/4 _/2 | ");
    undoAll(mine, turn);
    expect(mine.shown()).toBe(" |  |  | ");
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe(" |  | ");
    whole(mine, theirs);
  });

  test("nor when another's note takes the place of the first half", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"] });
    mine.session.moveTo(mine.at("0"));
    turn(mine, "N 6 . E 6 F Esc");
    theirs.session.moveTo(theirs.at("3/4"));
    turn(theirs, "N 5 G Esc");
    undoAll(mine, turn);
    expect(mine.shown()).toBe("_/2 _/4 G5/4 | ");
  });

  test("the part it was typed in goes with it when that was added too, and nobody is told that another wrote", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["fretted"], bars: 3 });
    const before = mine.json();
    turn(mine, () => mine.session.addPart("vocals"));
    mine.session.moveTo({ ...mine.at("0"), partId: mine.json().parts[1]!.id, line: 4 });
    turn(mine, "N 6 . E 6 F Esc");
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, () => theirs.session.insertBar("after"));
    undoAll(mine, turn);
    expect(mine.json().parts).toEqual([{ ...before.parts[0], content: expect.anything() as unknown }]);
    expect(mine.hints).toEqual([]);
  });

  test("bars pasted with a tie between them go, though a bar is inserted there", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: ({ write }) => (write("C5/1"), write("~C5/1", { bar: 1 })) });
    const before = mine.shown();
    turn(mine, "Ctrl+A");
    const copied = mine.session.copy()!;
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    turn(mine, () => mine.session.paste(copied));
    expect(mine.shown()).toBe("C5/1 | C5/1 | ~C5/1");
    theirs.session.moveTo({ ...theirs.at("0"), barId: mine.json().bars[1]!.id });
    turn(theirs, () => theirs.session.insertBar("after"));
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(`${before} | `);
    expect(mine.hints).toEqual([]);
  });

  test("what comes back in its place is not tied over the bar put there", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["fretted"], given: ({ write }) => (write("s1=5/1"), write("~s1=5/1", { bar: 1 })) });
    turn(mine, "7");
    expect(mine.shown()).toBe("s1=7/1 | ~s1=7/1");
    turn(theirs, () => theirs.session.insertBar("after"));
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("s1=5/1 |  | s1=5/1");
    expect(danglingTies(mine)).toEqual([]);
  });

  test("a tie another member took off does not come back with what was there before", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["fretted"], given: "s1=5/2 ~s1=5/2" });
    turn(mine, "7");
    turn(theirs, "T");
    expect(mine.shown()).toBe("s1=7/2 s1=7/2 | ");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("s1=5/2 s1=5/2 | ");
  });

  test("what is left of a note the step wrote over stays, after the note another wrote in it", () => {
    const { mine, theirs, turn } = inTurns({ parts: ["pitched"], given: "C5/1" });
    turn(mine, "N 5 D Esc");
    theirs.session.moveTo(theirs.at("1/4"));
    turn(theirs, "N 5 E Esc");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/4 E5/4 C5/2 | ");
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/4 C5/4 ~C5/2 | ");
    whole(mine, theirs);
  });
});

test("a beat another puts back as this member had it, and undoes again, is found again, and nothing hangs", () => {
  const { mine, theirs } = two({ parts: ["pitched"], given: "C5/4 E5/4 F5/2" }, false);
  for (const [each, keys] of [[theirs, "0"], [mine, "Ctrl+5"], [theirs, "6"], [mine, "7"], [theirs, "Ctrl+Z"]] as const) {
    each.type(keys);
    theirs.sync();
  }
  whole(mine, theirs);
});

test("a tie undo writes back is taken off when the note before it gave way, whatever wrote there since", () => {
  const { mine, theirs } = two({ given: "s1=5/1 ~s1=5/1" }, true);
  mine.session.moveTo(mine.at("0"));
  mine.session.moveTo(mine.at("0", { bar: 1 }), { extend: true });
  mine.type("Shift+5");
  theirs.sync();
  theirs.session.moveTo(theirs.at("1/2", { line: 2 }));
  theirs.type("Shift+6 7");
  theirs.sync();
  mine.type("Ctrl+Z");
  theirs.sync();
  whole(mine, theirs);
  expect(mine.shown()).toBe("s1=5/2 s2=7/2 | s1=5/1");
  expect(flagsOf(mine.json())).toEqual([]);
});

test.each<[given: string, writes: [at: string, keys: string][], notes: string[]]>([
  ["C5/4 D5/4 E5/2 F5/4 G5/4 A5/4 B5/4", [["1/4", "C"], ["1/2", "D"]], ["C4/4", "D4/4"]],
  ["C5/1 F5/2 G5/2", [["1/2", "C"]], ["C4/4"]],
])("what another wrote on beats a time signature left behind before they saw it stays whole when that is undone: %s", (given, writes, notes) => {
  for (const firstWins of [true, false]) {
    const { mine, theirs } = two({ parts: ["pitched"], bars: 2, given }, firstWins);
    mine.session.setTimeSig({ numerator: 7, denominator: 8 });
    for (const [at, key] of writes) {
      theirs.session.moveTo(theirs.at(at, { bar: 1 }));
      theirs.type(`N 5 ${key} Esc`);
    }
    const wrote = theirs.shown().split(" | ")[1]!.split(" ").filter((beat) => /^[CD]\d/.test(beat));
    expect(wrote).toHaveLength(notes.length);
    theirs.sync();
    mine.type("Ctrl+Z");
    theirs.sync();
    whole(mine, theirs);
    for (const beat of wrote) expect(mine.shown().split(" | ")[1]!.split(" ")).toContain(beat);
  }
});
