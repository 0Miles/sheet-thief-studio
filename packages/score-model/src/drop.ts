// Dropping a fragment of bars on a part (docs/spec/commands.md, 5.7): a phrase put in place, or a
// fragment of bars pasted (5.6). It replaces, one command: from the bar dropped on, as many bars
// of the part as the fragment has, every voice of them. A range pasted is written over what is at
// the cursor instead (ranges.ts).
import * as Y from "yjs";
import type { z } from "zod";

import { insertBars } from "./bars";
import { beatToY } from "./build";
import { writableCopy } from "./depth";
import { type BarsFragment, barsFragmentSchema, type FragmentBeat, inPlace } from "./phrases";
import {
  barsOf,
  contentMapOf,
  LOCAL,
  MAX_BARS,
  ordered,
  parsePlain,
  partKindOf,
  type PartKind,
  partSchemas,
  partsOf,
  readableVoicesOf,
  staffAndVoiceOf,
  staffCountOf,
  stringOfNoteKey,
  type YPart,
  type YVoice,
} from "./schema";
import { dropLooseTies, looseningTies } from "./ties";

/** Where a fragment is dropped: a part, and the bar its first bar goes in. */
export interface DropTarget {
  partId: string;
  barId: string;
}

/**
 * Why a drop did nothing (docs/spec/commands.md, 5.7): the part or bar is gone (or the part cannot
 * be read); the part is of another kind; the fragment uses a string or a staff the part has not;
 * the score would have more than `MAX_BARS` bars; the fragment does not pass the schema.
 */
export type DropRefusal = "gone" | "otherKind" | "tooManyStrings" | "otherStaves" | "tooManyBars" | "invalid";

/** What the shell tells the member after a drop, no dialog: the tuning differs (frets went in as they are), bars were appended. */
export type DropHint = "tuningDiffers" | "barsAppended";

/** A drop done: the bars it wrote, in order (those appended last), and what to tell the member. */
export interface Dropped {
  barIds: string[];
  hints: DropHint[];
}

/** The highest string the beats have a note on, in a grace chord too; 0 when none. */
function highestString(beats: Iterable<FragmentBeat>): number {
  let highest = 0;
  for (const { notes, grace } of beats) for (const key of Object.keys({ ...notes, ...grace?.notes })) highest = Math.max(highest, stringOfNoteKey(key) ?? 0);
  return highest;
}

/** Every beat of a fragment of bars, of every voice. */
function* beatsOfBars(fragment: BarsFragment): Generator<FragmentBeat> {
  for (const bar of fragment.bars) for (const beats of Object.values(bar.voices)) yield* beats;
}

/** How many staves a fragment uses: up to the last staff with a beat (a rest too) in any voice of it. */
function stavesUsed(fragment: BarsFragment): number {
  let used = 0;
  for (const bar of fragment.bars) {
    for (const [voice, beats] of Object.entries(bar.voices)) if (beats.length > 0) used = Math.max(used, staffAndVoiceOf(voice)[0] + 1);
  }
  return used;
}

const tuningSchema = partSchemas.fretted.shape.tuning;

/**
 * A fragment that passes its schema, as the copy that is written (`writableCopy`, #102: what zod
 * gives nests a few levels only, a bend of a note of a grace chord the deepest, so it always
 * passes); none for one that does not.
 */
export function validCopy<Schema extends z.ZodType>(schema: Schema, given: unknown): z.output<Schema> | undefined {
  const valid = schema.safeParse(given);
  return valid.success ? writableCopy(valid.data) : undefined;
}

/** Why beats taken from a part do not go on another: it is of another kind, or has not a string they use. */
export type MusicRefusal = "otherKind" | "tooManyStrings";

/**
 * How beats taken from a part of a kind, and of a tuning when fretted, go on a part of `kind`
 * (docs/spec/commands.md, 5.7, points 1, 6 and 7), dropped and pasted alike: refused, fret for
 * fret on another tuning, or as they are. A tuning that cannot be read says nothing of its
 * strings: any go on it, and it counts as another.
 */
export function fitOn(part: YPart, kind: PartKind, from: { kind: PartKind; tuning?: readonly number[] }, beats: Iterable<FragmentBeat>): MusicRefusal | "tuningDiffers" | "asItIs" {
  if (kind !== from.kind) return "otherKind";
  if (from.tuning === undefined) return "asItIs";
  const tuning = parsePlain(tuningSchema, part.get("tuning"));
  if (tuning.success && highestString(beats) > tuning.data.length) return "tooManyStrings";
  return tuning.success && JSON.stringify(tuning.data) === JSON.stringify(from.tuning) ? "asItIs" : "tuningDiffers";
}

/** Empty a voice and put beats in it, those of a fragment one after the other (`inPlace`), in the transaction of the drop. */
function refill(voice: YVoice, beats: readonly FragmentBeat[]): void {
  for (const key of [...voice.keys()]) voice.delete(key);
  for (const beat of inPlace(beats)) voice.set(beat.at, beatToY(beat));
}

/**
 * Drop a fragment of bars on a part, from a bar on, one command (docs/spec/commands.md, 5.7). Every
 * voice the part reads in those bars is emptied and filled with the fragment's beats where it is,
 * not replaced, so that beats someone types there meanwhile are kept, but where one of the
 * fragment's starts too: one of the two is left. Voices the fragment has nothing in stay empty.
 * Beats that do not fit in a bar of the score stand past its end, flagged. When the score has too
 * few bars, those missing are appended to every part (`insertBars`: the time signature of the bar
 * before) in the same transaction. Time signatures stay as the score has them. Refused, and
 * nothing changed, for a part of another kind, a string or a staff the fragment uses and the part
 * has not (a fretted part whose tuning cannot be read takes any string, telling the tuning
 * differs), or more than `MAX_BARS` bars; a fragment that does not pass `barsFragmentSchema` is
 * refused too, so that nothing the schema forbids gets into the document.
 */
export function dropFragment(doc: Y.Doc, target: DropTarget, given: BarsFragment): Dropped | DropRefusal {
  const fragment = validCopy(barsFragmentSchema, given);
  if (fragment === undefined) return "invalid";
  const part = partsOf(doc).get(target.partId);
  const kind = partKindOf(part);
  const order = ordered(barsOf(doc));
  const start = order.indexOf(target.barId);
  if (part === undefined || kind === undefined || contentMapOf(part) === undefined || start < 0) return "gone";
  const fit = fitOn(part, kind, fragment, beatsOfBars(fragment));
  if (fit === "otherKind" || fit === "tooManyStrings") return fit;
  if (stavesUsed(fragment) > staffCountOf(part)) return "otherStaves";
  const missing = Math.max(0, start + fragment.bars.length - order.length);
  if (order.length + missing > MAX_BARS) return "tooManyBars";
  const hints: DropHint[] = [...(fit === "tuningDiffers" ? [fit] : []), ...(missing > 0 ? (["barsAppended"] as const) : [])];

  const barIds = order.slice(start, start + fragment.bars.length);
  doc.transact(() => {
    // insertBars joins this transaction: the bars appended go with the rest, one undo step.
    if (missing > 0) barIds.push(...insertBars(doc, { after: order.at(-1) as string, count: missing }));
    fragment.bars.forEach((bar, index) => {
      const barId = barIds[index] as string;
      // The voices reading reads; one the document lacks is not made here (only the server fills, docs/spec/commands.md, section 9).
      for (const [key, voice] of readableVoicesOf(part, barId)) {
        const fill = () => refill(voice, bar.voices[key] ?? []);
        // What was tied to a note of the last bar written over, in the bar after it, is a note of its own now.
        if (index === fragment.bars.length - 1) looseningTies(doc, { partId: target.partId, barId, voice: key }, Infinity, fill);
        else fill();
      }
    });
    // What its notes went on from where it was taken may not be before them here.
    dropLooseTies(doc, readableVoicesOf(part, barIds[0]!).flatMap(([voice]) => barIds.map((barId) => ({ partId: target.partId, voice, barId, at: "0" }))));
  }, LOCAL);
  return { barIds, hints };
}
