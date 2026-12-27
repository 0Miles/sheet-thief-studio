// Phrase fragments (docs/spec/phrases.md, section 1): music without any id, the content of a
// phrase and of the clipboard. A fragment of bars is some bars of one part, all their voices; a
// range is a stretch of time over a run of staves (the clipboard only). The beats of both are in
// the order they are played, one after the other: where they stand is known once they are put in a
// score. Neither carries what the bars of a score share (tempo, key, repeats, sections) nor the capo.
import { z } from "zod";

import { grouped } from "./grouping";
import { newId } from "./order";
import { barLength, isPlain, lengthOf, positionKey, positionOf } from "./positions";
import {
  beatSchema,
  type BeatJSON,
  checkBeats,
  COMMON_TIME,
  isVoiceKey,
  jsonBytes,
  KIND_DEFAULTS,
  type PartJSON,
  type PartKind,
  partSchemas,
  positionSchema,
  recordOf,
  SCHEMA_VERSION,
  type ScoreJSON,
  timeSigSchema,
  tupletRatioSchema,
  voiceKey,
  voiceKeys,
} from "./schema";
import { beatsInTurn } from "./stretches";

/** The largest fragment, serialized as JSON in UTF-8 (docs/spec/schema.md, section 13). */
export const MAX_FRAGMENT_BYTES = 1024 * 1024;

/** Fields a fragment must not have, at its own level or a lower one: set at all, the fragment is refused (fields it does not know are left out, as reading does). */
function none<const Fields extends readonly string[]>(fields: Fields): { [Field in Fields[number]]: z.ZodOptional<z.ZodNever> } {
  return Object.fromEntries(fields.map((field) => [field, z.never().optional()])) as { [Field in Fields[number]]: z.ZodOptional<z.ZodNever> };
}

/** A tuplet as a fragment may come: a phrase or a clipboard of an earlier version, and what the recognizer gives, say no more than the ratio. */
const looseTupletSchema = tupletRatioSchema.and(z.object({ start: positionSchema.optional(), end: positionSchema.optional() }));

/** A beat as a fragment holds it: anything a beat of a score has but its position, which it must not have, nor an id. */
const fragmentBeatSchema = beatSchema.omit({ at: true }).extend({ ...none(["id", "at"]), tuplet: looseTupletSchema.optional() });
/** The time of its tuplet counts from the start of its bar in a fragment of bars, from the start of the range in a range. */
export type FragmentBeat = Omit<BeatJSON, "at">;

/** A bar of a fragment: its time signature and its voices ("staff:voice" to beats); none of what the bars of a score share. */
const fragmentBarSchema = z.object({
  timeSig: timeSigSchema,
  voices: recordOf(z.array(fragmentBeatSchema)),
  ...none(["id", "tempo", "keySig", "repeatStart", "repeatEnd", "voltas", "section", "anacrusis"]),
});

const bars = z.array(fragmentBarSchema).min(1);
const { tuning } = partSchemas.fretted.shape;
const { staves } = partSchemas.pitched.shape;

function withinSize(fragment: object): boolean {
  return jsonBytes(fragment) <= MAX_FRAGMENT_BYTES;
}

/** Strings of the part a fragment comes from: those of its tuning when fretted, none otherwise. */
function stringsOf(fragment: { tuning?: readonly number[] }): number {
  return fragment.tuning?.length ?? 0;
}

/** What no fragment of bars has: an id, a capo, and what a range has. */
const notOfBars = none(["id", "capo", "length"]);

/** Bars of one part: its kind, the tuning of a fretted part and the staves of a pitched one. */
export const barsFragmentSchema = z
  .discriminatedUnion("kind", [
    z.object({ ...notOfBars, ...none(["staves"]), kind: z.literal("fretted"), tuning, bars }),
    z.object({ ...notOfBars, ...none(["tuning", "staves"]), kind: z.literal("percussion"), bars }),
    z.object({ ...notOfBars, ...none(["tuning"]), kind: z.literal("pitched"), staves, bars }),
  ])
  .superRefine((fragment, context) => {
    const staffCount = fragment.kind === "pitched" ? fragment.staves.length : 1;
    fragment.bars.forEach((bar, index) => {
      for (const [voice, items] of Object.entries(bar.voices)) {
        const path = ["bars", index, "voices", voice];
        if (!isVoiceKey(voice, staffCount)) context.addIssue({ code: "custom", message: "not a voice of this part", path });
        checkBeats(context, fragment.kind, stringsOf(fragment), items, path);
      }
    });
  })
  .refine(withinSize, `more than ${MAX_FRAGMENT_BYTES} bytes of JSON`)
  .transform((fragment) => ({
    ...fragment,
    bars: fragment.bars.map((bar) => ({ ...bar, voices: Object.fromEntries(Object.entries(bar.voices).map(([voice, beats]) => [voice, grouped(beats, barLength(bar.timeSig))])) })),
  }));
export type BarsFragment = z.infer<typeof barsFragmentSchema>;

/**
 * The voices of a staff of a range, the first voice first, each of beats from the start of the range
 * on. One that ends before the range does is silent from there to its end; a second voice left out
 * says nothing of the second voice.
 */
const rangeVoices = z.array(z.array(fragmentBeatSchema)).min(1).max(2);

/** What a staff of a range has not: it is one staff, not a part. */
const notOfRangeStaff = none(["id", "capo", "staves"]);

/**
 * How long the beats of a voice of a range last in all; undefined unless they end where plain beats
 * can start. A tuplet cut short, as old scores have them, may be among them: what comes after it is
 * there up to where it is made up for.
 */
function timeOfVoice(beats: readonly Parameters<typeof lengthOf>[0][]): number | undefined {
  const time = beats.reduce((sum, beat) => sum + lengthOf(beat), 0);
  return isPlain(time) ? time : undefined;
}

/**
 * A stretch of time over staves in a row, of one part or of several: how long it is (as a
 * position is written), and each staff's kind, its tuning when fretted (what pasting checks the
 * strings against), and its voices.
 */
export const rangeFragmentSchema = z
  .object({
    ...none(["id", "capo", "tuning", "bars"]),
    kind: z.literal("range"),
    /** A note, or what of a chord stands on one line, copied by itself and not as a stretch of time: it goes in the voice typed in. */
    single: z.literal(true).optional(),
    length: positionSchema.refine((length) => length !== "0" && isPlain(positionOf(length) ?? 0), "no time, or a part of a tuplet"),
    staves: z
      .array(
        z.discriminatedUnion("kind", [
          z.object({ ...notOfRangeStaff, kind: z.literal("fretted"), tuning, voices: rangeVoices }),
          z.object({ ...notOfRangeStaff, ...none(["tuning"]), kind: z.literal("percussion"), voices: rangeVoices }),
          z.object({ ...notOfRangeStaff, ...none(["tuning"]), kind: z.literal("pitched"), voices: rangeVoices }),
        ]),
      )
      .min(1),
  })
  .superRefine(({ length, staves, single }, context) => {
    const time = positionOf(length) ?? 0;
    const beats = staves.flatMap(({ voices }) => voices.flat());
    if (single && (staves.length > 1 || staves[0]!.voices.length > 1 || beats.length !== 1 || beats[0]!.tuplet !== undefined || Object.keys(beats[0]!.notes).length === 0)) context.addIssue({ code: "custom", message: "not one beat of notes", path: ["single"] });
    staves.forEach((staff, index) => {
      staff.voices.forEach((beats, voice) => {
        const path = ["staves", index, "voices", voice];
        checkBeats(context, staff.kind, stringsOf(staff), beats, path);
        const taken = timeOfVoice(beats);
        if (taken === undefined) context.addIssue({ code: "custom", message: "a tuplet that is not whole", path });
        else if (taken > time) context.addIssue({ code: "custom", message: "longer than the range", path });
      });
    });
  })
  .refine(withinSize, `more than ${MAX_FRAGMENT_BYTES} bytes of JSON`)
  .transform((fragment) => ({ ...fragment, staves: fragment.staves.map((staff) => ({ ...staff, voices: staff.voices.map((beats) => grouped(beats)) })) }));
export type RangeFragment = z.infer<typeof rangeFragmentSchema>;

/** What the clipboard may hold: either fragment, told apart by `kind`. */
export const fragmentSchema = z.union([barsFragmentSchema, rangeFragmentSchema]);
export type Fragment = z.infer<typeof fragmentSchema>;

/** What a fragment of bars says about the part it is of, of each kind. */
type FragmentPart = BarsFragment extends infer Each ? (Each extends unknown ? Omit<Each, "bars"> : never) : never;

/** The fields of a fragment that say what part it is of: only those its kind has. */
function partFields(part: Pick<PartJSON, "kind" | "tuning" | "staves">): FragmentPart {
  if (part.kind === "fretted") return { kind: "fretted", tuning: [...part.tuning] };
  if (part.kind === "pitched") return { kind: "pitched", staves: part.staves.map((staff) => ({ ...staff })) as Extract<BarsFragment, { kind: "pitched" }>["staves"] };
  return { kind: "percussion" };
}

/**
 * The beats of a voice of a fragment of bars where they stand in their bar: one after the other
 * from its start. Those too many for the bar are kept too, past its end, as a score keeps them
 * when its time signature gets shorter: nothing is lost, and the bar is flagged overfull.
 */
export function inPlace(beats: readonly FragmentBeat[]): BeatJSON[] {
  let at = 0;
  return beats.map((beat) => {
    const placed = { ...beat, at: positionKey(at) };
    at += lengthOf(beat);
    return placed;
  });
}

/** Bars of a part of a score, from one to another, either first. */
export interface BarRange {
  partId: string;
  anchorBarId: string;
  focusBarId: string;
}

/**
 * The bars of a part from one bar to another (either first; both included), all their voices, as
 * a fragment: what "存成樂句" saves. Time nothing is written in is a rest up to the last beat of a
 * voice, and nothing after it (`beatsInTurn`). Beats that overlap, which are flagged, follow one
 * another there, all of them. Undefined when the score has no such part or bar.
 */
export function fragmentOfBars(score: ScoreJSON, range: BarRange): BarsFragment | undefined {
  const part = score.parts.find((item) => item.id === range.partId);
  const anchor = score.bars.findIndex((bar) => bar.id === range.anchorBarId);
  const focus = score.bars.findIndex((bar) => bar.id === range.focusBarId);
  if (part === undefined || anchor < 0 || focus < 0) return undefined;
  const picked = score.bars.slice(Math.min(anchor, focus), Math.max(anchor, focus) + 1);
  return {
    ...partFields(part),
    bars: picked.map((bar) => ({
      timeSig: { ...bar.timeSig },
      voices: Object.fromEntries(Object.entries(part.content[bar.id] ?? {}).map(([voice, beats]) => [voice, beatsInTurn(part.kind, beats, bar)])),
    })),
  } as BarsFragment;
}

/**
 * A fragment as a score of a single part, the way the phrase editor edits it: every id made
 * anew, in the form docToJson gives (each staff's first voice always there, its second only when
 * it has beats). A phrase saved when bars could be other than full opens too: what its beats leave
 * of a bar is a rest, and those too many for it stand past its end, flagged (`inPlace`). The bars carry their time signatures only; the part has no name and the
 * program of its kind.
 */
export function fragmentToScore(fragment: BarsFragment): ScoreJSON {
  const kind: PartKind = fragment.kind;
  const partStaves = fragment.kind === "pitched" ? fragment.staves : KIND_DEFAULTS[kind].staves;
  const barIds = fragment.bars.map(() => newId());
  const content = Object.fromEntries(
    fragment.bars.map((bar, index) => [
      barIds[index]!,
      Object.fromEntries(
        voiceKeys(partStaves.length)
          .map((voice): [string, BeatJSON[]] => [voice, inPlace(bar.voices[voice] ?? [])])
          .filter(([voice, items]) => items.length > 0 || voice.endsWith(":0")),
      ),
    ]),
  );
  const part = {
    id: newId(),
    name: "",
    kind,
    tuning: fragment.kind === "fretted" ? [...fragment.tuning] : [],
    capo: 0,
    program: KIND_DEFAULTS[kind].program,
    staves: partStaves.map((staff) => ({ ...staff })),
    content,
  } as PartJSON;
  return { schemaVersion: SCHEMA_VERSION, title: "", bars: fragment.bars.map((bar, index) => ({ id: barIds[index]!, timeSig: { ...bar.timeSig } })), parts: [part] };
}

/** The whole of a score of a single part as a fragment: what the phrase editor saves. Throws unless the score has one part and a bar. */
export function scoreToFragment(score: ScoreJSON): BarsFragment {
  const [part] = score.parts;
  const first = score.bars[0];
  const last = score.bars.at(-1);
  if (score.parts.length !== 1 || part === undefined || first === undefined || last === undefined) {
    throw new Error(`a phrase is a score of one part and at least one bar, not ${score.parts.length} parts and ${score.bars.length} bars`);
  }
  return fragmentOfBars(score, { partId: part.id, anchorBarId: first.id, focusBarId: last.id })!;
}

/**
 * A new, blank phrase of a part like this one (docs/spec/phrases.md, section 3): one empty bar
 * of 4/4.
 */
export function blankFragment(part: Pick<PartJSON, "kind" | "tuning" | "staves">): BarsFragment {
  const voices = Object.fromEntries(part.staves.map((_, staff) => [voiceKey(staff, 0), []]));
  return { ...partFields(part), bars: [{ timeSig: { ...COMMON_TIME }, voices }] } as BarsFragment;
}
