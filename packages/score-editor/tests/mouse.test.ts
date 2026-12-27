// The mouse (docs/spec/views.md, 2.1; docs/spec/commands.md, 5.1): in normal mode a click selects, in input
// mode it puts a note where the pointer is (`EditorSession.placeNote`).
import { DRUM_PIECES } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { member, undoEach } from "./support";

describe("a click", () => {
  test("puts the cursor on that note, ends the selection, and changes nothing", () => {
    const { session, at, place, selected, mode, shown, type } = member({ parts: ["pitched"], given: "C5+E5/4 G4/8" });
    type("Shift+→");
    session.moveTo(at("0", { line: 1 }));
    expect(selected()).toBeNull();
    expect(place()).toBe("0:0 @1");
    // The note selected is the one worked on, the others of the chord not.
    type("↑");
    expect(shown().split("/")[0]!.split("+").sort()).toEqual(["C5", "F5"]);
    session.moveTo(at("1/4", { line: 6 }));
    expect(mode()).toBe("normal 8");
  });

  test("on a time inside a beat goes to the place that holds it", () => {
    const { session, at, place } = member({ given: "s1=5/2" });
    session.moveTo(at("3/8", { line: 1 }));
    expect(place()).toBe("0:0 @1");
    session.moveTo(at("7/8", { line: 2 }));
    expect(place()).toBe("0:1/2 @2");
  });

  test("on an empty string of a TAB stays on that string, for a fret to be typed there", () => {
    const { session, at, place, type, shown } = member({ given: "s1=5/4" });
    session.moveTo(at("0", { line: 4 }));
    expect(place()).toBe("0:0 @4");
    type("7");
    expect(shown()).toBe("s1=5+s4=7/4 _/4 _/2 | ");
  });

  test("with Shift extends the selection from where the cursor was, over bars, staves and parts", () => {
    const { session, at, selected } = member({ parts: ["fretted", "grand"], given: "s1=5/4 s1=7/4" });
    session.moveTo(at("1/4"), { extend: true });
    expect(selected()).toBe("0:0 – 0:1/4");
    session.moveTo(at("0", { bar: 1, part: 1, voice: "1:0" }), { extend: true });
    expect(selected()).toBe("0:0 – 1/1:0 1:0");
    session.moveTo(at("0"), { extend: true });
    expect(selected()).toBe("0:0 – 0:0");
  });

  test("on no beat selects the whole bar, and with Shift the bars up to it", () => {
    const { session, at, selected } = member({ bars: 4 });
    session.moveTo(at("0", { bar: 1 }), { bar: true });
    expect(selected()).toBe("bars 1 – 1");
    session.moveTo(at("0", { bar: 3 }), { bar: true, extend: true });
    expect(selected()).toBe("bars 1 – 3");
    session.moveTo(at("0", { bar: 0 }), { bar: true, extend: true });
    expect(selected()).toBe("bars 1 – 0");
  });

  test("in input mode moves the cursor and stays in it, the duration chosen kept", () => {
    const { session, at, mode, place, type, shown } = member({ parts: ["pitched"], given: "C5/2 D5/2" });
    type("N 4");
    session.moveTo(at("1/2", { line: 3 }));
    expect(mode()).toBe("input 8");
    expect(place()).toBe("0:1/2 @3");
    type("E");
    expect(shown()).toBe("C5/2 E5/8 D5/8 ~D5/4 | ");
    // From the note just written: that one, and not where the next would go, is what the selection starts on.
    session.moveTo(at("0"), { extend: true });
    expect(session.selection).toMatchObject({ kind: "beats", anchorAt: "1/2", focusAt: "0" });
  });

  test("on nothing at all takes the cursor away, and with it input mode", () => {
    const { session, place, mode, type, at } = member();
    type("N");
    session.moveTo(null);
    expect(place()).toBeNull();
    expect(mode()).toBe("normal 4");
    expect(session.press({ code: "Digit5" })).toBe(false);
    expect(session.run({ effect: "fret", fret: 5 })).toBe(false);
    session.moveTo(at("0"));
    expect(place()).toBe("0:0 @1");
  });
});

describe("a note put with the mouse in input mode", () => {
  test("in normal mode there is none", () => {
    const { session, at, shown } = member({ parts: ["pitched"] });
    expect(session.placeNote(at("0", { line: 2 }))).toBe(false);
    expect(shown()).toBe(" | ");
  });

  test("on a staff is the note of the line in the key, as long as chosen; the cursor goes on after it, one step", () => {
    const { session, at, shown, place, type } = member({ parts: ["pitched"], given: (score) => score.inKey({ fifths: 1, mode: "major" }) });
    type("N 4");
    // Line 0 is F5, sharp in G major; line 8 is E4.
    expect(session.placeNote(at("0", { line: 0 }))).toBe(true);
    expect(place()).toBe("0:1/8 @0");
    expect(session.placeNote(at("1/2", { line: 8 }))).toBe(true);
    expect(shown()).toBe("F#5/8 _/8 _/4 E4/8 _/8 _/4 | ");
    expect(place()).toBe("0:5/8 @8");
    // Then the keyboard goes on from there: Shift and a letter on the note just put.
    type("Shift+G F");
    expect(shown()).toBe("F#5/8 _/8 _/4 E4+G4/8 F#4/8 _/4 | ");
    undoEach(session, shown, ["F#5/8 _/8 _/4 E4+G4/8 _/8 _/4 | ", "F#5/8 _/8 _/4 E4/8 _/8 _/4 | ", "F#5/8 _/8 _/4 _/2 | ", " | "]);
  });

  test("the bass staff of a keyboard reads its own lines", () => {
    const { session, at, shown, type } = member({ parts: ["grand"] });
    type("N");
    // The middle line of a bass clef is D3.
    session.placeNote(at("0", { voice: "1:0", line: 4 }));
    expect(shown({ voice: "1:0" })).toBe("D3/4 _/4 _/2 | ");
    expect(shown()).toBe(" | ");
  });

  test("takes the accidental chosen, for that note only", () => {
    const { session, at, shown, type, mode } = member({ parts: ["pitched"] });
    type("N -");
    session.placeNote(at("0", { line: 4 }));
    expect(mode()).toBe("input 4");
    session.placeNote(at("0", { bar: 1, line: 4 }));
    session.placeNote(at("1/4", { line: 3 }));
    expect(shown()).toBe("Bb4/4 C5/4 _/2 | B4/4 _/4 _/2");
  });

  test("is as sharp or flat as the last note on its line in the bar", () => {
    const { session, at, shown, type } = member({ parts: ["pitched"], given: "Bb4/4 D5/4" });
    type("N");
    session.placeNote(at("1/2", { line: 4 }));
    session.placeNote(at("1/4", { line: 4 }));
    session.placeNote(at("0", { bar: 1, line: 4 }));
    expect(shown()).toBe("Bb4/4 Bb4+D5/4 Bb4/4 _/4 | B4/4 _/4 _/2");
  });

  test("may start inside a rest", () => {
    const { session, at, shown, type } = member({ parts: ["pitched"] });
    type("N 4");
    session.placeNote(at("3/8", { line: 4 }));
    expect(shown()).toBe("_/4 _/8 B4/8 _/2 | ");
  });

  test("is added to a beat as long as the duration chosen, and written over one of another length; `replace` writes over it either way, as Shift does in MuseScore", () => {
    const { session, at, shown, type } = member({ parts: ["pitched"], given: "B4/4 B4/4 B4/4 B4/8" });
    const heads = (index: number) => shown().split(" ")[index]!.split(/[/+]/).slice(0, -1).sort();
    type("N");
    session.placeNote(at("0", { line: 2 }));
    expect(heads(0)).toEqual(["B4", "D5"]);
    session.placeNote(at("3/4", { line: 2 }));
    expect(shown().split(" | ")[0]!.split(" ").at(-1)).toBe("D5/4");
    session.placeNote(at("1/4", { line: 2 }), { replace: true });
    expect(heads(1)).toEqual(["D5"]);
    type("4");
    session.placeNote(at("1/2", { line: 2 }), { replace: true });
    expect(shown().split(" ").slice(2, 4)).toEqual(["D5/8", "B4/8"]);
  });

  test("on a TAB is the fret typed last, open before any, and the cursor stays on it", () => {
    const { session, at, shown, place, type } = member();
    type("N");
    session.placeNote(at("0", { line: 3 }));
    expect(shown()).toBe("s3=0/4 _/4 _/2 | ");
    expect(place()).toBe("0:0 @3");
    type("1 ~2");
    session.placeNote(at("0", { line: 4 }));
    session.placeNote(at("1/2", { line: 5 }));
    expect(shown()).toBe("s3=12+s4=12/4 _/4 s5=12/4 _/4 | ");
    expect(place()).toBe("0:1/2 @5");
  });

  test("on drums is the piece of the line, the one typed last where several share it", () => {
    const { session, at, shown, type } = member({ parts: ["percussion"] });
    type("N");
    session.placeNote(at("0", { line: DRUM_PIECES.crash.line }));
    session.placeNote(at("1/4", { line: DRUM_PIECES.hiHatClosed.line }));
    expect(shown()).toBe("crash/4 hiHatClosed/4 _/2 | ");
    session.run({ effect: "drum", piece: "hiHatOpen", chord: false });
    session.placeNote(at("3/4", { line: DRUM_PIECES.hiHatClosed.line }));
    expect(shown()).toBe("crash/4 hiHatClosed/4 hiHatOpen/4 hiHatOpen/4 | ");
    // What a preview shows is what a click writes.
    expect(session.noteOn(at("0", { line: DRUM_PIECES.hiHatClosed.line }))).toEqual({ piece: "hiHatOpen" });
    expect(session.noteOn(at("0", { line: DRUM_PIECES.crash.line }))).toEqual({ piece: "crash" });
    expect(session.noteOn(at("0", { line: 12 }))).toBeNull();
    // One the mouse put there is not the one typed last, on a beat of its own or not: the open hi-hat stays the one chosen.
    session.placeNote(at("0", { bar: 1, line: DRUM_PIECES.snare.line }));
    session.placeNote(at("0", { bar: 1, line: DRUM_PIECES.crash.line }));
    session.placeNote(at("1/4", { bar: 1, line: DRUM_PIECES.hiHatClosed.line }));
    expect(shown().split(" | ")[1]).toBe("snare+crash/4 hiHatOpen/4 _/2");
    session.run({ effect: "drum", piece: "rideBell", chord: true });
    session.placeNote(at("1/2", { bar: 1, line: DRUM_PIECES.ride.line }));
    expect(shown().split(" | ")[1]).toBe("snare+crash/4 hiHatOpen+rideBell/4 rideBell/4 _/4");
    // No piece is drawn far below the staff.
    expect(session.placeNote(at("0", { line: 12 }))).toBe(false);
  });

  test("goes to another part and voice than the cursor's, with the cursor", () => {
    const { session, at, shown, place, type } = member({ parts: ["fretted", "pitched"] });
    type("N");
    session.placeNote(at("0", { part: 1, voice: "0:1", line: 3 }));
    expect(shown({ part: 1, voice: "0:1" })).toBe("C5/4 _/4 _/2 | ");
    expect(place()).toBe("1/0:1 0:1/4 @3");
  });

  test("over the barline is cut and tied; in a part or a bar that is gone, or in a place that is none, there is none", () => {
    const { session, at, shown, type } = member({ parts: ["pitched"] });
    type("N 6");
    session.placeNote(at("3/4", { line: 3 }));
    expect(shown()).toBe("_/2 _/4 C5/4 | ~C5/4 _/4 _/2");
    const before = shown();
    expect(session.placeNote({ ...at("0"), barId: "gone" })).toBe(false);
    expect(session.placeNote({ ...at("0"), partId: "gone" })).toBe(false);
    expect(session.placeNote(at("5/4"))).toBe(false);
    expect(session.placeNote(at("nowhere"))).toBe(false);
    expect(shown()).toBe(before);
  });
});
