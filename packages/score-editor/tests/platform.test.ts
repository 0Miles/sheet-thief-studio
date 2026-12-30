// The platform layer (docs/spec/keymap.md, 1.3): which keys a binding is on each platform, and
// how they are named. What each key does, against the tables: keymap.test.ts.
import type { PartKind } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { EditorAction } from "../src/actions";
import { FORBIDDEN_KEYS, KEY_BINDINGS, type KeyBinding, type NativeEffect, type PageEffect, type SessionBinding } from "../src/bindings";
import {
  chordsOf,
  comboName,
  comboOf,
  detectKeyPlatform,
  formatChord,
  type Key,
  type KeyCombo,
  keyNameOf,
  type KeyPlatform,
  matchKey,
  type ModifierFlag,
  resolveChord,
} from "../src/keys";

const PLATFORMS: KeyPlatform[] = ["other", "mac"];
const MODIFIER_FLAGS: ModifierFlag[] = ["ctrlKey", "altKey", "shiftKey", "metaKey"];

/** Each key of a binding on a platform. */
const combosOf = (binding: KeyBinding, platform: KeyPlatform): KeyCombo[] => chordsOf(binding, platform).map((chord) => resolveChord(chord, platform));
const nameOf = (binding: KeyBinding) => {
  const does = binding.action === undefined ? (binding.native ?? binding.page ?? binding.entry) : Object.values(binding.action).join(" ");
  return `${does} on ${binding.keys[0]} (${binding.context})`;
};
/** A box typed in over the score: the boxes of lyrics mode and of chord symbols have a text box's keys too. */
const inBox = (binding: KeyBinding) => binding.context === "textEntry" || binding.context === "lyricEntry" || binding.context === "chordEntry";
/** Two contexts that can be in force at once: the score's keys work on every kind of part, and none of them in a box, where those of every box do. */
const overlap = (a: KeyBinding, b: KeyBinding) => {
  if (a.context === b.context) return true;
  if (inBox(a) !== inBox(b)) return false;
  const every = inBox(a) ? "textEntry" : "score";
  return a.context === every || b.context === every;
};

test.each([
  [{ userAgentData: { platform: "macOS" } }],
  [{ platform: "MacIntel" }],
  [{ platform: "iPad" }],
  [{ platform: "iPhone" }],
  [{ platform: "iPod touch" }],
  [{ platform: "", userAgentData: { platform: "macOS" } }],
])("%o is a Mac", (nav) => {
  expect(detectKeyPlatform(nav)).toBe("mac");
});

test.each([
  [{ platform: "Win32" }],
  [{ platform: "Linux x86_64" }],
  [{ userAgentData: { platform: "Windows" } }],
  [{ userAgentData: { platform: "Chrome OS" }, platform: "Linux x86_64" }],
  [{ userAgentData: {} }],
  [{}],
])("%o is not a Mac", (nav) => {
  expect(detectKeyPlatform(nav)).toBe("other");
});

test.each([
  ["Mod+KeyZ", "Ctrl+Z", "⌘Z"],
  ["Mod+Shift+KeyZ", "Ctrl+Shift+Z", "⇧⌘Z"],
  ["Nav+ArrowRight", "Ctrl+→", "⌥→"],
  ["Nav+Shift+ArrowLeft", "Ctrl+Shift+←", "⌥⇧←"],
  ["Alt+Digit1", "Alt+1", "⌥1"],
  ["Alt+Enter", "Alt+Enter", "⌥↩"],
  ["Mod+Backspace", "Ctrl+Backspace", "⌘⌫"],
  ["Delete", "Delete", "⌦"],
  ["Shift+KeyL", "Shift+L", "⇧L"],
  ["Numpad5", "Num 5", "Num 5"],
  ["Minus", "-", "-"],
  ["Equal", "=", "="],
  ["Semicolon", ";", ";"],
  // + is Shift and the key of =: it is named once, not Shift++ or ⇧+.
  ["Shift+Equal", "+", "+"],
  ["Period", ".", "."],
  ["Home", "Home", "Home"],
  ["F8", "F8", "F8"],
])("%s is named %s on Windows and Linux, %s on a Mac", (chord, other, mac) => {
  expect(formatChord(chord, "other")).toBe(other);
  expect(formatChord(chord, "mac")).toBe(mac);
});

const NAMED: [EditorAction | PageEffect | NativeEffect, PartKind | null, other: string, mac: string][] = [
  [{ effect: "undo" }, null, "Ctrl+Z", "⌘Z"],
  [{ effect: "redo" }, null, "Ctrl+Y", "⇧⌘Z"],
  [{ effect: "input" }, null, "N", "N"],
  [{ effect: "escape" }, null, "Esc", "Esc"],
  [{ effect: "nextBar" }, null, "Ctrl+→", "⌥→"],
  [{ effect: "noteAbove" }, null, "Alt+↑", "⌥↑"],
  [{ effect: "voice", voice: 1 }, null, "Ctrl+Alt+2", "⌥⌘2"],
  [{ effect: "tuplet", actual: 3 }, null, "Ctrl+3", "⌘3"],
  [{ effect: "delete" }, null, "Delete", "⌫"],
  [{ effect: "deleteBars" }, null, "Ctrl+Delete", "⌘⌫"],
  [{ effect: "insertBarBefore" }, null, "Insert", "⇧I"],
  [{ effect: "text" }, null, "Enter", "↩"],
  [{ effect: "articulation", articulation: "accent" }, null, "Shift+V", "⇧V"],
  // The same mark as a technique of a note.
  [{ effect: "accent" }, "fretted", "Shift+V", "⇧V"],
  [{ effect: "staccato" }, "percussion", "Shift+S", "⇧S"],
  // Two durations of the same value, on the keys of each kind of part.
  [{ effect: "duration", value: 4 }, "pitched", "5", "5"],
  [{ effect: "duration", value: 4 }, "percussion", "5", "5"],
  [{ effect: "duration", value: 4 }, "fretted", "Shift+5", "⇧5"],
  [{ effect: "rest" }, "pitched", "0", "0"],
  [{ effect: "rest" }, "fretted", ";", ";"],
  [{ effect: "ghost" }, "fretted", "Shift+G", "⇧G"],
  [{ effect: "ghost" }, "percussion", "Shift+X", "⇧X"],
  [{ effect: "accidental", accidental: "sharp" }, "pitched", "+", "+"],
  [{ effect: "accidental", accidental: "natural" }, "pitched", "=", "="],
  [{ effect: "pitch", letter: "C", chord: true }, "pitched", "Shift+C", "⇧C"],
  [{ effect: "drum", piece: "snare", chord: false }, "percussion", "B", "B"],
  [{ effect: "lyrics" }, "pitched", "Shift+Enter", "⇧↩"],
  [{ effect: "lyrics" }, "fretted", "Shift+Enter", "⇧↩"],
  [{ effect: "chord" }, "pitched", "K", "K"],
  [{ effect: "chord" }, "fretted", "K", "K"],
  ["copy", null, "Ctrl+C", "⌘C"],
  ["playPause", null, "Space", "Space"],
  ["nextFlag", null, "Shift+F8", "⇧F8"],
  ["phraseSidebar", null, "F4", "F4"],
  ["drumPads", "percussion", "O", "O"],
];

test.each(NAMED)("the key of %o on a part of kind %s is shown as %s on Windows and Linux, %s on a Mac", (action, kind, other, mac) => {
  expect(keyNameOf(action, kind, "other")).toBe(other);
  expect(keyNameOf(action, kind, "mac")).toBe(mac);
});

test("what only a button does has no name, nor has a key of another kind of part", () => {
  for (const platform of PLATFORMS) {
    expect(keyNameOf({ effect: "dots", dots: 2 }, "pitched", platform)).toBeNull();
    expect(keyNameOf({ effect: "fermata" }, "pitched", platform)).toBeNull();
    expect(keyNameOf({ effect: "removeTuplet" }, null, platform)).toBeNull();
    expect(keyNameOf({ effect: "duration", value: 4 }, null, platform)).toBeNull();
    expect(keyNameOf({ effect: "vibrato" }, "pitched", platform)).toBeNull();
    expect(keyNameOf({ effect: "chord" }, "percussion", platform)).toBeNull();
    expect(keyNameOf({ effect: "moveChords", by: 1 }, "fretted", platform)).toBeNull();
    expect(keyNameOf({ effect: "drum", piece: "cowbell", chord: false }, "percussion", platform)).toBeNull();
    expect(keyNameOf("drumPads", "fretted", platform)).toBeNull();
  }
});

test("a binding of an action that takes an argument cannot be written without one", () => {
  // @ts-expect-error: a digit's key without its digit.
  const missing: SessionBinding = { action: { effect: "fretDigit" }, context: "fretted", keys: ["Digit1"], keymap: { other: ["Digit1"], mac: ["Digit1"] } };
  expect(missing.action.effect).toBe("fretDigit");
});

test("a character AltGr types is no key of the keymap, though Chrome tells of neither Ctrl nor Alt then; Ctrl+Alt itself is", () => {
  const altGr = (key: Key): Key => ({ ...key, getModifierState: (modifier) => modifier === "AltGraph" });
  expect(matchKey(altGr({ code: "Digit2" }), "other", "fretted")).toBeUndefined();
  expect(matchKey(altGr({ code: "KeyE" }), "other", "pitched")).toBeUndefined();
  expect(matchKey({ code: "KeyE", getModifierState: () => false }, "other", "pitched")?.action).toEqual({ effect: "pitch", letter: "E", chord: false });
  expect(matchKey(altGr({ code: "Digit2", ctrlKey: true, altKey: true }), "other", "pitched")?.action).toEqual({ effect: "voice", voice: 1 });
});

test("a chord with a modifier the layer does not know is a mistake in the table", () => {
  expect(() => formatChord("Ctrl+KeyZ", "other")).toThrow(/Ctrl/);
  expect(() => formatChord("Shift+Mod+KeyZ", "other")).toThrow(/order/);
});

describe.each(PLATFORMS)("on %s", (platform) => {
  test.each(KEY_BINDINGS.map((binding) => [nameOf(binding), binding] as const))("%s is on the keys its row says, written as the keyboard has them", (_, binding) => {
    const keys = combosOf(binding, platform).map((combo) => comboName(combo, platform));
    const documented = binding.keymap[platform].map((text) => comboName(comboOf(text, platform), platform));
    expect(keys.sort()).toEqual(documented.sort());
  });

  test.each(KEY_BINDINGS.map((binding) => [nameOf(binding), binding] as const))("%s is on no key the platform keeps for itself", (_, binding) => {
    const forbidden = FORBIDDEN_KEYS[platform].map((text) => comboOf(text, platform));
    for (const combo of combosOf(binding, platform)) {
      const name = comboName(combo, platform);
      const taken = forbidden.find((entry) => comboName(entry, platform) === name);
      expect(taken && `${name} is kept by the platform (${comboName(taken, platform)})`).toBeUndefined();
    }
  });

  test("every key is named without a doubled + or a + of its own after a modifier", () => {
    const names = KEY_BINDINGS.flatMap((binding) => chordsOf(binding, platform).map((chord) => formatChord(chord, platform)));
    expect(names.filter((name) => /\+\+|[⌃⌥⇧⌘]\+/.test(name))).toEqual([]);
  });

  test("no two bindings that can be in force at once are on the same key", () => {
    const keys = KEY_BINDINGS.flatMap((binding) => combosOf(binding, platform).map((combo) => ({ name: comboName(combo, platform), binding })));
    const clashes = keys.flatMap((a, index) =>
      keys
        .slice(index + 1)
        .filter((b) => b.name === a.name && b.binding !== a.binding && overlap(a.binding, b.binding))
        .map((b) => `${a.name}: ${nameOf(a.binding)} and ${nameOf(b.binding)}`),
    );
    expect(clashes).toEqual([]);
  });

  test.each(KEY_BINDINGS.map((binding) => [nameOf(binding), binding] as const))("%s is not run with one more modifier held", (_, binding) => {
    const own = new Set(combosOf(binding, platform).map((combo) => comboName(combo, platform)));
    const kind = binding.context === "score" ? undefined : binding.context;
    for (const combo of combosOf(binding, platform)) {
      expect(matchKey(combo, platform, kind)).toBe(binding);
      for (const flag of MODIFIER_FLAGS) {
        const more = { ...combo, [flag]: true };
        if (combo[flag] || own.has(comboName(more, platform))) continue;
        expect(matchKey(more, platform, kind), comboName(more, platform)).not.toBe(binding);
      }
    }
  });
});
