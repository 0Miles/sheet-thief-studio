// The read-only edit view (docs/spec/views.md, section 4; docs/spec/commands.md, section 1): the cursor moves and selects, there is no input mode, and nothing changes the score.
import { docToJson, writeBeat } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { type EditorAction, KEY_BINDINGS, type SessionBinding } from "../src/index";
import { another, changesOf, INSTRUMENTS, kindOf, member } from "./support";

const GIVEN = { pitched: "C5/4 E5/8 C5+E5/8", grand: "C5/4 E5/8 C5+E5/8", fretted: "s1=5/4 s2=7/8 s1=5+s2=6/8", percussion: "kick/4 snare/8 kick+snare/8" };

/** What moves the cursor or selects, and changes nothing. */
const MOVES = new Set<EditorAction["effect"]>([
  ...(["nextBeat", "previousBeat", "nextBar", "previousBar", "barStart", "barEnd", "scoreStart", "scoreEnd", "noteAbove", "noteBelow", "nextMark", "previousMark", "voice", "escape"] as const),
  ...(["selectNextBeat", "selectPreviousBeat", "selectNextBar", "selectPreviousBar", "selectStaffAbove", "selectStaffBelow", "selectBarStart", "selectBarEnd", "selectScoreStart", "selectScoreEnd", "selectAll"] as const),
]);

describe.each(INSTRUMENTS)("on a part of kind %s", (instrument) => {
  const open = () => member({ parts: [instrument], given: GIVEN[instrument], readOnly: true });
  const actions = KEY_BINDINGS.filter((binding): binding is SessionBinding => binding.action !== undefined && (binding.context === "score" || binding.context === kindOf(instrument))).map(({ action }) => action);
  /** On drums ↑ and ↓ move the cursor's line. */
  const moves = ({ effect }: EditorAction) => MOVES.has(effect) || (instrument === "percussion" && (effect === "up" || effect === "down"));

  test("no action changes the score or goes into input mode, with or without a selection; the refusal is told only the first time", () => {
    for (const before of ["→", "Shift+→"]) {
      const { doc, session, type, refused, hints } = open();
      type(before);
      const json = docToJson(doc);
      const changes = changesOf(doc);
      const place = [session.cursor, session.selection];
      for (const action of actions.filter((each) => !moves(each))) {
        expect(session.run(action), JSON.stringify(action)).toBe(false);
        expect(session.input.mode).toBe("normal");
      }
      expect(changes.count).toBe(0);
      expect(docToJson(doc)).toEqual(json);
      expect([session.cursor, session.selection]).toEqual(place);
      expect(refused.count).toBe(1);
      expect(hints).toEqual([]);
    }
  });

  test("the cursor moves and selects as usual, and nothing is refused", () => {
    const { type, place, selected, refused } = open();
    type("→");
    expect(place()).toMatch(/^0:1\/4 /);
    type("Shift+→");
    expect(selected()).toBe("0:1/4 – 0:3/8");
    type("Esc Ctrl+→ Alt+↓ Home Ctrl+End");
    expect(selected()).toBeNull();
    expect(refused.count).toBe(0);
  });
});

test("the mouse puts no note, and nothing is there to undo, not even what the page itself changed", () => {
  const { session, at, doc, press, shown, refused } = member({ parts: ["pitched"], readOnly: true });
  expect(session.placeNote(at("0"))).toBe(false);
  expect(refused.count).toBe(1);
  let told = 0;
  session.onHistory(() => (told += 1));
  // With the origin of this page's own changes.
  writeBeat(doc, at("0"), { value: 4 }, { n72: { spell: "C" } });
  expect([session.canUndo, session.canRedo, told]).toEqual([false, false, 0]);
  expect(press("Ctrl+Z")).toBe(true);
  expect(shown()).toBe("C5/4 _/4 _/2 | ");
});

test("others' changes are seen, the cursor settling as for a member who may change the score", () => {
  const mine = member({ given: "s1=1/4 s1=2/4", readOnly: true });
  mine.type("→");
  const theirs = another(mine, { readOnly: false });
  writeBeat(theirs.doc, theirs.at("0"), { value: 2 }, { s1: { fret: 9 } });
  theirs.send();
  expect(mine.shown()).toBe("s1=9/2 _/2 | ");
  expect(mine.place()).toBe("0:0 @1");
});
