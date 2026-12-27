// The keys the page handles rather than the session (docs/spec/keymap.md, sections 2 and 5):
// Space plays and pauses, F7 to F10 open the panels, Shift+F8 goes to the next flag, F4 the
// phrases, and on drums O the pads.
import { describe, expect, test } from "vitest";

import { type PageEffect, pageEffectOf } from "../src/index";
import { INSTRUMENTS, keyOf, kindOf, member, PLATFORMS } from "./support";

const PAGE_KEYS: [key: string, effect: PageEffect][] = [
  ["Space", "playPause"],
  ["F7", "partsPanel"],
  ["F8", "properties"],
  ["F9", "palette"],
  ["F10", "mixer"],
  ["Shift+F8", "nextFlag"],
  ["F4", "phraseSidebar"],
];

describe.each(PLATFORMS)("on %s", (platform) => {
  test.each(PAGE_KEYS)("%s is the page's %s on every kind of part and on none, and the session leaves it alone in both modes", (key, effect) => {
    expect(pageEffectOf(keyOf(key, platform), platform)).toBe(effect);
    for (const instrument of INSTRUMENTS) {
      expect(pageEffectOf(keyOf(key, platform), platform, kindOf(instrument))).toBe(effect);
      const { press, type, place, mode, shown } = member({ parts: [instrument], platform });
      for (const before of ["Esc", "N"]) {
        type(before);
        const was = [place(), mode(), shown()];
        expect(press(key)).toBe(false);
        expect([place(), mode(), shown()]).toEqual(was);
      }
    }
  });

  test("O is the drum pads' where the cursor is on drums, and no key elsewhere", () => {
    expect(pageEffectOf(keyOf("O", platform), platform, "percussion")).toBe("drumPads");
    for (const kind of ["fretted", "pitched", null] as const) expect(pageEffectOf(keyOf("O", platform), platform, kind)).toBeNull();
    expect(pageEffectOf(keyOf("O", platform), platform)).toBeNull();
    for (const instrument of INSTRUMENTS) expect(member({ parts: [instrument], platform }).press("O")).toBe(false);
  });

  test("with another modifier they are not the page's, nor is a key of the score", () => {
    for (const [key] of PAGE_KEYS.filter(([each]) => each !== "Shift+F8")) {
      const plain = keyOf(key, platform);
      if (key !== "F8") expect(pageEffectOf({ ...plain, shiftKey: true }, platform), key).toBeNull();
      expect(pageEffectOf({ ...plain, ctrlKey: true }, platform), key).toBeNull();
      expect(pageEffectOf({ ...plain, altKey: true }, platform), key).toBeNull();
    }
    for (const key of ["→", "5", "N", "Delete"]) expect(pageEffectOf(keyOf(key, platform), platform)).toBeNull();
  });
});

test("the Space that ends a composition plays nothing", () => {
  expect(pageEffectOf({ ...keyOf("Space"), isComposing: true }, "other")).toBeNull();
  expect(pageEffectOf({ ...keyOf("Space"), keyCode: 229 }, "mac")).toBeNull();
});
