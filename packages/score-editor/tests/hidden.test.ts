// Parts the page does not show (docs/spec/views.md, section 6): what a member does not see is not
// moved to, not selected and not changed.
import { selectedBarIds } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { LocalPresence } from "../src/index";
import { band, DRUMS, GUITAR, KEYS, KEYS_LOWER, KEYS_SECOND } from "./band";

/** The band on a page without the keyboard. */
function hiding() {
  const mine = band();
  mine.session.hide([mine.partIds[1]!]);
  const keys = () => [mine.shown(KEYS), mine.shown(KEYS_SECOND), mine.shown(KEYS_LOWER)];
  return { ...mine, keys };
}

describe("a selection over a hidden part", () => {
  test("leaves it out: Delete, marks, lengths and R change the parts shown only", () => {
    const { type, session, shown, keys, at } = hiding();
    const before = keys();
    session.moveTo(at("0"));
    session.moveTo(at("0", { part: 2 }), { extend: true });
    type("Shift+S W Q R Delete");
    expect(keys()).toEqual(before);
    session.run({ effect: "dynamic", dynamic: "ff" });
    expect(keys()).toEqual(before);
    session.moveTo(at("0", { bar: 2 }));
    session.moveTo(at("0", { part: 2, bar: 2 }), { extend: true });
    type("Delete");
    expect(shown(GUITAR).split(" | ")[2]).not.toContain("s1");
    expect(shown(DRUMS).split(" | ")[2]).not.toContain("snare");
    expect(keys()).toEqual(before);
  });

  test("whole bars, and Ctrl+A, leave its music as well; adding and deleting bars is of the whole score", () => {
    const { doc, type, session, shown, keys } = hiding();
    const before = keys();
    type("Ctrl+A Delete");
    expect(shown(GUITAR)).toBe(" |  | ");
    expect(shown(DRUMS)).toBe(" |  | ");
    expect(keys()).toEqual(before);
    expect(selectedBarIds(doc, session.selection!)).toHaveLength(3);
  });

  test("is not copied, and pasting goes past it to the next part shown", () => {
    const { session, shown, keys, at, type } = hiding();
    const before = keys();
    session.moveTo(at("0", { bar: 2 }));
    session.moveTo(at("0", { part: 2, bar: 2 }), { extend: true });
    const taken = session.copy()!;
    expect(JSON.parse(taken.slice(taken.indexOf("{"))).staves).toHaveLength(2);
    type("Esc");
    session.moveTo(at("0", { bar: 1 }));
    session.paste(taken);
    expect(shown(DRUMS).split(" | ")[1]).toContain("snare/4");
    expect(keys()).toEqual(before);
  });

  test("ends when the part it starts or ends in is hidden; one it goes over is left out from then on, and is in it again once shown", () => {
    const { session, partIds, at } = band();
    const told: LocalPresence[] = [];
    session.moveTo(at("0"));
    session.moveTo(at("0", { part: 2 }), { extend: true });
    session.onPresence((presence) => told.push(presence));
    session.hide([partIds[1]!]);
    expect(session.selection).toMatchObject({ focusPartId: partIds[2], hidden: [partIds[1]] });
    session.hide([]);
    expect(session.selection).not.toHaveProperty("hidden");
    session.hide([partIds[0]!]);
    expect(session.selection).toBeNull();
    expect(told).toHaveLength(3);
  });
});

describe("the cursor", () => {
  test("goes past a hidden part: Shift+↓ takes in the next staff shown, Alt+↓ and Ctrl+Home go to one", () => {
    const { type, selected, place } = hiding();
    type("Shift+→ Shift+↓");
    expect(selected()).toBe("0:0 – 2/0:0 0:1/2");
    type("Shift+↑");
    expect(selected()).toBe("0:0 – 0:1/2");
    type("Esc Home Alt+↓ Alt+↓ Alt+↓ Alt+↓ Alt+↓ Alt+↓");
    expect(place()).toMatch(/^2\/0:0 0:0/);
    type("Alt+↑");
    expect(place()).toMatch(/^0:0/);
  });

  test("in a part hidden goes to the same bar of the first part shown, and one put there by anything ends up there too", () => {
    const { session, partIds, place, at, type } = band();
    session.moveTo(at("0", { bar: 1 }));
    session.hide([partIds[0]!]);
    expect(place()).toMatch(/^1\/0:0 1:0/);
    session.moveTo(at("0", { bar: 2 }));
    expect(place()).toMatch(/^1\/0:0 2:0/);
    type("Ctrl+Home");
    expect(place()).toMatch(/^1\/0:0 0:0/);
  });

  test("stays where it is when every part is hidden", () => {
    const { session, partIds, place } = band();
    session.hide(partIds);
    expect(place()).toMatch(/^0:0/);
  });
});
