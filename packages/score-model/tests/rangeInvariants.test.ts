// What stays true whatever is copied, pasted, dropped and repeated, by one member and by two at once
// (docs/adr/0007; docs/spec/commands.md, 5.6 and 5.7), and what each of two members
// keeps who work in one bar. Every other command: invariants.test.ts.
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import * as Y from "yjs";

import {
  allParts,
  barLength,
  type BeatJSON,
  changeBeatAt,
  changeBeatsOnSelection,
  changeLengthAt,
  contentOf,
  type Cursor,
  deleteAt,
  deleteSelection,
  docToJson,
  dropFragment,
  fermataToggle,
  type FilledBeat,
  filledBeats,
  flagsOf,
  fragmentOfRange,
  fragmentOfSelection,
  fragmentSchema,
  hairpinToggle,
  isBarsFragment,
  jsonToDoc,
  lengthOf,
  makeTupletAt,
  moveNotesAt,
  type NoteJSON,
  partKindOf,
  partsOf,
  pasteRange,
  placesOf,
  positionKey,
  positionOf,
  rangeFragmentSchema,
  readScore,
  removeTuplet,
  repeatAt,
  type ScoreJSON,
  scoreSchema,
  SHORTEST,
  slurToggle,
  tieNotes,
  type TimeSignature,
  toggleAnacrusis,
  type TypedDuration,
  writeBeat,
  dottedStep,
  durationStep,
  moveNotesToVoice,
  onNote,
  scaleLengths,
} from "../src/index";
import { apart, copyOf, type Editing, editing, fret, HALF, over, wholeBars } from "./editing";
import { accepted, beatsOf, beatText, measureAs, transactionsOf } from "./support";

// Many random runs each: seconds on a free computer, more than vitest's five on a busy one.
vi.setConfig({ testTimeout: 60_000 });

const DURATIONS: TypedDuration[] = [{ value: 1 }, { value: 2 }, { value: 4 }, { value: 8, dots: 1 }, { value: 16 }, { value: 4, dots: 2 }, { value: 64 }];
const TIME_SIGNATURES: TimeSignature[] = [
  { numerator: 4, denominator: 4 },
  { numerator: 6, denominator: 8 },
  { numerator: 5, denominator: 8 },
];
/** The voices a command can be given at: of a guitar, of drums, of both staves of a keyboard. */
const VOICES = [
  { part: 0, voice: "0:0" },
  { part: 0, voice: "0:1" },
  { part: 1, voice: "0:0" },
  { part: 2, voice: "0:0" },
  { part: 2, voice: "0:1" },
  { part: 2, voice: "1:0" },
];
const PARTS = { parts: ["fretted" as const, "percussion" as const, "grand" as const] };

/** What a command is given: a place, another one (the other end of a selection, where to paste), a duration, and any number. */
interface Given {
  cursor: Cursor;
  other: Cursor;
  duration: TypedDuration;
  number: number;
}

/** A note the part of a cursor can hold. */
function noteFor(doc: Y.Doc, { partId, line }: Cursor, number: number): Record<string, NoteJSON> {
  const kind = partKindOf(partsOf(doc).get(partId));
  return kind === "fretted" ? fret(number % 25, line) : kind === "percussion" ? { p38: {} } : { [`n${48 + (number % 25)}`]: {} };
}

const chosen = ({ cursor, other, number }: Given) => (number % 2 === 0 ? over : wholeBars)(cursor, other);

/** What makes something to copy, each in the time of its cursor or selection and what it writes from there on. */
const WRITING: Record<string, (doc: Y.Doc, given: Given) => unknown> = {
  "a beat": (doc, { cursor, duration, number }) => writeBeat(doc, cursor, duration, noteFor(doc, cursor, number)),
  "another beat": (doc, { cursor, duration, number }) => writeBeat(doc, cursor, duration, noteFor(doc, cursor, number)),
  "a rest": (doc, { cursor, duration }) => writeBeat(doc, cursor, duration, {}),
  "a duration": (doc, { cursor, duration }) => changeLengthAt(doc, cursor, duration),
  "a tuplet": (doc, { cursor, duration, number }) => makeTupletAt(doc, cursor, duration, 2 + (number % 8)),
  "no tuplet": (doc, { cursor }) => removeTuplet(doc, cursor),
  delete: (doc, { cursor }) => deleteAt(doc, cursor),
  "delete a selection": (doc, given) => deleteSelection(doc, chosen(given), given.cursor),
  "a move": (doc, { cursor, number }) => moveNotesAt(doc, cursor, { move: "semitone", by: number % 2 === 0 ? 1 : -1 }),
  ties: (doc, given) => tieNotes(doc, given.cursor, chosen(given)),
  "a fermata": (doc, { cursor }) => changeBeatAt(doc, cursor, fermataToggle),
  "a hairpin": (doc, given) => changeBeatsOnSelection(doc, chosen(given), given.cursor, hairpinToggle("crescendo")),
  "a slur": (doc, given) => changeBeatsOnSelection(doc, chosen(given), given.cursor, slurToggle),
};

/** What takes a range and writes it somewhere else, over more or less time, or in the other voice. */
const PASTING: typeof WRITING = {
  "a copy pasted": (doc, given) => {
    const fragment = fragmentOfSelection(doc, chosen(given));
    if (fragment === undefined) return;
    expect(fragmentSchema.safeParse(fragment).error?.issues ?? []).toEqual([]);
    if (isBarsFragment(fragment)) dropFragment(doc, given.other, fragment);
    else pasteRange(doc, given.other, fragment);
  },
  "half or twice as long": (doc, given) => scaleLengths(doc, chosen(given), durationStep(given.number % 4 < 2 ? 1 : -1)),
  "a step longer or shorter": (doc, given) => scaleLengths(doc, chosen(given), dottedStep(given.number % 4 < 2 ? 1 : -1)),
  "another voice": (doc, given) => moveNotesToVoice(doc, onNote(doc, given.cursor), given.number % 4 < 2 ? null : chosen(given), given.number % 3 === 0 ? 0 : 1),
  R: (doc, { cursor }) => repeatAt(doc, cursor, null),
  "R over a selection": (doc, given) => repeatAt(doc, given.cursor, chosen(given)),
};
const COMMANDS = { ...WRITING, ...PASTING };

/** A command, and numbers that say where, on whatever score there is by then. */
const stepOf = (commands: typeof WRITING) =>
  fc.record({
    command: fc.constantFrom(...Object.keys(commands)),
    voice: fc.nat(VOICES.length - 1),
    bar: fc.nat(2),
    place: fc.nat(30),
    line: fc.integer({ min: 1, max: 4 }),
    toVoice: fc.nat(VOICES.length - 1),
    toBar: fc.nat(2),
    toPlace: fc.nat(30),
    duration: fc.constantFrom(...DURATIONS),
    number: fc.nat(100),
  });
const step = fc.oneof({ weight: 2, arbitrary: stepOf(WRITING) }, { weight: 1, arbitrary: stepOf(PASTING) });
type Step = typeof step extends fc.Arbitrary<infer S> ? S : never;

function cursorOf({ at, barIds }: Editing, doc: Y.Doc, voice: number, bar: number, place: number, line: number): Cursor {
  const start = at("0", { ...VOICES[voice]!, bar: bar % barIds.length, line });
  const places = placesOf(doc, start);
  return { ...start, at: places[place % places.length]! };
}

function act(score: Editing, doc: Y.Doc, { command, voice, bar, place, line, toVoice, toBar, toPlace, duration, number }: Step): void {
  COMMANDS[command]!(doc, { cursor: cursorOf(score, doc, voice, bar, place, line), other: cursorOf(score, doc, toVoice, toBar, toPlace, line), duration, number });
}

/** Every voice of a score with something in it, and its bar. */
function voicesIn(json: ScoreJSON): { beats: BeatJSON[]; bar: ScoreJSON["bars"][number]; partId: string; voice: string }[] {
  return json.parts.flatMap((part) =>
    json.bars.flatMap((bar) => Object.entries(part.content[bar.id] ?? {}).flatMap(([voice, beats]) => (beats.length > 0 ? [{ beats, bar, partId: part.id, voice }] : []))),
  );
}

const overfull = (json: ScoreJSON) => flagsOf(json).filter((flag) => flag.kind === "overfull");

/**
 * What is true of every document, whatever was done to it; the score it holds. Of members who wrote
 * at one time at once, part of a tuplet of one can stay beside a short beat of the other: between
 * them there may be less than a 64th, which no rest is short enough for (`apart`).
 */
function check(doc: Y.Doc, { apart: editedApart = false } = {}): ScoreJSON {
  const { score, invalid } = readScore(doc);
  expect(invalid).toEqual([]);
  // What is read is a legal score, and one that can be written and read again.
  expect(scoreSchema.safeParse(score).error?.issues ?? []).toEqual([]);
  expect(docToJson(jsonToDoc(score))).toEqual(score);
  // Every key a voice holds is a position, in its one form.
  for (const part of allParts(doc).values()) {
    for (const voices of contentOf(part).values()) {
      for (const voice of voices.values()) for (const at of voice.keys()) expect(positionKey(positionOf(at) ?? -1)).toBe(at);
    }
  }
  // A voice with beats fills its bar, one after the other, unless beats overlap or go past its end: then it is flagged.
  const flags = overfull(score);
  for (const { beats, bar, partId, voice } of voicesIn(score)) {
    if (bar.anacrusis || flags.some((flag) => flag.partId === partId && flag.barId === bar.id && flag.voice === voice)) continue;
    let end = 0;
    const followed = (at: number) => {
      expect(at).toBeGreaterThanOrEqual(end);
      expect(at - end).toBeLessThan(editedApart ? SHORTEST : 1);
    };
    for (const beat of filledBeats(beats, bar)) {
      followed(positionOf(beat.at)!);
      end = positionOf(beat.at)! + lengthOf(beat);
    }
    followed(barLength(bar.timeSig));
  }
  return score;
}

/** What sounds in every voice, in short, whether a rest is stored or not; nothing for one of rests only. */
function music(json: ScoreJSON): string[] {
  const sounds = (beats: FilledBeat[]) => beats.some((beat) => Object.keys(beat.notes).length > 0 || beat.tuplet !== undefined);
  return voicesIn(json).flatMap(({ beats, bar, partId, voice }) => {
    const filled = filledBeats(beats, bar);
    return sounds(filled) ? [`${partId} ${bar.id} ${voice}: ${filled.map((beat) => beatText({ ...beat, gap: true })).join(" ")}`] : [];
  });
}

test("one member copying and pasting anything anywhere leaves every bar full, nothing over anything; the whole score pasted over itself is itself", { timeout: 60_000 }, () => {
  fc.assert(
    fc.property(fc.constantFrom(...TIME_SIGNATURES), fc.boolean(), fc.array(step, { minLength: 1, maxLength: 15 }), (timeSig, pickup, steps) => {
      const score = editing({ ...PARTS, bars: 3, timeSig });
      const { doc, at } = score;
      if (pickup) toggleAnacrusis(doc, at("0"));
      for (const each of steps) {
        const transactions = transactionsOf(doc);
        act(score, doc, each);
        expect(transactions.count).toBeLessThanOrEqual(1);
        expect(overfull(check(doc))).toEqual([]);
      }
      const all = wholeBars(at("0"), at("0", { bar: 2, part: 2, voice: "1:0" }));
      const range = fragmentOfRange(docToJson(doc), all)!;
      expect(rangeFragmentSchema.safeParse(range).error?.issues ?? []).toEqual([]);
      // A pickup bar is as long as what is in it: pasted, the bars after it come at other times of theirs.
      if (pickup) return;
      const was = music(docToJson(doc));
      // A tie to no note is flagged, and not copied.
      if (flagsOf(docToJson(doc)).some((flag) => flag.kind === "danglingTie")) return;
      accepted(pasteRange(doc, at("0"), range));
      expect(music(check(doc))).toEqual(was);
      expect(fragmentOfRange(docToJson(doc), all)!.length).toBe(range.length);
    }),
    { numRuns: 300 },
  );
});

test("two members pasting anything at once end with the same score, a legal one, any range of which can be copied and pasted", { timeout: 60_000 }, () => {
  const steps = fc.array(step, { maxLength: 6 });
  fc.assert(
    fc.property(steps, steps, steps, stepOf({ "a copy pasted": PASTING["a copy pasted"]! }), (before, ones, others, last) => {
      const score = editing({ ...PARTS, bars: 3 });
      for (const each of before) act(score, score.doc, each);
      const [a, b] = apart(
        score.doc,
        (doc) => ones.forEach((each) => act(score, doc, each)),
        (doc) => others.forEach((each) => act(score, doc, each)),
      ) as [Y.Doc, Y.Doc];
      expect(readScore(b)).toEqual(readScore(a));
      check(a, { apart: true });
      for (const number of [0, 1]) act(score, a, { ...last, number });
      check(a, { apart: true });
    }),
    { numRuns: 300 },
  );
});

/**
 * Steps on a score of three bars of 4/4; then another time signature written on every bar there is by
 * then, nothing divided anew: what goes past the end of its bar is flagged. More steps on that. The
 * score as the time signature left it.
 */
function measuredAnew(before: Step[], timeSig: TimeSignature, after: Step[]): ScoreJSON {
  const score = editing({ ...PARTS, bars: 3 });
  const { doc } = score;
  for (const each of before) act(score, doc, each);
  const was = check(doc);
  // Not only the three it was made with: whole bars pasted near the end append more (commands.md, 5.7).
  for (const { id } of was.bars) measureAs(doc, id, timeSig.numerator, timeSig.denominator);
  const now = check(doc);
  expect(now.parts).toEqual(was.parts);
  const past = voicesIn(now).filter(({ beats }) => beats.some((beat) => positionOf(beat.at)! + lengthOf(beat) > barLength(timeSig)));
  expect(overfull(now)).toHaveLength(past.length);
  for (const each of after) act(score, doc, each);
  check(doc);
  return now;
}

test("beats past the end of a bar, or over one another, are flagged; what is there can still be edited, copied and pasted", { timeout: 60_000 }, () => {
  const steps = fc.array(step, { maxLength: 8 });
  fc.assert(
    fc.property(steps, fc.constantFrom(...TIME_SIGNATURES), steps, (before, timeSig, after) => void measuredAnew(before, timeSig, after)),
    { numRuns: 200 },
  );
});

test("beats past the end of a bar that a paste appended are flagged too", () => {
  const first: Step = { command: "a beat", voice: 0, bar: 0, place: 0, line: 1, toVoice: 0, toBar: 0, toPlace: 0, duration: { value: 1 }, number: 0 };
  const now = measuredAnew(
    [
      first,
      // Three whole bars of the keyboard put in from the third bar on: two bars more.
      { ...first, command: "a copy pasted", voice: 3, toVoice: 5, toBar: 2, number: 57 },
      // The three bars of the guitar once more after them: its whole note is in the fourth too.
      { ...first, command: "R over a selection", toBar: 2 },
    ],
    { numerator: 6, denominator: 8 },
    [],
  );
  expect(now.bars).toHaveLength(5);
  expect(overfull(now).map(({ barId }) => now.bars.findIndex(({ id }) => id === barId))).toEqual([0, 3]);
});

test("two members who change different times of a bar at once keep each all they did, whatever it was", { timeout: 60_000 }, () => {
  // Not what writes beside the place it is given: that may put in the other half the very music that is there, unseen here.
  const steps = fc.array(stepOf(WRITING), { minLength: 1, maxLength: 8 });
  const middle = positionOf("1/2")!;
  fc.assert(
    fc.property(fc.nat(VOICES.length - 1), steps, steps, (voice, ones, others) => {
      const score = editing({ ...PARTS, bars: 1 });
      const { doc, at } = score;
      const start = at("0", VOICES[voice]);
      for (const half of ["0", "1/2"]) writeBeat(doc, { ...start, at: half }, HALF, noteFor(doc, start, 7));

      const halves = (of: Y.Doc) => {
        const beats = beatsOf(of, start);
        const first = beats.filter((beat) => positionOf(beat.at)! < middle);
        return { first, second: beats.filter((beat) => !first.includes(beat)), apart: first.every((beat) => positionOf(beat.at)! + lengthOf(beat) <= middle) };
      };
      const had = halves(doc);
      /** What a member does of these steps in one half of the bar: a step that reaches into theirs is not done. */
      const work = (list: Step[], theirs: "first" | "second") => {
        let copy = copyOf(doc);
        for (const each of list) {
          const tried = copyOf(copy);
          act(score, tried, { ...each, voice, toVoice: voice });
          const now = halves(tried);
          if (now.apart && JSON.stringify(now[theirs]) === JSON.stringify(had[theirs])) copy = tried;
        }
        return copy;
      };
      const [a, b] = [work(ones, "second"), work(others, "first")];
      const wanted = { first: halves(a).first, second: halves(b).second, apart: true };
      const updates = [a, b].map((each) => Y.encodeStateAsUpdate(each));
      for (const each of [a, b]) for (const update of updates) Y.applyUpdate(each, update);
      expect(docToJson(b)).toEqual(docToJson(a));
      expect(halves(a)).toEqual(wanted);
      expect(overfull(check(a))).toEqual([]);
    }),
    { numRuns: 300 },
  );
});
