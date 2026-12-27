// Replacing the changed bars of a projected score (`replaceBars`) against projecting the whole score
// again: whatever changes, gaps that open and close included, the model is the same, and sounds the same.
import * as alphaTab from "@coderline/alphatab";
import { addPart, type BeatJSON, createScore, docToJson, DYNAMICS, insertBars, lengthOf, type NoteJSON, positionKey, type ScoreJSON, UNITS } from "@studio/score-model";
import { expect, test } from "vitest";
import * as Y from "yjs";

import { beatOf, type Projection, projectScore, replaceBars } from "../src/projection";
import { everythingIn, soundOf } from "./comparing";

const settings = new alphaTab.Settings();

/** A guitar and keys of `bars` bars, with nothing in them. */
function empty(bars: number): ScoreJSON {
  const doc = new Y.Doc();
  createScore(doc, "Patched");
  insertBars(doc, { after: null, count: bars });
  addPart(doc, { name: "Guitar", kind: "fretted" });
  addPart(doc, { name: "Keys", kind: "pitched" });
  return docToJson(doc);
}

/** One bar of the first voice of a part changed, as a new score. */
function withBar(json: ScoreJSON, part: number, bar: number, beats: BeatJSON[], voice = "0:0"): ScoreJSON {
  const next = structuredClone(json);
  const content = next.parts[part]!.content;
  content[next.bars[bar]!.id] = { ...content[next.bars[bar]!.id], [voice]: beats };
  return next;
}

const quarter = (at: string, notes: Record<string, NoteJSON> = {}, more: Partial<BeatJSON> = {}): BeatJSON => ({ at, value: 4, dots: 0, notes, ...more });

/** Replace a bar of a projection by the score's: the same as projecting it whole. Gives the first bar rebuilt. */
function patch(projection: Projection, json: ScoreJSON, bar: number): number | null {
  const first = replaceBars(projection, json, [json.bars[bar]!.id], settings);
  expect(first).not.toBeNull();
  const whole = projectScore(json, settings);
  expect(everythingIn(projection)).toEqual(everythingIn(whole));
  expect(soundOf(projection)).toEqual(soundOf(whole));
  return first;
}

test("a gap that opens where a beat was taken away is a rest with a place of its own, and gone once a note is written in it", () => {
  const fret = (at: string, value: number) => quarter(at, { s1: { fret: value } });
  let json = withBar(empty(3), 0, 1, [fret("0", 1), fret("1/4", 2), fret("1/2", 3), fret("3/4", 4)]);
  const projection = projectScore(json, settings);
  const at = (position: string) => ({ partId: json.parts[0]!.id, barId: json.bars[1]!.id, voice: "0:0", at: position });
  const last = projection.score.tracks[0]!.staves[0]!.bars[2];

  json = withBar(json, 0, 1, [fret("0", 1), fret("3/4", 4)]);
  expect(patch(projection, json, 1)).toBe(1);
  expect([beatOf(projection, at("1/4"))!.isRest, beatOf(projection, at("3/4"))!.notes[0]!.fret]).toEqual([true, 4]);

  // An eighth in the middle of the gap: rests on both sides of it.
  json = withBar(json, 0, 1, [fret("0", 1), { ...fret("3/8", 5), value: 8 }, fret("3/4", 4)]);
  patch(projection, json, 1);
  expect([beatOf(projection, at("1/4"))!.isRest, beatOf(projection, at("3/8"))!.notes[0]!.fret, beatOf(projection, at("1/2"))!.isRest]).toEqual([true, 5, true]);
  // The whole bar taken away, and the bar after never touched.
  json = withBar(json, 0, 1, []);
  patch(projection, json, 1);
  expect(beatOf(projection, at("3/8"))).toBeNull();
  expect(projection.score.tracks[0]!.staves[0]!.bars[2]).toBe(last);
});

test("a gap before the barline breaks a tie, a link and a slur over it, and they are back once it is filled", () => {
  const full = (last: BeatJSON | null) => [quarter("0"), quarter("1/4"), quarter("1/2"), ...(last ? [last] : [])];
  const cases = [
    { part: 0, last: quarter("3/4", { s1: { fret: 3 } }), next: quarter("0", { s1: { fret: 3, tie: true } }), joined: (beat: alphaTab.model.Beat) => beat.nextBeat!.notes[0]!.isTieDestination },
    { part: 0, last: quarter("3/4", { s1: { fret: 3, legato: true } }), next: quarter("0", { s1: { fret: 5 } }), joined: (beat: alphaTab.model.Beat) => beat.nextBeat!.notes[0]!.hammerPullOrigin !== null },
    { part: 1, last: quarter("3/4", { n60: {} }, { slur: true }), next: quarter("0", { n62: {} }), joined: (beat: alphaTab.model.Beat) => beat.isLegatoOrigin },
  ];
  for (const { part, last, next, joined } of cases) {
    let json = withBar(withBar(empty(3), part, 0, full(last)), part, 1, [next]);
    const projection = projectScore(json, settings);
    const lastBeat = () => projection.score.tracks[part]!.staves[0]!.bars[0]!.voices[0]!.beats.at(-1)!;
    expect(joined(lastBeat())).toBe(true);
    json = withBar(json, part, 0, full(null));
    patch(projection, json, 0);
    expect(joined(lastBeat())).toBe(false);
    json = withBar(json, part, 0, full(last));
    patch(projection, json, 0);
    expect(joined(lastBeat())).toBe(true);
    // Its other end taken away instead.
    json = withBar(json, part, 1, []);
    patch(projection, json, 1);
    expect(lastBeat().isLegatoOrigin).toBe(false);
  }
});

test("let ring and palm mute, which are drawn on over the rests after a note, go and come over the barline with the note, and end where a note without them is written", () => {
  for (const field of ["letRing", "palmMute"] as const) {
    const quarters = (last: NoteJSON) => ["0", "1/4", "1/2", "3/4"].map((at) => quarter(at, { s1: at === "3/4" ? last : { fret: 3 } }));
    const plain = withBar(empty(4), 0, 0, quarters({ fret: 3 }));
    const marked = withBar(plain, 0, 0, quarters({ fret: 3, [field]: true }));
    const projection = projectScore(marked, settings);
    const inBars = () => projection.score.tracks[0]!.staves[0]!.bars.map((bar) => bar.voices[0]!.beats.at(-1)![field === "letRing" ? "isLetRing" : "isPalmMute"]);
    expect(inBars()).toEqual([true, true, true, true]);
    // The bars after are left as they are, but for their rests.
    const kept = projection.score.tracks[0]!.staves[0]!.bars[1];
    expect(patch(projection, plain, 0)).toBe(0);
    expect(inBars()).toEqual([false, false, false, false]);
    patch(projection, marked, 0);
    expect(inBars()).toEqual([true, true, true, true]);
    expect(projection.score.tracks[0]!.staves[0]!.bars[1]).toBe(kept);
    // A note without it further on takes it off the rests before too: they are drawn in another way, from the bar after the first note.
    const ended = withBar(marked, 0, 3, [quarter("0", { s1: { fret: 5 } })]);
    expect(patch(projection, ended, 3)).toBe(1);
    expect(inBars()).toEqual([true, false, false, false]);
    // Back once it has it, too.
    expect(patch(projection, withBar(marked, 0, 3, [quarter("0", { s1: { fret: 5, [field]: true } })]), 3)).toBe(1);
    expect(inBars()).toEqual([true, true, true, true]);
  }
});

test("a pickup bar with too much in it lasts as long as its time signature, and once that is taken out the bars after it start, and a tie from it ends, where they do in the score", () => {
  const json = empty(3);
  json.bars[0] = { ...json.bars[0]!, anacrusis: true, timeSig: { numerator: 2, denominator: 4 } };
  const tied = withBar(json, 1, 1, [quarter("0", { n60: { tie: true } })]);
  const written = (beats: number) => withBar(tied, 1, 0, ["0", "1/4", "1/2"].slice(0, beats).map((at) => quarter(at, { n60: {} })));
  const starts = ({ score }: Projection) => score.masterBars.map((bar) => [bar.start, bar.calculateDuration()]);
  const projection = projectScore(written(3), settings);
  // As the same bar does when it is no pickup.
  const ordinary = written(3);
  delete ordinary.bars[0]!.anacrusis;
  expect(starts(projection)).toEqual(starts(projectScore(ordinary, settings)));
  expect(starts(projection)).toEqual([[0, 1920], [1920, 3840], [5760, 3840]]);
  patch(projection, written(2), 0);
  expect(soundOf(projection).filter((event) => event.startsWith("off 1"))).toEqual(["off 1 960 60", "off 1 2880 60"]);
  patch(projection, written(3), 0);
  // Any shorter, and the bars after it start at another time: the whole score is projected again.
  expect(replaceBars(projection, written(1), [written(1).bars[0]!.id], settings)).toBeNull();
});

test("a grace chord written on the first beat of a bar takes its time from the bar before, given back once it is taken off", () => {
  const full = ["0", "1/4", "1/2", "3/4"].map((at) => quarter(at, { n60: {} }));
  const grace: BeatJSON["grace"] = { type: "acciaccatura", notes: { n62: {} } };
  let json = withBar(withBar(empty(2), 1, 0, full), 1, 1, full);
  const projection = projectScore(json, settings);
  const last = () => projection.score.tracks[1]!.staves[0]!.bars[0]!.voices[0]!.beats.at(-1)!;
  const graced = withBar(json, 1, 1, [{ ...full[0]!, grace }, ...full.slice(1)]);
  for (let time = 0; time < 3; time++) {
    // Again and again: the time taken off does not add up.
    patch(projection, graced, 1);
    expect(last().playbackDuration).toBe(840);
    json = withBar(json, 1, 1, full);
    patch(projection, json, 1);
    expect(last().playbackDuration).toBe(960);
  }
});

test("a fermata taken off a beat is gone from every part, though alphaTab keeps those of a bar", () => {
  const plain = withBar(withBar(empty(2), 0, 0, [quarter("0", { s1: { fret: 1 } })]), 1, 0, [quarter("0", { n60: {} })]);
  const held = withBar(plain, 1, 0, [quarter("0", { n60: {} }, { fermata: true })]);
  const projection = projectScore(held, settings);
  const fermatas = () => projection.score.tracks.map((track) => track.staves[0]!.bars[0]!.voices[0]!.beats[0]!.fermata !== null);
  expect(fermatas()).toEqual([true, true]);
  patch(projection, plain, 0);
  expect(fermatas()).toEqual([false, false]);
  patch(projection, held, 0);
  expect(fermatas()).toEqual([true, true]);
});

test("rebuilding bars one change at a time leaves the model, and the sound, of projecting the whole score again: many random changes, gaps, grace chords and marks among them", () => {
  // A fixed seed: the same changes every run.
  let seed = 104729;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  const maybe = (chance: number, fields: Partial<BeatJSON>) => (random() < chance ? fields : {});
  const note = (part: number): Record<string, NoteJSON> => {
    if (part === 1) return { [pick(["n60", "n62"])]: random() < 0.3 ? { tie: true } : {} };
    const fret = pick([3, 5]);
    return { s2: pick<NoteJSON>([{ fret }, { fret }, { fret, tie: true }, { fret, legato: true }, { fret, slideOut: "legato" }, { fret, letRing: true }, { fret, palmMute: true }]) };
  };
  /** Beats at random places of a bar, with time between some of them. */
  const beats = (part: number): BeatJSON[] => {
    const written: BeatJSON[] = [];
    for (let at = 0; at < UNITS; ) {
      const value = pick([4, 4, 8, 16, 2] as const);
      const beat: BeatJSON = {
        at: positionKey(at),
        value,
        dots: 0,
        notes: random() < 0.75 ? note(part) : {},
        ...maybe(0.15, { dynamic: pick(DYNAMICS) }),
        ...maybe(0.3, { slur: true }),
        ...maybe(0.3, { hairpin: pick(["crescendo", "decrescendo"] as const) }),
        ...maybe(0.1, { fermata: true }),
      };
      if (Object.keys(beat.notes).length > 0) Object.assign(beat, maybe(0.3, { grace: { type: pick(["acciaccatura", "appoggiatura"] as const), notes: note(part) } }));
      if (at + lengthOf(beat) > UNITS) break;
      if (random() < 0.7) written.push(beat);
      at += lengthOf(beat);
    }
    return written;
  };
  const voices = [["0:0", "0:1"], ["0:0"]] as const;
  let json = empty(5);
  // The beats are for 4/4: sometimes too many for the pickup bar.
  json.bars[0] = { ...json.bars[0]!, anacrusis: true, timeSig: { numerator: 3, denominator: 4 } };
  // Every voice in every bar from the start: a change never adds one (that projects the whole score again).
  json.parts.forEach((part, index) => {
    for (const bar of json.bars) part.content[bar.id] = Object.fromEntries(voices[index]!.map((voice) => [voice, beats(index)]));
  });
  let projection = projectScore(json, settings);
  let patched = 0;
  for (let step = 0; step < 150; step++) {
    const part = pick([0, 1]);
    const bar = Math.floor(random() * json.bars.length);
    const voice = pick(voices[part]!);
    const written = json.parts[part]!.content[json.bars[bar]!.id]![voice]!;
    // Written anew, or one beat taken away, or emptied.
    const kind = random();
    const changed = kind < 0.5 ? beats(part) : kind < 0.9 ? written.filter((_, index) => index !== Math.floor(written.length / 2)) : [];
    json = withBar(json, part, bar, changed, voice);
    const first = replaceBars(projection, json, [json.bars[bar]!.id], settings);
    const whole = projectScore(json, settings);
    if (first === null) {
      // Only a pickup bar of another length is not patched.
      expect(bar, `step ${step}`).toBe(0);
      projection = whole;
      continue;
    }
    patched += 1;
    expect(everythingIn(projection), `step ${step}`).toEqual(everythingIn(whole));
    expect(soundOf(projection), `step ${step}`).toEqual(soundOf(whole));
  }
  expect(patched).toBeGreaterThan(110);
});
