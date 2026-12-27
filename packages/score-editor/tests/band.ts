// A score with a part of each kind, to move, select and work through (docs/spec/commands.md,
// sections 3 and 4): a guitar on one staff, a keyboard on two, and drums, over three bars of 4/4.
import { type Instrument, type MemberOptions, member, type Score } from "./support";

const PARTS: Instrument[] = ["fretted", "grand", "percussion"];
export const GUITAR = { part: 0 };
export const KEYS = { part: 1 };
export const KEYS_SECOND = { part: 1, voice: "0:1" };
export const KEYS_LOWER = { part: 1, voice: "1:0" };
export const DRUMS = { part: 2 };

/**
 * The first bar: the guitar has a half and a quarter; the keyboard's upper staff four quarters, the
 * second voice of that staff a half, its lower staff a whole; the drums nothing. The second bar is
 * empty. The last: a whole on the guitar, two quarters on the upper staff, one on the drums.
 */
function music(score: Score): void {
  score.write("s1=5/2 s1=7/4", GUITAR);
  score.write("C5/4 D5/4 E5/4 F5/4", KEYS);
  score.write("C4/2", KEYS_SECOND);
  score.write("C3/1", KEYS_LOWER);
  score.write("s1=5/1", { ...GUITAR, bar: 2 });
  score.write("G5/4 A5/4", { ...KEYS, bar: 2 });
  score.write("snare/4", { ...DRUMS, bar: 2 });
}

/** A member in that band, the cursor on the guitar's first beat. */
export const band = (options: Omit<MemberOptions, "parts" | "bars" | "given" | "score"> = {}) => member({ parts: PARTS, bars: 3, given: music, ...options });
