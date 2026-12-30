// What alphaTab does otherwise than a score here has it, put right in alphaTab itself, wherever it runs:
// on the page, in the tests and in its worker (alphaTab.worker.ts), which finishes and lays out a copy
// of the score it is sent. In its model, two things are told from the score where alphaTab guesses
// them: which beats of a tuplet are together (docs/adr/0007), and which note a tied drum note goes on
// from. In its drawing, the rows of the chord symbols and the lyrics (docs/spec/schema.md, section 8).
import { Environment, model, NotationElement, platform, RenderingResources } from "@coderline/alphatab/core";

type AtBeat = InstanceType<typeof model.Beat>;
type AtNote = InstanceType<typeof model.Note>;
type Chord = InstanceType<typeof model.Chord>;
type Canvas = platform.ICanvas;

/** Mark a beat as the last of its tuplet. No beam goes on past one, so this draws nothing; Guitar Pro 7 files keep it. */
export function endTuplet(beat: AtBeat): void {
  beat.beamingMode = model.BeatBeamingMode.ForceSplitToNext;
}

/** Whether no beam goes on from a beat to the next one, as from the last of a tuplet (`endTuplet`). */
export function endsBeam(beat: AtBeat): boolean {
  return beat.beamingMode === model.BeatBeamingMode.ForceSplitToNext;
}

/** Take a beat into a tuplet, unless it is of another: alphaTab ends one after as many equal beats as it is of, or when it lasts as long as a plain note. */
model.TupletGroup.prototype.check = function (beat) {
  const last = this.beats.at(-1);
  if (last !== undefined) {
    if (beat.graceType !== model.GraceType.None) return true;
    if (beat.voice !== this.voice || endsBeam(last) || beat.tupletNumerator !== last.tupletNumerator || beat.tupletDenominator !== last.tupletDenominator) return false;
  }
  this.beats.push(beat);
  this.totalDuration += beat.displayDuration;
  // One bracket over all of it, not a number on each beat.
  this.isFull = true;
  return true;
};

/** How many bars back alphaTab looks for the note a tie comes from. */
const BARS_BACK = 3;

/** The last note before a drum note of the same piece. */
function strikeBefore(note: AtNote): AtNote | null {
  for (let beat = note.beat.previousBeat; beat !== null && beat.voice.bar.index >= note.beat.voice.bar.index - BARS_BACK; beat = beat.previousBeat) {
    const strike = beat.notes.find((each) => each.percussionArticulation === note.percussionArticulation);
    if (strike) return strike;
  }
  return null;
}

const { findTieOrigin } = model.Note;
/** alphaTab ties a drum note to the one at its index in the beat before, whatever piece that is. */
model.Note.findTieOrigin = (note) => (note.isPercussion ? strikeBefore(note) : findTieOrigin(note));

/** A bar as alphaTab lays it out. */
interface BarRenderer {
  resources: RenderingResources;
  scoreRenderer: { canvas: Canvas };
  settings: { display: { lyricLinesPaddingBetween: number } };
}

/** An alphaTab glyph in a row over or under a staff, as far as the chord symbols need one: at its beat, `width` wide. */
interface Glyph {
  x: number;
  y: number;
  width: number;
  height: number;
  doLayout(): void;
  paint(cx: number, cy: number, canvas: Canvas): void;
  getBoundingBoxLeft(): number;
  getBoundingBoxRight(): number;
  /** The row it is in, in one bar, once it is laid out. */
  band: { glyphs: readonly Glyph[] };
}

/** The lyrics of a beat: a line for each verse, and how far down each is. */
interface LyricsGlyph extends Glyph {
  _lines: readonly string[];
  _linePositions: number[];
}

/** A row over or under a staff, and where: over it, or under it when it is of all the staves of a part. */
interface EffectBand {
  mode: number;
  effect: {
    effectId: string;
    /** Whether what is in the row keeps the beats apart, and how: 0 for as much to each side. */
    overlayRodPolicy?: number;
    createNewGlyph(renderer: BarRenderer, beat: AtBeat): Glyph;
  };
}

const { defaultRenderers } = Environment as unknown as { defaultRenderers: { staffId: string; effectBands: EffectBand[] }[] };

function bandOf(effectId: string, staffId?: string): EffectBand {
  const band = defaultRenderers.filter((each) => staffId === undefined || each.staffId === staffId).flatMap(({ effectBands }) => effectBands).find(({ effect }) => effect.effectId === effectId);
  if (band === undefined) throw new Error(`alphaTab has no row ${effectId}`);
  return band;
}

/** The mode of a row under the staff, of the last of a part's. */
const SHARED_BOTTOM = 3;
/** Lyrics are under a tablature as they are under any staff: alphaTab has them over it, over the chord symbols too. */
bandOf("EffectLyrics", "tab").mode = SHARED_BOTTOM;

const { effect: lyrics } = bandOf("EffectLyrics");
/** Letters as high and as low as any a verse has, of either script. */
const HIGHEST_LETTERS = "\u00c5gj|\u6708";
const drawLyrics = lyrics.createNewGlyph;
/** Each verse is on one line from beat to beat: alphaTab has a line as high as the letters of that beat, and what is under it as much higher or lower. */
lyrics.createNewGlyph = (renderer, beat) => {
  const glyph = drawLyrics(renderer, beat) as LyricsGlyph;
  const layOut = glyph.doLayout.bind(glyph);
  glyph.doLayout = () => {
    layOut();
    // In the font of the lyrics, which the canvas is left with.
    const { height } = renderer.scoreRenderer.canvas.measureText(HIGHEST_LETTERS);
    const between = renderer.settings.display.lyricLinesPaddingBetween;
    glyph._linePositions = glyph._lines.map((_, line) => line * (height + between));
    glyph.height = glyph._lines.length * (height + between) - between;
  };
  return glyph;
};

/** Chord symbols stand upright, larger than a free text over the beat, which is in italics. */
RenderingResources.defaultFonts.set(NotationElement.EffectChordNames, model.Font.withFamilyList(["Georgia", "serif"], 13, model.FontStyle.Plain, model.FontWeight.Bold));

const { effect: chords } = bandOf("EffectChordNames");
/** Chord symbols keep the beats apart, as lyrics do: alphaTab draws those of short beats over one another. */
chords.overlayRodPolicy = 0;

const drawChord = chords.createNewGlyph;
/** A chord with a diagram is drawn with it, one without as its name: alphaTab has all of a score one way, and leaves the room of a diagram for a name alone. */
chords.createNewGlyph = (renderer, beat) => {
  const { stylesheet } = beat.voice.bar.staff.track.score;
  const { globalDisplayChordDiagramsInScore: wanted } = stylesheet;
  const chord = beat.chord!;
  const isShown = wanted && chord.showDiagram && chord.strings.length > 0;
  stylesheet.globalDisplayChordDiagramsInScore = isShown;
  try {
    const glyph = drawChord(renderer, beat);
    return isShown ? withDiagram(glyph, chord, renderer) : glyph;
  } finally {
    stylesheet.globalDisplayChordDiagramsInScore = wanted;
  }
};

/** How many frets a diagram shows. */
const FRETS = 5;
/** Between the number of the first fret and the grid, in pixels. */
const FIRST_FRET_GAP = 6;
/** The smallest a diagram is drawn: smaller, its dots are one. */
const SMALLEST = 0.5;

/** The room each diagram takes to either side of its beat, but for its name. */
const roomBeside = new WeakMap<Glyph, number>();

/**
 * How large the diagrams of a row are drawn: as they are laid out, but where alphaTab squeezed a bar
 * wider than the page into it, as on a phone, so small that they are apart, all of them alike.
 */
function sizeIn({ glyphs }: Glyph["band"]): number {
  const places = glyphs.flatMap((glyph) => (roomBeside.has(glyph) ? [{ x: glyph.x, room: roomBeside.get(glyph)! }] : [])).sort((a, b) => a.x - b.x);
  return Math.max(SMALLEST, Math.min(1, ...places.slice(1).map(({ x, room }, index) => (x - places[index]!.x) / (room + places[index]!.room))));
}

/**
 * Draw a chord with its diagram: the name as high as one without, and the grid under it, both in the
 * middle of the beat, the lowest string on the left. As alphaTab draws one, but that a name wider than
 * its grid has the room it takes, that over the strings are only the signs of the open and the muted
 * ones (alphaTab writes there how far down the grid each other string is held, which reads as the
 * finger that holds it), that a barre goes over the strings it holds (`barreRuns`), and that those of
 * a bar with no room for them are smaller (`sizeIn`).
 */
function withDiagram(glyph: Glyph, { name, strings, firstFret, barreFrets }: Chord, { resources, scoreRenderer }: BarRenderer): Glyph {
  const { elementFonts, engravingSettings } = resources;
  const { chordDiagramStringSpacing, chordDiagramFretSpacing, chordDiagramLineWidth: line, glyphTop, glyphHeights } = engravingSettings;
  const { FretboardFilledCircle: dot, FretboardX, FretboardO } = model.MusicFontSymbol;
  const nameFont = elementFonts.get(NotationElement.EffectChordNames)!;
  const fullWidth = (strings.length - 1) * chordDiagramStringSpacing;
  // From the top of the name: the middle of the row of signs, and the grid.
  const signs = nameFont.size * 1.75;
  const grid = nameFont.size * 2.5;

  glyph.doLayout = () => {
    const { canvas } = scoreRenderer;
    canvas.font = nameFont;
    const room = fullWidth / 2 + engravingSettings.chordDiagramPaddingX + (firstFret > 1 ? chordDiagramFretSpacing : 0);
    roomBeside.set(glyph, room);
    glyph.width = Math.max(2 * room, canvas.measureText(name).width);
    glyph.height = grid + FRETS * chordDiagramFretSpacing + 2 * engravingSettings.chordDiagramPaddingY;
  };
  glyph.getBoundingBoxLeft = () => glyph.x - glyph.width / 2;
  glyph.getBoundingBoxRight = () => glyph.x + glyph.width / 2;
  glyph.paint = (cx, cy, canvas) => {
    const { textAlign, textBaseline } = canvas;
    const size = sizeIn(glyph.band);
    const [apart, fretHeight, dotSize, width] = [chordDiagramStringSpacing, chordDiagramFretSpacing, glyphHeights.get(dot)!, fullWidth].map((full) => full * size) as [number, number, number, number];
    const [middle, top] = [cx + glyph.x, cy + glyph.y];
    const left = middle - width / 2;
    const xOf = (string: number) => left + (strings.length - 1 - string) * apart;
    const yOf = (fret: number) => top + grid + (fret - firstFret + 0.5) * fretHeight;
    canvas.font = nameFont;
    canvas.textAlign = platform.TextAlign.Center;
    canvas.textBaseline = platform.TextBaseline.Top;
    canvas.fillText(name, middle, top);
    strings.forEach((_, string) => canvas.fillRect(xOf(string) - line / 2, top + grid, line, FRETS * fretHeight));
    for (let row = 0; row <= FRETS; row++) canvas.fillRect(left - line / 2, top + grid + row * fretHeight, width + line, engravingSettings.chordDiagramFretHeight);
    if (firstFret === 1) {
      const nut = engravingSettings.chordDiagramNutHeight;
      canvas.fillRect(left - line / 2, top + grid - nut / 2, width + line, nut);
    } else {
      canvas.font = elementFonts.get(NotationElement.ChordDiagramFretboardNumbers)!;
      canvas.textAlign = platform.TextAlign.Right;
      canvas.textBaseline = platform.TextBaseline.Middle;
      canvas.fillText(String(firstFret), left - FIRST_FRET_GAP * size, yOf(firstFret));
    }
    canvas.textAlign = textAlign;
    canvas.textBaseline = textBaseline;
    strings.forEach((fret, string) => {
      const [sign, y] = fret > 0 ? [dot, yOf(fret)] : [fret < 0 ? FretboardX : FretboardO, top + signs];
      canvas.fillMusicFontSymbol(xOf(string), y + (glyphTop.get(sign)! - glyphHeights.get(sign)! / 2) * size, size, sign, true);
    });
    for (const fret of barreFrets) {
      for (const [first, last] of barreRuns(strings, fret)) canvas.fillRect(xOf(last), yOf(fret) - dotSize / 2, xOf(first) - xOf(last), dotSize);
    }
  };
  return glyph;
}

/**
 * The strings a barre goes over, from the first to the last held at its fret: in pieces where one
 * between them sounds lower, open or held nearer the nut, which a finger over it would not let it
 * (the A string of a C9 held x32333 is held by another finger). A piece of one string is no barre.
 */
function barreRuns(strings: readonly number[], barre: number): [first: number, last: number][] {
  const runs: [number, number][] = [];
  let run: [number, number] | undefined;
  strings.forEach((held, string) => {
    if (held >= 0 && held < barre) run = undefined;
    else if (held !== barre) return;
    else if (run) run[1] = string;
    else runs.push((run = [string, string]));
  });
  return runs.filter(([first, last]) => last > first);
}
