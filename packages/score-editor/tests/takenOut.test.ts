// Bars and parts deleted, and what a restored version replaced, come back whatever the others did
// meanwhile (docs/spec/commands.md, sections 8 and 9): two members and the server, each with a copy
// of the score, which hand each other what they did when told to.
import { allBars, allParts, contentOf, docToJson, dropTakenOut, flagsOf, readScore, type ScoreJSON } from "@studio/score-model";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import { another, keyOf, member, type Member, type MemberOptions, upkeep } from "./support";

const MUSIC: MemberOptions = { parts: ["pitched", "fretted"], bars: 3, given: ({ write }) => (write("C5/4 D5/4 E5/2"), write("F5/1", { bar: 1 }), write("s1=5/4", { part: 1, bar: 1 })) };

/** Two members and the server; `meet` hands everything round until all have the same. */
function together(options: MemberOptions = MUSIC) {
  const mine = member(options);
  const theirs = another(mine);
  const server = another(mine);
  // The server's copy hands what `mine` has done on to `theirs`, and back.
  const viaServer = another(theirs);
  const meet = (): void => {
    for (let round = 0; round < 2; round++) {
      server.receive();
      viaServer.receive();
      hand(viaServer, server);
      upkeep(server.doc);
      server.send();
      hand(server, viaServer);
      viaServer.send();
    }
    for (const each of [theirs, server]) expect(each.json()).toEqual(mine.json());
    expect(readScore(mine.doc).invalid).toEqual([]);
  };
  const turn = (each: Member, act: string | (() => void)): void => {
    if (typeof act === "string") each.type(act);
    else act();
    meet();
  };
  return { mine, theirs, server, meet, turn };
}

function hand(from: Member, to: Member): void {
  Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), "remote");
}

/** All orders of some things. */
const ordersOf = <T,>(all: readonly T[]): T[][] => (all.length === 0 ? [[]] : all.flatMap((first, at) => ordersOf(all.filter((_, index) => index !== at)).map((rest) => [first, ...rest])));

describe("a bar one deletes and a part another does", () => {
  test.each(ordersOf(["bar", "part"] as const))("come back whole on every page, one opened since too, undone %s first", (...order) => {
    const { mine, theirs, meet, turn } = together();
    const before = mine.json();
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    mine.session.deleteBars();
    theirs.session.deletePart(theirs.partIds[0]!);
    meet();
    const opened = another(mine);
    for (const what of order) turn(what === "bar" ? mine : theirs, "Ctrl+Z");
    opened.receive();
    for (const each of [mine, opened]) expect(each.json()).toEqual(before);
    expect([...mine.hints, ...theirs.hints]).toEqual([]);
  });

  test("deleted by both at once, they come back once one undoes it, or both do", () => {
    for (const undoes of [["mine"], ["theirs"], ["mine", "theirs"], ["theirs", "mine"]] as const) {
      const members = together();
      const { mine, theirs, meet, turn } = members;
      const before = mine.json();
      for (const each of [mine, theirs]) {
        each.session.deleteBars();
        each.session.deletePart(each.partIds[1]!);
      }
      meet();
      expect(mine.json()).not.toEqual(before);
      for (const who of undoes) turn(members[who], "Ctrl+Z Ctrl+Z");
      expect(mine.json()).toEqual(before);
    }
  });

  test("a deletion done again where another has deleted it since is theirs alone: it is back once they undo it", () => {
    const { mine, theirs, turn } = together();
    const before = mine.json();
    turn(mine, () => mine.session.deletePart(mine.partIds[0]!));
    turn(mine, "Ctrl+Z");
    turn(theirs, () => theirs.session.deletePart(theirs.partIds[0]!));
    turn(mine, "Ctrl+Y");
    turn(theirs, "Ctrl+Z");
    expect(mine.json()).toEqual(before);
  });

  test("a bar a version brought back that another has deleted since stays theirs to bring back when the version is undone and done again", () => {
    const { mine, theirs, server, meet, turn } = together();
    const version = mine.json();
    turn(mine, () => mine.session.deleteBars());
    turn(mine, () => mine.session.replaceScore({ ...version, title: "Restored" }));
    const away = another(mine);
    away.session.moveTo(away.at("0", { voice: "0:1" }));
    away.type("N A Esc");
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, () => theirs.session.deleteBars());
    const deleted = mine.json();
    turn(mine, "Ctrl+Z");
    turn(mine, "Ctrl+Y");
    expect(mine.json()).toEqual(deleted);
    turn(mine, "Ctrl+Z");
    const undone = mine.json();
    // What a third wrote in it meanwhile goes with it: it is out as they deleted it, not as the version was undone.
    hand(away, server);
    meet();
    expect(mine.json()).toEqual(undone);
    turn(mine, "Ctrl+Y");
    turn(theirs, "Ctrl+Z");
    expect(mine.json()).toMatchObject({ title: "Restored", bars: version.bars });
    expect(mine.shown({ voice: "0:1" })).toBe("A4/4 _/4 _/2 |  | ");
  });

  test("a bar one deletes again and again while another restores it and undoes that goes and comes with the step last done", () => {
    const { mine, theirs, turn } = together();
    const before = mine.json();
    turn(mine, () => mine.session.deleteBars());
    const deleted = mine.json();
    turn(theirs, () => theirs.session.replaceScore(before));
    turn(mine, () => mine.session.deleteBars());
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(before);
    turn(theirs, "Ctrl+Z");
    expect(mine.json()).toEqual(deleted);
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(before);
  });
});

describe("what another member sends into a bar or a part while it goes", () => {
  type Taking = [string, (mine: Member) => void, where: { part?: number; bar?: number }];
  const DELETED: Taking[] = [
    ["a bar", (mine) => (mine.session.moveTo(mine.at("0", { bar: 1 })), mine.session.deleteBars()), { bar: 1 }],
    ["a part", (mine) => void mine.session.deletePart(mine.partIds[0]!), { bar: 1 }],
  ];
  test.each(DELETED)("%s deleted: it stays out, nobody is told, and undoing that brings all of it back", (_, remove, where) => {
    const { mine, theirs, meet, turn } = together();
    const before = mine.json();
    theirs.session.moveTo(theirs.at("1/2", { voice: "0:1", ...where }));
    theirs.type("N 5 A");
    const written = theirs.json();
    remove(mine);
    const deleted = mine.json();
    meet();
    expect(mine.json()).toEqual(deleted);
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(written);
    expect([...mine.hints, ...theirs.hints]).toEqual([]);
    turn(theirs, "Ctrl+Z");
    expect(mine.json()).toEqual(before);
  });

  const ADDED: [string, add: (mine: Member) => void, write: (theirs: Member) => void][] = [
    ["a bar", (mine) => mine.session.insertBar("after"), (theirs) => (theirs.session.moveTo({ ...theirs.at("0"), barId: theirs.json().bars[1]!.id }), theirs.type("N C"))],
    ["a bar, its tempo set", (mine) => mine.session.insertBar("after"), (theirs) => (theirs.session.moveTo({ ...theirs.at("0"), barId: theirs.json().bars[1]!.id }), theirs.session.setTempo(90))],
    ["a part", (mine) => mine.session.addPart("vocals"), (theirs) => (theirs.session.moveTo({ ...theirs.at("0"), partId: theirs.json().parts[2]!.id }), theirs.type("N C"))],
  ];
  test.each(ADDED)("%s added, and that undone: it comes back with what they wrote, though both have gone, and whoever undid it is told once", (_, add, write) => {
    const { mine, theirs, server, meet, turn } = together();
    const third = another(mine);
    turn(mine, () => add(mine));
    write(theirs);
    const written = theirs.json();
    mine.type("Ctrl+Z");
    expect(mine.json()).not.toEqual(written);
    meet();
    expect(mine.json()).toEqual(written);
    expect([mine.hints, theirs.hints, server.hints]).toEqual([["othersWrote"], [], []]);
    turn(theirs, () => theirs.session.setTitle("Later"));
    expect(mine.hints).toEqual(["othersWrote"]);
    third.receive();
    expect(third.json()).toEqual(mine.json());
  });

  test("a bar that comes back between two notes tied over it leaves the second a note of its own", () => {
    const { mine, theirs, meet, turn } = together({ parts: ["pitched"], given: ({ write }) => (write("C5/1"), write("~C5/1", { bar: 1 })) });
    turn(mine, () => mine.session.insertBar("after"));
    theirs.session.moveTo({ ...theirs.at("0"), barId: theirs.json().bars[1]!.id });
    theirs.type("N D");
    mine.type("Ctrl+Z");
    expect(mine.shown()).toBe("C5/1 | ~C5/1");
    meet();
    expect(mine.shown()).toBe("C5/1 | D5/4 _/4 _/2 | C5/1");
  });

  test("a part that was brought back, taken out again by undoing that, comes back for what they wrote in it", () => {
    const { mine, theirs, meet, turn } = together();
    const [version, music] = [mine.json(), mine.shown()];
    turn(theirs, () => theirs.session.deletePart(theirs.partIds[0]!));
    turn(mine, () => mine.session.replaceScore(version));
    theirs.session.moveTo(theirs.at("0", { voice: "0:1" }));
    theirs.type("N A");
    mine.type("Ctrl+Z");
    meet();
    expect(mine.shown({ voice: "0:1" })).toMatch(/A4/);
    expect(mine.shown()).toBe(music);
    expect(mine.hints).toEqual(["othersWrote"]);
  });
});

test("a step typed in a bar another deleted waits, and the one before it is undone; it can be undone once the bar is back", () => {
  const { mine, theirs, turn } = together();
  turn(mine, () => mine.session.setTitle("first"));
  mine.session.moveTo(mine.at("0", { bar: 2 }));
  turn(mine, "N C");
  const typed = mine.shown();
  theirs.session.moveTo(theirs.at("0", { bar: 2 }));
  const told: boolean[] = [];
  mine.session.onHistory(({ canUndo }) => told.push(canUndo));
  turn(theirs, () => theirs.session.deleteBars());
  turn(mine, "Ctrl+Z");
  expect(mine.json().title).toBe("Demo");
  expect([mine.session.canUndo, ...told]).toEqual([false, false]);
  turn(theirs, "Ctrl+Z");
  expect(mine.shown()).toBe(typed);
  expect(told).toEqual([false, true]);
  turn(mine, "Ctrl+Z");
  expect(mine.shown({ bar: 2 })).not.toBe(typed);
});

test("a part taken out while another adds a bar, or a bar while they add a part, comes back with a place for it before the server makes any", () => {
  const { mine, theirs, meet } = together();
  mine.session.deletePart(mine.partIds[1]!);
  meet();
  theirs.session.appendBar();
  theirs.sync();
  mine.type("Ctrl+Z");
  const last = mine.json().bars.at(-1)!.id;
  expect(contentOf(allParts(mine.doc).get(mine.partIds[1]!)!).has(last)).toBe(true);
  mine.session.deleteBars();
  theirs.receive();
  theirs.session.addPart("vocals");
  theirs.sync();
  mine.type("Ctrl+Z");
  for (const part of allParts(mine.doc).values()) for (const barId of allBars(mine.doc).keys()) expect(contentOf(part).has(barId)).toBe(true);
});

describe("versions two members restore, one over the other", () => {
  /** The score, the two versions of it, and two members who have restored one each, the second over the first. */
  function restoring() {
    const { mine } = together();
    const before = mine.json();
    const versions: ScoreJSON[] = [];
    mine.session.setTitle("A");
    mine.session.deletePart(mine.partIds[1]!);
    versions.push(mine.json());
    mine.type("Ctrl+Z Ctrl+Z");
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    mine.session.deleteBars();
    mine.type("N G Esc");
    mine.session.addPart("vocals");
    versions.push(mine.json());
    while (mine.session.canUndo) mine.type("Ctrl+Z");
    expect(mine.json()).toEqual(before);
    return () => {
      const first = another(mine);
      const second = another(first);
      first.session.replaceScore(versions[0]);
      second.receive();
      second.session.replaceScore(versions[1]);
      second.sync();
      expect(first.json()).toEqual(versions[1]);
      return { first, second, sync: second.sync, versions, before, json: first.json };
    };
  }

  const TURNS = (["first", "second"] as const).flatMap((who) => ["Ctrl+Z", "Ctrl+Y"].map((keys) => ({ who, keys })));
  /** All the turns there are, so many one after the other. */
  const trailsOf = (length: number): (typeof TURNS)[] => (length === 0 ? [[]] : trailsOf(length - 1).flatMap((trail) => TURNS.map((turn) => [...trail, turn])));

  test.each(TURNS)("undone and done again in any order, $who $keys first, the score is the version restored last of those that stand, else the one before them", (turn) => {
    const restored = restoring();
    for (const rest of trailsOf(3)) {
      const { sync, versions, before, json, ...members } = restored();
      const trail = [turn, ...rest];
      const says = trail.map(({ who, keys }) => `${who} ${keys}`).join(", ");
      for (const { who, keys } of trail) {
        members[who].session.press(keyOf(keys));
        sync();
        expect([before, ...versions], says).toContainEqual(json());
      }
      for (const who of ["first", "second", "first"] as const) {
        members[who].session.press(keyOf("Ctrl+Z"));
        sync();
      }
      expect(json(), says).toEqual(before);
      expect([members.first.session.canUndo, members.second.session.canUndo]).toEqual([false, false]);
    }
  });

  test.each(ordersOf(["mine", "theirs"] as const))("a part one takes out while another brings it back is there once both have undone all, %s first", (...order) => {
    // Of two versions restored at once either may be the one the score names: that of the higher client id.
    for (const higher of ["mine", "theirs"] as const) {
      const { meet, turn, ...members } = together();
      const { mine, theirs } = members;
      members[higher].doc.clientID = 2 ** 32 - 1;
      members[higher === "mine" ? "theirs" : "mine"].doc.clientID = 1;
      const version = mine.json();
      turn(mine, () => mine.session.deletePart(mine.partIds[0]!));
      mine.session.replaceScore({ ...mine.json(), title: "Without" });
      theirs.session.replaceScore(version);
      meet();
      for (const who of [...order, ...order]) while (members[who].session.canUndo) turn(members[who], "Ctrl+Z");
      expect(mine.json()).toEqual(version);
    }
  });

  test("one undone while another restores over it holds nothing up: once that is undone too, what was done before them can be", () => {
    const { mine, theirs, meet, turn } = together();
    const version = mine.json();
    turn(mine, () => mine.session.deleteBars());
    turn(theirs, () => theirs.session.replaceScore(version));
    theirs.type("Ctrl+Z");
    mine.session.replaceScore(version);
    meet();
    turn(mine, "Ctrl+Z Ctrl+Z");
    expect(mine.json()).toEqual(version);
  });

  test("nor what others wrote over, once both are undone", () => {
    const { mine, theirs, meet, turn } = together();
    const version = mine.json();
    turn(mine, "Home Shift+→ Delete");
    expect(mine.shown()).toBe("r/4 r/4 E5/2 | F5/1 | ");
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, "N 5 A Esc");
    turn(theirs, () => theirs.session.replaceScore(version));
    theirs.type("Ctrl+Z");
    mine.session.replaceScore(version);
    meet();
    turn(mine, "Ctrl+Z");
    expect(mine.session.canUndo).toBe(true);
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("A4/4 D5/4 E5/2 | F5/1 | ");
  });

  test("a step made on one that was undone since, and that a third wrote over, holds nothing up either", () => {
    const { mine, theirs, server, turn } = together();
    turn(theirs, () => theirs.session.replaceScore({ ...theirs.json(), title: "Restored" }));
    turn(mine, "Home Shift+→ Delete");
    server.session.moveTo(server.at("0"));
    turn(server, "N 5 C Esc");
    expect(mine.shown()).toBe("C5/4 r/4 E5/2 | F5/1 | ");
    turn(theirs, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("C5/4 D5/4 E5/2 | F5/1 | ");
  });

  test("the first waits though the second left all of it, for what they wrote in what it brought back", () => {
    const { mine, theirs, turn } = together();
    const version = mine.json();
    turn(mine, () => mine.session.deletePart(mine.partIds[0]!));
    turn(mine, () => mine.session.replaceScore(version));
    theirs.session.moveTo(theirs.at("0", { voice: "0:1" }));
    turn(theirs, "N A Esc");
    const written = theirs.json();
    turn(theirs, () => theirs.session.setTitle("Theirs"));
    turn(theirs, () => theirs.session.replaceScore(written));
    expect(mine.session.canUndo).toBe(false);
    turn(theirs, "Ctrl+Z");
    expect(mine.session.canUndo).toBe(true);
  });

  test("a deletion undone while a version another restored holds the part does not come back once they undo that; the step before it is undone with it", () => {
    const { mine, theirs, turn } = together();
    const version = mine.json();
    const [part] = mine.partIds;
    turn(theirs, () => theirs.session.deletePart(part!));
    turn(theirs, () => theirs.session.replaceScore(version));
    turn(theirs, "Ctrl+Z");
    turn(mine, () => mine.session.replaceScore(version));
    turn(mine, () => mine.session.setTitle("Mine"));
    turn(mine, () => mine.session.deletePart(part!));
    turn(theirs, "Ctrl+Y");
    expect(mine.json()).toEqual({ ...version, title: "Mine" });
    turn(mine, "Ctrl+Z");
    expect(mine.json()).toEqual(version);
    turn(theirs, "Ctrl+Z");
    expect(mine.json()).toEqual(version);
  });

  test("the first waits for the second to be undone", () => {
    const { first, second, sync, versions, before, json } = restoring()();
    expect(first.session.canUndo).toBe(false);
    second.type("Ctrl+Z");
    sync();
    expect(json()).toEqual(versions[0]);
    first.type("Ctrl+Z");
    sync();
    expect(json()).toEqual(before);
  });
});

test("what another typed in a version restored stays when that is undone, and the rest is as before it", () => {
  const { mine, theirs, turn } = together();
  const version = mine.json();
  mine.session.moveTo(mine.at("0", { bar: 1 }));
  turn(mine, () => mine.session.deleteBars());
  turn(mine, () => mine.session.setTitle("Now"));
  const before = mine.json();
  turn(mine, () => mine.session.replaceScore(version));
  theirs.session.moveTo(theirs.at("0", { voice: "0:1" }));
  turn(theirs, "N A");
  turn(mine, "Ctrl+Z");
  expect(mine.json().title).toBe("Now");
  expect(mine.json().bars).toEqual(before.bars);
  expect(mine.shown()).toBe("C5/4 D5/4 E5/2 | ");
  expect(mine.shown({ voice: "0:1" })).toMatch(/A4/);
  turn(theirs, "Ctrl+Z");
  expect(mine.json()).toEqual(before);
});

test("a part a version brought back stays for what another wrote in it since, whole, with what the version had taken away in it", () => {
  const { mine, theirs, turn } = together();
  const version = mine.json();
  theirs.session.moveTo(theirs.at("0", { voice: "0:1" }));
  turn(theirs, "N A Esc");
  turn(mine, () => mine.session.deletePart(mine.partIds[0]!));
  turn(mine, () => mine.session.replaceScore(version));
  expect(mine.shown({ voice: "0:1" })).toBe(" |  | ");
  theirs.session.moveTo(theirs.at("0", { voice: "0:1", bar: 2 }));
  turn(theirs, "N G");
  turn(mine, "Ctrl+Z");
  expect(mine.hints).toEqual(["othersWrote"]);
  expect(mine.shown({ voice: "0:1" })).toBe("A4/4 _/4 _/2 |  | G4/4 _/4 _/2");
});

test("what the server dropped for good is passed over, and the step before it undone", () => {
  const { mine, theirs, server, turn } = together();
  turn(mine, () => mine.session.setTitle("first"));
  turn(mine, () => mine.session.insertBar("after"));
  turn(mine, "Ctrl+Z");
  turn(mine, () => mine.session.deleteBars());
  turn(mine, () => mine.session.deletePart(mine.partIds[1]!));
  dropTakenOut(server.doc, Date.now() + 1000);
  turn(theirs, () => theirs.session.setTempo(90));
  const left = mine.json();
  turn(mine, "Ctrl+Z");
  expect(mine.json()).toEqual({ ...left, title: "Demo" });
  expect(mine.session.canUndo).toBe(false);
  expect(docToJson(server.doc)).toEqual(mine.json());
  expect([...mine.hints, ...theirs.hints]).toEqual([]);
});

describe("a step undone while a bar or a part it is in is out of the score", () => {
  const IN_SEVEN_EIGHT: MemberOptions = { bars: 2, timeSig: { numerator: 7, denominator: 8 } };
  const MUSIC_THERE = "s1=5/2 s1=7/4.";

  /** The score once the step is undone and once `undone` is too: when another member takes something out before the step is undone and puts it back after, and when they do not. */
  function eachWay(options: MemberOptions, acts: (members: ReturnType<typeof together>) => void, takeOut: (theirs: Member) => void, undone: (members: ReturnType<typeof together>) => void, outs = 1) {
    return [true, false].map((isOut) => {
      const members = together(options);
      const third = another(members.mine);
      acts(members);
      const meet = () => (third.sync(), members.meet());
      if (isOut) {
        meet();
        takeOut(third);
        meet();
      }
      members.turn(members.mine, "Ctrl+Z");
      for (let each = 0; isOut && each < outs; each++) {
        meet();
        third.type("Ctrl+Z");
        meet();
      }
      expect(flagsOf(members.mine.json())).toEqual([]);
      const shown = () => members.mine.parts.map((_, part) => members.mine.shown({ part }));
      const after = [shown()];
      undone(members);
      return [...after, shown()];
    });
  }

  test("gives way there too to what another wrote in its time since, as it does in the score", () => {
    const [out, there] = eachWay(
      { ...IN_SEVEN_EIGHT, given: MUSIC_THERE },
      ({ mine, theirs, turn }) => {
        // Over the barline: what of it is in the next bar is seen, so it is the step undone though the first is deleted.
        turn(mine, "→ Shift+6");
        expect(mine.shown()).toBe("s1=5/2 s1=7/4 ~s1=7/8 | ~s1=7/8 _/8 _/4 _/4 _/8");
        theirs.session.moveTo(theirs.at("3/4", { line: 2 }));
        turn(theirs, "0");
      },
      (third) => (third.session.moveTo(third.at("0")), third.session.deleteBars()),
      ({ theirs, turn }) => turn(theirs, "Ctrl+Z"),
    );
    expect(out![0]).toEqual(["s1=5/2 s1=7/4 s2=0/8 | "]);
    expect(out).toEqual(there);
  });

  test("so it does in a part", () => {
    const [out, there] = eachWay(
      { ...IN_SEVEN_EIGHT, parts: ["fretted", "fretted"], given: ({ write }) => (write(MUSIC_THERE), write(MUSIC_THERE, { part: 1 })) },
      ({ mine, theirs, turn }) => {
        mine.session.moveTo(mine.at("1/2"));
        mine.session.moveTo(mine.at("1/2", { part: 1 }), { extend: true });
        turn(mine, "Shift+5");
        expect([mine.shown(), mine.shown({ part: 1 })]).toEqual(["s1=5/2 s1=7/4 _/8 | ", "s1=5/2 s1=7/4 _/8 | "]);
        theirs.session.moveTo(theirs.at("3/4", { part: 1, line: 2 }));
        turn(theirs, "0");
      },
      (third) => third.session.deletePart(third.partIds[1]!),
      ({ theirs, turn }) => turn(theirs, "Ctrl+Z"),
    );
    expect(out![0]).toEqual(["s1=5/2 s1=7/4. | ", "s1=5/2 s1=7/4 s2=0/8 | "]);
    expect(out).toEqual(there);
  });

  test("a tie that comes back in a part and goes on from nothing any more is taken off there too", () => {
    const [out, there] = eachWay(
      { parts: ["fretted", "fretted"], given: ({ write }) => [0, 1].forEach((part) => write("s1=5/1 ~s1=5/4", { part })) },
      ({ mine, theirs, turn }) => {
        expect(mine.shown({ part: 1 })).toBe("s1=5/1 | ~s1=5/4 _/4 _/2");
        turn(mine, () => mine.session.insertBar("after"));
        expect(mine.shown({ part: 1 })).toBe("s1=5/1 |  | s1=5/4 _/4 _/2");
        theirs.session.moveTo(theirs.at("0", { part: 1 }));
        turn(theirs, "7");
      },
      (third) => third.session.deletePart(third.partIds[1]!),
      () => undefined,
    );
    expect(out![0]).toEqual(["s1=5/1 | ~s1=5/4 _/4 _/2", "s1=7/1 | s1=5/4 _/4 _/2"]);
    expect(out).toEqual(there);
  });

  test("and to what the member themself wrote there since, which waits for the bar to be back", () => {
    const { mine, theirs, turn } = together({ ...IN_SEVEN_EIGHT, given: MUSIC_THERE });
    turn(mine, "→ Shift+6");
    mine.session.moveTo(mine.at("3/4", { line: 2 }));
    turn(mine, "0");
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, () => theirs.session.deleteBars());
    turn(mine, "Ctrl+Z");
    expect(mine.session.canUndo).toBe(false);
    turn(theirs, "Ctrl+Z");
    expect(mine.shown()).toBe("s1=5/2 s1=7/4 s2=0/8 | ");
    expect(flagsOf(mine.json())).toEqual([]);
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe("s1=5/2 s1=7/4 r/8 | ");
    expect(mine.session.canUndo).toBe(false);
  });

  test("a tie that comes back between two bars that are both out stays", () => {
    const [out, there] = eachWay(
      { bars: 3, given: ({ write }) => (write("s1=5/1 ~s1=5/1"), write("s1=5/1", { bar: 2 })) },
      ({ mine, turn }) => {
        turn(mine, () => mine.session.insertBar("after"));
        expect(mine.shown()).toBe("s1=5/1 |  | s1=5/1 | s1=5/1");
      },
      (third) => {
        third.session.moveTo(third.at("0"));
        third.session.deleteBars();
        third.session.moveTo(third.at("0", { bar: 1 }));
        third.session.deleteBars();
      },
      () => undefined,
      2,
    );
    expect(out![0]).toEqual(["s1=5/1 | ~s1=5/1 | s1=5/1"]);
    expect(out).toEqual(there);
  });

  test("what gives way at the end of a bar takes the tie off the note after it, though that bar is out too, and off no other", () => {
    const [out, there] = eachWay(
      { bars: 4, given: ({ write }) => (write("s2=9/2 s1=5/2"), write("~s1=5/1", { bar: 1 }), write("~s1=5/1", { bar: 2 }), write("s1=9/1", { bar: 3 })) },
      ({ mine, theirs, turn }) => {
        mine.session.moveTo(mine.at("0"));
        mine.session.moveTo(mine.at("0", { bar: 3 }), { extend: true });
        turn(mine, "Delete");
        theirs.session.moveTo(theirs.at("0", { line: 2 }));
        turn(theirs, "N Shift+7 0");
        expect(theirs.shown()).toBe("s2=0/1 |  |  | ");
      },
      (third) => {
        third.session.moveTo(third.at("0"));
        third.session.moveTo(third.at("0", { bar: 1 }), { extend: true });
        third.session.deleteBars();
      },
      () => undefined,
    );
    expect(out![0]).toEqual(["s2=0/1 | s1=5/1 | ~s1=5/1 | s1=9/1"]);
    expect(out).toEqual(there);
  });

  test.each([0, 1])("beats a time signature left behind give way when they come back, with bar %i out", (bar) => {
    const [out, there] = eachWay(
      { bars: 2, given: ({ write }) => (write("s1=5/2 s1=6/2"), write("s1=7/2 s1=8/2", { bar: 1 })) },
      ({ mine, theirs, turn }) => {
        turn(mine, () => mine.session.setTimeSig({ numerator: 3, denominator: 4 }));
        expect(mine.shown()).toBe("s1=5/2 s1=6/4 | ~s1=6/4 s1=7/2 | s1=8/2 _/4");
        theirs.session.moveTo(theirs.at("1/4", { bar: 1 }));
        turn(theirs, "3");
      },
      (third) => (third.session.moveTo(third.at("0", { bar })), third.session.deleteBars()),
      () => undefined,
    );
    // With a bar out the music is not divided back as it was (section 8): what comes back only makes room.
    expect(there![0]).toEqual(["s1=5/2 s1=6/2 | s1=3/2 s1=8/2"]);
    expect(out![0]).toEqual(["s1=5/2 s1=6/2 | s1=7/4 s1=3/2 s1=8/4"]);
  });

  test("a note after what gave way in a bar that is out is judged by that bar, not by one before it", () => {
    const [out, there] = eachWay(
      { bars: 3, given: "s1=5/1 ~s1=5/1 ~s1=5/1" },
      ({ mine, theirs, turn }) => {
        mine.session.moveTo(mine.at("0", { bar: 1 }));
        turn(mine, "Shift+5");
        theirs.session.moveTo(theirs.at("1/2", { bar: 1, line: 2 }));
        turn(theirs, "N Shift+6 7 Esc");
      },
      (third) => {
        third.session.moveTo(third.at("0"));
        third.session.moveTo(third.at("0", { bar: 1 }), { extend: true });
        third.session.deleteBars();
      },
      () => undefined,
    );
    expect(out![0]).toEqual(["s1=5/1 | ~s1=5/2 s2=7/2 | s1=5/1"]);
    expect(out).toEqual(there);
  });

  test("a tie that comes back there stays while a later step of the member on the note before it waits", () => {
    const { mine, theirs, turn } = together({ parts: ["fretted", "fretted"], bars: 3, given: "s1=9/1 s1=5/1 ~s1=5/1" });
    const before = mine.shown();
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    turn(mine, () => mine.session.insertBar("after"));
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    turn(mine, "Shift+5");
    turn(theirs, () => theirs.session.deletePart(theirs.partIds[0]!));
    turn(mine, "Ctrl+Z");
    turn(theirs, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.shown()).toBe(before);
  });

  test("a beat cut there for a later step of the member that waits is changed whole once that is undone", () => {
    const { mine, theirs, turn } = together({ ...IN_SEVEN_EIGHT, given: "s1=5/2 s1=5/4. ~s1=5/4. s1=5/2" });
    mine.session.moveTo(mine.at("1/2"));
    mine.session.moveTo(mine.at("0", { bar: 1 }), { extend: true });
    turn(mine, "Q");
    expect(mine.shown()).toBe("s1=5/2 s1=5/8. ~s1=5/8. | _/4 _/8 s1=5/2");
    mine.session.moveTo(mine.at("1/2"));
    turn(mine, "ArrowUp");
    theirs.session.moveTo(theirs.at("0"));
    turn(theirs, () => theirs.session.deleteBars());
    turn(mine, "Ctrl+Z");
    turn(theirs, "Ctrl+Z");
    turn(mine, "Ctrl+Z");
    expect(mine.session.canUndo).toBe(false);
    expect(mine.shown()).toBe("s1=5/2 s1=5/8 ~s1=5/16 ~s1=5/8. | s1=5/4. s1=5/2");
    expect(flagsOf(mine.json())).toEqual([]);
  });
});
