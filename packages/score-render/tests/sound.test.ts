// What a projected score sounds like: the MIDI alphaTab generates from it (question S6).
import * as alphaTab from "@coderline/alphatab";
import {
  addPart,
  type BeatChange,
  type BeatJSON,
  BEND_TYPES,
  type BendType,
  changeBeatAt,
  createScore,
  cursorAt,
  docToJson,
  DRUM_PIECES,
  dynamicCycle,
  extendSelection,
  type GraceType,
  insertBars,
  type NoteJSON,
  positionKey,
  type ScoreJSON,
  addNotes,
  setRepeat,
  setVoltas,
  slapPopCycle,
  strokeCycle,
  toggleAnacrusis,
  UNITS,
  writeBeat,
} from "@studio/score-model";
import { expect, test } from "vitest";
import * as Y from "yjs";

import { projectScore } from "../src/projection";
import { barAtTick } from "../src/ticks";
import { write } from "./writing";

const settings = new alphaTab.Settings();
const { DynamicValue } = alphaTab.model;
// alphaTab's default, which the engine keeps: let ring holds a note on in this mode only.
settings.notation.notationMode = alphaTab.NotationMode.GuitarPro;

test("alphaTab's default notation mode is the one the sound tests play in", () => {
  // The engine sets none: if alphaTab's default changes, let ring may sound otherwise in the app.
  expect(new alphaTab.Settings().notation.notationMode).toBe(alphaTab.NotationMode.GuitarPro);
});

/** The notes alphaTab would play for a score: channel, key and tick of every note-on, in order. */
function notesPlayed(doc: Y.Doc): { channel: number; key: number; tick: number }[] {
  const { score } = projectScore(docToJson(doc), settings);
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  return file.events
    .filter((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent)
    .map((event) => ({ channel: event.channel, key: event.noteKey, tick: event.tick }))
    .sort((a, b) => a.tick - b.tick || a.key - b.key);
}

test("every drum piece of the table sounds on the percussion channel with its General MIDI key", () => {
  const doc = new Y.Doc();
  createScore(doc, "Kit");
  const pieces = Object.values(DRUM_PIECES);
  const [barId] = insertBars(doc, { after: null, count: 1, timeSig: { numerator: pieces.length, denominator: 4 } });
  const drums = addPart(doc, { name: "Drums", kind: "percussion" });
  write(doc, drums, barId!, pieces.map((piece) => [4, { [`p${piece.id}`]: {} }]));
  const played = notesPlayed(doc);
  expect(played.map((note) => note.channel)).toEqual(pieces.map(() => 9));
  expect(played.map((note) => note.key)).toEqual(pieces.map((piece) => piece.midi));
  expect(played.map((note) => note.tick)).toEqual(pieces.map((_, index) => index * 960));
});

test("a pitch sounds the same however it is spelled, and a fretted note sounds its string plus its fret", () => {
  const doc = new Y.Doc();
  createScore(doc, "Pitches");
  const [barId] = insertBars(doc, { after: null, count: 1 });
  const keys = addPart(doc, { name: "Keys", kind: "pitched", program: 0 });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  write(doc, keys, barId!, [
    [2, { n61: { spell: "C#" } }],
    [2, { n61: { spell: "Db" } }],
  ]);
  write(doc, guitar, barId!, [[1, { s6: { fret: 3 } }]]);
  const played = notesPlayed(doc);
  expect(played.map((note) => [note.tick, note.key])).toEqual([
    [0, 43],
    [0, 61],
    [1920, 61],
  ]);
  // The two parts do not share a channel, and neither is the percussion channel.
  expect(new Set(played.map((note) => note.channel)).size).toBe(2);
  expect(played.map((note) => note.channel)).not.toContain(9);
});

/** How a note sounds: its loudness, how long it lasts in ticks, and how many times its pitch is bent. */
interface NoteSound {
  velocity: number;
  length: number;
  bends: number;
}

/**
 * The MIDI alphaTab makes of the note on string 3 of a guitar (G3, so fret 5 is MIDI 60) when it
 * is `note`: a quarter beat, followed by a quarter with the open first string, then rests. With
 * the note's MIDI key.
 */
function midiOf(note: NoteJSON): { file: alphaTab.midi.MidiFile; key: number } {
  const doc = new Y.Doc();
  createScore(doc, "Techniques");
  const [barId] = insertBars(doc, { after: null, count: 1 });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  write(doc, guitar, barId!, [
    [4, { s3: note }],
    [4, { s1: { fret: 0 } }],
  ]);
  const { score } = projectScore(docToJson(doc), settings);
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  return { file, key: 55 + (note.fret ?? 0) };
}

/** How the note on string 3 of a guitar sounds when it is `note` (`midiOf`). */
function soundOf(note: NoteJSON): NoteSound {
  const { file, key } = midiOf(note);
  const on = file.events.find((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent && event.noteKey === key)!;
  const off = file.events.find((event) => event instanceof alphaTab.midi.NoteOffEvent && event.noteKey === key && event.tick >= on.tick)!;
  const bends = file.events.filter((event) => event instanceof alphaTab.midi.NoteBendEvent && event.noteKey === key).length;
  return { velocity: on.noteVelocity, length: off.tick - on.tick, bends };
}

test("the techniques alphaTab plays change how the note sounds: ghost softer, accent louder, staccato, palm mute and dead shorter, let ring longer, vibrato bent", () => {
  const plain = soundOf({ fret: 5 });
  expect(plain.length).toBe(960);
  const ghost = soundOf({ fret: 5, ghost: true });
  expect(ghost.velocity).toBeLessThan(plain.velocity);
  expect({ ...ghost, velocity: plain.velocity }).toEqual(plain);
  const accent = soundOf({ fret: 5, accent: true });
  expect(accent.velocity).toBeGreaterThan(plain.velocity);
  expect({ ...accent, velocity: plain.velocity }).toEqual(plain);
  expect(soundOf({ fret: 5, staccato: true })).toEqual({ ...plain, length: 480 });
  for (const short of [soundOf({ fret: 5, palmMute: true }), soundOf({ fret: 5, dead: true })]) {
    expect(short.length).toBeLessThan(plain.length);
    expect({ ...short, length: plain.length }).toEqual(plain);
  }
  // Let ring holds the note on while the next beat plays another string, up to the rest after it.
  expect(soundOf({ fret: 5, letRing: true })).toEqual({ ...plain, length: 1920 });
  const vibrato = soundOf({ fret: 5, vibrato: true });
  expect(vibrato.bends).toBeGreaterThan(plain.bends);
  expect({ ...vibrato, bends: plain.bends }).toEqual(plain);
  // Tap is only drawn: alphaTab plays a tapped note as any other, so it is tested in the projection only.
});

test("a dead note without a fret sounds, short, on its open string", () => {
  const fretless = soundOf({ dead: true });
  expect(fretless).toEqual(soundOf({ fret: 0, dead: true }));
  expect(fretless.length).toBeLessThan(soundOf({ fret: 0 }).length);
});

/**
 * The notes alphaTab plays for one beat of a guitar, a chord of three strings (the open G, B and
 * high E), after `changes` marked it: key, velocity and tick of each note-on, lowest string first.
 */
function chordPlayed(...changes: BeatChange<unknown>[]): { key: number; velocity: number; tick: number }[] {
  const doc = new Y.Doc();
  createScore(doc, "Chord");
  const [barId] = insertBars(doc, { after: null, count: 1 });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  const beat = write(doc, guitar, barId!, [[4, { s1: { fret: 0 }, s2: { fret: 0 }, s3: { fret: 0 } }]]);
  for (const change of changes) changeBeatAt(doc, beat, change);
  const { score } = projectScore(docToJson(doc), settings);
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  return file.events
    .filter((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent)
    .map((event) => ({ key: event.noteKey, velocity: event.noteVelocity, tick: event.tick }))
    .sort((a, b) => a.key - b.key);
}

test("a dynamic changes how loud the notes of its beat are, softer for pp, louder for ff, and nothing else", () => {
  const plain = chordPlayed();
  expect(plain.map((note) => [note.key, note.tick])).toEqual([
    [55, 0],
    [59, 0],
    [64, 0],
  ]);
  const velocities = (changes: number) => chordPlayed(...Array.from({ length: changes }, () => dynamicCycle)).map((note) => note.velocity);
  const [pp, p, mp, mf, f, ff] = [1, 2, 3, 4, 5, 6].map(velocities);
  // A beat without a dynamic plays as f.
  expect(f).toEqual(plain.map((note) => note.velocity));
  const loudness = [pp, p, mp, mf, f, ff].map((each) => each![0]!);
  expect([...loudness].sort((a, b) => a - b)).toEqual(loudness);
  expect(new Set(loudness).size).toBe(6);
  expect(chordPlayed(dynamicCycle).map(({ key, tick }) => [key, tick])).toEqual(plain.map(({ key, tick }) => [key, tick]));
});

test("a stroke spreads the starts of the notes of its beat: down from the lowest string, up from the highest", () => {
  const starts = (notes: { key: number; tick: number }[]) => notes.map((note) => note.tick);
  const down = starts(chordPlayed(strokeCycle));
  expect(down[0]).toBe(0);
  expect(down[0]).toBeLessThan(down[1]!);
  expect(down[1]).toBeLessThan(down[2]!);
  const up = starts(chordPlayed(strokeCycle, strokeCycle));
  expect(up[2]).toBe(0);
  expect(up[2]).toBeLessThan(up[1]!);
  expect(up[1]).toBeLessThan(up[0]!);
  // Slap and pop are only drawn: alphaTab plays them as any other beat, so they are tested in the projection only.
  expect(chordPlayed(slapPopCycle)).toEqual(chordPlayed());
});

test("a dynamic holds from its beat on, in its part and voice: the beats after it, in its bar and the next, are as soft and marked no f", () => {
  const doc = new Y.Doc();
  createScore(doc, "Softly");
  const barIds = insertBars(doc, { after: null, count: 2 });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  const plain = addPart(doc, { name: "Other", kind: "fretted" });
  const beats = [0, 1, 2].map((index) => write(doc, guitar, barIds[index === 2 ? 1 : 0]!, [[4, { s3: { fret: index } }]]));
  changeBeatAt(doc, beats[0]!, dynamicCycle);
  write(doc, plain, barIds[1]!, [[4, { s3: { fret: 4 } }]]);
  const { score } = projectScore(docToJson(doc), settings);
  const drawn = [0, 0, 1].map((bar, index) => score.tracks[0]!.staves[0]!.bars[bar]!.voices[0]!.beats[bar === 0 ? index : 0]!);
  expect(drawn.map((beat) => beat.dynamics)).toEqual([DynamicValue.PP, DynamicValue.PP, DynamicValue.PP]);
  // The other part is not this one's voice: it plays at alphaTab's own f.
  expect(score.tracks[1]!.staves[0]!.bars[1]!.voices[0]!.beats[0]!.dynamics).toBe(DynamicValue.F);

  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  const ons = file.events.filter((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent);
  const velocityOf = (key: number, tick: number) => ons.find((event) => event.noteKey === key && event.tick === tick)!.noteVelocity;
  // G3, G#3 in the first bar, A3 in the next: all as soft as the pp, softer than the other part's B3 at f.
  const soft = [velocityOf(55, 0), velocityOf(56, 960), velocityOf(57, 3840)];
  expect(soft).toEqual([soft[0], soft[0], soft[0]]);
  expect(soft[0]).toBeLessThan(velocityOf(59, 3840));
});

test("a dynamic written on a rest holds from the rest, drawn on a later beat or not: it sounds as written on the first note after it (#97)", () => {
  /** A guitar: a rest, two notes, and a note in the next bar; `marked` is the beat given a pp (none: none). */
  const played = (marked?: 0 | 1) => {
    const doc = new Y.Doc();
    createScore(doc, "Softly");
    const barIds = insertBars(doc, { after: null, count: 2 });
    const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
    const beats = [null, 0, 1, 2].map((fret, index) => write(doc, guitar, barIds[index === 3 ? 1 : 0]!, [[4, fret === null ? {} : { s3: { fret } }]]));
    if (marked !== undefined) changeBeatAt(doc, beats[marked]!, dynamicCycle);
    return eventsOf(doc);
  };
  expect(played(0)).toEqual(played(1));
  expect(played(0)).not.toEqual(played());
});

/** Every event alphaTab generates for the guitar of a score, in a form that can be compared: what, when, which key, how loud or how bent. */
function eventsOf(doc: Y.Doc): string[] {
  const { score } = projectScore(docToJson(doc), settings);
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  return file.events.flatMap((event) => {
    if (event instanceof alphaTab.midi.NoteOnEvent) return [`on ${event.tick} ${event.noteKey} ${event.noteVelocity}`];
    if (event instanceof alphaTab.midi.NoteOffEvent) return [`off ${event.tick} ${event.noteKey}`];
    if (event instanceof alphaTab.midi.NoteBendEvent) return [`bend ${event.tick} ${event.noteKey} ${event.value}`];
    return [];
  });
}

/**
 * Two quarters on string 3 of a guitar, frets 5 and 7, over a bar line when `across`;
 * the first with `fields`, the second with `second`.
 */
function twoNotes(fields: Partial<NoteJSON>, { across = false, second = {} }: { across?: boolean; second?: Partial<NoteJSON> } = {}): string[] {
  const doc = new Y.Doc();
  createScore(doc, "Links");
  const barIds = insertBars(doc, { after: null, count: 2 });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  writeBeat(doc, { ...cursorAt(doc, guitar, barIds[0]!), at: across ? "3/4" : "0" }, { value: 4 }, { s3: { fret: 5, ...fields } });
  write(doc, guitar, barIds[across ? 1 : 0]!, [[4, { s3: { fret: 7, ...second } }]]);
  return eventsOf(doc);
}

test("a hammer-on, a legato slide and a shift slide sound otherwise than the same two notes plain, in a bar and across a bar line", () => {
  for (const across of [false, true]) {
    const plain = twoNotes({}, { across });
    const ons = (events: string[]) => events.filter((event) => event.startsWith("on "));
    // A hammer-on: the note it goes on to is softer, nothing else changes.
    const hammer = twoNotes({ legato: true }, { across });
    expect(hammer).not.toEqual(plain);
    const [firstOn, secondOn] = ons(hammer).map((event) => Number(event.split(" ")[3]));
    expect(secondOn).toBeLessThan(Number(ons(plain)[1]!.split(" ")[3]));
    expect(firstOn).toBe(Number(ons(plain)[0]!.split(" ")[3]));
    // A pull-off, from fret 9 down to 7, as well.
    const pullOff = ons(twoNotes({ fret: 9, legato: true }, { across })).map((event) => Number(event.split(" ")[3]));
    expect(pullOff[1]).toBeLessThan(Number(ons(twoNotes({ fret: 9 }, { across }))[1]!.split(" ")[3]));
    // A legato slide bends the first note up to the second, which is not struck again.
    const legato = twoNotes({ slideOut: "legato" }, { across });
    expect(ons(legato)).toHaveLength(1);
    expect(legato.filter((event) => event.startsWith("bend ")).length).toBeGreaterThan(plain.filter((event) => event.startsWith("bend ")).length);
    // A shift slide bends the first note too, and strikes the second.
    const shift = twoNotes({ slideOut: "shift" }, { across });
    expect(ons(shift)).toHaveLength(2);
    expect(shift).not.toEqual(plain);
    expect(shift).not.toEqual(legato);
  }
});

test("a slide out up or down, and a slide in from below or above, bend the note they are on: each its own way", () => {
  const plain = twoNotes({});
  const slides = [{ slideOut: "outUp" }, { slideOut: "outDown" }, { slideIn: "inBelow" }, { slideIn: "inAbove" }] as const;
  const sounds = slides.map((fields) => twoNotes(fields));
  for (const sound of sounds) expect(sound).not.toEqual(plain);
  expect(new Set(sounds.map((sound) => sound.join("|"))).size).toBe(slides.length);
});

test("a dangling link sounds as the note would plain: alphaTab is not told of it", () => {
  const doc = new Y.Doc();
  createScore(doc, "Dangling");
  const [barId] = insertBars(doc, { after: null, count: 1 });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  const first = write(doc, guitar, barId!, [[4, { s3: { fret: 5 } }]]);
  write(doc, guitar, barId!, [
    [4, {}],
    [4, { s3: { fret: 7 } }],
  ]);
  const plain = eventsOf(doc);
  for (const fields of [{ legato: true }, { slideOut: "legato" }, { slideOut: "shift" }] as const) {
    addNotes(doc, first, { s3: { fret: 5, ...fields } });
    expect(eventsOf(doc)).toEqual(plain);
  }
});

/**
 * How a bent note's pitch goes, in semitones: the value of each pitch bend alphaTab sends the note
 * (fret 5 on string 3, MIDI 60, as `midiOf` plays it), read against the pitch bend
 * range it sets its channel to (RPN 0, the data entry controller). alphaTab sends a note its own
 * pitch bend, MIDI 2.0's, of 32 bits: 2^31 is no bend, and 2^31 above it the whole range.
 */
function bendOf(bend: NoteJSON["bend"]): number[] {
  const { file, key } = midiOf(bend ? { fret: 5, bend } : { fret: 5 });
  const on = file.events.find((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent && event.noteKey === key)!;
  const range = file.events.find(
    (event): event is alphaTab.midi.ControlChangeEvent => event instanceof alphaTab.midi.ControlChangeEvent && event.channel === on.channel && event.controller === alphaTab.midi.ControllerType.DataEntryCoarse,
  )!.value;
  return file.events.filter((event): event is alphaTab.midi.NoteBendEvent => event instanceof alphaTab.midi.NoteBendEvent && event.noteKey === key).map((event) => (event.value - 2 ** 31) / (2 ** 31 / range));
}

test.each([1, 2, 3, 4])("a bend of %i semitones sends pitch bends whose highest is that many semitones up, for every shape", (semitones) => {
  for (const type of BEND_TYPES) {
    const pitch = bendOf({ type, semitones });
    expect(Math.max(...pitch)).toBeCloseTo(semitones);
    expect(Math.min(...pitch)).toBeGreaterThanOrEqual(0);
  }
});

test("each shape of bend goes its own way: up and held, up and down, struck bent and held, struck bent and let down", () => {
  const ends = (type: BendType) => {
    const pitch = bendOf({ type, semitones: 2 });
    return [pitch[0], pitch.at(-1)].map((value) => Math.round(value! * 100) / 100);
  };
  expect(ends("bend")).toEqual([0, 2]);
  expect(ends("bendRelease")).toEqual([0, 0]);
  expect(ends("preBend")).toEqual([2, 2]);
  expect(ends("preBendRelease")).toEqual([2, 0]);
  // Up and down: a bend and release reaches 2 on the way.
  expect(Math.max(...bendOf({ type: "bendRelease", semitones: 2 }))).toBeCloseTo(2);
});

test("a note with no bend is sent only the pitch bend that sets it to none", () => {
  expect(bendOf(undefined)).toEqual([0]);
});

/** The MIDI key the note on string 3 of a guitar (G3, MIDI 55 open) sounds when it is `note` (`midiOf`): the first note-on. */
function keyOf(note: NoteJSON): number {
  const { file } = midiOf(note);
  return file.events.find((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent && event.tick === 0)!.noteKey;
}

test("a natural harmonic at the 12th fret sounds an octave over the open string; at the 7th and 5th, an octave and a fifth, and two octaves; at a fret with no node, the open string", () => {
  const open = keyOf({ fret: 0 });
  expect(open).toBe(55);
  expect(keyOf({ fret: 12, harmonic: "natural" })).toBe(open + 12);
  expect(keyOf({ fret: 7, harmonic: "natural" })).toBe(open + 19);
  expect(keyOf({ fret: 5, harmonic: "natural" })).toBe(open + 24);
  // A whole fret alphaTab's table gives no interval sounds the open string, as the spec says
  // (schema.md, section 8). Fret 2 is one: the table's node near it is at 2.4, between frets, and
  // a natural harmonic is given its own fret, 2.
  for (const fret of [0, 1, 2, 11, 13, 25]) expect(keyOf({ fret, harmonic: "natural" })).toBe(open);
});

test("a pinch or an artificial harmonic sounds otherwise than the note plain: an octave over its fret", () => {
  const plain = keyOf({ fret: 5 });
  expect(plain).toBe(60);
  for (const harmonic of ["pinch", "artificial"] as const) {
    const key = keyOf({ fret: 5, harmonic });
    expect(key).not.toBe(plain);
    expect(key).toBe(plain + 12);
  }
});

/** Four bars of 4/4 for a guitar, a quarter on its first string in each, fret 1 to 4: which bar sounds is the key less 64. */
function fourBars() {
  const doc = new Y.Doc();
  createScore(doc, "Repeats");
  const barIds = insertBars(doc, { after: null, count: 4 });
  const guitar = addPart(doc, { name: "Guitar", kind: "fretted" });
  barIds.forEach((barId, index) => write(doc, guitar, barId, [[4, { s1: { fret: index + 1 } }]]));
  const at = (bar: number) => cursorAt(doc, guitar, barIds[bar]!);
  const range = (first: number, last: number) => extendSelection(null, at(first), at(last), "bar");
  const barsPlayed = () => notesPlayed(doc).map((note) => note.key - 64);
  return { doc, at, range, barsPlayed };
}

test("bars 2 to 3 repeated, played twice, bar 3 the first ending and bar 4 the second: the bars sound 1, 2, 3, 2, 4", () => {
  const { doc, at, range, barsPlayed } = fourBars();
  expect(barsPlayed()).toEqual([1, 2, 3, 4]);
  setRepeat(doc, at(1), range(1, 2), { times: 2 });
  setVoltas(doc, at(2), null, [1]);
  setVoltas(doc, at(3), null, [2]);
  expect(barsPlayed()).toEqual([1, 2, 3, 2, 4]);
  // One after another, a bar of 4/4 each.
  expect(notesPlayed(doc).map((note) => note.tick)).toEqual([0, 1, 2, 3, 4].map((bar) => bar * 3840));
});

test("a repeat played three times in all plays its bars three times", () => {
  const { doc, at, range, barsPlayed } = fourBars();
  setRepeat(doc, at(1), range(1, 2), { times: 3 });
  expect(barsPlayed()).toEqual([1, 2, 3, 2, 3, 2, 3, 4]);
});

// Repeats two members can leave by setting them at once (docs/spec/commands.md, section 6): legal,
// not flagged, played by alphaTab's rules. The orders are alphaTab 1.9.0's: an upgrade that plays
// them otherwise shows here.
test("repeats over 1-4 and 2-3 set at once, or over 1-3 and 2-4 (the same marks), play the inner one twice inside each pass of the outer", () => {
  const pairs: [[number, number], [number, number]][] = [
    [
      [0, 3],
      [1, 2],
    ],
    [
      [0, 2],
      [1, 3],
    ],
  ];
  for (const [outer, inner] of pairs) {
    const { doc, at, range, barsPlayed } = fourBars();
    setRepeat(doc, at(outer[0]), range(...outer), { times: 2 });
    setRepeat(doc, at(inner[0]), range(...inner), { times: 2 });
    expect(barsPlayed()).toEqual([1, 2, 3, 2, 3, 4, 1, 2, 3, 2, 3, 4]);
  }
});

test("the end of a repeat whose start was taken away goes back to the start of the score", () => {
  const { doc, at, barsPlayed } = fourBars();
  setRepeat(doc, at(2), null, { times: 2 });
  setRepeat(doc, at(2), null, { clear: "start" });
  expect(barsPlayed()).toEqual([1, 2, 3, 1, 2, 3, 4]);
});

test("the start of a repeat whose end was taken away repeats nothing", () => {
  const { doc, at, barsPlayed } = fourBars();
  setRepeat(doc, at(1), null, { times: 2 });
  setRepeat(doc, at(1), null, { clear: "end" });
  expect(barsPlayed()).toEqual([1, 2, 3, 4]);
});

test("a bar whose voltas are all past the count of its repeat never sounds", () => {
  const { doc, at, range, barsPlayed } = fourBars();
  setRepeat(doc, at(1), range(1, 2), { times: 2 });
  setVoltas(doc, at(2), null, [3]);
  expect(barsPlayed()).toEqual([1, 2, 2, 4]);
});

test("a pickup bar sounds only as long as what is in it: the bar after comes right after", () => {
  const { doc, at, barsPlayed } = fourBars();
  toggleAnacrusis(doc, at(0));
  expect(barsPlayed()).toEqual([1, 2, 3, 4]);
  expect(notesPlayed(doc).map((note) => note.tick)).toEqual([0, 960, 960 + 3840, 960 + 2 * 3840]);
});

/**
 * The channels each part sounds on, in score order (docs/spec/playback.md, section 5): every part
 * gets a bar with a plain note and a bent one, so that both its channels sound.
 */
function channelsHeard(doc: Y.Doc): { notes: number[]; bent: number[]; programs: Map<number, number[]> }[] {
  const json = docToJson(doc);
  const { score } = projectScore(json, settings);
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  const programs = new Map<number, number[]>();
  for (const event of file.events) {
    if (event instanceof alphaTab.midi.ProgramChangeEvent) programs.set(event.channel, [...(programs.get(event.channel) ?? []), event.program]);
  }
  const ons = file.events.filter((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent);
  return json.parts.map((_, track) => {
    const own = ons.filter((event) => event.track === track);
    return {
      notes: [...new Set(own.filter((event) => event.tick === 0).map((event) => event.channel))],
      bent: [...new Set(own.filter((event) => event.tick > 0).map((event) => event.channel))],
      programs,
    };
  });
}

/** A score of one bar with parts of these kinds, each with a plain note, then a bent one but in the drums. */
function partsOfKinds(kinds: ("fretted" | "pitched" | "percussion")[], doc = new Y.Doc()): { doc: Y.Doc; partIds: string[] } {
  createScore(doc, "Band");
  const [barId] = insertBars(doc, { after: null, count: 1, timeSig: { numerator: 2, denominator: 4 } });
  const partIds = kinds.map((kind, index) => {
    const partId = addPart(doc, { name: `Part ${index + 1}`, kind, ...(kind === "percussion" ? {} : { program: 20 + index }) });
    writeChannelBar(doc, partId, barId!, kind);
    return partId;
  });
  return { doc, partIds };
}

function writeChannelBar(doc: Y.Doc, partId: string, barId: string, kind: "fretted" | "pitched" | "percussion"): void {
  const key = kind === "fretted" ? "s3" : kind === "pitched" ? "n60" : "p38";
  const plain: NoteJSON = kind === "fretted" ? { fret: 5 } : {};
  write(doc, partId, barId, [
    [4, { [key]: plain }],
    [4, { [key]: kind === "fretted" ? { fret: 5, bend: { type: "bend", semitones: 2 } } : plain }],
  ]);
}

test("sixteen parts, fifteen not drums: each sounds on a primary channel of its own, none 9; the drums on 9", () => {
  const kinds = [...Array.from({ length: 8 }, () => "fretted" as const), "percussion" as const, ...Array.from({ length: 7 }, () => "pitched" as const)];
  const heard = channelsHeard(partsOfKinds(kinds).doc);
  const own = heard.filter((_, index) => kinds[index] !== "percussion").map((part) => part.notes);
  expect(own).toEqual([[0], [1], [2], [3], [4], [5], [6], [7], [8], [10], [11], [12], [13], [14], [15]]);
  expect(heard[8]?.notes).toEqual([9]);
  expect(heard[8]?.bent).toEqual([9]);
});

test("three parts that are not drums each bend on a secondary channel of their own; fifteen bend on their primary", () => {
  const three = channelsHeard(partsOfKinds(["fretted", "fretted", "percussion", "fretted"]).doc);
  expect(three.map((part) => [part.notes, part.bent])).toEqual([
    [[0], [3]],
    [[1], [4]],
    [[9], [9]],
    [[2], [5]],
  ]);
  const fifteen = channelsHeard(partsOfKinds(Array.from({ length: 15 }, () => "fretted")).doc);
  expect(fifteen.every((part) => part.bent.length === 1 && part.bent[0] === part.notes[0])).toBe(true);
});

test("the program on each channel is the program of the part that plays on it", () => {
  const kinds = [...Array.from({ length: 3 }, () => "fretted" as const), "percussion" as const, ...Array.from({ length: 12 }, () => "pitched" as const)];
  const { doc } = partsOfKinds(kinds);
  const heard = channelsHeard(doc);
  const { parts } = docToJson(doc);
  parts.forEach((part, index) => {
    for (const channel of [...(heard[index]?.notes ?? []), ...(heard[index]?.bent ?? [])]) expect(heard[index]?.programs.get(channel)).toEqual([part.program]);
  });
  expect(heard[3]?.programs.get(9)).toEqual([0]);
  // And with secondaries: every program change on a channel is the one of its part.
  const few = channelsHeard(partsOfKinds(["fretted", "pitched"]).doc);
  expect(few[0]?.programs.get(0)).toEqual([20]);
  expect(few[0]?.programs.get(2)).toEqual([20]);
  expect(few[1]?.programs.get(1)).toEqual([21]);
  expect(few[1]?.programs.get(3)).toEqual([21]);
});

test("parts added at once past the limit share the channels of the fifteenth, the same on both sides", () => {
  // Two members each add parts to a score of fourteen at once: seventeen, sixteen not drums.
  const one = partsOfKinds(Array.from({ length: 14 }, () => "pitched")).doc;
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(one));
  const [barId] = docToJson(one).bars.map((bar) => bar.id);
  writeChannelBar(one, addPart(one, { name: "Mine", kind: "fretted", program: 40 }), barId!, "fretted");
  writeChannelBar(other, addPart(other, { name: "Theirs", kind: "fretted", program: 41 }), barId!, "fretted");
  writeChannelBar(other, addPart(other, { name: "Drums", kind: "percussion" }), barId!, "percussion");
  Y.applyUpdate(one, Y.encodeStateAsUpdate(other));
  Y.applyUpdate(other, Y.encodeStateAsUpdate(one));
  expect(docToJson(one).parts.map((part) => part.id)).toEqual(docToJson(other).parts.map((part) => part.id));
  const heard = channelsHeard(one);
  expect(channelsHeard(other).map((part) => [part.notes, part.bent])).toEqual(heard.map((part) => [part.notes, part.bent]));
  const kinds = docToJson(one).parts.map((part) => part.kind);
  const own = heard.filter((_, index) => kinds[index] !== "percussion");
  expect(own.map((part) => part.notes)).toEqual([[0], [1], [2], [3], [4], [5], [6], [7], [8], [10], [11], [12], [13], [14], [15], [15]]);
  expect(own.every((part) => part.bent[0] === part.notes[0])).toBe(true);
  expect(heard.filter((_, index) => kinds[index] === "percussion").map((part) => part.notes)).toEqual([[9]]);
});

/** The notes alphaTab plays for keys (one part, bars of 4/4 unless changed) with these beats in its bars: when each starts, its key and how long it lasts. */
function keysPlayed(bars: BeatJSON[][], change: (json: ScoreJSON) => void = () => {}): [tick: number, key: number, length: number][] {
  const doc = new Y.Doc();
  createScore(doc, "Keys");
  insertBars(doc, { after: null, count: bars.length });
  addPart(doc, { name: "Keys", kind: "pitched" });
  const json = docToJson(doc);
  json.bars.forEach((bar, index) => (json.parts[0]!.content[bar.id] = { "0:0": bars[index]! }));
  change(json);
  const { score } = projectScore(json, settings);
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  return file.events
    .filter((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent)
    .map((on): [number, number, number] => {
      const off = file.events.find((event) => event instanceof alphaTab.midi.NoteOffEvent && event.noteKey === on.noteKey && event.tick > on.tick);
      return [on.tick, on.noteKey, (off?.tick ?? NaN) - on.tick];
    })
    .sort(([a, one], [b, other]) => a - b || one - other);
}

const beat = (at: string, key: number | null, more: Partial<BeatJSON> = {}): BeatJSON => ({ at, value: 4, dots: 0, notes: key === null ? {} : { [`n${key}`]: {} }, ...more });
const grace = (type: GraceType, key = 72): Pick<BeatJSON, "grace"> => ({ grace: { type, notes: { [`n${key}`]: {} } } });

test("where nothing is written nothing sounds, and what comes after is at its own time", () => {
  expect(keysPlayed([[beat("1/4", 60), beat("3/4", 62)], [], [beat("1/2", 64)]])).toEqual([
    [960, 60, 960],
    [2880, 62, 960],
    [2 * 3840 + 1920, 64, 960],
  ]);
  // The same with the rests written.
  expect(keysPlayed([[beat("0", null), beat("1/4", 60), beat("1/2", null), beat("3/4", 62)], [beat("0", null, { value: 1 })], [beat("0", null, { value: 2 }), beat("1/2", 64)]])).toEqual(
    keysPlayed([[beat("1/4", 60), beat("3/4", 62)], [], [beat("1/2", 64)]]),
  );
});

test("a tied note after a gap is struck: the note before the gap does not go on through it", () => {
  const tied: Partial<BeatJSON> = { notes: { n60: { tie: true } } };
  expect(keysPlayed([[beat("0", 60), beat("1/4", null, tied)]])).toEqual([[0, 60, 1920]]);
  expect(keysPlayed([[beat("0", 60), beat("1/2", null, tied)]])).toEqual([
    [0, 60, 960],
    [1920, 60, 960],
  ]);
});

test("a tied note with a grace chord on its own string keeps its own fret, and is struck after it; on another string the tie goes on over the chord", () => {
  const played = (chord: Record<string, NoteJSON>) => {
    const doc = new Y.Doc();
    createScore(doc, "Tied");
    const [barId] = insertBars(doc, { after: null, count: 1 });
    addPart(doc, { name: "Guitar", kind: "fretted" });
    const json = docToJson(doc);
    const quarter = (at: string, more: Partial<BeatJSON>): BeatJSON => ({ at, value: 4, dots: 0, notes: {}, ...more });
    json.parts[0]!.content[barId!] = { "0:0": [quarter("0", { notes: { s1: { fret: 3 } } }), quarter("1/4", { notes: { s1: { fret: 3, tie: true } }, grace: { type: "appoggiatura", notes: chord } })] };
    const file = new alphaTab.midi.MidiFile();
    new alphaTab.midi.MidiFileGenerator(projectScore(json, settings).score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
    return file.events.filter((event): event is alphaTab.midi.NoteOnEvent => event instanceof alphaTab.midi.NoteOnEvent).map((event) => [event.tick, event.noteKey]);
  };
  expect(played({ s1: { fret: 5 } })).toEqual([
    [0, 67],
    [960, 69],
    [1080, 67],
  ]);
  expect(played({ s2: { fret: 5 } })).toEqual([
    [0, 67],
    [960, 64],
  ]);
});

test("an acciaccatura sounds at the end of the beat before, an appoggiatura at the start of its own: no other beat moves", () => {
  const bar = (more: Partial<BeatJSON>) => [[beat("0", 60), beat("1/4", 62, more), beat("1/2", 64), beat("3/4", 65)]];
  const [first, second, third, fourth] = keysPlayed(bar({}));
  expect(keysPlayed(bar(grace("acciaccatura")))).toEqual([[0, 60, 840], [840, 72, 120], second, third, fourth]);
  expect(keysPlayed(bar(grace("appoggiatura")))).toEqual([first, [960, 72, 120], [1080, 62, 840], third, fourth]);
});

test("an acciaccatura on the first beat of a bar sounds in the bar before, over a rest there too; on the first of the score at its start, which moves nothing", () => {
  expect(keysPlayed([[beat("0", 60, { value: 1 })], [beat("0", 62, grace("acciaccatura")), beat("1/4", 64)]])).toEqual([
    [0, 60, 3720],
    [3720, 72, 120],
    [3840, 62, 960],
    [4800, 64, 960],
  ]);
  expect(keysPlayed([[], [beat("0", 62, grace("acciaccatura"))]])).toEqual([
    [3720, 72, 120],
    [3840, 62, 960],
  ]);
  expect(keysPlayed([[beat("0", 62, grace("acciaccatura")), beat("1/4", 64)]])).toEqual([
    [0, 72, 120],
    [120, 62, 840],
    [960, 64, 960],
  ]);
});

test("a grace chord beside a beat shorter than itself takes a part of that beat only, and both sound", () => {
  const short = (type: GraceType) =>
    keysPlayed([[beat("0", 60, { value: 64 }), beat("1/64", 62, { value: 64, ...grace(type) }), beat("1/32", 64)]]);
  expect(short("acciaccatura")).toEqual([
    [0, 60, 40],
    [40, 72, 20],
    [60, 62, 60],
    [120, 64, 960],
  ]);
  expect(short("appoggiatura")).toEqual([
    [0, 60, 60],
    [60, 72, 20],
    [80, 62, 40],
    [120, 64, 960],
  ]);
});

test("a grace chord does not make a pickup bar longer or shorter: the bars after it start where its beats end", () => {
  const pickup = (json: ScoreJSON) => (json.bars[0]!.anacrusis = true);
  const plain = keysPlayed([[beat("0", 60)], [beat("0", 62)]], pickup);
  expect(plain).toEqual([
    [0, 60, 960],
    [960, 62, 960],
  ]);
  for (const type of ["acciaccatura", "appoggiatura"] as const) {
    const starts = keysPlayed([[beat("0", 60, grace(type))], [beat("0", 62, grace("appoggiatura")), beat("1/4", 64)]], pickup);
    expect(starts).toEqual([
      [0, 72, 120],
      [120, 60, 840],
      [960, 72, 120],
      [1080, 62, 840],
      [1920, 64, 960],
    ]);
  }
  expect(keysPlayed([[beat("0", 60)], [beat("0", 62, grace("acciaccatura"))]], pickup).filter(([, key]) => key !== 72)).toEqual(plain);
});

test("bars with grace chords and septuplets start where they do without them: a place of the score is found at its tick", () => {
  const doc = new Y.Doc();
  createScore(doc, "Lookup");
  const barIds = insertBars(doc, { after: null, count: 3 });
  addPart(doc, { name: "Keys", kind: "pitched" });
  const json = docToJson(doc);
  const septuplet = Array.from({ length: 7 }, (_, index) => beat(positionKey((UNITS / 7) * index), 60, { value: 4, tuplet: { actual: 7, normal: 4, start: "0", end: "1" } }));
  json.parts[0]!.content[barIds[0]!] = { "0:0": [{ ...septuplet[0]!, ...grace("acciaccatura") }, ...septuplet.slice(1)] };
  json.parts[0]!.content[barIds[1]!] = { "0:0": [{ ...septuplet[0]!, ...grace("acciaccatura") }, ...septuplet.slice(1)] };
  const { score } = projectScore(json, settings);
  const generator = new alphaTab.midi.MidiFileGenerator(score, settings, new alphaTab.midi.AlphaSynthMidiFileHandler(new alphaTab.midi.MidiFile()));
  generator.generate();
  expect(generator.tickLookup.masterBars.map((bar) => [bar.start, bar.end])).toEqual([0, 1, 2].map((bar) => [bar * 3840, (bar + 1) * 3840]));
  for (const tick of [0, 3839, 3840, 2 * 3840 - 1, 2 * 3840]) expect(barAtTick(generator.tickLookup, tick)).toEqual({ index: Math.floor(tick / 3840), offset: tick % 3840 });
});

test("slurs, hairpins, fermatas and tenuto are drawn only; a marcato is louder than an accent", () => {
  const marked = (more: Partial<BeatJSON>) => keysPlayed([[beat("0", 60, more), beat("1/4", 62, more), beat("1/2", 64)]]);
  for (const more of [{ slur: true }, { hairpin: "crescendo" }, { fermata: true }] as const) expect(marked(more)).toEqual(marked({}));
  const [plain, tenuto, accent, marcato] = ([{}, { tenuto: true }, { accent: true }, { marcato: true }] satisfies NoteJSON[]).map((fields: NoteJSON) => soundOf({ fret: 5, ...fields }));
  expect(tenuto).toEqual(plain);
  expect(accent!.velocity).toBeGreaterThan(plain!.velocity);
  expect(marcato!.velocity).toBeGreaterThan(accent!.velocity);
});
