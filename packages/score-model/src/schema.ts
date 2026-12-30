// The shape of a score (docs/adr/0002, docs/spec/schema.md). The zod schemas here are the only
// source of truth: every type of the score is inferred from them, and @studio/contracts only
// re-exports them. The Yjs document holds the same shape: a global sequence of bars, and parts
// that hold the content of each bar. Readers go through docToJson; writers go through the
// commands and jsonToDoc.
import * as Y from "yjs";
import { z } from "zod";

import { ownCopy, ownEntries, TOO_DEEP } from "./depth";
// positions.ts takes the note values from here: neither module calls the other while it loads.
import { positionOf } from "./positions";
import { InScore } from "./takenOut";

/** Version of the document schema; a document written by a newer version opens read-only. */
export const SCHEMA_VERSION = 2;

/** Origin of the transactions made by the commands of this client: the only ones its undo follows. */
export const LOCAL = "local";

/** The first voice of the first staff: where the music of a part goes unless it has more. */
export const MAIN_VOICE = "0:0";

/** Parts in a score, all kinds together. */
export const MAX_PARTS = 16;

/** Parts other than drums in a score: each needs MIDI channels of its own (docs/spec/playback.md). */
export const MAX_NON_PERCUSSION_PARTS = 15;

/** Whether a score may have parts of these kinds: no more than both limits above (docs/spec/commands.md, 7.1). */
export function withinPartLimits(kinds: readonly PartKind[]): boolean {
  return kinds.length <= MAX_PARTS && kinds.filter((kind) => kind !== "percussion").length <= MAX_NON_PERCUSSION_PARTS;
}

export const MAX_BARS = 1000;

/** The longest title of a score (docs/spec/commands.md, 7.3). */
export const MAX_TITLE = 100;

/** The longest name of a part (docs/spec/schema.md, sections 4 and 13). */
export const MAX_PART_NAME = 64;

/** The longest name of a section (docs/spec/schema.md, section 3). */
export const MAX_SECTION_NAME = 64;

/** The dynamics a beat can be marked with, softest first. */
export const DYNAMICS = ["pp", "p", "mp", "mf", "f", "ff"] as const;

/** How a note slides out of itself, in the order Shift+D steps through them (docs/spec/commands.md, 5.4). */
export const SLIDE_OUTS = ["legato", "shift", "outUp", "outDown"] as const;
export type SlideOut = (typeof SLIDE_OUTS)[number];

/** How a note slides into itself, in the order Shift+E steps through them. */
export const SLIDE_INS = ["inBelow", "inAbove"] as const;
export type SlideIn = (typeof SLIDE_INS)[number];

/** How a note is played, apart from its techniques, weakest first. */
export const ARTICULATIONS = ["staccato", "tenuto", "accent", "marcato"] as const;
export type Articulation = (typeof ARTICULATIONS)[number];

/** The articulations a note has one of at most, the one reading keeps first: members marking a note at once can leave it more. */
export const EXCLUSIVE_ARTICULATIONS = ["marcato", "accent", "tenuto"] as const satisfies readonly Articulation[];

/** Which way the music goes under a hairpin. */
export const HAIRPINS = ["crescendo", "decrescendo"] as const;
export type Hairpin = (typeof HAIRPINS)[number];

/** The grace chords a beat can have before it: crushed into it (a stroke through the stem), or leaning on it. */
export const GRACE_TYPES = ["acciaccatura", "appoggiatura"] as const;
export type GraceType = (typeof GRACE_TYPES)[number];

/** The preset shapes of a bend, in the order Shift+B steps through them (docs/spec/commands.md, 5.4). */
export const BEND_TYPES = ["bend", "bendRelease", "preBend", "preBendRelease"] as const;
export type BendType = (typeof BEND_TYPES)[number];

/** The harmonics of a note, in the order Shift+N steps through them (docs/spec/commands.md, 5.4). */
export const HARMONICS = ["natural", "pinch", "artificial"] as const;
export type Harmonic = (typeof HARMONICS)[number];

/** How far a bend goes, in semitones: 1 to 4, a new one 2 (docs/spec/schema.md, section 8). */
export const BEND_SEMITONES = { min: 1, max: 4, initial: 2 } as const;

/** Quarter notes per minute a bar may have (docs/spec/schema.md, section 3). */
export const TEMPO_RANGE = { min: 20, max: 400 } as const;

/** The most times a repeat is played in all. */
export const MAX_REPEAT = 32;

/** How many strings a fretted part has. */
export const STRING_COUNTS = { min: 4, max: 7 } as const;

/** The highest fret of a note, and of a capo. */
export const MAX_FRET = 36;
export const MAX_CAPO = 24;

/** The most staves a pitched part has. */
export const MAX_STAVES = 2;

/** The longest text over a beat (docs/spec/schema.md, section 13). */
export const MAX_BEAT_TEXT = 64;

/** The longest syllable of a lyric (docs/spec/schema.md, section 13). */
export const MAX_LYRIC = 32;

/** The fields of the syllables of a beat, a line each: verse 1 to 4. Each its own field, so that two members typing different verses on one beat both keep theirs. */
export const LYRIC_FIELDS = ["lyric", "lyric2", "lyric3", "lyric4"] as const;
export type LyricField = (typeof LYRIC_FIELDS)[number];

/** The longest name of a chord symbol (docs/spec/schema.md, section 13). */
export const MAX_CHORD_NAME = 32;

/** How many frets a chord diagram shows, from its first one on. */
export const DIAGRAM_FRETS = 5;

/** The most barres of a chord diagram. */
const MAX_BARRES = 3;

/** An imported score, serialized as JSON in UTF-8. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** The largest file an import reads at all (docs/spec/import-export.md, section 2), checked before it is read. */
export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;

/**
 * A string of `min` to `max` characters, counted as JavaScript counts them (UTF-16 code units,
 * docs/spec/schema.md section 13); zod's own length checks count code points.
 */
function text(min: number, max: number) {
  return z.string().refine((value) => value.length >= min && value.length <= max, `from ${min} to ${max} characters`);
}

const midi = z.int().min(0).max(127);

/**
 * Check a value stored in the document against its schema: every read of one goes through here,
 * so that all members read it alike. What zod is given is the value as every member holds it
 * (`ownCopy`: its own fields, no __proto__ at any level, #78). A value nested deeper than
 * `MAX_VALUE_DEPTH` cannot be read, whatever field holds the depth (#102); a shared type is not a
 * value. Never throws, however deep the value.
 */
export function parsePlain<Schema extends z.ZodType>(schema: Schema, value: unknown): z.ZodSafeParseResult<z.output<Schema>> {
  return schema.safeParse(ownCopy(value));
}

/**
 * Check fields gathered from a shared type (a beat's, but its notes) against a schema of them,
 * as `parsePlain` checks a value: each field a value of its own, `MAX_VALUE_DEPTH` deep at most
 * (gathering them is no level). One nested too deep makes them all unreadable; one holding a
 * shared type is unreadable by itself, ignored when the schema does not know it.
 */
export function parsePlainFields<Schema extends z.ZodType>(schema: Schema, fields: Record<string, unknown>): z.ZodSafeParseResult<z.output<Schema>> {
  const copies = ownEntries(fields).map(([name, field]): [string, unknown] => [name, ownCopy(field)]);
  return schema.safeParse(copies.some(([, copy]) => copy === TOO_DEEP) ? TOO_DEEP : Object.fromEntries(copies));
}

/**
 * A record, keyed by any string but __proto__: zod's records leave that key out without checking
 * what it holds, so a score or a fragment with one would be read without it. It is refused.
 */
export function recordOf<Value extends z.ZodType>(value: Value) {
  return z
    .custom<Record<string, unknown>>((record) => typeof record !== "object" || record === null || !Object.hasOwn(record, "__proto__"), "a key named __proto__")
    .pipe(z.record(z.string(), value));
}

export const partKindSchema = z.enum(["fretted", "percussion", "pitched"]);
export type PartKind = z.infer<typeof partKindSchema>;

/** Note values as the denominator of a whole note, longest first: 4 is a quarter, 8 an eighth. */
export const NOTE_VALUES = [1, 2, 4, 8, 16, 32, 64] as const;
export const noteValueSchema = z.literal(NOTE_VALUES);
export type NoteValue = z.infer<typeof noteValueSchema>;

export const timeSigSchema = z.object({ numerator: z.int().min(1).max(32), denominator: z.literal([1, 2, 4, 8, 16, 32]) });
export type TimeSignature = z.infer<typeof timeSigSchema>;

/** 4/4: what a bar gets when nothing says otherwise, and what an unreadable time signature reads as. */
export const COMMON_TIME: TimeSignature = { numerator: 4, denominator: 4 };

/** `fifths` counts sharps (positive) or flats (negative). */
export const keySigSchema = z.object({ fifths: z.int().min(-7).max(7), mode: z.enum(["major", "minor"]) });
export type KeySignature = z.infer<typeof keySigSchema>;

/** The key of a position, in the one way it is written (`positionKey`): "0", "1/4", "1/12". */
export const positionSchema = z.string().refine((key) => positionOf(key) !== undefined, "not a position in a bar");

const ratioFields = { actual: z.int().min(2).max(12), normal: z.int().min(1).max(12) };
const isRatio = [({ actual, normal }: { actual: number; normal: number }) => actual !== normal, "as many notes as the time of"] as const;

/** `actual` notes in the time of `normal`: a triplet is 3 in the time of 2. */
export const tupletRatioSchema = z.object(ratioFields).refine(...isRatio);
export type TupletRatio = z.infer<typeof tupletRatioSchema>;

/** A tuplet as each of its beats holds it: its ratio, and the time it takes in its bar, from `start` up to `end`. The beats that hold the same are of one tuplet. */
export const tupletSchema = z.object({ ...ratioFields, start: positionSchema, end: positionSchema }).refine(...isRatio);
export type Tuplet = z.infer<typeof tupletSchema>;

// Meta ------------------------------------------------------------------------------------------

/** The fields of `meta`. The title may be empty when read (co-editing can empty it). */
export const metaSchema = z.object({
  schemaVersion: z.int().min(0),
  title: text(0, MAX_TITLE),
  artist: text(1, 100).optional(),
});

// Bars ------------------------------------------------------------------------------------------

/** A bar; `tempo`, `keySig` and the rest hold from this bar on, left out where nothing changes. */
export const barSchema = z.object({
  /** A key of the content of every part: never __proto__, a key zod's records and objects built by assignment do not keep. */
  id: z.string().refine((id) => id !== "__proto__", "a bar id records cannot keep"),
  timeSig: timeSigSchema,
  /** Quarter notes per minute. */
  tempo: z.number().min(TEMPO_RANGE.min).max(TEMPO_RANGE.max).optional(),
  keySig: keySigSchema.optional(),
  repeatStart: z.literal(true).optional(),
  /** How many times the repeat is played in all. */
  repeatEnd: z.int().min(2).max(MAX_REPEAT).optional(),
  /** The passes this bar is played on, in order. */
  voltas: z
    .array(z.int().min(1).max(8))
    .min(1)
    .refine((passes) => passes.every((pass, index) => index === 0 || pass > (passes[index - 1] as number)), "in increasing order")
    .optional(),
  section: text(1, MAX_SECTION_NAME).optional(),
  /** A pickup bar: only the first bar can be one. */
  anacrusis: z.literal(true).optional(),
});
export type BarJSON = z.infer<typeof barSchema>;

/** Quarter notes per minute of a score whose first bar gives no tempo (docs/spec/schema.md, section 3). */
export const DEFAULT_TEMPO = 120;

/** The key of a score whose bars give none: C major, no sharps or flats. */
export const DEFAULT_KEY_SIG: Readonly<KeySignature> = Object.freeze({ fifths: 0, mode: "major" });

// Notes and beats -------------------------------------------------------------------------------

/** Every field a note can have, whatever its part; `kindSchemas` says which ones each kind has. */
export const noteSchema = z.object({
  /** Fretted parts: the fret on the string named by the key of the note; a dead note may have none. */
  fret: z.int().min(0).max(MAX_FRET).optional(),
  dead: z.literal(true).optional(),
  /** The note continues the one before it on the same string or pitch. */
  tie: z.literal(true).optional(),
  ghost: z.literal(true).optional(),
  /** One of accent, marcato and tenuto at most (`EXCLUSIVE_ARTICULATIONS`). */
  accent: z.literal(true).optional(),
  marcato: z.literal(true).optional(),
  tenuto: z.literal(true).optional(),
  staccato: z.literal(true).optional(),
  /** Hammer-on or pull-off to the next note on the string, marked on the note it starts from. */
  legato: z.literal(true).optional(),
  /** A slide out of the note: legato and shift go on to the next note on the string, marked on the note they start from. */
  slideOut: z.enum(SLIDE_OUTS).optional(),
  slideIn: z.enum(SLIDE_INS).optional(),
  /** A bend of the note, one of the preset shapes, up so many semitones. */
  bend: z.object({ type: z.enum(BEND_TYPES), semitones: z.int().min(BEND_SEMITONES.min).max(BEND_SEMITONES.max) }).optional(),
  vibrato: z.literal(true).optional(),
  palmMute: z.literal(true).optional(),
  letRing: z.literal(true).optional(),
  tap: z.literal(true).optional(),
  /** A natural harmonic sounds the node of its fret on the open string; pinch and artificial an octave over the fret. */
  harmonic: z.enum(HARMONICS).optional(),
  /** Pitched parts: how the pitch of the key is spelled ("C#", "Db", "F##" or "Fx", "Bbb"). */
  spell: z
    .string()
    .regex(/^[A-G](#|b|##|x|bb)?$/)
    .optional(),
});
export type NoteJSON = z.infer<typeof noteSchema>;

/**
 * How a chord is held on the neck (docs/spec/schema.md, 6.1). `frets` has one entry a string, the
 * highest first as a tuning has them: −1 not played, 0 open, else the fret counted from the nut (or
 * the capo), as a note's. Whether it has as many strings as its part is not checked here: a diagram
 * that does not fit is kept and not shown (`diagramFor`).
 */
export const chordDiagramSchema = z
  .object({
    frets: z.array(z.int().min(-1).max(MAX_FRET)).min(STRING_COUNTS.min).max(STRING_COUNTS.max),
    /** The fret the first row shows. */
    firstFret: z.int().min(1).max(MAX_FRET),
    /** The frets one finger holds several strings on, lowest first. */
    barres: z
      .array(z.int().min(1).max(MAX_FRET))
      .max(MAX_BARRES)
      .refine((barres) => barres.every((fret, index) => index === 0 || fret > (barres[index - 1] as number)), "in increasing order")
      .optional(),
  })
  .refine(({ frets }) => frets.some((fret) => fret >= 0), "a diagram without a string played")
  .refine(({ frets, firstFret }) => frets.every((fret) => fret <= 0 || (fret >= firstFret && fret < firstFret + DIAGRAM_FRETS)), "a fret the diagram does not show")
  .refine(({ frets, barres = [] }) => barres.every((barre) => frets.filter((fret) => fret === barre).length >= 2), "a barre that does not hold two strings");
export type ChordDiagramJSON = z.infer<typeof chordDiagramSchema>;

/** A chord symbol over a beat (CONTEXT.md): its name as the member writes it, understood or not (`parseChordName`), and how to hold it. */
export const chordSymbolSchema = z.object({
  name: text(1, MAX_CHORD_NAME),
  diagram: chordDiagramSchema.optional(),
});
export type ChordSymbolJSON = z.infer<typeof chordSymbolSchema>;

/** One syllable; empty continues the syllable before it (melisma). */
const syllable = text(0, MAX_LYRIC).optional();

/**
 * The fields of a beat as the document stores them, but its notes; where it stands is its key in
 * the voice, not a field. The notes of its grace chord are read one by one (`readNote`), as its
 * own, and its chord symbol is read apart (`readBeatFields`): one that cannot be read is no reason
 * to leave the beat out.
 */
const beatFieldsSchema = z.object({
  value: noteValueSchema,
  dots: z.literal([0, 1, 2]),
  tuplet: tupletSchema.optional(),
  stroke: z.enum(["down", "up"]).optional(),
  slap: z.literal(true).optional(),
  pop: z.literal(true).optional(),
  dynamic: z.enum(DYNAMICS).optional(),
  /** Free text over the beat: never read nor transposed. */
  text: text(1, MAX_BEAT_TEXT).optional(),
  chord: z.unknown().optional(),
  lyric: syllable,
  lyric2: syllable,
  lyric3: syllable,
  lyric4: syllable,
  fermata: z.literal(true).optional(),
  /** The beat is under a hairpin: beats in a row under one of the same kind are under the same. */
  hairpin: z.enum(HAIRPINS).optional(),
  /** A slur goes on from this beat to the next of the voice: a run of such beats is one slur. */
  slur: z.literal(true).optional(),
  /** One chord before the beat, which takes no time. */
  grace: z.object({ type: z.enum(GRACE_TYPES), notes: recordOf(z.unknown()) }).optional(),
});

/** A grace chord, of a note at least, keyed as the notes of its beat. */
const graceSchema = z.object({
  type: z.enum(GRACE_TYPES),
  notes: recordOf(noteSchema).refine((notes) => Object.keys(notes).length > 0, "a grace chord without a note"),
});
export type GraceJSON = z.infer<typeof graceSchema>;

/** Every field a beat can have, whatever its part. */
export const beatSchema = beatFieldsSchema.extend({
  /** Where it starts in its bar. */
  at: positionSchema,
  chord: chordSymbolSchema.optional(),
  grace: graceSchema.optional(),
  /** Keyed by position: "s3" a string, "p38" a drum piece, "n60" a pitch. Empty is a rest. */
  notes: recordOf(noteSchema),
});
export type BeatJSON = z.infer<typeof beatSchema>;

/** The kinds of part a field belongs to, for the fields that do not belong to every kind. */
type FieldKinds = Readonly<Partial<Record<string, readonly PartKind[]>>>;

const NOTE_FIELD_KINDS: FieldKinds = {
  fret: ["fretted"],
  dead: ["fretted"],
  ghost: ["fretted", "percussion"],
  staccato: ["fretted", "pitched"],
  tenuto: ["fretted", "pitched"],
  legato: ["fretted"],
  slideOut: ["fretted"],
  slideIn: ["fretted"],
  bend: ["fretted"],
  vibrato: ["fretted"],
  palmMute: ["fretted"],
  letRing: ["fretted"],
  tap: ["fretted"],
  harmonic: ["fretted"],
  spell: ["pitched"],
};

/**
 * Giving a field to one more kind later is not free: a tab still open with the older schema leaves
 * out every beat of that kind that has it. So the chord symbol and the lyrics are not here, any
 * kind may hold them, and `takesWords` says which are offered them.
 */
const BEAT_FIELD_KINDS: FieldKinds = { stroke: ["fretted"], slap: ["fretted"], pop: ["fretted"] };

/** Whether the beats of a part of `kind` are offered chord symbols and lyrics (docs/spec/commands.md, 5.5): drums are not. */
export function takesWords(kind: PartKind): boolean {
  return kind !== "percussion";
}

/** Whether a beat of a part of `kind` may hold `field` (docs/spec/schema.md, section 6). */
export function beatFieldFits(field: string, kind: PartKind): boolean {
  return fieldFits(BEAT_FIELD_KINDS, field, kind);
}

/** Whether a note of a part of `kind` may hold `field` (docs/spec/schema.md, section 8). */
export function noteFieldFits(field: string, kind: PartKind): boolean {
  return fieldFits(NOTE_FIELD_KINDS, field, kind);
}

/** Whether a part of `kind` has `field`: every kind has a field not in `kinds`. */
function fieldFits(kinds: FieldKinds, field: string, kind: PartKind): boolean {
  return kinds[field]?.includes(kind) ?? true;
}

function onlyFieldsOf(kinds: FieldKinds, kind: PartKind) {
  return (value: object) => Object.entries(value).every(([field, item]) => item === undefined || fieldFits(kinds, field, kind));
}

/** Whether the fields of a beat fit a part of `kind`: none that only other kinds have, and not slap and pop together. */
function beatFits(kind: PartKind): (beat: { slap?: true | undefined; pop?: true | undefined }) => boolean {
  const fieldsFit = onlyFieldsOf(BEAT_FIELD_KINDS, kind);
  return (beat) => fieldsFit(beat) && !(beat.slap && beat.pop);
}

function kindRules(kind: PartKind) {
  const note = noteSchema.refine(onlyFieldsOf(NOTE_FIELD_KINDS, kind), "a field this kind of part does not have");
  return {
    beat: beatFieldsSchema.refine(beatFits(kind), "a field this kind of part does not have, or slap and pop on the same beat"),
    note: kind === "fretted" ? note.refine((item) => item.fret !== undefined || item.dead === true, "neither a fret nor dead") : note,
  };
}

/**
 * What a beat (its own fields, its notes and those of its grace chord apart) and a note of a part
 * of each kind may hold: reading checks every beat and every note of the document with these.
 */
export const kindSchemas = { fretted: kindRules("fretted"), percussion: kindRules("percussion"), pitched: kindRules("pitched") } as const;

const NOTE_KEYS: Record<PartKind, RegExp> = { fretted: /^s([1-9]\d*)$/, percussion: /^p(0|[1-9]\d*)$/, pitched: /^n(0|[1-9]\d*)$/ };

/**
 * Whether a key names a note of a part of `kind`: "s1" to "s<strings>" (1 is the highest
 * string), a drum piece "p0" to "p127" (an alphaTab percussion articulation), a pitch "n0" to
 * "n127".
 */
export function isNoteKey(kind: PartKind, strings: number, key: string): boolean {
  const match = NOTE_KEYS[kind].exec(key);
  if (match === null) return false;
  return Number(match[1]) <= (kind === "fretted" ? strings : 127);
}

/** The string a fretted note's key names ("s3" is string 3), undefined for a key of another kind. */
export function stringOfNoteKey(key: string): number | undefined {
  const match = NOTE_KEYS.fretted.exec(key);
  return match === null ? undefined : Number(match[1]);
}

/**
 * The note a value stored at `key` reads as, on a part of `kind` with `strings` strings; undefined
 * when reading leaves it out (section 11): a key of another kind or string, or a note this kind
 * of part cannot hold. Of the articulations that exclude each other, the first is kept.
 */
export function readNote(kind: PartKind, strings: number, key: string, value: unknown): NoteJSON | undefined {
  if (!isNoteKey(kind, strings, key) || value instanceof Y.AbstractType) return undefined;
  const note = parsePlain(kindSchemas[kind].note, value);
  if (!note.success) return undefined;
  for (const other of exclusiveOn(note.data).slice(1)) delete note.data[other];
  return note.data;
}

/** The articulations of a note that exclude each other, the one to keep first. */
function exclusiveOn(note: NoteJSON): (typeof EXCLUSIVE_ARTICULATIONS)[number][] {
  return EXCLUSIVE_ARTICULATIONS.filter((articulation) => note[articulation]);
}

/** Whether a key names a voice of a part with `staves` staves: "<staff>:<voice>", each voice 0 or 1. */
export function isVoiceKey(key: string, staves: number): boolean {
  return voiceKeys(staves).includes(key);
}

/** The key of a voice: its staff, then the voice on that staff, both from 0 ("1:0"). */
export function voiceKey(staff: number, voiceIndex: number): string {
  return `${staff}:${voiceIndex}`;
}

/** The staff of a voice key and the index of the voice on that staff. */
export function staffAndVoiceOf(key: string): [staff: number, voiceIndex: number] {
  const [staff = 0, voiceIndex = 0] = key.split(":").map(Number);
  return [staff, voiceIndex];
}

/** Every voice of a part with `staves` staves, in order: "0:0", "0:1", "1:0", "1:1". */
export function voiceKeys(staves: number): string[] {
  return Array.from({ length: staves }, (_, staff) => [voiceKey(staff, 0), voiceKey(staff, 1)]).flat();
}

// Parts -----------------------------------------------------------------------------------------

/**
 * The beats of a voice, in order, no two starting at once. Only those stored: time without any is
 * a rest (`filledBeats`). One may go on over the next, or past the end of the bar: a flag, not an error.
 */
const voiceSchema = z
  .array(beatSchema)
  .refine((beats) => beats.every((beat, index) => index === 0 || (positionOf(beat.at) ?? 0) > (positionOf(beats[index - 1]!.at) ?? 0)), "beats that are not in order, or start at the same position");

/** Bar id, then voice ("staff:voice"), to its beats. A bar or voice left out is empty. */
const contentSchema = recordOf(recordOf(voiceSchema));

/** The name may be empty when read: an unreadable name reads as empty (section 11). */
const partName = text(0, MAX_PART_NAME);

/**
 * The fields of a part of each kind. `tuning` is the MIDI pitch of each open string, from the
 * first (highest) string; `program` the General MIDI program it is played with.
 */
export const partSchemas = {
  fretted: z.object({
    id: z.string(),
    name: partName,
    kind: z.literal("fretted"),
    tuning: z.array(midi).min(STRING_COUNTS.min).max(STRING_COUNTS.max),
    capo: z.int().min(0).max(MAX_CAPO),
    program: midi,
    staves: z.tuple([z.object({ clef: z.literal("tab") })]),
    content: contentSchema,
  }),
  percussion: z.object({
    id: z.string(),
    name: partName,
    kind: z.literal("percussion"),
    tuning: z.tuple([]),
    capo: z.literal(0),
    /** Drums play on the percussion channel. */
    program: z.literal(0),
    staves: z.tuple([z.object({ clef: z.literal("neutral") })]),
    content: contentSchema,
  }),
  pitched: z.object({
    id: z.string(),
    name: partName,
    kind: z.literal("pitched"),
    tuning: z.tuple([]),
    capo: z.literal(0),
    program: midi,
    /** The clef only changes how the staff is drawn: notes are keyed by pitch. */
    staves: z
      .array(z.object({ clef: z.enum(["treble", "bass", "treble-8vb"]) }))
      .min(1)
      .max(MAX_STAVES),
    content: contentSchema,
  }),
};

/** A clef a staff of a pitched part can have. */
export type PitchedClef = z.output<typeof partSchemas.pitched.shape.staves>[number]["clef"];

/** What `checkBeats` looks at in a beat. */
interface BeatToCheck {
  notes: Record<string, NoteJSON>;
  grace?: GraceJSON | undefined;
  slap?: true | undefined;
  pop?: true | undefined;
}

/**
 * Check beats against the kind of the part they belong to, one with `strings` strings: their own
 * fields, and their notes and those of their grace chords (keys and fields). A phrase fragment's
 * beats are checked the same way.
 */
export function checkBeats(context: z.RefinementCtx, kind: PartKind, strings: number, beats: readonly BeatToCheck[], path: (string | number)[]): void {
  // The fields themselves passed the caller's schema: only whether they fit the kind is left.
  const fits = beatFits(kind);
  const checkNotes = (notes: Record<string, NoteJSON>, at: (string | number)[]): void => {
    for (const [key, note] of Object.entries(notes)) {
      if (!readNote(kind, strings, key, note)) context.addIssue({ code: "custom", message: "not a note of this part", path: [...at, key] });
      if (exclusiveOn(note).length > 1) context.addIssue({ code: "custom", message: `more than one of ${EXCLUSIVE_ARTICULATIONS.join(", ")}`, path: [...at, key] });
    }
  };
  beats.forEach((beat, index) => {
    if (!fits(beat)) context.addIssue({ code: "custom", message: "not a beat of this kind of part", path: [...path, index] });
    checkNotes(beat.notes, [...path, index, "notes"]);
    if (beat.grace) checkNotes(beat.grace.notes, [...path, index, "grace", "notes"]);
  });
}

/** A part, its content checked against its kind: voices of its staves, notes of its kind. */
export const partSchema = z.discriminatedUnion("kind", [partSchemas.fretted, partSchemas.percussion, partSchemas.pitched]).superRefine((part, context) => {
  for (const [barId, voices] of Object.entries(part.content)) {
    for (const [voice, beats] of Object.entries(voices)) {
      const path = ["content", barId, voice];
      if (!isVoiceKey(voice, part.staves.length)) context.addIssue({ code: "custom", message: "not a voice of this part", path });
      checkBeats(context, part.kind, part.tuning.length, beats, path);
    }
  }
});
export type PartJSON = z.infer<typeof partSchema>;
export type Staff = PartJSON["staves"][number];

/** What a part of each kind gets when nothing says otherwise: on creation, or when its own field cannot be read. */
export const KIND_DEFAULTS: Record<PartKind, { program: number; staves: Staff[] }> = {
  fretted: { program: 25, staves: [{ clef: "tab" }] },
  percussion: { program: 0, staves: [{ clef: "neutral" }] },
  pitched: { program: 0, staves: [{ clef: "treble" }] },
};

// The score -------------------------------------------------------------------------------------

/**
 * The score as plain data, in score order: what versions, exports, imports and tests read and
 * write. How many bars and parts it has is not limited here: members adding them at the same
 * time can pass the limits, and a version of such a score must still be read and restored. The
 * limits bind the commands and import (importedScoreSchema).
 */
export const scoreSchema = metaSchema
  .extend({
    /** In score order. */
    bars: z.array(barSchema),
    /** In score order. */
    parts: z.array(partSchema),
  })
  .superRefine((score, context) => {
    const issue = (message: string, path: (string | number)[]) => context.addIssue({ code: "custom", message, path });
    const barIds = new Set(score.bars.map((bar) => bar.id));
    if (barIds.size < score.bars.length) issue("two bars with the same id", ["bars"]);
    if (new Set(score.parts.map((part) => part.id)).size < score.parts.length) issue("two parts with the same id", ["parts"]);
    score.bars.forEach((bar, index) => {
      if (index > 0 && bar.anacrusis) issue("a pickup bar that is not the first", ["bars", index, "anacrusis"]);
    });
    score.parts.forEach((part, index) => {
      for (const barId of Object.keys(part.content)) if (!barIds.has(barId)) issue("content for a bar that is not in the score", ["parts", index, "content", barId]);
    });
  });
export type ScoreJSON = z.infer<typeof scoreSchema>;

/** The key in force in a bar: that of the last bar up to it that changes it, else `DEFAULT_KEY_SIG`; none for a bar not in the score. */
export function keySigAt(score: ScoreJSON, barId: string): KeySignature | undefined {
  const index = score.bars.findIndex((bar) => bar.id === barId);
  if (index < 0) return undefined;
  return keySigsOf(score.bars)[index];
}

/**
 * The key in force in each bar, in order: from the bar that changes it on, `DEFAULT_KEY_SIG` before
 * any does. Each a copy of its own: changing one changes neither the score nor another bar's.
 */
export function keySigsOf(bars: readonly Pick<BarJSON, "keySig">[]): KeySignature[] {
  let key: Readonly<KeySignature> = DEFAULT_KEY_SIG;
  return bars.map((bar) => {
    key = bar.keySig ?? key;
    return { ...key };
  });
}

/**
 * How many times in all the repeat that voltas on `barIds` belong to is played
 * (docs/spec/commands.md, section 6): the count of the repeat that ends inside the run of bars
 * with voltas around them (they count as having some), else of one that ends on the bar just
 * before that run; 1, played once, when no repeat does. A pass past it never sounds. Bars not in
 * the score are left out; none at all is 1.
 */
export function voltaRepeatTimes(score: ScoreJSON, barIds: readonly string[]): number {
  const indexes = barIds.map((barId) => score.bars.findIndex((bar) => bar.id === barId)).filter((index) => index >= 0);
  if (indexes.length === 0) return 1;
  let first = Math.min(...indexes);
  let last = Math.max(...indexes);
  while (first > 0 && score.bars[first - 1]?.voltas !== undefined) first--;
  while (last < score.bars.length - 1 && score.bars[last + 1]?.voltas !== undefined) last++;
  const ending = score.bars.slice(first, last + 1).find((bar) => bar.repeatEnd !== undefined) ?? score.bars[first - 1];
  return ending?.repeatEnd ?? 1;
}

/** The tempo in force in a bar: that of the last bar up to it that changes it, else `DEFAULT_TEMPO`; none for a bar not in the score. */
export function tempoAt(score: ScoreJSON, barId: string): number | undefined {
  const index = score.bars.findIndex((bar) => bar.id === barId);
  if (index < 0) return undefined;
  for (let at = index; at >= 0; at--) {
    const tempo = score.bars[at]?.tempo;
    if (tempo !== undefined) return tempo;
  }
  return DEFAULT_TEMPO;
}

/** How many bytes a string takes in UTF-8. */
function utf8Length(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const code = character.codePointAt(0) as number;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** How many bytes a value takes as JSON in UTF-8. */
export function jsonBytes(value: unknown): number {
  return utf8Length(JSON.stringify(value) ?? "");
}

/**
 * A score to import as a new one (section 13): a legal score within the limits on bars and
 * parts, of at most 5 MB once serialized, with a title of 1 to 100 characters that is not only
 * white space, as a new score has (section 2).
 */
export const importedScoreSchema = scoreSchema.superRefine((score, context) => {
  const issue = (message: string, path: string[]) => context.addIssue({ code: "custom", message, path });
  if (score.title.trim() === "") issue("a title that is empty or only white space", ["title"]);
  if (score.bars.length > MAX_BARS) issue(`more than ${MAX_BARS} bars`, ["bars"]);
  if (score.parts.length > MAX_PARTS) issue(`more than ${MAX_PARTS} parts`, ["parts"]);
  if (score.parts.filter((part) => part.kind !== "percussion").length > MAX_NON_PERCUSSION_PARTS) issue(`more than ${MAX_NON_PERCUSSION_PARTS} parts that are not drums`, ["parts"]);
  if (jsonBytes(score) > MAX_IMPORT_BYTES) issue(`more than ${MAX_IMPORT_BYTES} bytes of JSON`, []);
});

// The Yjs document ------------------------------------------------------------------------------

export type YBeat = Y.Map<unknown>;
/** Beats by the key of the position they start at (`positionKey`, docs/adr/0007). */
export type YVoice = Y.Map<YBeat>;
export type YBarContent = Y.Map<YVoice>;
export type YPart = Y.Map<unknown>;
export type YBar = Y.Map<unknown>;

export function metaOf(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap("meta");
}

/** When each version nobody undid was restored, by an id of its own: what one member undoes says nothing of what another restored. */
export function restoresOf(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap("restores");
}

/** The times music was divided into other bars, that nobody undid, by an id of each (`lastDivision`): one member's undo says nothing of what another divided. */
export function divisionsOf(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap("divisions");
}

/** Every bar of the document, those taken out of the score too: for what keeps the document whole (docs/spec/schema.md, section 1). Reading goes through `barsOf`. */
export function allBars(doc: Y.Doc): Y.Map<YBar> {
  return doc.getMap("bars");
}

/** Every part of the document, as `allBars` gives the bars. */
export function allParts(doc: Y.Doc): Y.Map<YPart> {
  return doc.getMap("parts");
}

/** The bars of the score. */
export function barsOf(doc: Y.Doc): InScore<YBar> {
  return new InScore(allBars(doc));
}

/** The parts of the score. */
export function partsOf(doc: Y.Doc): InScore<YPart> {
  return new InScore(allParts(doc));
}

export function contentOf(part: YPart): Y.Map<YBarContent> {
  return part.get("content") as Y.Map<YBarContent>;
}

/** Which voice: of a part, in a bar, "staff:voice". */
export interface VoiceAddress {
  partId: string;
  barId: string;
  voice: string;
}

/** A voice of a part in a bar; undefined when the part, the bar's content or the voice is not there. */
export function voiceIn(doc: Y.Doc, { partId, barId, voice }: VoiceAddress): YVoice | undefined {
  const part = partsOf(doc).get(partId);
  return part && contentOf(part).get(barId)?.get(voice);
}

/** The content of a part only when it is a map (contentOf trusts the document): undefined when the part or its content is not one. */
export function contentMapOf(part: unknown): Y.Map<unknown> | undefined {
  const content: unknown = part instanceof Y.Map ? part.get("content") : undefined;
  return content instanceof Y.Map ? content : undefined;
}

/**
 * Ids in score order: by ordering key, then by id, so that equal keys sort the same everywhere.
 * Entries that are not maps or have no ordering key are left out, as reading leaves them out.
 */
export function ordered(items: Iterable<[id: string, item: unknown]>): string[] {
  const keyed = [...items].flatMap(([id, item]): [string, string][] => {
    const order: unknown = item instanceof Y.Map ? item.get("order") : undefined;
    return typeof order === "string" ? [[order, id]] : [];
  });
  return keyed.sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0)).map(([, id]) => id);
}

/** The duration of a beat: its note value, its dots (none unless said) and its tuplet. */
export interface Duration {
  value: NoteValue;
  dots?: 0 | 1 | 2;
  tuplet?: Tuplet;
}

const durationSchema = beatSchema.pick({ value: true, dots: true, tuplet: true });

/** A duration as a beat holds it: its dots always given. */
export type BeatDuration = Duration & { dots: 0 | 1 | 2 };

/** The duration of a beat as stored; undefined when it cannot be read. */
export function durationOf(beat: YBeat): BeatDuration | undefined {
  const duration = parsePlainFields(durationSchema, { value: beat.get("value"), dots: beat.get("dots"), tuplet: beat.get("tuplet") });
  return duration.success ? duration.data : undefined;
}

/** The kind of a part, or undefined when it is not a part or its kind cannot be read (docs/spec/schema.md, section 11). */
export function partKindOf(part: unknown): PartKind | undefined {
  const kind = parsePlain(partKindSchema, part instanceof Y.Map ? part.get("kind") : undefined);
  return kind.success ? kind.data : undefined;
}

/*
 * The lines and voices a part offers, by its kind (docs/spec/commands.md, sections 2 and 3). A
 * part whose kind cannot be read is not drawn: these count it as a staff, as any kind but fretted.
 */

/** The lines the cursor can stand on in a part: its strings when fretted, else the staff positions of a five-line staff with two ledger lines each side. */
export function lineRange(kind: PartKind | undefined, strings: number): { first: number; last: number } {
  return kind === "fretted" ? { first: 1, last: Math.max(strings, 1) } : { first: -4, last: 12 };
}

/**
 * The line the cursor starts on in a part of this kind, the first time it comes there: the first
 * string, the highest, of a fretted part; the middle line of the staff of the others.
 */
export function startLine(kind: PartKind | undefined): number {
  return kind === "fretted" ? 1 : 4;
}

/** How many voices each staff of a part of this kind offers: a fretted part only its first. */
export function voicesOffered(kind: PartKind | undefined): 1 | 2 {
  return kind === "fretted" ? 1 : 2;
}

/** How many staves a part has: as its `staves` say, or as its kind has by default when they cannot be read. */
export function staffCountOf(part: YPart): number {
  const kind = partKindOf(part);
  if (kind === undefined) return 1;
  const staves = parsePlain(partSchemas[kind].shape.staves, part.get("staves"));
  return staves.success ? staves.data.length : KIND_DEFAULTS[kind].staves.length;
}

/** The tuning of a part as reading reads it, the highest string first; empty when its kind or its tuning cannot be read. */
export function tuningOf(part: YPart): readonly number[] {
  const kind = partKindOf(part);
  const tuning = kind === undefined ? undefined : parsePlain(partSchemas[kind].shape.tuning, part.get("tuning"));
  return tuning?.success ? tuning.data : [];
}

/** How many strings a part has, as reading counts them: those of its tuning. */
export function stringCountOf(part: YPart): number {
  return tuningOf(part).length;
}

/**
 * The voices of a bar's content that reading reads (docs/spec/schema.md, section 11), in the
 * order of `voiceKeys`, whatever order the map holds them in: not a voice of a staff the part has
 * not (`isVoiceKey`), nor one stored as something else than a map of beats. Reading, the
 * commands over a bar range and nothing else go through it, so that all see the same voices.
 */
export function readableVoicesIn(voices: Y.Map<unknown>, staves: number): [key: string, voice: YVoice][] {
  return voiceKeys(staves).flatMap((key) => {
    const voice: unknown = voices.get(key);
    return voice instanceof Y.Map ? [[key, voice as YVoice] as [string, YVoice]] : [];
  });
}

/** The voices of a part in a bar that reading reads (`readableVoicesIn`); none when the part has no content for that bar it can read. */
export function readableVoicesOf(part: YPart, barId: string): [key: string, voice: YVoice][] {
  const voices: unknown = contentMapOf(part)?.get(barId);
  return voices instanceof Y.Map ? readableVoicesIn(voices, staffCountOf(part)) : [];
}

/**
 * The content of one bar of a part, every voice of every staff in place: two members writing
 * the first beats of the same voice at once would each make the voice, and one would lose
 * them (docs/adr/0002, addendum).
 */
export function emptyBarContent(staves: number): YBarContent {
  const content: YBarContent = new Y.Map();
  for (const voice of voiceKeys(staves)) content.set(voice, new Y.Map<YBeat>());
  return content;
}
