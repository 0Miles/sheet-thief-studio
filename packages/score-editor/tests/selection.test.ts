// Selecting in the editor session (docs/spec/keymap.md, section 2; docs/spec/commands.md,
// section 4): a stretch of time over a run of staves, or whole bars; how each is extended and
// ended, what Delete and the other commands do to it, and what others' changes leave of it.
import { deleteBarsAt, writeBeat } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { LocalPresence } from "../src/index";
import { band, DRUMS, GUITAR, KEYS, KEYS_LOWER, KEYS_SECOND } from "./band";
import { another, changesOf, member, PLATFORMS, undoEach } from "./support";

const FOUR = "s1=1/4 s1=2/4 s1=3/4 s1=4/4";

describe.each(PLATFORMS)("on %s", (platform) => {
  test("Shift+→ and Shift+← extend the selection from the beat the cursor was on, over barlines; the cursor goes with its end", () => {
    const { type, selected, place, session, partIds, barIds } = member({ platform, given: FOUR });
    type("→ → Shift+→");
    expect(session.selection).toEqual({ kind: "beats", anchorPartId: partIds[0], anchorVoice: "0:0", anchorBarId: barIds[0], anchorAt: "1/2", focusPartId: partIds[0], focusVoice: "0:0", focusBarId: barIds[0], focusAt: "3/4" });
    type("Shift+→");
    expect(selected()).toBe("0:1/2 – 1:0");
    expect(place()).toBe("1:0 @1");
    type("Shift+← Shift+← Shift+←");
    // Back past where it started: from the beat before it.
    expect(selected()).toBe("0:1/2 – 0:1/4");
    expect(place()).toBe("0:1/4 @1");
    expect(session.presence()).toEqual({ cursor: session.cursor, selection: session.selection });
  });

  test("Ctrl+Shift+→ and ← select whole bars from the cursor's, and at either end of the score the cursor's bar at least", () => {
    const { type, selected, place } = member({ platform, bars: 3, given: FOUR });
    type("→ Ctrl+Shift+→");
    expect(selected()).toBe("bars 0 – 1");
    expect(place()).toBe("1:0 @1");
    type("Ctrl+Shift+→ Ctrl+Shift+→");
    expect(selected()).toBe("bars 0 – 2");
    type("Ctrl+Shift+← Ctrl+Shift+← Ctrl+Shift+←");
    expect(selected()).toBe("bars 0 – 0");
    type("Esc Ctrl+Shift+←");
    expect(selected()).toBe("bars 0 – 0");
    // Whole bars once, whole bars from then on.
    type("Shift+→");
    expect(selected()).toBe("bars 0 – 0");
    type("Esc Home Shift+→ Ctrl+Shift+→");
    expect(selected()).toBe("bars 0 – 1");
  });

  test("Shift+↓ and Shift+↑ take in the staff below and above, over parts, the time selected staying", () => {
    const mine = band({ platform });
    const { type, selected } = mine;
    type("Shift+→ Shift+↓");
    expect(selected()).toBe("0:0 – 1/0:0 0:1/2");
    type("Shift+↓ Shift+↓ Shift+↓");
    expect(selected()).toBe("0:0 – 2/0:0 0:1/2");
    type("Shift+↑ Shift+↑ Shift+↑ Shift+↑");
    expect(selected()).toBe("0:0 – 0:1/2");
    // With nothing selected yet, from the cursor's beat.
    type("Esc Home Shift+↓");
    expect(selected()).toBe("0:0 – 1/0:0 0:0");
  });

  test("Delete makes rests of the notes selected, on every staff and in both voices of it, in one step; the rest of the score stays", () => {
    const mine = band({ platform });
    const { type, shown, selected, session } = mine;
    const all = () => [GUITAR, KEYS, KEYS_SECOND, KEYS_LOWER, DRUMS].map(shown);
    const before = all();
    mine.session.moveTo(mine.at("0", KEYS));
    // The first two quarters of the upper staff; its second voice holds a half as long.
    type("Shift+→ Delete");
    expect(shown(KEYS)).toBe("r/4 r/4 E5/4 F5/4 |  | G5/4 A5/4 _/2");
    expect(shown(KEYS_SECOND)).toBe("r/2 _/2 |  | ");
    expect([GUITAR, KEYS_LOWER, DRUMS].map(shown)).toEqual([before[0], before[3], before[4]]);
    expect(selected()).toBe("1/0:0 0:0 – 1/0:0 0:1/4");
    undoEach(session, all, [before]);
  });

  test("Delete over staves and parts takes the notes of each in that time", () => {
    const mine = band({ platform });
    // Up to the end of the third quarter: the guitar's two notes, three quarters, the half of the second voice, and the whole that starts there.
    mine.type("Shift+→ Shift+↓ Shift+↓ Shift+↓ Delete");
    expect(mine.shown(GUITAR)).toBe("r/2 r/4 _/4 |  | s1=5/1");
    expect(mine.shown(KEYS)).toBe("r/4 r/4 r/4 F5/4 |  | G5/4 A5/4 _/2");
    expect(mine.shown(KEYS_SECOND)).toBe("r/2 _/2 |  | ");
    expect(mine.shown(KEYS_LOWER)).toBe("r/1 |  | ");
    // Both ends at the start of the bar, one on the drums' rest, which lasts the whole of it: so does the selection.
    const whole = band({ platform });
    whole.type("Shift+↓ Shift+↓ Shift+↓ Delete");
    expect([GUITAR, KEYS, KEYS_SECOND, KEYS_LOWER].map((where) => whole.shown(where).split(" | ")[0])).toEqual(["", "", "", ""]);
  });

  test("whole bars selected are emptied by Delete, in both voices of every staff selected, and stay selected", () => {
    const mine = band({ platform });
    const { type, shown, selected, session } = mine;
    mine.session.moveTo(mine.at("0", KEYS));
    type("Ctrl+Shift+→ Delete");
    expect(shown(KEYS)).toBe(" |  | G5/4 A5/4 _/2");
    expect(shown(KEYS_SECOND)).toBe(" |  | ");
    expect(shown(KEYS_LOWER)).toBe("C3/1 |  | ");
    expect(shown(GUITAR)).toBe("s1=5/2 s1=7/4 _/4 |  | s1=5/1");
    expect(selected()).toBe("bars 1/0:0 0 – 1/0:0 1");
    undoEach(session, () => shown(KEYS), ["C5/4 D5/4 E5/4 F5/4 |  | G5/4 A5/4 _/2"]);
  });
});

test.each([
  ["→", "→"],
  ["←", "←"],
  ["Esc", "Esc"],
  ["N, going into input mode", "N"],
  ["Insert", "Insert"],
  ["undo", "Ctrl+Z"],
  ["a rest typed after N", "N ;"],
])("%s ends the selection, and the others are told", (_, keys) => {
  const { type, selected, session } = member({ given: FOUR });
  type("2 Shift+→");
  expect(selected()).not.toBeNull();
  type(keys);
  expect(selected()).toBeNull();
  expect(session.presence().selection).toBeNull();
});

test.each([
  ["Shift+→ and a mark", "Shift+S"],
  ["a duration", "Shift+4"],
  ["a fret", "7"],
  ["a rest", ";"],
  ["Delete", "Delete"],
  ["a dynamic", "Ctrl+D"],
  ["↑", "↑"],
])("%s works on the selection, which stays", (_, key) => {
  const { type, selected, shown } = member({ given: FOUR });
  type("→ Shift+→");
  const before = shown();
  type(key);
  expect(selected()).toBe("0:1/4 – 0:1/2");
  expect(shown()).not.toBe(before);
  // The beats around it are not its own.
  expect(shown()).toMatch(/^s1=1\/4 .*s1=4\/4 \| $/);
});

test("a tie works on the selection, which stays", () => {
  const { type, selected, shown } = member({ given: "s1=1/4 s1=2/4 s1=2/4 s1=4/4" });
  type("→ Shift+→ T");
  expect(selected()).toBe("0:1/4 – 0:1/2");
  expect(shown()).toBe("s1=1/4 s1=2/4 ~s1=2/4 s1=4/4 | ");
});

test("a rest in normal mode makes one of each beat selected, its length staying", () => {
  const { type, shown, session } = member({ parts: ["pitched"], given: "C5/8 D5/8 E5/4 F5/2" });
  type("→ 0");
  expect(shown()).toBe("C5/8 r/8 E5/4 F5/2 | ");
  type("Home Shift+→ Shift+→ 0");
  expect(shown()).toBe("r/8 r/8 r/4 F5/2 | ");
  undoEach(session, shown, ["C5/8 r/8 E5/4 F5/2 | ", "C5/8 D5/8 E5/4 F5/2 | "]);
});

test("with Shift+click the selection ends where the click was, on another staff as well; a click without Shift ends it", () => {
  const mine = band();
  mine.type("→");
  mine.session.moveTo(mine.at("1/4", { ...KEYS, bar: 2 }), { extend: true });
  expect(mine.selected()).toBe("0:1/2 – 1/0:0 2:1/4");
  mine.session.moveTo(mine.at("0"));
  expect(mine.selected()).toBeNull();
  expect(mine.place()).toBe("0:0 @1");
});

describe("with another member", () => {
  test("bars added or changed before and in it leave the selection on what it was on; the beat it ends on written over, it ends where that time is now", () => {
    const mine = member({ given: FOUR });
    mine.type("→ Shift+→");
    const theirs = another(mine);
    theirs.session.insertBar("before");
    // A half over the second and the third quarter.
    writeBeat(theirs.doc, theirs.at("1/4"), { value: 2 }, { s1: { fret: 9 } });
    theirs.send();
    expect(mine.shown()).toBe(" | s1=1/4 s1=9/2 s1=4/4 | ");
    // The third quarter's time is in the half now.
    expect(mine.selected()).toBe("1:1/4 – 1:1/4");
    expect(mine.place()).toBe("1:1/4 @1");
  });

  test("the bar it starts on deleted, the selection ends and the others are told, once", () => {
    const mine = member({ bars: 3, given: FOUR });
    mine.type("End Shift+→");
    expect(mine.selected()).toBe("0:3/4 – 1:0");
    const told: LocalPresence[] = [];
    mine.session.onPresence((presence) => told.push(presence));
    const theirs = another(mine);
    deleteBarsAt(theirs.doc, theirs.at("0"), null);
    theirs.send();
    expect(mine.selected()).toBeNull();
    // The cursor is in a bar that is there still.
    expect(mine.place()).toBe("0:0 @1");
    expect(told).toEqual([{ cursor: mine.session.cursor, selection: null }]);
  });

  test("the part it ends in deleted, the selection ends, the cursor in that part going to the start of the score", () => {
    const mine = band();
    mine.type("→ Shift+↓");
    const theirs = another(mine);
    theirs.session.deletePart(mine.partIds[1]!);
    theirs.send();
    expect(mine.selected()).toBeNull();
    expect(mine.place()).toBe("0:0 @1");
  });
});

test("read-only, what is selected may be selected, but not changed", () => {
  const { type, selected, shown, doc, refused } = member({ given: FOUR, readOnly: true });
  const changes = changesOf(doc);
  type("Shift+→ Shift+→ Delete Shift+S 7 Shift+4 ; R");
  expect(selected()).toBe("0:0 – 0:1/2");
  expect(shown()).toBe(`${FOUR} | `);
  expect(changes.count).toBe(0);
  expect(refused.count).toBe(1);
});

test("notes taken to the other voice stay selected, all of their time, where that is divided otherwise", () => {
  const mine = member({ parts: ["pitched"], given: ({ write }) => (write("C5/4"), write("D4/4 E4/4 F4/4 G4/4", { voice: "0:1" })) });
  mine.type("Shift+End Ctrl+Alt+1");
  expect(mine.shown()).toBe("D4+C5/4 E4/4 F4/4 G4/4 | ");
  expect(mine.selected()).toBe("0:0 – 0:3/4");
  mine.type("Ctrl+Alt+2");
  expect(mine.shown()).toBe(" | ");
  expect(mine.shown({ voice: "0:1" })).toBe("D4+C5/4 E4/4 F4/4 G4/4 | ");
  // The same with the end it started from the later one.
  const back = member({ parts: ["pitched"], given: ({ write }) => (write("C5/4"), write("D4/4 E4/4 F4/4 G4/4", { voice: "0:1" })) });
  back.type("End Shift+Home Ctrl+Alt+1");
  expect(back.selected()).toBe("0:3/4 – 0:0");
  back.type("Shift+→");
  expect(back.selected()).toBe("0:3/4 – 0:1/4");
});
