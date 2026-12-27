// Rhythm typed over what is there (docs/spec/commands.md, 5.1 to 5.3; docs/adr/0007): what a
// note covers, bars always full, ties over barlines, lengths changed, tuplets, R, and the end of
// the score. The rules themselves are score-model's and tested there; here they are typed.
import { describe, expect, test } from "vitest";

import { another, type Instrument, type Member, member, type MemberOptions, undoEach } from "./support";

const staff = (given?: MemberOptions["given"], options: MemberOptions = {}) => member({ parts: ["pitched"], ...(given !== undefined && { given }), ...options });

describe("writing over what is there", () => {
  test("a quarter at the start of a half leaves a quarter of its note after it", () => {
    const { type, shown } = staff("C5/2 E5/2");
    type("N 5 D");
    expect(shown()).toBe("D5/4 C5/4 E5/2 | ");
  });

  test("a longer note covers the beats after it, the last of them in part", () => {
    const { type, shown } = staff("C5/8 D5/8 E5/2 F5/4");
    type("N 6 G");
    expect(shown()).toBe("G4/2 E5/4 F5/4 | ");
  });

  test("a note over the barline is cut there, tied into the next bar, and typing goes on after it", () => {
    const { type, shown, place, session } = staff("C5/2 C5/4");
    type("N End 6 D");
    expect(shown()).toBe("C5/2 C5/4 D5/4 | ~D5/4 _/4 _/2");
    expect(place()).toMatch(/^1:1\/4 /);
    // One command, one step.
    undoEach(session, shown, ["C5/2 C5/4 _/4 | "]);
  });

  test("so is a piece of drums, tied to the same piece", () => {
    const { type, shown, place } = member({ parts: ["percussion"], given: "kick/2 kick/4" });
    type("N End 6 B");
    expect(shown()).toBe("kick/2 kick/4 snare/4 | ~snare/4 _/4 _/2");
    expect(place()).toMatch(/^1:1\/4 /);
  });

  test("a rest over the barline is cut as well, on every kind of part", () => {
    for (const [instrument, note, key] of [["pitched", "C5", "0"], ["fretted", "s1=5", ";"], ["percussion", "kick", "0"]] as const) {
      const { type, shown } = member({ parts: [instrument], given: `${note}/2 ${note}/4` });
      type(`N End ${instrument === "fretted" ? "Shift+" : ""}6 ${key}`);
      expect(shown()).toBe(`${note}/2 ${note}/4 r/4 | r/4 _/4 _/2`);
    }
  });

  test("a second voice shows nothing until something is written in it, and then its bar is full", () => {
    const { type, shown, place } = staff("C5/4 D5/4 E5/2");
    type("N Ctrl+Alt+2");
    expect(shown({ voice: "0:1" })).toBe(" | ");
    // The cursor goes by the places of the first voice.
    type("→");
    expect(place()).toMatch(/^0\/0:1 0:1\/4 /);
    type("G");
    expect(shown({ voice: "0:1" })).toBe("_/4 G4/4 _/2 | ");
    expect(shown()).toBe("C5/4 D5/4 E5/2 | ");
  });
});

describe("the end of the score", () => {
  const LAST: Record<Exclude<Instrument, "grand" | "fretted">, { given: string; keys: string; drawn: string; more: string; next: string }> = {
    pitched: { given: "C5/2 C5/4", keys: "N End D", drawn: "C5/2 C5/4 D5/4", more: "E", next: "E5/4 _/4 _/2" },
    percussion: { given: "kick/2 kick/4", keys: "N End B", drawn: "kick/2 kick/4 snare/4", more: "C", next: "hiHatClosed/4 _/4 _/2" },
  };

  test.each(Object.entries(LAST))("typing stops there on a part of kind %s: no bar is added and the last note stays, the member told; in a bar added since it goes on", (instrument, { given, keys, drawn, more, next }) => {
    const { type, shown, hints, place, session } = member({ parts: [instrument as Instrument], bars: 1, given });
    type(keys);
    expect(shown()).toBe(drawn);
    expect(hints).toEqual([]);
    const last = place();
    for (const key of [more, "0", "Ctrl+3"]) type(key);
    expect(shown()).toBe(drawn);
    expect(place()).toBe(last);
    expect(hints).toEqual(["endOfScore", "endOfScore", "endOfScore"]);
    // Another member, or this one's button.
    session.appendBar();
    type(`Ctrl+← End ${more}`);
    expect(shown().split(" | ")[0]).toBe(drawn.replace(/\S+$/, next.split(" ")[0]!));
  });

  test("the bar another member adds is where the next note goes", () => {
    const mine = staff("C5/2 C5/4", { bars: 1 });
    mine.type("N 5 End D");
    const theirs = another(mine);
    theirs.session.appendBar();
    theirs.send();
    mine.type("E");
    expect(mine.shown()).toBe("C5/2 C5/4 D5/4 | E5/4 _/4 _/2");
  });

  test("a note too long for what is left is cut at the end", () => {
    const { type, shown, hints } = staff("C5/2 C5/4", { bars: 1 });
    type("N End 7 D");
    expect(shown()).toBe("C5/2 C5/4 D5/4");
    expect(hints).toEqual([]);
  });

  test("T and R stop there too", () => {
    const tied = staff("C5/2 C5/4 D5/4", { bars: 1 });
    tied.type("N End T");
    expect(tied.shown()).toBe("C5/2 C5/4 D5/4");
    expect(tied.hints).toEqual(["endOfScore"]);
    const repeated = staff("C5/2 C5/4 D5/4", { bars: 1 });
    repeated.type("End R");
    expect(repeated.shown()).toBe("C5/2 C5/4 D5/4");
    expect(repeated.hints).toEqual(["endOfScore"]);
  });
});

describe("a length changed", () => {
  test("made shorter, the time left is a rest; made longer, it covers what follows, over the barline tied", () => {
    const { type, shown, place, session } = staff("C5/2 D5/2");
    type("4");
    expect(shown()).toBe("C5/8 _/8 _/4 D5/2 | ");
    type("7");
    expect(shown()).toBe("C5/1 | ");
    expect(place()).toMatch(/^0:0 /);
    undoEach(session, shown, ["C5/8 _/8 _/4 D5/2 | ", "C5/2 D5/2 | "]);
    const over = staff("C5/2 D5/2");
    over.type("End 7");
    expect(over.shown()).toBe("C5/2 D5/2 | ~D5/2 _/2");
  });

  test("on a rest nobody wrote, one of the new length is", () => {
    const { type, shown, mode } = staff("C5/4");
    type("→ 4");
    expect(shown()).toBe("C5/4 r/8 _/8 _/2 | ");
    expect(mode()).toBe("normal 8");
  });

  test.each([
    [".", "r/4. _/8 _/2"],
    ["Shift+W", "r/4. _/8 _/2"],
    ["W", "r/2 _/2"],
    ["Q", "r/8 _/8 _/4 _/2"],
    ["Shift+Q", "r/8. _/16 _/4 _/2"],
    ["5", "r/4 _/4 _/2"],
    ["6", "r/2 _/2"],
  ])("in an empty bar %s starts from a quarter, as the toolbar shows, not from its whole-bar rest: the next bar stays; the bar selected as well", (key, drawn) => {
    const next = "G5/4 A5/4 B5/4 C6/4";
    for (const select of [false, true]) {
      const { type, shown, mode, session, at } = staff((score) => score.write(next, { bar: 1 }));
      if (select) session.moveTo(at("0"), { bar: true });
      expect(mode()).toBe("normal 4");
      type(key);
      expect(shown()).toBe(`${drawn} | ${next}`);
    }
    const waltz = staff((score) => score.write("G5/4 A5/4 B5/4", { bar: 1 }), { timeSig: { numerator: 3, denominator: 4 } });
    waltz.type("W");
    expect(waltz.shown()).toBe("r/2 _/4 | G5/4 A5/4 B5/4");
  });

  test("in an empty bar shorter than a quarter it starts from the bar's length, which is what a note typed there lasts", () => {
    const { type, shown, mode } = staff((score) => score.write("G5/8", { bar: 1 }), { timeSig: { numerator: 1, denominator: 8 } });
    expect(mode()).toBe("normal 8");
    type("Q");
    expect(shown()).toBe("r/16 _/16 | G5/8");
    const typed = staff((score) => score.write("G5/8", { bar: 1 }), { timeSig: { numerator: 1, denominator: 8 } });
    typed.type("C");
    expect(typed.shown()).toBe("C5/8 | G5/8");
  });

  test("Q and W halve and double a selection as one passage, one step, and it stays selected: W after Q gives it back", () => {
    const { type, shown, selected, session } = staff("C5/4 D5/4 E5/4 F5/4");
    type("Shift+→ Shift+→ Q");
    expect(shown()).toBe("C5/8 D5/8 E5/8 _/8 _/4 F5/4 | ");
    expect(selected()).toBe("0:0 – 0:1/4");
    type("W");
    expect(shown()).toBe("C5/4 D5/4 E5/4 F5/4 | ");
    expect(selected()).toBe("0:0 – 0:1/2");
    undoEach(session, shown, ["C5/8 D5/8 E5/8 _/8 _/4 F5/4 | ", "C5/4 D5/4 E5/4 F5/4 | "]);
  });

  test("W on a selection loses none of its notes: it is written over what follows it, over the barline too, up to the end of the score", () => {
    const { type, shown, selected, hints } = staff((score) => {
      score.write("C5/4 D5/4 E5/4 F5/4");
      score.write("G5/2 A5/2", { bar: 1 });
    });
    type("→ Shift+→ W");
    expect(shown()).toBe("C5/4 D5/2 E5/4 | ~E5/4 G5/4 A5/2");
    expect(selected()).toBe("0:1/4 – 1:0");
    expect(hints).toEqual([]);
    type("W");
    expect(shown()).toBe("C5/4 D5/4 ~D5/2 | ~D5/4 E5/2 ~E5/4");
    expect(hints).toEqual(["cutAtEnd"]);
    const tab = member({ given: "s1=3/8 s1=5/8 s1=7/8 s1=9/8 s1=10/2" });
    tab.type("Shift+→ Shift+→ Shift+→ W");
    expect(tab.shown()).toBe("s1=3/4 s1=5/4 s1=7/4 s1=9/4 | ");
  });

  test("time at the end of a selection nobody wrote anything in takes no music with it", () => {
    const { type, shown, session, at } = staff((score) => {
      score.write("C5/4 D5/4");
      score.write("G5/1", { bar: 1 });
    });
    session.moveTo(at("0"), { bar: true });
    type("W");
    expect(shown()).toBe("C5/2 D5/2 | G5/1");
  });

  test("in input mode Shift+W and Shift+Q change the note just written, or the rest, and the next one is as long, right after it, as in MuseScore", () => {
    const { type, shown, mode, place, session } = staff();
    type("N 5 C Shift+W");
    expect(shown()).toBe("C5/4. _/8 _/2 | ");
    expect([mode(), place()!.split(" ")[0]]).toEqual(["input 4.", "0:3/8"]);
    type("D");
    expect(shown()).toBe("C5/4. D5/4. _/4 | ");
    type("Shift+Q Shift+Q E");
    expect(shown()).toBe("C5/4. D5/8. E5/8. _/4 | ");
    expect(mode()).toBe("input 8.");
    undoEach(session, shown, ["C5/4. D5/8. _/16 _/8 _/4 | ", "C5/4. D5/4 _/8 _/4 | ", "C5/4. D5/4. _/4 | ", "C5/4. _/8 _/2 | ", "C5/4 _/4 _/2 | ", " | "]);
    type("0 Shift+Q D");
    expect(shown()).toBe("C5/4. D5/8. E5/8. r/8 D5/8 | ");
  });

  test("in input mode over the barline too; where nothing is written yet, only the length of the next note", () => {
    const { type, shown, mode, place } = staff("C5/2 D5/4");
    type("N End 5 E Shift+W");
    expect(shown()).toBe("C5/2 D5/4 E5/4 | ~E5/8 _/8 _/4 _/2");
    expect(mode()).toBe("input 4.");
    expect(place()).toMatch(/^1:1\/8 /);
    type("→ Shift+Q");
    expect(shown()).toBe("C5/2 D5/4 E5/4 | ~E5/8 _/8 _/4 _/2");
    expect(mode()).toBe("input 4");
  });

  test("on a TAB they change the beat the cursor is on, which it stays on, and Q and W only the next note", () => {
    const { type, shown, mode, place } = member({ parts: ["fretted"] });
    type("N 5 Shift+W");
    expect(shown()).toBe("s1=5/4. _/8 _/2 | ");
    expect([mode(), place()!.split(" ")[0]]).toEqual(["input 4.", "0:0"]);
    type("Q");
    expect(shown()).toBe("s1=5/4. _/8 _/2 | ");
    expect(mode()).toBe("input 8.");
  });

  test("Shift+Q and Shift+W make a selection as much shorter or longer as their step makes its first beat; of beats of different dots, and shorter than a 64th, nothing changes", () => {
    const { type, shown, session } = staff("C5/4 D5/8 E5/8 F5/2");
    type("Shift+→ Shift+→ Shift+W");
    expect(shown()).toBe("C5/4. D5/8. E5/8. F5/4 | ");
    type("Shift+W");
    expect(shown()).toBe("C5/2 D5/4 E5/4 | ");
    type("Shift+Q Shift+Q");
    expect(shown()).toBe("C5/4 D5/8 E5/8 _/2 | ");
    const mixed = staff("C5/4. D5/8 E5/2");
    mixed.type("Shift+→ Shift+W");
    expect(mixed.shown()).toBe("C5/4. D5/8 E5/2 | ");
    mixed.type("Q");
    expect(mixed.shown()).toBe("C5/8. D5/16 _/4 E5/2 | ");
    const shortest = staff("C5/32 D5/64 E5/64");
    const was = shortest.shown();
    shortest.type("Shift+→ Shift+→ Q");
    expect(shortest.shown()).toBe(was);
    expect(shortest.session.canUndo).toBe(false);
    expect(session.canUndo).toBe(true);
  });

  test("a tuplet of a selection goes along whole, and so do marks, and the ties and slurs to what is around it", () => {
    const { type, shown, session } = staff("C5/8 C5/8 D5/8 E5/8");
    type("T → Ctrl+3 ← Ctrl+D → Shift+→ Shift+→ Shift+→");
    session.run({ effect: "slur" });
    const was = shown();
    type("W");
    expect(shown()).toContain("/8t3");
    type("Q");
    expect(shown()).toBe(was.replace("E5/8 _/2", "_/8 _/2"));
  });

  test("a tuplet a dot longer is one of that length, which one command takes away again", () => {
    const { type, shown, session, json, barIds } = staff();
    type("N 5 Ctrl+3 C D E Esc Home Shift+→ Shift+→ Shift+W");
    expect(shown()).toBe("C5/8.t3 D5/8.t3 E5/8.t3 _/8 _/2 | ");
    expect(json().parts[0]!.content[barIds[0]!]!["0:0"]!.map(({ tuplet }) => tuplet)).toEqual(Array(3).fill({ actual: 3, normal: 2, start: "0", end: "3/8" }));
    session.run({ effect: "removeTuplet" });
    expect(shown()).toBe("C5/4. _/8 _/2 | ");
  });

  test.each<[string, Instrument, given: string, notes: string]>([
    ["a staff", "pitched", "C5/4 D5/4 E5/2", "D E"],
    ["drums", "percussion", "snare/4 snare/4 crash/2", "B B"],
  ])("on %s a tuplet that would end where no plain beat starts stays as it is, and can be taken away", (_, part, given, notes) => {
    const { type, shown, session } = member({ parts: [part], given });
    type(`Ctrl+3 N 4 . ${notes} Esc Home Shift+→`);
    const was = shown();
    expect(was).toMatch(/^\S+\/8\.t3 \S+\/8\.t3 \S+\/4 /);
    type("Shift+W Shift+Q");
    expect(shown()).toBe(was);
    session.run({ effect: "removeTuplet" });
    expect(shown()).not.toContain("t3");
  });

  test("every voice of the selection keeps in step", () => {
    const { type, shown, session, at } = member({ parts: ["grand"], given: (score) => { score.write("C5/4 D5/4 E5/2"); score.write("C4/8 D4/8 E4/4 F4/2", { voice: "1:0" }); } });
    session.moveTo(at("0"));
    session.moveTo(at("1/4", { voice: "1:0" }), { extend: true });
    type("W");
    expect(shown()).toBe("C5/2 D5/2 | ");
    expect(shown({ voice: "1:0" })).toBe("C4/4 D4/4 E4/2 | ");
  });

  test("a beat another of the selection covered meanwhile is left out", () => {
    const { type, shown } = staff("C5/4 D5/4 E5/4 F5/4");
    type("Shift+→ Shift+→ Shift+→ 6");
    expect(shown()).toBe("C5/2 E5/2 | ");
  });

  test("the double dot, a button's, is on and off; a 64th gets no shorter, a whole no longer", () => {
    const { session, shown, type } = staff("C5/4");
    session.run({ effect: "dots", dots: 2 });
    expect(shown()).toBe("C5/4.. _/16 _/2 | ");
    session.run({ effect: "dots", dots: 2 });
    expect(shown()).toBe("C5/4 _/4 _/2 | ");
    type("1 Q");
    expect(shown()).toMatch(/^C5\/64 /);
    type("7 W");
    expect(shown()).toBe("C5/1 | ");
  });
});

describe("tuplets", () => {
  test("first the duration of the whole, then into how many: its notes are typed one after the other, and typing goes on after it", () => {
    const { type, shown, mode, place } = staff();
    type("N 5 Ctrl+3");
    expect(shown()).toBe("r/8t3 r/8t3 r/8t3 _/4 _/2 | ");
    expect(mode()).toBe("input 8");
    expect(place()).toMatch(/^0:0 /);
    type("C D E F");
    expect(shown()).toBe("C5/8t3 D5/8t3 E5/8t3 F5/8 _/8 _/2 | ");
  });

  test("on a TAB and on drums as on a staff", () => {
    const tab = member({ parts: ["fretted"] });
    tab.type("N Ctrl+3 5 → 7 → 8");
    expect(tab.shown()).toBe("s1=5/8t3 s1=7/8t3 s1=8/8t3 _/4 _/2 | ");
    const drums = member({ parts: ["percussion"] });
    drums.type("N Ctrl+3 A B A");
    expect(drums.shown()).toBe("kick/8t3 snare/8t3 kick/8t3 _/4 _/2 | ");
  });

  test("a dotted quarter into two is a duplet, 2 in the time of 3 eighths", () => {
    const { type, shown, json, barIds } = staff();
    type("N 5 . Ctrl+2 C D");
    expect(shown()).toBe("C5/8t2 D5/8t2 _/8 _/2 | ");
    expect(json().parts[0]!.content[barIds[0]!]!["0:0"]![0]!.tuplet).toEqual({ actual: 2, normal: 3, start: "0", end: "3/8" });
  });

  test("in normal mode the beat selected is divided, its note the first of the tuplet; each of a selection", () => {
    const one = staff("C5/4 D5/4");
    one.type("Ctrl+3");
    expect(one.shown()).toBe("C5/8t3 r/8t3 r/8t3 D5/4 _/2 | ");
    expect(one.mode()).toBe("normal 8");
    const two = staff("C5/4 D5/4 E5/2");
    two.type("Shift+→ Ctrl+3");
    expect(two.shown()).toBe("C5/8t3 r/8t3 r/8t3 D5/8t3 r/8t3 r/8t3 E5/2 | ");
    undoEach(two.session, two.shown, ["C5/4 D5/4 E5/2 | "]);
  });

  test("the rests of a selection are divided as well, whether anybody wrote them or not", () => {
    const TRIPLET = "r/8t3 r/8t3 r/8t3";
    const mixed = staff("C5/4");
    mixed.type("Shift+→ Ctrl+3");
    expect(mixed.shown()).toBe(`C5/8t3 r/8t3 r/8t3 ${TRIPLET} _/2 | `);
    undoEach(mixed.session, mixed.shown, ["C5/4 _/4 _/2 | "]);
    const rests = staff("C5/4");
    rests.type("→ Shift+→ Ctrl+3");
    expect(rests.shown()).toBe(`C5/4 ${TRIPLET} r/4t3 r/4t3 r/4t3 | `);
    // Over the barline and two staves: nothing before or after it, and an empty bar as a quarter.
    const wide = member({ parts: ["grand"], given: "C5/4 D5/4 E5/4" });
    wide.session.moveTo(wide.at("1/2"));
    wide.session.moveTo(wide.at("0", { bar: 1, voice: "1:0" }), { extend: true });
    wide.type("Ctrl+3");
    expect(wide.shown()).toBe(`C5/4 D5/4 E5/8t3 r/8t3 r/8t3 ${TRIPLET} | ${TRIPLET} _/4 _/2`);
    expect(wide.shown({ voice: "1:0" })).toBe(` | ${TRIPLET} _/4 _/2`);
    expect(wide.shown({ voice: "0:1" })).toBe(" | ");
    expect(wide.hints).toEqual([]);
  });

  test("a note typed in a tuplet goes no further than its end", () => {
    const { type, shown, place } = staff();
    type("N Ctrl+3 C 6 D");
    expect(shown()).toBe("C5/8t3 D5/4t3 _/4 _/2 | ");
    expect(place()).toMatch(/^0:1\/4 /);
  });

  test("a note that covers a part of a tuplet takes all of it away", () => {
    const { type, shown } = staff("C5/4 D5/4");
    type("→ Ctrl+3 Home N 5 . E");
    expect(shown()).toBe("E5/4. _/8 _/2 | ");
  });

  test("a tuplet in a tuplet, over the barline, or that is none is refused, and the member is told why", () => {
    const inside = staff();
    inside.type("N Ctrl+3 → Ctrl+3");
    expect(inside.hints).toEqual(["insideTuplet"]);
    const over = staff("C5/2 C5/4");
    over.type("N End 6 Ctrl+3");
    expect(over.hints).toEqual(["pastBar"]);
    expect(over.shown()).toBe("C5/2 C5/4 _/4 | ");
    const none = staff("C5/4");
    none.type("Ctrl+4");
    expect(none.hints).toEqual(["notATuplet"]);
    expect(none.shown()).toBe("C5/4 _/4 _/2 | ");
    expect(none.session.canUndo).toBe(false);
  });

  test("Delete on one of its notes leaves a rest of it, on all of it one rest of its length", () => {
    const { type, shown } = staff();
    type("N Ctrl+3 C D E Esc ← Delete");
    expect(shown()).toBe("C5/8t3 r/8t3 E5/8t3 _/4 _/2 | ");
    type("← Shift+→ Shift+→ Delete");
    expect(shown()).toBe("r/4 _/4 _/2 | ");
  });

  test("the button that takes a tuplet away gives a plain beat of its length", () => {
    const { type, shown, session } = staff("C5/4 D5/4");
    type("Ctrl+3");
    expect(session.run({ effect: "removeTuplet" })).toBe(true);
    expect(shown()).toBe("C5/4 D5/4 _/2 | ");
    expect(session.run({ effect: "removeTuplet" })).toBe(false);
  });
});

describe("ties", () => {
  test("T in input mode writes the notes just written again, tied, as long as chosen, over the barline as well", () => {
    const { type, shown, place, session } = staff("C5/2");
    type("N End C Shift+E 5 T T");
    // C and E over a half: that is what was written.
    expect(shown()).toBe("C5/2 C5+E5/2 | ~C5+~E5/4 ~C5+~E5/4 _/2");
    expect(place()).toMatch(/^1:1\/2 /);
    undoEach(session, shown, ["C5/2 C5+E5/2 | ~C5+~E5/4 _/4 _/2", "C5/2 C5+E5/2 | ", "C5/2 C5/2 | ", "C5/2 _/2 | "]);
  });

  test("on a TAB it is the note at the cursor, and T again goes on", () => {
    const { type, shown, place } = member({ line: 3 });
    type("N 7 T T");
    expect(shown()).toBe("s3=7/4 ~s3=7/4 ~s3=7/4 _/4 | ");
    expect(place()).toBe("0:1/2 @3");
  });

  test("in normal mode T ties the note selected to the same one after it, and takes the tie off again; no note changes or is made", () => {
    const { type, shown } = staff("C5/4 C5/4 D5/4");
    type("T");
    expect(shown()).toBe("C5/4 ~C5/4 D5/4 _/4 | ");
    type("T");
    expect(shown()).toBe("C5/4 C5/4 D5/4 _/4 | ");
    // Another note comes after it.
    type("→ T");
    expect(shown()).toBe("C5/4 C5/4 D5/4 _/4 | ");
    // Nothing before it to be tied to in a rest.
    const { type: other, shown: drawn } = staff("r/4 C5/4");
    other("N T");
    expect(drawn()).toBe("r/4 C5/4 _/2 | ");
    // A TAB: from the first 5 to the second, and neither becomes the 3 before them.
    const { type: onTab, shown: frets } = member({ given: "s1=3/4 s1=5/4 s1=5/4 s1=9/4" });
    onTab("→ T");
    expect(frets()).toBe("s1=3/4 s1=5/4 ~s1=5/4 s1=9/4 | ");
  });
});

describe("R", () => {
  test("in normal mode repeats the beat selected, after it, and goes there: R again goes on", () => {
    for (const [instrument, note] of [["pitched", "C5"], ["fretted", "s1=5"], ["percussion", "kick"]] as const) {
      const { type, shown, place } = member({ parts: [instrument], given: `${note}/8.` });
      type("R R");
      expect(shown()).toBe(`${note}/8. ${note}/8. ${note}/8. _/16 _/8 _/4 | `);
      expect(place()).toMatch(/^0:3\/8 /);
    }
  });

  test("in input mode it writes the notes just written again, and typing goes on after them", () => {
    const { type, shown, mode, place } = staff();
    type("N C Shift+E R G");
    expect(shown()).toBe("C5+E5/4 C5+E5/4 G4/4 _/4 | ");
    expect(mode()).toBe("input 4");
    expect(place()).toMatch(/^0:3\/4 /);
  });

  test("in input mode it lasts as long as the duration chosen, which gives a chord repeated its rhythm", () => {
    const { type, shown, mode } = staff();
    type("N 5 C Shift+E 4 R R 5 . R");
    expect(shown()).toBe("C5+E5/4 C5+E5/8 C5+E5/8 C5+E5/4. _/8 | ");
    expect(mode()).toBe("input 4.");
    const tab = member({ parts: ["fretted"] });
    tab.type("N 5 Shift+4 R");
    expect(tab.shown()).toBe("s1=5/4 s1=5/8 _/8 _/2 | ");
    // On a rest the notes before it, there; in normal mode as long as they were.
    const rest = staff("C5/4");
    rest.type("N → 3 R Esc R");
    expect(rest.shown()).toBe("C5/4 C5/16 C5/16 _/8 _/2 | ");
  });

  test("a selection is repeated right after it, over the barline, and what was written is selected then", () => {
    const { type, shown, selected, session } = staff("C5/2 D5/4 E5/4", { bars: 3 });
    type("→ Shift+→ R");
    expect(shown()).toBe("C5/2 D5/4 E5/4 | D5/4 E5/4 _/2 | ");
    expect(selected()).toBe("1:0 – 1:1/4");
    type("R");
    expect(shown()).toBe("C5/2 D5/4 E5/4 | D5/4 E5/4 D5/4 E5/4 | ");
    undoEach(session, shown, ["C5/2 D5/4 E5/4 | D5/4 E5/4 _/2 | ", "C5/2 D5/4 E5/4 |  | "]);
  });

  test("what of it does not fit before the end of the score is left out, and the member is told", () => {
    const { type, shown, hints } = staff("C5/4 D5/4 E5/4", { bars: 1 });
    type("Shift+→ Shift+→ R");
    expect(shown()).toBe("C5/4 D5/4 E5/4 C5/4");
    expect(hints).toEqual(["cutAtEnd"]);
  });
});

describe("a tuplet is one from its start to its end, whatever its beats and whatever is beside it", () => {
  test.each<[Instrument, what: string, keys: string, filled: string, removed: string]>([
    ["pitched", "a quarter triplet of 8 16 16 4 4", "N 6 Ctrl+3 4 C 3 D E 5 F G", "C5/8t3 D5/16t3 E5/16t3 F5/4t3 G5/4t3", "C5/2"],
    ["pitched", "an eighth triplet of 16 32 32 8 8", "N 5 Ctrl+3 3 C 2 D E 4 F G", "C5/16t3 D5/32t3 E5/32t3 F5/8t3 G5/8t3", "C5/4"],
    ["fretted", "a quarter triplet of 8 16 16 4 4", "N Shift+6 Ctrl+3 Shift+4 1 → Shift+3 2 → 3 → Shift+5 4 → 5 →", "s1=1/8t3 s1=2/16t3 s1=3/16t3 s1=4/4t3 s1=5/4t3", "s1=1/2"],
  ])("%s, %s", (part, _, keys, filled, removed) => {
    const mine = member({ parts: [part] });
    mine.type(keys);
    expect(mine.shown().split(" _")[0]).toBe(filled);
    // The rest of the bar is of plain rests, and what is typed there of plain beats.
    expect(mine.shown()).not.toMatch(/_\/\d+t/);
    const before = mine.shown();
    mine.type(part === "pitched" ? "A" : "9");
    expect(mine.shown()).not.toBe(before);
    expect(mine.shown().slice(filled.length)).not.toMatch(/t3/);
    mine.type("Ctrl+Z Esc Home");
    expect(mine.session.run({ effect: "removeTuplet" })).toBe(true);
    expect(mine.shown().startsWith(`${removed} _`)).toBe(true);
  });

  test("one whose beats could be two shorter ones too", () => {
    const mine = member({ parts: ["pitched"] });
    mine.type("N 5 Ctrl+3 4 C 3 D E 4 F Esc Home");
    expect(mine.shown()).toBe("C5/8t3 D5/16t3 E5/16t3 F5/8t3 _/4 _/2 | ");
    expect(mine.session.run({ effect: "removeTuplet" })).toBe(true);
    expect(mine.shown()).toBe("C5/4 _/4 _/2 | ");
  });

  describe.each<[string, MemberOptions["timeSig"], keys: string, filled: string, removed: string]>([
    ["two sextuplets of a quarter and an eighth", undefined, "N 5 Ctrl+6 5 C 4 C 5 Ctrl+6 5 D 4 D", "C5/4t6 C5/8t6 D5/4t6 D5/8t6", "C5/4 D5/4t6 D5/8t6"],
    ["a sextuplet of a quarter and an eighth, and one of three eighths", undefined, "N 5 Ctrl+6 5 C 4 C 5 Ctrl+6 4 D D D", "C5/4t6 C5/8t6 D5/8t6 D5/8t6 D5/8t6", "C5/4 D5/8t6 D5/8t6 D5/8t6"],
    ["two triplets of a quarter and an eighth, the second the other way round", undefined, "N 5 Ctrl+3 5 C 4 C 5 Ctrl+3 4 D 5 D", "C5/4t3 C5/8t3 D5/8t3 D5/4t3", "C5/4 D5/8t3 D5/4t3"],
    ["two quintuplets of an eighth and a dotted one", undefined, "N 5 Ctrl+5 4 C . C 5 Ctrl+5 4 D . D", "C5/8t5 C5/8.t5 D5/8t5 D5/8.t5", "C5/4 D5/8t5 D5/8.t5"],
    ["two septuplets of a quarter and a dotted eighth", undefined, "N 5 Ctrl+7 5 C 4 . C 5 Ctrl+7 5 D 4 . D", "C5/4t7 C5/8.t7 D5/4t7 D5/8.t7", "C5/4 D5/4t7 D5/8.t7"],
    ["a duplet of eighths, and one a quarter fills", { numerator: 6, denominator: 8 }, "N 5 . Ctrl+2 4 C C 5 . Ctrl+2 5 D", "C5/8t2 C5/8t2 D5/4t2", "C5/4. D5/4t2"],
  ])("%s, one right after the other, are two", (_, timeSig, keys, filled, removed) => {
    const typed = () => {
      const mine = member({ parts: ["pitched"], ...(timeSig && { timeSig }) });
      mine.type(keys);
      expect(mine.shown().split(" _")[0]!.split(" | ")[0]).toBe(filled);
      mine.type("Esc Ctrl+Home");
      return mine;
    };
    const first = (mine: Member) => mine.shown().split(" | ")[0]!.split(" _")[0];

    test("taking one away leaves the other", () => {
      const mine = typed();
      mine.session.run({ effect: "removeTuplet" });
      expect(first(mine)).toBe(removed);
    });

    test("a copy of one has nothing of the other", () => {
      const mine = typed();
      mine.type("Shift+→");
      const copied = mine.session.copy()!;
      mine.session.moveTo(mine.at("0", { bar: 1 }));
      mine.session.paste(copied);
      expect(mine.shown().split(" | ")[1]!.split(" _")[0]).toBe(filled.split(" ").slice(0, 2).join(" "));
    });
  });

  test("a note over the first of them leaves the second", () => {
    const mine = member({ parts: ["pitched"] });
    mine.type("N 5 0 5 Ctrl+6 5 C 4 C 5 Ctrl+6 5 D 4 D Ctrl+Home 5 . E");
    expect(mine.shown()).toBe("E5/4. _/8 D5/4t6 D5/8t6 _/4 | ");
  });

  test("a sextuplet of six equal beats, or of ones that differ", () => {
    for (const keys of ["3 C C C D D D", "4 C 3 C 3 D D D", "3 C C C 4 D 3 D"]) {
      const mine = member({ parts: ["pitched"] });
      mine.type(`N 5 Ctrl+6 ${keys} Esc Ctrl+Home`);
      mine.session.run({ effect: "removeTuplet" });
      expect(mine.shown()).toBe("C5/4 _/4 _/2 | ");
    }
  });
});
