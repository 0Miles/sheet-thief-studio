// Typing on a staff (docs/spec/commands.md, 5.1, 5.2 and 5.8):
// a letter enters a note in the octave nearest the note before, spelled by the key, over the duration
// chosen, or into the chord; the notes of the cursor's line are moved, tied and deleted together.
import { describe, expect, test } from "vitest";
import type * as Y from "yjs";

import {
  type Cursor,
  deleteAt,
  docToJson,
  enterNote,
  flagsOf,
  type KeySignature,
  lineOfPitch,
  type NoteJSON,
  noteKeysAt,
  setClef,
  setKeySig,
  addNotes,
  tieNotes,
  writeBeat,
  writeTied,
} from "../src/index";
import { editing, HALF, QUARTER, typeNotes, moveAt } from "./editing";
import { beatsOf, transactionsOf, undoOf } from "./support";

const C_MAJOR: KeySignature = { fifths: 0, mode: "major" };
const F_MAJOR: KeySignature = { fifths: -1, mode: "major" };

/** A keyboard part (treble and bass staves) in two empty bars, the cursor at the start of the treble staff on its middle line (B4). */
function keyboard(keySig?: KeySignature) {
  const made = editing({ parts: ["grand"] });
  const { doc, at } = made;
  const start = at("0");
  if (keySig) setKeySig(doc, start, keySig);
  const notes = (voice = "0:0", bar = 0) => beatsOf(doc, at("0", { voice, bar })).map((beat) => beat.notes);
  /** A quarter holding `held` at the start, the cursor on it at `line`. */
  const beatWith = (held: Record<string, NoteJSON>, line = 4): Cursor => {
    writeBeat(doc, start, QUARTER, held);
    return { ...start, line };
  };
  return { ...made, start, notes, beatWith };
}

const danglingTies = (doc: Y.Doc) => flagsOf(docToJson(doc)).flatMap((flag) => (flag.kind === "danglingTie" ? [flag.noteKey] : []));

describe("a letter", () => {
  test("writes the note nearest the cursor's position over the duration, spelled; typing goes on after it, from its position; one transaction", () => {
    const { doc, at, start, notes, shown } = keyboard();
    const transactions = transactionsOf(doc);
    // From B4, the nearest C is C5, on the third space from the top.
    expect(enterNote(doc, start, "C", QUARTER)).toEqual({ cursor: at("1/4", { line: 3 }), written: at("0", { line: 3 }) });
    expect(transactions.count).toBe(1);
    expect(notes()).toEqual([{ n72: { spell: "C" } }]);
    // A scale up from there: each the nearest of its letter to the one before.
    let cursor = at("1/4", { line: 3 });
    for (const letter of ["D", "E", "F"] as const) cursor = enterNote(doc, cursor, letter, QUARTER)!.cursor;
    expect(shown()).toBe("n72/4 n74/4 n76/4 n77/4 | ");
    expect(cursor).toEqual(at("0", { bar: 1, line: 0 }));
  });

  test("written over what is there takes its place, like any beat written", () => {
    const { doc, start, shown } = keyboard();
    typeNotes(doc, start, [{ n60: {}, n64: {} }], HALF);
    enterNote(doc, start, "A", QUARTER);
    expect(shown()).toBe("n69/4 n60+n64/4 _/2 | ");
  });

  test("of a chord goes on the beat there, whatever the duration chosen, and the cursor stays on the beat, on the note's position", () => {
    const { doc, at, notes, start, shown } = keyboard();
    enterNote(doc, start, "C", HALF);
    const transactions = transactionsOf(doc);
    const second = enterNote(doc, at("0", { line: 3 }), "E", QUARTER, { chord: true })!;
    expect(second).toEqual({ cursor: at("0", { line: 1 }), written: at("0", { line: 1 }) });
    expect(enterNote(doc, second.cursor, "G", QUARTER, { chord: true })!.cursor).toEqual(at("0", { line: -1 }));
    expect(transactions.count).toBe(2);
    expect(notes()).toEqual([{ n72: { spell: "C" }, n76: { spell: "E" }, n79: { spell: "G" } }]);
    // On a rest nobody wrote, it fills it.
    enterNote(doc, at("1/2"), "B", QUARTER, { chord: true });
    expect(shown()).toBe("n72+n76+n79/2 n71/2 | ");
  });

  test("takes the sharps and flats of the key in force in the bar: F in D major is F♯, B in B♭ major is B♭", () => {
    const sharps = keyboard({ fifths: 2, mode: "major" });
    enterNote(sharps.doc, sharps.start, "F", QUARTER);
    expect(sharps.notes()).toEqual([{ n66: { spell: "F#" } }]);
    const flats = keyboard({ fifths: -2, mode: "major" });
    enterNote(flats.doc, flats.start, "B", QUARTER);
    expect(flats.notes()).toEqual([{ n70: { spell: "Bb" } }]);
    // The key of the first bar goes on into the second.
    enterNote(flats.doc, flats.at("0", { bar: 1 }), "E", QUARTER);
    expect(flats.notes("0:0", 1)).toEqual([{ n75: { spell: "Eb" } }]);
  });

  test("takes the accidental chosen instead of the key's, in a chord too", () => {
    const { doc, start, at, notes } = keyboard({ fifths: 2, mode: "major" });
    enterNote(doc, start, "F", QUARTER, { accidental: "natural" });
    enterNote(doc, at("0"), "A", QUARTER, { accidental: "flat", chord: true });
    enterNote(doc, at("0", { bar: 1 }), "F", QUARTER, { accidental: null });
    expect(notes()).toEqual([{ n65: { spell: "F" }, n68: { spell: "Ab" } }]);
    expect(notes("0:0", 1)).toEqual([{ n66: { spell: "F#" } }]);
  });

  test("on the bass staff is entered in the bass clef's octave", () => {
    const { doc, at, notes } = keyboard();
    // The bass staff's middle line is D3: the nearest C is C3.
    expect(enterNote(doc, at("0", { voice: "1:0" }), "C", QUARTER)!.written.line).toBe(5);
    expect(notes("1:0")).toEqual([{ n48: { spell: "C" } }]);
  });

  test("into a chord that has its pitch replaces the note's spelling: C♯ then D♭ is one note, D♭, keeping what else it held", () => {
    const { doc, beatWith, notes } = keyboard({ fifths: -5, mode: "major" });
    // C♯4 with an accent; in D♭ major, D is D♭: the same key, n61.
    const cursor = beatWith({ n61: { spell: "C#", accent: true } }, 10);
    enterNote(doc, cursor, "D", QUARTER, { chord: true });
    expect(notes()).toEqual([{ n61: { spell: "Db", accent: true } }]);
    // Entered again as it is: nothing is written.
    const transactions = transactionsOf(doc);
    enterNote(doc, { ...cursor, line: 9 }, "D", QUARTER, { chord: true, onLine: true });
    expect(transactions.count).toBe(0);
  });

  test("takes the cursor to its position, though the cursor would not go there by itself", () => {
    const { doc, start } = keyboard();
    // Two ledger lines above the treble staff is C6: the nearest E is E6.
    expect(enterNote(doc, { ...start, line: -4 }, "E", QUARTER)!.cursor.line).toBe(-6);
  });

  test("on another kind of part, or where nothing is, enters nothing", () => {
    const { doc, at } = editing({ parts: ["fretted", "percussion", "pitched"] });
    const transactions = transactionsOf(doc);
    for (const cursor of [at("0"), at("0", { part: 1 }), { ...at("0", { part: 2 }), barId: "gone" }, at("1", { part: 2 })]) {
      expect(enterNote(doc, cursor, "C", QUARTER)).toBeNull();
      expect(enterNote(doc, cursor, "C", QUARTER, { chord: true })).toBeNull();
    }
    expect(transactions.count).toBe(0);
  });
});

describe("the notes of the cursor's line", () => {
  test("are those drawn there: C and C♯ on C's, D♭ on D's, by the clef of the staff", () => {
    const { doc, beatWith, partIds } = keyboard(F_MAJOR);
    // C4, C♯4, D4, and E♭4 spelled as D♯.
    const cursor = beatWith({ n60: { spell: "C" }, n61: { spell: "C#" }, n62: {}, n63: { spell: "D#" } }, 10);
    expect(noteKeysAt(doc, cursor).sort()).toEqual(["n60", "n61"]);
    expect(noteKeysAt(doc, { ...cursor, line: 9 }).sort()).toEqual(["n62", "n63"]);
    // A spelling of another pitch is drawn as the key spells it: B♭ in F major.
    addNotes(doc, cursor, { n70: { spell: "C" } });
    expect(noteKeysAt(doc, { ...cursor, line: 4 })).toEqual(["n70"]);
    // A note reading leaves out is drawn nowhere.
    addNotes(doc, cursor, { n64: { fret: 3 } as NoteJSON });
    expect(noteKeysAt(doc, { ...cursor, line: 8 })).toEqual([]);
    // In the bass clef, C4 is on the first ledger line above the staff.
    setClef(doc, partIds[0]!, 0, "bass");
    expect(noteKeysAt(doc, { ...cursor, line: -2 }).sort()).toEqual(["n60", "n61"]);
  });

  test("go up a semitone, spelled sharp on a black key, keeping what else they hold, and down, spelled flat; one transaction each", () => {
    const { doc, beatWith, notes } = keyboard();
    const cursor = beatWith({ n60: { spell: "C", accent: true }, n67: { spell: "G" } }, 10);
    const undo = undoOf(doc);
    const transactions = transactionsOf(doc);
    let moved = moveAt(doc, cursor, { move: "semitone", by: 1 });
    expect(transactions.count).toBe(1);
    expect(notes()).toEqual([{ n61: { spell: "C#", accent: true }, n67: { spell: "G" } }]);
    expect(moved.line).toBe(10);
    moved = moveAt(doc, moved, { move: "semitone", by: -1 });
    expect(notes()).toEqual([{ n60: { spell: "C", accent: true }, n67: { spell: "G" } }]);
    // Down from C is B, a white key: natural, on B's position, where the cursor goes.
    moved = moveAt(doc, moved, { move: "semitone", by: -1 });
    expect(notes()).toEqual([{ n59: { spell: "B", accent: true }, n67: { spell: "G" } }]);
    expect(moved.line).toBe(11);
    expect(moveAt(doc, moved, { move: "semitone", by: -1 }).line).toBe(11);
    expect(notes()).toEqual([{ n58: { spell: "Bb", accent: true }, n67: { spell: "G" } }]);
    for (const before of [{ n59: { spell: "B", accent: true } }, { n60: { spell: "C", accent: true } }, { n61: { spell: "C#", accent: true } }, { n60: { spell: "C", accent: true } }]) {
      undo.undo();
      expect(notes()).toEqual([{ ...before, n67: { spell: "G" } }]);
    }
  });

  test("two of them move together, in one transaction; the cursor follows the lower one", () => {
    const { doc, beatWith, notes } = keyboard();
    const cursor = beatWith({ n62: { spell: "D" }, n63: { spell: "D#" } }, 9);
    const transactions = transactionsOf(doc);
    const moved = moveAt(doc, cursor, { move: "semitone", by: 1 });
    expect(notes()).toEqual([{ n63: { spell: "D#" }, n64: { spell: "E" } }]);
    expect(moved.line).toBe(9);
    expect(transactions.count).toBe(1);
  });

  test("one moved onto the pitch of another note of the beat replaces it: the later wins", () => {
    const { doc, beatWith, notes } = keyboard();
    // E4 and F4; up on E's line makes the E an F.
    const cursor = beatWith({ n64: { spell: "E", staccato: true }, n65: { spell: "F", accent: true } }, 8);
    moveAt(doc, cursor, { move: "semitone", by: 1 });
    expect(notes()).toEqual([{ n65: { spell: "F", staccato: true } }]);
  });

  test("move an octave, keeping their spelling; the cursor goes 7 positions with them, past the lines it moves over by itself too", () => {
    const { doc, beatWith, notes } = keyboard();
    const cursor = beatWith({ n61: { spell: "Db", tie: true }, n64: { spell: "E" } }, 9);
    const transactions = transactionsOf(doc);
    const up = moveAt(doc, cursor, { move: "octave", by: 1 });
    expect(transactions.count).toBe(1);
    expect(notes()).toEqual([{ n73: { spell: "Db", tie: true }, n64: { spell: "E" } }]);
    expect(up.line).toBe(2);
    const down = moveAt(doc, moveAt(doc, up, { move: "octave", by: -1 }), { move: "octave", by: -1 });
    expect(notes()).toEqual([{ n49: { spell: "Db", tie: true }, n64: { spell: "E" } }]);
    expect(down.line).toBe(16);
    expect(noteKeysAt(doc, down)).toEqual(["n49"]);
    // A note without a spelling stays without one.
    moveAt(doc, beatWith({ n66: {} }, 7), { move: "octave", by: 1 });
    expect(notes()[0]).toEqual({ n78: {} });
  });

  test("an octave that would take one of them past 0 to 127 moves none of them", () => {
    const { doc, beatWith, notes } = keyboard();
    // C9 and C♯9, on the position of C9, four octaves over the one on the third space.
    const c9 = beatWith({ n120: { spell: "C" }, n115: { spell: "G" } }, 3 - 4 * 7);
    expect(noteKeysAt(doc, c9)).toEqual(["n120"]);
    const transactions = transactionsOf(doc);
    expect(moveAt(doc, c9, { move: "octave", by: 1 })).toEqual(c9);
    expect(transactions.count).toBe(0);
    expect(notes()).toEqual([{ n120: { spell: "C" }, n115: { spell: "G" } }]);
  });

  test("with none on the line, or on a rest, no move does anything", () => {
    const { doc, at, beatWith } = keyboard();
    const cursor = beatWith({ n60: { spell: "C" } }, 4);
    const transactions = transactionsOf(doc);
    for (const each of [cursor, at("1/4"), at("0", { bar: 1 })]) {
      expect(moveAt(doc, each, { move: "semitone", by: 1 })).toEqual(each);
      expect(moveAt(doc, each, { move: "octave", by: -1 })).toEqual(each);
    }
    expect(transactions.count).toBe(0);
  });

  test("Delete takes off every one of them, in one transaction, and leaves the others", () => {
    const { doc, beatWith, notes } = keyboard();
    const cursor = beatWith({ n60: { spell: "C" }, n61: { spell: "C#" }, n64: { spell: "E" } }, 10);
    const transactions = transactionsOf(doc);
    deleteAt(doc, cursor);
    expect(transactions.count).toBe(1);
    expect(notes()).toEqual([{ n64: { spell: "E" } }]);
  });
});

// Tie on a staff (docs/spec/commands.md, 5.4): T out of input mode ties the notes of the cursor's
// line to those of the same pitch just after them; in input mode it writes them again, tied (#49).
describe("a tie on a staff", () => {
  test("goes from every note on the cursor's line to the one of its pitch after it, D and D♯ alike, one transaction; again, off", () => {
    const { doc, start, notes } = keyboard();
    // D5 and D♯5 on line 2, F5 on line 0.
    typeNotes(doc, start, [{ n74: { spell: "D" }, n75: { spell: "D#", accent: true }, n77: {} }, { n74: {}, n75: { spell: "D#" }, n77: {} }]);
    const cursor = { ...start, line: 2 };
    const transactions = transactionsOf(doc);
    tieNotes(doc, cursor, null);
    expect(transactions.count).toBe(1);
    expect(notes()).toEqual([{ n74: { spell: "D" }, n75: { spell: "D#", accent: true }, n77: {} }, { n74: { tie: true }, n75: { spell: "D#", tie: true }, n77: {} }]);
    expect(danglingTies(doc)).toEqual([]);
    tieNotes(doc, cursor, null);
    expect(notes()[1]).toEqual({ n74: {}, n75: { spell: "D#" }, n77: {} });
  });

  test("goes by the pitch, however the two are spelled; another pitch on the line, or an empty line, is left alone", () => {
    const { doc, start, notes } = keyboard();
    typeNotes(doc, start, [{ n75: { spell: "D#" } }, { n75: { spell: "Eb" } }, { n76: { spell: "E" } }]);
    tieNotes(doc, { ...start, line: 2 }, null);
    expect(notes()[1]).toEqual({ n75: { spell: "Eb", tie: true } });
    const transactions = transactionsOf(doc);
    for (const cursor of [{ ...start, line: 6 }, { ...start, at: "1/2", line: 1 }]) tieNotes(doc, cursor, null);
    expect(transactions.count).toBe(0);
  });

  test("goes over the barline in the voice of its own staff only", () => {
    const { doc, at, shown } = keyboard();
    // On the bass staff F3 is on line 2.
    writeBeat(doc, at("1/2", { voice: "1:0" }), HALF, { n53: { spell: "F" } });
    writeBeat(doc, at("0", { bar: 1, voice: "1:0" }), HALF, { n53: { spell: "F" } });
    tieNotes(doc, at("1/2", { voice: "1:0", line: 2 }), null);
    expect(shown({ voice: "1:0" })).toBe("_/2 n53/2 | ~n53/2 _/2");
    expect(danglingTies(doc)).toEqual([]);
  });

  /** A beat holding `before` at the end of the first bar, in `own` key, and the cursor at the start of the second bar, in `next` key. */
  function acrossBars(own: KeySignature, next: KeySignature, before: Record<string, NoteJSON>) {
    const made = keyboard(own);
    writeBeat(made.doc, made.at("3/4"), QUARTER, before);
    setKeySig(made.doc, made.at("0", { bar: 1 }), next);
    return { ...made, cursor: made.at("0", { bar: 1 }) };
  }

  test("written on in a bar of another key, a note is spelled so that it is drawn where it was: an unspelled B♭ of F major is B♭ in C major", () => {
    const { doc, cursor, notes } = acrossBars(F_MAJOR, C_MAJOR, { n70: {} });
    // In C major n70 unspelled would be A♯, on A's line (5).
    expect(lineOfPitch("treble", 70, undefined, C_MAJOR)).toBe(5);
    const transactions = transactionsOf(doc);
    writeTied(doc, cursor, QUARTER);
    expect(transactions.count).toBe(1);
    expect(notes("0:0", 1)).toEqual([{ n70: { spell: "Bb", tie: true } }]);
    expect(lineOfPitch("treble", 70, "Bb", C_MAJOR)).toBe(4);
  });

  test("writes a spelling only where the note would be drawn elsewhere without it, and keeps the one it has", () => {
    // The same bar: the unspelled B♭ of F major is on B's line in the beat after too.
    const same = keyboard(F_MAJOR);
    typeNotes(same.doc, same.start, [{ n70: {} }]);
    writeTied(same.doc, same.at("1/4"), QUARTER);
    expect(same.notes()[1]).toEqual({ n70: { tie: true } });
    // Another key that spells it the same way: B♭ major.
    const flats: KeySignature = { fifths: -2, mode: "major" };
    const alike = acrossBars(F_MAJOR, flats, { n70: {} });
    writeTied(alike.doc, alike.cursor, QUARTER);
    expect(alike.notes("0:0", 1)).toEqual([{ n70: { tie: true } }]);
    // A note spelled as its pitch is keeps that spelling, in whatever key: A♯, and B♭ in D major.
    for (const [own, next, spell] of [[F_MAJOR, C_MAJOR, "A#"], [C_MAJOR, { fifths: 2, mode: "major" }, "Bb"]] as [KeySignature, KeySignature, string][]) {
      const spelled = acrossBars(own, next, { n70: { spell } });
      writeTied(spelled.doc, spelled.cursor, QUARTER);
      expect(spelled.notes("0:0", 1)).toEqual([{ n70: { spell, tie: true } }]);
    }
  });

  test("does not carry a spelling that does not name its pitch into a bar of another key", () => {
    // n70 spelled "C" is drawn as F major's default, B♭; in C major "C" would leave it as A♯.
    const { doc, cursor, notes } = acrossBars(F_MAJOR, C_MAJOR, { n70: { spell: "C" } });
    writeTied(doc, cursor, QUARTER);
    expect(notes("0:0", 1)).toEqual([{ n70: { spell: "Bb", tie: true } }]);
  });
});
