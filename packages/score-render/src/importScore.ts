// Import (CONTEXT.md): a Guitar Pro or MusicXML file, read by alphaTab, becomes a new score as plain
// data (docs/spec/import-export.md, section 2). Its own function: the projection stays one way.
// What the score cannot hold is left out and listed in the import report.
import * as alphaTab from "@coderline/alphatab";
import {
  type BarJSON,
  barLength,
  type BeatJSON,
  BEND_SEMITONES,
  type BendType,
  COMMON_TIME,
  DEFAULT_KEY_SIG,
  DEFAULT_TEMPO,
  durationLasting,
  DYNAMICS,
  filledBeats,
  type GraceJSON,
  grouped,
  type GraceType,
  type Harmonic,
  importedScoreSchema,
  jsonBytes,
  type KeySignature,
  KIND_DEFAULTS,
  type Loose,
  isPlain,
  lengthOf,
  MAX_BARS,
  MAX_BEAT_TEXT,
  MAX_CAPO,
  MAX_FRET,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_FILE_BYTES,
  LYRIC_FIELDS,
  MAX_LYRIC,
  MAX_NON_PERCUSSION_PARTS,
  MAX_PART_NAME,
  MAX_PARTS,
  MAX_REPEAT,
  MAX_SECTION_NAME,
  MAX_STAVES,
  MAX_TITLE,
  newId,
  NOTE_LETTERS,
  NOTE_VALUES,
  type NoteJSON,
  type NoteValue,
  type PartJSON,
  type PartKind,
  type Piece,
  positionKey,
  positionOf,
  SCHEMA_VERSION,
  type ScoreJSON,
  type SlideIn,
  type SlideOut,
  splitLength,
  staffAndVoiceOf,
  type Staff,
  STRING_COUNTS,
  takesWords,
  TEMPO_RANGE,
  type TimeSignature,
  timeSigSchema,
  type TupletRatio,
  tupletRatioSchema,
  tupletLengths,
  UNITS,
  voiceKey,
  WHOLE,
} from "@studio/score-model";

import { endsBeam } from "./alphaTabModel";
import { type FileChord, readChord, type Tuned } from "./fileChords";
import { musicXmlWords, type PlacedChord } from "./musicXmlWords";
import { ACCIDENTAL_MODES, ticksInto } from "./projection";

type AtScore = alphaTab.model.Score;
type AtTrack = alphaTab.model.Track;
type AtStaff = alphaTab.model.Staff;
type AtBar = alphaTab.model.Bar;
type AtBeat = alphaTab.model.Beat;
type AtNote = alphaTab.model.Note;

const { model } = alphaTab;

// The largest file read at all (docs/spec/import-export.md, section 2), checked before alphaTab
// reads it: defined in score-model, where the web app's texts read it without loading alphaTab.
export { MAX_IMPORT_FILE_BYTES };

/**
 * What an import leaves out or changes (docs/spec/import-export.md, section 2): each is listed in the
 * import report, with the bars it happens in. The interface says each in its own words.
 */
export const IMPORT_LOSSES = [
  // Text cut to its limit.
  "titleTruncated",
  "artistTruncated",
  "partNameTruncated",
  "sectionTruncated",
  "textTruncated",
  "lyricTruncated",
  "chordTruncated",
  // Bars.
  "jump",
  "tempoInBar",
  "tempoText",
  "tempoOutOfRange",
  "timeSignature",
  "swing",
  "fermata",
  "repeatCount",
  // Parts and staves.
  "strings",
  "tablatureHidden",
  "capo",
  "clef",
  "staves",
  "voices",
  "transposition",
  // Beats.
  "duration",
  "dots",
  "tuplet",
  "grace",
  "dynamic",
  "crescendo",
  "lyricLines",
  "lyricOnUnpitched",
  "chord",
  "chordDiagram",
  "slashed",
  "ottava",
  "pedal",
  "whammy",
  "tremolo",
  "arpeggio",
  // Notes.
  "cue",
  "fret",
  "pitch",
  "drum",
  "bend",
  "harmonic",
  "slide",
  "trill",
  "fingering",
  "ornament",
  "slur",
  "technique",
] as const;
export type ImportLoss = (typeof IMPORT_LOSSES)[number];

/** One line of the import report: what was left out or changed, how many times, and in which bars (1 is the first; none for the score or a part as a whole). */
export interface ImportReportItem {
  loss: ImportLoss;
  count: number;
  bars: number[];
}

/**
 * Why a file makes no score: alphaTab cannot read it, or it is over a limit (docs/spec/schema.md,
 * section 13), none of it cut to fit. `invalid` is what this function made and the schema refused:
 * a fault here, not in the file.
 */
export type ImportFailure = "fileTooLarge" | "unreadable" | "tooManyParts" | "tooManyNonDrumParts" | "tooManyBars" | "tooLarge" | "invalid";

export type ImportResult = { ok: true; score: ScoreJSON; report: ImportReportItem[] } | { ok: false; failure: ImportFailure };

/** The losses of one import, as they are found. */
class Report {
  private readonly items = new Map<ImportLoss, { count: number; bars: Set<number> }>();

  /** `bar` is the index of the bar it happens in; none for the score or a part as a whole. */
  add(loss: ImportLoss, bar?: number): void {
    let item = this.items.get(loss);
    if (item === undefined) {
      item = { count: 0, bars: new Set() };
      this.items.set(loss, item);
    }
    item.count += 1;
    if (bar !== undefined) item.bars.add(bar + 1);
  }

  /** In the order of `IMPORT_LOSSES`. */
  list(): ImportReportItem[] {
    return IMPORT_LOSSES.flatMap((loss) => {
      const item = this.items.get(loss);
      return item ? [{ loss, count: item.count, bars: [...item.bars].sort((a, b) => a - b) }] : [];
    });
  }
}

/** Cut a text to `max` characters, reporting it when it was longer. */
function cut(value: string, max: number, report: Report, loss: ImportLoss, bar?: number): string {
  if (value.length <= max) return value;
  report.add(loss, bar);
  return value.slice(0, max);
}

/** The kind of a part, from its first staff (docs/spec/import-export.md, 2.1). */
function kindOf(staff: AtStaff | undefined): PartKind {
  if (staff === undefined) return "pitched";
  if (staff.isPercussion) return "percussion";
  // alphaTab gives a staff written as notes only a guitar's tuning when it reads Guitar Pro 6 to 8
  // (to finger it), and Guitar Pro 3 to 5 give every track strings: tablature shown tells a fretted part.
  return staff.stringTuning.tunings.length > 0 && staff.showTablature ? "fretted" : "pitched";
}

/** The General MIDI programs of guitars and basses, from 0. */
const STRINGED_PROGRAMS: readonly number[] = Array.from({ length: 16 }, (_, index) => 24 + index);

/** The kinds of the parts a score's tracks become, a fretted one of a string count the score cannot hold read as pitched. */
function kindsOf(score: AtScore): PartKind[] {
  return score.tracks.map((track) => {
    const kind = kindOf(track.staves[0]);
    const strings = track.staves[0]?.stringTuning.tunings.length ?? 0;
    return kind === "fretted" && (strings < STRING_COUNTS.min || strings > STRING_COUNTS.max) ? "pitched" : kind;
  });
}

/** The 1-based note value of an alphaTab duration, when the score has it. */
function noteValueOf(duration: alphaTab.model.Duration): NoteValue | undefined {
  return NOTE_VALUES.find((value) => value === (duration as number));
}

const DYNAMIC_NAMES: Partial<Record<alphaTab.model.DynamicValue, (typeof DYNAMICS)[number]>> = {
  [model.DynamicValue.PPP]: "pp",
  [model.DynamicValue.PP]: "pp",
  [model.DynamicValue.P]: "p",
  [model.DynamicValue.MP]: "mp",
  [model.DynamicValue.MF]: "mf",
  [model.DynamicValue.F]: "f",
  [model.DynamicValue.FF]: "ff",
  [model.DynamicValue.FFF]: "ff",
};

/** Softer or louder than the score has: as its softest or loudest, and reported. */
const DYNAMIC_NEAREST: Partial<Record<alphaTab.model.DynamicValue, (typeof DYNAMICS)[number]>> = {
  [model.DynamicValue.PPPP]: "pp",
  [model.DynamicValue.PPPPP]: "pp",
  [model.DynamicValue.PPPPPP]: "pp",
  [model.DynamicValue.FFFF]: "ff",
  [model.DynamicValue.FFFFF]: "ff",
  [model.DynamicValue.FFFFFF]: "ff",
};

/** The dynamic of a voice before any is written: alphaTab's own, f (as the projection's). */
const START_DYNAMIC = "f";

const SLIDE_OUTS: Partial<Record<alphaTab.model.SlideOutType, SlideOut>> = {
  [model.SlideOutType.Legato]: "legato",
  [model.SlideOutType.Shift]: "shift",
  [model.SlideOutType.OutUp]: "outUp",
  [model.SlideOutType.OutDown]: "outDown",
};

const SLIDE_INS: Partial<Record<alphaTab.model.SlideInType, SlideIn>> = {
  [model.SlideInType.IntoFromBelow]: "inBelow",
  [model.SlideInType.IntoFromAbove]: "inAbove",
};

const HARMONICS: Partial<Record<alphaTab.model.HarmonicType, Harmonic>> = {
  [model.HarmonicType.Natural]: "natural",
  [model.HarmonicType.Pinch]: "pinch",
  [model.HarmonicType.Artificial]: "artificial",
};

/** A bend before the beat, a grace of alphaTab's own for its song book style, is none of the score's. */
const GRACES: Partial<Record<alphaTab.model.GraceType, GraceType>> = {
  [model.GraceType.BeforeBeat]: "acciaccatura",
  [model.GraceType.OnBeat]: "appoggiatura",
};

const HAIRPINS: Partial<Record<alphaTab.model.CrescendoType, NonNullable<BeatJSON["hairpin"]>>> = {
  [model.CrescendoType.Crescendo]: "crescendo",
  [model.CrescendoType.Decrescendo]: "decrescendo",
};

const BENDS: Partial<Record<alphaTab.model.BendType, BendType>> = {
  [model.BendType.Bend]: "bend",
  [model.BendType.BendRelease]: "bendRelease",
  [model.BendType.Prebend]: "preBend",
  [model.BendType.PrebendRelease]: "preBendRelease",
};

/**
 * A bend as one of the preset shapes (docs/spec/import-export.md, 2.1): by its type, or, for a type
 * the score has not, the nearest shape (reported): bent before it is struck when it starts up, let
 * down when it ends lower than its highest point. So many semitones as its highest point, rounded,
 * 1 to 4. None for a bend that never goes up.
 */
function bendOf(note: AtNote, report: Report, bar: number): NoteJSON["bend"] {
  const points = note.bendPoints ?? [];
  const highest = Math.max(0, ...points.map((point) => point.value));
  if (highest <= 0) return undefined;
  let type = BENDS[note.bendType];
  if (type === undefined) {
    report.add("bend", bar);
    const pre = (points[0]?.value ?? 0) > 0;
    const released = (points.at(-1)?.value ?? 0) < highest;
    type = pre ? (released ? "preBendRelease" : "preBend") : released ? "bendRelease" : "bend";
  }
  // alphaTab's bend values are quarter tones.
  const semitones = Math.round(highest / 2);
  if (semitones < BEND_SEMITONES.min || semitones > BEND_SEMITONES.max) report.add("bend", bar);
  return { type, semitones: Math.min(BEND_SEMITONES.max, Math.max(BEND_SEMITONES.min, semitones)) };
}

/** The accidental each forced mode draws: the projection's `ACCIDENTAL_MODES` the other way. */
const ACCIDENTALS: Partial<Record<alphaTab.model.NoteAccidentalMode, number>> = Object.fromEntries(
  Object.entries(ACCIDENTAL_MODES).map(([alter, mode]) => [mode, Number(alter)]),
);

const ACCIDENTAL_TEXT: Record<number, string> = { [-2]: "bb", [-1]: "b", 0: "", 1: "#", 2: "##" };
const LETTER_CLASSES = [0, 2, 4, 5, 7, 9, 11];

/**
 * How a pitched note is spelled when the file says how (an accidental forced, a natural too): the
 * letter that the accidental moves to the pitch. None when the file leaves it to the key, or when
 * no letter is that far from the pitch.
 */
function spellOf(note: AtNote, pitch: number): string | undefined {
  const alter = ACCIDENTALS[note.accidentalMode];
  if (alter === undefined) return undefined;
  const letter = LETTER_CLASSES.indexOf((((pitch - alter) % 12) + 12) % 12);
  return letter < 0 ? undefined : `${NOTE_LETTERS[letter]}${ACCIDENTAL_TEXT[alter]}`;
}

/**
 * The pitch of a note of a staff written as notes. alphaTab fingers such a staff of a Guitar Pro 6
 * to 8 file as a guitar, and then holds a tied note on from whatever was last on its string: another
 * pitch when a grace chord comes between, or when the chord around it moved it to another string. The
 * beat still knows each note by the pitch it had before that: it is right when the beat before has it.
 */
function pitchOf(note: AtNote): number {
  if (note.isTieDestination && note.harmonicType === model.HarmonicType.None) {
    const written = [...note.beat.noteValueLookup].find(([, other]) => other === note)?.[0];
    let before = note.beat.previousBeat;
    while (before && before.graceType !== model.GraceType.None) before = before.previousBeat;
    if (written !== undefined && before?.noteValueLookup.has(written)) return written;
  }
  return note.realValueWithoutHarmonic;
}

/** The note key and fields of an alphaTab note in a part, or null (reported) when the part cannot hold it. */
function readNote(note: AtNote, kind: PartKind, strings: number, bar: number, report: Report): [string, NoteJSON] | null {
  const json: NoteJSON = {};
  let key: string;
  if (kind === "fretted") {
    const string = strings - note.string + 1;
    if (!note.isStringed || string < 1 || string > strings) {
      report.add("technique", bar);
      return null;
    }
    if (note.fret > MAX_FRET) {
      report.add("fret", bar);
      return null;
    }
    key = `s${string}`;
    // A dead note on no fret, as the editor makes one: the projection plays both alike.
    if (!(note.isDead && note.fret === 0)) json.fret = note.fret;
  } else if (kind === "percussion") {
    const articulations = note.beat.voice.bar.staff.track.percussionArticulations;
    const id = note.percussionArticulation < articulations.length ? articulations[note.percussionArticulation]?.id : note.percussionArticulation;
    if (id === undefined || !Number.isInteger(id) || id < 0 || id > 127) {
      report.add("drum", bar);
      return null;
    }
    key = `p${id}`;
  } else {
    const pitch = pitchOf(note);
    if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) {
      report.add("pitch", bar);
      return null;
    }
    key = `n${pitch}`;
    const spell = spellOf(note, pitch);
    if (spell !== undefined) json.spell = spell;
  }

  const fretted = kind === "fretted";
  /** Set a technique when the part's kind has it; report it when it has not. */
  const technique = <Field extends keyof NoteJSON>(field: Field, value: NoteJSON[Field], fits: boolean, loss: ImportLoss = "technique") => {
    if (fits) json[field] = value;
    else report.add(loss, bar);
  };
  if (note.isDead) technique("dead", true, fretted);
  if (note.isTieDestination) json.tie = true;
  if (note.isGhost) technique("ghost", true, kind !== "pitched");
  if (note.accentuated === model.AccentuationType.Normal) json.accent = true;
  if (note.accentuated === model.AccentuationType.Heavy) json.marcato = true;
  if (note.accentuated === model.AccentuationType.Tenuto) technique("tenuto", true, kind !== "percussion");
  if (note.isStaccato) technique("staccato", true, kind !== "percussion");
  if (note.isHammerPullOrigin) technique("legato", true, fretted);
  if (note.slideOutType !== model.SlideOutType.None) {
    const slide = SLIDE_OUTS[note.slideOutType];
    if (slide === undefined) report.add("slide", bar);
    else technique("slideOut", slide, fretted);
  }
  if (note.slideInType !== model.SlideInType.None) {
    const slide = SLIDE_INS[note.slideInType];
    if (slide === undefined) report.add("slide", bar);
    else technique("slideIn", slide, fretted);
  }
  if (note.hasBend) {
    const bend = bendOf(note, report, bar);
    if (bend) technique("bend", bend, fretted, "bend");
  }
  if (note.vibrato !== model.VibratoType.None) {
    if (note.vibrato !== model.VibratoType.Slight) report.add("technique", bar);
    technique("vibrato", true, fretted);
  }
  if (note.isPalmMute) technique("palmMute", true, fretted);
  if (note.isLetRing) technique("letRing", true, fretted);
  if (note.beat.tap) technique("tap", true, fretted);
  if (note.harmonicType !== model.HarmonicType.None) {
    const harmonic = HARMONICS[note.harmonicType];
    if (harmonic === undefined) report.add("harmonic", bar);
    else technique("harmonic", harmonic, fretted, "harmonic");
  }
  if (note.isTrill) report.add("trill", bar);
  if (note.leftHandFinger >= 0 || note.rightHandFinger >= 0) report.add("fingering", bar);
  if (note.ornament !== model.NoteOrnament.None) report.add("ornament", bar);
  if (note.isLeftHandTapped) report.add("technique", bar);
  return [key, json];
}

/** The bar being read, the part it is in, and where to report. */
interface InBar {
  kind: PartKind;
  /** Of a fretted part; none of another. */
  tuning: readonly number[];
  /** The lines of lyrics that have a syllable somewhere in the part. */
  sung: ReadonlySet<number>;
  bar: BarJSON;
  /** Of the bar in the score. */
  index: number;
  report: Report;
}

/** What a part being read keeps from beat to beat in each of its voices: the dynamic in force. */
interface VoiceState {
  dynamic: (typeof DYNAMICS)[number];
}

/** The dynamic a beat is at, as the score has it; none (reported) for one it has not. */
function dynamicOf(beat: AtBeat, report: Report, bar: number): (typeof DYNAMICS)[number] | undefined {
  const named = DYNAMIC_NAMES[beat.dynamics];
  if (named !== undefined) return named;
  report.add("dynamic", bar);
  return DYNAMIC_NEAREST[beat.dynamics];
}

/** The notes of a beat of the file by their keys, those the part cannot hold left out (reported). */
function readNotes(beat: AtBeat, { kind, tuning, index, report }: InBar): BeatJSON["notes"] {
  const notes: BeatJSON["notes"] = {};
  for (const note of beat.notes) {
    const read = readNote(note, kind, tuning.length, index, report);
    if (read === null) continue;
    const [key, fields] = read;
    // Two notes on one key: C♯ and D♭ at once, or the same drum twice.
    if (key in notes) report.add(kind === "pitched" ? "pitch" : "technique", index);
    else notes[key] = fields;
  }
  return notes;
}

/** Report what a beat of the file has that no beat of the score can. */
function reportUnheld(beat: AtBeat, { kind, index, report }: InBar): void {
  if (beat.slashed) report.add("slashed", index);
  if (beat.ottava !== model.Ottavia.Regular) report.add("ottava", index);
  if (beat.hasWhammyBar) report.add("whammy", index);
  if (beat.isTremolo) report.add(kind === "percussion" ? "technique" : "tremolo", index);
  if (beat.vibrato !== model.VibratoType.None || beat.deadSlapped || beat.golpe !== model.GolpeType.None || beat.fade !== model.FadeType.None || beat.pickStroke !== model.PickStroke.None) {
    report.add("technique", index);
  }
}

/** The steps a length alphaTab tells in ticks is taken to be a number of, in units: a quarter down to a 64th, or their shares in a tuplet, the longest first. */
const STEPS = [...new Set([4, 8, 16, 32, 64].flatMap((value) => [1, 3, 5, 7, 9, 11].map((actual) => UNITS / value / actual)))].sort((a, b) => b - a);

/**
 * A time told in ticks, in units. Ticks are rounded, a septuplet's most of all: it is the number of
 * the longest step it is no more than a tick away from; with none, the nearest 256th.
 */
function unitsOf(ticks: number): number {
  const told = (ticks * UNITS) / WHOLE;
  const nearest = (step: number) => Math.round(told / step) * step;
  const step = STEPS.find((each) => Math.abs(nearest(each) - told) <= UNITS / WHOLE);
  return nearest(step ?? UNITS / 256);
}

/** The tuplet a beat is of; none (reported) for one the score cannot hold. */
function tupletOf(beat: AtBeat, index: number, report: Report): TupletRatio | undefined {
  // So many in the time of as many is no tuplet.
  if (!beat.hasTuplet || beat.tupletNumerator === beat.tupletDenominator) return undefined;
  const tuplet = tupletRatioSchema.safeParse({ actual: beat.tupletNumerator, normal: beat.tupletDenominator });
  if (tuplet.success) return tuplet.data;
  report.add("tuplet", index);
  return undefined;
}

/** How long a beat of the file lasts by its note value, in units: one the score has no value or not enough dots for too. */
function writtenLength(beat: AtBeat, tuplet: TupletRatio | undefined): number {
  const value = beat.duration as number;
  // alphaTab counts the values longer than a whole note down from 0: -2 is two of them.
  const plain = (value < 0 ? UNITS * -value : UNITS / value) * (2 - 2 ** -beat.dots);
  return Math.round(tuplet ? (plain / tuplet.actual) * tuplet.normal : plain);
}

/**
 * How a beat of the file is written in the score, no duration (reported) for a note value it has
 * not, and the time it takes, which is not lost with it: what comes after stays in its place. Of a
 * tuplet a file has the ratio only (`readVoice`).
 */
function timeOf(beat: AtBeat, { bar, index, report }: InBar): { duration: Loose | undefined; length: number } {
  // A whole rest alone in its voice is as long as the bar, whatever its time signature.
  if (beat.isFullBarRest) {
    const length = barLength(bar.timeSig);
    return { duration: durationLasting(length) ?? (splitLength(0, length, bar.timeSig)[0] as Piece).duration, length };
  }
  const tuplet = tupletOf(beat, index, report);
  let length = writtenLength(beat, tuplet);
  // A MusicXML file may leave out the note value and say only how long a beat lasts. alphaTab then
  // has the longest value that is no longer, without its dots, and a whole one for a rest. (A value
  // that is written is right, and how long it lasts often rounded.)
  const lasts = unitsOf(beat.overrideDisplayDuration ?? 0);
  const guessed = !beat.hasTuplet && beat.dots === 0 && (beat.isRest && beat.duration === model.Duration.Whole ? lasts !== length : lasts > length && lasts < 2 * length);
  if (guessed && lasts > 0) {
    length = lasts;
    const duration = durationLasting(length);
    if (duration) return { duration, length };
  }
  const value = noteValueOf(beat.duration);
  if (value === undefined) {
    report.add("duration", index);
    return { duration: undefined, length };
  }
  if (beat.dots > 2) report.add("dots", index);
  return { duration: { value, dots: Math.min(2, Math.max(0, beat.dots)) as 0 | 1 | 2, ...(tuplet && { tuplet }) }, length };
}

/** The lines of lyrics under a beat of the file and the grace beat before it, which has none of its own in the score. */
function lyricsOf(beat: AtBeat, grace: AtBeat | undefined): string[] {
  const [before, own] = [grace?.lyrics ?? [], beat.lyrics ?? []];
  return Array.from({ length: Math.max(before.length, own.length) }, (_, line) => [before[line], own[line]].filter(Boolean).join(" "));
}

/**
 * Give a beat of the score the lyrics of its beat in the file: a line for each verse, more than the
 * score has left out (reported), and all of them on drums. A file has a line that is empty on a beat
 * for many reasons, a verse that is not sung there among them: only where no verse has a syllable,
 * and the file has lyrics nevertheless, does the one before go on (a melisma, `""`), in the verses
 * that are sung at all.
 */
function setLyrics(json: BeatJSON, lines: readonly string[], { kind, sung, index, report }: InBar): void {
  const isMelisma = lines.every((line) => line === "");
  if (!takesWords(kind)) {
    if (!isMelisma) report.add("lyricOnUnpitched", index);
    return;
  }
  LYRIC_FIELDS.forEach((field, line) => {
    const syllable = lines[line];
    if (syllable) json[field] = cut(syllable, MAX_LYRIC, report, "lyricTruncated", index);
    else if (syllable === "" && isMelisma && (sung.has(line) || (line === 0 && sung.size === 0))) json[field] = "";
  });
  if (lines.slice(LYRIC_FIELDS.length).some((line) => line !== "")) report.add("lyricLines", index);
}

/** The chord symbol of a beat of a Guitar Pro file; one with no name when its staff has none of that id. */
function chordOf(beat: AtBeat): FileChord {
  const { chord } = beat;
  if (chord === null) return { name: "" };
  const { name, strings, firstFret, barreFrets } = chord;
  return chord.showDiagram ? { name, frets: strings, firstFret, barres: barreFrets } : { name };
}

/** Give a beat a chord symbol of the file, unless it has that one; reported: one with no name, on drums, or on a beat that has another. */
function setChord(json: BeatJSON, file: FileChord, part: Tuned, index: number, report: Report): void {
  const losses: ImportLoss[] = [];
  const chord = takesWords(part.kind) ? readChord(file, part, (loss) => losses.push(loss)) : undefined;
  if (chord !== undefined && json.chord?.name === chord.name) return;
  if (chord === undefined || json.chord) losses.splice(0, losses.length, "chord");
  else json.chord = chord;
  for (const loss of losses) report.add(loss, index);
}

/**
 * A beat of the file, and the grace beat before it, as a beat of the score, where and as long as the
 * caller says (`timeOf`). A dynamic is written where it changes in its voice: in the score it holds
 * from its beat on (docs/spec/schema.md, section 8).
 */
function readBeat(beat: AtBeat, grace: AtBeat | undefined, at: number, duration: Loose, inBar: InBar, state: VoiceState): BeatJSON {
  const { kind, index, report } = inBar;
  const json: BeatJSON = { at: positionKey(at), value: duration.value, dots: duration.dots, notes: readNotes(beat, inBar) };
  const chord = grace && readGrace(grace, inBar);
  if (chord) json.grace = chord;
  const fretted = kind === "fretted";
  if (beat.brushType === model.BrushType.BrushDown || beat.brushType === model.BrushType.BrushUp) {
    if (fretted) json.stroke = beat.brushType === model.BrushType.BrushDown ? "down" : "up";
    else report.add("technique", index);
  } else if (beat.brushType !== model.BrushType.None) {
    report.add("arpeggio", index);
  }
  if (beat.slap || beat.pop) {
    if (!fretted) report.add("technique", index);
    // One of the two on a beat: slap, as reading keeps it (docs/spec/schema.md, section 6).
    else if (beat.slap) json.slap = true;
    else json.pop = true;
    if (fretted && beat.slap && beat.pop) report.add("technique", index);
  }
  // A rest at alphaTab's own dynamic may have none in the file (Guitar Pro 3 to 5 write that of
  // notes only): the note after it says whether it changed.
  if (!beat.isRest || beat.dynamics !== model.DynamicValue.F) {
    const dynamic = dynamicOf(beat, report, index);
    if (dynamic !== undefined && dynamic !== state.dynamic) {
      json.dynamic = dynamic;
      state.dynamic = dynamic;
    }
  }
  if (beat.text) json.text = cut(beat.text, MAX_BEAT_TEXT, report, "textTruncated", index);
  // A grace chord has neither chord symbol nor lyrics: they stand over and under its beat.
  for (const each of [beat, grace]) if (each?.hasChord) setChord(json, chordOf(each), inBar, index, report);
  setLyrics(json, lyricsOf(beat, grace), inBar);
  const hairpin = HAIRPINS[beat.crescendo];
  if (hairpin) json.hairpin = hairpin;
  if (beat.isLegatoOrigin) json.slur = true;
  reportUnheld(beat, inBar);
  return json;
}

/** The grace chord a grace beat of the file is; none (reported) when none of its notes fit the part. */
function readGrace(beat: AtBeat, inBar: InBar): GraceJSON | undefined {
  const { index, report } = inBar;
  const type = GRACES[beat.graceType];
  const notes = readNotes(beat, inBar);
  if (type === undefined || Object.keys(notes).length === 0) {
    report.add("grace", index);
    return undefined;
  }
  // What the score has on beats only.
  if (beat.text || beat.brushType !== model.BrushType.None || beat.slap || beat.pop) report.add("technique", index);
  reportUnheld(beat, inBar);
  return { type, notes };
}

/** The beats of the score by the beats of the file they were read from; that of a grace beat is the beat it comes before. */
type ReadBeats = Map<AtBeat, BeatJSON>;

/** A beat of a voice of the file: whether its beam ends with it, what the file says of the bracket of its tuplet (`BRACKET`), and the beat it is in the score. */
type FileBeat = Loose & { at: string; last: boolean; bracket: AtBeat["preferredBeamDirection"]; json: BeatJSON };

/**
 * Give the beats of a voice the time of their tuplet where the file says it: those from one a bracket
 * starts at up to the next one ends at. Only when they make a tuplet the score can have, all of one
 * ratio and one after the other between two plain positions: one inside another, cut short, or left
 * open is not. There may be time with nothing in it among them (a note on another staff) in one as
 * long as a tuplet of that ratio is.
 */
function bracketed(beats: readonly FileBeat[]): void {
  let first: number | undefined;
  beats.forEach(({ bracket }, index) => {
    if (bracket === BRACKET.start) first = index;
    if (bracket !== BRACKET.end || first === undefined) return;
    const own = beats.slice(first, index + 1);
    first = undefined;
    const { at: start, tuplet: ratio } = own[0]!;
    let end = positionOf(start)!;
    if (!isPlain(end)) return;
    let isWhole = true;
    for (const { at, tuplet, ...length } of own) {
      const from = positionOf(at)!;
      if (tuplet?.actual !== ratio?.actual || tuplet?.normal !== ratio?.normal || from < end) return;
      isWhole &&= from === end;
      end = from + lengthOf({ ...length, tuplet });
    }
    if (!isPlain(end) || ratio === undefined || !(isWhole || tupletLengths(ratio).includes(end - positionOf(start)!))) return;
    for (const beat of own) beat.tuplet = { ...ratio, start, end: positionKey(end) };
  });
}

/**
 * The beats of a voice of the file, each where those before it end: one too many for its bar stands
 * past the end of it (docs/spec/flags.md), and time with nothing in it is left without a beat. Which
 * beats of a tuplet are together is told once, here: as the file says (`bracketed`), else from their
 * lengths (`grouped`), by where its beams end too, as those of every tuplet do in a file of ours
 * (`endTuplet`).
 */
function readVoice(voice: alphaTab.model.Voice | undefined, inBar: InBar, state: VoiceState, read: ReadBeats): BeatJSON[] {
  const { index, report } = inBar;
  const beats: BeatJSON[] = [];
  const lengths: FileBeat[] = [];
  let at = 0;
  // The grace beat before the next beat: a beat of the score has one grace chord, the last before it.
  let grace: AtBeat | undefined;
  const dropGrace = () => {
    if (grace) report.add("grace", index);
    if (grace?.hasChord) report.add("chord", index);
    grace = undefined;
  };
  for (const beat of voice?.beats ?? []) {
    if (beat.graceType !== model.GraceType.None) {
      dropGrace();
      grace = beat;
      continue;
    }
    // Where a voice of a MusicXML file has nothing, alphaTab has one beat as long as that.
    if (!holds(beat)) {
      if (beat.crescendo !== model.CrescendoType.None) report.add("crescendo", index);
      if (beat.hasChord) report.add("chord", index);
      if (beat.overrideDisplayDuration === undefined) at += writtenLength(beat, tupletOf(beat, index, report));
      else at = Math.max(at, unitsOf(beat.displayStart + beat.overrideDisplayDuration));
      dropGrace();
      continue;
    }
    const { duration, length } = timeOf(beat, inBar);
    if (duration === undefined) {
      dropGrace();
    } else {
      const json = readBeat(beat, grace, at, duration, inBar, state);
      if (grace && json.grace) read.set(grace, json);
      grace = undefined;
      read.set(beat, json);
      beats.push(json);
      lengths.push({ ...duration, at: json.at, last: endsBeam(beat), bracket: beat.preferredBeamDirection, json });
    }
    at += length;
  }
  dropGrace();
  bracketed(lengths);
  grouped(lengths, barLength(inBar.bar.timeSig), ({ last }) => last).forEach(({ tuplet, json }) => {
    if (tuplet) json.tuplet = tuplet;
  });
  return beats;
}

/** Whether a beat of the file is one, not time a voice has nothing in. alphaTab takes one whose notes are all hidden for such time too. */
function holds(beat: AtBeat): boolean {
  return !beat.isEmpty || beat.notes.length > 0;
}

/**
 * Give the beats of the score the slurs of a MusicXML file, which go from note to note: every beat
 * of the voice from the one a slur starts on, up to the one it ends on. Those over a barline too,
 * so once all bars of the part are read. Reported: a slur the score cannot hold (into another
 * voice, or from a grace chord to its own beat), and one that touches another, as the two become one.
 */
function readSlurs(track: AtTrack, read: ReadBeats, report: Report): void {
  // Chords have a slur for each note: one from beat to beat.
  const seen = new Set<string>();
  const under = new Set<BeatJSON>();
  for (const staff of track.staves) {
    for (const bar of staff.bars) {
      for (const beat of bar.voices.flatMap((voice) => voice.beats)) {
        for (const { slurDestination } of beat.notes) {
          const end = slurDestination?.beat;
          if (!end || seen.has(`${beat.id} ${end.id}`)) continue;
          seen.add(`${beat.id} ${end.id}`);
          const run = beatsUnder(beat, end, read);
          const last = read.get(end);
          if (run === undefined || last === undefined || [...run, last].some((json) => under.has(json))) report.add("slur", bar.index);
          for (const json of run ?? []) {
            json.slur = true;
            under.add(json);
          }
          if (run !== undefined && last !== undefined) under.add(last);
        }
      }
    }
  }
}

/** The beats of the score from one of the file up to a later one, that not included; undefined when there are none, or time without a beat among them. */
function beatsUnder(start: AtBeat, end: AtBeat, read: ReadBeats): BeatJSON[] | undefined {
  const run = new Set<BeatJSON>();
  for (let beat: AtBeat | null = start; beat !== end; beat = beat.nextBeat) {
    if (beat === null) return undefined;
    const json = read.get(beat);
    if (json) run.add(json);
    // Only a grace beat left out is passed over.
    else if (beat.graceType === model.GraceType.None) return undefined;
  }
  const last = read.get(end);
  if (last) run.delete(last);
  return run.size > 0 ? [...run] : undefined;
}

/**
 * Give the beats of the score the fermatas of the file: alphaTab has them by the time in the bar,
 * for all tracks. As they are drawn, one on each staff that has a note there, else on a rest there:
 * one that nothing goes over, as a rest written ends that (`goesOver`), and that ends last, as the
 * rests that fill a pickup bar go up to one written. One where nothing starts is reported.
 */
function readFermatas(score: AtScore, read: ReadBeats, report: Report): void {
  score.masterBars.forEach(({ fermata: fermatas }, index) => {
    if (!fermatas?.size) return;
    const staves = score.tracks
      .flatMap((track) => track.staves)
      .map((staff) =>
        (staff.bars[index]?.voices ?? [])
          .flatMap((voice) => voice.beats)
          .flatMap((beat) => {
            const json = beat.graceType === model.GraceType.None ? read.get(beat) : undefined;
            return json ? [{ beat, json, starts: ticksInto(positionOf(json.at) as number), played: beat.playbackStart }] : [];
          }),
      );
    const all = staves.flat();
    for (const [offset, fermata] of fermatas) {
      // Cut to whole ticks; or, of a MusicXML file, when alphaTab plays the beat: after a grace
      // chord on it, or some ticks early after tuplets.
      const near = (ticks: number) => Math.abs(ticks - offset) <= 1;
      const starts = (all.find((beat) => near(beat.starts)) ?? all.find((beat) => near(beat.played)))?.starts;
      const there = staves.map((beats) => beats.filter((beat) => beat.starts === starts));
      const notes = there.flatMap((beats) => beats.find(({ json }) => Object.keys(json.notes).length > 0) ?? []);
      const rests = there.flat().sort((a, b) => Number(goesOver(a.beat)) - Number(goesOver(b.beat)) || lengthOf(b.json) - lengthOf(a.json));
      for (const { json } of notes.length > 0 ? notes : rests.slice(0, 1)) json.fermata = true;
      if (starts === undefined) report.add("fermata", index);
      // The score has one kind of fermata.
      else if (fermata.type !== model.FermataType.Medium) report.add("technique", index);
    }
  });
}

/** Whether a tie, a slur, a hammer-on or a slide goes on over a rest of the file: over those that only fill a pickup bar they do. */
function goesOver(rest: AtBeat): boolean {
  const played = (to: "previousBeat" | "nextBeat") => {
    let beat = rest[to];
    while (beat && (beat.isRest || beat.graceType !== model.GraceType.None)) beat = beat[to];
    return beat?.notes ?? [];
  };
  const isLinked = ({ isHammerPullOrigin, slideOutType }: alphaTab.model.Note) => isHammerPullOrigin || slideOutType === model.SlideOutType.Legato || slideOutType === model.SlideOutType.Shift;
  return rest.isLegatoOrigin || played("previousBeat").some(isLinked) || played("nextBeat").some(({ isTieDestination }) => isTieDestination);
}

/** Whether a beat says nothing: a rest with nothing written on it. A voice of such beats is an empty one. */
function saysNothing(beat: BeatJSON): boolean {
  return Object.keys(beat.notes).length === 0 && Object.keys(beat).every((field) => ["at", "value", "dots", "tuplet", "notes"].includes(field));
}

/** Whether a beat is a rest that says nothing, in no tuplet: one there may be without its being written. */
function isPlainRest(beat: BeatJSON): boolean {
  return beat.tuplet === undefined && saysNothing(beat);
}

function without(omitted: "slur" | "chord", beat: BeatJSON): BeatJSON {
  return Object.fromEntries(Object.entries(beat).filter(([field]) => field !== omitted)) as BeatJSON;
}

/** Where the last of some beats of a voice, in order, ends. */
function endOf(beats: readonly BeatJSON[]): number {
  const last = beats.at(-1);
  return last ? (positionOf(last.at) as number) + lengthOf(last) : 0;
}

/** The rests before, between and after the other beats of a voice, in order: one list more than there are others. */
function restsBetween<B extends BeatJSON>(beats: readonly B[], isRest: (beat: B) => boolean): B[][] {
  const between: B[][] = [[]];
  for (const beat of beats) {
    if (isRest(beat)) (between.at(-1) as B[]).push(beat);
    else between.push([]);
  }
  return between;
}

/**
 * The beats of a voice without the rests that say nothing and that are there without being written
 * (docs/adr/0007): a file has a rest wherever there is no note, and a score exported and read back
 * would have them all as if members had written them. Rests written in another way than the score
 * fills the time with stay, and so do those of tuplets. Those at the end that go past the end of the
 * bar are left out: a bar is not too full of nothing. A pickup bar is `pickup` long, the end of its
 * last beat in any voice, and the voices that end before are drawn with rests up to there.
 */
function withoutFilling(beats: readonly BeatJSON[], bar: BarJSON, pickup: number): BeatJSON[] {
  if (beats.every(saysNothing)) return [];
  const kept = [...beats];
  for (let last = kept.at(-1); last && isPlainRest(last) && endOf(kept) > barLength(bar.timeSig); last = kept.at(-1)) kept.pop();
  // A slur over the line after a pickup bar goes on over the rests that fill the bar.
  const last = kept.filter((beat) => !isPlainRest(without("slur", beat))).at(-1);
  const slurred = bar.anacrusis === true && last?.slur === true;
  const isFilling = (beat: BeatJSON) => isPlainRest(beat) || (slurred && kept.indexOf(beat) > kept.indexOf(last));
  const written = restsBetween(kept, isFilling);
  const others = kept.filter((beat) => !isFilling(beat));
  const end = endOf(others);
  const after = bar.anacrusis ? splitLength(end, pickup - end, bar.timeSig).map(({ at, duration }) => ({ at: positionKey(at), ...duration, notes: {}, gap: true as const })) : [];
  const filled = restsBetween([...filledBeats(others, bar), ...after], (beat) => beat.gap === true);
  const same = (rest: BeatJSON, other: BeatJSON | undefined) => rest.at === other?.at && lengthOf(rest) === lengthOf(other);
  const dropped = new Set(written.filter((rests, index) => rests.length === filled[index]?.length && rests.every((rest, place) => same(rest, filled[index]?.[place]))).flat());
  return kept.filter((beat) => !dropped.has(beat));
}

/** The parts as the score has them, once everything written on their beats is read: only then is it known which rests say nothing. */
function settled(parts: readonly PartJSON[], bars: readonly BarJSON[]): PartJSON[] {
  const [first] = bars;
  const inFirst = first ? parts.flatMap((part) => Object.values(part.content[first.id] ?? {})) : [];
  const pickup = Math.max(0, ...inFirst.map((beats) => endOf(beats.filter((beat) => !isPlainRest(beat)))));
  return parts.map((part) => settledPart(part, bars, pickup));
}

function settledPart(part: PartJSON, bars: readonly BarJSON[], pickup: number): PartJSON {
  const content: PartJSON["content"] = {};
  for (const bar of bars) {
    const voices = Object.entries(part.content[bar.id] ?? {}).map(([key, beats]) => [key, withoutFilling(beats, bar, pickup)] as const);
    // The first voice of each staff is always written, the second only when it has beats (as docToJson writes them).
    content[bar.id] = Object.fromEntries(voices.filter(([key, beats]) => beats.length > 0 || key.endsWith(":0")));
  }
  return { ...part, content } as PartJSON;
}

/** How far from a beat a chord symbol of a MusicXML file may stand and be on it, in units: half a 64th. */
const NEAR = UNITS / 128;

/**
 * Give the beats of the score the chord symbols of a MusicXML file, which stand at a time of a bar and
 * a staff: that is a beat that starts then, else a rest that goes on over it, which is cut in two
 * there. One where neither is, as over a note held on, goes to the nearest beat of the bar, and is
 * reported: those that have a beat of their own come first.
 */
function placeChords(chords: readonly PlacedChord[], parts: readonly PartJSON[], bars: readonly BarJSON[], report: Report): void {
  const rooms = bars.map((bar, index) => (chords.some((chord) => chord.bar === index) ? roomIn(bar, parts) : 0));
  bars.forEach((bar, index) => shortenRests(bar, parts, rooms[index]!));
  const misplaced = chords.filter((chord) => {
    const [part, bar] = [parts[chord.part], bars[chord.bar]];
    if (!part || !bar || !takesWords(part.kind)) return true;
    const beat = beatStartingAt(part, bar, chord, rooms[chord.bar]!);
    if (beat) setChord(beat, chord, part, chord.bar, report);
    return beat === undefined;
  });
  for (const chord of misplaced) {
    report.add("chord", chord.bar);
    const [part, bar] = [parts[chord.part], bars[chord.bar]];
    if (!part || !bar || !takesWords(part.kind)) continue;
    const from = (beat: BeatJSON) => Math.abs((positionOf(beat.at) as number) - chord.at);
    const [nearest] = voicesFrom(part, bar, chord.staff)
      .flat()
      .sort((a, b) => from(a) - from(b));
    if (nearest && !nearest.chord && chord.name !== "") setChord(nearest, chord, part, chord.bar, report);
  }
}

const voicesIn = (bar: BarJSON, parts: readonly PartJSON[]): BeatJSON[][] => parts.flatMap((part) => Object.values(part.content[bar.id] ?? {}));

/** Whether a voice has a rest for the whole bar in it, and no more. */
function isWholeRest([first, ...others]: readonly BeatJSON[], bar: BarJSON): boolean {
  return first !== undefined && others.length === 0 && isPlainRest(first) && lengthOf(first) === barLength(bar.timeSig);
}

/** How long the voices of a bar are: a pickup bar ends with the last beat the file has in it, but for a rest for the whole bar. */
function roomIn(bar: BarJSON, parts: readonly PartJSON[]): number {
  const whole = barLength(bar.timeSig);
  if (!bar.anacrusis) return whole;
  const voices = voicesIn(bar, parts).filter((beats) => !isWholeRest(beats, bar));
  return Math.max(...voices.map(endOf), 0) || whole;
}

/** The rests for the whole of a pickup bar end where it does (`roomIn`): one with a chord symbol on it would make the bar longer. */
function shortenRests(bar: BarJSON, parts: readonly PartJSON[], room: number): void {
  if (room === 0 || room >= barLength(bar.timeSig)) return;
  for (const beats of voicesIn(bar, parts).filter((each) => isWholeRest(each, bar))) {
    beats.splice(0, 1, ...splitLength(0, room, bar.timeSig).map(({ at, duration }) => ({ at: positionKey(at), ...duration, notes: {} })));
  }
}

/** The voices of a bar of a part, those of `staff` first. */
function voicesFrom(part: PartJSON, bar: BarJSON, staff: number): BeatJSON[][] {
  const voices = Object.entries(part.content[bar.id] ?? {});
  const isOwn = ([key]: [string, unknown]) => staffAndVoiceOf(key)[0] === staff;
  return [...voices.filter(isOwn), ...voices.filter((voice) => !isOwn(voice))].map(([, beats]) => beats);
}

/** The beat a chord symbol stands on: one that starts there on its staff, or the rest made there, or one of another staff. */
function beatStartingAt(part: PartJSON, bar: BarJSON, { staff, at }: PlacedChord, room: number): BeatJSON | undefined {
  const voices = voicesFrom(part, bar, staff);
  const starting = (among: readonly BeatJSON[][]) => among.flat().find((beat) => Math.abs((positionOf(beat.at) as number) - at) < NEAR);
  const [first] = voices;
  return starting(voices.slice(0, 2)) ?? (first && restFrom(first, bar, Math.round(at), room)) ?? starting(voices);
}

/** The rest from `at` on, before the end of the bar (`roomIn`), in a voice that has nothing there, or a rest with no more than a chord symbol, which then ends there; undefined where something else is, or where no plain rest can start. */
function restFrom(beats: BeatJSON[], bar: BarJSON, at: number, room: number): BeatJSON | undefined {
  const startOf = (beat: BeatJSON) => positionOf(beat.at) as number;
  if (!isPlain(at) || at < 0 || at >= room) return undefined;
  const index = beats.findIndex((beat) => startOf(beat) <= at && at < startOf(beat) + lengthOf(beat));
  const over = beats[index];
  if (over && !isPlainRest(without("chord", over))) return undefined;
  const next = beats.findIndex((beat) => startOf(beat) > at);
  const end = Math.min(room, over ? startOf(over) + lengthOf(over) : next < 0 ? room : startOf(beats[next]!));
  const rests = (from: number, to: number) => splitLength(from, to - from, bar.timeSig).map(({ at: start, duration }): BeatJSON => ({ at: positionKey(start), ...duration, notes: {} }));
  const [rest, ...after] = rests(at, end);
  if (rest === undefined) return undefined;
  if (over) {
    const before = rests(startOf(over), at);
    if (over.chord && before[0]) before[0].chord = over.chord;
    beats.splice(index, 1, ...before, rest, ...after);
  } else {
    // Where nothing is written, only what the chord symbol stands on is.
    beats.splice(next < 0 ? beats.length : next, 0, rest);
  }
  return rest;
}

/** Whether a voice of the file has anything in it. */
function voiceHolds(voice: alphaTab.model.Voice): boolean {
  return voice.beats.some(holds);
}

/** The clef a staff of a pitched part has, from its first bar; another than the score has is a treble clef (reported). */
function clefOf(staff: AtStaff, report: Report): Staff["clef"] {
  const bar = staff.bars[0];
  let clef: Staff["clef"] = "treble";
  if (bar?.clef === model.Clef.F4 && bar.clefOttava === model.Ottavia.Regular) clef = "bass";
  else if (bar?.clef === model.Clef.G2 && bar.clefOttava === model.Ottavia._8vb) clef = "treble-8vb";
  else if (bar !== undefined && !(bar.clef === model.Clef.G2 && bar.clefOttava === model.Ottavia.Regular)) report.add("clef");
  // A clef changed later on is not the score's: the staff keeps the first.
  const changes = staff.bars.findIndex((other) => other.clef !== bar?.clef || other.clefOttava !== bar.clefOttava);
  if (changes > 0) report.add("clef", changes);
  return clef;
}

/** A track of the file as a part of `kind` (`kindsOf`), with the beats of every bar as the file has them (`settled`). */
function readPart(track: AtTrack, kind: PartKind, bars: readonly BarJSON[], report: Report, read: ReadBeats): PartJSON {
  const name = cut(track.name, MAX_PART_NAME, report, "partNameTruncated");
  const first = track.staves[0] as AtStaff;
  const staffCount = kind === "pitched" ? Math.min(MAX_STAVES, track.staves.length) : 1;
  if (track.staves.length > staffCount) report.add("staves");
  const staves = track.staves.slice(0, staffCount);
  const tuning = kind === "fretted" ? [...first.stringTuning.tunings] : [];
  if (kind === "pitched" && first.stringTuning.tunings.length > 0) {
    if (first.showTablature) report.add("strings");
    // A guitar or a bass shown as notes only: read as notes, its tuning and frets left out. Every
    // staff written as notes has a tuning too when read from Guitar Pro 6 to 8 (`kindOf`), a piano
    // or a voice of this score among them: the program tells a guitar or a bass (General MIDI 25 to 40).
    else if (STRINGED_PROGRAMS.includes(track.playbackInfo.program)) report.add("tablatureHidden");
  }
  let capo = 0;
  if (kind === "fretted") {
    capo = Math.min(MAX_CAPO, Math.max(0, first.capo));
    if (capo !== first.capo) report.add("capo");
  }
  if (kind === "pitched" && staves.some((staff) => staff.transpositionPitch !== 0 || staff.displayTranspositionPitch !== 0)) report.add("transposition");
  const program = kind === "percussion" ? 0 : Math.min(127, Math.max(0, track.playbackInfo.program));

  const sung = new Set(beatsOf([track]).flatMap((beat) => (beat.lyrics ?? []).flatMap((line, verse) => (line === "" ? [] : [verse]))));
  const states = staves.map(() => [{ dynamic: START_DYNAMIC }, { dynamic: START_DYNAMIC }] as VoiceState[]);
  const content: PartJSON["content"] = {};
  bars.forEach((barJson, barIndex) => {
    const voices: Record<string, BeatJSON[]> = {};
    const inBar: InBar = { kind, tuning, sung, bar: barJson, index: barIndex, report };
    staves.forEach((staff, staffIndex) => {
      const bar = staff.bars[barIndex] as AtBar | undefined;
      const state = states[staffIndex] as VoiceState[];
      if (bar?.sustainPedals.length) report.add("pedal", barIndex);
      if (bar && kind !== "pitched" && bar.clefOttava !== model.Ottavia.Regular) report.add("ottava", barIndex);
      for (const voice of [0, 1]) voices[voiceKey(staffIndex, voice)] = readVoice(bar?.voices[voice], inBar, state[voice] as VoiceState, read);
      if (bar?.voices.slice(2).some(voiceHolds)) report.add("voices", barIndex);
    });
    content[barJson.id] = voices;
  });
  readSlurs(track, read, report);

  const id = newId();
  const staffClefs: Staff[] = kind === "pitched" ? staves.map((staff) => ({ clef: clefOf(staff, report) })) : [...KIND_DEFAULTS[kind].staves];
  return { id, name, kind, tuning, capo, program, staves: staffClefs, content } as PartJSON;
}

/**
 * The staff whose bars give the key of each bar: the first that is not a drum staff. A drum staff has
 * no key: alphaTab reads it in C major, whatever the other staves are in.
 */
function keyStaffOf(score: AtScore): AtStaff | undefined {
  const staves = score.tracks.flatMap((track) => track.staves);
  return staves.find((staff) => !staff.isPercussion) ?? staves[0];
}

const KEY_MODES = { [model.KeySignatureType.Major]: "major", [model.KeySignatureType.Minor]: "minor" } as const;

/**
 * The bars of the file (docs/spec/import-export.md, 2.1). The tempo is written on the first bar, as a
 * new score has it, and where it changes; the key where it changes from C major or the key before.
 */
function readBars(score: AtScore, report: Report): BarJSON[] {
  const keyStaff = keyStaffOf(score);
  let tempoInForce: number | undefined;
  let keyInForce: KeySignature = { ...DEFAULT_KEY_SIG };
  return score.masterBars.map((masterBar, index) => {
    const bar: BarJSON = { id: newId(), timeSig: timeSigOf(masterBar, report, index) };

    const atStart = masterBar.tempoAutomations.filter((automation) => automation.ratioPosition === 0);
    if (masterBar.tempoAutomations.length > atStart.length) report.add("tempoInBar", index);
    if (masterBar.tempoAutomations.some((automation) => automation.text !== "")) report.add("tempoText", index);
    let tempo = atStart.at(-1)?.value ?? (index === 0 ? score.tempo : undefined);
    if (index === 0 && !(tempo !== undefined && tempo > 0)) tempo = DEFAULT_TEMPO;
    if (tempo !== undefined) {
      const kept = Math.min(TEMPO_RANGE.max, Math.max(TEMPO_RANGE.min, tempo));
      if (kept !== tempo) report.add("tempoOutOfRange", index);
      if (kept !== tempoInForce) bar.tempo = kept;
      tempoInForce = kept;
    }

    const keyBar = keyStaff?.bars[index];
    if (keyBar !== undefined) {
      const key: KeySignature = { fifths: Math.min(7, Math.max(-7, keyBar.keySignature as number)), mode: KEY_MODES[keyBar.keySignatureType] ?? "major" };
      if (key.fifths !== keyInForce.fifths || key.mode !== keyInForce.mode) bar.keySig = key;
      keyInForce = key;
    }

    if (masterBar.isRepeatStart) bar.repeatStart = true;
    if (masterBar.repeatCount >= 2) {
      bar.repeatEnd = Math.min(MAX_REPEAT, masterBar.repeatCount);
      if (masterBar.repeatCount > MAX_REPEAT) report.add("repeatCount", index);
    }
    const voltas = Array.from({ length: 8 }, (_, bit) => bit + 1).filter((pass) => (masterBar.alternateEndings & (1 << (pass - 1))) !== 0);
    if (voltas.length > 0) bar.voltas = voltas;
    const section = masterBar.section?.text || masterBar.section?.marker || "";
    if (section !== "") bar.section = cut(section, MAX_SECTION_NAME, report, "sectionTruncated", index);
    if (index === 0 && masterBar.isAnacrusis) bar.anacrusis = true;

    if (masterBar.directions?.size) report.add("jump", index);
    if (masterBar.tripletFeel !== model.TripletFeel.NoTripletFeel) report.add("swing", index);
    return bar;
  });
}

/** A bar's time signature, 4/4 (reported) for one the score cannot hold. */
function timeSigOf(masterBar: alphaTab.model.MasterBar, report: Report, index: number): TimeSignature {
  const read = timeSigSchema.safeParse({ numerator: masterBar.timeSignatureNumerator, denominator: masterBar.timeSignatureDenominator });
  if (read.success) return read.data;
  report.add("timeSignature", index);
  return { ...COMMON_TIME };
}

/**
 * A title or an artist with plain spaces: alphaTab's MusicXML reader makes each space of them a
 * no-break space, to draw them as written. The score keeps text, not how it is drawn.
 */
function spaced(text: string): string {
  return text.replaceAll(" ", " ");
}

/**
 * The title a file without one gets: its own name, without the extension, trimmed; the whole name
 * trimmed when nothing is left without it (".gp"). Empty only for a name that is all white space,
 * which the caller does not give (docs/spec/import-export.md, 2.3).
 */
function titleOfFile(fileName: string): string {
  return fileName.replace(/\.[^.]*$/, "").trim() || fileName.trim();
}

/**
 * How a beat keeps what its file says of the bracket of its tuplet, which alphaTab reads past: by the
 * way its stem goes, of no use to the score, which has none (`load`).
 */
const BRACKET = { start: alphaTab.rendering.BeamDirection.Up, end: alphaTab.rendering.BeamDirection.Down } as const;

/** The flags of a beat of a Guitar Pro 5 file that say how its stem goes, and that the bracket of its tuplet starts or ends with it. */
const GP5_FLAGS = { stemDown: 0x2, stemUp: 0x8, starts: 0x200, ends: 0x400 };

/** What of a MusicXML file `preparedXml` looks at: comments and unparsed text, passed over, and a few elements. */
const XML_TOKENS = /<!--|-->|<!\[CDATA\[|\]\]>|<(\/?)(measure|part|note|grace|cue|chord|pitch|unpitched|forward|backup|tuplet)(?=[\s/>])[^<>]*>|(<duration(?=[\s>])[^<>]*>)([^<]*)/g;

/** A `<forward>` over some divisions, back over them when there are less than none; no text for none. */
function forwardOver(divisions: number): string {
  return divisions === 0 ? "" : `<forward><duration>${divisions}</duration></forward>`;
}

/**
 * A MusicXML file as alphaTab 1.9 places its notes right, with the brackets of its tuplets kept, and
 * the index of the bar of each cue note in it. Any other text is given back as it is.
 *
 * - alphaTab takes no notice of a `<backup>` before the first note of a measure, as after a first
 *   voice or staff with nothing in it, and all that comes after would stand that much too late, past
 *   the end of the bar. Such a `<backup>` becomes a `<forward>` the other way, as far as the start of
 *   the measure and no further.
 * - It passes over a cue note and the time it takes, and all that comes after would stand that much
 *   too early: a `<forward>` as long comes after it. The others of its chord take no time of their
 *   own, and a grace note none at all. The first note of a chord that is not a cue note, after some
 *   that are, would be one of the beat before: it starts the chord instead.
 * - It passes over where a tuplet starts and stops: the stem of the note says it instead (`BRACKET`).
 */
function preparedXml(text: string): { text: string; cueBars: number[]; saysBrackets: boolean } {
  const cueBars: number[] = [];
  const root = /<score-(partwise|timewise)[\s>]/.exec(text)?.[1];
  const saysBrackets = root !== undefined && /<tuplet[\s/>]/.test(text);
  if (root === undefined || (!saysBrackets && !/<(?:backup|cue)[\s/>]/.test(text))) return { text, cueBars, saysBrackets };
  const written: string[] = [];
  let copied = 0;
  const replace = (start: number, end: number, by: string) => {
    written.push(text.slice(copied, start), by);
    copied = end;
  };
  let passedOver: string | null = null;
  let bar = -1;
  // Whether alphaTab has read a note of the measure, and where in it the file is until then.
  let started = false;
  let position = 0;
  let moving: string | null = null;
  let note = { start: 0, isGrace: false, isCue: false, inChord: false, isRest: true, divisions: 0, starts: false, stops: false };
  let inNote = false;
  // The divisions a chord of only cue notes so far has taken; null for any other.
  let cueChord: number | null = null;
  for (const { 0: token, 1: closing, 2: name, 3: duration, 4: divisions, index: start } of text.matchAll(XML_TOKENS)) {
    const end = start + token.length;
    if (passedOver !== null) {
      if (token === passedOver) passedOver = null;
    } else if (token === "<!--") {
      passedOver = "-->";
    } else if (token === "<![CDATA[") {
      passedOver = "]]>";
    } else if (name === "measure" || name === "part") {
      started = false;
      position = 0;
      cueChord = null;
      if (!closing && name === "measure") bar += 1;
      if (!closing && name === "part" && root === "partwise") bar = -1;
    } else if (name === "note" && !closing) {
      inNote = true;
      note = { start, isGrace: false, isCue: false, inChord: false, isRest: true, divisions: 0, starts: false, stops: false };
    } else if (name === "note") {
      inNote = false;
      if (!note.isCue) {
        started = true;
        cueChord = null;
        if (saysBrackets) replace(start, start, `<stem>${note.starts === note.stops ? "none" : note.starts ? "up" : "down"}</stem>`);
        continue;
      }
      if (!note.isRest) cueBars.push(bar);
      if (note.inChord) continue;
      cueChord = note.isGrace ? 0 : note.divisions;
      position += cueChord;
      replace(end, end, forwardOver(cueChord));
    } else if (name === "grace") {
      note.isGrace = true;
    } else if (name === "cue") {
      note.isCue = true;
    } else if (name === "tuplet") {
      if (/\stype\s*=\s*["']start/.test(token)) note.starts = true;
      if (/\stype\s*=\s*["']stop/.test(token)) note.stops = true;
    } else if (name === "pitch" || name === "unpitched") {
      note.isRest = false;
    } else if (name === "chord") {
      note.inChord = true;
      if (note.isCue || cueChord === null) continue;
      replace(note.start, note.start, forwardOver(-cueChord));
      replace(start, end, "");
      cueChord = null;
    } else if (name === "forward" || name === "backup") {
      moving = closing ? null : name;
      if (name === "backup" && !started) replace(start, end, `<${closing}forward>`);
    } else if (duration !== undefined) {
      const told = Number.parseFloat(divisions ?? "") || 0;
      if (inNote) note.divisions = told;
      else if (moving === "forward") position += told;
      else if (moving === "backup" && !started) {
        const moved = Math.min(told, position);
        position -= moved;
        replace(start, end, `${duration}${-moved}`);
      }
    }
  }
  return { text: written.join("") + text.slice(copied), cueBars, saysBrackets };
}

/** The score alphaTab reads from a file, with what of a MusicXML file is not in it: the bars of the cue notes (`preparedXml`), and the chord symbols (`musicXmlWords`). Null when it cannot read it. */
function load(bytes: Uint8Array): { score: AtScore; cueBars: number[]; chords: PlacedChord[] } | null {
  // alphaTab reads the text of a MusicXML file itself, out of a compressed one too, which only it can
  // open: what it reads is put right on the way (`preparedXml`). Global as well, and put back.
  const { IOHelper } = alphaTab.io;
  const { toString: readText, readInt16LE: readFlags } = IOHelper;
  // Its readers try the file one after the other: the last text read is that of the score.
  let cueBars: number[] = [];
  let chords: PlacedChord[] = [];
  let saysBrackets = false;
  IOHelper.toString = (data, encoding) => {
    const words = musicXmlWords(readText.call(IOHelper, data, encoding));
    chords = words.chords;
    const prepared = preparedXml(words.text);
    ({ cueBars, saysBrackets } = prepared);
    return prepared.text;
  };
  // Of the formats of Guitar Pro only version 5 says where the bracket of a tuplet starts and ends:
  // among the flags read last of a beat, once it is in its voice, next to the way its stem goes.
  const voice = model.Voice.prototype;
  const { addBeat, addGraceBeat } = voice;
  let inBeat = false;
  voice.addBeat = function (beat) {
    inBeat = true;
    addBeat.call(this, beat);
  };
  IOHelper.readInt16LE = (input) => {
    const flags = readFlags.call(IOHelper, input);
    if (!inBeat) return flags;
    inBeat = false;
    saysBrackets = true;
    const { starts, ends, stemUp, stemDown } = GP5_FLAGS;
    const bracket = flags & (starts | ends);
    return (flags & ~(stemUp | stemDown)) | (bracket === starts ? stemUp : bracket === ends ? stemDown : 0);
  };
  // A grace note of Guitar Pro 3 to 5 is an effect of its note, of which alphaTab makes a beat before
  // that one: it takes none of the syllables the file has for its beats. Later versions have it as a beat.
  const track = model.Track.prototype;
  const { applyLyrics } = track;
  const graces: AtBeat[] = [];
  voice.addGraceBeat = function (beat) {
    graces.push(beat);
    addGraceBeat.call(this, beat);
  };
  track.applyLyrics = function (lyrics) {
    // alphaTab passes over the beats that are empty.
    for (const beat of graces) beat.isEmpty = true;
    applyLyrics.call(this, lyrics);
    for (const beat of graces) beat.isEmpty = false;
  };
  // A file alphaTab cannot read is an answer (`unreadable`), not an error of the page: its loader
  // would log one to the console for each (#70). Its log level is global, so it is put back.
  const level = alphaTab.Logger.logLevel;
  alphaTab.Logger.logLevel = alphaTab.LogLevel.None;
  try {
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, new alphaTab.Settings());
    if (!saysBrackets) for (const beat of beatsOf(score.tracks)) beat.preferredBeamDirection = null;
    return { score, cueBars, chords };
  } catch {
    return null;
  } finally {
    IOHelper.toString = readText;
    IOHelper.readInt16LE = readFlags;
    voice.addBeat = addBeat;
    voice.addGraceBeat = addGraceBeat;
    track.applyLyrics = applyLyrics;
    alphaTab.Logger.logLevel = level;
  }
}

/** Every beat of some tracks of a file. */
function beatsOf(tracks: readonly AtTrack[]): AtBeat[] {
  return tracks.flatMap((track) => track.staves.flatMap((staff) => staff.bars.flatMap((bar) => bar.voices.flatMap((voice) => voice.beats))));
}

/**
 * Read a Guitar Pro (3 to 7, GPX) or MusicXML file as a new score, with what it could not hold
 * (docs/spec/import-export.md, section 2). No score at all for a file over a limit: none of it is
 * cut to fit. Every id is new.
 */
export function importScore(bytes: Uint8Array, fileName: string): ImportResult {
  if (bytes.length > MAX_IMPORT_FILE_BYTES) return { ok: false, failure: "fileTooLarge" };
  const loaded = load(bytes);
  if (loaded === null) return { ok: false, failure: "unreadable" };
  const { score, cueBars, chords } = loaded;
  const kinds = kindsOf(score);
  if (kinds.length > MAX_PARTS) return { ok: false, failure: "tooManyParts" };
  if (kinds.filter((kind) => kind !== "percussion").length > MAX_NON_PERCUSSION_PARTS) return { ok: false, failure: "tooManyNonDrumParts" };
  if (score.masterBars.length > MAX_BARS) return { ok: false, failure: "tooManyBars" };

  const report = new Report();
  for (const bar of cueBars) report.add("cue", bar);
  const title = cut(spaced(score.title).trim() || titleOfFile(fileName), MAX_TITLE, report, "titleTruncated");
  const artist = score.artist ? cut(spaced(score.artist), MAX_TITLE, report, "artistTruncated") : undefined;
  const bars = readBars(score, report);
  const read: ReadBeats = new Map();
  const asWritten = score.tracks.map((track, index) => readPart(track, kinds[index] as PartKind, bars, report, read));
  readFermatas(score, read, report);
  placeChords(chords, asWritten, bars, report);
  const parts = settled(asWritten, bars);
  const json: ScoreJSON = { schemaVersion: SCHEMA_VERSION, title, ...(artist ? { artist } : {}), bars, parts };
  if (jsonBytes(json) > MAX_IMPORT_BYTES) return { ok: false, failure: "tooLarge" };
  const checked = importedScoreSchema.safeParse(json);
  if (!checked.success) return { ok: false, failure: "invalid" };
  return { ok: true, score: checked.data, report: report.list() };
}
