// Typing on drums (docs/spec/commands.md, 5.1; docs/spec/keymap.md, 4.2): the eight letters of the
// kit, the other pieces from the drum pads, a piece added with Shift, the line of the cursor, ghost
// and accent, and the second voice for the feet.
import { DRUM_PIECES, type DrumPieceName, addNotes } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { member, type MemberOptions, PLATFORMS, undoEach } from "./support";

const kit = (given?: string, options: MemberOptions = {}) => member({ parts: ["percussion"], ...(given !== undefined && { given }), ...options });
const pieces = (shown: string, beat = 0) => shown.split(" ")[beat]!.split("/")[0]!.split("+").sort();

test("a letter writes its piece and goes on, with Shift it is added to the beat just written, each one undo step", () => {
  const { type, shown, place, session } = kit();
  type("N E Shift+A B Shift+C");
  expect(shown()).toBe("kick+crash/4 snare+hiHatClosed/4 _/2 | ");
  expect(place()).toBe(`0:1/2 @${DRUM_PIECES.hiHatClosed.line}`);
  undoEach(session, shown, ["kick+crash/4 snare/4 _/2 | ", "kick+crash/4 _/4 _/2 | ", "crash/4 _/4 _/2 | ", " | "]);
});

describe("the voice of a piece, as in MuseScore's kits", () => {
  const feet = { voice: "0:1" };

  test("the kick and the pedal hi-hat are written in the second voice, over the hands of the first, which stay", () => {
    const { type, shown, place, session } = kit("hiHatClosed/8 hiHatClosed/8 hiHatClosed/8 hiHatClosed/8");
    type("N 5 A");
    expect(place()).toMatch(/^0\/0:1 0:1\/4 /);
    type("B");
    // The snare is in the first voice, where the quarter chosen is written over two eighths.
    expect(shown()).toBe("hiHatClosed/8 hiHatClosed/8 snare/4 _/2 | ");
    expect(shown(feet)).toBe("kick/4 _/4 _/2 | ");
    expect(place()).toMatch(/^0:1\/2 /);
    session.run({ effect: "drum", piece: "hiHatPedal", chord: false });
    expect(shown(feet)).toBe("kick/4 _/4 hiHatPedal/4 _/4 | ");
    type("Ctrl+Z");
    expect(shown(feet)).toBe("kick/4 _/4 _/2 | ");
  });

  test("from off the beats of that voice too: what sounds there is cut short", () => {
    const { type, shown } = kit();
    type("N 5 A 4 Home C C A C");
    expect(shown(feet)).toBe("kick/4 kick/8 _/8 _/2 | ");
    expect(shown()).toBe("hiHatClosed/8 hiHatClosed/8 _/8 hiHatClosed/8 _/2 | ");
    type("Home → 4 A");
    expect(shown(feet)).toBe("kick/8 kick/8 kick/8 _/8 _/2 | ");
  });

  test("with Shift a piece joins the beat just written, or the one the cursor is on, whatever its voice", () => {
    const { type, shown } = kit();
    type("N A Shift+C");
    expect(shown(feet)).toBe("kick+hiHatClosed/4 _/4 _/2 | ");
    expect(shown()).toBe(" | ");
  });

  test("in a tuplet of either voice it is written in the voice of the cursor", () => {
    const { type, shown } = kit();
    type("N Ctrl+3 C A C");
    expect(shown()).toBe("hiHatClosed/8t3 kick/8t3 hiHatClosed/8t3 _/4 _/2 | ");
    expect(shown(feet)).toBe(" | ");
  });

  test("the mouse writes it there too, with `replace` over what that voice has there", () => {
    const { session, at, shown, type } = kit("hiHatClosed/4 hiHatClosed/4");
    type("N");
    session.placeNote(at("0", { line: DRUM_PIECES.kick.line }));
    expect([shown(), shown(feet)]).toEqual(["hiHatClosed/4 hiHatClosed/4 _/2 | ", "kick/4 _/4 _/2 | "]);
    session.placeNote(at("1/4", { line: DRUM_PIECES.snare.line }), { replace: true });
    expect([shown(), shown(feet)]).toEqual(["hiHatClosed/4 snare/4 _/2 | ", "kick/4 _/4 _/2 | "]);
    // The crash pointed at from the second voice is one of the first.
    session.placeNote(at("0", { voice: "0:1", line: DRUM_PIECES.crash.line }));
    expect(shown()).toBe("hiHatClosed+crash/4 snare/4 _/2 | ");
  });
});

test("a piece already there stays when added again: nothing to undo", () => {
  const { type, shown, session } = kit("kick+snare/4");
  type("Shift+A Shift+B");
  expect(shown()).toBe("kick+snare/4 _/4 _/2 | ");
  expect(session.canUndo).toBe(false);
});

test("the pads have all 18 pieces, written as the letters do, and added", () => {
  const { session, shown, type } = kit(undefined, { bars: 5 });
  const names = Object.keys(DRUM_PIECES) as DrumPieceName[];
  expect(names).toHaveLength(18);
  type("N");
  for (const piece of names) expect(session.run({ effect: "drum", piece, chord: false })).toBe(true);
  const written = (voice: 0 | 1) => shown({ voice: `0:${voice}` }).split(/[ |]+/).flatMap((beat) => (/^[a-z]/i.test(beat) ? [beat.split("/")[0]] : []));
  for (const voice of [0, 1] as const) expect(written(voice)).toEqual(names.filter((name) => DRUM_PIECES[name].voice === voice));
  const chord = kit();
  chord.type("N");
  for (const piece of names) chord.session.run({ effect: "drum", piece, chord: true });
  // All on the kick's beat.
  expect(pieces(chord.shown({ voice: "0:1" }))).toEqual([...names].sort());
});

test("a letter in normal mode writes over the beat selected, as long as it, and typing begins", () => {
  const { type, shown, mode } = kit("kick/8 snare/8");
  type("→ D");
  expect(shown()).toBe("kick/8 hiHatOpen/8 _/4 _/2 | ");
  expect(mode()).toBe("input 8");
});

test.each(PLATFORMS)("on %s, Delete on a line takes off every piece drawn there, in one undo step, and leaves the others", (platform) => {
  const { type, shown, session, place } = kit("snare+hiHatClosed+hiHatOpen+crash/4", { platform });
  type("Home Alt+↑ Alt+↑ Alt+↓");
  expect(place()).toBe(`0:0 @${DRUM_PIECES.hiHatClosed.line}`);
  type("Delete");
  expect(pieces(shown())).toEqual(["crash", "snare"]);
  undoEach(session, () => pieces(shown()), [["crash", "hiHatClosed", "hiHatOpen", "snare"]]);
});

test("Delete on a line no piece is drawn on leaves the beat as it is; the last piece gone, a rest stays", () => {
  const { type, shown, session } = kit("snare/4");
  type("↑ Delete");
  expect(shown()).toBe("snare/4 _/4 _/2 | ");
  expect(session.canUndo).toBe(false);
  type("↓ Delete");
  expect(shown()).toBe("r/4 _/4 _/2 | ");
});

test("a piece the interface does not offer has no line: Delete leaves it, a rest is written over it", () => {
  const { doc, session, type, shown } = kit("kick/4");
  // An acoustic kick, as an import may bring: alphaTab draws it a step below the kick.
  addNotes(doc, session.cursor!, { p35: {} });
  type("Delete");
  expect(shown()).toBe("p35/4 _/4 _/2 | ");
  type("↓ Delete");
  expect(shown()).toBe("p35/4 _/4 _/2 | ");
  type("0");
  expect(shown()).toBe("r/4 _/4 _/2 | ");
});

test("↑ and ↓ move over the staff positions in both modes, from 12 below the staff to -4 above it, and stop there", () => {
  for (const mode of ["", "N "]) {
    const { type, place } = kit();
    expect(place()).toBe("0:0 @4");
    type(`${mode}${"↓ ".repeat(20)}↓`);
    expect(place()).toBe("0:0 @12");
    type(`${"↑ ".repeat(20)}↑`);
    expect(place()).toBe("0:0 @-4");
  }
});

describe("the marks of a piece", () => {
  test.each(PLATFORMS)("on %s, Shift+X and Shift+V turn ghost and accent on and off on every piece of the cursor's line, one undo step each", (platform) => {
    // The rim shot is on the snare's line.
    const { type, shown, session } = kit("kick+snare+rimShot/4", { platform });
    const states = ["Shift+X", "Shift+V", "Shift+X"].map((key) => {
      type(key);
      return shown();
    });
    expect(states).toEqual([
      "kick+snare{ghost}+rimShot{ghost}/4 _/4 _/2 | ",
      "kick+snare{ghost,accent}+rimShot{ghost,accent}/4 _/4 _/2 | ",
      "kick+snare{accent}+rimShot{accent}/4 _/4 _/2 | ",
    ]);
    undoEach(session, shown, [states[1], states[0], "kick+snare+rimShot/4 _/4 _/2 | "]);
  });

  test("in input mode they go on the piece just written; on an empty line, and on a rest, on none", () => {
    const { type, shown, session } = kit();
    type("N B Shift+X");
    expect(shown()).toBe("snare{ghost}/4 _/4 _/2 | ");
    type("→ Shift+X Shift+V Esc Home ↑ Shift+X");
    expect(shown()).toBe("snare{ghost}/4 _/4 _/2 | ");
    undoEach(session, shown, ["snare/4 _/4 _/2 | ", " | "]);
  });

  test("a piece written over another is a new one: its marks are not the old one's", () => {
    const { type, shown } = kit("snare/4");
    type("Shift+X N B");
    expect(shown()).toBe("snare/4 _/4 _/2 | ");
  });
});

test.each(PLATFORMS)("on %s, in the second voice typing, moving and undo leave the first voice as it is (#45)", (platform) => {
  const { type, shown, place, session } = kit("hiHatClosed/4 hiHatClosed/4", { platform });
  const feet = () => shown({ voice: "0:1" });
  type("N Ctrl+Alt+2");
  // An empty second voice: the places of the first.
  expect(place()).toMatch(/^0\/0:1 0:0 /);
  type("A A");
  session.run({ effect: "drum", piece: "hiHatPedal", chord: true });
  expect(feet()).toBe("kick/4 kick+hiHatPedal/4 _/2 | ");
  type("← ←");
  expect(place()).toMatch(/^0\/0:1 0:0 /);
  // Into the next bar: its second voice is empty.
  type("Ctrl+→ A Shift+B");
  expect(feet()).toBe("kick/4 kick+hiHatPedal/4 _/2 | kick+snare/4 _/4 _/2");
  expect(shown()).toBe("hiHatClosed/4 hiHatClosed/4 _/2 | ");
  undoEach(session, feet, ["kick/4 kick+hiHatPedal/4 _/2 | kick/4 _/4 _/2", "kick/4 kick+hiHatPedal/4 _/2 | ", "kick/4 kick/4 _/2 | ", "kick/4 _/4 _/2 | ", " | "]);
  type("Ctrl+Alt+1");
  expect(place()).toMatch(/^\d:/);
});

test("the keys of the TAB's techniques and of the staff's notes are none of the drums'", () => {
  const { press, shown } = kit("kick/4");
  for (const key of ["Shift+U", "Shift+J", "Shift+Y", "Shift+L", "Shift+P", "Shift+N", "Shift+K", ";", "8", "9", "K", "J"]) expect(press(key), key).toBe(false);
  expect(shown()).toBe("kick/4 _/4 _/2 | ");
});

test("where a tuplet of either voice goes over the time without a beat that starts there, a piece stays in the voice of the cursor", () => {
  const triplet = ({ session, type }: ReturnType<typeof kit>) => (type("N 5 Ctrl+3"), session.run({ effect: "escape" }));
  const hats = kit();
  triplet(hats);
  hats.type("N 4 C C C Esc Home N Ctrl+Alt+2 4 A A");
  const feet = hats.shown({ voice: "0:1" });
  for (const [put, left] of [[() => hats.type("B"), "kick/8 snare/8"], [() => void hats.session.placeNote({ ...hats.at("1/8", { voice: "0:1" }), line: DRUM_PIECES.snare.line }), "kick/8 kick+snare/8"]] as const) {
    hats.session.moveTo(hats.at("1/8", { voice: "0:1" }));
    put();
    expect(hats.shown({ voice: "0:1" })).toBe(`${left} _/4 _/2 | `);
    hats.type("Ctrl+Z");
    expect(hats.shown({ voice: "0:1" })).toBe(feet);
  }
  const snares = kit("snare/8 snare/8");
  snares.type("N Ctrl+Alt+2 5 Ctrl+3");
  snares.session.moveTo(snares.at("1/8"));
  snares.type("4 A");
  expect(snares.shown()).toBe("snare/8 kick/8 _/4 _/2 | ");
});

describe("ties, as on any other part", () => {
  const feet = { voice: "0:1" };

  test("T writes the piece just written again, tied, in its own voice, and in normal mode ties a note to the same piece only", () => {
    const { type, shown } = kit();
    type("N 6 A T T T T");
    expect(shown(feet)).toBe("kick/2 ~kick/2 | ~kick/2 ~kick/2");
    const other = kit("snare+crash/4 hiHatClosed+crash/4 snare/4");
    other.type("Shift+→ T");
    expect(other.shown()).toBe("snare+crash/4 hiHatClosed+~crash/4 snare/4 _/4 | ");
    expect(other.session.tied).toBe(true);
    other.type("T");
    expect(other.shown()).toBe("snare+crash/4 hiHatClosed+crash/4 snare/4 _/4 | ");
  });

  test("a note over the middle of a held one, or over its start, leaves no tie that goes on from nothing", () => {
    const { type, shown, session, at } = kit();
    type("N 6 E T T");
    expect(shown()).toBe("crash/2 ~crash/2 | ~crash/2 _/2");
    session.moveTo(at("1/2"));
    type("5 B");
    expect(shown()).toBe("crash/2 snare/4 crash/4 | ~crash/2 _/2");
  });

  test("made longer or pasted over a barline, they are cut there and tied", () => {
    const { type, shown, session, at } = kit("r/2 kick/4 snare/4");
    session.moveTo(at("1/2"));
    type("Shift+→ Shift+W");
    expect(shown()).toBe("r/2 kick/4. snare/8 | ~snare/4 _/4 _/2");
    const copied = kit("crash/2 snare/4");
    const taken = copied.session.copy()!;
    copied.session.moveTo(copied.at("3/4"));
    copied.session.paste(taken);
    expect(copied.shown()).toBe("crash/2 snare/4 crash/4 | ~crash/4 _/4 _/2");
  });

  test("Delete takes one that goes on from another only, and what is tied on from it is a note of its own", () => {
    const { type, shown, session, at } = kit();
    type("N 6 E T T Esc");
    session.moveTo(at("1/2", { line: DRUM_PIECES.crash.line }));
    type("Delete");
    expect(shown()).toBe("crash/2 r/2 | crash/2 _/2");
  });
});
