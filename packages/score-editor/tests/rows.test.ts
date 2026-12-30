// What every row of the key tables does to a score (docs/spec/keymap.md, sections 2 to 4): each
// key pressed as a keyboard of each platform sends it, the keys every part has on a staff, on a
// keyboard's two, on a TAB and on drums. A key of the tables without a case here fails the last test.
// Which key is bound to what: keymap.test.ts. What a key does in other places: the file of its subject.
import type { DrumPieceName, NoteLetter } from "@studio/score-model";
import { DRUM_PIECES, NOTE_LETTERS } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { type KeyPlatform, pageEffectOf } from "../src/index";
import { type Instrument, INSTRUMENTS, keyOf, kindOf, member, type MemberOptions, PLATFORMS } from "./support";
import { macKeysOf, TABLE_ROWS, type TableContext } from "./tables";

/** The two notes the cases of every part are written with: `X` and `Y`. */
const NOTES: Record<Instrument, { X: string; Y: string }> = {
  pitched: { X: "C5", Y: "E5" },
  grand: { X: "C5", Y: "E5" },
  fretted: { X: "s1=5", Y: "s2=7" },
  percussion: { X: "kick", Y: "snare" },
};

/** The member of a case: a score with this written in it, on this kind of part, their keys pressed as this platform sends them. */
function on(instrument: Instrument, platform: KeyPlatform) {
  const { X, Y } = NOTES[instrument];
  const written = (text: string) => text.replaceAll("X", X).replaceAll("Y", Y);
  return {
    instrument,
    platform,
    kind: kindOf(instrument),
    written,
    /** The score as given, the keys `before` pressed, and what is drawn after each of `pressed`: `X/4 _/4 _/2 | `. */
    open: (given = "", options: Omit<MemberOptions, "given"> = {}) => {
      const mine = member({ parts: [instrument], platform, ...(given !== "" && { given: written(given) }), ...options });
      return {
        ...mine,
        /** The place without its line, which only a row about lines is about. */
        at: () => mine.place()!.replace(/ @.*/, ""),
        /** Press the keys, and check what is drawn then. */
        shows: (keys: string, drawn: string) => {
          mine.type(keys);
          expect(mine.shown(), keys).toBe(written(drawn));
        },
      };
    },
  };
}
type On = ReturnType<typeof on>;

interface Case {
  keys: string;
  /** Said of the keys, in the name of the test. */
  does: string;
  run(on: On): void;
}

/** The keys every kind of part has. */
const COMMON: Case[] = [
  {
    keys: "N Esc",
    does: "go into input mode and out of it",
    run({ open }) {
      const { type, mode, press } = open("X/8");
      expect(mode()).toBe("normal 8");
      type("N");
      expect(mode()).toBe("input 8");
      type("N");
      expect(mode()).toBe("normal 8");
      type("N Esc");
      expect(mode()).toBe("normal 8");
      // Then the selection away.
      const { type: again, selected } = open("X/8 X/8");
      again("Shift+→");
      expect(selected()).toBe("0:0 – 0:1/8");
      again("Esc");
      expect(selected()).toBeNull();
      expect(press("Esc")).toBe(true);
    },
  },
  {
    keys: ".",
    does: "dots what is selected, or the next note, and takes the dot off again",
    run({ open }) {
      const { shows, type, mode } = open("X/4 Y/4");
      shows(".", "X/4. Y/8 _/2 | ");
      shows(".", "X/4 _/8 Y/8 _/2 | ");
      type("N .");
      expect(mode()).toBe("input 4.");
      type(".");
      expect(mode()).toBe("input 4");
    },
  },
  {
    keys: "Q W",
    does: "halve and double the duration",
    run({ open }) {
      open("X/4").shows("Q", "X/8 _/8 _/4 _/2 | ");
      open("X/4 Y/4").shows("W", "X/2 _/2 | ");
      const { type, mode } = open("X/4");
      type("N Q");
      expect(mode()).toBe("input 8");
      type("W W");
      expect(mode()).toBe("input 2");
    },
  },
  {
    keys: "Shift+Q Shift+W",
    does: "shorten and lengthen it dot by dot",
    run({ open }) {
      open("X/4").shows("Shift+Q", "X/8. _/16 _/4 _/2 | ");
      open("X/4 Y/4").shows("Shift+W", "X/4. Y/8 _/2 | ");
      const { type, mode } = open("X/4");
      type("N Shift+Q");
      expect(mode()).toBe("input 8.");
      type("Shift+Q Shift+W Shift+W");
      expect(mode()).toBe("input 4");
    },
  },
  {
    keys: "T",
    does: "ties the note selected to the one after it, or in input mode writes the next one tied",
    run({ open }) {
      open("X/4 X/4").shows("T", "X/4 ~X/4 _/2 | ");
      open("X/4").shows("N → T", "X/4 ~X/4 _/2 | ");
    },
  },
  {
    keys: "R",
    does: "repeats what is selected, right after it",
    run({ open }) {
      open("X/4").shows("R", "X/4 X/4 _/2 | ");
      open("X/4 Y/8").shows("Shift+→ R", "X/4 Y/8 X/4 Y/8 _/4 | ");
    },
  },
  {
    keys: "Ctrl+2 Ctrl+3 Ctrl+4 Ctrl+5 Ctrl+6 Ctrl+7 Ctrl+8 Ctrl+9",
    does: "divide the duration into that many notes",
    run({ open }) {
      // A dotted quarter for those a quarter is divided into without a tuplet, as MuseScore reckons them.
      const divided: [actual: number, dots: "" | ".", drawn: string][] = [
        [2, ".", "r/8t2 r/8t2 _/8 _/2 | "],
        [3, "", "r/8t3 r/8t3 r/8t3 _/4 _/2 | "],
        [4, ".", "r/8t4 r/8t4 r/8t4 r/8t4 _/8 _/2 | "],
        [5, "", `${"r/16t5 ".repeat(5)}_/4 _/2 | `],
        [6, "", `${"r/16t6 ".repeat(6)}_/4 _/2 | `],
        [7, "", `${"r/16t7 ".repeat(7)}_/4 _/2 | `],
        [8, ".", `${"r/16t8 ".repeat(8)}_/8 _/2 | `],
        [9, "", `${"r/32t9 ".repeat(9)}_/4 _/2 | `],
      ];
      for (const [actual, dots, drawn] of divided) {
        const { shows } = open();
        shows(`N ${dots ? ". " : ""}Ctrl+${actual}`, drawn);
      }
      // Four in the time of a quarter are sixteenths, no tuplet.
      const { type, shown, hints } = open();
      type("N Ctrl+4");
      expect(shown()).toBe(" | ");
      expect(hints).toEqual(["notATuplet"]);
    },
  },
  {
    keys: "Ctrl+Alt+1 Ctrl+Alt+2",
    does: "take the note selected to the voices of the staff; a TAB has one",
    run({ open, kind, written }) {
      const { type, at, hints, shown } = open("X/4 Y/4");
      type("→ Ctrl+Alt+2");
      if (kind === "fretted") {
        expect(at()).toBe("0:1/4");
        expect(hints).toEqual(["oneVoice"]);
      } else {
        expect(at()).toBe("0/0:1 0:1/4");
        expect([shown(), shown({ voice: "0:1" })]).toEqual([written("X/4 _/4 _/2 | "), written("_/4 Y/4 _/2 | ")]);
        type("Ctrl+Alt+1");
        expect(at()).toBe("0:1/4");
        expect(hints).toEqual([]);
      }
    },
  },
  {
    keys: "← →",
    does: "go from place to place, over barlines",
    run({ open }) {
      const { type, at } = open("X/2 Y/4");
      const places = ["→", "→", "→", "→", "←", "←", "←", "←"].map((key) => {
        type(key);
        return at();
      });
      expect(places).toEqual(["0:1/2", "0:3/4", "1:0", "1:0", "0:3/4", "0:1/2", "0:0", "0:0"]);
    },
  },
  {
    keys: "Ctrl+← Ctrl+→ Ctrl+Home Ctrl+End Home End",
    does: "go by bar, and to the ends of the bar and of the score",
    run({ open, written }) {
      const { type, at } = open("X/4 Y/4", { bars: 3, given: (score) => (score.write(written("X/4 Y/4")), score.write(written("X/4 Y/4"), { bar: 2 })) } as MemberOptions);
      const places = ["End", "Home", "Ctrl+→", "Ctrl+→", "Ctrl+→", "Ctrl+←", "Ctrl+End", "Home", "Ctrl+Home", "Ctrl+←"].map((key) => {
        type(key);
        return at();
      });
      expect(places).toEqual(["0:1/2", "0:0", "1:0", "2:0", "2:0", "1:0", "2:1/2", "2:0", "0:0", "0:0"]);
    },
  },
  {
    keys: "Alt+↑ Alt+↓",
    does: "go through the notes of the chord, then to the staff beside",
    run({ open, kind, instrument }) {
      const { type, place } = open("X+Y/4", { parts: [instrument, instrument] });
      const [upper, lower] = { fretted: [1, 2], pitched: [1, 3], percussion: [3, 7] }[kind];
      type("End Home Alt+↑ Alt+↑");
      expect(place()).toBe(`0:0 @${upper}`);
      type("Alt+↓");
      expect(place()).toBe(`0:0 @${lower}`);
      type("Alt+↓");
      expect(place()).toMatch(instrument === "grand" ? /^0\/1:0 0:0 / : /^1\/0:0 0:0 /);
      type("Alt+↑");
      expect(place()).toBe(`0:0 @${lower}`);
    },
  },
  {
    keys: "[ ]",
    does: "go from mark to mark, over the notes between them",
    run({ open, instrument }) {
      const { type, at, session } = open("X/4 Y/4", { parts: [instrument] });
      type("→ /");
      const places = ["]", "]", "[", "[", "[", "]"].map((key) => {
        type(key);
        return `${at()} ${session.mark?.kind ?? "-"}`;
      });
      expect(places).toEqual(["0:1/4 grace", "0:1/2 -", "0:1/4 grace", "0:1/4 -", "0:0 timeSig", "0:1/4 -"]);
    },
  },
  {
    keys: "Shift+← Shift+→ Ctrl+Shift+← Ctrl+Shift+→",
    does: "extend the selection by a place and by a bar",
    run({ open }) {
      const { type, selected, at } = open("X/4 Y/4");
      type("Shift+→ Shift+→");
      expect(selected()).toBe("0:0 – 0:1/2");
      type("Shift+←");
      expect(selected()).toBe("0:0 – 0:1/4");
      expect(at()).toBe("0:1/4");
      type("Ctrl+Shift+→");
      expect(selected()).toBe("bars 0 – 1");
      type("Ctrl+Shift+←");
      expect(selected()).toBe("bars 0 – 0");
    },
  },
  {
    keys: "Shift+↑ Shift+↓",
    does: "extend it to the staff above and below, over parts",
    run({ open, instrument }) {
      const { type, selected } = open("X/4", { parts: [instrument, "percussion"] });
      type("Shift+↓");
      expect(selected()).toBe(instrument === "grand" ? "0:0 – 0/1:0 0:0" : "0:0 – 1/0:0 0:0");
      type("Shift+↑");
      expect(selected()).toBe("0:0 – 0:0");
    },
  },
  {
    keys: "Shift+Home Shift+End",
    does: "extend it to the start and to the end of the bar",
    run({ open }) {
      const { type, selected } = open("X/4 Y/4");
      type("→ Shift+End");
      expect(selected()).toBe("0:1/4 – 0:1/2");
      type("Shift+Home");
      expect(selected()).toBe("0:1/4 – 0:0");
    },
  },
  {
    keys: "Ctrl+Shift+Home Ctrl+Shift+End",
    does: "extend it to the start and to the end of the score",
    run({ open }) {
      const { type, selected } = open("X/4 Y/4");
      type("→ Ctrl+Shift+End");
      expect(selected()).toBe("0:1/4 – 1:0");
      type("Ctrl+Shift+Home");
      expect(selected()).toBe("0:1/4 – 0:0");
    },
  },
  {
    keys: "Ctrl+A",
    does: "selects every bar of every staff, and leaves the cursor where it is",
    run({ open, instrument }) {
      const { type, selected, at } = open("X/4 Y/4", { parts: ["percussion", instrument] });
      type("→ Ctrl+A");
      expect(selected()).toBe(instrument === "grand" ? "bars 0 – 1/1:0 1" : "bars 0 – 1/0:0 1");
      expect(at()).toBe("0:1/4");
    },
  },
  {
    keys: "Delete Backspace",
    does: "leave a rest as long",
    run({ open }) {
      for (const key of ["Delete", "Backspace"]) open("X/4 Y/4").shows(`→ ${key}`, "X/4 r/4 _/2 | ");
    },
  },
  {
    keys: "Ctrl+Delete Ctrl+Backspace",
    does: "delete the bars selected",
    run({ open, written }) {
      for (const key of ["Ctrl+Delete", "Ctrl+Backspace"]) {
        const { type, shown, selected } = open("", { bars: 3, given: (score) => (score.write(written("X/1")), score.write(written("Y/1"), { bar: 2 })) } as MemberOptions);
        type(`Ctrl+Shift+→ ${key}`);
        expect(shown()).toBe(written("Y/1"));
        expect(selected()).toBeNull();
      }
    },
  },
  {
    keys: "Insert Ctrl+B",
    does: "insert a bar before, and one at the end of the score",
    run({ open }) {
      const { type, shown, at } = open("X/1");
      type("Insert");
      expect(shown().split(" | ")).toHaveLength(3);
      expect(shown().split(" | ")[0]).toBe("");
      expect(at()).toBe("0:0");
      type("Ctrl+B");
      expect(shown().split(" | ")).toHaveLength(4);
      expect(at()).toBe("3:0");
    },
  },
  {
    keys: "Shift+S Shift+V",
    does: "turn staccato and accent on and off; a piece of the drums has no staccato (docs/spec/schema.md, section 8)",
    run({ open, kind }) {
      open("X/4").shows("Shift+S", kind === "percussion" ? "X/4 _/4 _/2 | " : "X{staccato}/4 _/4 _/2 | ");
      const { shows } = open("X/4");
      shows("Shift+V", "X{accent}/4 _/4 _/2 | ");
      shows("Shift+V", "X/4 _/4 _/2 | ");
    },
  },
  { keys: "Shift+O", does: "turns marcato on and off", run: ({ open }) => open("X/4").shows("Shift+O", "X{marcato}/4 _/4 _/2 | ") },
  { keys: "S", does: "ties the beats selected with a slur", run: ({ open }) => open("X/4 Y/4").shows("Shift+→ S", "X/4{slur} Y/4 _/2 | ") },
  {
    keys: "Shift+, Shift+.",
    does: "a crescendo and a decrescendo over the beats selected",
    run({ open }) {
      for (const [key, hairpin] of [["Shift+,", "crescendo"], ["Shift+.", "decrescendo"]] as const) open("X/4 Y/4").shows(`Shift+→ ${key}`, `X/4{hairpin=${hairpin}} Y/4{hairpin=${hairpin}} _/2 | `);
    },
  },
  {
    keys: "/",
    does: "gives the beat an acciaccatura, and takes it away",
    run({ open }) {
      const { type, shown, shows } = open("X/4");
      type("/");
      expect(shown()).toMatch(/^\S+\/4\{grace=acciaccatura /);
      shows("/", "X/4 _/4 _/2 | ");
    },
  },
  { keys: "Ctrl+D", does: "gives the beat a dynamic", run: ({ open }) => open("X/4").shows("Ctrl+D", "X/4{dynamic=pp} _/4 _/2 | ") },
  {
    keys: "Enter",
    does: "asks for the text of the beat",
    run({ open }) {
      const { session, type, at } = open("X/4 Y/4");
      const asked: string[] = [];
      session.onEditText(({ cursor, text }) => asked.push(`${cursor.at} ${text}`));
      type("→ Enter");
      session.setText(session.cursor!, "rit.");
      type("Enter");
      expect(asked).toEqual(["1/4 ", "1/4 rit."]);
      expect(at()).toBe("0:1/4");
    },
  },
  {
    keys: "Ctrl+Z Ctrl+Y Ctrl+Shift+Z",
    does: "undo and redo",
    run({ open, platform }) {
      const { shows } = open("X/4 Y/4");
      shows("Delete Ctrl+Z", "X/4 Y/4 _/2 | ");
      shows("Ctrl+Shift+Z", "r/4 Y/4 _/2 | ");
      if (platform === "other") shows("Ctrl+Z Ctrl+Y", "r/4 Y/4 _/2 | ");
    },
  },
  {
    keys: "Ctrl+C Ctrl+X Ctrl+V",
    does: "are left to the browser, whose events copy, cut and paste",
    run({ open, written }) {
      const { press, shown, selected, type } = open("X/4 Y/4");
      type("Shift+→");
      for (const key of ["Ctrl+C", "Ctrl+X", "Ctrl+V"]) expect(press(key)).toBe(false);
      expect(shown()).toBe(written("X/4 Y/4 _/2 | "));
      expect(selected()).toBe("0:0 – 0:1/4");
    },
  },
  {
    keys: "Space F7 F8 F9 F10 Shift+F8 F4",
    does: "are the page's: playing, the panels, the next flag",
    run({ open, platform, kind }) {
      const { press, place } = open("X/4 Y/4");
      const before = place();
      const effects = ["Space", "F7", "F8", "F9", "F10", "Shift+F8", "F4"].map((key) => {
        expect(press(key)).toBe(false);
        return pageEffectOf(keyOf(key, platform), platform, kind);
      });
      expect(effects).toEqual(["playPause", "partsPanel", "properties", "palette", "mixer", "nextFlag", "phraseSidebar"]);
      expect(place()).toBe(before);
    },
  },
];

/** The seven durations on the digits, the shortest first, after `Shift+` on a TAB: of the next note in input mode, of the one selected in normal mode. */
const durations = (shift: "" | "Shift+"): Case => ({
  keys: [1, 2, 3, 4, 5, 6, 7].map((digit) => `${shift}${digit}`).join(" "),
  does: "choose the duration, a 64th to a whole",
  run({ open }) {
    const drawn = ["X/64 _/64 _/32 _/16 _/8 _/4 _/2", "X/32 _/32 _/16 _/8 _/4 _/2", "X/16 _/16 _/8 _/4 _/2", "X/8 _/8 _/4 _/2", "X/4 _/4 _/2", "X/2 _/2", "X/1"];
    for (const [index, value] of [64, 32, 16, 8, 4, 2, 1].entries()) {
      const key = `${shift}${index + 1}`;
      const { type, mode, shown } = open("X/4");
      const before = shown();
      type(`N ${key}`);
      expect(mode(), key).toBe(`input ${value}`);
      expect(shown(), key).toBe(before);
      // Another duration than the key's to begin with.
      open(value === 4 ? "X/2" : "X/4").shows(key, `${drawn[index]} | `);
    }
  },
});

/** A rest, on this key: written in input mode, where typing goes on after it; in normal mode what is selected becomes one. */
const rests = (key: string): Case => ({
  keys: key,
  does: "writes a rest",
  run({ open }) {
    const { shows, at } = open("X/4 Y/4");
    shows(`N ${key}`, "r/4 Y/4 _/2 | ");
    expect(at()).toBe("0:1/4");
    const chord = open("X+Y/4 Y/4");
    chord.shows(key, "r/4 Y/4 _/2 | ");
    expect(chord.mode()).toBe("normal 4");
  },
});

/** Chord symbols and lyrics, on a staff and on a TAB. */
const WORDS: Case[] = [
  {
    keys: "K Ctrl+K",
    does: "ask for the chord symbol of the beat",
    run({ open }) {
      const { session, type, at } = open("X/4 Y/4");
      const asked: string[] = [];
      session.onEditChord(({ cursor, name }) => asked.push(`${cursor.at} ${name}`));
      type("→ K");
      session.nameChord(session.cursor!, "am7");
      type("Ctrl+K");
      expect(asked).toEqual(["1/4 ", "1/4 Am7"]);
      expect(at()).toBe("0:1/4");
    },
  },
  {
    keys: "Ctrl+L Shift+Enter",
    does: "start lyrics mode on the beat",
    run({ open }) {
      for (const key of ["Ctrl+L", "Shift+Enter"]) {
        const { session, type } = open("X/4 Y/4");
        const asked: string[] = [];
        session.onEditLyric(({ cursor, field, lyric }) => asked.push(`${cursor.at} ${field} ${lyric}`));
        type(`→ ${key}`);
        expect(asked).toEqual(["1/4 lyric "]);
      }
    },
  },
];

/** The notes C5 to B5 or the like from the middle line, B4: what a letter writes there, the nearest of its name. */
const NEAREST: Record<NoteLetter, string> = { A: "A4", B: "B4", C: "C5", D: "D5", E: "E5", F: "F4", G: "G4" };

const PITCHED: Case[] = [
  durations(""),
  rests("0"),
  {
    keys: NOTE_LETTERS.join(" "),
    does: "write a note in the octave nearest the one before",
    run({ open }) {
      // From B4, E is three steps up and F three down.
      for (const letter of NOTE_LETTERS) open().shows(`N ${letter}`, `${NEAREST[letter]}/4 _/4 _/2 | `);
      open().shows("N C G C G", "C5/4 G4/4 C5/4 G4/4 | ");
    },
  },
  {
    keys: NOTE_LETTERS.map((letter) => `Shift+${letter}`).join(" "),
    does: "add a note to the beat just written, above its others",
    run({ open }) {
      const overC5: Record<NoteLetter, string> = { A: "A5", B: "B5", C: "C6", D: "D5", E: "E5", F: "F5", G: "G5" };
      for (const letter of NOTE_LETTERS) {
        const { type, shown, at } = open();
        type(`N C Shift+${letter}`);
        const [beat, ...rest] = shown().split(" ");
        expect(beat!.replace("/4", "").split("+").sort()).toEqual(["C5", overC5[letter]].sort());
        expect(rest.join(" ")).toBe("_/4 _/2 | ");
        expect(at()).toBe("0:1/4");
      }
    },
  },
  {
    keys: "Alt+2 Alt+3 Alt+4 Alt+5 Alt+6 Alt+7 Alt+8 Alt+9",
    does: "add a note that interval above the top one",
    run({ open }) {
      for (const [index, added] of ["F5", "G5", "A5", "B5", "C6", "D6", "E6", "F6"].entries()) open("C5+E5/4").shows(`Alt+${index + 2}`, `C5+E5+${added}/4 _/4 _/2 | `);
    },
  },
  {
    keys: "+ - =",
    does: "make the note selected, or the next one, sharp, flat or natural",
    run({ open }) {
      for (const [key, name, note] of [["+", "sharp", "C#5"], ["-", "flat", "Cb5"], ["=", "natural", "C5"]] as const) {
        open("X/4").shows(key, `${note}/4 _/4 _/2 | `);
        const { type, mode, shown } = open();
        type(`N ${key}`);
        expect(mode()).toBe(`input 4 ${name}`);
        type("C D");
        // Of one note.
        expect(shown()).toBe(`${note}/4 D5/4 _/2 | `);
        expect(mode()).toBe("input 4");
      }
      open("C#5/4").shows("=", "C5/4 _/4 _/2 | ");
      // Again takes it off.
      open("X/4").shows("+ +", "C5/4 _/4 _/2 | ");
    },
  },
  {
    keys: "↑ ↓",
    does: "move the note a semitone",
    run({ open }) {
      open("X/4").shows("↑", "C#5/4 _/4 _/2 | ");
      open("X/4").shows("↓", "B4/4 _/4 _/2 | ");
    },
  },
  {
    keys: "Alt+Shift+↑ Alt+Shift+↓",
    does: "move it a step of the key",
    run({ open }) {
      const inD = { given: (score) => (score.inKey({ fifths: 2, mode: "major" }), score.write("E5/4")) } as MemberOptions;
      open("", inD).shows("Alt+Shift+↑", "F#5/4 _/4 _/2 | ");
      open("", inD).shows("Alt+Shift+↓ Alt+Shift+↓", "C#5/4 _/4 _/2 | ");
    },
  },
  {
    keys: "Ctrl+↑ Ctrl+↓",
    does: "move it an octave",
    run({ open }) {
      open("Bb4/4").shows("Ctrl+↑", "Bb5/4 _/4 _/2 | ");
      open("Bb4/4").shows("Ctrl+↓", "Bb3/4 _/4 _/2 | ");
    },
  },
  {
    keys: "J",
    does: "spells it as its enharmonic",
    run({ open }) {
      const { type, shown } = open("C#5/4");
      type("J");
      expect(shown()).toBe("Db5/4 _/4 _/2 | ");
    },
  },
  { keys: "Shift+N", does: "turns tenuto on and off", run: ({ open }) => open("X/4").shows("Shift+N", "X{tenuto}/4 _/4 _/2 | ") },
  ...WORDS,
];

const TECHNIQUES: [keys: string, first: string][] = [
  ["Alt+H Shift+H", "legato"],
  ["Alt+B Shift+B", "bend=bend 2"],
  ["Shift+X", "dead"],
  ["Shift+D", "slideOut=legato"],
  ["Shift+Y", "vibrato"],
  ["Shift+L", "letRing"],
  ["Shift+E", "slideIn=inBelow"],
  ["Shift+P", "palmMute"],
  ["Shift+G", "ghost"],
  ["Shift+N", "harmonic=natural"],
  ["Shift+K", "tap"],
];

const FRETTED: Case[] = [
  durations("Shift+"),
  rests(";"),
  {
    keys: "0 1 2 3 4 5 6 7 8 9",
    does: "write a fret on the cursor's string, two within 600 ms one fret",
    run({ open }) {
      for (const digit of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
        const { type, shown, place } = open("", { line: 3 });
        type(`N ${digit}`);
        expect(shown()).toBe(`s3=${digit}/4 _/4 _/2 | `);
        expect(place()).toBe("0:0 @3");
        open("X/4").shows(`${digit}`, `s1=${digit}/4 _/4 _/2 | `);
        open("X/4").shows(`1 ~${digit}`, `s1=${10 + digit}/4 _/4 _/2 | `);
      }
    },
  },
  {
    keys: "↑ ↓",
    does: "go from string to string in input mode, and in normal mode take the fret up and down",
    run({ open }) {
      const { type, place, shown } = open("s2=7/4", { line: 2 });
      type("N ↓ ↓");
      expect(place()).toBe("0:0 @4");
      type("↑");
      expect(place()).toBe("0:0 @3");
      expect(shown()).toBe("s2=7/4 _/4 _/2 | ");
      open("s2=7/4").shows("Home ↑ ↑ ↓", "s2=8/4 _/4 _/2 | ");
    },
  },
  {
    keys: "Ctrl+↑ Ctrl+↓",
    does: "take the note to the string beside, its pitch the same",
    run({ open }) {
      // String 1 is a fourth above string 2, string 2 a third above string 3.
      open("X/4").shows("Ctrl+↓", "s2=10/4 _/4 _/2 | ");
      open("s2=7/4").shows("Home Ctrl+↑", "s1=2/4 _/4 _/2 | ");
    },
  },
  ...TECHNIQUES.map(
    ([keys, mark]): Case => ({
      keys,
      does: `put ${mark} on the note`,
      run({ open }) {
        for (const key of keys.split(" ")) {
          // A dead note may keep its fret.
          open("X/4").shows(key, `s1=5{${mark}}/4 _/4 _/2 | `);
          open().shows(`N 5 ${key}`, `s1=5{${mark}}/4 _/4 _/2 | `);
        }
      },
    }),
  ),
  { keys: "Shift+U", does: "strokes the beat", run: ({ open }) => open("X/4").shows("Shift+U", "X/4{stroke=down} _/4 _/2 | ") },
  {
    keys: "Shift+J",
    does: "slaps the beat, then pops it",
    run({ open }) {
      const { shows } = open("X/4");
      shows("Shift+J", "X/4{slap} _/4 _/2 | ");
      shows("Shift+J", "X/4{pop} _/4 _/2 | ");
    },
  },
  ...WORDS,
];

const KIT: DrumPieceName[] = ["kick", "snare", "hiHatClosed", "hiHatOpen", "crash", "ride", "tomHigh", "tomFloor"];
const KIT_KEYS = [..."ABCDEFGH"];

const PERCUSSION: Case[] = [
  durations(""),
  rests("0"),
  {
    keys: KIT_KEYS.join(" "),
    does: "write a piece of the kit in its voice",
    run({ open }) {
      for (const [index, piece] of KIT.entries()) {
        const { type, shown, at } = open();
        type(`N ${KIT_KEYS[index]}`);
        const voice = `0:${DRUM_PIECES[piece].voice}`;
        expect(shown({ voice })).toBe(`${piece}/4 _/4 _/2 | `);
        expect(at()).toMatch(/0:1\/4$/);
      }
    },
  },
  {
    keys: KIT_KEYS.map((key) => `Shift+${key}`).join(" "),
    does: "add a piece to the beat just written",
    run({ open }) {
      for (const [index, piece] of KIT.entries()) {
        const { type, shown, at } = open();
        const first = piece === "crash" ? "snare" : "crash";
        type(`N ${piece === "crash" ? "B" : "E"} Shift+${KIT_KEYS[index]}`);
        const [beat, ...rest] = shown().split(" ");
        expect(beat!.replace("/4", "").split("+").sort()).toEqual([first, piece].sort());
        expect(rest.join(" ")).toBe("_/4 _/2 | ");
        expect(at()).toBe("0:1/4");
      }
    },
  },
  {
    keys: "O",
    does: "is the page's: the drum pads",
    run({ open, platform }) {
      expect(open().press("O")).toBe(false);
      expect(pageEffectOf(keyOf("O", platform), platform, "percussion")).toBe("drumPads");
      for (const kind of ["pitched", "fretted", null] as const) expect(pageEffectOf(keyOf("O", platform), platform, kind)).toBeNull();
    },
  },
  { keys: "Shift+X", does: "makes the piece a ghost note", run: ({ open }) => open("X/4").shows("Home Shift+X", "X{ghost}/4 _/4 _/2 | ") },
  {
    keys: "↑ ↓",
    does: "move the cursor's line, in both modes",
    run({ open }) {
      for (const mode of ["", "N "]) {
        const { type, place, shown } = open("X/4");
        type(`${mode}↑ ↑ ↓`);
        expect(place()).toBe(`0:0 @${DRUM_PIECES.kick.line - 1}`);
        expect(shown()).toBe("kick/4 _/4 _/2 | ");
      }
    },
  },
];

const CASES: Record<TableContext, { on: Instrument[]; cases: Case[] }> = {
  score: { on: INSTRUMENTS, cases: COMMON },
  pitched: { on: ["pitched", "grand"], cases: PITCHED },
  fretted: { on: ["fretted"], cases: FRETTED },
  percussion: { on: ["percussion"], cases: PERCUSSION },
};
const CONTEXTS = Object.keys(CASES) as TableContext[];

describe.each(PLATFORMS)("on %s", (platform) => {
  describe.each(CONTEXTS)("the %s keys", (context) => {
    const { on: instruments, cases } = CASES[context];
    test.each(cases.flatMap((each) => instruments.map((instrument) => [each.keys, each.does, instrument, each] as const)))("%s %s (%s)", (_keys, _does, instrument, { run }) => {
      run(on(instrument, platform));
    });
  });
});

test.each(CONTEXTS)("every key of the tables of the %s keys has a case here, the Mac's too", (context) => {
  const tried = CASES[context].cases.flatMap(({ keys }) => keys.split(" "));
  const written = TABLE_ROWS.filter((row) => row.context === context).flatMap((row) => row.keys);
  expect([...tried].sort()).toEqual([...written].sort());
  // The one key a Mac has not is Ctrl+Y.
  expect(written.filter((key) => macKeysOf(key).length === 0)).toEqual(context === "score" ? ["Ctrl+Y"] : []);
});
