// What the selection, or else the beat at the cursor, holds: what the note toolbar presses, the
// palette offers and the properties panel shows (docs/spec/views.md, 3.2).
import type { InputState } from "@studio/score-editor";
import {
  barLength,
  type BarJSON,
  beatFieldFits,
  type BeatJSON,
  type ChordSymbolJSON,
  chordTuning,
  type Cursor,
  defaultSpelling,
  diagramFor,
  drawnAccidentalOf,
  drumLineOfKey,
  durationLasting,
  type FilledBeat,
  filledBeats,
  type GraceType,
  type KeySignature,
  keySigAt,
  lengthOf,
  lineOfPitch,
  LYRIC_FIELDS,
  type LyricField,
  noteFieldFits,
  type NoteJSON,
  noteSchema,
  type NoteValue,
  type PartJSON,
  type PartKind,
  type PitchedClef,
  positionOf,
  type ScoreJSON,
  type Selection,
  selectionRange,
  splitLength,
  staffAndVoiceOf,
  stringOfNoteKey,
  takesWords,
  type TupletRatio,
  usualShape,
  voiceKey,
} from "@studio/score-model";

/** A field that differs between the things selected. */
export const MIXED = "mixed";
export type Mixed = typeof MIXED;

/** What a field is in everything selected: its value, undefined where none has it, or `MIXED`. */
export type Common<T> = T | undefined | Mixed;

/** Of the notes selected: the one on the cursor's line, or every note of a selection. */
export interface SelectedNotes {
  count: number;
  /** The one note's key ("s2", "n61", "p38"); undefined for more than one. */
  key: string | undefined;
  /** Each field of a note, over the notes of the parts that can have it. */
  fields: { [Field in keyof NoteJSON]-?: Common<NonNullable<NoteJSON[Field]>> };
}

/**
 * The marks and texts of a beat the interface shows; of a grace chord, only which kind it is. A
 * chord symbol has the diagram drawn with it, not one for other strings than its part's; `diagrams`,
 * that it shows one: what `chordDiagrams` goes by, which leaves out a name no shape is known for.
 */
type BeatMarks = { [Field in "stroke" | "dynamic" | "slap" | "pop" | "chord" | "text" | LyricField | "fermata" | "hairpin" | "slur"]: NonNullable<BeatJSON[Field]> } & { grace: GraceType; diagrams: true };

export type BeatPlace = Omit<Cursor, "line">;

/**
 * Of the beats selected: the cursor's, or every drawn beat of a selection, rests too. Its `fields`
 * are those of the beats a command on that field goes by, so that a button is pressed when the
 * command would take the mark away: the rests nobody wrote count only under a hairpin, or when
 * nothing else is selected; a dynamic is on the note each voice starts with; a slur goes on from every beat but the last note; a grace chord stands
 * before notes only; and the parts that cannot have the mark are left out.
 */
export interface SelectedBeats {
  count: number;
  /** Where the one beat is, which need not be where the cursor is; undefined for more than one. */
  place: BeatPlace | undefined;
  /** Where the chord is that a dialog on them is of: the first with a chord symbol, else the first that can have one; undefined on drums. */
  chordPlace: BeatPlace | undefined;
  value: NoteValue | Mixed;
  dots: 0 | 1 | 2 | Mixed;
  /** Its ratio only: two tuplets of one kind read as one. */
  tuplet: Common<TupletRatio>;
  /** Every one of them is a rest. */
  rest: boolean;
  /** The text of several beats can read as `MIXED` by chance: ask for it of one beat only. */
  fields: { [Field in keyof BeatMarks]: Common<BeatMarks[Field]> };
}

export interface SelectedSummary {
  /** The kind of the parts selected; null for parts of different kinds, or no cursor. */
  kind: PartKind | null;
  /** The part, when only one is selected. */
  partId: string | null;
  voice: 0 | 1;
  /** Bars selected whole, from the panel's point of view: 0 when beats are. */
  barCount: number;
  beats: SelectedBeats | null;
  /** Null when no note is selected. */
  notes: SelectedNotes | null;
}

/** The same with what only the editor session knows. */
export interface SelectedNow extends SelectedSummary {
  /** Whether T would untie the notes (`EditorSession.tied`). */
  tied: boolean;
  /** What the next note gets, in input mode: there a length, a dot or an accidental chosen is its, not that of the beat shown. Null in normal mode. */
  next: InputState | null;
}

/** What of a member's presence says what is selected. */
export interface Chosen {
  cursor: Cursor | null;
  selection: Selection | null;
}

/** A beat drawn, and its part. */
interface Shown {
  part: PartJSON;
  beat: FilledBeat;
  /** Whether a slur can go on from it: a note is at it or before it and another after it, among what is selected of its voice. */
  joined: boolean;
  /** Which voice of which staff it is in. */
  line: string;
  place: BeatPlace;
}

/** A note drawn, and the kind of its part. */
interface ShownNote {
  kind: PartKind;
  key: string;
  note: NoteJSON;
}

const NOTE_FIELDS = Object.keys(noteSchema.shape) as (keyof NoteJSON)[];

const NOTHING: SelectedSummary = { kind: null, partId: null, voice: 0, barCount: 0, beats: null, notes: null };

/**
 * What is selected in a score as it is drawn: the selection, or without one (or once what it starts
 * or ends on is gone) what is at the cursor, its beat and the note on its line. All null when the
 * cursor is nowhere.
 */
export function selectedSummary(score: ScoreJSON | null, { cursor, selection }: Chosen): SelectedSummary {
  if (score === null || cursor === null) return NOTHING;
  const voice = staffAndVoiceOf(cursor.voice)[1] === 1 ? 1 : 0;
  return (selection && ofSelection(score, selection, voice)) ?? ofCursor(score, cursor, voice) ?? NOTHING;
}

/** What is at the cursor; null when its part or its bar is gone. */
function ofCursor(score: ScoreJSON, cursor: Cursor, voice: 0 | 1): SelectedSummary | null {
  const part = score.parts.find(({ id }) => id === cursor.partId);
  const bar = score.bars.find(({ id }) => id === cursor.barId);
  if (part === undefined || bar === undefined) return null;
  // The beat that holds the cursor's time: it starts there, but for the moment until the session
  // has settled its cursor. None in an empty second voice, nor after the last beat of a pickup bar.
  const at = positionOf(cursor.at) ?? 0;
  const beat = drawnIn(part, bar, cursor.voice)
    .filter((each) => startOf(each) <= at && at < startOf(each) + lengthOf(each))
    .at(-1);
  const about = { kind: part.kind, partId: part.id, voice, barCount: 0 };
  if (beat === undefined) return { ...about, beats: null, notes: null };
  const keySig = keySigAt(score, bar.id);
  const onLine = Object.entries(beat.notes).filter(([key, note]) => lineOf(part, cursor.voice, key, note, keySig) === cursor.line);
  return { ...about, beats: beatsOf([{ part, beat, joined: true, line: cursor.voice, place: { partId: part.id, barId: bar.id, voice: cursor.voice, at: beat.at } }]), notes: notesOf(onLine.map(([key, note]) => ({ kind: part.kind, key, note }))) };
}

/** What a selection holds, every voice of its staves; null once what it starts or ends on is gone. */
function ofSelection(score: ScoreJSON, selection: Selection, voice: 0 | 1): SelectedSummary | null {
  const range = selectionRange(score, selection);
  if (range === null) return null;
  const partIds = new Set(range.staves.map(({ partId }) => partId));
  const parts = new Map(score.parts.filter(({ id }) => partIds.has(id)).map((part) => [part.id, part]));
  const bars = score.bars.filter(({ id }) => range.barIds.includes(id));
  const from = positionOf(range.from.at) ?? 0;
  const to = positionOf(range.to.at) ?? 0;
  const shown = range.staves.flatMap(({ partId, staff }) =>
    [0, 1].flatMap((voiceIndex) => {
      const part = parts.get(partId)!;
      const beats = bars.flatMap((bar, index) => {
        const first = index === 0 ? from : 0;
        // Up to the end of the bar is all of it, beats past its end too.
        const last = index < bars.length - 1 || to >= barLength(bar.timeSig) ? Infinity : to;
        return drawnIn(part, bar, voiceKey(staff, voiceIndex)).flatMap((beat) => (startOf(beat) >= first && startOf(beat) < last ? [{ barId: bar.id, beat }] : []));
      });
      const sounding = beats.flatMap(({ beat }, index) => (isRest(beat) ? [] : [index]));
      const [firstNote = Infinity] = sounding;
      const lastNote = sounding.at(-1) ?? -Infinity;
      return beats.map(({ barId, beat }, index): Shown => ({
        part,
        beat,
        joined: index >= firstNote && index < lastNote,
        line: `${partId} ${staff}:${voiceIndex}`,
        place: { partId, barId, voice: voiceKey(staff, voiceIndex), at: beat.at },
      }));
    }),
  );
  const kinds = new Set([...parts.values()].map(({ kind }) => kind));
  const notes = shown.flatMap(({ part, beat }) => Object.entries(beat.notes).map(([key, note]): ShownNote => ({ kind: part.kind, key, note })));
  return {
    kind: kinds.size === 1 ? [...kinds][0]! : null,
    partId: partIds.size === 1 ? [...partIds][0]! : null,
    voice,
    barCount: selection.kind === "bars" ? bars.length : 0,
    beats: beatsOf(shown),
    notes: notesOf(notes),
  };
}

const startOf = (beat: BeatJSON): number => positionOf(beat.at) ?? 0;

const isRest = (beat: BeatJSON): boolean => Object.keys(beat.notes).length === 0;

/** What is drawn in a voice of a bar: its beats, the rests between them, and in an empty first voice the rest of the whole bar. */
function drawnIn(part: PartJSON, bar: BarJSON, voice: string): FilledBeat[] {
  const beats = part.content[bar.id]?.[voice] ?? [];
  if (beats.length > 0) return filledBeats(beats, bar);
  if (staffAndVoiceOf(voice)[1] !== 0) return [];
  const length = barLength(bar.timeSig);
  // A bar no one value lasts as long as, such as 5/4, by the first of the values it is written with, as the commands take it.
  const duration = durationLasting(length) ?? splitLength(0, length, bar.timeSig)[0]?.duration;
  return duration === undefined ? [] : [{ at: "0", ...duration, notes: {}, gap: true }];
}

/** The line a note is drawn on, as `Cursor.line` counts them; undefined for a drum piece the interface does not offer. */
function lineOf(part: PartJSON, voice: string, key: string, note: NoteJSON, keySig: KeySignature | undefined): number | undefined {
  if (part.kind === "fretted") return stringOfNoteKey(key);
  if (part.kind === "percussion") return drumLineOfKey(key);
  const clef = (part.staves[staffAndVoiceOf(voice)[0]]?.clef ?? "treble") as PitchedClef;
  return keySig && lineOfPitch(clef, pitchOf(key), note.spell, keySig);
}

function beatsOf(shown: readonly Shown[]): SelectedBeats | null {
  const [first] = shown;
  if (first === undefined) return null;
  const stored = shown.filter(({ beat }) => !beat.gap);
  const marked = stored.length > 0 ? stored : shown;
  const joined = shown.filter((each) => each.joined);
  const sounding = shown.filter(({ beat }) => !isRest(beat));
  // The first beat of each voice, by its notes if any are selected.
  const starts = [...new Map([...(sounding.length > 0 ? sounding : marked)].reverse().map((each) => [each.line, each])).values()];
  /** What the beats a mark can be on have of it. */
  const over = <Field extends keyof BeatMarks & keyof BeatJSON>(field: Field, beats: readonly Shown[] = marked) =>
    commonOf(beats.filter(({ part }) => offered(field, part.kind)).map(({ beat }) => beat[field])) as Common<NonNullable<BeatJSON[Field]>>;
  const worded = shown.filter(({ part }) => takesWords(part.kind));
  const chords = marked.filter(({ part }) => takesWords(part.kind)).map(({ part, beat }) => ({ part, chord: beat.chord && drawnChord(beat.chord, part) }));
  return {
    count: shown.length,
    place: shown.length === 1 ? first.place : undefined,
    chordPlace: (worded.find(({ beat }) => beat.chord !== undefined) ?? worded[0])?.place,
    value: commonOf(shown.map(({ beat }) => beat.value)) ?? first.beat.value,
    // As the dots' own command goes: it takes them off when all the beats written have them.
    dots: commonOf(marked.map(({ beat }) => beat.dots)) ?? first.beat.dots,
    tuplet: commonOf(shown.map(({ beat: { tuplet } }) => tuplet && { actual: tuplet.actual, normal: tuplet.normal })),
    rest: sounding.length === 0,
    fields: {
      stroke: over("stroke"),
      dynamic: over("dynamic", starts),
      slap: over("slap"),
      pop: over("pop"),
      chord: commonOf(chords.map(({ chord }) => chord)),
      diagrams: commonOf(chords.flatMap(({ part, chord }) => (chord === undefined || (chord.diagram ?? usualShape(chord.name, chordTuning(part))) === undefined ? [] : [chord.diagram && (true as const)]))),
      text: over("text"),
      lyric: over("lyric"),
      lyric2: over("lyric2"),
      lyric3: over("lyric3"),
      lyric4: over("lyric4"),
      fermata: over("fermata"),
      hairpin: over("hairpin", shown),
      slur: over("slur", joined.length > 0 ? joined : shown),
      grace: commonOf(sounding.map(({ beat }) => beat.grace?.type)),
    },
  };
}

/** The lyrics, which any part may hold, drums of a file among them, though they are offered none (`takesWords`). */
const LYRICS: ReadonlySet<string> = new Set(LYRIC_FIELDS);
const offered = (field: string, kind: PartKind): boolean => (LYRICS.has(field) ? takesWords(kind) : beatFieldFits(field, kind));

/** A chord symbol as its part shows it (`diagramFor`). */
function drawnChord(chord: ChordSymbolJSON, part: PartJSON): ChordSymbolJSON {
  const diagram = diagramFor(chord, part);
  return { name: chord.name, ...(diagram && { diagram }) };
}

function notesOf(shown: readonly ShownNote[]): SelectedNotes | null {
  if (shown.length === 0) return null;
  const fields = Object.fromEntries(NOTE_FIELDS.map((field) => [field, commonOf<unknown>(shown.filter(({ kind }) => noteFieldFits(field, kind)).map(({ note }) => note[field]))]));
  return { count: shown.length, key: shown.length === 1 ? shown[0]!.key : undefined, fields: fields as SelectedNotes["fields"] };
}

/** The value all of these have, undefined when none has one. */
function commonOf<T>(values: readonly T[]): T | undefined | Mixed {
  const [first] = values;
  return values.every((value) => same(value, first)) ? first : MIXED;
}

/** Whether two values of a field are the same: plain ones, or a tuplet, a bend or a chord symbol, all of whose own values are. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  const fields = Object.entries(a);
  return fields.length === Object.keys(b).length && fields.every(([field, value]) => same(value, (b as Record<string, unknown>)[field]));
}

/** The pitch a pitched note's key names: "n61" is 61. */
const pitchOf = (key: string): number => Number(key.slice(1));

/** The sharps or flats a pitched note is written with, below 0 for flats. */
export function alterOf(key: string, spell: string | undefined, keySig: KeySignature): number {
  return drawnAccidentalOf(pitchOf(key), spell) ?? drawnAccidentalOf(pitchOf(key), defaultSpelling(pitchOf(key), keySig)) ?? 0;
}

/** The name of a pitched note as it is written, middle C being C4: "F♯4", "B♭3", "B♯3" for the pitch of C4. */
export function noteName(key: string, spell: string | undefined, keySig: KeySignature): string {
  const alter = alterOf(key, spell, keySig);
  // The white key it is written on.
  const natural = pitchOf(key) - alter;
  return `${defaultSpelling(natural, keySig)[0]}${(alter < 0 ? "♭" : "♯").repeat(Math.abs(alter))}${Math.floor(natural / 12) - 1}`;
}
