// A score with every kind of mark there is, for the tests of finding them and of clicking them on the
// page (apps/web/e2e/marks.spec.ts).
import { type BeatJSON, type NoteJSON, SCHEMA_VERSION, type ScoreJSON } from "@studio/score-model";

const triplet = (start: string, end: string) => ({ actual: 3, normal: 2, start, end });
export type Fields = Partial<Omit<BeatJSON, "notes" | "at">>;
export const beat = (at: string, notes: BeatJSON["notes"], more: Fields = {}): BeatJSON => ({ at, value: 4, dots: 0, notes, ...more });
const quarters = (...beats: [BeatJSON["notes"], Fields?][]): BeatJSON[] => beats.map(([notes, more], index) => beat(["0", "1/4", "1/2", "3/4"][index]!, notes, more));
export const on = (fret: number, more: NoteJSON = {}, string = 3): BeatJSON["notes"] => ({ [`s${string}`]: { fret, ...more } });
export const n = (pitch: number, more: NoteJSON = {}): BeatJSON["notes"] => ({ [`n${pitch}`]: { spell: "C", ...more } });

/** Every kind of mark there is, for a guitar, drums, a voice of two and a keyboard on two staves. */
export const EVERY_MARK: ScoreJSON = {
  schemaVersion: SCHEMA_VERSION,
  title: "Marks",
  bars: [
    { id: "b0", timeSig: { numerator: 4, denominator: 4 }, section: "Intro", keySig: { fifths: 2, mode: "major" }, repeatStart: true },
    { id: "b1", timeSig: { numerator: 4, denominator: 4 }, voltas: [1, 2], tempo: 90 },
    { id: "b2", timeSig: { numerator: 4, denominator: 4 }, voltas: [1, 2], repeatEnd: 3 },
    { id: "b3", timeSig: { numerator: 4, denominator: 4 }, voltas: [3], keySig: { fifths: 0, mode: "major" } },
    { id: "b4", timeSig: { numerator: 3, denominator: 4 }, section: "Verse", repeatStart: true, repeatEnd: 2 },
    { id: "b5", timeSig: { numerator: 4, denominator: 4 }, keySig: { fifths: -3, mode: "minor" } },
    { id: "b6", timeSig: { numerator: 4, denominator: 4 } },
    { id: "b7", timeSig: { numerator: 4, denominator: 4 } },
    { id: "b8", timeSig: { numerator: 4, denominator: 4 } },
    { id: "b9", timeSig: { numerator: 4, denominator: 4 } },
    { id: "b10", timeSig: { numerator: 4, denominator: 4 } },
  ],
  parts: [
    {
      id: "guitar",
      name: "Guitar",
      kind: "fretted",
      tuning: [64, 59, 55, 50, 45, 40],
      capo: 0,
      program: 27,
      staves: [{ clef: "tab" }],
      content: {
        b0: { "0:0": quarters([on(5, { legato: true }), { dynamic: "f", text: "Am" }], [on(7, { legato: true })], [on(5)], [{ ...on(3), ...on(3, {}, 4) }, { stroke: "down" }]) },
        b1: { "0:0": quarters([on(5, { slideOut: "legato" })], [on(9, { slideOut: "shift" })], [on(4)], [on(7, { slideOut: "outUp", slideIn: "inBelow" })]) },
        b2: { "0:0": quarters([on(5, { slideOut: "outDown" })], [on(9, { slideIn: "inAbove" })], [{ ...on(4, { slideIn: "inBelow" }), ...on(4, { slideIn: "inAbove" }, 5) }], [on(7), { stroke: "up" }]) },
        b3: {
          "0:0": quarters(
            [on(5, { bend: { type: "bend", semitones: 2 } })],
            [{ ...on(9, { bend: { type: "bendRelease", semitones: 1 } }, 2), ...on(9, { bend: { type: "preBend", semitones: 4 } }) }],
            [on(4, { vibrato: true })],
            [on(7, { vibrato: true })],
          ),
        },
        b4: { "0:0": quarters([on(5, { letRing: true })], [on(9, { letRing: true })], [on(4, { palmMute: true })]) },
        b5: { "0:0": quarters([on(5, { palmMute: true }), { slap: true }], [on(9), { pop: true }], [on(4, { tap: true })], [on(12, { harmonic: "natural" })]) },
        b6: { "0:0": quarters([on(5, { harmonic: "pinch" })], [on(5, { harmonic: "artificial" })], [on(4, { dead: true })], [on(4, { ghost: true })]) },
        b7: {
          "0:0": [
            beat("0", on(1), { value: 8, tuplet: triplet("0", "1/4") }),
            beat("1/12", on(2), { value: 8, tuplet: triplet("0", "1/4") }),
            beat("1/6", on(3), { value: 8, tuplet: triplet("0", "1/4") }),
            beat("1/4", on(4), { value: 8, tuplet: triplet("1/4", "1/2") }),
            beat("1/3", on(5), { value: 8, tuplet: triplet("1/4", "1/2") }),
            beat("5/12", on(6), { value: 8, tuplet: triplet("1/4", "1/2") }),
            beat("1/2", on(7), { hairpin: "decrescendo", grace: { type: "acciaccatura", notes: { s3: { fret: 5 } } } }),
            beat("3/4", { ...on(7), ...on(7, {}, 2) }, { hairpin: "decrescendo" }),
          ],
        },
        b8: { "0:0": quarters([{ ...on(7, { tie: true }), ...on(7, { tie: true }, 2) }, { hairpin: "decrescendo" }], [on(7, { vibrato: true })], [on(7, { tie: true })], [{}, { fermata: true }]) },
        b10: {
          "0:0": quarters(
            [on(3), { chord: { name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } }, lyric: "Twin-", lyric2: "When", lyric3: "Then", lyric4: "As" }],
            [on(5), { lyric: "kle" }],
          ),
        },
      },
    },
    {
      id: "drums",
      name: "Drums",
      kind: "percussion",
      tuning: [],
      capo: 0,
      program: 0,
      staves: [{ clef: "neutral" }],
      content: {
        b0: { "0:0": quarters([{ p42: { accent: true }, p38: {} }], [{ p42: { marcato: true } }], [{ p38: { ghost: true } }, { dynamic: "pp" }], [{ p49: {} }]) },
        b1: { "0:0": quarters([{ p36: {}, p49: { tie: true } }], [{ p38: {} }, { grace: { type: "acciaccatura", notes: { p38: {} } } }], [{ p38: {} }, { hairpin: "crescendo" }], [{ p38: {} }, { hairpin: "crescendo" }]) },
      },
    },
    {
      id: "voice",
      name: "Voice",
      kind: "pitched",
      tuning: [],
      capo: 0,
      program: 0,
      staves: [{ clef: "treble-8vb" }],
      content: {
        b0: {
          "0:0": quarters([n(72, { staccato: true }), { lyric: "Hel-", slur: true, text: "one" }], [n(74), { lyric: "lo", slur: true }], [n(76, { tenuto: true }), { lyric: "", slur: true }], [n(77, { accent: true }), { chord: { name: "Dm7/G" } }]),
          "0:1": quarters([n(60), { text: "two" }], [n(60)], [n(60)], [n(60)]),
        },
        b1: { "0:0": quarters([{}, { dynamic: "p" }], [{}], [n(72, { marcato: true })], [n(74, { staccato: true, accent: true }), { fermata: true }]) },
        // A slur, a hairpin and a tie over a barline.
        b2: { "0:0": quarters([n(72)], [n(72), { slur: true, hairpin: "crescendo" }], [n(74), { slur: true, hairpin: "crescendo" }], [{ ...n(76), ...n(79) }, { slur: true, hairpin: "crescendo" }]) },
        b3: { "0:0": quarters([{ ...n(76, { tie: true }), ...n(79, { tie: true }) }, { slur: true, hairpin: "crescendo" }], [n(72)], [n(72), { grace: { type: "appoggiatura", notes: { n74: { spell: "D" } } } }], [n(72)]) },
      },
    },
    {
      id: "keys",
      name: "Keys",
      kind: "pitched",
      tuning: [],
      capo: 0,
      program: 0,
      staves: [{ clef: "treble" }, { clef: "bass" }],
      content: {
        b0: { "0:0": quarters([n(72), { dynamic: "mp" }]), "1:0": quarters([n(48), { dynamic: "ff" }], [n(50, { accent: true })]) },
        b2: { "1:0": quarters([n(48), { slur: true }], [n(50)]) },
      },
    },
  ],
};
