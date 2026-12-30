// What holds whatever the members do (docs/adr/0007; docs/spec/commands.md): any
// commands one after the other leave a score that can be read, every bar full, each command one undo
// step; and members who edit apart end with the same score, each with what they did where the other
// did nothing.
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import * as Y from "yjs";

import {
  addIntervalOnSelection,
  addNotes,
  ARTICULATIONS,
  articulationToggle,
  barLength,
  changeBeatAt,
  changeBeatsOnSelection,
  changeLengthAt,
  changeLengths,
  type Cursor,
  deleteAt,
  deleteSelection,
  docToJson,
  dotToggle,
  durationStep,
  enterNote,
  fermataToggle,
  filledBeats,
  flagsOf,
  graceToggle,
  hairpinToggle,
  lengthOf,
  LYRIC_FIELDS,
  makeTupletAt,
  moveChords,
  moveNotesAt,
  moveNotesOnSelection,
  moveNotesToVoice,
  type NoteMove,
  NOTE_VALUES,
  onNote,
  placesIn,
  placesOf,
  positionOf,
  readScore,
  removeTuplet,
  repeatAt,
  type ScoreJSON,
  scoreSchema,
  type Selection,
  setChord,
  setDynamic,
  setFret,
  setLyric,
  setText,
  settleCursor,
  slurToggle,
  spreadLyrics,
  type TimeSignature,
  tieNotes,
  toggleDiagrams,
  toggleOnSelection,
  type TypedDuration,
  UNITS,
  writeBeat,
  writeTied,
} from "../src/index";
import { apart, copyOf, editing, type Editing, fret, importedGuitar, over, wholeBars, type Where } from "./editing";
import { undoOf } from "./support";

// Many random runs each: seconds on a free computer, more than vitest's five on a busy one.
vi.setConfig({ testTimeout: 60_000 });

/** What a command is given: where the cursor is, what is selected, and what it writes. */
interface Given {
  doc: Y.Doc;
  cursor: Cursor;
  selection: Selection;
  duration: TypedDuration;
  /** Any number: a fret, how many notes of a tuplet, which of several. */
  n: number;
  by: 1 | -1;
}

const moves = (by: 1 | -1): NoteMove[] => [
  { move: "semitone", by },
  { move: "octave", by },
  { move: "step", by },
  { move: "string", by },
  { move: "accidental", accidental: "sharp" },
  { move: "accidental", accidental: "natural" },
  { move: "respell" },
];

/** A note the part of the cursor can hold. */
function noteFor({ doc, cursor, n }: Given) {
  const { kind } = docToJson(doc).parts.find(({ id }) => id === cursor.partId)!;
  if (kind === "fretted") return { [`s${cursor.line}`]: { fret: n } };
  return kind === "percussion" ? { p38: {} } : { [`n${50 + n}`]: {} };
}

const COMMANDS: Record<string, (given: Given) => unknown> = {
  writeNote: (given) => writeBeat(given.doc, given.cursor, given.duration, noteFor(given)),
  writeNoteAgain: (given) => writeBeat(given.doc, given.cursor, given.duration, noteFor(given)),
  writeRest: ({ doc, cursor, duration }) => writeBeat(doc, cursor, duration, {}),
  writeTied: ({ doc, cursor, duration }) => writeTied(doc, cursor, duration),
  addNotes: (given) => addNotes(given.doc, given.cursor, noteFor(given)),
  enterNote: ({ doc, cursor, duration }) => enterNote(doc, cursor, "E", duration),
  enterChordNote: ({ doc, cursor, duration }) => enterNote(doc, onNote(doc, cursor), "G", duration, { chord: true }),
  setFret: ({ doc, cursor, n }) => setFret(doc, cursor, n),
  changeLength: ({ doc, cursor, duration }) => changeLengthAt(doc, cursor, duration),
  halveOrDouble: ({ doc, selection, by }) => changeLengths(doc, selection, durationStep(by)),
  dots: ({ doc, selection }) => changeLengths(doc, selection, dotToggle(1)),
  triplet: ({ doc, cursor, duration }) => makeTupletAt(doc, cursor, duration, 3),
  tuplet: ({ doc, cursor, duration, n }) => makeTupletAt(doc, cursor, duration, 2 + (n % 8)),
  removeTuplet: ({ doc, cursor }) => removeTuplet(doc, cursor),
  delete: ({ doc, cursor }) => deleteAt(doc, onNote(doc, cursor)),
  deleteSelection: ({ doc, selection, cursor }) => deleteSelection(doc, selection, cursor),
  tie: ({ doc, cursor }) => tieNotes(doc, onNote(doc, cursor), null),
  tieSelection: ({ doc, selection, cursor }) => tieNotes(doc, cursor, selection),
  articulation: ({ doc, selection, cursor, n }) => toggleOnSelection(doc, selection, cursor, articulationToggle(ARTICULATIONS[n % 4]!)),
  move: ({ doc, cursor, n, by }) => moveNotesAt(doc, onNote(doc, cursor), moves(by)[n % 7]!),
  moveSelection: ({ doc, selection, cursor, n, by }) => moveNotesOnSelection(doc, selection, cursor, moves(by)[n % 7]!),
  otherVoice: ({ doc, cursor, n }) => moveNotesToVoice(doc, onNote(doc, cursor), null, n % 2 === 0 ? 0 : 1),
  selectionToVoice: ({ doc, selection, cursor, n }) => moveNotesToVoice(doc, cursor, selection, n % 2 === 0 ? 0 : 1),
  interval: ({ doc, selection, cursor, n }) => addIntervalOnSelection(doc, selection, cursor, 2 + (n % 7)),
  slur: ({ doc, selection, cursor }) => changeBeatsOnSelection(doc, selection, cursor, slurToggle),
  hairpin: ({ doc, selection, cursor }) => changeBeatsOnSelection(doc, selection, cursor, hairpinToggle("crescendo")),
  grace: ({ doc, selection, cursor }) => changeBeatsOnSelection(doc, selection, cursor, graceToggle("appoggiatura")),
  fermata: ({ doc, cursor }) => changeBeatAt(doc, cursor, fermataToggle),
  dynamic: ({ doc, cursor }) => changeBeatAt(doc, cursor, setDynamic("mf")),
  text: ({ doc, cursor, n }) => setText(doc, cursor, n % 2 ? "Am" : ""),
  chord: ({ doc, cursor, n }) => setChord(doc, cursor, [{ name: "Am7" }, { name: "F", diagram: { frets: [1, 1, 2, 3, 3, 1], firstFret: 1, barres: [1] } }, { name: "N.C." }, null][n % 4]!),
  moveChords: ({ doc, cursor, selection, by }) => changeBeatsOnSelection(doc, selection, cursor, moveChords(by)),
  diagrams: ({ doc, cursor, selection }) => changeBeatsOnSelection(doc, selection, cursor, toggleDiagrams()),
  lyric: ({ doc, cursor, n }) => setLyric(doc, cursor, n % 3 ? "la" : n % 2 ? "" : null, LYRIC_FIELDS[n % 4]),
  lyrics: ({ doc, cursor, n }) => spreadLyrics(doc, cursor, Array.from({ length: n % 5 }, () => "la"), LYRIC_FIELDS[n % 4]),
  lyricsOnSelection: ({ doc, selection }) => spreadLyrics(doc, selection, ["la-", "", "la"]),
  repeat: ({ doc, cursor }) => repeatAt(doc, onNote(doc, cursor), null),
  repeatSelection: ({ doc, cursor, selection }) => repeatAt(doc, cursor, selection),
};

/** One command, on places picked by number among those there are when it is given. */
const step = fc.record({
  command: fc.constantFrom(...Object.keys(COMMANDS)),
  places: fc.tuple(fc.nat(1000), fc.nat(1000), fc.nat(1000)),
  whole: fc.boolean(),
  line: fc.integer({ min: 1, max: 6 }),
  duration: fc.record({ value: fc.constantFrom(...NOTE_VALUES), dots: fc.constantFrom(0 as const, 0 as const, 1 as const, 2 as const) }),
  n: fc.integer({ min: 0, max: 24 }),
  by: fc.constantFrom(1 as const, -1 as const),
});
type Step = typeof step extends fc.Arbitrary<infer S> ? S : never;

/** Every voice a cursor can be in, by part. */
const VOICES = [["0:0"], ["0:0", "0:1"], ["0:0", "0:1", "1:0", "1:1"]];
const PARTS = { parts: ["fretted" as const, "percussion" as const, "grand" as const] };

/** Give a step's command to a member, in bars `from` to `to` only. */
function give({ at, barIds, partIds }: Pick<Editing, "at" | "barIds" | "partIds">, doc: Y.Doc, { command, places, whole, line, duration, n, by }: Step, from = 0, to = barIds.length - 1): void {
  const all = VOICES.slice(0, partIds.length).flatMap((voices, part) =>
    barIds.slice(from, to + 1).flatMap((_, index) => voices.flatMap((voice) => placesOf(doc, at("0", { bar: from + index, part, voice })).map((position) => at(position, { bar: from + index, part, voice, line })))),
  );
  const [cursor, anchor, focus] = places.map((place) => all[place % all.length]!) as [Cursor, Cursor, Cursor];
  COMMANDS[command]!({ doc, cursor, selection: whole ? wholeBars(anchor, focus) : over(anchor, focus), duration, n, by });
}

const overfull = (score: ScoreJSON) => flagsOf(score).filter(({ kind }) => kind === "overfull");

/**
 * The score a document reads as, once checked: all of it readable, legal, and each voice with beats
 * as long as its bar unless it is flagged. Of what members did at once, or a file has
 * (`broken`), a gap beside a part of a tuplet may be one no rests add up to: such a bar may be short
 * of a little, never longer.
 */
function readWhole(doc: Y.Doc, { broken = false } = {}): ScoreJSON {
  const { score, invalid } = readScore(doc);
  expect(invalid).toEqual([]);
  expect(scoreSchema.parse(score)).toEqual(score);
  const flagged = new Set(overfull(score).map((flag) => ("voice" in flag ? [flag.partId, flag.barId, flag.voice].join(" ") : "")));
  for (const part of score.parts) {
    for (const bar of score.bars) {
      for (const [voice, beats] of Object.entries(part.content[bar.id]!)) {
        for (const { at } of beats) expect(positionOf(at)).toBeDefined();
        // The cursor and the reader of the score agree on where it can stand.
        expect(placesOf(doc, { partId: part.id, barId: bar.id, voice })).toEqual(placesIn(part.content[bar.id]!, voice, bar));
        if (beats.length === 0 || flagged.has([part.id, bar.id, voice].join(" "))) continue;
        const missing = barLength(bar.timeSig) - filledBeats(beats, bar).reduce((sum, beat) => sum + lengthOf(beat), 0);
        expect(missing).toBeGreaterThanOrEqual(0);
        if (missing > 0) expect([broken, missing < UNITS / 16, beats.some((beat) => beat.tuplet !== undefined || positionOf(beat.at)! % (UNITS / 256) !== 0)]).toEqual([true, true, true]);
      }
    }
  }
  return score;
}

const METERS: TimeSignature[] = [
  { numerator: 4, denominator: 4 },
  { numerator: 6, denominator: 8 },
  { numerator: 5, denominator: 4 },
  { numerator: 7, denominator: 8 },
];

test("after any commands every bar is full with nothing over anything, all of it can be read, and each command is one undo step or none", () => {
  fc.assert(
    fc.property(fc.constantFrom(...METERS), fc.array(step, { minLength: 1, maxLength: 20 }), (timeSig, steps) => {
      const score = editing({ ...PARTS, bars: 3, timeSig });
      const { doc } = score;
      const undo = undoOf(doc);
      const states = [docToJson(doc)];
      for (const each of steps) {
        let transactions = 0;
        const count = () => transactions++;
        const undoable = undo.undoStack.length;
        doc.on("beforeTransaction", count);
        give(score, doc, each);
        doc.off("beforeTransaction", count);
        expect(transactions).toBeLessThanOrEqual(1);
        const now = readWhole(doc);
        expect(overfull(now)).toEqual([]);
        // What changed can be undone, and what cannot be undone changed nothing.
        if (undo.undoStack.length > undoable) states.push(now);
        else expect(now).toEqual(states.at(-1));
      }
      for (const state of states.slice(0, -1).reverse()) {
        undo.undo();
        expect(docToJson(doc)).toEqual(state);
      }
      expect(undo.canUndo()).toBe(false);
    }),
    { numRuns: 150 },
  );
});

/** What a file may leave in a bar of 4/4: any beats one after the other that fit, tuplets of one kind with beats missing among them. */
const sloppyBar = fc.constantFrom({ actual: 3, normal: 2 }, { actual: 5, normal: 4 }).chain((kind) => {
  const beat = fc.record({
    value: fc.constantFrom(2, 4, 4, 8, 8, 16),
    dots: fc.constantFrom(0, 0, 0, 1),
    tuplet: fc.constantFrom(undefined, kind),
    rest: fc.nat(3).map((each) => each === 0),
  });
  return fc.array(beat, { minLength: 1, maxLength: 12 }).map((beats) => {
    let time = 0;
    return beats.flatMap(({ value, dots, tuplet, rest }, index) => {
      const length = (1 / value) * (1 + dots / 2) * (tuplet ? tuplet.normal / tuplet.actual : 1);
      if (time + length > 1 + 1e-9) return [];
      time += length;
      return [{ value, dots, ...(tuplet && { tuplet }), notes: rest ? {} : fret(index) }];
    });
  });
});

test("in a bar of a file with tuplets some of whose beats are missing, commands go no further than the bar, and each is one undo step or none", () => {
  fc.assert(
    fc.property(sloppyBar, fc.array(step, { minLength: 1, maxLength: 6 }), (beats, steps) => {
      const doc = importedGuitar(beats);
      const barIds = ["b1", "b2"];
      const at = (position: string, { bar = 0, voice = "0:0", line = 1 }: Where = {}): Cursor => ({ partId: "p1", barId: barIds[bar]!, voice, at: position, line });
      expect(overfull(readWhole(doc, { broken: true }))).toEqual([]);
      const undo = undoOf(doc);
      for (const each of steps) {
        const before = docToJson(doc);
        const undoable = undo.undoStack.length;
        let transactions = 0;
        const count = () => transactions++;
        doc.on("beforeTransaction", count);
        give({ at, barIds, partIds: ["p1"] }, doc, each);
        doc.off("beforeTransaction", count);
        expect(transactions).toBeLessThanOrEqual(1);
        const now = readWhole(doc, { broken: true });
        expect(overfull(now)).toEqual([]);
        if (undo.undoStack.length === undoable) expect(now).toEqual(before);
        else {
          undo.undo();
          expect(docToJson(doc)).toEqual(before);
          undo.redo();
        }
      }
    }),
    { numRuns: 150 },
  );
});

test("two members editing anything at once end with the same score, which can be read, and go on editing it", () => {
  const steps = fc.array(step, { maxLength: 6 });
  fc.assert(
    fc.property(steps, steps, steps, (before, mine, theirs) => {
      const score = editing({ ...PARTS });
      for (const each of before) give(score, score.doc, each);
      const [a, b] = apart(
        score.doc,
        (doc) => mine.forEach((each) => give(score, doc, each)),
        (doc) => theirs.forEach((each) => give(score, doc, each)),
      ) as [Y.Doc, Y.Doc];
      expect(readWhole(b, { broken: true })).toEqual(readWhole(a, { broken: true }));
      for (const each of [...theirs, ...mine]) give(score, a, each);
      readWhole(a, { broken: true });
    }),
    { numRuns: 150 },
  );
});

test("two members editing different bars at once both keep all they did", () => {
  // At most a whole note: what is written at the end of a bar goes on into the next one only.
  const short = step.map((each): Step => ({ ...each, duration: { value: each.duration.value, dots: 0 } }));
  // Repeating a range writes past it, by as much as is selected: into the bar after at most when one is.
  const own = fc.array(short.filter(({ command }) => command !== "repeatSelection"), { minLength: 1, maxLength: 6 });
  fc.assert(
    fc.property(own, own, own, (before, mine, theirs) => {
      const score = editing({ ...PARTS, bars: 5 });
      for (const each of before) give(score, score.doc, each, 0, 0);
      const first = copyOf(score.doc);
      for (const each of mine) give(score, first, each, 0, 0);
      const second = copyOf(score.doc);
      for (const each of theirs) give(score, second, each, 3, 3);
      const bars = (doc: Y.Doc, barIds: string[]) => docToJson(doc).parts.map(({ content }) => barIds.map((id) => content[id]));
      const early = score.barIds.slice(0, 3);
      const late = score.barIds.slice(3);
      const wanted = [bars(first, early), bars(second, late)];
      const updates = [first, second].map((doc) => Y.encodeStateAsUpdate(doc));
      for (const doc of [first, second]) {
        for (const update of updates) Y.applyUpdate(doc, update);
        expect([bars(doc, early), bars(doc, late)]).toEqual(wanted);
      }
    }),
    { numRuns: 150 },
  );
});

test("a cursor stands on a place after whatever another member did, at the time it was or in what goes on then", () => {
  fc.assert(
    fc.property(fc.array(step, { maxLength: 5 }), fc.array(step, { minLength: 1, maxLength: 5 }), fc.nat(1000), (before, theirs, which) => {
      const score = editing({ ...PARTS });
      const { doc, at } = score;
      for (const each of before) give(score, doc, each);
      const places = placesOf(doc, at("0", { part: 2 }));
      const cursor = at(places[which % places.length]!, { part: 2 });
      for (const each of theirs) give(score, doc, each);
      const settled = settleCursor(doc, cursor)!;
      expect(placesOf(doc, cursor)).toContain(settled.at);
      expect(positionOf(settled.at)!).toBeLessThanOrEqual(positionOf(cursor.at)!);
      expect({ ...settled, at: cursor.at }).toEqual(cursor);
    }),
    { numRuns: 150 },
  );
});
