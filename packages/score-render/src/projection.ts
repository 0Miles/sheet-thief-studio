// The projection (CONTEXT.md): a score as plain data becomes the model alphaTab draws and plays.
// One way only: nothing built here is ever written back to the score.
import * as alphaTab from "@coderline/alphatab";
import {
  type Articulation,
  barLength,
  type BarJSON,
  beatAfter,
  type BeatJSON,
  type BendType,
  beatTicks,
  type ChordSymbolJSON,
  DEFAULT_TEMPO,
  diagramFor,
  drawnAccidentalOf,
  DYNAMICS,
  EXCLUSIVE_ARTICULATIONS,
  type FilledBeat,
  filledBeats,
  type GraceJSON,
  type GraceType,
  type Hairpin,
  type Harmonic,
  type KeySignature,
  keySigsOf,
  lengthOf,
  linkReaches,
  linksOn,
  LYRIC_FIELDS,
  type NoteJSON,
  type NoteValue,
  type PartJSON,
  positionKey,
  positionOf,
  type ScoreJSON,
  type SlideIn,
  type SlideOut,
  sameTuplet,
  slideGoesOn,
  splitLength,
  type Staff,
  staffAndVoiceOf,
  tieContinues,
  UNITS,
  type VoiceAddress,
  voiceKey,
  WHOLE,
} from "@studio/score-model";

import { endTuplet } from "./alphaTabModel";
import { channelsOf, type PartChannels } from "./channels";

type AtScore = alphaTab.model.Score;
type AtTrack = alphaTab.model.Track;
type AtStaff = alphaTab.model.Staff;
type AtBar = alphaTab.model.Bar;
type AtBeat = alphaTab.model.Beat;
type AtNote = alphaTab.model.Note;
type AtDynamic = alphaTab.model.DynamicValue;

const { model } = alphaTab;

/** Where a beat of the score sits in the alphaTab model, by index. */
export interface BeatAddress {
  track: number;
  staff: number;
  bar: number;
  voice: number;
  beat: number;
}

/** A place of the score: a voice of a bar, and a position in it (`positionKey`). */
export interface Place extends VoiceAddress {
  at: string;
}

/** The time an alphaTab beat stands for, in units from the start of its bar (`positionOf`). */
export interface BeatTime {
  at: number;
  end: number;
  /** A grace chord, which takes none of the bar: `at` and `end` are where the beat it comes before starts. */
  grace?: true;
  /** A beat of a tuplet. */
  tuplet?: true;
}

export interface Projection {
  score: AtScore;
  /** The score as it was projected last. */
  json: ScoreJSON;
  /** Bar ids in score order: the index is the index of the alphaTab master bar. */
  barIds: string[];
  barIndex: Map<string, number>;
  /** Part ids in score order: the index is the index of the alphaTab track. */
  partIds: string[];
  partIndex: Map<string, number>;
  /**
   * The beats of each alphaTab voice, by index as alphaTab has them, under `drawnVoiceKey`: those
   * of the score, their grace chords, and the rests where nothing is written. A second voice with
   * nothing written in it, which draws nothing, has none.
   */
  times: Map<string, BeatTime[]>;
}

/** The key of a voice of the alphaTab model in `Projection.times`. */
export function drawnVoiceKey(track: number, staff: number, bar: number, voice: number): string {
  return `${track}:${staff}:${bar}:${voice}`;
}

/**
 * The beats a voice of the score is found by, with the index of their alphaTab voice: its own, or
 * those of the first voice of its staff while nothing is written in it (`placesIn`, score-model).
 */
export function timesOf(projection: Projection, track: number, staff: number, bar: number, voice: number): { voice: number; times: BeatTime[] } {
  const own = projection.times.get(drawnVoiceKey(track, staff, bar, voice)) ?? [];
  if (own.length > 0 || voice === 0) return { voice, times: own };
  return { voice: 0, times: projection.times.get(drawnVoiceKey(track, staff, bar, 0)) ?? [] };
}

/** Where in the alphaTab model the beat is that starts at a place, a rest nobody wrote as well; null where none starts. */
export function addressOf(projection: Projection, place: Place): BeatAddress | null {
  const track = projection.partIndex.get(place.partId);
  const bar = projection.barIndex.get(place.barId);
  if (track === undefined || bar === undefined) return null;
  const [staff, voiceIndex] = staffAndVoiceOf(place.voice);
  const { voice, times } = timesOf(projection, track, staff, bar, voiceIndex);
  const at = positionOf(place.at);
  const beat = times.findIndex((time) => !time.grace && time.at === at);
  return beat < 0 ? null : { track, staff, bar, voice, beat };
}

/** The alphaTab beat that starts at a place of the score; null where none does. */
export function beatOf(projection: Projection, place: Place): AtBeat | null {
  const at = addressOf(projection, place);
  if (at === null) return null;
  return projection.score.tracks[at.track]?.staves[at.staff]?.bars[at.bar]?.voices[at.voice]?.beats[at.beat] ?? null;
}

/** The time an alphaTab beat stands for; undefined for what fills a voice with nothing written in it. */
export function timeOf(projection: Projection, beat: AtBeat): BeatTime | undefined {
  const bar = beat.voice.bar;
  return projection.times.get(drawnVoiceKey(bar.staff.track.index, bar.staff.index, bar.index, beat.voice.index))?.[beat.index];
}

/** The place of the score an alphaTab beat stands for, for a grace chord that of its beat; null for what fills a voice with nothing written in it. */
export function placeOf(projection: Projection, beat: AtBeat): Place | null {
  const time = timeOf(projection, beat);
  const bar = beat.voice.bar;
  const partId = projection.partIds[bar.staff.track.index];
  const barId = projection.barIds[bar.index];
  if (time === undefined || partId === undefined || barId === undefined) return null;
  return { partId, barId, voice: voiceKey(bar.staff.index, beat.voice.index), at: positionKey(time.at) };
}

/** How many ticks into its bar a position is (960 a quarter). */
export function ticksInto(units: number): number {
  return Math.round((units * WHOLE) / UNITS);
}

/**
 * How many voices each staff of a part needs: the most any of its bars uses, at least one. A part
 * has the staves its `staves` say (docs/spec/schema.md, section 4), whatever is written on them.
 */
function staffVoiceCounts(part: PartJSON): number[] {
  const counts = part.staves.map(() => 1);
  for (const voices of Object.values(part.content)) {
    for (const key of Object.keys(voices)) {
      const [staff, voice] = staffAndVoiceOf(key);
      // A voice of a staff the part has not: the reading left it out already (schema.md, section 5).
      if (staff >= counts.length) continue;
      counts[staff] = Math.max(counts[staff] as number, voice + 1);
    }
  }
  return counts;
}

/**
 * Each clef of the score as alphaTab's clef and octave mark. Tablature has none drawn: G2 as
 * alphaTab's own. A treble clef an octave down draws its notes an octave over where they sound
 * (alphaTab's `Ottavia._8vb` on the bar), as a guitar's or a tenor's.
 */
const CLEFS: Record<Staff["clef"], { clef: alphaTab.model.Clef; ottava: alphaTab.model.Ottavia }> = {
  tab: { clef: model.Clef.G2, ottava: model.Ottavia.Regular },
  neutral: { clef: model.Clef.Neutral, ottava: model.Ottavia.Regular },
  treble: { clef: model.Clef.G2, ottava: model.Ottavia.Regular },
  bass: { clef: model.Clef.F4, ottava: model.Ottavia.Regular },
  "treble-8vb": { clef: model.Clef.G2, ottava: model.Ottavia._8vb },
};

/** The clef of a staff of a part, as its `staves` say: the staff is one of them (`staffVoiceCounts`). */
function clefOf(part: PartJSON, staff: number): (typeof CLEFS)[Staff["clef"]] {
  return CLEFS[(part.staves[staff] as Staff).clef];
}

/** The mode that draws each accidental `drawnAccidentalOf` asks for; none asked, alphaTab's own. */
export const ACCIDENTAL_MODES: Record<number, alphaTab.model.NoteAccidentalMode> = {
  [-2]: model.NoteAccidentalMode.ForceDoubleFlat,
  [-1]: model.NoteAccidentalMode.ForceFlat,
  0: model.NoteAccidentalMode.ForceNatural,
  1: model.NoteAccidentalMode.ForceSharp,
  2: model.NoteAccidentalMode.ForceDoubleSharp,
};

/**
 * How alphaTab is to spell a pitched note so that it is drawn where the editor finds it
 * (score-model's `lineOfPitch`, docs/spec/schema.md 8.1, #48): as its own spelling when that names
 * its pitch, a natural forced too, else a white key natural, which alphaTab left to itself spells
 * E♯ or C♭ in a key of six or seven sharps or flats; a black key without a spelling of its own as
 * the key has it (`Default`).
 */
function accidentalModeOf(spell: string | undefined, pitch: number): alphaTab.model.NoteAccidentalMode {
  const accidental = drawnAccidentalOf(pitch, spell);
  return accidental === undefined ? model.NoteAccidentalMode.Default : (ACCIDENTAL_MODES[accidental] ?? model.NoteAccidentalMode.Default);
}

const SLIDE_OUT_TYPES: Record<SlideOut, alphaTab.model.SlideOutType> = {
  legato: model.SlideOutType.Legato,
  shift: model.SlideOutType.Shift,
  outUp: model.SlideOutType.OutUp,
  outDown: model.SlideOutType.OutDown,
};

const SLIDE_IN_TYPES: Record<SlideIn, alphaTab.model.SlideInType> = {
  inBelow: model.SlideInType.IntoFromBelow,
  inAbove: model.SlideInType.IntoFromAbove,
};

/**
 * Each preset bend (docs/spec/schema.md, section 8): its alphaTab type and the shape of its bend
 * points, offsets on alphaTab's 0 to 60 across the note, and how far up each point is as a share
 * of the bend (1 the semitones set). Drawn, alphaTab reads only the first two points (and the
 * last of a bend and release, which has four), so each has as many as that.
 */
const BENDS: Record<BendType, { type: alphaTab.model.BendType; shape: [offset: number, share: 0 | 1][] }> = {
  // Up in the first quarter of the note, then held.
  bend: { type: model.BendType.Bend, shape: [[0, 0], [15, 1]] },
  // Up in the first quarter, held, and down again in the last.
  bendRelease: { type: model.BendType.BendRelease, shape: [[0, 0], [15, 1], [45, 1], [60, 0]] },
  // Bent before it is struck, and held.
  preBend: { type: model.BendType.Prebend, shape: [[0, 1], [60, 1]] },
  // Bent before it is struck, and let down in the first quarter.
  preBendRelease: { type: model.BendType.PrebendRelease, shape: [[0, 1], [15, 0]] },
};

/** The accents alphaTab has one of at most on a note, as the score does (`EXCLUSIVE_ARTICULATIONS`). */
const ACCENTUATIONS: Record<Exclude<Articulation, "staccato">, alphaTab.model.AccentuationType> = {
  marcato: model.AccentuationType.Heavy,
  accent: model.AccentuationType.Normal,
  tenuto: model.AccentuationType.Tenuto,
};

const GRACE_TYPES: Record<GraceType, alphaTab.model.GraceType> = {
  acciaccatura: model.GraceType.BeforeBeat,
  appoggiatura: model.GraceType.OnBeat,
};

const HAIRPINS: Record<Hairpin, alphaTab.model.CrescendoType> = {
  crescendo: model.CrescendoType.Crescendo,
  decrescendo: model.CrescendoType.Decrescendo,
};

/** The harmonic value of a pinch or artificial harmonic: an octave over the fretted note. */
const HARMONIC_OCTAVE = 12;

/**
 * Each harmonic (docs/spec/schema.md, section 8) as alphaTab's type, and the harmonic value it is
 * given: where on the string, in frets, the harmonic is touched. alphaTab sounds a natural
 * harmonic at the node of that fret over the open string (12 an octave, 7 an octave and a fifth,
 * 5 two octaves; a fret with no node in its table, the open string) and draws that value as the
 * fret, so a natural harmonic is given its own fret. Pinch and artificial sound that far over the
 * fretted note: 12, an octave, as alphaTab's Guitar Pro import does; with none they would sound
 * as the note plain.
 */
const HARMONIC_TYPES: Record<Harmonic, { type: alphaTab.model.HarmonicType; value: (fret: number) => number }> = {
  natural: { type: model.HarmonicType.Natural, value: (fret) => fret },
  pinch: { type: model.HarmonicType.Pinch, value: () => HARMONIC_OCTAVE },
  artificial: { type: model.HarmonicType.Artificial, value: () => HARMONIC_OCTAVE },
};

/** Set a bend on an alphaTab note: its type, and its points up `semitones`, in alphaTab's quarter tones. */
function projectBend(note: AtNote, { type, semitones }: NonNullable<NoteJSON["bend"]>): void {
  const bend = BENDS[type];
  for (const [offset, share] of bend.shape) note.addBendPoint(new model.BendPoint(offset, share * semitones * 2));
  // Set after the points: a note given points with no type yet takes them as a custom bend.
  note.bendType = bend.type;
}

/**
 * A note of the score as an alphaTab note, or null when its key does not fit the part.
 * Keys: "s3" is string 3 (1 is the highest), "p38" a drum piece (the alphaTab percussion
 * articulation id, see drums.ts), "n61" a MIDI pitch. A link (legato, a slide out legato or
 * shift) is projected only when `after`, the beat after the note's, holds a note on its string,
 * the note it goes on to: alphaTab would look on past rests and draw it to a later note, where
 * the score has a dangling link (docs/spec/flags.md). So is a tie only when `before`, the beat just
 * before, holds the note it goes on from: alphaTab would hold an earlier one on over the rests
 * between, and not strike this one.
 */
function projectNote(part: PartJSON, key: string, json: NoteJSON, before: FilledBeat | undefined, after: FilledBeat | undefined): AtNote | null {
  const number = Number(key.slice(1));
  if (!Number.isInteger(number)) return null;
  const note = new model.Note();
  if (key.startsWith("s") && part.kind === "fretted") {
    // A dead note may have no fret (docs/spec/schema.md, section 8): it is drawn as an X all the same.
    if (number < 1 || number > part.tuning.length || (json.fret === undefined && !json.dead)) return null;
    // alphaTab counts strings from the lowest; the score from the highest.
    note.string = part.tuning.length - number + 1;
    note.fret = json.fret ?? 0;
  } else if (key.startsWith("p") && part.kind === "percussion") {
    note.percussionArticulation = number;
  } else if (key.startsWith("n") && part.kind === "pitched") {
    note.octave = Math.floor(number / 12);
    note.tone = number % 12;
    note.accidentalMode = accidentalModeOf(json.spell, number);
  } else {
    return null;
  }
  if (json.tie && tieContinues(part.kind, json, before?.notes[key])) note.isTieDestination = true;
  if (json.dead) note.isDead = true;
  if (json.ghost) note.isGhost = true;
  if (json.staccato) note.isStaccato = true;
  const accent = EXCLUSIVE_ARTICULATIONS.find((articulation) => json[articulation]);
  if (accent) note.accentuated = ACCENTUATIONS[accent];
  if (json.letRing) note.isLetRing = true;
  if (json.palmMute) note.isPalmMute = true;
  if (json.vibrato) note.vibrato = model.VibratoType.Slight;
  const reaches = linkReaches(key, after);
  if (json.legato && reaches) note.isHammerPullOrigin = true;
  // A slide out up or down goes on to no note: it needs none after it.
  if (json.slideOut && (reaches || !slideGoesOn(json.slideOut))) note.slideOutType = SLIDE_OUT_TYPES[json.slideOut];
  if (json.slideIn) note.slideInType = SLIDE_IN_TYPES[json.slideIn];
  if (json.bend) projectBend(note, json.bend);
  if (json.harmonic) {
    const harmonic = HARMONIC_TYPES[json.harmonic];
    note.harmonicType = harmonic.type;
    note.harmonicValue = harmonic.value(note.fret);
  }
  return note;
}

/**
 * How long a strummed beat takes to strum, in ticks (960 a quarter), from its first string to its
 * last: a 64th note, some 30 ms at 120 beats a minute, and no more than a quarter of a short beat.
 * Without it alphaTab sounds every string at once. How it sounds is for the owner to judge by ear
 * (docs/spec/testing.md, section 6).
 */
export const STROKE_TICKS = 60;

const BRUSH_TYPES = { down: model.BrushType.BrushDown, up: model.BrushType.BrushUp } as const;

const DYNAMIC_VALUES: Record<(typeof DYNAMICS)[number], AtDynamic> = {
  pp: model.DynamicValue.PP,
  p: model.DynamicValue.P,
  mp: model.DynamicValue.MP,
  mf: model.DynamicValue.MF,
  f: model.DynamicValue.F,
  ff: model.DynamicValue.FF,
};

/** The dynamic of a voice before any is written: alphaTab's own, f. */
const START_DYNAMIC = model.DynamicValue.F;

/**
 * The dynamic each voice of a projected bar leaves in force, for the bar after it (none: the
 * start of the score).
 */
function dynamicsLeaving(bar: AtBar | null | undefined, voiceCount: number): AtDynamic[] {
  return Array.from({ length: voiceCount }, (_, voice) => bar?.voices[voice]?.beats.at(-1)?.dynamics ?? START_DYNAMIC);
}

/**
 * By projected bar, for each of its voices: whether a dynamic written on a rest is still to be
 * drawn where the bar ends, on the next beat of that voice that is not a rest (#97).
 */
const undrawnLeaving = new WeakMap<AtBar, boolean[]>();

/** Whether each voice of a projected bar leaves a dynamic to draw, for the bar after it (none: the start of the score). */
function dynamicsUndrawn(bar: AtBar | null | undefined, voiceCount: number): boolean[] {
  const undrawn = bar ? undrawnLeaving.get(bar) : undefined;
  return Array.from({ length: voiceCount }, (_, voice) => undrawn?.[voice] ?? false);
}

function rest(value: NoteValue, dynamic: AtDynamic): AtBeat {
  const beat = new model.Beat();
  beat.duration = value as alphaTab.model.Duration;
  beat.dynamics = dynamic;
  return beat;
}

/** The beats around a beat of a voice, over the barlines: where its ties come from and its links go. */
interface Neighbours {
  before: FilledBeat | undefined;
  after: FilledBeat | undefined;
}

/** Whether a slur goes on from a beat to the one after it: marked so, and not to end on a rest. */
function slurs(beat: FilledBeat | undefined, after: FilledBeat | undefined): boolean {
  return beat?.slur === true && after !== undefined && (after.slur === true || Object.keys(after.notes).length > 0);
}

function addNotes(beat: AtBeat, part: PartJSON, notes: BeatJSON["notes"], { before, after }: Neighbours): void {
  for (const [key, noteJson] of Object.entries(notes)) {
    const note = projectNote(part, key, noteJson, before, after);
    if (!note) continue;
    beat.addNote(note);
    // Tapping is the beat's in alphaTab: any note of the beat tapped taps it.
    if (noteJson.tap) beat.tap = true;
  }
}

/**
 * The grace chord before a beat, a beat of its own in alphaTab, which draws it small and gives it
 * no time in the bar (`settleTimes` says when it sounds); null when none of its notes fit the part.
 * What runs over the beats runs over it too: alphaTab would end a slur on it, or a hairpin before it.
 */
function projectGrace(part: PartJSON, beat: FilledBeat, grace: GraceJSON, before: FilledBeat | undefined, dynamic: AtDynamic): AtBeat | null {
  const atBeat = rest(8, dynamic);
  atBeat.showDynamics = false;
  atBeat.graceType = GRACE_TYPES[grace.type];
  addNotes(atBeat, part, grace.notes, { before, after: beat });
  if (beat.hairpin) atBeat.crescendo = HAIRPINS[beat.hairpin];
  atBeat.isLegatoOrigin = slurs(before, beat);
  return atBeat.isRest ? null : atBeat;
}

/**
 * A chord symbol as alphaTab has one: its frets as the score's, the highest string first and counted
 * from the nut. Without a diagram, or with one for another number of strings (`diagramFor`), it is
 * its name alone.
 */
function projectChord({ name, diagram }: ChordSymbolJSON, part: PartJSON): alphaTab.model.Chord {
  const chord = new model.Chord();
  chord.name = name;
  const shown = diagramFor({ name, diagram }, part);
  chord.showDiagram = shown !== undefined;
  if (shown !== undefined) {
    chord.strings = [...shown.frets];
    chord.firstFret = shown.firstFret;
    chord.barreFrets = [...(shown.barres ?? [])];
  }
  return chord;
}

/**
 * The lines of lyrics under a beat, one a verse; those between that have no syllable there are empty,
 * and keep their row. A melisma's empty syllable draws nothing, as none does: a beat with no other
 * has no lyrics (`[""]` would be a syllable of nothing). A `-` at the end is drawn as it is.
 */
function versesOf(json: BeatJSON): string[] | null {
  const lines = LYRIC_FIELDS.map((field) => json[field] ?? "");
  while (lines.at(-1) === "") lines.pop();
  return lines.length > 0 ? lines : null;
}

/**
 * A beat of the score, at `dynamic`: the one in force in its voice where it starts, its own when
 * it has one; drawn on it only when it has one.
 */
function projectBeat(part: PartJSON, json: FilledBeat, around: Neighbours, dynamic: AtDynamic): AtBeat {
  const beat = rest(json.value, dynamic);
  // A dynamic is drawn where it is written only: alphaTab would draw one where the dynamic in force
  // changes, and its own f on the first note of a voice that has none (`shouldCreateDynamicsGlyph`).
  // One written on a rest, which alphaTab never draws, is drawn on a later beat (`projectBar`).
  beat.showDynamics = json.dynamic !== undefined;
  beat.dots = json.dots;
  if (json.tuplet) {
    beat.tupletNumerator = json.tuplet.actual;
    beat.tupletDenominator = json.tuplet.normal;
  }
  if (json.stroke) {
    beat.brushType = BRUSH_TYPES[json.stroke];
    beat.brushDuration = Math.min(STROKE_TICKS, beatTicks(json) / 4);
  }
  if (json.slap) beat.slap = true;
  if (json.pop) beat.pop = true;
  if (json.text) beat.text = json.text;
  beat.lyrics = versesOf(json);
  if (json.hairpin) beat.crescendo = HAIRPINS[json.hairpin];
  // Only when there is a beat after it: alphaTab looks for where a slur ends past the last beat of
  // the score, and throws.
  beat.isLegatoOrigin = slurs(json, around.after);
  // A note of the grace chord on the same string, or at the same pitch, comes between a tied note
  // and the beat before: alphaTab would go on from it, and give a string its fret.
  const before = json.grace && { ...json, notes: { ...around.before?.notes, ...json.grace.notes } };
  addNotes(beat, part, json.notes, before ? { ...around, before } : around);
  return beat;
}

export const KEY_SIGNATURE_TYPES = { major: model.KeySignatureType.Major, minor: model.KeySignatureType.Minor } as const;

/** The beats of a voice of a bar (by its index) as they are drawn and played: those written, and rests where nothing is (`filledBeats`). */
type Fill = (part: PartJSON, bar: number, voice: string) => FilledBeat[];

/** `filledBeats` for the voices of a score, each filled once: a bar is asked for by the bars beside it too. None for a bar past either end. */
function fillOf(json: ScoreJSON): Fill {
  const filled = new Map<PartJSON, Map<string, FilledBeat[]>>();
  return (part, index, voice) => {
    const bar = json.bars[index];
    if (bar === undefined) return [];
    const ofPart = filled.get(part) ?? new Map<string, FilledBeat[]>();
    filled.set(part, ofPart);
    const key = `${index} ${voice}`;
    const beats = ofPart.get(key) ?? filledBeats(part.content[bar.id]?.[voice] ?? [], bar);
    ofPart.set(key, beats);
    return beats;
  };
}

/** From where to where a beat of the score lasts. */
function timeOfBeat(beat: BeatJSON): BeatTime {
  const at = positionOf(beat.at) ?? 0;
  return { at, end: at + lengthOf(beat), ...(beat.tuplet && { tuplet: true }) };
}

/** Where the last of some beats to end does; 0 for none. */
function endOf(beats: readonly BeatJSON[]): number {
  return beats.reduce((end, beat) => Math.max(end, timeOfBeat(beat).end), 0);
}

/**
 * How long the first bar of a score is when it is a pickup (docs/spec/schema.md, section 3), in
 * units: as long as its longest voice in any part, up to its time signature; with nothing in it, as
 * long as its time signature. Null when it is a bar like any other.
 */
function pickupOf(json: ScoreJSON, fill: Fill): number | null {
  const bar = json.bars[0];
  if (!bar?.anacrusis) return null;
  const full = barLength(bar.timeSig);
  const longest = Math.max(0, ...json.parts.flatMap((part) => Object.keys(part.content[bar.id] ?? {}).map((voice) => endOf(fill(part, 0, voice)))));
  return longest > 0 ? Math.min(longest, full) : full;
}

/**
 * The first bar of a score when it is a pickup: as long as `pickupOf` says. alphaTab would read that
 * off its beats, those past the end of its time signature too, which sound under the bar after it as
 * those of any other bar with too much in it do.
 */
class PickupBar extends model.MasterBar {
  constructor(private readonly ticks: number) {
    super();
    this.isAnacrusis = true;
  }

  override calculateDuration(respectAnacrusis = true): number {
    return respectAnacrusis ? this.ticks : super.calculateDuration(false);
  }
}

/** What a score's bars are projected from, once for all of them. */
interface Source {
  json: ScoreJSON;
  fill: Fill;
  /** The key in force in each bar (docs/spec/schema.md, section 3). */
  keys: KeySignature[];
  /** How long the first bar is when it is a pickup: what its voices are filled to with rests. */
  pickup: number | null;
}

function sourceOf(json: ScoreJSON): Source {
  const fill = fillOf(json);
  return { json, fill, keys: keySigsOf(json.bars), pickup: pickupOf(json, fill) };
}

/**
 * Where a fermata is written in a bar, in any part and voice. It holds the whole band, as alphaTab
 * has it (one for all its tracks, on their master bar): it is drawn on every staff that has a beat
 * of its first voice there. Left to alphaTab, only the staves after the one it is written on have it.
 */
function fermatasIn({ json, fill }: Source, index: number): Set<number> {
  const id = json.bars[index]?.id ?? "";
  const beats = json.parts.flatMap((part) => Object.keys(part.content[id] ?? {}).flatMap((voice) => fill(part, index, voice)));
  return new Set(beats.filter((beat) => beat.fermata).map((beat) => timeOfBeat(beat).at));
}

export function fermata(): alphaTab.model.Fermata {
  const mark = new model.Fermata();
  mark.type = model.FermataType.Medium;
  return mark;
}

/**
 * One bar of a staff of a part, with every voice the staff has, each filled with rests where
 * nothing is written. A dynamic holds from its beat on, in its voice (docs/spec/schema.md, section
 * 8): each voice starts at the dynamic in force at the end of the same voice in the bar before
 * (none for the first). A dynamic written on a rest is drawn on the next beat of its voice
 * that is not a rest, in this bar or a later one, unless one is written on that beat or a rest
 * before it: alphaTab draws none on a rest (#97).
 * The chord symbols go on the staff, `atStaff`, which has them by their content: a beat only names
 * one, and alphaTab cannot draw one its staff has not. Returns the time of its beats by voice.
 */
function projectBar(source: Source, part: PartJSON, index: number, atStaff: AtStaff, voiceCount: number, fermatas: ReadonlySet<number>): { bar: AtBar; times: BeatTime[][] } {
  const { json, fill } = source;
  const bar = json.bars[index] as BarJSON;
  const keySig = source.keys[index] as KeySignature;
  const pickup = index === 0 ? source.pickup : null;
  const staff = atStaff.index;
  const previous = atStaff.bars[index - 1];
  const entering = dynamicsLeaving(previous, voiceCount);
  const undrawnEntering = dynamicsUndrawn(previous, voiceCount);
  const undrawnLeavingBar: boolean[] = [];
  const atBar = new model.Bar();
  const { clef, ottava } = clefOf(part, staff);
  atBar.clef = clef;
  atBar.clefOttava = ottava;
  // A drum staff has no key: it would only draw sharps and flats on it.
  if (part.kind !== "percussion") {
    atBar.keySignature = keySig.fifths as alphaTab.model.KeySignature;
    atBar.keySignatureType = KEY_SIGNATURE_TYPES[keySig.mode];
  }
  const times: BeatTime[][] = [];
  // The dynamics the voices before draw, by where in the bar they do.
  const drawnBefore = new Map<number, AtDynamic[]>();
  for (let voice = 0; voice < voiceCount; voice++) {
    const atVoice = new model.Voice();
    atBar.addVoice(atVoice);
    const key = voiceKey(staff, voice);
    const written = fill(part, index, key);
    const following = fill(part, index + 1, key);
    let before = fill(part, index - 1, key).at(-1);
    // The rests that fill a voice carry its dynamic too: the bar after reads it off its last beat.
    let dynamic = entering[voice] as AtDynamic;
    // Whether a dynamic is written that no beat has been drawn with yet: the beat that draws it
    // draws the one in force there, the last written.
    let undrawn = undrawnEntering[voice] as boolean;
    const drawnHere: [number, AtDynamic][] = [];
    const voiceTimes: BeatTime[] = [];
    times.push(voiceTimes);
    // A voice of a pickup bar goes on in rests up to the longest voice of the bar in any part, which
    // alphaTab takes as its length.
    const held = endOf(written);
    const filling = pickup === null || (written.length === 0 && voice > 0) ? [] : splitLength(held, pickup - held, bar.timeSig);
    const beats: FilledBeat[] = [...written, ...filling.map(({ at, duration }) => ({ at: positionKey(at), ...duration, notes: {}, gap: true as const }))];
    if (beats.length === 0) {
      // An empty first voice is a whole-bar rest; other voices stay invisible, and take no time.
      const filler = rest(1, dynamic);
      filler.isEmpty = voice > 0;
      if (voice === 0) {
        voiceTimes.push({ at: 0, end: barLength(bar.timeSig) });
        if (fermatas.has(0)) filler.fermata = fermata();
      }
      atVoice.addBeat(filler);
    }
    for (const [beatIndex, beat] of beats.entries()) {
      const time = timeOfBeat(beat);
      const next = beats[beatIndex + 1];
      if (beat.dynamic) dynamic = DYNAMIC_VALUES[beat.dynamic];
      const grace = beat.grace && projectGrace(part, beat, beat.grace, before, dynamic);
      if (grace) {
        voiceTimes.push({ at: time.at, end: time.at, grace: true });
        atVoice.addBeat(grace);
      }
      const after = beatIndex < written.length ? beatAfter(written, beatIndex, following) : undefined;
      const atBeat = projectBeat(part, beat, { before, after }, dynamic);
      if (beat.chord) {
        const chord = projectChord(beat.chord, part);
        atBeat.chordId = chord.uniqueId;
        atStaff.addChord(chord.uniqueId, chord);
      }
      // A slur over the barline goes on over the rests that fill a pickup bar.
      if (beatIndex >= written.length) atBeat.isLegatoOrigin = slurs(written.at(-1), following[0]);
      if (fermatas.has(time.at)) atBeat.fermata = fermata();
      if (beat.tuplet && !sameTuplet(beat.tuplet, next?.tuplet)) endTuplet(atBeat);
      // Beats one over another, or a little time that no rest can fill, as members writing at once
      // leave them: what comes after stays under what sounds with it on the other staves.
      const nextAt = next && timeOfBeat(next).at;
      if (nextAt !== undefined && nextAt !== time.end) atBeat.overrideDisplayDuration = ticksInto(nextAt - time.at);
      if (beat.dynamic) undrawn = true;
      if (undrawn && !atBeat.isRest) {
        atBeat.showDynamics = true;
        undrawn = false;
      }
      if (atBeat.showDynamics && !atBeat.isRest) {
        // The same dynamic drawn at the same place by a voice before: once is enough. alphaTab
        // would draw it again, as it skips its own check when `showDynamics` is set (#30, #45).
        if (drawnBefore.get(time.at)?.includes(atBeat.dynamics)) atBeat.showDynamics = false;
        else drawnHere.push([time.at, atBeat.dynamics]);
      }
      voiceTimes.push(time);
      atVoice.addBeat(atBeat);
      before = beat;
    }
    for (const [at, drawn] of drawnHere) drawnBefore.set(at, [...(drawnBefore.get(at) ?? []), drawn]);
    undrawnLeavingBar.push(undrawn);
  }
  undrawnLeaving.set(atBar, undrawnLeavingBar);
  return { bar: atBar, times };
}

/** How long a grace chord sounds, in ticks, as alphaTab has one: a 32nd, but no more than a third of the beat it takes that from. */
const GRACE_TICKS = 120;

/**
 * Say when the beats of a bar sound, once alphaTab has finished it: each at its own place in the
 * bar, for as long as it lasts. alphaTab puts them one after the other, a septuplet's beats some
 * ticks short, and takes the time of a grace chord off the beat before again each time it finishes
 * the bar, whatever is left of it: a short one would end before it started, and an acciaccatura on
 * the first beat of the score would sound before it.
 *
 * An acciaccatura sounds before the beat it is on, at the end of the beat before; an appoggiatura on
 * it, as an acciaccatura on the first beat of the score, and its beat right after. Nothing else moves.
 */
function settleTimes(projection: Projection, index: number): void {
  const { tracks, masterBars } = projection.score;
  for (const track of tracks) {
    for (const staff of track.staves) {
      for (const voice of staff.bars[index]?.voices ?? []) {
        const timesIn = (bar: number) => projection.times.get(drawnVoiceKey(track.index, staff.index, bar, voice.index)) ?? [];
        const takenFrom = ({ at, end }: BeatTime) => Math.min(GRACE_TICKS, Math.floor((ticksInto(end) - ticksInto(at)) / 3));
        const beforeBeat = (beat: AtBeat | undefined) => beat?.graceType === model.GraceType.BeforeBeat;
        const times = timesIn(index);
        times.forEach((time, beatIndex) => {
          const beat = voice.beats[beatIndex];
          if (beat === undefined || time.grace) return;
          let start = ticksInto(time.at);
          let length = ticksInto(time.end) - start;
          const grace = times[beatIndex - 1]?.grace ? voice.beats[beatIndex - 1] : undefined;
          if (grace !== undefined) {
            const before = beforeBeat(grace) ? (times[beatIndex - 2] ?? timesIn(index - 1).at(-1)) : undefined;
            const taken = takenFrom(before ?? time);
            grace.playbackDuration = taken;
            grace.playbackStart = before === undefined ? start : start - taken;
            if (before === undefined) {
              start += taken;
              length -= taken;
            }
          }
          // Not off a pickup bar: what is in it lasts as long as it is written.
          const last = beatIndex === times.length - 1;
          const next = last ? (masterBars[index]?.isAnacrusis ? undefined : staff.bars[index + 1]?.voices[voice.index]?.beats[0]) : voice.beats[beatIndex + 1];
          if (beforeBeat(next)) length -= takenFrom(time);
          beat.playbackStart = start;
          beat.playbackDuration = length;
        });
      }
    }
  }
}

function projectTrack(part: PartJSON, channels: PartChannels): AtTrack {
  const track = new model.Track();
  track.name = part.name;
  track.shortName = part.name;
  const info = track.playbackInfo;
  // Drums play program 0 on the percussion channel (docs/spec/playback.md, section 5).
  info.program = part.kind === "percussion" ? 0 : part.program;
  info.primaryChannel = channels.primary;
  info.secondaryChannel = channels.secondary;
  return track;
}

function setUpStaff(staff: AtStaff, part: PartJSON): void {
  staff.capo = part.capo;
  staff.displayTranspositionPitch = 0;
  if (part.kind === "fretted") {
    staff.stringTuning.tunings = [...part.tuning];
    staff.showTablature = true;
    staff.showStandardNotation = false;
  } else {
    staff.stringTuning.tunings = [];
    staff.showTablature = false;
    staff.showStandardNotation = true;
    staff.isPercussion = part.kind === "percussion";
  }
}

function recordTimes(projection: Projection, track: number, staff: number, bar: number, times: BeatTime[][]): void {
  times.forEach((each, voice) => projection.times.set(drawnVoiceKey(track, staff, bar, voice), each));
}

export interface ProjectionTimings {
  /** Building the model, in milliseconds. */
  build: number;
  /** alphaTab's `finish()` over it, in milliseconds. */
  finish: number;
}

/** Build the whole alphaTab model of a score. */
export function projectScore(json: ScoreJSON, settings: alphaTab.Settings, timings?: ProjectionTimings): Projection {
  const started = performance.now();
  const score = new model.Score();
  score.title = json.title;
  // The tuning of each fretted part is written beside its own tablature on the first system, not
  // as one list above the score, where those of several parts were drawn over each other
  // (docs/spike-report.md, 其他意外).
  score.stylesheet.tuningDisplayMode = model.TuningDisplayMode.Staff;
  // A chord diagram is drawn over its beat, where it is a mark like any other, not in a list of all of
  // them over the score, which is part of no system (ink.ts).
  score.stylesheet.globalDisplayChordDiagramsOnTop = false;
  score.stylesheet.globalDisplayChordDiagramsInScore = true;
  const projection: Projection = {
    score,
    json,
    barIds: json.bars.map((bar) => bar.id),
    barIndex: new Map(json.bars.map((bar, index) => [bar.id, index])),
    partIds: json.parts.map((part) => part.id),
    partIndex: new Map(json.parts.map((part, index) => [part.id, index])),
    times: new Map(),
  };

  const source = sourceOf(json);
  json.bars.forEach((bar, index) => {
    const masterBar = index === 0 && source.pickup !== null ? new PickupBar(ticksInto(source.pickup)) : new model.MasterBar();
    masterBar.timeSignatureNumerator = bar.timeSig.numerator;
    masterBar.timeSignatureDenominator = bar.timeSig.denominator;
    const tempo = bar.tempo ?? (index === 0 ? DEFAULT_TEMPO : undefined);
    if (tempo !== undefined) masterBar.tempoAutomations.push(model.Automation.buildTempoAutomation(false, 0, tempo, 2));
    if (bar.repeatStart) masterBar.isRepeatStart = true;
    if (bar.repeatEnd !== undefined) masterBar.repeatCount = bar.repeatEnd;
    // One bit a pass, the first pass the lowest bit.
    for (const pass of bar.voltas ?? []) masterBar.alternateEndings |= 1 << (pass - 1);
    if (bar.section !== undefined) {
      masterBar.section = new model.Section();
      masterBar.section.text = bar.section;
    }
    score.addMasterBar(masterBar);
  });

  const fermatas = json.bars.map((_, index) => fermatasIn(source, index));
  const channels = channelsOf(json.parts.map((part) => part.kind));
  json.parts.forEach((part, trackIndex) => {
    const track = projectTrack(part, channels[trackIndex] as PartChannels);
    const voiceCounts = staffVoiceCounts(part);
    track.ensureStaveCount(voiceCounts.length);
    score.addTrack(track);
    track.staves.forEach((staff, staffIndex) => {
      setUpStaff(staff, part);
      const voiceCount = voiceCounts[staffIndex] as number;
      fermatas.forEach((inBar, barIndex) => {
        const built = projectBar(source, part, barIndex, staff, voiceCount, inBar);
        staff.addBar(built.bar);
        recordTimes(projection, trackIndex, staffIndex, barIndex, built.times);
      });
    });
  });

  const built = performance.now();
  score.finish(settings);
  json.bars.forEach((_, index) => settleTimes(projection, index));
  if (timings) {
    timings.build = built - started;
    timings.finish = performance.now() - built;
  }
  return projection;
}

/** Notes of the bar after a replaced one that continue a note of the old bar: tie them to the new one. */
function retie(next: AtBar | null, replaced: AtBar): void {
  if (next === null) return;
  for (const voice of next.voices) {
    for (const beat of voice.beats) {
      for (const note of beat.notes) {
        if (!note.isTieDestination || note.tieOrigin?.beat.voice.bar !== replaced) continue;
        const origin = model.Note.findTieOrigin(note);
        note.tieOrigin = origin;
        if (origin) origin.tieDestination = note;
      }
    }
  }
}

/** alphaTab says of these two of a beat that a note of it has them, or that it is a rest among notes that do. */
const CARRIED = ["isLetRing", "isPalmMute"] as const;

/**
 * Say of the rests of a replaced bar, and of those just before and after it, whether they are among
 * notes that ring or are palm muted: as the note before them is, unless the one after them is not.
 * The drawing goes on over such rests. alphaTab says it as it finishes the beats, over the barlines
 * too, but of the rests after a note only when it finishes those again.
 */
function settleRests(bar: AtBar): void {
  for (const voice of bar.voices) {
    let before = voice.beats[0]?.previousBeat ?? null;
    while (before?.isRest) before = before.previousBeat;
    let beat = before === null ? voiceStart(voice) : before.nextBeat;
    while (beat !== null && beat.voice.bar.index <= bar.index + 1) {
      const rests: AtBeat[] = [];
      for (; beat?.isRest; beat = beat.nextBeat) rests.push(beat);
      for (const rest of rests) {
        for (const field of CARRIED) rest[field] = before !== null && before[field] && (beat === null || beat[field]);
      }
      before = beat;
      beat = beat?.nextBeat ?? null;
    }
  }
}

/** The rests just before a bar (by index) in every voice, back to the note before them, and what `settleRests` says of each now. */
function restsBefore({ tracks }: AtScore, index: number): { rest: AtBeat; said: string }[] {
  const rests: { rest: AtBeat; said: string }[] = [];
  for (const voice of tracks.flatMap((track) => track.staves.flatMap((staff) => staff.bars[index - 1]?.voices ?? []))) {
    for (let beat = voice.beats.at(-1) ?? null; beat?.isRest; beat = beat.previousBeat) rests.push({ rest: beat, said: saidOf(beat) });
  }
  return rests;
}

function saidOf(beat: AtBeat): string {
  return CARRIED.map((field) => beat[field]).join();
}

/** The first beat of the score in a voice. */
function voiceStart(voice: alphaTab.model.Voice): AtBeat | null {
  let first = voice.beats[0] ?? null;
  while (first?.previousBeat) first = first.previousBeat;
  return first;
}

/** Whether a note of a bar of the model goes on, by a link, to a note of another bar: a link across a bar line. */
function modelLinksOutOf(bar: AtBar | undefined): boolean {
  const leaves = (target: AtNote | null) => target !== null && target.beat.voice.bar !== bar;
  return bar?.voices.some((voice) => voice.beats.some((beat) => beat.notes.some((note) => leaves(note.hammerPullDestination) || leaves(note.slideTarget)))) ?? false;
}

/** Whether a note of the bar at `index` of the score goes on, by a link, to the first beat of the bar after it. */
function scoreLinksOutOf({ json, fill }: Source, index: number): boolean {
  const bar = json.bars[index];
  if (bar === undefined) return false;
  return json.parts.some((part) =>
    Object.keys(part.content[bar.id] ?? {}).some((voice) => {
      const beats = fill(part, index, voice);
      const after = beatAfter(beats, beats.length - 1, fill(part, index + 1, voice));
      return Object.entries(beats.at(-1)?.notes ?? {}).some(([key, note]) => linksOn(note) && linkReaches(key, after));
    }),
  );
}

/**
 * What goes over the line after the bar at `index` that a beat on one side of it is projected by
 * though it is written on the other, in a form that can be compared: the slurs, drawn over the
 * grace chord after the line, and only on to a note; the ties whose note before the line is there.
 */
function overLine({ json, fill }: Source, index: number): string {
  return JSON.stringify(
    json.parts.map((part) =>
      Object.keys(part.content[json.bars[index + 1]?.id ?? ""] ?? {}).map((voice) => {
        const last = fill(part, index, voice).at(-1);
        const first = fill(part, index + 1, voice)[0];
        const ties = [first?.notes, first?.grace?.notes].map((notes) => Object.keys(notes ?? {}).filter((key) => notes?.[key]?.tie && tieContinues(part.kind, notes[key], last?.notes[key])));
        return [slurs(last, first), ties];
      }),
    ),
  );
}

/**
 * Rebuild the bars named by `barIds` inside an existing projection, leaving every other bar of
 * the alphaTab model as it is (same objects). A bar that leaves another dynamic in force than it
 * did, or another dynamic written on a rest still to draw (#97), has the bar after it rebuilt too,
 * and so on up to a bar whose voices go on as before: the next written dynamic in each voice that
 * changed, or, for one still to draw, the next beat that is not a rest, past any bars of rests
 * only in between. A bar line that a link crosses, before the
 * change or after it, has the bars on both sides of it rebuilt: both notes of a link hold it, and
 * alphaTab sets it up when it finishes the bar of the note it starts from. So has one over which
 * a slur, or a tie, is not drawn as it was (`overLine`). Rests in bars left as they are may still be
 * drawn in another way (`settleRests`). Returns the index of
 * the first bar that is drawn in another way, or null when the change is not one this can do (a bar, a part or a voice
 * count changed, or the length of a pickup bar): the caller then projects the whole score again.
 */
export function replaceBars(projection: Projection, json: ScoreJSON, barIds: readonly string[], settings: alphaTab.Settings, timings?: ProjectionTimings): number | null {
  const started = performance.now();
  if (json.bars.length !== projection.barIds.length || json.parts.length !== projection.partIds.length) return null;
  const indexes = barIds.map((id) => projection.barIndex.get(id));
  if (indexes.some((index) => index === undefined)) return null;
  const source = sourceOf(json);
  const replacedSource = sourceOf(projection.json);
  // A pickup bar is as long as its longest voice, and every bar after it starts where it ends:
  // alphaTab works those out only when the whole score is finished. While its length stays (a
  // change in a voice shorter than the longest), its bars are replaced like any other.
  if (source.pickup !== replacedSource.pickup) return null;
  const voiceCounts = json.parts.map(staffVoiceCounts);
  const { tracks, masterBars } = projection.score;
  const sameShape = json.parts.every((part, trackIndex) => {
    const track = tracks[trackIndex];
    const counts = voiceCounts[trackIndex] as number[];
    return (
      projection.partIds[trackIndex] === part.id &&
      track?.staves.length === counts.length &&
      track.staves.every((staff, staffIndex) => staff.bars[0]?.voices.length === counts[staffIndex])
    );
  });
  if (!sameShape) return null;

  /**
   * Whether a link crosses the line after bar `index`: in the score, or in the model, read before
   * that bar is replaced. Kept by index: each is asked first before its bar is replaced.
   */
  const crossings = new Map<number, boolean>();
  const crossed = (index: number) => {
    let crosses = crossings.get(index);
    if (crosses === undefined) {
      crosses = scoreLinksOutOf(source, index) || tracks.some((track) => track.staves.some((staff) => modelLinksOutOf(staff.bars[index])));
      crossings.set(index, crosses);
    }
    return crosses;
  };
  const rebuilt = new Set(indexes as number[]);
  // Slurs and ties are drawn over a line otherwise only when a bar beside it changed.
  for (const line of new Set([...rebuilt].flatMap((index) => [index - 1, index]))) {
    if (line < 0 || line + 1 >= json.bars.length || overLine(source, line) === overLine(replacedSource, line)) continue;
    rebuilt.add(line).add(line + 1);
  }
  // The bars before the ones to rebuild that a link reaches them from, and the bars before those;
  // the bars after are seen to below, as each is rebuilt.
  for (const index of [...rebuilt]) {
    for (let line = index - 1; line >= 0 && !rebuilt.has(line) && crossed(line); line--) rebuilt.add(line);
  }

  // Every bar is built and put in its place first, then each is finished, in order: finishing a
  // bar sets up the links from its notes to the bar after, which must be the new one by then.
  // Each bar replaced, with the bar it took the place of, to retie the bar after.
  const replaced: { old: AtBar; atBar: AtBar }[] = [];
  const first = Math.min(...rebuilt);
  for (let barIndex = first; barIndex < json.bars.length; barIndex++) {
    if (!rebuilt.has(barIndex)) continue;
    if (crossed(barIndex)) rebuilt.add(barIndex + 1);
    const fermatas = fermatasIn(source, barIndex);
    // alphaTab keeps those its beats had, and would give them to the new beats too.
    (masterBars[barIndex] as alphaTab.model.MasterBar).fermata = null;
    json.parts.forEach((part, trackIndex) => {
      const track = tracks[trackIndex] as AtTrack;
      track.staves.forEach((staff, staffIndex) => {
        const old = staff.bars[barIndex] as AtBar;
        const voiceCount = (voiceCounts[trackIndex] as number[])[staffIndex] as number;
        const built = projectBar(source, part, barIndex, staff, voiceCount, fermatas);
        const atBar = built.bar;
        atBar.staff = staff;
        atBar.index = barIndex;
        atBar.previousBar = old.previousBar;
        atBar.nextBar = old.nextBar;
        if (old.previousBar) old.previousBar.nextBar = atBar;
        if (old.nextBar) old.nextBar.previousBar = atBar;
        staff.bars[barIndex] = atBar;
        recordTimes(projection, trackIndex, staffIndex, barIndex, built.times);
        replaced.push({ old, atBar });
        // The bar after starts at the dynamic this one leaves, and draws one this one leaves undrawn:
        // when either changed, it is rebuilt as well.
        const before = dynamicsLeaving(old, voiceCount);
        const undrawnBefore = dynamicsUndrawn(old, voiceCount);
        const undrawnAfter = dynamicsUndrawn(atBar, voiceCount);
        if (dynamicsLeaving(atBar, voiceCount).some((dynamic, voice) => dynamic !== before[voice] || undrawnAfter[voice] !== undrawnBefore[voice])) rebuilt.add(barIndex + 1);
      });
    });
  }
  projection.json = json;

  const leading = restsBefore(projection.score, first);
  let finishing = 0;
  for (const { old, atBar } of replaced) {
    // The last beat of the bar before leads into this one.
    atBar.previousBar?.voices.forEach((voice, voiceIndex) => {
      const last = voice.beats.at(-1);
      const first = atBar.voices[voiceIndex]?.beats[0];
      if (last && first) {
        last.nextBeat = first;
        first.previousBeat = last;
      }
    });
    const finishStarted = performance.now();
    atBar.finish(settings, new Map());
    finishing += performance.now() - finishStarted;
    retie(atBar.nextBar, old);
  }
  // A grace chord sounds in the time of the beat before it, in the bar before too.
  for (const index of new Set([...rebuilt].flatMap((each) => [each - 1, each, each + 1]))) settleTimes(projection, index);
  for (const { atBar } of replaced) settleRests(atBar);
  const otherwise = leading.filter(({ rest, said }) => saidOf(rest) !== said).map(({ rest }) => rest.voice.bar.index);
  if (timings) {
    timings.finish = finishing;
    timings.build = performance.now() - started - finishing;
  }
  return Math.min(first, ...otherwise);
}
