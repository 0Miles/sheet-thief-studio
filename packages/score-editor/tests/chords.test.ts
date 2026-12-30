// Chord symbols (docs/spec/commands.md, 5.5; docs/spec/keymap.md, 6.3): K or Ctrl+K on a staff or a
// TAB asks for a box beside the beat; in it Space saves the name and goes to the next beat, a rest
// too, Shift+Space to the one before, Enter saves and closes it, Esc closes it. A dialog and the
// properties panel set the chord of a beat; buttons take the chords up and down a semitone, and
// their diagrams on and off.
import { type ChordSymbolJSON, setKeySig, writeBeat } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { ChordRequest, ChordStep, Key } from "../src/index";
import { band, DRUMS, KEYS } from "./band";
import { another, changesOf, keyOf, member, type MemberOptions, undoEach } from "./support";

const AM: ChordSymbolJSON = { name: "Am", diagram: { frets: [0, 1, 2, 2, 0, -1], firstFret: 1 } };

/** A TAB of two bars: a note, a rest, a note in the first, nothing in the second; the cursor on the first note. What the box is asked for is kept. */
function tab(options: MemberOptions = {}) {
  const mine = member({ parts: ["fretted"], given: "s1=5/4 r/4 s2=7/2", ...options });
  const { session, json, barIds } = mine;
  const requests: ChordRequest[] = [];
  session.onEditChord((request) => requests.push(request));
  /** The chord symbols there are, each after its place: `0:1/4 Am`, with `*` for one that has a diagram. */
  const chords = (part = 0) =>
    barIds.flatMap((barId, bar) => (json().parts[part]!.content[barId]?.["0:0"] ?? []).flatMap(({ at, chord }) => (chord === undefined ? [] : [`${bar}:${at} ${chord.name}${chord.diagram ? "*" : ""}`])));
  /** A key in the box of the last request, with `typed` in it; the box goes on to the request it gives, as the page's does. */
  const inBox = (typed: string, key: string, more: Partial<Key> = {}): ChordStep => {
    const step = session.pressChord(requests.at(-1)!, typed, { ...keyOf(key), ...more });
    if (typeof step === "object" && step !== null) requests.push(step);
    return step;
  };
  return { ...mine, requests, chords, inBox };
}

describe("the box of chord symbols", () => {
  test("Space saves the name and goes to the next beat, over rests nobody wrote and the barline; each is one undo step", () => {
    const { type, session, place, requests, chords, inBox } = tab();
    type("K");
    expect(requests).toEqual([{ cursor: session.cursor, name: "" }]);
    expect(inBox("am7", "Space")).toEqual({ cursor: session.cursor, name: "" });
    expect(place()).toMatch(/^0:1\/4 /);
    inBox("D/F#", "Space");
    // On the string of the note there.
    expect(place()).toBe("0:1/2 @2");
    // Nothing typed writes nothing.
    inBox("", "Space");
    expect(place()).toMatch(/^1:0 /);
    // The last beat, a rest nobody wrote: the box stays there, with what it saved.
    expect(inBox("bb", "Space")).toEqual({ cursor: session.cursor, name: "Bb" });
    expect(place()).toMatch(/^1:0 /);
    expect(chords()).toEqual(["0:0 Am7", "0:1/4 D/F#", "1:0 Bb"]);
    undoEach(session, chords, [["0:0 Am7", "0:1/4 D/F#"], ["0:0 Am7"], []]);
  });

  test("Shift+Space goes back, to the first beat, where the box stays; an empty box takes the chord away", () => {
    const { type, session, place, chords, inBox } = tab();
    session.nameChord(session.cursor!, "C");
    type("→ K");
    expect(inBox("G", "Shift+Space")).toEqual({ cursor: session.cursor, name: "C" });
    expect(place()).toMatch(/^0:0 /);
    expect(inBox("", "Shift+Space")).toEqual({ cursor: session.cursor, name: "" });
    expect(chords()).toEqual(["0:1/4 G"]);
  });

  test("Enter saves and closes it, Esc closes it without saving, and a name left as it is, or none, makes no step", () => {
    const { type, session, requests, chords, inBox, doc } = tab();
    type("K");
    const changes = changesOf(doc);
    expect(inBox("Am", "Esc")).toBe("leave");
    expect(inBox("  ", "Enter")).toBe("leave");
    expect(changes.count).toBe(0);
    expect(inBox("Am", "NumpadEnter")).toBe("leave");
    expect(chords()).toEqual(["0:0 Am"]);
    type("Ctrl+K");
    expect(requests.at(-1)).toMatchObject({ name: "Am" });
    expect(inBox("Am", "Enter")).toBe("leave");
    expect(changes.count).toBe(1);
    expect(inBox("", "Enter")).toBe("leave");
    undoEach(session, chords, [["0:0 Am"], []]);
  });

  test("a name of 33 characters is refused and the box stays; one that is no chord is kept as typed", () => {
    const { type, chords, inBox, doc, place } = tab();
    type("K");
    const [was, changes] = [place(), changesOf(doc)];
    for (const key of ["Space", "Shift+Space", "Enter"]) expect(inBox("a".repeat(33), key)).toBe("stay");
    expect([place(), changes.count]).toEqual([was, 0]);
    expect(inBox("N.C.", "Enter")).toBe("leave");
    expect(chords()).toEqual(["0:0 N.C."]);
  });

  test("every other key is the box's own, and so is one that goes to an input method", () => {
    const { type, inBox, doc } = tab();
    type("K");
    const changes = changesOf(doc);
    for (const key of ["A", "-", "/", "Delete", "Backspace", "→", "↓", "Ctrl+Z", "Shift+Enter", "K"]) expect(inBox("Am", key), key).toBeNull();
    for (const key of ["Space", "Shift+Space", "Enter", "Esc"]) {
      expect(inBox("Am", key, { isComposing: true })).toBeNull();
      expect(inBox("Am", key, { keyCode: 229 })).toBeNull();
    }
    expect(changes.count).toBe(0);
  });

  test("a name put in the place of another takes its diagram's place too, where one is shown", () => {
    const { type, session, inBox, json, barIds, at } = tab();
    session.setChord(session.cursor!, AM);
    type("K");
    inBox("C", "Enter");
    const held = () => json().parts[0]!.content[barIds[0]!]!["0:0"]![0]!.chord;
    expect(held()).toEqual({ name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } });
    // The same name leaves the diagram a member made.
    session.setChord(at("0"), { name: "C", diagram: { frets: [3, 1, 0, 2, 3, -1], firstFret: 1 } });
    type("K");
    inBox("c", "Enter");
    expect(held()).toEqual({ name: "C", diagram: { frets: [3, 1, 0, 2, 3, -1], firstFret: 1 } });
  });

  test("in input mode it is the chord of the note just written, and typing goes on after Enter; Space ends input mode", () => {
    const { type, session, requests, mode, place, shown, inBox } = tab({ parts: ["pitched"], given: () => {} });
    type("N C K");
    expect(requests).toMatchObject([{ cursor: { at: "0" }, name: "" }]);
    inBox("C", "Enter");
    expect(mode()).toBe("input 4");
    type("D K");
    inBox("G", "Shift+Space");
    expect(mode()).toBe("normal 4");
    expect(place()).toMatch(/^0:0 /);
    expect(shown()).toBe("C5/4{chord=C} D5/4{chord=G} _/2 | ");
    expect(session.mark).toBeNull();
  });

  test("a selection stays when the box opens and when it saves, and ends once the box goes on", () => {
    const { type, selected, inBox } = tab();
    type("Shift+→ K");
    const was = selected();
    expect(was).not.toBeNull();
    inBox("Am", "Enter");
    expect(selected()).toBe(was);
    inBox("Am", "Space");
    expect(selected()).toBeNull();
  });

  test("on the chord symbol selected it is that one", () => {
    const { type, session, requests } = tab();
    session.nameChord(session.cursor!, "Am");
    type("]");
    while (session.mark?.kind !== "chord") type("]");
    type("K");
    expect(requests).toEqual([{ cursor: session.cursor, name: "Am" }]);
  });

  test("drums have none: K is no key there, and the button asks for nothing", () => {
    const { press, session, requests, at, json } = tab({ parts: ["percussion"], given: "kick/4" });
    const before = json();
    expect([press("K"), press("Ctrl+K")]).toEqual([false, false]);
    expect(session.run({ effect: "chord" })).toBe(false);
    expect([session.nameChord(at("0"), "Am"), session.setChord(at("0"), AM)]).toEqual([false, false]);
    expect(requests).toEqual([]);
    expect(json()).toEqual(before);
  });

  test("a second voice nothing is written in has no beat to put one on; the box goes over its empty bars", () => {
    const { type, session, requests, at, inBox, doc, place } = tab({ parts: ["pitched"], bars: 3, given: "C5/1" });
    session.moveTo(at("0", { voice: "0:1" }));
    expect(session.run({ effect: "chord" })).toBe(false);
    expect(requests).toEqual([]);
    for (const bar of [0, 2]) writeBeat(doc, at("0", { bar, voice: "0:1" }), { value: 1 }, { n60: { spell: "C" } });
    type("K");
    inBox("C", "Space");
    expect(place()).toMatch(/^0\/0:1 2:0 /);
    inBox("", "Shift+Space");
    expect(place()).toMatch(/^0\/0:1 0:0 /);
  });

  test("when another member took the bar away meanwhile, nothing is saved, and a name typed is said to be lost; left as it was, or with Esc, the box just closes", () => {
    const mine = tab();
    mine.type("K");
    const theirs = another(mine);
    theirs.session.deleteBars();
    theirs.send();
    const changes = changesOf(mine.doc);
    for (const key of ["Space", "Enter"]) {
      expect(mine.inBox("Am", key)).toBe("gone");
      expect(mine.inBox("", key)).toBe("leave");
    }
    expect(mine.inBox("Am", "Esc")).toBe("leave");
    expect(changes.count).toBe(0);
  });

  test("what another member wrote on the beat meanwhile stays when nothing is changed in the box; a name typed takes its place", () => {
    for (const [before, after] of [[undefined, "G7"], ["Am", "Am7"]] as const) {
      const mine = tab();
      if (before !== undefined) mine.session.nameChord(mine.at("0"), before);
      mine.type("K");
      const theirs = another(mine);
      theirs.session.nameChord(theirs.at("0"), after);
      theirs.sync();
      const changes = changesOf(mine.doc);
      expect(mine.inBox(before ?? "", "Space")).toMatchObject({ cursor: { at: "1/4" }, name: "" });
      expect(mine.inBox("", "Shift+Space")).toMatchObject({ cursor: { at: "0" }, name: after });
      mine.requests.push({ cursor: mine.at("0"), name: before ?? "" });
      expect(mine.inBox(before ?? "", "Enter")).toBe("leave");
      expect([mine.chords(), changes.count]).toEqual([[`0:0 ${after}`], 0]);
      expect(mine.inBox("D", "Enter")).toBe("leave");
      expect(mine.chords()).toEqual(["0:0 D"]);
    }
  });

  test("read-only, no box is asked for, and nothing is saved, the member told once", () => {
    const { type, session, requests, refused, chords, at } = tab({ readOnly: true });
    type("K Ctrl+K");
    expect(requests).toEqual([]);
    expect(session.pressChord({ cursor: at("0"), name: "" }, "Am", keyOf("Space"))).toBe("leave");
    expect([session.setChord(at("0"), AM), session.nameChord(at("0"), "Am")]).toEqual([false, false]);
    expect(chords()).toEqual([]);
    expect(refused.count).toBe(1);
  });
});

test("the dialog and the properties panel set the chord of the beat they name, and the cursor and the selection stay", () => {
  const { type, session, place, selected, chords, at } = tab();
  type("Shift+→");
  const was = [place(), selected()];
  expect(session.setChord(at("0", { bar: 1 }), AM)).toBe(true);
  expect(session.chordAt(at("0", { bar: 1 }))).toEqual(AM);
  expect(session.nameChord(at("1/4"), " gm ")).toBe(true);
  expect(chords()).toEqual(["0:1/4 Gm", "1:0 Am*"]);
  expect(session.setChord(at("0"), { name: "" })).toBe(false);
  expect(session.nameChord(at("0"), "x".repeat(33))).toBe(false);
  expect(session.setChord(at("0", { bar: 1 }), null)).toBe(true);
  expect(session.chordAt(at("0", { bar: 1 }))).toBeUndefined();
  expect(chords()).toEqual(["0:1/4 Gm"]);
  expect([place(), selected()]).toEqual(was);
});

describe("the buttons of the chords there are", () => {
  /** Am with its diagram on the first beat, G on the third, both on the TAB. */
  const written = () => {
    const mine = tab({ given: "s1=5/4 r/4 s2=7/2" });
    mine.session.setChord(mine.at("0"), AM);
    mine.session.nameChord(mine.at("1/2"), "G");
    return mine;
  };

  test("a semitone up or down is that of the chord at the cursor, or of all those selected, one undo step, in the key there", () => {
    const { session, type, chords, selected, doc, at } = written();
    type("End");
    expect(session.run({ effect: "moveChords", by: 1 })).toBe(true);
    expect(chords()).toEqual(["0:0 Am*", "0:1/2 G#"]);
    type("Ctrl+Z");
    setKeySig(doc, at("0"), { fifths: -1, mode: "major" });
    type("Ctrl+A");
    const was = selected();
    session.run({ effect: "moveChords", by: 1 });
    expect(chords()).toEqual(["0:0 Bbm*", "0:1/2 Ab"]);
    expect(selected()).toBe(was);
    session.run({ effect: "moveChords", by: -1 });
    expect(chords()).toEqual(["0:0 Am*", "0:1/2 G"]);
    type("Ctrl+Z Ctrl+Z");
    expect(chords()).toEqual(["0:0 Am*", "0:1/2 G"]);
  });

  test("the diagrams come on every chord that is without, then go off them all", () => {
    const { session, type, chords } = written();
    type("Ctrl+A");
    expect(session.run({ effect: "chordDiagrams" })).toBe(true);
    expect(chords()).toEqual(["0:0 Am*", "0:1/2 G*"]);
    session.run({ effect: "chordDiagrams" });
    expect(chords()).toEqual(["0:0 Am", "0:1/2 G"]);
  });

  test("with a chord symbol selected they are of that one, which stays selected", () => {
    const { session, chords, at } = written();
    expect(session.selectMark({ ...at("1/2"), kind: "chord" })).toBe(true);
    session.run({ effect: "moveChords", by: -1 });
    session.run({ effect: "chordDiagrams" });
    expect(chords()).toEqual(["0:0 Am*", "0:1/2 Gb*"]);
    expect(session.mark).toMatchObject({ kind: "chord", at: "1/2" });
  });

  test("in input mode they are of the note just written, and typing goes on", () => {
    const { type, session, shown, inBox } = tab({ parts: ["pitched"], given: () => {} });
    type("N C K");
    inBox("C", "Enter");
    session.run({ effect: "moveChords", by: 1 });
    type("D");
    expect(shown()).toBe("C5/4{chord=C#} D5/4 _/2 | ");
  });

  test("where there is no chord they do nothing, and say so; the parts without any are left out of a selection", () => {
    const { type, session, doc } = written();
    type("→");
    const changes = changesOf(doc);
    for (const action of [{ effect: "moveChords", by: 1 }, { effect: "chordDiagrams" }] as const) expect(session.run(action)).toBe(false);
    expect(changes.count).toBe(0);
    const mine = band();
    mine.session.nameChord(mine.at("0", KEYS), "Am");
    mine.type("Ctrl+A");
    expect(mine.session.run({ effect: "moveChords", by: -1 })).toBe(true);
    expect(mine.session.chordAt(mine.at("0", KEYS))).toEqual({ name: "Abm" });
    mine.session.moveTo(mine.at("0", DRUMS));
    expect(mine.session.run({ effect: "moveChords", by: -1 })).toBe(false);
  });

  test("notes moved leave the chord over them as it is, as in MuseScore", () => {
    const { type, chords } = written();
    type("Ctrl+A ↑");
    expect(chords()).toEqual(["0:0 Am*", "0:1/2 G"]);
  });
});

test("a chord and a verse two members put on one beat at once are both there, and each undoes their own", () => {
  const mine = member({ given: "s1=5/4" });
  const theirs = another(mine);
  mine.session.nameChord(mine.at("0"), "Am");
  theirs.session.setLyric(theirs.at("0"), "la", "lyric2");
  theirs.sync();
  expect(mine.shown()).toBe("s1=5/4{lyric2=la,chord=Am} _/4 _/2 | ");
  mine.type("Ctrl+Z");
  theirs.sync();
  expect(theirs.shown()).toBe("s1=5/4{lyric2=la} _/4 _/2 | ");
  theirs.type("Ctrl+Z");
  expect(theirs.shown()).toBe("s1=5/4 _/4 _/2 | ");
});
