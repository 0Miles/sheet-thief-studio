// The names of chord symbols (docs/spec/schema.md, 6.1): what a name says, how it is written, and
// the name of the chord a semitone away. A name nothing here understands ("N.C.", "Intro") is a
// name all the same: it is kept as typed and never transposed. Pure functions.
import { defaultSpelling, NOTE_LETTERS, type NoteLetter, semitoneSpelling } from "./pitch";
import { type KeySignature, MAX_CHORD_NAME } from "./schema";

/** What a chord name says. */
export interface ParsedChord {
  /** The root with ASCII accidentals: "C", "F#", "Bb". */
  root: string;
  /** What comes after the root, but the bass, as written: "m7b5", "△7"; empty for a major triad. */
  suffix: string;
  /** The note after the slash, when it is not the root: "G" of "C/G". */
  bass?: string;
  /** The pitch classes of its tones (C is 0), the root first, then up from it; not that of a bass that is none of them. */
  classes: number[];
  /** Those of `classes` a player leaves out first: the fifth of a chord of four tones or more, what an eleventh or a thirteenth is stacked on. */
  optional: number[];
}

/** The pitch class of each letter without a sharp or a flat. */
const LETTER_CLASSES = [0, 2, 4, 5, 7, 9, 11] as const;
const ALTERS: Readonly<Record<string, number>> = { "": 0, "#": 1, b: -1, "##": 2, bb: -2 };

const letterOf = (note: string): number => NOTE_LETTERS.indexOf(note[0] as NoteLetter);

/** The pitch class a spelled root or bass names. */
function classOf(note: string): number {
  return (LETTER_CLASSES[letterOf(note)]! + ALTERS[note.slice(1)]! + 12) % 12;
}

/** A name with ASCII accidentals. As long as before: a double sharp is two UTF-16 units, as "##" is. */
const asciiAccidentals = (name: string): string => name.replace(/♯/g, "#").replace(/♭/g, "b").replace(/𝄪/gu, "##").replace(/𝄫/gu, "bb");

/** The signs charts write instead of letters, as the grammar below has them: "^", a chart's △ typed on a keyboard, is a major seventh. */
const SIGNS: readonly (readonly [RegExp, string])[] = [
  [/[△∆Δ]/g, "^"],
  [/[°º˚]/g, "dim"],
  [/[−–]/g, "-"],
  // A capital M is major, but where it begins "Maj" or "Min" or ends "DIM"; "Madd9" is major with an added ninth.
  [/(?<!DI)M(?!(?:[aA](?![dD][dD])|[iI]))/g, "maj"],
];

/** A suffix with ASCII accidentals as the grammar has it: in small letters, no space after a comma. */
const inGrammar = (suffix: string): string => SIGNS.reduce((text, [sign, letters]) => text.replace(sign, letters), suffix).toLowerCase().replace(/,\s+/g, ",");

/** Semitones over the root of a degree without an accidental, as chords have it: the seventh is minor. */
const DEGREES: Readonly<Record<string, number>> = { 2: 2, 4: 5, 5: 7, 6: 9, 9: 2, 11: 5, 13: 9 };
/** The degrees a chord name raises or lowers. */
const ALTERED = new Set(["b2", "#4", "b5", "#5", "b6", "b9", "#9", "#11", "b13"]);

/** The tones of a chord while its suffix is read, in semitones over the root. */
interface Tones {
  third: 3 | 4 | undefined;
  /** Several once both a flat and a sharp fifth are written. */
  fifths: Set<number>;
  seventh: number | undefined;
  added: Set<number>;
  /** What is there only because a higher tone is stacked on it. */
  under: Set<number>;
}

/** A triad as the suffix begins: its third and fifth, and the seventh a figure after it means. */
interface Quality {
  pattern: RegExp;
  third: 3 | 4;
  fifth: 6 | 7 | 8;
  seventh: number;
  /** It is a seventh chord without a figure too. */
  always?: true;
}
const QUALITIES: readonly Quality[] = [
  { pattern: /^(?:dim|o(?=\d))/, third: 3, fifth: 6, seventh: 9 },
  { pattern: /^ø/, third: 3, fifth: 6, seventh: 10, always: true },
  { pattern: /^(?:aug|\+)(?:5(?!\d))?/, third: 4, fifth: 8, seventh: 10 },
  { pattern: /^maj?(?!dd)/, third: 4, fifth: 7, seventh: 11 },
  // "C-5" is a flat fifth, "C-7" a minor seventh chord.
  { pattern: /^(?:min?|m|-(?!5))/, third: 3, fifth: 7, seventh: 10 },
];
const MAJOR: Quality = { pattern: /^/, third: 4, fifth: 7, seventh: 10 };

/** The figure of a chord: a sixth or a seventh, and what is stacked on it. A major seventh says so itself, unless the quality does. */
const FIGURE = /^(?:(?<sixth>6(?<ninth>\/?9)?)|(?<major>\/?\(?maj?|\^)(?<over>7|9|11|13)?(?<close>\))?|(?<plain>7|9|11|13)(?<after>maj)?)(?!\d)/;
/** The figures that are no seventh: a power chord, and what charts write for "add9" and "sus4". */
const BARE = /^(?<bare>[245])(?!\d)/;
/** What may follow the figure, one after the other. A degree without an accidental is added only where something parts it from what is before: "7(13)", "m7/11", "add9". */
const MODIFIER = /^(?:(?<sus>sus(?:24|2sus4|2|4)?)|(?<alt>alt)|(?<aug>aug5?|\+(?!\d))|(?:no|omit)(?<without>[35])|(?<add>add)?(?<accidental>[b#+-])?(?<degree>13|11|9|6|5|4|2)(?!\d))/;

/**
 * The tones a suffix says, in semitones over the root; undefined unless every character of it is
 * understood: a word that only begins like a chord ("Bass", "Coda") is none.
 */
function tonesOf(suffix: string): Tones | undefined {
  let rest = inGrammar(suffix);
  const quality = QUALITIES.find(({ pattern }) => pattern.test(rest)) ?? MAJOR;
  rest = rest.replace(quality.pattern, "");
  const tones: Tones = { third: quality.third, fifths: new Set([quality.fifth]), seventh: quality.always && quality.seventh, added: new Set(), under: new Set() };
  const bare = quality === MAJOR ? BARE.exec(rest)?.groups?.bare : undefined;
  if (bare !== undefined) {
    if (bare !== "2") tones.third = undefined;
    if (bare !== "5") tones.added.add(DEGREES[bare]!);
    return modified(tones, rest.slice(1));
  }
  const figure = FIGURE.exec(rest);
  if (figure === null) return modified(tones, rest);
  const { sixth, ninth, major, over, close, plain, after } = figure.groups!;
  // "(maj7)" closes what it opens; a bare "maj" is a triad, a bare △ a major seventh.
  if ((major?.includes("(") ?? false) !== (close !== undefined) || (major !== undefined && major !== "^" && over === undefined)) return undefined;
  if (sixth) tones.added.add(9);
  else tones.seventh = major !== undefined || after !== undefined ? 11 : quality.seventh;
  if (ninth) tones.added.add(2);
  if (!sixth) stack(tones, Number(over ?? plain ?? 7));
  return modified(tones, rest.slice(figure[0].length));
}

/** Add the ninth, eleventh or thirteenth of a figure and what comes under it. A thirteenth has no eleventh, which nobody plays there. */
function stack(tones: Tones, figure: number): void {
  if (figure >= 9) tones.added.add(2);
  if (figure === 11) tones.added.add(5);
  if (figure === 13) tones.added.add(9);
  if (figure > 9) tones.under.add(2);
  // Over a major third the eleventh is what is played, not the third.
  if (figure === 11 && tones.third === 4) tones.under.add(4);
}

/** The tones once what follows the figure has changed them; undefined when some of it is not understood. */
function modified(tones: Tones, suffix: string): Tones | undefined {
  let rest = suffix;
  let open = false;
  /** Whether something parts what comes next from what is before it. */
  let apart = false;
  while (rest !== "") {
    const [mark] = rest;
    if (mark === "(" || mark === ")") {
      if (open === (mark === "(") || (mark === ")" && apart)) return undefined;
      open = mark === "(";
      apart = open;
      rest = rest.slice(1);
      continue;
    }
    if (mark === "/" || mark === ",") {
      if (apart) return undefined;
      apart = true;
      rest = rest.slice(1);
      continue;
    }
    const match = MODIFIER.exec(rest);
    if (match === null || !modify(tones, match.groups!, apart)) return undefined;
    apart = false;
    rest = rest.slice(match[0].length);
  }
  return open || apart ? undefined : tones;
}

/** Change the tones as one modifier says; false for one no chord has. */
function modify(tones: Tones, { sus, alt, aug, without, add, accidental, degree }: Partial<Record<string, string>>, apart: boolean): boolean {
  if (sus !== undefined) {
    tones.third = undefined;
    if (sus.includes("2")) tones.added.add(2);
    if (sus !== "sus2") tones.added.add(5);
    return true;
  }
  if (alt !== undefined) {
    // Any fifth and ninth but the natural ones; these are the ones a guitar plays.
    tones.seventh = 10;
    tones.fifths = new Set([8]);
    tones.added.add(3);
    return true;
  }
  if (aug !== undefined) {
    tones.fifths = new Set([8]);
    return true;
  }
  if (without !== undefined) {
    if (without === "3") tones.third = undefined;
    else tones.fifths.clear();
    return true;
  }
  const sharpOrFlat = accidental === "+" ? "#" : accidental === "-" ? "b" : (accidental ?? "");
  const semitones = DEGREES[degree!]! + ALTERS[sharpOrFlat]!;
  if (sharpOrFlat === "") {
    if ((add === undefined && !apart) || degree === "5") return false;
    tones.added.add(semitones);
    return true;
  }
  if (!ALTERED.has(sharpOrFlat + degree!)) return false;
  if (degree === "5") {
    tones.fifths.delete(7);
    tones.fifths.add(semitones);
    return true;
  }
  // An altered ninth or thirteenth takes the place of the natural one.
  if (degree === "9") tones.added.delete(2);
  if (degree === "13") tones.added.delete(9);
  tones.added.add(semitones);
  return true;
}

const BASS = /\/([A-G](?:##|bb|#|b)?)$/;

/**
 * What a chord name says; null when any of it is not understood. The accidental of the root is one
 * sharp or flat where the rest can be read so ("Abb5" is A♭ with a flat fifth), else a double one.
 */
export function parseChordName(name: string): ParsedChord | null {
  const ascii = asciiAccidentals(name);
  const bass = BASS.exec(ascii)?.[1];
  const body = bass === undefined ? ascii : ascii.slice(0, -bass.length - 1);
  for (const pattern of [/^[A-G][#b]?/, /^[A-G](?:##|bb)/]) {
    const root = pattern.exec(body)?.[0];
    const tones = root === undefined ? undefined : tonesOf(body.slice(root.length));
    if (root === undefined || tones === undefined) continue;
    const suffix = name.slice(root.length, body.length);
    const from = classOf(root);
    const semitones = [...new Set([...(tones.third === undefined ? [] : [tones.third]), ...tones.fifths, ...(tones.seventh === undefined ? [] : [tones.seventh]), ...tones.added])].sort((a, b) => a - b);
    const all = [0, ...semitones];
    const optional = semitones.filter((tone) => (tone === 7 && all.length > 3) || tones.under.has(tone));
    const absolute = (tone: number) => (from + tone) % 12;
    return { root, suffix, ...(bass !== undefined && classOf(bass) !== from && { bass }), classes: all.map(absolute), optional: optional.map(absolute) };
  }
  return null;
}

/**
 * A chord name as it is written in the score: without the space around it, and when it is
 * understood, though typed in small letters ("am7", "c/g"), with its root and bass in capitals and
 * ASCII accidentals ("♭" is "b"). One that is not understood stays as typed.
 */
export function normalChordName(typed: string): string {
  const trimmed = typed.trim();
  const name = asciiAccidentals(trimmed)
    .replace(/^[a-g]/, (letter) => letter.toUpperCase())
    .replace(/\/[a-g](?=(?:##|bb|#|b)?$)/, (letter) => letter.toUpperCase());
  return parseChordName(name) === null ? trimmed : name;
}

/**
 * How the root of a chord moved a semitone is spelled: a white key natural; a black key as the key
 * in force has it (`defaultSpelling`), in C major sharp going up and flat going down. But E♭ and B♭,
 * not D♯ and A♯, unless the key has those: nobody writes a D♯ chord in G major.
 */
function rootSpelling(pitchClass: number, by: 1 | -1, keySig: KeySignature): string {
  const spelled = keySig.fifths === 0 ? semitoneSpelling(pitchClass, by) : defaultSpelling(pitchClass, keySig);
  if (spelled === "D#" && keySig.fifths < 4) return "Eb";
  if (spelled === "A#" && keySig.fifths < 5) return "Bb";
  return spelled;
}

/** The letters from the root up to a bass so many semitones over it: a third is two of them, whether major or minor. */
const LETTERS_UP = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6] as const;

/** How a bass is spelled: a white key natural, a black key as the interval it is over the root ("B/D#", "Bbm/Db"), else as a root is. */
function bassSpelling(pitchClass: number, root: string, by: 1 | -1, keySig: KeySignature): string {
  const natural = LETTER_CLASSES.indexOf(pitchClass as 0);
  if (natural >= 0) return NOTE_LETTERS[natural]!;
  const letter = NOTE_LETTERS[(letterOf(root) + LETTERS_UP[(pitchClass - classOf(root) + 12) % 12]!) % 7]!;
  return [`${letter}#`, `${letter}b`].find((spelled) => classOf(spelled) === pitchClass) ?? rootSpelling(pitchClass, by, keySig);
}

/**
 * The name of a chord moved a semitone up (1) or down (−1) in a key: its root and its bass move, what
 * is between them stays as written. Null when the name is not understood, or would be longer than a
 * name may be.
 */
export function transposedChordName(name: string, by: 1 | -1, keySig: KeySignature): string | null {
  const parsed = parseChordName(name);
  if (parsed === null) return null;
  const moved = (note: string) => (classOf(note) + by + 12) % 12;
  const root = rootSpelling(moved(parsed.root), by, keySig);
  const bass = parsed.bass === undefined ? "" : `/${bassSpelling(moved(parsed.bass), root, by, keySig)}`;
  // The flat fifth of "Abb5" would be read as the flat of a root without one: "G(b5)".
  const suffix = root.length === 1 ? parsed.suffix.replace(/^[#b♯♭]\d+/, "($&)") : parsed.suffix;
  const transposed = root + suffix + bass;
  return transposed.length > MAX_CHORD_NAME ? null : transposed;
}
