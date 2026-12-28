// Giving music another time signature in the editor (docs/spec/commands.md, sections 6, 8 and 9):
// one step, the cursor and the selection on the music they were on, and undo by one member of
// several, whatever the others did in it meanwhile.
import { barLength, divisionsOf, docToJson, dropTakenOut, flagsOf, lengthOf, makeTupletAt, positionOf, readScore, type ScoreJSON, type TimeSignature, toggleAnacrusis } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { another, changesOf, type Member, member, type MemberOptions, randomOf, shownIn, undoEach, upkeep } from "./support";

const sig = (text: string): TimeSignature => {
  const [numerator, denominator] = text.split("/").map(Number);
  return { numerator, denominator } as TimeSignature;
};
/** The time signature of every bar: `3/4 3/4`. */
const signatures = (each: Member): string => each.json().bars.map(({ timeSig }) => `${timeSig.numerator}/${timeSig.denominator}`).join(" ");
const barIdsOf = (each: Member): string[] => each.json().bars.map(({ id }) => id);
/** What is heard of a score: every note at its time in the music, those tied as one. */
function heardIn({ bars, parts }: ScoreJSON): string[] {
  const heard: { voice: string; key: string; at: number; end: number }[] = [];
  let start = 0;
  for (const bar of bars) {
    const inBar = parts.flatMap((part) => Object.entries(part.content[bar.id] ?? {}).flatMap(([voice, beats]) => beats.map((beat) => ({ voice: `${part.id} ${voice}`, notes: beat.notes, at: positionOf(beat.at)!, end: positionOf(beat.at)! + lengthOf(beat) }))));
    for (const { voice, notes, at, end } of inBar) {
      for (const [key, note] of Object.entries(notes)) {
        const before = note.tie && heard.find((each) => each.voice === voice && each.key === key && each.end === start + at);
        if (before) before.end = start + end;
        else heard.push({ voice, key, at: start + at, end: start + end });
      }
    }
    start += bar.anacrusis ? Math.max(0, ...inBar.map(({ end }) => end)) : barLength(bar.timeSig);
  }
  return heard.map(({ voice, key, at, end }) => `${at} ${voice} ${key} ${end}`).sort();
}
const overfull = (each: Member) => flagsOf(readScore(each.doc).score).filter(({ kind }) => kind === "overfull");

/** Two bars of quarters after a whole note, which 3/4 divides: `C5/1 | D5/4 …`. */
const MUSIC: MemberOptions = { parts: ["pitched"], bars: 2, given: ({ write }) => (write("C5/1"), write("D5/4 E5/4 F5/4 G5/4", { bar: 1 })) };
const IN_THREE = "C5/2 ~C5/4 | ~C5/4 D5/4 E5/4 | F5/4 G5/4 _/4";
/** Bars of quarters, `C5/4 D5/4 E5/4 F5/4 | G5/4 A5/4 B5/4 C5/4`: as many as told, two at most. */
const quarters = (bars: number): MemberOptions => ({ parts: ["pitched"], bars, given: ({ write }) => ["C5/4 D5/4 E5/4 F5/4", "G5/4 A5/4 B5/4 C5/4"].slice(0, bars).forEach((beats, bar) => write(beats, { bar })) });

describe("alone", () => {
  test("one step, undone to just what there was and redone to just what it made", () => {
    const mine = member(MUSIC);
    const before = mine.json();
    const changes = changesOf(mine.doc);
    expect(mine.session.setTimeSig(sig("3/4"))).toBe(true);
    expect([mine.shown(), signatures(mine), changes.count]).toEqual([IN_THREE, "3/4 3/4 3/4", 1]);
    undoEach(mine.session, mine.json, [before]);
  });

  test("the one there is already is no step", () => {
    const mine = member(MUSIC);
    const changes = changesOf(mine.doc);
    mine.session.setTimeSig(sig("4/4"));
    expect([changes.count, mine.session.canUndo, mine.hints]).toEqual([0, false, []]);
  });

  test("and back: the notes a barline divided are one again", () => {
    const mine = member(MUSIC);
    const before = mine.shown();
    mine.session.setTimeSig(sig("3/4"));
    mine.session.setTimeSig(sig("4/4"));
    expect(mine.shown().startsWith(before)).toBe(true);
  });

  test("the cursor and the selection stay on their music, and the cursor goes back with it", () => {
    const mine = member(MUSIC);
    mine.session.moveTo(mine.at("3/4", { bar: 1 }));
    const place = () => mine.place()!.split(" ")[0];
    mine.session.setTimeSig(sig("3/4"));
    expect(place()).toBe("2:0");
    mine.type("Ctrl+Z");
    expect(place()).toBe("1:3/4");
    mine.type("Ctrl+Y");
    expect(place()).toBe("2:0");
  });

  test("only the bars of a selection of several", () => {
    const mine = member({ ...MUSIC, bars: 3 });
    mine.type("Ctrl+Shift+→ Shift+End");
    mine.session.setTimeSig(sig("3/4"));
    expect(signatures(mine).endsWith("4/4")).toBe(true);
  });

  test.each<[string, MemberOptions, string, string]>([
    ["a tuplet over a new barline", { parts: ["pitched"], given: (score) => void makeTupletAt(score.doc, score.at("1/2"), { value: 2, dots: 0 }, 3) }, "5/8", "notDivisible"],
    ["more bars than a score has", { parts: ["pitched"], bars: 900 }, "3/4", "tooManyBars"],
  ])("%s refuses it, says why and changes nothing", (_, options, timeSig, hint) => {
    const mine = member(options);
    const before = mine.json();
    const changes = changesOf(mine.doc);
    expect(mine.session.setTimeSig(sig(timeSig))).toBe(false);
    expect([mine.hints, mine.json(), changes.count]).toEqual([[hint], before, 0]);
  });

  test("a repeat where there is no barline any more goes, and the member is told", () => {
    const mine = member(MUSIC);
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    mine.session.setRepeat({ times: 2 });
    mine.session.moveTo(mine.at("0"));
    const before = mine.json();
    mine.session.setTimeSig(sig("3/4"));
    expect([mine.hints, mine.json().bars.some((bar) => bar.repeatStart)]).toEqual([["barMarksMoved"], false]);
    mine.type("Ctrl+Z");
    expect(mine.json()).toEqual(before);
  });
});

/** Two members; `meet` has the server do its upkeep and hands everything round. */
function two(options: MemberOptions = MUSIC, firstWins = true) {
  const mine = member(options);
  const theirs = another(mine);
  mine.doc.clientID = firstWins ? 2 : 1;
  theirs.doc.clientID = firstWins ? 1 : 2;
  const meet = (): void => {
    theirs.sync();
    upkeep(mine.doc);
    theirs.sync();
    expect(docToJson(theirs.doc)).toEqual(docToJson(mine.doc));
    expect(readScore(mine.doc).invalid).toEqual([]);
  };
  return { mine, theirs, meet };
}
/** Type a note as the other: at a place of a bar they see. */
const typed = (each: Member, keys: string, position: string, bar: number): void => {
  each.session.moveTo({ ...each.at(position), barId: barIdsOf(each)[bar]! });
  each.type(`N ${keys} Esc`);
};

describe.each([true, false])("two members, the first of them winning: %s", (firstWins) => {
  test("what one types while the other divides the music is there, and stays when that is undone", () => {
    const { mine, theirs, meet } = two(MUSIC, firstWins);
    mine.session.setTimeSig(sig("3/4"));
    typed(theirs, "5 A", "3/4", 1);
    meet();
    expect(mine.shown()).toContain("A");
    mine.type("Ctrl+Z");
    meet();
    expect(mine.shown()).toBe("C5/1 | D5/4 E5/4 F5/4 A5/4");
    expect(signatures(mine)).toBe("4/4 4/4");
    expect(overfull(mine)).toEqual([]);
  });

  test("undone after the other typed in it: the bars it was in, theirs at its time in the music; and redone", () => {
    const { mine, theirs, meet } = two(MUSIC, firstWins);
    const ids = barIdsOf(mine);
    mine.session.setTimeSig(sig("3/4"));
    meet();
    typed(theirs, "5 A", "1/2", 2);
    meet();
    const written = mine.json();
    mine.type("Ctrl+Z");
    meet();
    expect(mine.shown().replace(/A\d/, "A")).toBe("C5/1 | D5/4 E5/4 F5/4 G5/4 | A/4 _/4 _/2");
    expect([barIdsOf(mine).slice(0, 2), signatures(mine), overfull(mine)]).toEqual([ids, "4/4 4/4 4/4", []]);
    mine.type("Ctrl+Y");
    meet();
    expect(mine.shown()).toBe(shownIn(theirs.doc));
    expect(mine.json().bars.slice(0, 3)).toEqual(written.bars);
    expect(mine.shown().replace(/A\d/, "A")).toMatch(/^C5\/2 ~C5\/4 \| ~C5\/4 D5\/4 E5\/4 \| F5\/4 G5\/4 A\/4/);
  });

  test("undone while the other types in a bar it added: that comes back with only theirs", () => {
    const { mine, theirs, meet } = two(MUSIC, firstWins);
    const before = mine.json();
    mine.session.setTimeSig(sig("3/4"));
    meet();
    typed(theirs, "5 A", "1/2", 2);
    mine.type("Ctrl+Z");
    expect(mine.json()).toEqual(before);
    meet();
    expect(mine.shown()).toBe("C5/1 | D5/4 E5/4 F5/4 G5/4 | _/2 A5/4");
    expect(mine.hints).toEqual(["othersWrote"]);
  });

  test("the other divides it again: the first waits for them, and then all is as it was", () => {
    const { mine, theirs, meet } = two(MUSIC, firstWins);
    const before = mine.json();
    mine.session.setTimeSig(sig("3/4"));
    meet();
    theirs.session.setTimeSig(sig("2/4"));
    meet();
    const later = mine.json();
    mine.type("Ctrl+Z");
    meet();
    expect(mine.json()).toEqual(later);
    theirs.type("Ctrl+Z");
    meet();
    mine.type("Ctrl+Z");
    meet();
    expect(mine.json()).toEqual(before);
  });

  test.each([["the same", "3/4"], ["another", "2/4"]])("both give it %s at once, and undo it: as it was", (_, timeSig) => {
    const { mine, theirs, meet } = two(MUSIC, firstWins);
    const before = mine.json();
    mine.session.setTimeSig(sig("3/4"));
    theirs.session.setTimeSig(sig(timeSig));
    meet();
    if (timeSig === "3/4") expect(mine.shown()).toBe(IN_THREE);
    for (let round = 0; round < 2; round++) {
      for (const each of [mine, theirs]) {
        if (each.session.canUndo) each.type("Ctrl+Z");
        meet();
      }
    }
    expect(mine.json()).toEqual(before);
  });

  test("a bar the other deletes in it, and undone by both in either order: as it was", () => {
    for (const firstUndoes of [true, false]) {
      const { mine, theirs, meet } = two(MUSIC, firstWins);
      const before = mine.json();
      mine.session.setTimeSig(sig("3/4"));
      meet();
      theirs.session.moveTo({ ...theirs.at("0"), barId: barIdsOf(theirs)[1]! });
      theirs.session.deleteBars();
      meet();
      for (let round = 0; round < 2; round++) {
        for (const each of firstUndoes ? [mine, theirs] : [theirs, mine]) {
          if (each.session.canUndo) each.type("Ctrl+Z");
          meet();
        }
      }
      expect(mine.shown()).toBe("C5/1 | D5/4 E5/4 F5/4 G5/4");
      expect(signatures(mine)).toBe(before.bars.map(() => "4/4").join(" "));
    }
  });

  test("what the other types in a bar that goes at that moment is not lost", () => {
    const { mine, theirs, meet } = two({ ...MUSIC, timeSig: sig("3/4"), bars: 4, given: ({ write }) => (write("C5/4 D5/4 E5/4"), write("F5/4 G5/4 A5/4", { bar: 1 })) }, firstWins);
    mine.session.setTimeSig(sig("4/4"));
    typed(theirs, "5 B", "0", 1);
    meet();
    expect(mine.shown()).toContain("B");
    mine.type("Ctrl+Z");
    meet();
    expect(mine.shown()).toContain("B");
    expect(signatures(mine)).toBe("3/4 3/4 3/4 3/4");
  });

  test.each<[bars: number, first: string, then: string, undone: string]>([
    [1, "3/4", "4/4", "C5/4 D5/4 E5/4 F5/4 | r/2 E5/4 _/4"],
    // The barline of 3/4 divides their rest, which is not stored then.
    [2, "3/4", "4/4", "C5/4 D5/4 E5/4 F5/4 | G5/4 A5/4 B5/4 C5/4 | _/2 E5/4 _/4"],
    [2, "5/4", "4/4", "C5/4 D5/4 E5/4 F5/4 | G5/4 A5/4 B5/4 C5/4 | r/2 E5/4 _/4"],
  ])("%i bars divided twice, to %s and %s, and undone twice after the other typed in the last one: all the music is there, theirs at its time", (bars, first, then, undone) => {
    const { mine, theirs, meet } = two(quarters(bars), firstWins);
    mine.session.setTimeSig(sig(first));
    mine.session.setTimeSig(sig(then));
    meet();
    typed(theirs, "6 0 5 E", "0", bars);
    meet();
    const written = mine.json();
    for (const key of ["Ctrl+Z", "Ctrl+Z"]) {
      mine.type(key);
      meet();
    }
    expect([mine.shown(), overfull(mine), mine.hints]).toEqual([undone, [], []]);
    for (const key of ["Ctrl+Y", "Ctrl+Y"]) {
      mine.type(key);
      meet();
    }
    expect(heardIn(mine.json())).toEqual(heardIn(written));
  });

  test("what the other wrote over and then wrote again as it was is not there twice once both divisions are done again", () => {
    const { mine, theirs, meet } = two(quarters(2), firstWins);
    mine.session.setTimeSig(sig("8/4"));
    mine.session.setTimeSig(sig("4/4"));
    meet();
    const both = (key: string): void => (mine.type(key), meet());
    both("Ctrl+Z");
    both("Ctrl+Z");
    typed(theirs, "5 C", "1/2", 1);
    meet();
    both("Ctrl+Y");
    both("Ctrl+Z");
    typed(theirs, "5 B", "1/2", 1);
    meet();
    const before = heardIn(mine.json());
    for (const key of ["Ctrl+Y", "Ctrl+Y", "Ctrl+Z", "Ctrl+Z"]) {
      both(key);
      expect(heardIn(mine.json())).toEqual(before);
    }
  });

  test("a bar the second of two divisions took out does not come back as both are undone and done again after the other wrote", () => {
    const { mine, theirs, meet } = two(quarters(2), firstWins);
    mine.session.setTimeSig(sig("3/4"));
    mine.session.setTimeSig(sig("5/4"));
    meet();
    typed(theirs, "5 E", "0", 0);
    meet();
    const written = [mine.shown(), signatures(mine)];
    for (const key of ["Ctrl+Z", "Ctrl+Z", "Ctrl+Y", "Ctrl+Y"]) {
      mine.type(key);
      meet();
    }
    expect([mine.shown(), signatures(mine)]).toEqual(written);
  });

  test("a pickup bar they made longer than the bars there were is none any more once it is undone: no bar holds too much", () => {
    const { mine, theirs, meet } = two({ parts: ["pitched"], bars: 3, timeSig: sig("2/4"), given: ({ write, doc, at }) => (write("C5/4"), write("D5/2", { bar: 1 }), toggleAnacrusis(doc, at("0"))) }, firstWins);
    mine.session.setTimeSig(sig("4/4"));
    meet();
    typed(theirs, "5 E F", "1/4", 0);
    meet();
    expect(mine.shown()).toMatch(/^C5\/4 E5\/4 F5\/4 \| D5\/2 _\/2/);
    mine.type("Ctrl+Z");
    meet();
    expect([mine.shown(), overfull(mine), mine.json().bars.some(({ anacrusis }) => anacrusis)]).toEqual(["C5/4 E5/4 | F5/4 D5/4 | ~D5/4 _/4", [], false]);
  });

  test("what the other typed where nothing was, before they saw it, stays at its time as they see it when it is undone", () => {
    const { mine, theirs, meet } = two({ parts: ["pitched"], bars: 4, given: "C5/4" }, firstWins);
    mine.session.setTimeSig(sig("3/4"));
    typed(theirs, "5 A", "0", 2);
    meet();
    expect(mine.shown()).toBe("C5/4 _/4 _/4 |  |  | A4/4 _/4 _/4 |  | ");
    const heard = heardIn(mine.json());
    mine.type("Ctrl+Z");
    meet();
    expect([mine.shown(), heardIn(mine.json())]).toEqual(["C5/4 _/4 _/2 |  | _/4 A4/4 _/2 | ", heard]);
  });

  test.each<[string, (each: Member) => void]>([
    ["deleted", ({ session }) => session.deleteBars()],
    ["added", ({ session }) => session.insertBar("after")],
  ])("a bar the other %s, undone after the division is, puts on no tie that note never had", (_, change) => {
    const { mine, theirs, meet } = two({ parts: ["pitched"], bars: 3, given: ({ write }) => ["G5/1", "F5/1", "G5/1"].forEach((beat, bar) => write(beat, { bar })) }, firstWins);
    const before = mine.json();
    mine.session.setTimeSig(sig("5/4"));
    meet();
    theirs.session.moveTo({ ...theirs.at("0"), barId: barIdsOf(theirs)[0]! });
    change(theirs);
    for (const each of [mine, theirs]) {
      meet();
      each.type("Ctrl+Z");
    }
    meet();
    expect(mine.json()).toEqual(before);
  });
});

test("a step made in music divided long ago can be undone though the server drops what is out of the score since", () => {
  const { mine, theirs, meet } = two();
  mine.session.setTimeSig(sig("3/4"));
  meet();
  const divided = mine.json();
  typed(theirs, "5 A", "1/2", 2);
  dropTakenOut(mine.doc, Date.now() + 1000);
  meet();
  expect(theirs.session.canUndo).toBe(true);
  theirs.type("Ctrl+Z");
  expect(theirs.json()).toEqual(divided);
});

test.each<[string, unknown]>([
  ["no bars it divided", { at: 1 }],
  ["none for the last", { at: 1, from: "a", last: null }],
  ["a text for the last", { at: 1, from: "a", last: "abc" }],
  ["a time that is none", { at: Infinity, from: "", last: ["z"] }],
  ["nothing at all", null],
])("a division another client wrote that says %s is passed over: what a member does can be undone", (_, mark) => {
  const mine = member(MUSIC);
  divisionsOf(mine.doc).set("theirs", mark);
  const before = mine.json();
  mine.type("N 5 A Esc");
  mine.session.insertBar("after");
  expect(mine.json()).not.toEqual(before);
  mine.type("Ctrl+Z Ctrl+Z");
  expect(mine.json()).toEqual(before);
});

test("a version restored after it, all undone: just what there was", () => {
  const mine = member(MUSIC);
  const first = mine.json();
  mine.session.setTimeSig(sig("3/4"));
  const divided = mine.json();
  mine.session.replaceScore(first);
  expect(mine.json()).toEqual(first);
  undoEach(mine.session, mine.json, [divided, first]);
});

test.each([["2/4", "3/4"], ["3/4", "5/4"], ["3/4", "8/4"], ["2/4", "8/4"]])("divided into %s and %s and a version restored, two steps undone and done again: just what there was", (first, then) => {
  const mine = member(quarters(2));
  const version = mine.json();
  for (const timeSig of [first, then]) mine.session.setTimeSig(sig(timeSig));
  mine.session.replaceScore(version);
  for (let round = 0; round < 2; round++) {
    mine.type("Ctrl+Z Ctrl+Z Ctrl+Y Ctrl+Y");
    expect(mine.json()).toEqual(version);
  }
});

const RUNS = 40;
const TIME_SIGNATURES = ["2/4", "3/4", "4/4", "5/4", "6/8", "8/4", "7/8"];
const pickOf = (random: () => number) => <T,>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;

/** Do it for many seeds, which are fixed: one that failed fails again, and says what was done. */
function everySeed(run: (seed: number, trail: string[]) => void): void {
  for (let seed = 1; seed <= RUNS; seed++) {
    const trail: string[] = [];
    try {
      run(seed, trail);
    } catch (error) {
      throw new Error(`seed ${seed}: ${trail.join(", ")}`, { cause: error });
    }
  }
}

test("alone, whatever is done: some steps undone and all done again is what there was", () => {
  everySeed((seed, trail) => {
    const random = randomOf(seed);
    const pick = pickOf(random);
    const mine = member({ ...quarters(2), bars: 3 });
    const { session, json } = mine;
    const versions = [json()];
    const inBar = (bar: number) => session.moveTo({ ...session.cursor!, barId: barIdsOf(mine)[bar]!, at: "0" });
    const backAndAgain = (steps: number): void => {
      const before = json();
      for (let step = 0; step < steps && session.canUndo; step++) session.run({ effect: "undo" });
      while (session.canRedo) session.run({ effect: "redo" });
      expect(json()).toEqual(before);
    };
    const acts: Record<string, () => unknown> = {
      divide: () => session.setTimeSig(sig(pick(TIME_SIGNATURES))),
      restore: () => session.replaceScore(pick(versions)),
      type: () => (inBar(Math.floor(random() * json().bars.length)), mine.type(`N ${pick(["4", "5", "6", "7"])} ${pick(["C", "D", "A"])} Esc`)),
      "delete a bar": () => (inBar(Math.floor(random() * json().bars.length)), session.deleteBars()),
      pickup: () => (inBar(0), session.toggleAnacrusis()),
      "back and again": () => backAndAgain(1 + Math.floor(random() * 6)),
    };
    for (let turn = 0; turn < 12; turn++) {
      const name = pick(["divide", "divide", "divide", ...Object.keys(acts)]);
      trail.push(name);
      acts[name]!();
      versions.push(json());
    }
    backAndAgain(Infinity);
    while (session.canUndo) session.run({ effect: "undo" });
    expect(json()).toEqual(versions[0]);
  });
});

test("while another types in the music, seeing it each time: divided, undone or done again, all of it is heard as it was", () => {
  everySeed((seed, trail) => {
    const random = randomOf(seed);
    const pick = pickOf(random);
    const hasPickup = random() < 0.3;
    const { mine, theirs, meet } = two(hasPickup ? { ...quarters(2), given: (score) => (score.write("C5/4 D5/4 E5/4 F5/4"), score.write("G5/4 A5/4 B5/4 C5/4", { bar: 1 }), toggleAnacrusis(score.doc, score.at("0"))) } : quarters(2), random() < 0.5);
    const shape = signatures(mine);
    const act = (name: string, run: () => void): void => {
      trail.push(name);
      const before = heardIn(mine.json());
      run();
      meet();
      expect(heardIn(mine.json())).toEqual(before);
      expect(flagsOf(readScore(mine.doc).score)).toEqual([]);
      expect(new Set(signatures(mine).split(" ")).size).toBe(1);
      expect(mine.hints).not.toContain("othersWrote");
    };
    for (let turn = 0; turn < 14; turn++) {
      const chance = random();
      const timeSig = pick(TIME_SIGNATURES);
      if (chance < 0.35) act(timeSig, () => (mine.session.moveTo({ ...mine.session.cursor!, barId: barIdsOf(mine)[0]!, at: "0" }), mine.session.setTimeSig(sig(timeSig))));
      else if (chance < 0.7) act(chance < 0.6 ? "undo" : "redo", () => mine.session.run({ effect: chance < 0.6 ? "undo" : "redo" }));
      else {
        trail.push("they type");
        const bar = Math.floor(random() * theirs.json().bars.length);
        if (chance < 0.95) typed(theirs, `${pick(["4", "5"])} ${pick(["C", "E", "A"])}`, pick(["0", "1/4", "1/2", "3/4"].filter((place) => positionOf(place)! < barLength(theirs.json().bars[bar]!.timeSig))), bar);
        else theirs.session.run({ effect: "undo" });
        meet();
      }
    }
    while (mine.session.canUndo) act("undo", () => void mine.session.run({ effect: "undo" }));
    expect(signatures(mine).startsWith(shape)).toBe(true);
    while (mine.session.canRedo) act("redo", () => void mine.session.run({ effect: "redo" }));
  });
});
