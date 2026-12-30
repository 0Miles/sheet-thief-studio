// The words of a MusicXML file: its chord symbols and its lyrics (docs/spec/import-export.md, 2.2).
// alphaTab 1.9 puts a chord symbol on the next beat it makes, of whatever voice, bar or part, loses the
// second of two, and leaves out most of what a name says; and it reads a verse by when it first comes,
// and past what says that a word goes on. So the chord symbols are read here, with their places, and
// taken out of the text, and the lyrics are written in it the way alphaTab reads them right.
import { LYRIC_FIELDS, NOTE_LETTERS, type NoteLetter, parseChordName, UNITS } from "@studio/score-model";

import { type FileChord, usualChordName } from "./fileChords";

/** A chord symbol of the file, and where it stands. */
export interface PlacedChord extends FileChord {
  /** The index of the part, in the order the file lists them, and that of the bar. */
  part: number;
  bar: number;
  staff: number;
  /** From the start of the bar, in units; not on a beat's to the unit, as the file rounds. */
  at: number;
}

export interface Words {
  /** The text without its chord symbols, its lyrics a line for each verse. */
  text: string;
  chords: PlacedChord[];
}

/** An element, with what is in it. */
interface Element {
  name: string;
  attributes: string;
  children: Element[];
  text: string;
  /** Where it starts in the file, and where it ends. */
  start: number;
  end: number;
}

/** The start of a comment, that of text as it is, and the tags, a ">" in the value of an attribute being no end of one. */
const TOKENS = /<!--|<!\[CDATA\[|<(\/?)([\w.:-]+)(?=[\s/>])((?:"[^"<]*"|'[^'<]*'|[^<>"'])*?)(\/?)>/g;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decoded(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, decimal?: string, name?: string) => {
    if (name !== undefined) return ENTITIES[name] ?? all;
    const code = hex === undefined ? Number.parseInt(decimal!, 10) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

const encoded = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function attributeOf({ attributes }: { attributes: string }, name: string): string | undefined {
  const [, , value] = new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "s").exec(attributes) ?? [];
  return value === undefined ? undefined : decoded(value);
}

const childOf = (element: Element | undefined, name: string) => element?.children.find((child) => child.name === name);
const textOf = (element: Element | undefined, name: string) => childOf(element, name)?.text.trim() ?? "";
const numberOf = (element: Element | undefined, name: string) => Number.parseFloat(textOf(element, name)) || 0;

const signsOf = (alter: number) => (alter < 0 ? "b" : "#").repeat(Math.min(2, Math.abs(Math.round(alter))));

/** How far the notes of a staff sound from where they are written, its octaves left out: in letters, and in semitones. */
interface Transposition {
  letters: number;
  semitones: number;
}

const LETTER_CLASSES = [0, 2, 4, 5, 7, 9, 11];
/** The letters an interval of so many semitones goes over when the file does not say. */
const LETTERS_IN = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
const within = (value: number, size: number) => ((value % size) + size) % size;

/** What a `<transpose>` says; undefined for one by octaves only, which changes no chord. */
function transpositionIn(transpose: Element): Transposition | undefined {
  const semitones = Math.round(numberOf(transpose, "chromatic"));
  if (within(semitones, 12) === 0) return undefined;
  const letters = childOf(transpose, "diatonic") ? Math.round(numberOf(transpose, "diatonic")) : Math.sign(semitones) * LETTERS_IN[Math.abs(semitones) % 12]!;
  return { letters, semitones };
}

/**
 * The root or the bass of a chord symbol as it sounds: alphaTab moves the notes of an instrument that
 * transposes, not its chord symbols. Spelled the interval away from the one written ("D" is "C" in B
 * flat), a white key as itself.
 */
function noteIn(element: Element, name: "root" | "bass", transposition: Transposition | undefined): string {
  const step = textOf(element, `${name}-step`);
  const alter = Math.round(numberOf(element, `${name}-alter`));
  const written = NOTE_LETTERS.indexOf(step as NoteLetter);
  if (transposition === undefined || written < 0) return step + signsOf(alter);
  const tone = within(LETTER_CLASSES[written]! + alter + transposition.semitones, 12);
  const natural = LETTER_CLASSES.indexOf(tone);
  if (natural >= 0) return NOTE_LETTERS[natural]!;
  const letter = within(written + transposition.letters, 7);
  const isFlat = within(tone - LETTER_CLASSES[letter]!, 12) > 6;
  return isFlat ? `${NOTE_LETTERS[LETTER_CLASSES.indexOf(tone + 1)]}b` : `${NOTE_LETTERS[LETTER_CLASSES.indexOf(tone - 1)]}#`;
}

/** What the kinds of chord of MusicXML are called after the root. */
const KINDS: Record<string, string> = {
  major: "",
  minor: "m",
  augmented: "aug",
  diminished: "dim",
  dominant: "7",
  "major-seventh": "maj7",
  "minor-seventh": "m7",
  "diminished-seventh": "dim7",
  "augmented-seventh": "aug7",
  "half-diminished": "m7b5",
  "major-minor": "m(maj7)",
  "major-sixth": "6",
  "minor-sixth": "m6",
  "dominant-ninth": "9",
  "major-ninth": "maj9",
  "minor-ninth": "m9",
  "dominant-11th": "11",
  "major-11th": "maj11",
  "minor-11th": "m11",
  "dominant-13th": "13",
  "major-13th": "maj13",
  "minor-13th": "m13",
  "suspended-second": "sus2",
  "suspended-fourth": "sus4",
  power: "5",
};

const TRIAD = /^(?:m|aug|dim|sus[24]|5)?$/;

/** What stands for the symbol a kind of chord is written with where the file says so (`use-symbols`): △, -, +, °, ø. Its text is what comes after. */
const SYMBOLS: readonly (readonly [RegExp, string])[] = [
  [/^major-minor$|^minor/, "m"],
  [/^major/, "maj"],
  [/^augmented/, "aug"],
  [/^diminished/, "dim"],
  [/^half-diminished$/, "ø"],
];

/** A degree a chord symbol adds, alters or leaves out. */
interface Degree {
  value: number;
  signs: string;
  type: string;
}

/** The figures a seventh added to a suspended chord makes with what is stacked on it, the highest first. */
const FIGURES = [13, 11, 9, 7];

/** A suspended chord with a seventh and what is stacked on it, which files write as degrees added, as the chord it is: "7sus4". */
function suspended(suffix: string, degrees: readonly Degree[]): { suffix: string; degrees: readonly Degree[] } {
  const isAdded = ({ type, signs }: Degree) => type === "add" && signs === "";
  // A seventh added is a minor one unless it is raised.
  const seventh = degrees.find(({ value, type, signs }) => value === 7 && type === "add" && signs !== "b");
  if (!suffix.startsWith("sus") || seventh === undefined) return { suffix, degrees };
  const isStacked = (degree: Degree) => degree === seventh || (isAdded(degree) && FIGURES.includes(degree.value));
  const figure = Math.max(...degrees.filter(isStacked).map(({ value }) => value));
  return { suffix: `${seventh.signs === "#" ? "maj" : ""}${figure}${suffix}`, degrees: degrees.filter((degree) => !isStacked(degree)) };
}

/** What the degrees of a chord symbol add to a name that ends in `suffix`: after it when there is one and it reads well there, else in brackets. */
function degreesOf(degrees: readonly Degree[], suffix: string): string {
  const written = degrees.map(({ value, signs, type }) => {
    if (type === "subtract") return `no${value}`;
    // A tone added to a triad is written so, one on a seventh chord as a number of its own.
    return type === "add" && signs === "" && TRIAD.test(suffix) ? `add${value}` : `${signs}${value}`;
  });
  if (written.length === 0) return "";
  const [{ value, signs }] = degrees as [Degree];
  const standsAlone = written.length === 1 && (/^[an]/.test(written[0]!) || (value === 5 && signs !== "" && /\d$/.test(suffix)));
  return standsAlone ? written[0]! : `(${written.join(",")})`;
}

/** The tones of a name; undefined for one the score does not understand. */
const tonesOf = (name: string) => parseChordName(usualChordName(name))?.classes.join();

/** The name of a chord symbol as it sounds, from what `<harmony>` says of its first chord; empty for one the score has no name for (a degree of a key with none written). */
function nameOf(harmony: readonly Element[], transposition: Transposition | undefined): string {
  const of = (name: string) => harmony.find((element) => element.name === name);
  const [rootIn, bassIn, kind] = [of("root"), of("bass"), of("kind")];
  const rootStep = childOf(rootIn, "root-step");
  // A program hides the letter of a root it has to write under a text of its own.
  const isHidden = rootStep !== undefined && attributeOf(rootStep, "text") === "";
  const root = rootIn === undefined || rootStep === undefined || isHidden ? "" : noteIn(rootIn, "root", transposition);
  const told = kind?.text.trim() ?? "";
  const text = kind && attributeOf(kind, "text")?.trim();
  const symbol = kind && attributeOf(kind, "use-symbols") === "yes" ? (SYMBOLS.find(([kinds]) => kinds.test(told))?.[1] ?? "") : "";
  if (told === "none") return text || "N.C.";
  if (root === "") return text ?? "";
  const degrees = harmony.filter(({ name }) => name === "degree").map((degree) => ({ value: numberOf(degree, "degree-value"), signs: signsOf(numberOf(degree, "degree-alter")), type: textOf(degree, "degree-type") }));
  let suffix = KINDS[told];
  if (suffix === undefined) suffix = text || (told === "other" || told === "" ? "" : ` ${told}`);
  // Programs with few kinds, or that write no degrees, say the rest in the text only.
  else if (text && degrees.length === 0 && (tonesOf(root + symbol + text) ?? tonesOf(root + suffix)) !== tonesOf(root + suffix)) suffix = symbol + text;
  const named = suspended(suffix, degrees);
  const bass = bassIn ? noteIn(bassIn, "bass", transposition) : "";
  return `${root}${named.suffix}${degreesOf(named.degrees, named.suffix)}${bass === "" || bass === root ? "" : `/${bass}`}`;
}

/** More strings than any part has: a frame of more is not listed whole. */
const MAX_FRAME_STRINGS = 64;

/** How a chord is held, from its `<frame>`: a string that names no note is not played. */
function framedIn(frame: Element | undefined): Pick<FileChord, "frets" | "firstFret" | "barres"> {
  if (frame === undefined) return {};
  const strings = Math.min(MAX_FRAME_STRINGS, Math.max(1, numberOf(frame, "frame-strings") || 6));
  const frets = Array.from({ length: strings }, () => -1);
  const barres: number[] = [];
  for (const note of frame.children.filter(({ name }) => name === "frame-note")) {
    const [string, fret] = [numberOf(note, "string"), numberOf(note, "fret")];
    if (string >= 1 && string <= strings) frets[string - 1] = fret;
    const barre = childOf(note, "barre");
    if (barre && attributeOf(barre, "type") === "start") barres.push(fret);
  }
  return { frets, firstFret: numberOf(frame, "first-fret") || 1, barres };
}

/** What starts another chord in one `<harmony>`. */
const CHORD_STARTS = ["root", "numeral", "function"];

/** The chords in a `<harmony>`: one with no name for each after the first, which no beat has room for. */
function chordsIn(harmony: Element, transposition: Transposition | undefined): FileChord[] {
  const chords: Element[][] = [];
  for (const element of harmony.children) {
    if (chords.length === 0 || CHORD_STARTS.includes(element.name)) chords.push([]);
    chords.at(-1)!.push(element);
  }
  const [first = []] = chords;
  return [{ name: nameOf(first, transposition), ...framedIn(childOf(harmony, "frame")), transposed: transposition !== undefined }, ...chords.slice(1).map(() => ({ name: "" }))];
}

/** The verses of the score, and one more line for all those over them, which are left out together. */
const MAX_LINES = LYRIC_FIELDS.length + 1;

/** The line of a verse: its number, else, for one that has a name, the first line free when it comes. */
function lineOf(number: string, lines: Map<string, number>): number {
  const known = lines.get(number);
  if (known !== undefined) return known;
  const taken = new Set(lines.values());
  let line = Number(number) - 1;
  if (!/^\d+$/.test(number) || line < 0) for (line = 0; taken.has(line); ) line += 1;
  line = Math.min(line, MAX_LINES - 1);
  lines.set(number, line);
  return line;
}

/** The syllable a `<lyric>` says, with a "-" when its word goes on; empty for one that only holds the last on. */
function syllableIn(lyric: Element): string {
  let text = "";
  let syllabic = "";
  for (const { name, text: own } of lyric.children) {
    if (name === "syllabic") syllabic = own.trim();
    // Two syllables on one note.
    else if (name === "elision") text += own === "" ? "‿" : own;
    else if (name === "text") text += own;
  }
  return text !== "" && (syllabic === "begin" || syllabic === "middle") && !text.endsWith("-") ? `${text}-` : text;
}

/**
 * The lyrics of a note as alphaTab reads them right: every line up to its last, in order, as it
 * numbers them by when they first come; the text of each at once, as it puts a space between two.
 */
function lyricsAs(lyrics: readonly Element[], verses: Map<string, number>): string {
  const lines: string[] = [];
  for (const lyric of lyrics) {
    const line = lineOf(attributeOf(lyric, "number")?.trim() || "1", verses);
    while (lines.length <= line) lines.push("");
    lines[line] = [lines[line], syllableIn(lyric)].filter(Boolean).join(" ");
  }
  return lines.map((text, line) => `<lyric number="${line + 1}">${text === "" ? "" : `<text>${encoded(text)}</text>`}</lyric>`).join("");
}

/** What a part of the file keeps from bar to bar. */
interface PartState {
  index: number;
  /** Of a quarter: what the file tells lengths in. */
  divisions: number;
  /** The lines of its verses by what the file numbers them. */
  verses: Map<string, number>;
  /** How its staves are transposed, from the last `<transpose>` on: by the number of the staff, or `""` for all the others. */
  transposed: Map<string, Transposition | undefined>;
}

/** What of a measure is read, each with all that is in it. */
const READ = ["attributes", "note", "forward", "backup", "harmony"];

/** The words of a file; any other text, and one with none, is given back as it is. */
export function musicXmlWords(text: string): Words {
  const chords: PlacedChord[] = [];
  const root = /<score-(partwise|timewise)[\s>]/.exec(text)?.[1];
  if (root === undefined || !/<(?:harmony|lyric)[\s/>]/.test(text)) return { text, chords };
  const written: string[] = [];
  let copied = 0;
  const replace = ({ start, end }: Element, by: string) => {
    written.push(text.slice(copied, start), by);
    copied = end;
  };

  const parts = new Map<string, PartState>();
  let part: PartState | undefined;
  let bar = -1;
  // Where in the bar the file is, in units.
  let position = 0;
  const ended = (element: Element, state: PartState) => {
    const lasting = (numberOf(element, "duration") * UNITS) / 4 / state.divisions;
    if (element.name === "attributes") {
      state.divisions = numberOf(element, "divisions") || state.divisions;
      for (const transpose of element.children.filter(({ name }) => name === "transpose")) {
        const staff = attributeOf(transpose, "number")?.trim() ?? "";
        if (staff === "") state.transposed.clear();
        state.transposed.set(staff, transpositionIn(transpose));
      }
    } else if (element.name === "forward") position += lasting;
    else if (element.name === "backup") position = Math.max(0, position - lasting);
    else if (element.name === "note") {
      const lyrics = element.children.filter(({ name }) => name === "lyric");
      lyrics.forEach((lyric, index) => replace(lyric, index === 0 ? lyricsAs(lyrics, state.verses) : ""));
      if (!childOf(element, "grace") && !childOf(element, "chord")) position += lasting;
    } else {
      replace(element, "");
      const at = position + (numberOf(element, "offset") * UNITS) / 4 / state.divisions;
      const staff = Math.max(1, numberOf(element, "staff"));
      const { transposed } = state;
      const transposition = transposed.get(transposed.has(String(staff)) ? String(staff) : "");
      for (const chord of chordsIn(element, transposition)) chords.push({ ...chord, part: state.index, bar, staff: staff - 1, at });
    }
  };

  // The elements that are open, from the one of `READ` in; none outside of these.
  const open: Element[] = [];
  const tokens = new RegExp(TOKENS);
  let from = 0;
  for (let token = tokens.exec(text); token !== null; token = tokens.exec(text)) {
    const [tag, closing, name = "", attributes = "", empty] = token;
    const inside = open.at(-1);
    if (inside) inside.text += decoded(text.slice(from, token.index));
    from = tokens.lastIndex;
    if (tag === "<!--" || tag === "<![CDATA[") {
      const mark = tag === "<!--" ? "-->" : "]]>";
      const end = text.indexOf(mark, from);
      if (end < 0) break;
      if (inside && mark === "]]>") inside.text += text.slice(from, end);
      tokens.lastIndex = from = end + mark.length;
      continue;
    }
    if (!closing) {
      const element: Element = { name, attributes, children: [], text: "", start: token.index, end: from };
      if (inside || READ.includes(name)) {
        inside?.children.push(element);
        open.push(element);
      } else if (name === "score-part") {
        parts.set(attributeOf(element, "id") ?? "", { index: parts.size, divisions: 1, verses: new Map(), transposed: new Map() });
      } else if (name === "part") {
        part = parts.get(attributeOf(element, "id") ?? "");
        position = 0;
        if (root === "partwise") bar = -1;
      } else if (name === "measure") {
        bar += 1;
        position = 0;
      }
    }
    if (closing || empty) {
      const element = open.pop();
      if (element) element.end = from;
      if (element && open.length === 0 && part) ended(element, part);
    }
  }
  return { text: written.join("") + text.slice(copied), chords };
}
