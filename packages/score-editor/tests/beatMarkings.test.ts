// The markings of whole beats (docs/spec/commands.md, 5.4; docs/spec/keymap.md, section 6): strokes, slaps and pops, dynamics, and from the palette fermatas, hairpins, slurs and
// grace notes; and the text of a beat, whose box saves it with Enter and leaves it with Esc, a key
// that ends a composition doing neither.
import { DYNAMICS } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { type EditorAction, type TextRequest, textEntryEffectOf } from "../src/index";
import { band, DRUMS, KEYS, KEYS_LOWER, KEYS_SECOND } from "./band";
import { another, type Instrument, INSTRUMENTS, keyOf, member, PLATFORMS, undoEach } from "./support";

const NOTE: Record<Instrument, string> = { pitched: "C5", grand: "C5", fretted: "s1=5", percussion: "kick" };

test.each(PLATFORMS)("on %s, Shift+U strokes a TAB's beat down, up, then not at all, and Shift+J slaps it, pops it, then neither, each one undo step", (platform) => {
  for (const [key, first, second] of [
    ["Shift+U", "stroke=down", "stroke=up"],
    ["Shift+J", "slap", "pop"],
  ]) {
    const { type, shown, session } = member({ platform, given: "s1=5/4" });
    const states = [1, 2, 3].map(() => {
      type(key!);
      return shown();
    });
    expect(states).toEqual([`s1=5/4{${first}} _/4 _/2 | `, `s1=5/4{${second}} _/4 _/2 | `, "s1=5/4 _/4 _/2 | "]);
    undoEach(session, shown, [states[1], states[0], "s1=5/4 _/4 _/2 | "]);
  }
});

test.each(INSTRUMENTS)("on a part of kind %s, Ctrl+D goes through the dynamics, back to none; the palette sets one at once, and takes it away", (instrument) => {
  const note = NOTE[instrument];
  const { type, shown, session } = member({ parts: [instrument], given: `${note}/4` });
  const dynamics = [...DYNAMICS, null].map((dynamic) => {
    type("Ctrl+D");
    return [dynamic, shown()];
  });
  for (const [dynamic, drawn] of dynamics) expect(drawn).toBe(`${note}/4${dynamic ? `{dynamic=${dynamic}}` : ""} _/4 _/2 | `);
  expect(session.run({ effect: "dynamic", dynamic: "mf" })).toBe(true);
  expect(shown()).toBe(`${note}/4{dynamic=mf} _/4 _/2 | `);
  session.run({ effect: "dynamic", dynamic: null });
  expect(shown()).toBe(`${note}/4 _/4 _/2 | `);
});

/** The marks of the palette that are on or off. */
const TOGGLES: [EditorAction, string][] = [
  [{ effect: "fermata" }, "fermata"],
  [{ effect: "hairpin", hairpin: "crescendo" }, "hairpin=crescendo"],
  [{ effect: "hairpin", hairpin: "decrescendo" }, "hairpin=decrescendo"],
  [{ effect: "slur" }, "slur"],
];

test.each(TOGGLES)("the palette's %o goes on the beat selected, and off it again; in input mode on the beat just written", (action, mark) => {
  for (const instrument of ["pitched", "fretted"] as const) {
    const note = NOTE[instrument];
    const { session, shown } = member({ parts: [instrument], given: `${note}/4 ${note}/4` });
    expect(session.run(action)).toBe(true);
    expect(shown()).toBe(`${note}/4{${mark}} ${note}/4 _/2 | `);
    session.run(action);
    expect(shown()).toBe(`${note}/4 ${note}/4 _/2 | `);
    undoEach(session, shown, [`${note}/4{${mark}} ${note}/4 _/2 | `, `${note}/4 ${note}/4 _/2 | `]);
  }
  const typing = member({ parts: ["pitched"], given: "B4/4 B4/4 B4/4 B4/4" });
  typing.type("N C D");
  typing.session.run(action);
  expect(typing.shown()).toBe(`C5/4 D5/4{${mark}} B4/4 B4/4 | `);
  typing.type("E");
  expect(typing.shown()).toBe(`C5/4 D5/4{${mark}} E5/4 B4/4 | `);
});

test("a hairpin over a selection of the other kind turns them all to it; a slur goes from its first beat to its last", () => {
  const { session, type, shown, selected } = member({ parts: ["pitched"], given: "C5/4 D5/4 E5/4 F5/4" });
  type("Shift+→ Shift+→");
  session.run({ effect: "hairpin", hairpin: "crescendo" });
  session.run({ effect: "hairpin", hairpin: "decrescendo" });
  expect(shown()).toBe("C5/4{hairpin=decrescendo} D5/4{hairpin=decrescendo} E5/4{hairpin=decrescendo} F5/4 | ");
  type("Ctrl+Z Ctrl+Z Home Shift+→ Shift+→");
  session.run({ effect: "slur" });
  // Each beat but the last is joined to the one after it.
  expect(shown()).toBe("C5/4{slur} D5/4{slur} E5/4 F5/4 | ");
  expect(selected()).toBe("0:0 – 0:1/2");
  // There is nothing after the last note for one to go to.
  const last = member({ parts: ["pitched"], given: "C5/4" });
  last.session.run({ effect: "slur" });
  expect(last.shown()).toBe("C5/4 _/4 _/2 | ");
});

test("a grace note goes before the beat, and off again; the other kind takes its place", () => {
  const { session, json, barIds } = member({ parts: ["pitched"], given: "C5/4" });
  const grace = () => json().parts[0]!.content[barIds[0]!]!["0:0"]![0]!.grace?.type ?? null;
  const kinds = (["acciaccatura", "appoggiatura", "appoggiatura"] as const).map((kind) => {
    expect(session.run({ effect: "grace", grace: kind })).toBe(true);
    return grace();
  });
  expect(kinds).toEqual(["acciaccatura", "appoggiatura", null]);
  undoEach(session, grace, ["appoggiatura", "acciaccatura", null]);
});

test("on drums and staves Shift+U and Shift+J are no keys, and change nothing", () => {
  for (const instrument of ["pitched", "percussion"] as const) {
    const { press, shown } = member({ parts: [instrument], given: `${NOTE[instrument]}/4` });
    expect([press("Shift+U"), press("Shift+J")]).toEqual([false, false]);
    expect(shown()).toBe(`${NOTE[instrument]}/4 _/4 _/2 | `);
  }
});

test("over a selection a stroke goes on every beat of it, one undo step, and it stays", () => {
  const { type, shown, selected, session } = member({ given: "s1=1/4 s1=2/4 s1=3/4 s1=4/4" });
  type("Shift+→ Shift+→ Shift+U");
  expect(shown()).toBe("s1=1/4{stroke=down} s1=2/4{stroke=down} s1=3/4{stroke=down} s1=4/4 | ");
  expect(selected()).toBe("0:0 – 0:1/2");
  undoEach(session, shown, ["s1=1/4 s1=2/4 s1=3/4 s1=4/4 | "]);
});

test("over a selection a dynamic goes on the first note of each voice of its staves only, one undo step, and it stays", () => {
  const mine = band();
  mine.session.moveTo(mine.at("0", KEYS));
  mine.type("Shift+→ Shift+→ Ctrl+D");
  expect(mine.shown(KEYS).split(" | ")[0]).toBe("C5/4{dynamic=pp} D5/4 E5/4 F5/4");
  expect(mine.shown(KEYS_SECOND).split(" | ")[0]).toBe("C4/2{dynamic=pp} _/2");
  expect(mine.shown(KEYS_LOWER).split(" | ")[0]).toBe("C3/1");
  expect(mine.selected()).toBe("1/0:0 0:0 – 1/0:0 0:1/2");
  undoEach(mine.session, () => mine.shown(KEYS).split(" | ")[0], ["C5/4 D5/4 E5/4 F5/4"]);
});

test("a dynamic over a selection leaves those further on in it, and is taken off where it was put", () => {
  const { type, shown, session } = member({ parts: ["pitched"], given: "r/4 C5/4 D5/4 E5/4" });
  type("Home → → Ctrl+D Home Shift+→ Shift+→ Shift+→");
  session.run({ effect: "dynamic", dynamic: "f" });
  expect(shown()).toBe("r/4 C5/4{dynamic=f} D5/4{dynamic=pp} E5/4 | ");
  session.run({ effect: "dynamic", dynamic: null });
  expect(shown()).toBe("r/4 C5/4 D5/4{dynamic=pp} E5/4 | ");
});

test("where only rests are selected a dynamic goes on the first of them", () => {
  const { type, shown, session } = member({ parts: ["pitched"], given: "r/4 r/4 E5/2" });
  type("Home Shift+→");
  session.run({ effect: "dynamic", dynamic: "f" });
  expect(shown()).toBe("r/4{dynamic=f} r/4 E5/2 | ");
});

describe("the text of a beat", () => {
  /** A member, and what they are asked the text of. */
  const asked = (mine: ReturnType<typeof member>) => {
    const requests: TextRequest[] = [];
    mine.session.onEditText((request) => requests.push(request));
    return requests;
  };

  test("where nothing is drawn there is none to ask for, and a button is told so", () => {
    const mine = member({ parts: ["pitched"], given: "E5/1" });
    const requests = asked(mine);
    mine.session.moveTo(mine.at("0", { voice: "0:1" }));
    expect(mine.session.run({ effect: "text" })).toBe(false);
    mine.session.moveTo(mine.at("0"));
    expect([mine.session.run({ effect: "text" }), requests.length]).toEqual([true, 1]);
  });

  test.each(PLATFORMS)("on %s, Enter asks for it on every kind of part, with what it holds, and it is saved in one undo step", (platform) => {
    const mine = band({ platform });
    const { type, session, shown, press, at } = mine;
    const requests = asked(mine);
    type("Enter");
    expect(requests).toEqual([{ cursor: session.cursor, text: "" }]);
    expect(session.setText(requests[0]!.cursor, "rit.")).toBe(true);
    expect(shown()).toMatch(/^s1=5\/2\{text=rit\.\} /);
    // On the numeric keypad's Enter as well.
    expect(press("NumpadEnter")).toBe(true);
    type("Enter");
    expect(requests.slice(1).map(({ text }) => text)).toEqual(["rit.", "rit."]);
    session.setText(requests[1]!.cursor, "");
    undoEach(session, () => shown().split(" ")[0], ["s1=5/2{text=rit.}", "s1=5/2"]);
    session.moveTo(at("0", KEYS_LOWER));
    type("Enter");
    session.moveTo(at("0", { ...DRUMS, bar: 2 }));
    type("Enter");
    session.setText(requests[3]!.cursor, "rit.");
    session.setText(requests[4]!.cursor, "fill");
    expect(shown(KEYS_LOWER)).toMatch(/^C3\/1\{text=rit\.\} /);
    expect(shown(DRUMS)).toMatch(/snare\/4\{text=fill\}/);
  });

  test("a rest nobody wrote is one to hang a text on: it is written once the text is saved, not when it is asked", () => {
    const mine = member({ given: "s1=5/4" });
    const requests = asked(mine);
    mine.type("→ Enter");
    expect(mine.shown()).toBe("s1=5/4 _/4 _/2 | ");
    expect(requests).toMatchObject([{ cursor: { at: "1/4" }, text: "" }]);
    mine.session.setText(requests[0]!.cursor, "tacet");
    expect(mine.shown()).toBe("s1=5/4 r/4{text=tacet} _/2 | ");
  });

  test("in input mode it is that of the beat just written, and typing goes on", () => {
    const mine = member({ parts: ["pitched"] });
    const requests = asked(mine);
    mine.type("N C Enter");
    mine.session.setText(requests[0]!.cursor, "C");
    mine.type("D");
    expect(mine.shown()).toBe("C5/4{text=C} D5/4 _/2 | ");
  });

  test("one of 65 characters is refused; the selection stays, whether it is asked for, refused or saved", () => {
    const mine = band();
    const requests = asked(mine);
    mine.type("Shift+→ Enter");
    const selected = mine.selected();
    expect(selected).not.toBeNull();
    expect(mine.session.setText(requests[0]!.cursor, "a".repeat(65))).toBe(false);
    expect(mine.selected()).toBe(selected);
    expect(mine.session.setText(requests[0]!.cursor, "a".repeat(64))).toBe(true);
    expect(mine.selected()).toBe(selected);
  });

  test("when another member took the bar away meanwhile it is not saved", () => {
    const mine = member({ parts: ["pitched"], given: "C5/4" });
    const requests = asked(mine);
    mine.type("Enter");
    const theirs = another(mine);
    theirs.session.deleteBars();
    theirs.send();
    expect(mine.session.setText(requests[0]!.cursor, "Solo")).toBe(false);
  });

  test("read-only it is not asked for, and not saved, the member told once", () => {
    const mine = band({ readOnly: true });
    const requests = asked(mine);
    const before = mine.json();
    mine.type("Enter NumpadEnter");
    expect(requests).toEqual([]);
    expect(mine.session.setText(mine.session.cursor!, "C")).toBe(false);
    expect(mine.json()).toEqual(before);
    expect(mine.refused.count).toBe(1);
  });

  test.each(PLATFORMS)("on %s, in its box, Enter saves and Esc leaves; a key that goes to the input method does neither", (platform) => {
    const effect = (key: string, more = {}) => textEntryEffectOf({ ...keyOf(key, platform), ...more }, platform);
    expect(["Enter", "NumpadEnter", "Esc"].map((key) => effect(key))).toEqual(["saveEntry", "saveEntry", "cancelEntry"]);
    // Choosing a word with Enter: while composing, and the keydown with which Safari ends a composition.
    for (const key of ["Enter", "Esc"]) expect([effect(key, { isComposing: true }), effect(key, { keyCode: 229 })]).toEqual([null, null]);
    // The letters typed and the keys of the score are the box's own.
    for (const key of ["A", "Shift+A", "5", "Shift+Enter", "Ctrl+Z", "Delete", "Space"]) expect(effect(key), key).toBeNull();
  });
});
