// The scores of the round-trip test (docs/spec/import-export.md, section 4), as plain data. Ids are
// left out where a test compares scores (`withoutIds` in importExport.test.ts): an import makes new ones.
import { SCHEMA_VERSION, type ScoreJSON } from "@studio/score-model";

const COMMON = { numerator: 4, denominator: 4 } as const;
const WALTZ = { numerator: 3, denominator: 4 } as const;

/**
 * The score round-trip.gp is exported from: the three kinds of part, the techniques of each, a
 * repeat with voltas, a section, changes of tempo, key and time, lyrics with a melisma, in verses and
 * under a tablature, chord symbols with a diagram, with a barre and with none, a slur, a
 * hairpin, grace chords, a fermata on every staff, as a file has it, and time with nothing written
 * in it. Every pitched note is spelled, as the editor writes it (docs/spec/schema.md, 8.1).
 */
export const GP7_SAMPLE: ScoreJSON = {
  schemaVersion: SCHEMA_VERSION,
  title: "Round Trip GP7",
  artist: "Studio Band",
  bars: [
    { id: "b1", timeSig: COMMON, tempo: 96, keySig: { fifths: 2, mode: "major" }, section: "Intro", repeatStart: true },
    { id: "b2", timeSig: COMMON, voltas: [1], repeatEnd: 2 },
    { id: "b3", timeSig: WALTZ, voltas: [2], tempo: 140, keySig: { fifths: -3, mode: "minor" } },
  ],
  parts: [
    {
      id: "guitar",
      name: "Guitar",
      kind: "fretted",
      tuning: [64, 59, 55, 50, 45, 40],
      capo: 2,
      program: 27,
      staves: [{ clef: "tab" }],
      content: {
        b1: {
          "0:0": [
            { at: "0", value: 4, dots: 0, dynamic: "mp", text: "Am", chord: { name: "Am", diagram: { frets: [0, 1, 2, 2, 0, -1], firstFret: 1 } }, lyric: "Tab", notes: { s1: { fret: 5, legato: true } } },
            { at: "1/4", value: 4, dots: 0, stroke: "down", chord: { name: "Bm7b5" }, notes: { s1: { fret: 7, slideOut: "shift" } } },
            { at: "1/2", value: 8, dots: 1, notes: { s1: { fret: 9, bend: { type: "bendRelease", semitones: 2 }, vibrato: true } } },
            { at: "11/16", value: 16, dots: 0, slap: true, notes: { s2: { fret: 12, harmonic: "natural" }, s3: { dead: true } } },
            { at: "3/4", value: 8, dots: 0, tuplet: { actual: 3, normal: 2, start: "3/4", end: "1" }, notes: { s6: { fret: 0, palmMute: true, accent: true } } },
            { at: "5/6", value: 8, dots: 0, tuplet: { actual: 3, normal: 2, start: "3/4", end: "1" }, notes: { s6: { fret: 0, letRing: true, staccato: true, ghost: true } } },
            { at: "11/12", value: 8, dots: 0, tuplet: { actual: 3, normal: 2, start: "3/4", end: "1" }, pop: true, notes: { s5: { fret: 2, tap: true, slideIn: "inBelow", harmonic: "pinch" } } },
          ],
        },
        b2: { "0:0": [{ at: "0", value: 1, dots: 0, fermata: true, notes: { s5: { fret: 2, tie: true, marcato: true, bend: { type: "preBend", semitones: 1 } } } }] },
        b3: { "0:0": [{ at: "0", value: 2, dots: 1, stroke: "up", dynamic: "ff", chord: { name: "Bm", diagram: { frets: [7, 7, 7, 9, 9, 7], firstFret: 7, barres: [7] } }, notes: { s4: { fret: 3, harmonic: "artificial", slideOut: "outDown" } } }] },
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
        b1: {
          "0:0": [
            { at: "0", value: 2, dots: 0, notes: { p42: {}, p38: { ghost: true } } },
            { at: "1/2", value: 2, dots: 0, grace: { type: "acciaccatura", notes: { p38: {} } }, notes: { p92: { accent: true }, p91: { marcato: true } } },
          ],
          "0:1": [{ at: "0", value: 1, dots: 0, notes: { p36: {} } }],
        },
        b2: { "0:0": [{ at: "0", value: 1, dots: 0, fermata: true, notes: { p49: {}, p36: {} } }] },
        b3: { "0:0": [] },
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
        b1: {
          "0:0": [
            { at: "0", value: 4, dots: 0, chord: { name: "Dmaj7", diagram: { frets: [2, 2, 2, 0, -1, -1], firstFret: 1, barres: [2] } }, lyric: "Hel-", lyric2: "Good", lyric4: "Four", slur: true, hairpin: "crescendo", notes: { n61: { spell: "Db" }, n64: { spell: "E", tenuto: true } } },
            { at: "1/4", value: 4, dots: 0, lyric: "lo", slur: true, hairpin: "crescendo", notes: { n60: { spell: "C", staccato: true } } },
            { at: "1/2", value: 4, dots: 0, lyric: "", lyric2: "", lyric3: "", lyric4: "", notes: { n66: { spell: "F#", accent: true } } },
            { at: "3/4", value: 4, dots: 0, notes: { n66: { spell: "F#", tie: true } } },
          ],
          "1:0": [{ at: "0", value: 1, dots: 0, notes: { n48: { spell: "C" } } }],
        },
        b2: { "0:0": [{ at: "0", value: 1, dots: 0, fermata: true, lyric: "world", lyric3: "Three", notes: { n62: { spell: "D" } } }], "1:0": [] },
        b3: {
          "0:0": [
            { at: "0", value: 4, dots: 0, grace: { type: "appoggiatura", notes: { n65: { spell: "F" } } }, notes: { n63: { spell: "Eb" } } },
            { at: "1/2", value: 4, dots: 0, notes: { n70: { spell: "A#" } } },
          ],
          "1:0": [],
          "1:1": [{ at: "0", value: 2, dots: 1, notes: { n36: { spell: "C" } } }],
        },
      },
    },
  ],
};
