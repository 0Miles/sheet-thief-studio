// What a beat holds besides its notes and how long it lasts (docs/spec/commands.md, 5.4 and 5.5;
// docs/spec/schema.md, section 6): dynamics, text, chords, lyrics, slurs, hairpins… Each command is one
// transaction, one undo step, and writes only the fields it changes: of two members marking a beat
// at once each keeps their own marking, and on one field the later wins.
import * as Y from "yjs";

import { chordTuning, movedChord, usualShape } from "./chordShapes";
import type { Cursor, Selection } from "./cursor";
import { drumLineOfKey } from "./drums";
import { type BeatMarkings, storeRest } from "./overwrite";
import { positionKey, positionOf } from "./positions";
import { readBeatFields } from "./read";
import {
  type BeatDuration,
  beatFieldFits,
  type ChordSymbolJSON,
  chordSymbolSchema,
  DYNAMICS,
  type GraceJSON,
  type GraceType,
  type Hairpin,
  type KeySignature,
  LOCAL,
  type LyricField,
  MAX_BEAT_TEXT,
  MAX_LYRIC,
  type NoteJSON,
  type PartKind,
  startLine,
  stringOfNoteKey,
  takesWords,
  type VoiceAddress,
} from "./schema";
import { placedIn, selectedVoices } from "./selected";
import { noteBefore } from "./ties";
import { nextOf, writable } from "./values";
import { type Drawn, isRest, notesAt, pitchOfKey, type Placed, readDrawn } from "./voices";

/** A beat as a `BeatChange` sees it. A rest nobody wrote is one like any other. */
export interface SeenBeat {
  kind: PartKind;
  duration: BeatDuration;
  rest: boolean;
  /** Its notes as read. */
  notes: Readonly<Record<string, NoteJSON>>;
  markings: BeatMarkings;
  /** The key in force in its bar. */
  keySig: KeySignature;
  /** What the chord diagrams of its part are for (`chordTuning`). */
  chordTuning: readonly number[];
  /**
   * Whether a slur can go on from it: at the cursor, it and what is drawn after it have notes; in a
   * selection, a note is at it or before it and another after it, among what is selected of its voice.
   */
  joined: boolean;
}

/** What a `BeatChange` writes on a beat: a value puts a marking there, null takes it away. */
export interface BeatWrite {
  set: { [F in keyof BeatMarkings]?: NonNullable<BeatMarkings[F]> | null };
}

/**
 * A change a key makes to whole beats (docs/spec/commands.md, 5.4), on the cursor's beat or on every
 * beat of a selection. As with `NoteToggle`, what the beats are to become is decided once, from
 * every beat seen, then each beat is changed to it.
 */
export interface BeatChange<D> {
  /** The marking it changes: over a selection, the beats of parts whose kind has not got it are neither seen nor changed. */
  field?: keyof BeatMarkings;
  /** Whether it goes over a stretch of time: over a selection, the rests nobody wrote are seen too, so that nothing breaks it off. */
  overRests?: true;
  /**
   * Whether it holds from its beat on: over a selection, only the beat each voice starts with is seen
   * and changed, its first note; where no notes are selected, its first rest.
   */
  fromStart?: true;
  decide(seen: readonly SeenBeat[]): D;
  /**
   * What to write on a beat to make it `decided`; null when there is nothing to write (unlike
   * `NoteToggle.turn`, whose null removes a note: a beat is never removed here).
   */
  turn(beat: SeenBeat, decided: D): BeatWrite | null;
}

/** How a `BeatChange` sees what is drawn at a slot. */
function seenBeat(drawn: Drawn, placed: Placed, joined: boolean): SeenBeat {
  const { bar, slot } = placed;
  const { kind } = bar.reader;
  const { value, dots, tuplet, ...markings } = readBeatFields(kind, bar.reader.strings, slot.beat) ?? slot.duration;
  const notes = Object.fromEntries(notesAt(placed).map(({ key, seen }) => [key, seen]));
  return {
    kind,
    duration: tuplet === undefined ? { value, dots } : { value, dots, tuplet },
    rest: isRest(placed),
    notes,
    markings,
    keySig: drawn.keySig(bar.barId),
    chordTuning: chordTuning(bar.reader),
    joined,
  };
}

/**
 * Change beats as decided, in one transaction; none when nothing changes, or when a write nests
 * deeper than a value may (#102: every write or none). A write that sets a field the kind of its part
 * has not is left out. A marking put on a rest nobody wrote stores the rest first.
 */
function writeBeats<D>(doc: Y.Doc, drawn: Drawn, beats: readonly { placed: Placed; joined: boolean }[], change: BeatChange<D>): void {
  const seen = beats
    .filter(({ placed }) => change.field === undefined || beatFieldFits(change.field, placed.bar.reader.kind))
    .map(({ placed, joined }) => ({ placed, read: seenBeat(drawn, placed, joined) }));
  if (seen.length === 0) return;
  const decided = change.decide(seen.map(({ read }) => read));
  const writes: { placed: Placed; set: [string, unknown][] }[] = [];
  for (const { placed, read } of seen) {
    const turned = writable(change.turn(read, decided)?.set);
    if (turned === undefined) return;
    const set = Object.entries(turned[0] ?? {}).filter(([, value]) => value !== undefined && (value !== null || placed.slot.beat !== undefined));
    if (set.length > 0 && set.every(([field]) => beatFieldFits(field, read.kind))) writes.push({ placed, set });
  }
  if (writes.length === 0) return;
  doc.transact(() => {
    for (const { placed, set } of writes) {
      const beat = placed.slot.beat ?? storeRest(placed, Object.fromEntries(set) as BeatMarkings);
      for (const [field, value] of set) {
        if (value === null) beat.delete(field);
        else beat.set(field, value);
      }
    }
  }, LOCAL);
}

/** What is drawn at the cursor, a beat or a rest; none in an empty second voice. */
function drawnAt(drawn: Drawn, cursor: Cursor): Placed | undefined {
  const placed = drawn.at(cursor);
  return placed?.slot.drawn ? placed : undefined;
}

/** Change what is drawn at the cursor, one command; nothing where nothing is. The cursor stays. */
export function changeBeatAt<D>(doc: Y.Doc, cursor: Cursor, change: BeatChange<D>): Cursor {
  const drawn = readDrawn(doc);
  const placed = drawnAt(drawn, cursor);
  if (placed === undefined) return cursor;
  const after = drawn.after(placed.bar, placed.slot.at);
  writeBeats(doc, drawn, [{ placed, joined: !isRest(placed) && after !== undefined && !isRest(after) }], change);
  return cursor;
}

/** Change the beats at some places, one command, decided once from all of them: those a mark is on, so a slur can go on from each. */
export function changeBeatsAt<D>(doc: Y.Doc, places: readonly (VoiceAddress & { at: string })[], change: BeatChange<D>): void {
  const drawn = readDrawn(doc);
  writeBeats(
    doc,
    drawn,
    places.flatMap((place) => drawn.at(place) ?? []).map((placed) => ({ placed, joined: true })),
    change,
  );
}

/**
 * Change every beat of a selection, or the one each voice starts with (`fromStart`), one command,
 * decided once from all of them. The rests nobody wrote count only for a change that goes over time
 * (`overRests`), or when nothing else is there. The cursor stays.
 */
export function changeBeatsOnSelection<D>(doc: Y.Doc, selection: Selection, cursor: Cursor, change: BeatChange<D>): Cursor {
  const drawn = readDrawn(doc);
  const voices = selectedVoices(doc, drawn, selection).map((voice) => {
    const placed = placedIn(voice);
    const notes = placed.flatMap((each, index) => (isRest(each) ? [] : [index]));
    const [first = Infinity] = notes;
    const last = notes.at(-1) ?? -Infinity;
    return placed.map((each, index) => ({ placed: each, joined: index >= first && index < last }));
  });
  if (change.fromStart) {
    const firsts = (of: (placed: Placed) => boolean) => voices.flatMap((beats) => beats.filter(({ placed }) => of(placed)).slice(0, 1));
    const starts = [(placed: Placed) => !isRest(placed), (placed: Placed) => placed.slot.beat !== undefined, () => true].map(firsts);
    writeBeats(doc, drawn, starts.find((found) => found.length > 0) ?? [], change);
    return cursor;
  }
  const beats = voices.flat();
  const stored = beats.filter(({ placed }) => placed.slot.beat !== undefined);
  writeBeats(doc, drawn, change.overRests || stored.length === 0 ? beats : stored, change);
  return cursor;
}

/**
 * A beat marking that steps through `values` and back to none: every beat to the value after the
 * one of the first beat seen.
 */
function markingCycle<F extends "stroke" | "dynamic">(field: F, values: readonly NonNullable<BeatMarkings[F]>[]): BeatChange<NonNullable<BeatMarkings[F]> | null> {
  return {
    field,
    decide: (seen) => nextOf(values, seen[0]?.markings[field] ?? undefined) ?? null,
    turn: ({ markings }, next) => ((markings[field] ?? null) === next ? null : { set: { [field]: next } }),
  };
}

/** Shift+U: the beat strummed down, then up, then not at all. Fretted parts only. */
export const strokeCycle: BeatChange<"down" | "up" | null> = markingCycle("stroke", ["down", "up"]);

/** The beat's dynamic, pp to ff, then none. */
export const dynamicCycle: BeatChange<NonNullable<BeatMarkings["dynamic"]> | null> = { ...markingCycle("dynamic", DYNAMICS), fromStart: true };

/** This dynamic, or none (null): it holds until the next one, so over a selection it goes where each voice starts. */
export function setDynamic(dynamic: NonNullable<BeatMarkings["dynamic"]> | null): BeatChange<void> {
  return {
    field: "dynamic",
    fromStart: true,
    decide: () => undefined,
    turn: ({ markings }) => ((markings.dynamic ?? null) === dynamic ? null : { set: { dynamic } }),
  };
}

/** Shift+J: the beat slapped, then popped, then neither; never both (docs/spec/schema.md, section 6). Fretted parts only. */
export const slapPopCycle: BeatChange<"slap" | "pop" | null> = {
  field: "slap",
  decide: (seen) => nextOf(["slap", "pop"] as const, (seen[0] && slapPopOf(seen[0].markings)) ?? undefined) ?? null,
  turn: ({ markings }, next) => (slapPopOf(markings) === next ? null : { set: { slap: next === "slap" || null, pop: next === "pop" || null } }),
};

/** Whether a beat, as read, is slapped or popped (reading keeps slap only when it has both). */
function slapPopOf({ slap, pop }: BeatMarkings): "slap" | "pop" | null {
  return slap ? "slap" : pop ? "pop" : null;
}

/** A fermata on every beat, or off when all of them have one. */
export const fermataToggle: BeatChange<boolean> = {
  field: "fermata",
  decide: (seen) => seen.some(({ markings }) => !markings.fermata),
  turn: ({ markings }, on) => ((markings.fermata === true) === on ? null : { set: { fermata: on || null } }),
};

/** Every beat, the rests too, under a hairpin of this kind, or under none when all of them are. */
export function hairpinToggle(kind: Hairpin): BeatChange<Hairpin | null> {
  return {
    field: "hairpin",
    overRests: true,
    decide: (seen) => (seen.every(({ markings }) => markings.hairpin === kind) ? null : kind),
    turn: ({ markings }, next) => ((markings.hairpin ?? null) === next ? null : { set: { hairpin: next } }),
  };
}

/**
 * A slur from the first note selected of each voice to its last, over the rests between them; at
 * the cursor, to the note after it. Off when it is there already, but for one from the last note,
 * which goes on out of the selection; where none can be, off as well.
 */
export const slurToggle: BeatChange<"on" | "off" | "allOff"> = {
  field: "slur",
  overRests: true,
  decide(seen) {
    const joined = seen.filter((beat) => beat.joined);
    if (joined.length === 0) return "allOff";
    return joined.some(({ markings }) => !markings.slur) ? "on" : "off";
  },
  turn({ joined, markings }, decided) {
    if (decided === "on") return joined && !markings.slur ? { set: { slur: true } } : null;
    return markings.slur && (joined || decided === "allOff") ? { set: { slur: null } } : null;
  },
};

/** How high a note is on its beat, to find the top one: by its pitch, its string, or the line of its drum piece. */
function heightOf(kind: PartKind, key: string): number {
  if (kind === "pitched") return pitchOfKey(key);
  return -((kind === "fretted" ? stringOfNoteKey(key) : drumLineOfKey(key)) ?? Infinity);
}

/** The top note of a beat, its pitch or fret only, as a new grace chord has it. */
function topNote({ kind, notes }: SeenBeat): GraceJSON["notes"] {
  const [top] = Object.entries(notes).sort(([a], [b]) => heightOf(kind, b) - heightOf(kind, a));
  if (top === undefined) return {};
  const [key, { fret, spell, dead }] = top;
  return { [key]: { ...(fret !== undefined && { fret }), ...(spell !== undefined && { spell }), ...(dead && { dead }) } };
}

/**
 * A grace chord of this type before every beat with notes, or none when all of them have one: a new
 * one is the top note of its beat, for the member to change; one of the other type keeps its notes.
 */
export function graceToggle(type: GraceType): BeatChange<boolean> {
  return {
    field: "grace",
    decide: (seen) => seen.some(({ rest, markings }) => !rest && markings.grace?.type !== type),
    turn(beat, on) {
      const { grace } = beat.markings;
      if (!on) return grace === undefined ? null : { set: { grace: null } };
      return beat.rest || grace?.type === type ? null : { set: { grace: { type, notes: grace?.notes ?? topNote(beat) } } };
    },
  };
}

/** The text over a beat (docs/spec/commands.md, 5.5): this text, or none for an empty one. */
function beatText(text: string): BeatChange<void> {
  return {
    field: "text",
    decide: () => undefined,
    turn: ({ markings }) => ((markings.text ?? "") === text ? null : { set: { text: text === "" ? null : text } }),
  };
}

/**
 * Put a text over the beat of the cursor (never read nor transposed: a chord is `setChord`'s), one
 * command; an empty text takes it away. False, and nothing set, for a text longer than
 * `MAX_BEAT_TEXT` (docs/spec/schema.md, section 13).
 */
export function setText(doc: Y.Doc, cursor: Cursor, text: string): boolean {
  if (text.length > MAX_BEAT_TEXT) return false;
  changeBeatAt(doc, cursor, beatText(text));
  return true;
}

/** The text over the beat of the cursor, empty for none; null where nothing is drawn. */
export function textAt(doc: Y.Doc, cursor: Cursor): string | null {
  const markings = markingsAt(doc, cursor);
  return markings && (markings.text ?? "");
}

/** The markings of the beat of the cursor; null where nothing is drawn. */
function markingsAt(doc: Y.Doc, cursor: Cursor): BeatMarkings | null {
  const drawn = readDrawn(doc);
  const placed = drawnAt(drawn, cursor);
  return placed === undefined ? null : seenBeat(drawn, placed, false).markings;
}

/** Whether two chord symbols are one and the same, name and diagram. */
function sameChord(a: ChordSymbolJSON | undefined, b: ChordSymbolJSON | undefined): boolean {
  const written = (chord: ChordSymbolJSON | undefined) => chord && [chord.name, chord.diagram && [chord.diagram.frets, chord.diagram.firstFret, chord.diagram.barres ?? []]];
  return JSON.stringify(written(a)) === JSON.stringify(written(b));
}

/**
 * Put a chord symbol over the beat of the cursor (docs/spec/commands.md, 5.5), one command, whole:
 * its name as given (`normalChordName` and `renamedChord` make it from what is typed) and its
 * diagram; null takes it away. False, and nothing written, for one the document cannot hold
 * (docs/spec/schema.md, 6.1), on drums, and where nothing is drawn. The same again writes nothing.
 */
export function setChord(doc: Y.Doc, cursor: Cursor, chord: ChordSymbolJSON | null): boolean {
  const read = chord === null ? null : chordSymbolSchema.safeParse(chord).data;
  const placed = drawnAt(readDrawn(doc), cursor);
  if (read === undefined || placed === undefined || !takesWords(placed.bar.reader.kind)) return false;
  changeBeatAt<void>(doc, cursor, {
    field: "chord",
    decide: () => undefined,
    turn: ({ markings }) => (sameChord(markings.chord, read ?? undefined) ? null : { set: { chord: read } }),
  });
  return true;
}

/** The chord symbol over the beat of the cursor, undefined for none; null where nothing is drawn. */
export function chordAt(doc: Y.Doc, cursor: Cursor): ChordSymbolJSON | null | undefined {
  const markings = markingsAt(doc, cursor);
  return markings && markings.chord;
}

/** Every chord symbol a semitone up (1) or down (−1), in the key of its bar, its diagram with it (`movedChord`); a name that is not understood stays. */
export function moveChords(by: 1 | -1): BeatChange<void> {
  return {
    field: "chord",
    decide: () => undefined,
    turn({ kind, markings: { chord }, keySig, chordTuning: tuning }) {
      if (chord === undefined || !takesWords(kind)) return null;
      const moved = movedChord(chord, by, keySig, tuning);
      return sameChord(moved, chord) ? null : { set: { chord: moved } };
    },
  };
}

/** The chord of a beat as `toggleDiagrams` sees it: undefined when it can have no diagram, neither one of its own that is shown nor one for its name. */
function shownChord({ kind, markings: { chord }, chordTuning: tuning }: SeenBeat): { chord: ChordSymbolJSON; shown: boolean } | undefined {
  if (chord === undefined || !takesWords(kind)) return undefined;
  const shown = chord.diagram?.frets.length === tuning.length;
  return shown || usualShape(chord.name, tuning) !== undefined ? { chord, shown } : undefined;
}

/**
 * The diagram off every chord symbol, or, when one is without, the most usual one of its name on
 * each that is (`usualShape`). One whose name has none on its part's strings is left as it is, and
 * does not count. A diagram that is not shown, for other strings, is none.
 */
export function toggleDiagrams(): BeatChange<boolean> {
  return {
    field: "chord",
    decide: (seen) => seen.some((beat) => shownChord(beat)?.shown === false),
    turn(beat, on) {
      const found = shownChord(beat);
      if (found === undefined || found.shown === on) return null;
      const diagram = on ? usualShape(found.chord.name, beat.chordTuning) : undefined;
      return { set: { chord: { name: found.chord.name, ...(diagram && { diagram }) } } };
    },
  };
}

/**
 * Put a syllable on the beat of the cursor, in a verse, one command (lyrics mode,
 * docs/spec/keymap.md, 6.2): as typed, a `-` at its end too (the word goes on); an empty one is a
 * melisma, the syllable before held on; null takes the lyric away. False, and nothing set, for one
 * longer than `MAX_LYRIC` (docs/spec/schema.md, section 13), and on drums, which are not sung. The
 * same syllable again writes nothing.
 */
export function setLyric(doc: Y.Doc, cursor: Cursor, lyric: string | null, field: LyricField = "lyric"): boolean {
  const kind = readDrawn(doc).at(cursor)?.bar.reader.kind;
  if ((lyric !== null && lyric.length > MAX_LYRIC) || (kind !== undefined && !takesWords(kind))) return false;
  changeBeatAt<void>(doc, cursor, {
    field,
    decide: () => undefined,
    turn: ({ markings }) => ((markings[field] ?? null) === lyric ? null : { set: { [field]: lyric } }),
  });
  return true;
}

/** The syllable of a verse on the beat of the cursor, empty for none or a melisma; null where nothing is drawn. */
export function lyricAt(doc: Y.Doc, cursor: Cursor, field: LyricField = "lyric"): string | null {
  const markings = markingsAt(doc, cursor);
  return markings && (markings[field] ?? "");
}

/**
 * The beats a text is spread over, in order: those of the cursor's voice from the cursor on, or
 * those a selection has of the voice it started in. Only where a note begins: a rest is not sung,
 * and a beat with only notes tied on from before holds the syllable before, but for the cursor's own
 * when the member writes on it (`onTied`: the box of lyrics mode is there). None on drums.
 */
function sungBeats(doc: Y.Doc, drawn: Drawn, from: Cursor | Selection, onTied: boolean): Placed[] {
  let placed: Placed[];
  if ("kind" in from) {
    placed = selectedVoices(doc, drawn, from)
      .filter(({ partId, voice }) => partId === from.anchorPartId && voice === from.anchorVoice)
      .flatMap(placedIn);
  } else {
    const own = drawn.barIds.indexOf(from.barId);
    const start = positionOf(from.at) ?? 0;
    placed = (own < 0 ? [] : drawn.barIds.slice(own)).flatMap((barId) => {
      const bar = drawn.bar({ ...from, barId });
      if (bar === undefined) return [];
      return drawn
        .slots(bar)
        .filter((slot) => barId !== from.barId || slot.at >= start)
        .map((slot) => ({ bar, slot }));
    });
  }
  const isOwn = ({ bar, slot }: Placed) => !("kind" in from) && bar.barId === from.barId && slot.at === positionOf(from.at);
  const isStruck = (each: Placed) => notesAt(each).some((note) => noteBefore(drawn, note) === undefined);
  return placed.filter((each) => takesWords(each.bar.reader.kind) && !isRest(each) && ((onTied && isOwn(each)) || isStruck(each)));
}

/** How many syllables `spreadLyrics` has beats for from here. */
export function countSung(doc: Y.Doc, from: Cursor | Selection, onTied = false): number {
  return sungBeats(doc, readDrawn(doc), from, onTied).length;
}

/** The first of the beats `spreadLyrics` goes over from here; null when there is none. */
export function firstSung(doc: Y.Doc, from: Cursor | Selection): Cursor | null {
  return placeOf(sungBeats(doc, readDrawn(doc), from, false)[0], from);
}

/** A beat of `sungBeats` as a cursor. */
function placeOf(placed: Placed | undefined, from: Cursor | Selection): Cursor | null {
  if (placed === undefined) return null;
  const { bar, slot } = placed;
  return { partId: bar.partId, barId: bar.barId, voice: bar.voice, at: positionKey(slot.at), line: "kind" in from ? startLine(bar.reader.kind) : from.line };
}

/**
 * Put syllables (`splitLyrics`) one by one on the beats sung from here (`sungBeats`), in a verse,
 * one command: each in the place of the one there, the beats after the last left as they are. Tells
 * how many found a beat, how many are left over, the last beat written, and the next one to go on
 * at; null when there is none. Nothing is written when one is longer than `MAX_LYRIC`. With `onTied`
 * the first goes on the cursor's own beat, though it only holds on what is tied to it.
 */
export function spreadLyrics(doc: Y.Doc, from: Cursor | Selection, syllables: readonly string[], field: LyricField = "lyric", onTied = false): { written: number; left: number; last: Cursor | null; next: Cursor | null } {
  const drawn = readDrawn(doc);
  const sung = sungBeats(doc, drawn, from, onTied);
  const written = syllables.some((syllable) => syllable.length > MAX_LYRIC) ? 0 : Math.min(sung.length, syllables.length);
  writeBeats<Map<SeenBeat, string>>(
    doc,
    drawn,
    sung.slice(0, written).map((placed) => ({ placed, joined: false })),
    {
      field,
      decide: (seen) => new Map(seen.map((beat, index) => [beat, syllables[index]!])),
      turn(beat, decided) {
        const syllable = decided.get(beat)!;
        return beat.markings[field] === syllable ? null : { set: { [field]: syllable } };
      },
    },
  );
  return { written, left: syllables.length - written, last: placeOf(sung[written - 1], from), next: placeOf(sung[written], from) };
}

/**
 * Where lyrics mode goes from the cursor (docs/spec/keymap.md, 6.2): the next beat of its voice
 * that is sung (not a rest), in its bar or a later one; with `from` `"here"`, the cursor's own beat
 * when it is sung. Null when there is none, or the cursor's part or bar is gone: lyrics mode ends.
 */
export function sungBeatFrom(doc: Y.Doc, cursor: Cursor, from: "here" | "next"): Cursor | null {
  const drawn = readDrawn(doc);
  const own = drawn.barIds.indexOf(cursor.barId);
  const at = positionOf(cursor.at) ?? 0;
  if (own < 0) return null;
  for (const barId of drawn.barIds.slice(own)) {
    const address = { ...cursor, barId };
    const bar = drawn.bar(address);
    if (bar === undefined) continue;
    const start = barId !== cursor.barId ? 0 : from === "here" ? at : at + 1;
    const sung = drawn.slots(address).find((slot) => slot.at >= start && !isRest({ bar, slot }));
    if (sung !== undefined) return { ...address, at: positionKey(sung.at) };
  }
  return null;
}
