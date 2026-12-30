// Legal scores as plain data, written from docs/spec/schema.md and docs/adr/0007 rather than from
// the zod schema, so that the schema is checked against the spec and not against itself. Every score is in the
// form docToJson gives: every bar in the content of every part, the first voice of each staff
// always there, a second voice only when it holds beats. Beats overlap, or stand past the end of
// their bar, as members writing at once can leave them.
import fc from "fast-check";

import { type BarJSON, type BeatJSON, type ChordDiagramJSON, type ChordSymbolJSON, type NoteJSON, type PartJSON, SCHEMA_VERSION, type ScoreJSON } from "../src/index";

const id = fc.string({ minLength: 1, maxLength: 10 });
const midi = fc.integer({ min: 0, max: 127 });
const yes = fc.constant(true as const);
/** Characters of one or two UTF-16 code units: ASCII, CJK, a letter with a combining accent, an emoji. */
const unit = fc.oneof({ weight: 6, arbitrary: fc.string({ minLength: 1, maxLength: 1 }) }, { weight: 1, arbitrary: fc.constantFrom("譜", "é", "😀") });

/** From `min` to `max` UTF-16 code units: ASCII up to the limit, or any text within it. */
const text = (min: number, max: number) =>
  fc.oneof(
    fc.string({ minLength: min, maxLength: max }),
    fc.string({ unit, minLength: min, maxLength: max }).filter((value) => value.length >= min && value.length <= max),
  );

const timeSig = fc.record({ numerator: fc.integer({ min: 1, max: 32 }), denominator: fc.constantFrom(1, 2, 4, 8, 16, 32) });

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** A fraction of a whole note in lowest terms, as a position is written: "0", "1", "1/4". */
export function fraction(numerator: number, denominator: number): string {
  const common = gcd(numerator, denominator);
  return denominator === common ? String(numerator / common) : `${numerator / common}/${denominator / common}`;
}

/** Where beats start, in order, no two at once: on the grid of plain beats, dotted ones too, or off it, inside tuplets. */
const positions = (minLength: number, maxLength: number): fc.Arbitrary<string[]> =>
  fc
    .uniqueArray(
      fc
        .tuple(fc.constantFrom(4, 8, 64, 256), fc.constantFrom(1, 1, 3, 5, 7, 9, 11, 12), fc.nat())
        .map(([plain, tuplet, n]) => ({ denominator: plain * tuplet, numerator: n % (plain * tuplet * 2) })),
      { minLength, maxLength, selector: ({ numerator, denominator }) => fraction(numerator, denominator) },
    )
    .map((items) => items.sort((a, b) => a.numerator / a.denominator - b.numerator / b.denominator).map(({ numerator, denominator }) => fraction(numerator, denominator)));

function bar(first: boolean): fc.Arbitrary<Omit<BarJSON, "id">> {
  return fc.record(
    {
      timeSig,
      tempo: fc.double({ min: 20, max: 400, noNaN: true }),
      keySig: fc.record({ fifths: fc.integer({ min: -7, max: 7 }), mode: fc.constantFrom("major" as const, "minor" as const) }),
      repeatStart: yes,
      repeatEnd: fc.integer({ min: 2, max: 32 }),
      voltas: fc.uniqueArray(fc.integer({ min: 1, max: 8 }), { minLength: 1, maxLength: 8 }).map((items) => items.sort((a, b) => a - b)),
      section: text(1, 64),
      // A pickup bar can only be the first one.
      ...(first ? { anacrusis: yes } : {}),
    },
    { requiredKeys: ["timeSig"] },
  );
}

/** Of accent, marcato and tenuto a note has one at most. */
const oneArticulation = (...names: ("accent" | "marcato" | "tenuto")[]): fc.Arbitrary<Partial<NoteJSON>> => fc.constantFrom({}, ...names.map((name) => ({ [name]: true as const })));

const frettedNote: fc.Arbitrary<NoteJSON> = fc
  .record(
    {
      fret: fc.integer({ min: 0, max: 36 }),
      dead: yes,
      tie: yes,
      ghost: yes,
      staccato: yes,
      legato: yes,
      slideOut: fc.constantFrom("legato" as const, "shift" as const, "outUp" as const, "outDown" as const),
      slideIn: fc.constantFrom("inBelow" as const, "inAbove" as const),
      bend: fc.record({ type: fc.constantFrom("bend" as const, "bendRelease" as const, "preBend" as const, "preBendRelease" as const), semitones: fc.integer({ min: 1, max: 4 }) }),
      vibrato: yes,
      palmMute: yes,
      letRing: yes,
      tap: yes,
      harmonic: fc.constantFrom("natural" as const, "pinch" as const, "artificial" as const),
    },
    { requiredKeys: [] },
  )
  // A fretted note has a fret unless it is dead.
  .filter((note) => note.fret !== undefined || note.dead === true)
  .chain((note) => oneArticulation("accent", "marcato", "tenuto").map((articulation) => ({ ...note, ...articulation })));

const percussionNote: fc.Arbitrary<NoteJSON> = fc
  .record({ tie: yes, ghost: yes }, { requiredKeys: [] })
  .chain((note) => oneArticulation("accent", "marcato").map((articulation) => ({ ...note, ...articulation })));

const spell = fc.tuple(fc.constantFrom("A", "B", "C", "D", "E", "F", "G"), fc.constantFrom("", "#", "b", "##", "x", "bb")).map(([name, accidental]) => name + accidental);
const pitchedNote: fc.Arbitrary<NoteJSON> = fc
  .record({ tie: yes, staccato: yes, spell }, { requiredKeys: [] })
  .chain((note) => oneArticulation("accent", "marcato", "tenuto").map((articulation) => ({ ...note, ...articulation })));

/** Notes keyed by where they are played: strings 1 to `strings`, drum pieces and pitches 0 to 127. */
function notes(kind: PartJSON["kind"], strings: number, minKeys = 0): fc.Arbitrary<Record<string, NoteJSON>> {
  const [key, note] =
    kind === "fretted"
      ? [fc.integer({ min: 1, max: strings }).map((n) => `s${n}`), frettedNote]
      : kind === "percussion"
        ? [midi.map((n) => `p${n}`), percussionNote]
        : [midi.map((n) => `n${n}`), pitchedNote];
  return fc.dictionary(key, note, { minKeys, maxKeys: 3 });
}

/** Of any time, whether or not the beat that holds it is in it, as a client of another make could leave it. */
const tuplet = fc
  .record({ actual: fc.integer({ min: 2, max: 12 }), normal: fc.integer({ min: 1, max: 12 }), time: positions(2, 2) })
  .filter((item) => item.actual !== item.normal)
  .map(({ time, ...ratio }) => ({ ...ratio, start: time[0]!, end: time[1]! }));

/** A chord diagram of 4 to 7 strings, whatever those of the part it is on: open strings, some not played, some held within the five frets it shows, under up to three barres. */
const chordDiagram: fc.Arbitrary<ChordDiagramJSON> = fc
  .integer({ min: 1, max: 36 })
  .chain((firstFret) =>
    fc.record({
      firstFret: fc.constant(firstFret),
      frets: fc
        .array(fc.oneof(fc.constantFrom(-1, 0), fc.integer({ min: firstFret, max: Math.min(36, firstFret + 4) })), { minLength: 4, maxLength: 7 })
        .filter((frets) => frets.some((fret) => fret >= 0)),
      under: fc.option(fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }), { nil: undefined }),
    }),
  )
  .map(({ firstFret, frets, under }) => {
    // Seven strings hold at most three frets two of them are on.
    const pairs = [...new Set(frets)].filter((fret) => fret > 0 && frets.filter((other) => other === fret).length >= 2).sort((a, b) => a - b);
    return { frets, firstFret, ...(under && { barres: pairs.filter((_, index) => under[index]) }) };
  });

/** A chord symbol: any name, one that means a chord or not, with a diagram or without. */
const chord: fc.Arbitrary<ChordSymbolJSON> = fc.record({ name: fc.oneof(text(1, 32), fc.constantFrom("Am7", "F#m7b5", "C/G", "N.C.")), diagram: chordDiagram }, { requiredKeys: ["name"] });

/** A beat, but where it starts. */
function beat(kind: PartJSON["kind"], strings: number): fc.Arbitrary<Omit<BeatJSON, "at">> {
  const common = {
    value: fc.constantFrom(1 as const, 2 as const, 4 as const, 8 as const, 16 as const, 32 as const, 64 as const),
    dots: fc.constantFrom(0 as const, 1 as const, 2 as const),
    tuplet,
    notes: notes(kind, strings),
    dynamic: fc.constantFrom("pp" as const, "p" as const, "mp" as const, "mf" as const, "f" as const, "ff" as const),
    text: text(1, 64),
    // On every kind of part, drums too: only the commands do not write them there.
    chord,
    lyric: text(0, 32),
    lyric2: text(0, 32),
    lyric3: text(0, 32),
    lyric4: text(0, 32),
    fermata: yes,
    hairpin: fc.constantFrom("crescendo" as const, "decrescendo" as const),
    slur: yes,
    // A grace chord has a note at least.
    grace: fc.record({ type: fc.constantFrom("acciaccatura" as const, "appoggiatura" as const), notes: notes(kind, strings, 1) }),
  };
  const requiredKeys: ("value" | "dots" | "notes")[] = ["value", "dots", "notes"];
  if (kind === "fretted") {
    // Slap and pop never on the same beat.
    const hand = fc.constantFrom({}, { slap: true as const }, { pop: true as const });
    return fc
      .tuple(fc.record({ ...common, stroke: fc.constantFrom("down" as const, "up" as const) }, { requiredKeys }), hand)
      .map(([fields, slapOrPop]) => ({ ...fields, ...slapOrPop }));
  }
  return fc.record(common, { requiredKeys });
}

type PartFields = Omit<PartJSON, "id" | "content">;

const fretted: fc.Arbitrary<PartFields> = fc.record({
  name: text(1, 64),
  kind: fc.constant("fretted" as const),
  tuning: fc.array(midi, { minLength: 4, maxLength: 7 }),
  capo: fc.integer({ min: 0, max: 24 }),
  program: midi,
  staves: fc.constant([{ clef: "tab" as const }] as [{ clef: "tab" }]),
});
const percussion: fc.Arbitrary<PartFields> = fc.record({
  name: text(1, 64),
  kind: fc.constant("percussion" as const),
  tuning: fc.constant([] as []),
  capo: fc.constant(0 as const),
  program: fc.constant(0 as const),
  staves: fc.constant([{ clef: "neutral" as const }] as [{ clef: "neutral" }]),
});
const pitched: fc.Arbitrary<PartFields> = fc.record({
  name: text(1, 64),
  kind: fc.constant("pitched" as const),
  tuning: fc.constant([] as []),
  capo: fc.constant(0 as const),
  program: midi,
  staves: fc.array(fc.record({ clef: fc.constantFrom("treble" as const, "bass" as const, "treble-8vb" as const) }), { minLength: 1, maxLength: 2 }),
});

/** The content of one bar of a part: each staff's first voice, and its second one when it has beats. */
function barContent(part: PartFields): fc.Arbitrary<Record<string, BeatJSON[]>> {
  const voice = (minLength: number): fc.Arbitrary<BeatJSON[]> =>
    positions(minLength, 3).chain((places) => fc.tuple(...places.map((at) => beat(part.kind, part.tuning.length).map((fields): BeatJSON => ({ at, ...fields })))));
  return fc
    .tuple(...part.staves.map(() => fc.tuple(voice(0), fc.option(voice(1), { nil: undefined }))))
    .map((staves) => Object.fromEntries(staves.flatMap(([first, second], staff) => [[`${staff}:0`, first], ...(second ? [[`${staff}:1`, second]] : [])])));
}

/** A legal score of at most `maxBars` bars and `maxParts` parts, in the form docToJson gives. */
export function score({ maxBars = 3, maxParts = 3 } = {}): fc.Arbitrary<ScoreJSON> {
  return fc
    .record(
      {
        title: text(0, 100),
        artist: text(1, 100),
        // fast-check likes to try __proto__, which no bar may be called.
        barIds: fc.uniqueArray(id.filter((value) => value !== "__proto__"), { maxLength: maxBars }),
        partIds: fc.uniqueArray(id, { maxLength: maxParts }),
      },
      { requiredKeys: ["title", "barIds", "partIds"] },
    )
    .chain(({ barIds, partIds, ...meta }) =>
      fc
        .tuple(
          fc.tuple(...barIds.map((barId, index) => bar(index === 0).map((fields): BarJSON => ({ id: barId, ...fields })))),
          fc.tuple(
            ...partIds.map((partId) =>
              fc
                .oneof(fretted, percussion, pitched)
                .chain((part) => fc.tuple(...barIds.map(() => barContent(part))).map((contents): PartJSON => ({ id: partId, ...part, content: Object.fromEntries(barIds.map((barId, index) => [barId, contents[index]!])) }) as PartJSON)),
            ),
          ),
        )
        .map(([bars, parts]): ScoreJSON => ({ schemaVersion: SCHEMA_VERSION, ...meta, bars, parts })),
    );
}
