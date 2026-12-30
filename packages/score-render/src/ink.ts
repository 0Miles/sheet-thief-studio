// Where the ink of the marks of a score goes (docs/spec/views.md, 2.2; docs/adr/0003). alphaTab's
// bounds lookup tells of bars, beats and notes only: here its own layout paints a system once more, on
// a canvas that draws nothing and takes down where the ink goes, while each of its glyphs says whose
// ink it is. What of the layout is read is not in alphaTab's types, and is said below
// (`LaidOut`): tests/marks.test.ts fails when an alphaTab has it otherwise. This runs where the score
// is laid out, in alphaTab's worker too (alphaTab.worker.ts), so what it tells is plain data, with
// nothing of the score in it: marks.ts makes the marks of it.
import type * as alphaTab from "@coderline/alphatab";
import type { MarkKind } from "@studio/score-model";

import type { Rect } from "./types";

type AtBar = alphaTab.model.Bar;
type AtBeat = alphaTab.model.Beat;
type AtNote = alphaTab.model.Note;
type ICanvas = alphaTab.platform.ICanvas;

type Paint = (...args: unknown[]) => void;

interface Glyph {
  paint: Paint;
}

/** An arc, a bend or a slide line, told apart by the fields it has. */
interface TieGlyph extends Glyph {
  /** Arcs: what they are, and of which beat or note; the pieces of one on several systems have the same. */
  slurEffectId?: string;
  startBeat?: AtBeat;
  startNote?: AtNote;
  endNote?: AtNote;
  /** Bends: the bent notes of a beat. */
  _notes?: AtNote[];
  /** Bends: the vibrato of the note a bent one is tied on to, painted at the end of the bend. */
  _paintBendVibrato?: Paint;
  /** Slide lines: the note slid into, out of or both. */
  _startNote?: AtNote;
}

interface BeatGlyph extends Glyph {
  beat: AtBeat;
  /** What is before the notes: the stroke, on a tablature. */
  preNotes: Glyph | null;
  /** The articulations are the note heads', which a tablature has none of. */
  onNotes: { noteHeads?: { aboveBeatEffects: Map<string, Glyph>; belowBeatEffects: Map<string, Glyph> } | null };
}

/** One of the row of an effect, which on a line paints for those that go on from it. */
interface EffectGlyph extends Glyph {
  beat: AtBeat | null;
  renderer: BarRenderer;
  nextGlyph?: EffectGlyph | null;
  isLinkedWithNext?: boolean;
}

/** The lyrics of a beat: a line for each verse, empty where one has no syllable there. */
interface LyricsGlyph extends EffectGlyph {
  _lines: string[];
}

interface EffectBand {
  info: { effectId: string };
  glyphs: EffectGlyph[];
}

/** alphaTab's own mark ("♪ alphaTab.net"), a glyph of a bar though it goes into the path of the staff lines. */
interface AttributionGlyph extends Rect {
  appendTo: Paint;
}

/** A bar of a staff as alphaTab lays it out. */
interface BarRenderer {
  /** From the start of the staff, at scale 1. */
  x: number;
  bar: AtBar;
  attribution?: AttributionGlyph | null;
  /** Where a beat is in the bar: 2 is the middle of its notes. */
  getBeatX(beat: AtBeat, position: number): number;
  _paintHeader: Paint;
  _postBeatGlyphs: Glyph;
  topEffects: { bands: EffectBand[] };
  bottomEffects: { bands: EffectBand[] };
  voiceContainer: { beatGlyphs: Iterable<BeatGlyph[]>; tupletGroups?: Map<unknown, { beats: AtBeat[] }[]> };
  paintTuplets?: Paint;
  /** Paint the stems of some beats, with the flags or the beams they share: those of a grace chord by themselves. */
  paintBeamHelper?(cx: number, cy: number, canvas: ICanvas, helper: { beats: AtBeat[] }, ...elements: unknown[]): void;
  ties: Iterable<TieGlyph>;
  /** The slurs that neither start nor end on its system. */
  multiSystemSlurs?: Iterable<TieGlyph>;
}

export interface StaffSystem {
  y: number;
  height: number;
  allStaves: { barRenderers: BarRenderer[] }[];
  paint(cx: number, cy: number, canvas: ICanvas): void;
}

/** An alphaTab renderer, where it lays out. */
export interface LaidOut {
  /** The systems, and the names of the pieces of the page they are painted as. */
  layout: { systems: StaffSystem[]; _systemPartialIds: string[] };
  canvas: ICanvas;
}

/** The marks alphaTab draws in rows over and under a staff, by the names of the rows. */
const EFFECTS: Record<string, MarkKind> = {
  EffectDynamics: "dynamic",
  EffectCrescendo: "hairpin",
  EffectFermata: "fermata",
  EffectChordNames: "chord",
  EffectText: "text",
  EffectLetRing: "letRing",
  EffectPalmMute: "palmMute",
  EffectSlightNoteVibrato: "vibrato",
  "harmonics-natural": "harmonic",
  "harmonics-pinch": "harmonic",
  "harmonics-artificial": "harmonic",
  EffectHammerOnPullOffText: "legato",
  EffectSlideText: "slideOut",
  EffectTempo: "tempo",
  EffectMarker: "section",
  EffectAlternateEndings: "voltas",
};

/** The lines of the lyrics of a beat, each a mark of its own. */
const VERSES: readonly MarkKind[] = ["lyric", "lyric2", "lyric3", "lyric4"];

const ARTICULATIONS: Record<string, MarkKind> = { Staccato: "staccato", Tenuto: "tenuto", Accent: "accent", HAccent: "marcato" };

/** The signs at the start of a bar, by where the music font has them (SMuFL). */
const SIGNS: readonly { kind: MarkKind; from: number; to: number }[] = [
  { kind: "clef", from: 0xe050, to: 0xe07f },
  { kind: "timeSig", from: 0xe080, to: 0xe09f },
  { kind: "keySig", from: 0xe260, to: 0xe264 },
];
const REPEAT_DOTS: ReadonlySet<number> = new Set([0xe043, 0xe044]);
/** How often a repeat is played, written over its barline. */
const REPEAT_COUNT = /^x\d+$/;

/** Into how many straight lines a curve is taken down. */
const CURVE_STEPS = 16;

export interface Point {
  x: number;
  y: number;
}

/** Ink, from the upper left of its system, at scale 1: a line, or the box of a sign, a text or a rectangle. */
export interface Shape {
  points: Point[];
  outline: "box" | "line" | "area";
  symbol?: number;
  text?: string;
}

/** A canvas that draws nothing, and takes down where the ink goes. */
class InkCanvas implements ICanvas {
  settings: alphaTab.Settings;
  color: alphaTab.model.Color;
  font: alphaTab.model.Font;
  lineWidth = 1;
  textAlign: alphaTab.platform.TextAlign = 0;
  textBaseline: alphaTab.platform.TextBaseline = 0;
  private shapes: Shape[] = [];
  private path: Point[] = [];
  private turns: { x: number; y: number; angle: number }[] = [];

  /** `drawn` is the canvas the score is drawn on, which measures the texts. */
  constructor(private readonly drawn: ICanvas) {
    this.settings = drawn.settings;
    this.color = drawn.color;
    this.font = drawn.font;
  }

  /** The ink something paints, but what was taken by itself while it did. */
  inkOf(paint: () => void): Shape[] {
    const others = this.shapes;
    this.shapes = [];
    try {
      paint();
      return this.shapes;
    } finally {
      this.shapes = others;
    }
  }

  private add(outline: Shape["outline"], points: Point[], more?: Pick<Shape, "symbol" | "text">): void {
    this.shapes.push({ outline, points: points.map((point) => this.turned(point)), ...more });
  }

  private addBox(x: number, y: number, width: number, height: number, more?: Pick<Shape, "symbol" | "text">): void {
    if (width <= 0) return;
    this.add(
      "box",
      [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ],
      more,
    );
  }

  private turned(point: Point): Point {
    return this.turns.reduceRight(({ x, y }, turn) => {
      const [cos, sin] = [Math.cos(turn.angle), Math.sin(turn.angle)];
      return { x: turn.x + (x - turn.x) * cos - (y - turn.y) * sin, y: turn.y + (x - turn.x) * sin + (y - turn.y) * cos };
    }, point);
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.addBox(x, y, w, h);
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    this.addBox(x, y, w, h);
  }

  fillCircle(x: number, y: number, radius: number): void {
    this.addBox(x - radius, y - radius, 2 * radius, 2 * radius);
  }

  strokeCircle(x: number, y: number, radius: number): void {
    this.fillCircle(x, y, radius);
  }

  measureText(text: string): alphaTab.platform.MeasuredText {
    const { font } = this.drawn;
    this.drawn.font = this.font;
    const size = this.drawn.measureText(text);
    this.drawn.font = font;
    return size;
  }

  fillText(text: string, x: number, y: number): void {
    const { width } = this.measureText(text);
    const height = this.font.size;
    // By `TextAlign` (left, center, right) and `TextBaseline` (top, middle, bottom, alphabetic).
    const before = ([0, 0.5, 1][this.textAlign] ?? 0) * width;
    const above = ([0, 0.5, 1, 0.8][this.textBaseline] ?? 0) * height;
    this.addBox(x - before, y - above, width, height, { text });
  }

  fillMusicFontSymbol(x: number, y: number, relativeScale: number, symbol: alphaTab.model.MusicFontSymbol, centerAtPosition?: boolean): void {
    this.fillMusicFontSymbols(x, y, relativeScale, [symbol], centerAtPosition);
  }

  fillMusicFontSymbols(x: number, y: number, relativeScale: number, symbols: alphaTab.model.MusicFontSymbol[], centerAtPosition?: boolean): void {
    const { glyphWidths, repeatOffsetX, glyphTop, glyphBottom } = this.settings.display.resources.engravingSettings;
    const drawn = symbols.filter((symbol) => symbol >= 0);
    // Those a wave is made of run into each other.
    const width = drawn.reduce((sum, symbol) => sum + (repeatOffsetX.get(symbol) ?? glyphWidths.get(symbol) ?? 0), 0) * relativeScale;
    // Up is positive in the font.
    const top = Math.max(...drawn.map((symbol) => glyphTop.get(symbol) ?? 0)) * relativeScale;
    const bottom = Math.min(...drawn.map((symbol) => glyphBottom.get(symbol) ?? 0)) * relativeScale;
    this.addBox(centerAtPosition ? x - width / 2 : x, y - top, width, top - bottom, { symbol: drawn[0] });
  }

  beginRotate(x: number, y: number, angle: number): void {
    this.turns.push({ x, y, angle: (angle * Math.PI) / 180 });
  }

  endRotate(): void {
    this.turns.pop();
  }

  beginPath(): void {
    this.path = [];
  }

  closePath(): void {
    this.path.push(...this.path.slice(0, 1));
  }

  moveTo(x: number, y: number): void {
    // Lines apart in one path, as those of a hairpin.
    if (this.path.length > 1) this.stroke();
    this.path = [{ x, y }];
  }

  lineTo(x: number, y: number): void {
    this.path.push({ x, y });
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    const { x: fromX, y: fromY } = this.path.at(-1) ?? { x: cpx, y: cpy };
    this.bezierCurveTo((fromX + 2 * cpx) / 3, (fromY + 2 * cpy) / 3, (x + 2 * cpx) / 3, (y + 2 * cpy) / 3, x, y);
  }

  bezierCurveTo(cp1X: number, cp1Y: number, cp2X: number, cp2Y: number, x: number, y: number): void {
    const from = this.path.at(-1) ?? { x: cp1X, y: cp1Y };
    for (let step = 1; step <= CURVE_STEPS; step++) {
      const t = step / CURVE_STEPS;
      const on = (a: number, b: number, c: number, d: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;
      this.path.push({ x: on(from.x, cp1X, cp2X, x), y: on(from.y, cp1Y, cp2Y, y) });
    }
  }

  fill(): void {
    if (this.path.length > 1) this.add("area", this.path);
    this.path = [];
  }

  stroke(): void {
    if (this.path.length > 1) this.add("line", this.path);
    this.path = [];
  }

  beginGroup(): void {}
  endGroup(): void {}
  beginRender(): void {}
  endRender(): null {
    return null;
  }
  onRenderFinished(): null {
    return null;
  }
  destroy(): void {}
}

/** Where alphaTab's model has what a mark is drawn for, by index: a bar of a staff, or a beat, or a note of it. */
export interface DrawnFor {
  track: number;
  staff: number;
  bar: number;
  beat?: { voice: number; index: number; note?: number };
}

/** The ink of a mark on a staff of a system. */
export interface MarkInk {
  kind: MarkKind;
  drawnFor: DrawnFor;
  staff: number;
  ink: Shape[];
}

/** What of a system there is to know from its ink, from its upper left, at scale 1. */
export interface SystemInk {
  /** The place of alphaTab's own mark, when it is on this system. */
  attribution: Rect | null;
  marks: MarkInk[];
}

type Mark = Pick<MarkInk, "kind" | "drawnFor">;

/** A mark drawn at a beat: on a note of it, when it is of one. */
function markOf(kind: MarkKind, beat: AtBeat, note?: AtNote): Mark {
  const { bar, index: voice } = beat.voice;
  return { kind, drawnFor: { track: bar.staff.track.index, staff: bar.staff.index, bar: bar.index, beat: { voice, index: beat.index, note: note?.index } } };
}

function markOfBar(kind: MarkKind, bar: AtBar): Mark {
  return { kind, drawnFor: { track: bar.staff.track.index, staff: bar.staff.index, bar: bar.index } };
}

/** All the room some ink takes up: a chord diagram is one thing, between its strings too. */
function boxOver(ink: readonly Shape[]): Shape[] {
  if (ink.length < 2) return [...ink];
  const [xs, ys] = [ink.flatMap(({ points }) => points.map(({ x }) => x)), ink.flatMap(({ points }) => points.map(({ y }) => y))];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [
    {
      outline: "box",
      points: [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ],
    },
  ];
}

/** What a worker says of a system as it paints it (alphaTab.worker.ts), beside alphaTab's own messages. */
export interface InkMessage {
  cmd: "studio.ink";
  /** The piece of the page it is painted as. */
  resultId: string;
  ink: SystemInk;
}

/** The part of some ink between two lines down the page. */
function between(ink: readonly Shape[], from: number, to: number): Shape[] {
  return ink.flatMap((shape) => {
    // What of the outline is on the one side of a line, with the points where it crosses it.
    const cut = (points: Point[], line: number, side: 1 | -1) =>
      points.flatMap((point, index) => {
        const before = points.at(index - 1)!;
        const [isIn, wasIn] = [(point.x - line) * side >= 0, (before.x - line) * side >= 0];
        const crossing = { x: line, y: before.y + ((point.y - before.y) * (line - before.x)) / (point.x - before.x) };
        return [...(isIn === wasIn ? [] : [crossing]), ...(isIn ? [point] : [])];
      });
    const points = cut(cut(shape.points, from, 1), to, -1);
    return points.length === 0 ? [] : [{ ...shape, points }];
  });
}

/**
 * The ink of a system. While alphaTab paints it, its glyphs have a `paint` of their own that takes
 * their ink by itself; after, they are as they were.
 */
export function inkOf(system: StaffSystem, { layout: { systems }, canvas: drawn }: LaidOut): SystemInk {
  const canvas = new InkCanvas(drawn);
  const inked: SystemInk = { attribution: null, marks: [] };
  const undo: (() => void)[] = [];

  /** Paint with `run` in place of a method of an object, until it is put back. */
  function instead<K extends string>(object: { [Key in K]?: Paint }, method: K, run: (paint: () => void, args: unknown[]) => void): void {
    const isOwn = Object.hasOwn(object, method);
    const original = object[method]!;
    object[method] = (...args) => run(() => original.apply(object, args), args);
    // The one of its class again, or one it had of its own (a chord diagram's, alphaTabModel.ts).
    undo.push(() => {
      if (isOwn) object[method] = original;
      else delete object[method];
    });
  }

  const keep = (staff: number, mark: Mark, ink: Shape[]) => {
    if (ink.length > 0) inked.marks.push({ ...mark, staff, ink });
  };
  /** Take the ink of a glyph as that of a mark. */
  const claim = (staff: number, glyph: Glyph, mark: Mark) => instead(glyph, "paint", (paint) => keep(staff, mark, canvas.inkOf(paint)));

  /** Take the ink of an arc over linked notes as that of the links under it, each from its beat to the next. */
  function claimLinks(staff: number, arc: TieGlyph, startNote: AtNote, endNote: AtNote): void {
    const { barRenderers } = system.allStaves[staff]!;
    /** Where a beat is on the staff; undefined on another system. */
    const xOf = (beat: AtBeat) => {
      const renderer = barRenderers.find(({ bar }) => bar === beat.voice.bar);
      return renderer && renderer.x + renderer.getBeatX(beat, 2);
    };
    instead(arc, "paint", (paint, args) => {
      const ink = canvas.inkOf(paint);
      const staffX = args[0] as number;
      for (let beat: AtBeat | null = startNote.beat; beat !== null && beat !== endNote.beat; beat = beat.nextBeat) {
        // Of a chord slid and hammered on, one arc is drawn: a hammer-on's.
        const link = beat.notes.find(({ isHammerPullOrigin }) => isHammerPullOrigin) ?? beat.notes.find(({ slideTarget }) => slideTarget !== null);
        const to = link?.hammerPullDestination?.beat ?? link?.slideTarget?.beat;
        if (link === undefined || to === undefined) continue;
        const [start, end] = [xOf(beat), xOf(to)];
        if (start === undefined && end === undefined) continue;
        const mark = link.isHammerPullOrigin ? markOf("legato", beat) : markOf("slideOut", beat, link);
        keep(staff, mark, between(ink, beat === startNote.beat || start === undefined ? -Infinity : staffX + start, to === endNote.beat || end === undefined ? Infinity : staffX + end));
      }
    });
  }

  /** Take the ink of a line over beats as those of the beats, each to halfway to the next: the line is the first's to paint. */
  function claimBeats(staff: number, glyph: EffectGlyph, kind: MarkKind): void {
    instead(glyph, "paint", (paint, args) => {
      const ink = canvas.inkOf(paint);
      const staffX = (args[0] as number) - glyph.renderer.x;
      const xOf = ({ renderer, beat }: EffectGlyph) => staffX + renderer.x + renderer.getBeatX(beat!, 2);
      let from = -Infinity;
      for (let each: EffectGlyph | null | undefined = glyph; ink.length > 0 && each?.beat; ) {
        const next: EffectGlyph | null | undefined = each.isLinkedWithNext ? each.nextGlyph : null;
        const to: number = next ? (xOf(each) + xOf(next)) / 2 : Infinity;
        keep(staff, markOf(kind, each.beat), between(ink, from, to));
        [each, from] = [next, to];
      }
    });
  }

  /** Take the ink of each line of a beat's lyrics as that of its verse: one painted at a time. */
  function claimVerses(staff: number, glyph: LyricsGlyph, beat: AtBeat): void {
    instead(glyph, "paint", (paint) => {
      const lines = glyph._lines;
      try {
        lines.forEach((_, verse) => {
          glyph._lines = lines.map((syllable, line) => (line === verse ? syllable : ""));
          keep(staff, markOf(VERSES[verse]!, beat), canvas.inkOf(paint));
        });
      } finally {
        glyph._lines = lines;
      }
    });
  }

  function claimArc(staff: number, arc: TieGlyph, id: string): void {
    // What goes on over a whole system knows what it is of by name only.
    const { startBeat, startNote, endNote } = (arc.startBeat ?? arc.startNote) ? arc : (arcNamed(id) ?? arc);
    if (id.startsWith("score.legato.")) {
      if (startBeat) claim(staff, arc, markOf("slur", startBeat));
    } else if (/^(score|tab)\.tie\.\d+$/.test(id)) {
      if (endNote) claim(staff, arc, markOf("tie", endNote.beat, endNote));
    } else if (id.startsWith("tab.slur.effect.")) {
      if (startNote && endNote) claimLinks(staff, arc, startNote, endNote);
    }
  }
  function arcNamed(id: string): TieGlyph | undefined {
    for (const { allStaves } of systems) {
      for (const { barRenderers } of allStaves) {
        for (const { ties } of barRenderers) for (const tie of ties) if (tie.slurEffectId === id && (tie.startBeat ?? tie.startNote)) return tie;
      }
    }
    return undefined;
  }

  function claimBar(staff: number, renderer: BarRenderer): void {
    const { bar, attribution, topEffects, bottomEffects, voiceContainer } = renderer;
    if (attribution) {
      instead(attribution, "appendTo", (paint, args) => {
        const [x, y] = [args[1] as number, args[2] as number];
        inked.attribution = { x: x + attribution.x, y: y + attribution.y, width: attribution.width, height: attribution.height };
        paint();
      });
    }
    const ofBar = (kind: MarkKind, ink: Shape[]) => keep(staff, markOfBar(kind, bar), ink);
    const repeatIn = (ink: Shape[]) => (ink.some(({ symbol }) => symbol !== undefined && REPEAT_DOTS.has(symbol)) ? ink.filter(({ outline, symbol, text }) => (outline === "box" && symbol === undefined && text === undefined) || REPEAT_DOTS.has(symbol ?? 0) || REPEAT_COUNT.test(text ?? "")) : []);
    instead(renderer, "_paintHeader", (paint) => {
      const ink = canvas.inkOf(paint);
      for (const { kind, from, to } of SIGNS) ofBar(kind, ink.filter(({ symbol = 0 }) => symbol >= from && symbol <= to));
      ofBar("repeatStart", repeatIn(ink));
    });
    instead(renderer._postBeatGlyphs, "paint", (paint) => ofBar("repeatEnd", repeatIn(canvas.inkOf(paint))));
    if (renderer.paintTuplets) {
      instead(renderer, "paintTuplets", (paint) => {
        const groups = voiceContainer.tupletGroups;
        try {
          // alphaTab paints all of them at once: one at a time here.
          for (const [voice, ofVoice] of groups ?? []) {
            for (const group of ofVoice) {
              voiceContainer.tupletGroups = new Map([[voice, [group]]]);
              keep(staff, markOf("tuplet", group.beats[0]!), canvas.inkOf(paint));
            }
          }
        } finally {
          voiceContainer.tupletGroups = groups;
        }
      });
    }
    if (renderer.paintBeamHelper) {
      instead(renderer as { paintBeamHelper: Paint }, "paintBeamHelper", (paint, args) => {
        const [beat] = (args[3] as { beats: AtBeat[] }).beats;
        if (beat!.graceType === 0) paint();
        else keep(staff, markOf("grace", beat!), canvas.inkOf(paint));
      });
    }
    for (const { info, glyphs } of [...topEffects.bands, ...bottomEffects.bands]) {
      const kind = EFFECTS[info.effectId];
      for (const glyph of glyphs) {
        const { beat } = glyph;
        if (beat === null) continue;
        // One row for three marks of a beat, of which alphaTab draws the first.
        if (info.effectId === "EffectTap") claim(staff, glyph, markOf(beat.slap ? "slap" : beat.pop ? "pop" : "tap", beat));
        else if (info.effectId === "EffectLyrics") claimVerses(staff, glyph as LyricsGlyph, beat);
        else if (kind === "chord") instead(glyph, "paint", (paint) => keep(staff, markOf(kind, beat), boxOver(canvas.inkOf(paint))));
        else if (kind === "harmonic") claimBeats(staff, glyph, kind);
        else if (kind !== undefined) claim(staff, glyph, kind === "tempo" || kind === "section" || kind === "voltas" ? markOfBar(kind, bar) : markOf(kind, beat));
      }
    }
    for (const glyph of [...voiceContainer.beatGlyphs].flat()) {
      const { beat, preNotes, onNotes } = glyph;
      if (beat.graceType !== 0) claim(staff, glyph, markOf("grace", beat));
      if (preNotes && beat.brushType !== 0) claim(staff, preNotes, markOf("stroke", beat));
      const { noteHeads } = onNotes;
      for (const [name, effect] of noteHeads ? [...noteHeads.aboveBeatEffects, ...noteHeads.belowBeatEffects] : []) {
        const kind = ARTICULATIONS[name];
        if (kind !== undefined) claim(staff, effect, markOf(kind, beat));
      }
    }
    for (const tie of [...renderer.ties, ...(renderer.multiSystemSlurs ?? [])]) claimTie(staff, tie);
  }

  function claimTie(staff: number, tie: TieGlyph): void {
    const { slurEffectId, _notes: bent, _startNote: slid } = tie;
    if (slurEffectId !== undefined) claimArc(staff, tie, slurEffectId);
    else if (bent) {
      instead(tie, "_paintBendVibrato", (paint, args) => {
        const end = args.at(-1) as AtNote;
        keep(staff, markOf("vibrato", end.beat, end), canvas.inkOf(paint));
      });
      instead(tie, "paint", (paint) => {
        try {
          for (const note of bent) {
            tie._notes = [note];
            keep(staff, markOf("bend", note.beat, note), canvas.inkOf(paint));
          }
        } finally {
          tie._notes = bent;
        }
      });
    } else if (slid) {
      instead(tie, "paint", (paint) => {
        const ink = canvas.inkOf(paint);
        // The line into the note is painted before the one out of it.
        const into = slid.slideInType === 0 ? 0 : 1;
        keep(staff, markOf("slideIn", slid.beat, slid), ink.slice(0, into));
        keep(staff, markOf("slideOut", slid.beat, slid), ink.slice(into));
      });
    }
  }

  try {
    system.allStaves.forEach(({ barRenderers }, staff) => barRenderers.forEach((renderer) => claimBar(staff, renderer)));
    system.paint(0, -system.y, canvas);
  } finally {
    // The last put in is the first taken out: a glyph may have been given two.
    for (const putBack of undo.reverse()) putBack();
  }
  return inked;
}
