// The voices of a document as they are drawn, which is how the commands and the cursor see them:
// the beats reading keeps, and the rests where nothing is written (docs/adr/0007). The model's own.
import * as Y from "yjs";

import { drumLineOfKey } from "./drums";
import { lineOfPitch } from "./pitch";
import { barLength, durationLasting, isPlain, lengthOf, positionKey, positionOf, SHORTEST, splitLength } from "./positions";
import {
  allBars,
  allParts,
  type BarJSON,
  barsOf,
  type BeatDuration,
  COMMON_TIME,
  contentMapOf,
  DEFAULT_KEY_SIG,
  isVoiceKey,
  type KeySignature,
  keySigSchema,
  MAX_STAVES,
  type NoteJSON,
  ordered,
  parsePlain,
  type PartKind,
  partKindOf,
  partSchemas,
  partsOf,
  type PitchedClef,
  readNote,
  staffAndVoiceOf,
  staffCountOf,
  stringCountOf,
  stringOfNoteKey,
  type TimeSignature,
  timeSigSchema,
  tuningOf,
  type VoiceAddress,
  voiceKey,
  voiceKeys,
  type YBar,
  type YBeat,
  type YPart,
  type YVoice,
} from "./schema";
import { isInScore } from "./takenOut";
import { filledBeats, pickupEnd, type Span, spansOf, type TimedBeat, tupletAt } from "./timedVoice";
import { ownNote } from "./values";

/** The time signature of a bar as reading reads it (docs/spec/schema.md, section 11): 4/4 when it cannot be read. */
export function timeSigOf(bar: YBar | undefined): TimeSignature {
  const read = parsePlain(timeSigSchema, bar?.get("timeSig"));
  return read.success ? read.data : COMMON_TIME;
}

/** Whether reading keeps a part, and so it is drawn: its kind can be read, and on a fretted one its strings. */
export function isDrawnPart(part: YPart | undefined): part is YPart {
  const kind = partKindOf(part);
  return part !== undefined && kind !== undefined && (kind !== "fretted" || stringCountOf(part) > 0);
}

/** How the beats and notes of a part are read: by its kind and its strings. */
export interface PartReader {
  kind: PartKind;
  /** As reading reads it (`tuningOf`): one entry a string. */
  tuning: readonly number[];
  strings: number;
  /** The note a value stored at `key` reads as (`readNote`); none for nothing stored. */
  note(key: string, stored: unknown): NoteJSON | undefined;
}

/** How a part is read; none for one that is not drawn. */
function readerOf(part: YPart | undefined): PartReader | undefined {
  const kind = partKindOf(part);
  if (!isDrawnPart(part) || kind === undefined) return undefined;
  const tuning = tuningOf(part);
  const strings = tuning.length;
  return { kind, tuning, strings, note: (key, stored) => (stored === undefined ? undefined : readNote(kind, strings, key, stored)) };
}

/** A voice of a part in a bar, and what its beats are read and measured by. */
export interface TimedBar extends VoiceAddress {
  /** The beats of the voice. `voice` is its key. */
  beats: YVoice;
  reader: PartReader;
  timeSig: TimeSignature;
  /** A pickup bar: as long as what is in it. */
  anacrusis?: true;
  /** How long the bar lasts, in units. */
  room: number;
}

/** What is drawn at a place of a voice: a beat, or a rest where nothing is written. In units, from `at` up to `end`. */
export interface Slot {
  at: number;
  end: number;
  duration: BeatDuration;
  /** The beat stored there; none for a rest nobody wrote. */
  beat: YBeat | undefined;
  /** False where the cursor can stand but nothing is drawn: in an empty second voice, after the last beat of a pickup bar. */
  drawn: boolean;
}

/** A slot, and the bar it is in. */
export interface Placed {
  bar: TimedBar;
  slot: Slot;
}

/** What the beats of a bar are filled up to: its time signature, and whether it is a pickup bar. */
export type BarMeasure = Pick<BarJSON, "timeSig" | "anacrusis">;

/** The voices of a document as they are drawn. Reads each once: made for one command, and gone stale once that has written. */
export interface Drawn {
  /** The bars in score order. */
  barIds: readonly string[];
  /** What a bar of the score is measured by (`filledBeats`). */
  measure(barId: string): BarMeasure;
  /** A voice; undefined when it is not there, or not one reading reads. */
  bar(address: VoiceAddress): TimedBar | undefined;
  /** What a voice has in a bar, in order: a place each for the cursor. None when the voice is not there. */
  slots(address: VoiceAddress): readonly Slot[];
  /** What stands at a place; undefined where nothing starts. */
  at(place: VoiceAddress & { at: string }): Placed | undefined;
  /** What is drawn before a position in a voice: in its bar, else at the end of the bar before. */
  before(address: VoiceAddress, at: number): Placed | undefined;
  /** What is drawn after a position in a voice: in its bar, else at the start of the next. */
  after(address: VoiceAddress, at: number): Placed | undefined;
  /** The key in force in a bar, as reading has it (`keySigsOf`: one that cannot be read changes nothing); C major for a bar not in the score. */
  keySig(barId: string): KeySignature;
}

/** What `make` gives for a key, made once. */
function once<T>(make: (key: string) => T): (key: string) => T {
  const made = new Map<string, T>();
  return (key) => {
    if (!made.has(key)) made.set(key, make(key));
    return made.get(key) as T;
  };
}

/** Read the voices of a document (`Drawn`); `barIds`, when its bars are known already, or to read some taken out of the score too; `parts`, to read those taken out of it too. */
export function readDrawn(doc: Y.Doc, barIds: readonly string[] = ordered(barsOf(doc)), parts: Pick<Y.Map<YPart>, "get"> = partsOf(doc)): Drawn {
  const indexes = new Map(barIds.map((barId, index) => [barId, index]));
  const reader = once((partId) => readerOf(parts.get(partId)));
  const staves = once((partId) => staffCountOf(parts.get(partId) as YPart));
  const read = new Map<string, { bar: TimedBar; slots: readonly Slot[] | undefined }>();
  let keySigs: Map<string, KeySignature> | undefined;

  // A pickup anywhere but first is none, as reading has it.
  const measure = once((barId): { timeSig: TimeSignature; anacrusis?: true } => {
    const bar = allBars(doc).get(barId);
    return { timeSig: timeSigOf(bar), ...(bar?.get("anacrusis") === true && indexes.get(barId) === 0 && { anacrusis: true }) };
  });

  const entryOf = ({ partId, barId, voice }: VoiceAddress) => {
    const key = `${partId}\n${barId}\n${voice}`;
    const known = read.get(key);
    if (known !== undefined) return known;
    const partReader = reader(partId);
    if (partReader === undefined || !indexes.has(barId) || !isVoiceKey(voice, staves(partId))) return undefined;
    const voices = contentMapOf(parts.get(partId))?.get(barId);
    const beats: unknown = voices instanceof Y.Map ? voices.get(voice) : undefined;
    if (!(beats instanceof Y.Map)) return undefined;
    const measured = measure(barId);
    const entry = { bar: { partId, barId, voice, beats: beats as YVoice, reader: partReader, ...measured, room: barLength(measured.timeSig) }, slots: undefined as readonly Slot[] | undefined };
    read.set(key, entry);
    return entry;
  };

  const slotsOf = (address: VoiceAddress): readonly Slot[] => {
    const entry = entryOf(address);
    if (entry === undefined) return [];
    entry.slots ??= slotsIn(entry.bar, (voice) => entryOf({ ...address, voice })?.bar);
    return entry.slots;
  };

  /** The first or last slot drawn in the bar `step` bars away. */
  const beside = (address: VoiceAddress, step: 1 | -1): Placed | undefined => {
    const barId = barIds[(indexes.get(address.barId) ?? NaN) + step];
    if (barId === undefined) return undefined;
    const there = { ...address, barId };
    const bar = entryOf(there)?.bar;
    const drawn = slotsOf(there).filter((slot) => slot.drawn);
    const slot = step === 1 ? drawn[0] : drawn.at(-1);
    return bar && slot && { bar, slot };
  };

  const within = (address: VoiceAddress, slot: Slot | undefined): Placed | undefined => {
    const bar = entryOf(address)?.bar;
    return bar && slot && { bar, slot };
  };

  return {
    barIds,
    measure,
    bar: (address) => entryOf(address)?.bar,
    slots: slotsOf,
    at: (place) => {
      const at = positionOf(place.at);
      return within(place, slotsOf(place).find((slot) => slot.at === at));
    },
    before: (address, at) => within(address, slotsOf(address).filter((slot) => slot.drawn && slot.at < at).at(-1)) ?? beside(address, -1),
    after: (address, at) => within(address, slotsOf(address).find((slot) => slot.drawn && slot.at > at)) ?? beside(address, 1),
    keySig: (barId) => {
      keySigs ??= keySigsIn(doc, barIds);
      return { ...(keySigs.get(barId) ?? DEFAULT_KEY_SIG) };
    },
  };
}

/**
 * The voices as they are drawn once some bars, and any part, are in the score, be they out of it now:
 * undo writes there too, and what it leaves is what is seen when they come back (docs/spec/commands.md,
 * section 8). For those in it, as `readDrawn` has them.
 */
export function readDrawnWith(doc: Y.Doc, barIds: readonly string[]): Drawn {
  return readDrawn(doc, ordered([...allBars(doc)].filter(([id, bar]) => barIds.includes(id) || isInScore(bar))), allParts(doc));
}

function keySigsIn(doc: Y.Doc, barIds: readonly string[]): Map<string, KeySignature> {
  let key: KeySignature = DEFAULT_KEY_SIG;
  return new Map(
    barIds.map((barId) => {
      const read = parsePlain(keySigSchema, allBars(doc).get(barId)?.get("keySig"));
      if (read.success) key = read.data;
      return [barId, key];
    }),
  );
}

/** A stored beat as `filledBeats` measures it: its notes make no difference there. */
function timedBeat({ at, duration }: Span): TimedBeat {
  return { at: positionKey(at), ...duration, notes: {} };
}

/** The beats of every voice of the part of an address in its bar, as `placesIn` takes them: without their notes. */
export function timedVoicesOf(drawn: Drawn, address: Omit<VoiceAddress, "voice">): Record<string, TimedBeat[]> {
  return Object.fromEntries(
    voiceKeys(MAX_STAVES).flatMap((voice): [string, TimedBeat[]][] => {
      const bar = drawn.bar({ ...address, voice });
      return bar === undefined ? [] : [[voice, spansOf(bar.beats, bar.reader.kind).map(timedBeat)]];
    }),
  );
}

/** What a voice has in a bar (`Drawn.slots`); `voiceOf` gives another voice of the same bar. */
function slotsIn(bar: TimedBar, voiceOf: (voice: string) => TimedBar | undefined): Slot[] {
  const spans = spansOf(bar.beats, bar.reader.kind);
  if (spans.length > 0) return filledSlots(bar, spans);
  const [staff, voiceIndex] = staffAndVoiceOf(bar.voice);
  const first = voiceIndex === 0 ? undefined : voiceOf(voiceKey(staff, 0));
  const firstSpans = first === undefined ? [] : spansOf(first.beats, first.reader.kind);
  if (firstSpans.length === 0) return [wholeBar(bar, voiceIndex === 0)];
  return filledSlots(bar, firstSpans).map((slot) => {
    // What the first voice has a tuplet in is plain time here: a tuplet is made in a voice, not taken from another.
    const end = isPlain(slot.at) ? (tupletAt(firstSpans, slot.at)?.end ?? slot.end) : slot.end;
    return { at: slot.at, end, duration: lasting(slot.at, end, bar) ?? slot.duration, beat: undefined, drawn: false };
  });
}

/** The first beat of a stretch written plainly: the whole of it when one beat lasts so long. */
function lasting(at: number, end: number, { timeSig }: TimedBar): BeatDuration | undefined {
  return isPlain(at) ? (durationLasting(end - at) ?? splitLength(at, end - at, timeSig)[0]?.duration) : undefined;
}

function wholeBar(bar: TimedBar, drawn: boolean): Slot {
  return { at: 0, end: bar.room, duration: lasting(0, bar.room, bar)!, beat: undefined, drawn };
}

function filledSlots(bar: TimedBar, spans: readonly Span[]): Slot[] {
  const beats = spans.map(timedBeat);
  const stored = new Map(spans.map((span) => [span.at, span]));
  const slots = filledBeats(beats, bar).map(({ at: key, value, dots, tuplet, gap }): Slot => {
    const at = positionOf(key)!;
    const duration: BeatDuration = tuplet === undefined ? { value, dots } : { value, dots, tuplet };
    return { at, end: at + lengthOf(duration), duration, beat: gap ? undefined : stored.get(at)!.beat, drawn: true };
  });
  const end = pickupEnd(beats, bar);
  if (end === undefined) return slots;
  // Typing goes on after the last beat of a pickup bar: with one as long as it, as far as the bar goes.
  const { value, dots } = spans.at(-1)!.duration;
  const until = Math.min(bar.room, end + lengthOf({ value, dots }));
  return [...slots, { at: end, end: until, duration: lasting(end, until, bar) ?? { value, dots }, beat: undefined, drawn: false }];
}

/**
 * Whether plain beats can start at a position: on the 64ths, or between two of them only where a
 * beat or a rest of the voice itself does (after an imported dotted 64th, or a tuplet cut short). An
 * empty second voice also has the places of the first voice's tuplets, some between two 64ths: no
 * rest would lead there.
 */
export function canStart(drawn: Drawn, bar: TimedBar, at: number): boolean {
  if (at % SHORTEST === 0) return true;
  const slots = drawn.slots(bar);
  return slots.some((slot) => slot.at === at) && slots.some(({ beat }) => beat !== undefined);
}

/** Whether a beat can be put at a slot: not where only the first voice's tuplet has a place. */
export function canFill(drawn: Drawn, { bar, slot }: Placed): boolean {
  return slot.beat !== undefined || slot.at % SHORTEST === 0 || drawn.slots(bar).some((each) => each.beat !== undefined);
}

/** The notes of a beat as the document stores them; none for one reading does not keep. */
export function notesMapOf(beat: YBeat | undefined): Y.Map<NoteJSON> | undefined {
  const notes = beat?.get("notes");
  return notes instanceof Y.Map ? (notes as Y.Map<NoteJSON>) : undefined;
}

/** A note of a beat: as reading reads it, and its own fields as stored (`ownNote`). */
export interface NoteSpot extends Placed {
  map: Y.Map<NoteJSON>;
  key: string;
  seen: NoteJSON;
  stored: NoteJSON;
}

/** The note at `key` of the beat of a slot; none when there is none, or reading leaves it out. */
export function noteAt(placed: Placed | undefined, key: string): NoteSpot | undefined {
  const map = notesMapOf(placed?.slot.beat);
  const value: unknown = map?.get(key);
  const seen = placed?.bar.reader.note(key, value);
  return placed && map && seen && { ...placed, map, key, seen, stored: ownNote(value) as NoteJSON };
}

/** The notes of the beat of a slot that reading keeps, in the order of their keys as every member has them. */
export function notesAt(placed: Placed | undefined): NoteSpot[] {
  const keys = [...(notesMapOf(placed?.slot.beat)?.keys() ?? [])].sort((a, b) => (a < b ? -1 : 1));
  return keys.flatMap((key) => noteAt(placed, key) ?? []);
}

/** Whether nothing sounds at a slot: no beat, or one with no note reading keeps. */
export function isRest(placed: Placed): boolean {
  return notesAt(placed).length === 0;
}

/** The last notes before a position in a voice, whatever rests, barlines and bars the voice has nothing in come between; undefined where there are none. */
export function notesBefore(drawn: Drawn, address: VoiceAddress, at: number): Placed | undefined {
  let from = { ...address, at };
  for (let bar = drawn.barIds.indexOf(address.barId); bar >= 0; ) {
    const placed = drawn.before(from, from.at);
    if (placed !== undefined && !isRest(placed)) return placed;
    // Nothing is drawn in a bar a second voice has nothing in.
    bar = placed === undefined ? bar - 1 : drawn.barIds.indexOf(placed.bar.barId);
    from = { ...address, barId: drawn.barIds[bar] ?? "", at: placed?.slot.at ?? 0 };
  }
  return undefined;
}

/** The pitch a pitched note's key names ("n61" is 61); asked only of keys reading keeps. */
export function pitchOfKey(key: string): number {
  return Number(key.slice(1));
}

/** The key of a pitched note of a pitch ("n61"). */
export function pitchKey(pitch: number): string {
  return `n${pitch}`;
}

/** The clef of the staff of a voice, as reading has the staves (their default, a treble staff, when they cannot be read). */
export function clefOf(doc: Y.Doc, { partId, voice }: Pick<VoiceAddress, "partId" | "voice">): PitchedClef {
  const staves = parsePlain(partSchemas.pitched.shape.staves, partsOf(doc).get(partId)?.get("staves"));
  const [staff] = staffAndVoiceOf(voice);
  return (staves.success ? staves.data[staff]?.clef : undefined) ?? "treble";
}

/**
 * The line a note is drawn on, as `Cursor.line` counts them: its string, the line of its drum piece
 * (none for a piece the interface does not offer), or its staff position (`lineOfPitch`: by the
 * clef, and by its spelling, else the key's: C and C♯ share a line, D♭ is on D's).
 */
export function lineOf(doc: Y.Doc, drawn: Drawn, { bar, key, seen }: NoteSpot): number | undefined {
  if (bar.reader.kind === "fretted") return stringOfNoteKey(key);
  if (bar.reader.kind === "percussion") return drumLineOfKey(key);
  return lineOfPitch(clefOf(doc, bar), pitchOfKey(key), seen.spell, drawn.keySig(bar.barId));
}
