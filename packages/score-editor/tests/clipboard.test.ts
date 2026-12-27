// Copy, cut and paste (docs/spec/commands.md, 5.6; docs/spec/phrases.md, section 2): what the
// session gives the shell to write, and what it does with what the shell read, in both modes, on
// every kind of part, over staves and parts.
import { clipboardText, docToJson, DRUM_PIECES, fragmentOfClipboard, STANDARD_GUITAR } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { band, DRUMS, GUITAR, KEYS, KEYS_LOWER, KEYS_SECOND } from "./band";
import { changesOf, type Instrument, member, undoEach } from "./support";

const THREE = "s1=1/4 s1=2/4 s1=3/4";

/** What is on the clipboard after a copy of the selection. */
const copied = (mine: ReturnType<typeof member>): string => {
  const text = mine.session.copy();
  expect(text).not.toBeNull();
  return text!;
};

test("a copy is the clipboard's text of what is selected, and changes nothing; on a rest without a selection there is none", () => {
  const { session, type, selected, doc } = member({ given: THREE });
  const changes = changesOf(doc);
  type("End");
  expect(session.copy()).toBeNull();
  type("Home Shift+→ Shift+→");
  expect(fragmentOfClipboard(session.copy()!)).toMatchObject({
    kind: "range",
    length: "3/4",
    staves: [{ kind: "fretted", tuning: [...STANDARD_GUITAR], voices: [[1, 2, 3].map((fret) => ({ value: 4, dots: 0, notes: { s1: { fret } } }))] }],
  });
  expect(selected()).toBe("0:0 – 0:1/2");
  expect(changes.count).toBe(0);
  type("Esc End");
  expect(session.copy()).toBeNull();
});

describe("without a selection, the note the cursor is on", () => {
  test.each<[Instrument, given: string, line: number, cut: string, pasted: string]>([
    ["pitched", "C5+E5/4 D5/8", 3, "E5/4 D5/8 _/8 _/2 | ", "E5/4 C5/4 _/2 | "],
    ["fretted", "s1=5+s2=7/4 s1=3/8", 2, "s1=5/4 s1=3/8 _/8 _/2 | ", "s1=5/4 s2=7/4 _/2 | "],
    ["percussion", "kick+hiHatClosed/4 snare/8", DRUM_PIECES.kick.line, "hiHatClosed/4 snare/8 _/8 _/2 | ", "hiHatClosed/4 kick/4 _/2 | "],
  ])("on a part of kind %s it is cut alone, and pasted over another, as long as it was, each one undo step", (instrument, given, line, cut, pasted) => {
    const mine = member({ parts: [instrument], given, line });
    const { session, shown, at, selected, place } = mine;
    const before = shown();
    const text = copied(mine);
    expect(session.cut()).toBe(text);
    expect(shown()).toBe(cut);
    session.moveTo(at("1/4"));
    expect(session.paste(text)).toEqual({ hints: [] });
    expect(shown()).toBe(pasted);
    // It is what is selected then: the cursor is on it.
    expect([selected(), place()]).toEqual([null, `0:1/4 @${line}`]);
    undoEach(session, shown, [cut, before]);
  });

  test("it goes in the voice of the cursor, the other left as it is", () => {
    const mine = band();
    mine.session.moveTo(mine.at("0", { ...KEYS_SECOND, line: 10 }));
    const text = copied(mine);
    mine.session.moveTo(mine.at("1/2", KEYS_SECOND));
    mine.session.paste(text);
    expect(mine.shown(KEYS_SECOND)).toBe("C4/2 C4/2 |  | ");
    expect(mine.shown(KEYS)).toBe("C5/4 D5/4 E5/4 F5/4 |  | G5/4 A5/4 _/2");
  });

  test("a note of a tuplet lasts what is written once it is pasted, and one pasted into a tuplet its share", () => {
    const mine = member({ parts: ["pitched"], given: "C5/4 D5/4" });
    mine.type("Ctrl+3");
    mine.session.moveTo(mine.at("0", { line: 3 }));
    const text = copied(mine);
    mine.session.moveTo(mine.at("1/2"));
    mine.session.paste(text);
    expect(mine.shown()).toBe("C5/8t3 r/8t3 r/8t3 D5/4 C5/8 _/8 _/4 | ");
    mine.session.moveTo(mine.at("1/12"));
    mine.session.paste(text);
    expect(mine.shown()).toBe("C5/8t3 C5/8t3 r/8t3 D5/4 C5/8 _/8 _/4 | ");
  });

  test("while typing it is the note just written, and the cursor goes on after what is pasted", () => {
    const mine = member({ parts: ["pitched"] });
    mine.type("N C D");
    mine.session.paste(copied(mine));
    expect(mine.shown()).toBe("C5/4 D5/4 D5/4 _/4 | ");
    expect(mine.place()).toMatch(/^0:3\/4 /);
    expect(mine.mode()).toBe("input 4");
  });
});

const NOTES: Record<Instrument, [given: string, over: string]> = {
  fretted: ["s1=1/4 s2=2+s3=0/8 s1=3/8", "s6=9/1"],
  pitched: ["C5/4 D5+F#5/8 E5/8", "G4/1"],
  grand: ["C5/4 D5+F#5/8 E5/8", "G4/1"],
  percussion: ["kick/4 snare+crash/8 kick/8", "ride/1"],
};

test.each(Object.entries(NOTES))("on a part of kind %s, a range is pasted over what is there from the cursor on, and is what is selected then, one undo step", (instrument, [given, over]) => {
  const mine = member({
    parts: [instrument as Instrument],
    given: (score) => {
      score.write(given);
      score.write(over, { bar: 1 });
    },
  });
  const { session, type, at, shown, selected } = mine;
  type("Shift+→ Shift+→");
  const text = copied(mine);
  session.moveTo(at("0", { bar: 1 }));
  expect(session.paste(text)).toEqual({ hints: [] });
  // What of the whole the range did not cover keeps its note.
  expect(shown()).toBe(`${given} _/2 | ${given} ${over.replace("/1", "/2")}`);
  expect(selected()).toBe("1:0 – 1:3/8");
  undoEach(session, shown, [`${given} _/2 | ${over}`]);
});

test("cut copies and leaves rests, the selection staying; each of it and of a paste is one undo step", () => {
  const { session, type, shown, at, selected } = member({ given: THREE });
  type("Shift+→ Shift+→");
  const text = session.cut();
  expect(fragmentOfClipboard(text!)).toMatchObject({ staves: [{ voices: [[{ notes: { s1: { fret: 1 } } }, {}, {}]] }] });
  expect(shown()).toBe("r/4 r/4 r/4 _/4 | ");
  expect(selected()).toBe("0:0 – 0:1/2");
  session.moveTo(at("0", { bar: 1 }));
  expect(session.paste(text!)).toEqual({ hints: [] });
  expect(shown()).toBe(`r/4 r/4 r/4 _/4 | ${THREE} _/4`);
  undoEach(session, shown, ["r/4 r/4 r/4 _/4 | ", `${THREE} _/4 | `]);
});

test("a paste goes to the start of what is selected, whichever end the cursor is on", () => {
  const mine = member({ given: "s1=1/4 s1=2/4 s1=3/4 s1=4/4" });
  mine.type("Shift+→");
  const text = copied(mine);
  mine.type("Esc End Shift+←");
  mine.session.paste(text);
  expect(mine.shown()).toBe("s1=1/4 s1=2/4 s1=1/4 s1=2/4 | ");
  mine.type("Esc Home → Shift+→");
  mine.session.paste(text);
  expect(mine.shown()).toBe("s1=1/4 s1=1/4 s1=2/4 s1=2/4 | ");
});

test("in input mode a paste goes to the cursor, which goes on after it, still typing", () => {
  const mine = member({ parts: ["pitched"], given: "C5/4 D5/4" });
  mine.type("Shift+→");
  const text = copied(mine);
  mine.type("Esc End N");
  expect(mine.session.paste(text)).toEqual({ hints: [] });
  expect(mine.shown()).toBe("C5/4 D5/4 C5/4 D5/4 | ");
  expect(mine.selected()).toBeNull();
  expect(mine.mode()).toMatch(/^input/);
  expect(mine.place()).toMatch(/^1:0 /);
});

test("a paste over a barline is tied there; past the end of the score it is cut, no bar added, and the member told", () => {
  const mine = member({ parts: ["pitched"], given: "C5/2 D5/2" });
  mine.type("Shift+→");
  const text = copied(mine);
  mine.session.moveTo(mine.at("0", { bar: 0 }));
  mine.type("Esc 5");
  mine.session.moveTo(mine.at("1/4"));
  expect(mine.session.paste(text)).toEqual({ hints: [] });
  expect(mine.shown()).toBe("C5/4 C5/2 D5/4 | ~D5/4 _/4 _/2");
  mine.session.moveTo(mine.at("1/2", { bar: 1 }));
  expect(mine.session.paste(text)).toEqual({ hints: ["cutAtEnd"] });
  expect(mine.shown()).toBe("C5/4 C5/2 D5/4 | ~D5/4 _/4 C5/2");
  expect(mine.json().bars).toHaveLength(2);
});

test("typing stopped at the end of the score, a paste leaves the last note and says so", () => {
  const mine = member({ parts: ["pitched"], bars: 1, given: "C5/2 D5/4" });
  mine.type("Shift+→");
  const text = copied(mine);
  mine.type("Esc End N E");
  const before = mine.shown();
  expect(before).toBe("C5/2 D5/4 E5/4");
  expect(mine.session.paste(text)).toEqual({ hints: ["cutAtEnd"] });
  expect(mine.shown()).toBe(before);
});

describe("over staves and parts", () => {
  test("a stretch over several staves is pasted from the cursor's staff down, both voices, one undo step", () => {
    const mine = band();
    mine.type("→ Shift+↓ Shift+↓");
    const text = copied(mine);
    expect(fragmentOfClipboard(text)).toMatchObject({ staves: [{ kind: "fretted" }, { kind: "pitched" }, { kind: "pitched" }] });
    mine.session.moveTo(mine.at("0", { bar: 1 }));
    expect(mine.session.paste(text)).toEqual({ hints: [] });
    expect(mine.shown(GUITAR).split(" | ")[1]).toBe("s1=7/4 _/4 _/2");
    expect(mine.shown(KEYS).split(" | ")[1]).toBe("E5/4 _/4 _/2");
    undoEach(mine.session, () => [GUITAR, KEYS, KEYS_SECOND, KEYS_LOWER].map((where) => mine.shown(where).split(" | ")[1]), [["", "", "", ""]]);
  });

  test("from a staff with too few below it, or onto another kind of part, it is refused, telling why, and nothing changes", () => {
    const mine = band();
    const changes = changesOf(mine.doc);
    mine.type("→ Shift+↓");
    const two = copied(mine);
    mine.session.moveTo(mine.at("0", DRUMS));
    expect(mine.session.paste(two)).toBe("notEnoughStaves");
    mine.session.moveTo(mine.at("0"));
    mine.type("Shift+→");
    const frets = copied(mine);
    mine.session.moveTo(mine.at("0", DRUMS));
    mine.type("Shift+→");
    const selected = mine.selected();
    expect(mine.session.paste(frets)).toBe("otherKind");
    // Refused, the cursor and the selection stay.
    expect(mine.selected()).toBe(selected);
    expect(changes.count).toBe(0);
  });
});

test("whole bars copied replace the bars from the cursor's as a drop does, bars added where the score ends, one undo step; the selection ends", () => {
  const mine = member({ bars: 3, given: THREE });
  mine.type("Ctrl+Shift+→");
  const text = copied(mine);
  mine.session.moveTo(mine.at("0", { bar: 2 }));
  mine.type("Ctrl+Shift+←");
  mine.session.moveTo(mine.at("0", { bar: 2 }), { bar: true });
  // Two bars from the last: one is appended.
  expect(mine.session.paste(text)).toEqual({ hints: ["barsAppended"] });
  expect(mine.shown()).toBe(`${THREE} _/4 |  | ${THREE} _/4 | `);
  expect(mine.selected()).toBeNull();
  expect(mine.place()).toMatch(/^2:0 /);
  undoEach(mine.session, mine.shown, [`${THREE} _/4 |  | `]);
});

describe("copied, or cut, and pasted at once, a selection goes back where it was", () => {
  const taken = ["copy", "cut"] as const;

  test.each(taken)("that starts off the beats of its first staff: %s", (how) => {
    const mine = member({
      parts: ["grand"],
      given: (score) => {
        score.write("r/8 D5/8 E5/4 F5/4 G5/4");
        score.write("C3/8 D3/4 E3/4 F3/4 G3/8", { voice: "1:0" });
      },
    });
    const { session, at, shown, selected } = mine;
    const before = [shown(), shown({ voice: "1:0" })];
    // The first staff goes on over where the second one starts something.
    session.moveTo(at("3/8", { voice: "1:0" }));
    session.moveTo(at("3/4"), { extend: true });
    const text = session[how]()!;
    expect(session.paste(text)).toEqual({ hints: [] });
    // The E goes on into the selection, not in it: the time selected is a rest on its staff.
    expect(shown()).toBe(before[0]!.replace("E5/4", "E5/8 r/8"));
    expect(shown({ voice: "1:0" })).toBe(before[1]);
    expect(selected()).toBe("0:3/8 – 0/1:0 0:7/8");
  });

  test.each(taken)("that starts in the middle of a tuplet, on its own staff or on another: %s", (how) => {
    const mine = member({ parts: ["pitched", "pitched"], given: "C5/4 D5/4 E5/4 F5/4" });
    const { session, at, shown, type } = mine;
    mine.write("C5/4 G4/8 A4/8 B4/4 C5/4", { part: 1 });
    session.moveTo(at("1/4"));
    type("Ctrl+3");
    const before = [shown(), shown({ part: 1 })];
    session.moveTo(at("1/3"));
    session.moveTo(at("3/4"), { extend: true });
    expect(session.paste(session[how]()!)).toEqual({ hints: [] });
    expect(shown()).toBe(before[0]);
    // The other part starts it on a plain place.
    session.moveTo(at("3/8", { part: 1 }));
    session.moveTo(at("1/2"), { extend: true });
    expect(session.paste(session[how]()!)).toEqual({ hints: [] });
    expect([shown(), shown({ part: 1 })]).toEqual(before);
  });
});

test("a part of a tuplet is not pasted into another: refused, telling why", () => {
  const mine = member({ parts: ["pitched"], given: "C5/4 D5/4" });
  mine.type("→ Ctrl+3 Home Shift+→");
  // A selection that ends inside a tuplet takes in all of it.
  const text = copied(mine);
  expect(fragmentOfClipboard(text)).toMatchObject({ length: "1/2" });
  mine.session.moveTo(mine.at("1/3"));
  const before = mine.shown();
  expect(mine.session.paste(text)).toBe("insideTuplet");
  expect(mine.shown()).toBe(before);
});

test("what is not a fragment is not pasted, and the member is told so", () => {
  const { session, doc } = member({ parts: ["percussion"] });
  const changes = changesOf(doc);
  for (const text of ["", "hello", "@sheet-thief", "{}"]) expect(session.paste(text)).toBe("nothing");
  expect(changes.count).toBe(0);
  expect(session.canUndo).toBe(false);
});

test("a tuning unlike the part's is told, the frets going in as they are", () => {
  const { session, shown } = member();
  const text = clipboardText({ kind: "range", length: "1/4", staves: [{ kind: "fretted", tuning: [64, 59, 55, 50, 45, 38], voices: [[{ value: 4, dots: 0, notes: { s6: { fret: 2 } } }]] }] });
  expect(session.paste(text)).toEqual({ hints: ["tuningDiffers"] });
  expect(shown()).toBe("s6=2/4 _/4 _/2 | ");
});

test("read-only, a copy is made, but a cut or a paste changes nothing and is refused, the member told once", () => {
  const { session, doc, type, refused } = member({ given: THREE, readOnly: true });
  type("Shift+→ Shift+→");
  const before = docToJson(doc);
  const changes = changesOf(doc);
  const text = session.copy();
  expect(fragmentOfClipboard(text!)).toMatchObject({ length: "3/4" });
  expect(refused.count).toBe(0);
  expect(session.cut()).toBeNull();
  expect(session.paste(text!)).toBeNull();
  expect(session.paste("hello")).toBeNull();
  expect(changes.count).toBe(0);
  expect(docToJson(doc)).toEqual(before);
  expect(refused.count).toBe(1);
});

test("without a cursor there is nothing to copy, cut or paste at", () => {
  const { session } = member({ given: THREE, cursorless: true });
  const text = clipboardText({ kind: "range", length: "1/4", staves: [{ kind: "fretted", tuning: [...STANDARD_GUITAR], voices: [[{ value: 4, dots: 0, notes: {} }]] }] });
  expect([session.copy(), session.cut(), session.paste(text)]).toEqual([null, null, null]);
});

test("a paste ends the wait for a second digit, one of something that is no music too", () => {
  const { type, session, shown } = member();
  type("1");
  expect(session.paste("買牛奶")).toBe("nothing");
  type("~2");
  expect(shown()).toBe("s1=2/4 _/4 _/2 | ");
});

test("in input mode a cut takes the note it copies: the piece on the cursor's line of the beat just written", () => {
  const mine = member({ parts: ["percussion"] });
  mine.type("N 5 D Shift+B");
  while (mine.session.target!.line !== DRUM_PIECES.hiHatOpen.line) mine.type("↑");
  expect(mine.shown()).toBe("snare+hiHatOpen/4 _/4 _/2 | ");
  const text = mine.session.cut();
  expect(text).toContain(`p${DRUM_PIECES.hiHatOpen.id}`);
  expect(text).not.toContain(`p${DRUM_PIECES.snare.id}`);
  expect(mine.shown()).toBe("snare/4 _/4 _/2 | ");
  // On a line of the beat without a piece there is nothing to take, and nothing goes.
  const alone = member({ parts: ["percussion"] });
  alone.type("N 5 B ↑");
  expect([alone.session.copy(), alone.session.cut()]).toEqual([null, null]);
  expect(alone.shown()).toBe("snare/4 _/4 _/2 | ");
});
