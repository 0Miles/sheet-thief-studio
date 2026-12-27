// The beats of a voice of a bar one after the other with no time left out, as a fragment holds them
// (phrases.ts, ranges.ts): where they stand there is told by their lengths alone. The model's own.
import { grouped } from "./grouping";
import { entriesOf } from "./overwrite";
import type { FragmentBeat } from "./phrases";
import { isPlain, lengthOf, positionKey, positionOf, SHORTEST, splitLength } from "./positions";
import type { PartKind, TimeSignature } from "./schema";
import { endOfBeats, type FilledBeat, filledTime, fills, goesOnAt, movedBy, packedBeats, type TimedBeat, timed, tupletsIn, withoutVoids } from "./timedVoice";

/** What a voice has between two positions it can be cut at, with none between them: a plain beat or rest, or a tuplet, or what a tuplet cut short keeps off the positions plain beats start at. */
export interface Stretch {
  from: number;
  end: number;
  beats: FilledBeat[];
  /** Taken whole or not at all: more than one plain beat. */
  whole: boolean;
}

/** A copy of a beat without where it stands, nor whether anybody wrote it. */
function withoutPosition(beat: FilledBeat): FragmentBeat {
  const copy: Partial<FilledBeat> = { ...beat };
  delete copy.at;
  delete copy.gap;
  return copy as FragmentBeat;
}

/**
 * Beats that follow one another, in a bar or over several, as a fragment holds them: the time of
 * their tuplets counts from its start. One that starts before the first beat, the rest of it left
 * behind, is a tuplet of the beats it has there (`grouped`).
 */
export function asFragment(beats: readonly FilledBeat[]): FragmentBeat[] {
  let played = 0;
  return grouped(
    beats.map((beat) => {
      const copy = withoutPosition(beat);
      if (copy.tuplet !== undefined) copy.tuplet = movedBy(copy.tuplet, played - (positionOf(beat.at) ?? 0));
      played += lengthOf(beat);
      return copy;
    }),
  );
}

/** A beat from one position to another, in its tuplet if it says one: tied beats when one does not last so long, as writing over a part of a beat leaves it (`entriesOf`). */
export function lasting(kind: PartKind, beat: TimedBeat, from: number, to: number, timeSig: TimeSignature): TimedBeat[] {
  const whole = withoutPosition(beat);
  // The tuplet of each piece is its own, or none.
  delete whole.tuplet;
  return entriesOf(kind, splitLength(from, to - from, timeSig, beat.tuplet), beat.notes, whole).map((entry) => ({
    ...entry.markings,
    ...entry.carried,
    at: positionKey(entry.piece.at),
    ...entry.piece.duration,
    notes: { ...entry.notes },
  }));
}

/** Rests nobody wrote, from one position to another. */
export function restsFrom(from: number, to: number, timeSig: TimeSignature): FilledBeat[] {
  return splitLength(from, to - from, timeSig).map(({ at, duration }) => ({ at: positionKey(at), ...duration, notes: {}, gap: true }));
}

/**
 * Beats with time between them no rest lasts, as members writing at once can leave in a tuplet, as
 * plain ones: each from the 64th it starts in, counted from the first, to that of the next, or as long as it is when that is
 * shorter, so that every note is there, and nowhere as much as a 64th from where it was. Only of
 * notes closer than a 64th to one another can one be further off, or left out at the end.
 */
function evened(kind: PartKind, beats: readonly FilledBeat[], from: number, end: number, timeSig: TimeSignature): FilledBeat[] {
  const starts: { at: number; beat: FilledBeat }[] = [];
  for (const beat of beats) {
    const last = starts.at(-1);
    const at = Math.max(last?.at ?? from, from + Math.floor(((positionOf(beat.at) ?? 0) - from) / SHORTEST) * SHORTEST);
    const silent = Object.keys(beat.notes).length === 0;
    if (last === undefined || at > last.at) starts.push({ at, beat });
    else if (Object.keys(last.beat.notes).length === 0) last.beat = silent ? last.beat : beat;
    // Two notes in one 64th: the second in the next.
    else if (!silent && at + SHORTEST < end) starts.push({ at: at + SHORTEST, beat });
  }
  // Up to a 64th when the last would be less than one: it would be lost.
  const until = isPlain(end) && end - (starts.at(-1)?.at ?? from) >= SHORTEST ? end : from + Math.ceil((end - from) / SHORTEST) * SHORTEST;
  const evenly = starts.flatMap(({ at, beat }, index) => {
    const plain = { ...beat };
    delete plain.tuplet;
    delete plain.gap;
    const next = starts[index + 1]?.at ?? until;
    const left = next - at - lengthOf(beat);
    // A dotted 64th leaves time no rest lasts: it goes on up to the next beat then.
    if (beat.tuplet !== undefined || left < 0 || ((next - from) % SHORTEST === 0 && left % SHORTEST !== 0)) return lasting(kind, plain, at, next, timeSig);
    return [{ ...plain, at: positionKey(at) }, ...restsFrom(at + lengthOf(beat), next, timeSig)];
  });
  return [...restsFrom(from, starts[0]?.at ?? until, timeSig), ...evenly];
}

/** A voice of a bar as stretches, its rests among them, up to `length`; none of its beats is over another. */
export function stretchesOf(kind: PartKind, beats: readonly TimedBeat[], timeSig: TimeSignature, length: number): Stretch[] {
  const filled = filledTime(beats, timeSig, 0, length);
  const tuplets = tupletsIn(filled.map(timed));
  const groups: { from: number; beats: FilledBeat[] }[] = [];
  for (const beat of filled) {
    const from = positionOf(beat.at) ?? 0;
    if (groups.length === 0 || !goesOnAt(tuplets, from)) groups.push({ from: groups.length === 0 ? 0 : from, beats: [] });
    groups.at(-1)!.beats.push(beat);
  }
  const stretches: Stretch[] = [];
  for (let index = 0; index < groups.length; index++) {
    const { from, beats: inside } = groups[index]!;
    const endOf = () => groups[index + 1]?.from ?? length;
    if (fills(inside.map(timed), from, endOf())) {
      stretches.push({ from, end: endOf(), beats: inside, whole: inside.length > 1 || inside[0]!.tuplet !== undefined });
      continue;
    }
    // Evened, it lasts so many 64ths: with what comes after it until it does.
    while (index + 1 < groups.length && (endOf() - from) % SHORTEST !== 0) inside.push(...groups[++index]!.beats);
    stretches.push({ from, end: endOf(), beats: evened(kind, inside, from, endOf(), timeSig), whole: true });
  }
  return stretches;
}

/**
 * The beats of a voice of a bar as a fragment of bars holds them (`packedBeats`): those over one
 * another, which are flagged, one after the other, all of them; any others where they are.
 */
export function beatsInTurn(kind: PartKind, stored: readonly TimedBeat[], bar: Parameters<typeof packedBeats>[1]): FragmentBeat[] {
  const beats = withoutVoids(stored);
  const spans = beats.map(timed);
  const overlap = spans.some((span, index) => index > 0 && span.at < Math.max(...spans.slice(0, index).map(({ end }) => end)));
  const taken = overlap ? packedBeats(beats, bar) : stretchesOf(kind, beats, bar.timeSig, endOfBeats(beats)).flatMap((stretch) => stretch.beats);
  return asFragment(taken);
}
