// The chord symbols of a file as the score has them (docs/spec/import-export.md, 2.2): names written
// the way chord names are written here, whatever the program that made the file writes, and diagrams.
import { type ChordSymbolJSON, chordDiagram, chordTuning, MAX_CHORD_NAME, normalChordName, parseChordName, type PartKind } from "@studio/score-model";

/** A chord symbol of a file. */
export interface FileChord {
  name: string;
  /** How it is held, when the file says: the highest string first, −1 not played, 0 open, else the fret from the nut. */
  frets?: readonly number[];
  firstFret?: number;
  barres?: readonly number[];
  /** The name is that of the chord as it sounds, not as the file writes it for an instrument that transposes. */
  transposed?: boolean;
}

/** The signs programs write in place of letters after the root. */
const SIGNS: readonly (readonly [RegExp, (...groups: string[]) => string])[] = [
  // A major seventh over a minor triad is written in brackets: "Cm(maj7)".
  [/^(m|-|min)?(?:[△∆Δ](7|9|11|13)?|(7|9|11|13)M(?!\w))/, (_, minor = "", over, before) => (minor ? `m(maj${over ?? before ?? 7})` : `maj${over ?? before ?? 7}`)],
  [/^[ø⍉](7|9|11|13)?/, (_, over) => `m${over ?? 7}b5`],
  [/^[°º˚○]/, () => "dim"],
];

/** What is written another way than the score understands: spaces, full-width letters, whole words. */
const UNUSUAL: readonly (readonly [RegExp, string])[] = [
  [/\s+/g, ""],
  [/major/gi, "maj"],
  [/minor/gi, "m"],
  [/diminished/gi, "dim"],
  [/augmented/gi, "aug"],
  [/dominant/gi, ""],
];

const sameChord = (a: string, b: string): boolean => {
  const [one, other] = [parseChordName(a), parseChordName(b)];
  return one !== null && other !== null && one.bass === other.bass && one.classes.join() === other.classes.join();
};

/**
 * A chord name of a file as the score writes it: ASCII accidentals, and letters for the signs after
 * the root. One that says no chord ("N.C.", "Riff A") stays as it is, on one line.
 */
export function usualChordName(written: string): string {
  const name = normalChordName(written.replace(/[\s\p{Cc}]+/gu, " "));
  // Letters for the signs when that says the same chord, or one where the score reads none ("○").
  const [root = ""] = /^[A-G](?:##|bb|[#b])?/.exec(name) ?? [];
  let lettered = name.slice(root.length);
  for (const [sign, letters] of SIGNS) lettered = lettered.replace(sign, letters);
  if (root !== "" && parseChordName(root + lettered) !== null && (parseChordName(name) === null || sameChord(name, root + lettered))) return root + lettered;
  if (parseChordName(name) !== null) return name;
  const usual = normalChordName(UNUSUAL.reduce((text, [from, to]) => text.replace(from, to), name.normalize("NFKC")));
  return parseChordName(usual) === null ? name : usual;
}

/** What a part has of the strings its chords are held on. */
export interface Tuned {
  kind: PartKind;
  tuning: readonly number[];
}

/** What may be lost of a chord symbol. */
export type ChordLoss = "chordDiagram" | "chordTruncated";

/**
 * A chord symbol of a file as a part has it; undefined for one with no name. A diagram for another
 * number of strings than the part's (`chordTuning`), one no diagram here can show, or one on a staff
 * whose chord was transposed, which it no longer is of, is left out and told; one with no string
 * played says nothing.
 */
export function readChord({ name, frets = [], firstFret, barres, transposed }: FileChord, part: Tuned, lose: (loss: ChordLoss) => void): ChordSymbolJSON | undefined {
  const usual = usualChordName(name);
  if (usual === "") return undefined;
  if (usual.length > MAX_CHORD_NAME) lose("chordTruncated");
  const chord: ChordSymbolJSON = { name: usual.slice(0, MAX_CHORD_NAME).trim() };
  if (!frets.some((fret) => fret >= 0)) return chord;
  const isOfName = !transposed || part.kind === "fretted";
  const diagram = isOfName && frets.length === chordTuning(part).length ? chordDiagram(frets, { firstFret, barres }) : null;
  if (diagram === null) lose("chordDiagram");
  return diagram === null ? chord : { ...chord, diagram };
}
