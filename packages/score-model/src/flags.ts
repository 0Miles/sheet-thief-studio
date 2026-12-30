// What is wrong in a score but is never rewritten for the members: only pointed out.
import type { Cursor } from "./cursor";
import { positionOf } from "./positions";
import { type BeatDuration, type BeatJSON, isVoiceKey, MAIN_VOICE, type NoteJSON, type PartJSON, type ScoreJSON, type SlideOut, startLine, stringOfNoteKey } from "./schema";
import { type FilledBeat, filledBeats, overlapping, placeHolding, placesIn } from "./timedVoice";

/** Ticks in a whole note (960 in a quarter). */
export const WHOLE = 3840;

const DOTTED = [1, 1.5, 1.75] as const;

export function beatTicks(beat: BeatDuration): number {
  const tuplet = beat.tuplet ? beat.tuplet.normal / beat.tuplet.actual : 1;
  return (WHOLE / beat.value) * DOTTED[beat.dots] * tuplet;
}

/** A voice with a beat that starts before one before it ends, or that goes on past the end of its bar. */
export interface OverfullFlag {
  kind: "overfull";
  partId: string;
  barId: string;
  voice: string;
}

/**
 * Invalid content: something in the document that does not fit the schema, left out when it is
 * read or read as its default (docs/spec/schema.md section 11). It says as much of where it
 * stands as is known.
 */
export interface InvalidContentFlag {
  kind: "invalidContent";
  partId?: string;
  barId?: string;
  voice?: string;
  /** The key of the beat in its voice: its position, unless that is what cannot be read. */
  at?: string;
  noteKey?: string;
  /** What could not be read: "bar.timeSig", "part.kind", "voice", "beat", "beat.chord", "beat.grace", "note"… */
  what: string;
}

/**
 * A note marked to go on from another that is not there (docs/spec/flags.md, section 1): a tie
 * with no same note just before it, a link (`linksOn`) with no note on its string just after it.
 */
export interface LinkFlag {
  kind: "danglingTie" | "danglingLink";
  partId: string;
  barId: string;
  voice: string;
  /** Where the beat of the note starts in its bar. */
  at: string;
  noteKey: string;
}

export type Flag = OverfullFlag | LinkFlag | InvalidContentFlag;

/**
 * Whether a tied note goes on from the note with its key on the beat before: on a fretted part,
 * on the same fret (the key is the string); on a pitched one, the key is the pitch itself.
 */
export function tieContinues(kind: PartJSON["kind"], tied: NoteJSON, before: NoteJSON | undefined): boolean {
  if (before === undefined) return false;
  return kind !== "fretted" || (tied.fret !== undefined && before.fret === tied.fret);
}

/**
 * Whether a note goes on to the note after it on its string (docs/adr/0002, marked on the note it
 * starts from): a hammer-on or pull-off, or a slide out legato or shift.
 */
export function linksOn(note: NoteJSON): boolean {
  return note.legato === true || (note.slideOut !== undefined && slideGoesOn(note.slideOut));
}

/** Whether a slide out goes on to the next note on the string, a link: legato and shift; out up and out down go on to none. */
export function slideGoesOn(slide: SlideOut): boolean {
  return slide === "legato" || slide === "shift";
}

/**
 * The beat just after beat `index` of a voice, the rests where nothing is written among its beats
 * (`filledBeats`, in `next` too), where a link from it goes on to the note on its
 * string (docs/spec/flags.md, "下一個音"): the first beat of the same voice in the next bar (`next`,
 * its beats) for the last beat of a bar. None when there is no beat after.
 */
export function beatAfter(beats: readonly BeatJSON[], index: number, next: readonly BeatJSON[] | undefined): BeatJSON | undefined {
  return index + 1 < beats.length ? beats[index + 1] : next?.[0];
}

/**
 * Whether a link from the note at `key` reaches a note: `after`, the beat after the note's
 * (`beatAfter`), holds one on its string. A link that does not dangles (docs/spec/flags.md).
 */
export function linkReaches(key: string, after: BeatJSON | undefined): boolean {
  return after?.notes[key] !== undefined;
}

/** Where a flag stands in the score, to put the flags in order: what it has no part, bar, voice or position for comes first. */
type Rank = [part: number, bar: number, voice: string, at: number];

function compareRanks(a: Rank, b: Rank): number {
  return a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || a[3] - b[3];
}

/**
 * What is wrong in a score, in score order (docs/spec/flags.md, section 3): by part, bar, voice,
 * then position, what stands for a whole part, bar or voice before what is in it, and what is not
 * in the score (a part reading left out, a beat at no position) after what is. `invalid` is the
 * invalid content reading found (`readScore`), merged in. Time nothing is written in is a rest: a
 * tie or a link does not go on over it. A note with a dangling tie and a dangling link has both,
 * the tie first.
 */
export function flagsOf(score: ScoreJSON, invalid: readonly InvalidContentFlag[] = []): Flag[] {
  const flags: Flag[] = [];
  for (const part of score.parts) {
    const filled = score.bars.map((bar) => new Map(Object.entries(part.content[bar.id] ?? {}).map(([voice, beats]): [string, FilledBeat[]] => [voice, filledBeats(beats, bar)])));
    for (const [index, bar] of score.bars.entries()) {
      for (const [voice, beats] of filled[index]!) {
        if (overlapping(part.content[bar.id]?.[voice] ?? [], bar.timeSig).length > 0) flags.push({ kind: "overfull", partId: part.id, barId: bar.id, voice });
        const following = filled[index + 1]?.get(voice);
        let before = filled[index - 1]?.get(voice)?.at(-1);
        for (const [beatIndex, beat] of beats.entries()) {
          for (const [noteKey, note] of Object.entries(beat.notes)) {
            const at = { partId: part.id, barId: bar.id, voice, at: beat.at, noteKey };
            if (note.tie && !tieContinues(part.kind, note, before?.notes[noteKey])) flags.push({ kind: "danglingTie", ...at });
            if (part.kind === "fretted" && linksOn(note) && !linkReaches(noteKey, beatAfter(beats, beatIndex, following))) flags.push({ kind: "danglingLink", ...at });
          }
          before = beat;
        }
      }
    }
  }
  const { rankOf } = ranksIn(score);
  // The sort is stable: flags at the same place keep the order they were found in.
  return [...flags, ...invalid].sort((a, b) => compareRanks(rankOf(a), rankOf(b)));
}

/** Where flags and cursors stand in a score, as ranks to put them in order. */
function ranksIn(score: ScoreJSON) {
  const partIndex = new Map(score.parts.map((part, index) => [part.id, index]));
  const barIndex = new Map(score.bars.map((bar, index) => [bar.id, index]));
  const partRank = (partId: string | undefined) => (partId === undefined ? -1 : (partIndex.get(partId) ?? Infinity));
  const barRank = (barId: string | undefined) => (barId === undefined ? -1 : (barIndex.get(barId) ?? Infinity));
  const timeRank = (at: string | undefined) => (at === undefined ? -1 : (positionOf(at) ?? Infinity));
  return {
    rankOf: (flag: Flag): Rank => [partRank(flag.partId), barRank(flag.barId), flag.voice ?? "", timeRank("at" in flag ? flag.at : undefined)],
    rankAt: (cursor: Cursor): Rank => [partRank(cursor.partId), barRank(cursor.barId), cursor.voice, timeRank(cursor.at)],
  };
}

/** The same fields with the same values: two flags of one kind at one place, two cursors at one place. */
function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * Where the cursor goes for a flag: the flag's beat, or the place that holds its position when
 * reading left the beat out, else the first place of its voice (the first voice when it has none,
 * or one the part does not have), in its bar, else the part's first bar; on the string of its note
 * on a fretted part, else on `line`, else where the part starts. Null when the cursor cannot go
 * there: no part or no bar of the score.
 */
function cursorFor(score: ScoreJSON, flag: Flag, line: number | undefined): Cursor | null {
  const part = score.parts.find((each) => each.id === flag.partId);
  const bar = flag.barId === undefined ? score.bars[0] : score.bars.find((each) => each.id === flag.barId);
  if (part === undefined || bar === undefined) return null;
  const voice = flag.voice !== undefined && isVoiceKey(flag.voice, part.staves.length) ? flag.voice : MAIN_VOICE;
  const places = placesIn(part.content[bar.id] ?? {}, voice, bar);
  const at = placeHolding(places, ("at" in flag ? flag.at : undefined) ?? "0");
  const string = part.kind === "fretted" && "noteKey" in flag ? stringOfNoteKey(flag.noteKey ?? "") : undefined;
  return { partId: part.id, barId: bar.id, voice, at, line: string ?? line ?? startLine(part.kind) };
}

/** The flag Shift+F8 goes to (docs/spec/flags.md, section 4), and the cursor there. */
export interface FlagStop {
  flag: Flag;
  cursor: Cursor;
}

/** Where Shift+F8 stopped is still where the cursor is, and its flag is still there: not moved off, not fixed. */
export function stillAt(stop: FlagStop | null, at: Cursor | null, flags: readonly Flag[]): stop is FlagStop {
  return stop !== null && at !== null && sameFields(stop.cursor, at) && flags.some((flag) => sameFields(flag, stop.flag));
}

export interface NextFlagOptions {
  /** Where Shift+F8 last stopped: while the cursor is still there, Shift+F8 goes on to the flag after that one, which may be on the same beat. */
  stopped?: FlagStop | null;
  /** The parts shown, the only ones Shift+F8 goes to; all of them when left out. */
  partIds?: readonly string[];
}

/**
 * Where Shift+F8 goes (docs/spec/flags.md, section 4): the first flag after the cursor in the order of
 * `flags` (`flagsOf`), from the first again after the last; the first when there is no cursor.
 * Only flags the cursor can go to count: in a part shown, in a bar of the score. The cursor keeps
 * its line in its own part. Null when there is no such flag.
 */
export function nextFlag(score: ScoreJSON, flags: readonly Flag[], at: Cursor | null, { stopped = null, partIds }: NextFlagOptions = {}): FlagStop | null {
  const { rankOf, rankAt } = ranksIn(score);
  const stops = flags.flatMap((flag) => {
    if (partIds !== undefined && (flag.partId === undefined || !partIds.includes(flag.partId))) return [];
    const cursor = cursorFor(score, flag, at !== null && at.partId === flag.partId ? at.line : undefined);
    return cursor === null ? [] : [{ flag, cursor }];
  });
  if (stops.length === 0) return null;
  const index = stillAt(stopped, at, flags) ? stops.findIndex(({ flag }) => sameFields(flag, stopped.flag)) : -1;
  if (index >= 0) return stops[(index + 1) % stops.length]!;
  if (at === null) return stops[0]!;
  // Not stopped, or the flag stopped at was fixed meanwhile: on from the cursor.
  const from = rankAt(at);
  return stops.find(({ flag }) => compareRanks(rankOf(flag), from) > 0) ?? stops[0]!;
}
