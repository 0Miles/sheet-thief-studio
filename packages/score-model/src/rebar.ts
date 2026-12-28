// Dividing the music of a voice into other bars, when its time signature changes (docs/adr/0007;
// docs/spec/commands.md, section 6): every beat keeps its time in the music. Nothing here writes, so
// that a refusal changes nothing. The model's own.
import { tieContinues } from "./flags";
import { type BeatMarkings, type Entry, entriesOf, isSilence, type Notes } from "./overwrite";
import { spellCarriedTo } from "./pitch";
import { durationLasting, isPlain, lengthOf, type Piece, positionKey, splitLength } from "./positions";
import type { BeatDuration, KeySignature, NoteJSON, PartKind, TimeSignature, Tuplet } from "./schema";
import { fills, movedBy, tupletsIn } from "./timedVoice";
import { withoutFields } from "./values";
import { pitchOfKey } from "./voices";

/** A bar by its time, in units from the start of the stretch divided. */
export interface BarOfTime {
  from: number;
  to: number;
  timeSig: TimeSignature;
  /** The key in force in it. */
  keySig: KeySignature;
}

/**
 * Why music is not divided into other bars. `"notDivisible"`: a tuplet would go over a new barline
 * that is not in the middle of it, or a barline would leave a piece shorter than a 64th.
 * `"beatsOverlap"`: beats over one another, which are flagged, cannot follow one another.
 */
export type RebarRefusal = "notDivisible" | "beatsOverlap";

/** A beat in the time of the stretch, as its tuplet is. */
export interface BeatOfTime {
  at: number;
  end: number;
  /** None for the time of one note that is still to be written as beats. */
  duration?: BeatDuration | undefined;
  notes: Notes;
  markings: BeatMarkings;
  /** The key it is spelled in. */
  keySig: KeySignature;
}

/** Beats no barline comes between, a single one or those of a tuplet, and their time. */
interface Unit {
  from: number;
  end: number;
  beats: BeatOfTime[];
  /** The tuplet that has all of that time to itself. */
  tuplet?: Tuplet;
}

/** A piece of a beat, and the new bar it is in. */
interface PieceIn {
  bar: number;
  piece: Piece;
}

/** The index of the bar a time is in: the last to start at or before it. */
export function barAt(bars: readonly Pick<BarOfTime, "from">[], at: number): number {
  const after = bars.findIndex(({ from }) => from > at);
  return after < 0 ? bars.length - 1 : Math.max(0, after - 1);
}

const isEmpty = (fields: object): boolean => Object.keys(fields).length === 0;

/** A value as text that is the same whatever order its fields are in: members hold the notes of a beat in different ones. */
export function inWords(value: unknown): string {
  return JSON.stringify(value, (_, each: unknown) => (each !== null && typeof each === "object" && !Array.isArray(each) ? Object.fromEntries(Object.entries(each).sort(([a], [b]) => (a < b ? -1 : 1))) : each));
}
const same = (a: unknown, b: unknown): boolean => inWords(a) === inWords(b);

/**
 * The beats of a voice one after the other. Of those over one another, as members writing at once
 * leave them, each lasts up to the next, as if that had been written after it, and two that start
 * together are one. Undefined where that would lose a note or a marking, or break up a tuplet.
 */
function inTurn(beats: readonly BeatOfTime[]): BeatOfTime[] | undefined {
  const turn: BeatOfTime[] = [];
  for (const beat of [...beats].sort((a, b) => a.at - b.at)) {
    const last = turn.at(-1);
    if (last === undefined || last.end <= beat.at) {
      turn.push(beat);
      continue;
    }
    if (last.duration?.tuplet !== undefined || beat.duration?.tuplet !== undefined) return undefined;
    if (last.at < beat.at) {
      turn[turn.length - 1] = { ...last, end: beat.at, duration: undefined };
      turn.push(beat);
      continue;
    }
    if ([...Object.keys(last.notes), ...Object.keys(last.markings)].some((said) => said in beat.notes || said in beat.markings)) return undefined;
    turn[turn.length - 1] = { ...(isEmpty(beat.notes) ? last : beat), notes: { ...last.notes, ...beat.notes }, markings: { ...last.markings, ...beat.markings } };
  }
  return turn;
}

/** The beats of a voice as what no barline comes between. */
function unitsOf(beats: readonly BeatOfTime[]): Unit[] {
  const tuplets = tupletsIn(beats.map(({ at, end, duration }) => ({ at, end, duration: duration ?? { value: 1, dots: 0 } })));
  const units: Unit[] = [];
  let next = 0;
  for (const beat of beats) {
    const last = units.at(-1);
    if (last !== undefined && (beat.at < last.end || !isPlain(beat.at))) {
      last.beats.push(beat);
      last.end = Math.max(last.end, beat.end);
      continue;
    }
    while (next < tuplets.length && tuplets[next]!.end <= beat.at) next++;
    const group = tuplets[next];
    units.push(group?.whole && group.from <= beat.at ? { from: group.from, end: group.end, tuplet: group.tuplet, beats: [beat] } : { from: beat.at, end: beat.end, beats: [beat] });
  }
  return units;
}

/** Plain time as beats in the bars it goes over: a single one where one lasts as long, of the length given if any. In the last bar it goes on past the end: there is no other for it. */
function piecesIn(bars: readonly BarOfTime[], at: number, end: number, duration = durationLasting(end - at)): PieceIn[] {
  const pieces: PieceIn[] = [];
  for (let bar = barAt(bars, at), from = at; from < end; bar++) {
    const { from: start, to, timeSig } = bars[bar]!;
    const until = bar === bars.length - 1 ? end : Math.min(end, to);
    const here = duration !== undefined && until - from === end - at ? [{ at: from - start, duration }] : splitLength(from - start, until - from, timeSig);
    pieces.push(...here.map((piece) => ({ bar, piece })));
    from = until;
  }
  return pieces;
}

/** Notes with what others do at their end: the link to the next, the slide out. The same notes, further on. */
function endingAs(notes: Notes, last: Notes): Notes {
  return Object.fromEntries(
    Object.entries(notes).map(([key, note]): [string, NoteJSON] => {
      const { legato, slideOut } = last[key] ?? {};
      return [key, { ...note, ...(legato && { legato }), ...(slideOut && { slideOut }) }];
    }),
  );
}

/** Notes over pieces one after the other, tied (`entriesOf`), what they do at their end on the last. */
function tiedOver(kind: PartKind, pieces: readonly Piece[], notes: Notes, markings: BeatMarkings): Entry[] {
  const entries = entriesOf(kind, pieces, notes, markings);
  const last = entries.at(-1)!;
  if (entries.length === 1) return entries;
  const first = Object.fromEntries(Object.entries(notes).map(([key, note]) => [key, key in last.notes ? withoutFields(note, ["legato", "slideOut"]) : note]));
  return [{ ...entries[0]!, notes: first }, ...entries.slice(1, -1), { ...last, notes: endingAs(last.notes, notes) }];
}

/** Whether the notes of a beat all go on, tied, from those of the one before. */
function goesOn(kind: PartKind, before: BeatOfTime, beat: BeatOfTime): boolean {
  return beat.at === before.end && !isEmpty(beat.notes) && Object.entries(beat.notes).every(([key, note]) => note.tie === true && tieContinues(kind, note, before.notes[key]));
}

/**
 * The one beat that beats from one of a voice on are, when a barline that goes is among them and
 * they are just what it was written as over that: MuseScore joins such notes again. With how many
 * they are, the most there are.
 */
function oneNote(kind: PartKind, units: readonly Unit[], from: number, old: readonly BarOfTime[], goes: (at: number) => boolean): { beat: BeatOfTime; count: number } | undefined {
  const beats: BeatOfTime[] = [];
  let found: { beat: BeatOfTime; count: number } | undefined;
  for (let index = from; index < units.length; index++) {
    const [beat, ...others] = units[index]!.beats;
    if (beat === undefined || others.length > 0 || beat.duration?.tuplet !== undefined) break;
    if (beats.length > 0 && !goesOn(kind, beats.at(-1)!, beat)) break;
    beats.push(beat);
    const first = beats[0]!;
    if (isEmpty(first.notes)) break;
    if (!beats.slice(1).some(({ at }) => goes(at))) continue;
    const notes = endingAs(first.notes, beat.notes);
    const written = tiedOver(kind, piecesIn(old, first.at, beat.end).map(({ piece }) => piece), notes, first.markings);
    const isSo = written.length === beats.length && written.every((entry, each) => same([entry.piece.duration, entry.notes, { ...entry.markings, ...entry.carried }], [beats[each]!.duration, beats[each]!.notes, beats[each]!.markings]));
    if (isSo) found = { beat: { ...first, end: beat.end, duration: undefined, notes }, count: beats.length };
  }
  return found;
}

/**
 * The one tuplet of equal beats that two of half its time are, one on each side of a barline that
 * goes: what is in its middle, unless that is between two of its beats, is a note or a rest written
 * on both sides.
 */
function oneTuplet(kind: PartKind, first: Unit, second: Unit | undefined, goes: (at: number) => boolean): Unit | undefined {
  if (!first.tuplet || !second?.tuplet || second.from !== first.end || second.end - second.from !== first.end - first.from || !goes(first.end)) return undefined;
  const { actual, normal } = first.tuplet;
  const share = (second.end - first.from) / actual;
  const duration = durationLasting((share / normal) * actual);
  if (second.tuplet.actual !== actual || second.tuplet.normal !== normal || duration?.dots !== 0) return undefined;
  const [before, after] = [first.beats.at(-1)!, second.beats[0]!];
  const notes = endingAs(before.notes, after.notes);
  const [, tied] = tiedOver(kind, [before, after].map(({ at, duration }) => ({ at, duration: duration! })), notes, before.markings);
  const isOne = before.end === after.at && before.end - before.at < share && same([tied!.notes, tied!.carried ?? {}], [after.notes, after.markings]);
  const beats = isOne ? [...first.beats.slice(0, -1), { ...before, end: after.end, notes }, ...second.beats.slice(1)] : [...first.beats, ...second.beats];
  if (!beats.every(({ at, end }) => end - at === share && (at - first.from) % share === 0)) return undefined;
  const tuplet = { ...first.tuplet, end: second.tuplet.end };
  return { from: first.from, end: second.end, tuplet, beats: beats.map((beat) => ({ ...beat, duration: { ...duration, tuplet } })) };
}

/** The units of a voice, those a barline that goes had divided as one again. */
function joined(kind: PartKind, units: readonly Unit[], old: readonly BarOfTime[], goes: (at: number) => boolean): Unit[] {
  const made: Unit[] = [];
  for (let index = 0; index < units.length; ) {
    const tuplet = oneTuplet(kind, units[index]!, units[index + 1], goes);
    const note = tuplet ? undefined : oneNote(kind, units, index, old, goes);
    made.push(tuplet ?? (note ? { from: note.beat.at, end: note.beat.end, beats: [note.beat] } : units[index]!));
    index += tuplet ? 2 : (note?.count ?? 1);
  }
  return made;
}

/** The beats of a unit, each in the pieces it is in the new bars; undefined where it cannot be divided. A tuplet can, as in MuseScore, in its middle only: it is two of the same ratio then. */
function dividedIn(bars: readonly BarOfTime[], { from, end, beats, tuplet }: Unit): { beat: BeatOfTime; pieces: PieceIn[] }[] | undefined {
  const bar = barAt(bars, from);
  const { from: start, to } = bars[bar]!;
  const [first] = beats as [BeatOfTime];
  if (beats.length === 1 && first.duration?.tuplet === undefined) {
    const pieces = piecesIn(bars, from, end, first.duration);
    const whole = fills(pieces.map(({ bar, piece }) => ({ ...piece, at: piece.at + bars[bar]!.from })), from, end);
    return whole ? [{ beat: first, pieces }] : undefined;
  }
  if (end <= to || bar === bars.length - 1) {
    return beats.map((beat) => {
      const { tuplet: own, ...plain } = beat.duration!;
      return { beat, pieces: [{ bar, piece: { at: beat.at - start, duration: { ...plain, ...(own && { tuplet: movedBy(own, -start) }) } } }] };
    });
  }
  if (tuplet === undefined || to - from !== end - to || end > bars[bar + 1]!.to) return undefined;
  const halves = [
    { bar, start, from, to },
    { bar: bar + 1, start: to, from: to, to: end },
  ].map((half) => ({ ...half, tuplet: { ...tuplet, start: positionKey(half.from - half.start), end: positionKey(half.to - half.start) } }));
  const divided = beats.map((beat) => {
    const pieces = halves.flatMap((half): PieceIn[] => {
      const [at, until] = [Math.max(beat.at, half.from), Math.min(beat.end, half.to)];
      if (at >= until) return [];
      const here = until - at === beat.end - beat.at ? [{ at: at - half.start, duration: { ...beat.duration!, tuplet: half.tuplet } }] : splitLength(at - half.start, until - at, bars[half.bar]!.timeSig, half.tuplet);
      return here.map((piece) => ({ bar: half.bar, piece }));
    });
    return { beat, pieces };
  });
  return divided.every(({ beat, pieces }) => pieces.reduce((sum, { piece }) => sum + lengthOf(piece.duration), 0) === beat.end - beat.at) ? divided : undefined;
}

/** Notes in another key, drawn as they were. */
function spelledIn(kind: PartKind, notes: Notes, from: KeySignature, to: KeySignature): Notes {
  if (kind !== "pitched") return notes;
  return Object.fromEntries(
    Object.entries(notes).map(([key, note]): [string, NoteJSON] => {
      const spell = spellCarriedTo(pitchOfKey(key), note.spell, from, to);
      return [key, spell === undefined ? note : { ...note, spell }];
    }),
  );
}

/**
 * What a voice of a stretch holds in each of its new bars, every beat at the time it had. One over a
 * new barline goes on after it as a note typed over one does (`tiedOver`); what an old barline had
 * divided is one again. Silence nothing is written on is not stored where a barline divides it.
 */
export function inBars(kind: PartKind, beats: readonly BeatOfTime[], old: readonly BarOfTime[], bars: readonly BarOfTime[]): Entry[][] | RebarRefusal {
  const turn = inTurn(beats);
  if (turn === undefined) return "beatsOverlap";
  const made: Entry[][] = bars.map(() => []);
  const [were, are] = [old, bars].map((each) => new Set(each.map(({ from }) => from))) as [Set<number>, Set<number>];
  const goes = (at: number): boolean => were.has(at) && !are.has(at);
  /** The dead notes of the beat before that a barline divides: over at once, they go on in no second beat, and what is tied to one is a note of its own then. */
  let over: string[] = [];
  for (const unit of joined(kind, unitsOf(turn), old, goes)) {
    const divided = dividedIn(bars, unit);
    if (divided === undefined) return "notDivisible";
    for (const { beat, pieces } of divided) {
      const keyIn = ({ bar }: PieceIn): KeySignature => bars[bar]!.keySig;
      const own = Object.fromEntries(Object.entries(beat.notes).map(([key, note]) => [key, over.includes(key) ? withoutFields(note, ["tie"]) : note]));
      const notes = spelledIn(kind, own, beat.keySig, keyIn(pieces[0]!));
      over = pieces.length === 1 ? [] : Object.keys(notes).filter((key) => notes[key]!.dead);
      const { grace } = beat.markings;
      const markings = { ...beat.markings, ...(grace && { grace: { ...grace, notes: spelledIn(kind, grace.notes, beat.keySig, keyIn(pieces[0]!)) } }) };
      tiedOver(kind, pieces.map(({ piece }) => piece), notes, markings).forEach((entry, index) => {
        if (pieces.length > 1 && isSilence(entry)) return;
        made[pieces[index]!.bar]!.push({ ...entry, notes: spelledIn(kind, entry.notes, keyIn(pieces[0]!), keyIn(pieces[index]!)) });
      });
    }
  }
  return made;
}
