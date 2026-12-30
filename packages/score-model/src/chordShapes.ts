// How chords are held on a neck (docs/spec/schema.md, 6.1): the diagrams a chord symbol can have,
// the ways to hold a named chord on any tuning, and a chord moved or renamed with its diagram. Pure
// functions.
import { normalChordName, parseChordName, transposedChordName } from "./chordNames";
import { STANDARD_GUITAR } from "./parts";
import { type ChordDiagramJSON, chordDiagramSchema, type ChordSymbolJSON, DIAGRAM_FRETS, type KeySignature, MAX_FRET, type PartJSON, STRING_COUNTS } from "./schema";

/** What says which diagrams a part shows. */
type Tuned = { kind: PartJSON["kind"]; tuning: readonly number[] };

/** The tuning the chord diagrams of a part are for, the highest string first: its own when fretted, a guitar's on a staff, which has no strings; drums have none. */
export function chordTuning({ kind, tuning }: Tuned): readonly number[] {
  return kind === "pitched" ? STANDARD_GUITAR : tuning;
}

const fits = ({ frets }: ChordDiagramJSON, tuning: readonly number[]): boolean => frets.length === tuning.length;

/** The diagram of a chord symbol as a part shows it; none when it is for another number of strings, as one pasted from another part can be. */
export function diagramFor({ diagram }: ChordSymbolJSON, part: Tuned): ChordDiagramJSON | undefined {
  return diagram && fits(diagram, chordTuning(part)) ? diagram : undefined;
}

/**
 * A diagram of these frets, the highest string first, as it is stored: its barres in order, without
 * those that hold fewer than two strings; from the first fret given, or the lowest that shows every
 * fret when that one does not. Null when no diagram shows them all, or no string is played.
 */
export function chordDiagram(frets: readonly number[], { firstFret, barres = [] }: { firstFret?: number | undefined; barres?: readonly number[] | undefined } = {}): ChordDiagramJSON | null {
  const showsAllFrom = (first: number) => Number.isInteger(first) && first >= 1 && first <= MAX_FRET && frets.every((fret) => fret <= 0 || (fret >= first && fret < first + DIAGRAM_FRETS));
  const held = [...new Set(barres)].filter((barre) => barre > 0 && frets.filter((fret) => fret === barre).length >= 2).sort((a, b) => a - b);
  const diagram = {
    frets: [...frets],
    firstFret: firstFret !== undefined && showsAllFrom(firstFret) ? firstFret : Math.max(1, Math.max(...frets) - DIAGRAM_FRETS + 1),
    ...(held.length > 0 && { barres: held }),
  };
  return chordDiagramSchema.safeParse(diagram).data ?? null;
}

/** The first fret written beside a diagram: the nut while every fret is near it, else the lowest fret held. */
function usualFirstFret(frets: readonly number[]): number {
  return Math.max(...frets) <= DIAGRAM_FRETS ? 1 : Math.min(...frets.filter((fret) => fret > 0));
}

/** The highest fret a voicing starts at: from the twelfth on the same ones come again. */
const HIGHEST_POSITION = 12;
/** How many frets a hand spans, open strings apart. */
const SPAN = 4;
const FINGERS = 4;
/** How many voicings that start at one fret are given: more of them differ in a finger. */
const MOST_AT_A_FRET = 3;

/** What a voicing is to hold, in pitch classes. */
interface Wanted {
  root: number;
  /** The lowest note: the root, unless the name says another. */
  bass: number;
  tones: ReadonlySet<number>;
  /** Those of `tones` that may be left out. */
  optional: ReadonlySet<number>;
}

/** A way to hold a chord. Its frets are the lowest string first here, as players write them: x32010. */
interface Voicing {
  frets: readonly number[];
  barres: readonly number[];
  /** The lowest fret held; 0 when every string is open. */
  position: number;
  cost: number;
}

/**
 * The ways to hold a chord on a tuning (the highest string first) a player would think of, the most
 * usual first; none for a name that is not understood, or a chord with more tones than the strings
 * can play. The bass is the lowest note, and every tone is there but those `parseChordName` says may
 * be left out; within four frets, open strings apart, with four fingers, a barre being one.
 */
export function chordShapes(name: string, tuning: readonly number[], limit = 12): ChordDiagramJSON[] {
  const parsed = parseChordName(name);
  if (parsed === null || tuning.length < STRING_COUNTS.min || tuning.length > STRING_COUNTS.max) return [];
  const root = parsed.classes[0]!;
  const bass = parsed.bass === undefined ? root : parseChordName(parsed.bass)!.classes[0]!;
  const wanted: Wanted = { root, bass, tones: new Set([...parsed.classes, bass]), optional: new Set(parsed.optional.filter((tone) => tone !== bass)) };
  const strings = [...tuning].reverse();
  const voicings = Array.from({ length: HIGHEST_POSITION }, (_, index) => voicingsAt(index + 1, strings, wanted)).flat();
  return distinct(voicings.sort((a, b) => a.cost - b.cost), limit).flatMap(({ frets, barres }) => {
    const highestFirst = [...frets].reverse();
    return chordDiagram(highestFirst, { firstFret: usualFirstFret(highestFirst), barres }) ?? [];
  });
}

/** The first of the voicings, but what is a better one with fewer strings, and only a few at one fret. */
function distinct(voicings: readonly Voicing[], limit: number): Voicing[] {
  const kept: Voicing[] = [];
  for (const voicing of voicings) {
    if (kept.length >= limit) break;
    const isPartOf = (better: Voicing) => voicing.frets.every((fret, string) => fret < 0 || fret === better.frets[string]);
    if (kept.filter(({ position }) => position === voicing.position).length < MOST_AT_A_FRET && !kept.some(isPartOf)) kept.push(voicing);
  }
  return kept;
}

/** Every voicing whose lowest fret held is `position`; at the first, the one with every string open too. */
function voicingsAt(position: number, strings: readonly number[], wanted: Wanted): Voicing[] {
  const found: Voicing[] = [];
  const reach = [0, ...Array.from({ length: SPAN }, (_, index) => position + index)];
  // On a neck strung out of order, as a ukulele, the lowest note may be on any string (`voicingOf`).
  const ascends = strings.every((open, string) => string === 0 || open >= strings[string - 1]!);
  const choices = strings.map((open) => reach.filter((fret) => wanted.tones.has((open + fret) % 12)));
  const frets: number[] = [];
  /** Go on to the next string: `lowest` is the first one played (−1 before it), `at` how many are held at the position, `over` over it. */
  const next = (lowest: number, at: number, over: number): void => {
    const string = frets.length;
    if (string === strings.length) {
      const voicing = lowest < 0 || (at === 0 && (position > 1 || over > 0)) ? undefined : voicingOf(frets, position, strings, wanted);
      if (voicing !== undefined) found.push(voicing);
      return;
    }
    frets.push(-1);
    next(lowest, at, over);
    frets.pop();
    // Of the strings between two played, only the one right over the bass may be muted: the finger on the bass touches it.
    if (lowest >= 0 && frets[string - 1] === -1 && string !== lowest + 2) return;
    for (const fret of choices[string]!) {
      if (ascends && lowest < 0 && (strings[string]! + fret) % 12 !== wanted.bass) continue;
      if (fret > position && over === FINGERS) continue;
      frets.push(fret);
      next(lowest < 0 ? string : lowest, at + (fret === position ? 1 : 0), over + (fret > position ? 1 : 0));
      frets.pop();
    }
  };
  next(-1, 0, 0);
  return found;
}

/**
 * The shapes every player knows, from the bass up, "x" a muted string. Those a barre or the lowest
 * finger moves along the neck count from the fret of it, which at the nut is the open strings.
 */
const MOVABLE = new Set([
  // The barre chords with their root on the sixth string, the fifth and the fourth.
  ...["022100", "022000", "020100", "020000", "021100", "022200", "020200"],
  ...["02220", "02210", "02020", "02010", "02120", "02230", "02200", "02030"],
  ...["0232", "0231", "0212", "0211", "0222", "0233"],
  // Those with the string over the bass muted, and those of a ninth, a sixth, or a flat fifth on the fifth string.
  ...["0x010x", "0x000x", "0x110x", "1x110x", "1x010x", "1x021x", "1x011x", "0x012x"],
  ...["10111", "10113", "10011", "1012x", "1010x", "1021x", "20222", "0101x", "1202x", "0121x"],
]);
const AT_THE_NUT = new Set(["32010", "32310", "32000", "32030", "33011", "21202", "3210", "0230", "320003", "320001", "320002", "332010", "302210", "200232", "54230"]);

/** What a voicing of these frets is held with and how usual it is; undefined when it lacks a tone, a note lies under its bass, or a hand has not the fingers for it. */
function voicingOf(frets: readonly number[], position: number, strings: readonly number[], { root, bass, tones, optional }: Wanted): Voicing | undefined {
  const played = frets.flatMap((fret, string) => (fret < 0 ? [] : [{ fret, string, pitch: strings[string]! + fret }]));
  // An open string sounds under the bass held up the neck on the string below it.
  if (Math.min(...played.map(({ pitch }) => pitch)) % 12 !== bass) return undefined;
  const classes = new Set(played.map(({ pitch }) => pitch % 12));
  const missing = [...tones].filter((tone) => !classes.has(tone));
  if (missing.some((tone) => !optional.has(tone))) return undefined;
  const hand = fingersOn(frets, position);
  if (hand === undefined) return undefined;

  const [lowest, second] = [played[0]!, played[1]];
  const highest = played.at(-1)!;
  const held = played.filter(({ fret }) => fret > 0);
  const open = played.length - held.length;
  const at = held.length === 0 ? 0 : position;
  const mutedBelow = lowest.string;
  const mutedAbove = strings.length - 1 - highest.string;
  const mutedWithin = strings.length - mutedBelow - mutedAbove - played.length;
  const written = (from: number) => frets.slice(mutedBelow).map((fret) => (fret < 0 ? "x" : fret - from)).join("");
  const isKnown = open === 0 ? MOVABLE.has(written(position)) : at <= 2 && (MOVABLE.has(written(0)) || AT_THE_NUT.has(written(0)));
  const lowestOf = (tone: number) => played.find(({ pitch }) => pitch % 12 === tone % 12)?.pitch ?? 0;

  // What a player would rather not have, each weighed against a finger more (0.8); found by looking at what comes first (tests/chordShapes.test.ts).
  let cost = 0.7 * at + 0.8 * hand.fingers + 1.5 * hand.barres.length + (Math.max(0, ...held.map(({ fret }) => fret)) - at) + missing.length;
  cost += 4 * mutedWithin;
  // A power chord is two or three strings, low on the neck; any other chord is as many as it can be.
  cost += tones.size === 2 ? 1.25 * mutedBelow + Math.abs(played.length - 3) : 0.4 * mutedBelow + 2 * mutedAbove + 4 * Math.max(0, 4 - played.length);
  // Open strings ring at the nut, and stand out of a chord held up the neck.
  cost += (at > 4 ? 3 : at > 2 ? 2 : -0.7) * open;
  // Muddy: an open string close over a bass held on the one below it.
  if (lowest.fret > 0 && second?.fret === 0) cost += 2.5;
  // The same note on two strings, or one lower than the string below it.
  cost += 1.5 * played.filter(({ pitch }, index) => index > 0 && played[index - 1]!.pitch >= pitch).length;
  // A sharp ninth sounds as one over the major third, as a wrong third under it.
  if (tones.has((root + 3) % 12) && tones.has((root + 4) % 12) && lowestOf(root + 3) < lowestOf(root + 4)) cost += 6;
  if (isKnown) cost -= 5;
  return { frets: [...frets], barres: hand.barres, position: at, cost };
}

/**
 * The fingers a hand holds these frets with, and the frets one of them lies over; undefined when it
 * takes more than four. The first finger lies over the lowest fret where strings beside one another
 * are held there, or where there are not fingers enough; if there are still not, another lies over
 * the highest strings.
 */
function fingersOn(frets: readonly number[], position: number): { fingers: number; barres: number[] } | undefined {
  const atPosition = frets.flatMap((fret, string) => (fret === position ? [string] : []));
  const under = frets.slice(atPosition[0], (atPosition.at(-1) ?? -1) + 1);
  const barres: number[] = [];
  let fingers = frets.filter((fret) => fret > 0).length;
  const isRow = fingers > atPosition.length && under.every((fret) => fret === position);
  if (atPosition.length > 1 && !under.includes(0) && (fingers > FINGERS || isRow)) {
    barres.push(position);
    fingers -= atPosition.length - 1;
  }
  const fromHighest = [...frets].reverse();
  const highest = fromHighest.slice(fromHighest.findIndex((fret) => fret >= 0));
  const fret = highest[0]!;
  const alongside = highest.findIndex((each) => each !== fret);
  if (fingers > FINGERS && fret > position && alongside > 1) {
    barres.push(fret);
    fingers -= alongside - 1;
  }
  return fingers > FINGERS ? undefined : { fingers, barres };
}

/** A diagram a fret up (1) or down (−1), to where a hand slides it: undefined with an open string, which stays where it is, or past an end of the neck. */
function slid({ frets, firstFret, barres }: ChordDiagramJSON, by: 1 | -1): ChordDiagramJSON | undefined {
  if (frets.includes(0)) return undefined;
  const moved = frets.map((fret) => (fret < 0 ? fret : fret + by));
  return chordDiagram(moved, { firstFret: firstFret === 1 ? usualFirstFret(moved) : firstFret + by, barres: barres?.map((barre) => barre + by) }) ?? undefined;
}

/** The most usual way to hold a chord on a tuning, looked for once a name: a command asks for that of every chord selected, and a song has few. */
const mostUsual = new Map<string, ChordDiagramJSON | undefined>();
/** How many are kept before starting anew. */
const MOST_KEPT = 500;

/** The first of `chordShapes`, one of its own for each who asks; undefined when there is none. */
export function usualShape(name: string, tuning: readonly number[]): ChordDiagramJSON | undefined {
  const key = `${tuning.join(" ")}\n${name}`;
  if (!mostUsual.has(key)) {
    if (mostUsual.size >= MOST_KEPT) mostUsual.clear();
    mostUsual.set(key, chordShapes(name, tuning, 1)[0]);
  }
  const shape = mostUsual.get(key);
  return (shape && chordDiagram(shape.frets, shape)) ?? undefined;
}

const symbolOf = (name: string, diagram: ChordDiagramJSON | undefined): ChordSymbolJSON => ({ name, ...(diagram && { diagram }) });

/**
 * A chord moved a semitone up (1) or down (−1) in a key (`transposedChordName`), itself when its name
 * is not understood. Its diagram slides with it; one that cannot, held with open strings, becomes the
 * most usual one of the new name on `tuning` (`chordTuning`) when it was one for that tuning, else
 * none: a diagram never shows another chord than the name.
 */
export function movedChord(chord: ChordSymbolJSON, by: 1 | -1, keySig: KeySignature, tuning: readonly number[]): ChordSymbolJSON {
  const name = transposedChordName(chord.name, by, keySig);
  if (name === null) return chord;
  return symbolOf(name, chord.diagram && (slid(chord.diagram, by) ?? (fits(chord.diagram, tuning) ? usualShape(name, tuning) : undefined)));
}

/**
 * The chord a name typed on a beat gives (`normalChordName`), in the place of the one there: null
 * for none, an empty name. The same name keeps its diagram, one stored as nobody types it ("B♭") too; another takes the most usual one of its
 * own where one was shown.
 */
export function renamedChord(chord: ChordSymbolJSON | undefined, typed: string, tuning: readonly number[]): ChordSymbolJSON | null {
  const name = normalChordName(typed);
  if (name === "") return null;
  if (name === chord?.name) return chord;
  if (chord !== undefined && name === normalChordName(chord.name)) return symbolOf(name, chord.diagram);
  return symbolOf(name, chord?.diagram && fits(chord.diagram, tuning) ? usualShape(name, tuning) : undefined);
}
