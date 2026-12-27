// Which mark of the score is drawn where (docs/spec/views.md, 2.2; docs/adr/0003). alphaTab's
// bounds lookup tells of bars, beats and notes only: here its own layout paints a system once more, on
// a canvas that draws nothing and takes down where the ink goes, while each of its glyphs says whose
// ink it is. What of the layout is read is not in alphaTab's types, and is said below
// (`LaidOut`): tests/marks.test.ts fails when an alphaTab has it otherwise.
import type * as alphaTab from "@coderline/alphatab";
import { type Mark, type MarkKind, readMarks, sameMark, type ScoreMarks, voiceKey } from "@studio/score-model";

import { noteKeyOf, type PartShape } from "./geometry";
import { placeOf, type Projection } from "./projection";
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

interface EffectBand {
  info: { effectId: string };
  glyphs: (Glyph & { beat: AtBeat | null })[];
}

/** A bar of a staff as alphaTab lays it out. */
interface BarRenderer {
  bar: AtBar;
  _paintHeader: Paint;
  _postBeatGlyphs: Glyph;
  topEffects: { bands: EffectBand[] };
  bottomEffects: { bands: EffectBand[] };
  voiceContainer: { beatGlyphs: Iterable<BeatGlyph[]>; tupletGroups?: Map<unknown, { beats: AtBeat[] }[]> };
  paintTuplets?: Paint;
  ties: Iterable<TieGlyph>;
  /** The slurs that neither start nor end on its system. */
  multiSystemSlurs?: Iterable<TieGlyph>;
}

interface StaffSystem {
  y: number;
  height: number;
  allStaves: { barRenderers: BarRenderer[] }[];
  paint(cx: number, cy: number, canvas: ICanvas): void;
}

/** An alphaTab renderer that lays out on the page's own thread. */
export interface LaidOut {
  layout: { systems: StaffSystem[] };
  canvas: ICanvas;
  settings: alphaTab.Settings;
}

/** The marks alphaTab draws in rows over and under a staff, by the names of the rows. */
const EFFECTS: Record<string, MarkKind> = {
  EffectDynamics: "dynamic",
  EffectCrescendo: "hairpin",
  EffectFermata: "fermata",
  EffectText: "text",
  EffectLyrics: "lyric",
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

/** How far from its ink a mark is still under a point, in pixels of the page. */
const REACH = 4;
/** How much nearer than another a mark has to be: between two as near, neither is meant. */
const CLEARLY = 1;
/** A line is thin, and its ink exact; a sign is known by its box, more than its ink: a line this much farther away counts as near. */
const LINE_LEAD = 1.5;
/** Into how many straight lines a curve is taken down. */
const CURVE_STEPS = 16;

interface Point {
  x: number;
  y: number;
}

/** Ink, in the coordinates of the layout, at scale 1: a line, or the box of a sign, a text or a rectangle. */
interface Shape {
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

function distanceToLine(at: Point, from: Point, to: Point): number {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.min(Math.max(((at.x - from.x) * dx + (at.y - from.y) * dy) / length, 0), 1);
  return Math.hypot(at.x - from.x - along * dx, at.y - from.y - along * dy);
}

/** Whether a point is inside a closed outline: a line from it crosses that an odd number of times. */
function isInside(at: Point, points: readonly Point[]): boolean {
  return points.reduce((inside, a, index) => {
    const b = points[(index + 1) % points.length]!;
    return a.y > at.y !== b.y > at.y && at.x < ((b.x - a.x) * (at.y - a.y)) / (b.y - a.y) + a.x ? !inside : inside;
  }, false);
}

function distanceTo({ outline, points }: Shape, at: Point): number {
  if (outline !== "line" && isInside(at, points)) return 0;
  const ends = outline === "line" ? points.slice(1) : [...points.slice(1), points[0]!];
  return Math.min(...ends.map((to, index) => distanceToLine(at, points[index]!, to)));
}

/** Whether two marks are drawn one over the other, stroke for stroke: one is all there is to see. */
function isSameInk(a: readonly Shape[], b: readonly Shape[]): boolean {
  return a.length === b.length && a.every(({ points }, index) => points.length === b[index]!.points.length && points.every(({ x, y }, at) => Math.hypot(x - b[index]!.points[at]!.x, y - b[index]!.points[at]!.y) < 0.5));
}

/** A mark, and its ink on a staff of a system. */
interface Inked {
  mark: Mark;
  staff: number;
  ink: Shape[];
}

/** The marks of one drawing of a score. Places are on its surface, in pixels of the page. */
export interface DrawnMarks {
  /** The mark at a point: the one whose ink is nearest, within reach; null when none is, or when two in different places are as near. */
  at(x: number, y: number): Mark | null;
  /** Where a mark is drawn: a box for each system and staff it is on, in the order of the page. */
  boundsOf(mark: Mark): Rect[];
}

/** Find the marks of a drawing. Each system is looked at once, when it is first asked about. */
export function drawnMarks({ layout, canvas, settings }: LaidOut, projection: Projection, parts: ReadonlyMap<string, PartShape>): DrawnMarks {
  const { scale } = settings.display;
  const marks = readMarks(projection.json);
  const found = new Map<StaffSystem, Inked[]>();
  const inkIn = (system: StaffSystem): Inked[] => {
    const known = found.get(system) ?? inkOfMarks(system, layout.systems, canvas, projection, parts, marks);
    found.set(system, known);
    return known;
  };
  return {
    at(x, y) {
      const at = { x: x / scale, y: y / scale };
      const system = layout.systems.find((each) => at.y >= each.y && at.y <= each.y + each.height);
      if (system === undefined) return null;
      // By mark: the two ends of one are not two as near.
      const near: { mark: Mark; ink: Shape[]; away: number }[] = [];
      for (const { mark, ink } of inkIn(system)) {
        const away = Math.min(...ink.map((shape) => distanceTo(shape, at) * scale - (shape.outline === "box" ? 0 : LINE_LEAD)));
        const known = near.find((each) => sameMark(each.mark, mark));
        if (known === undefined) near.push({ mark, ink, away });
        else if (away < known.away) Object.assign(known, { ink, away });
      }
      const [first, second] = near
        .filter(({ away }) => away <= REACH)
        // Of the brackets of two voices in one place, the first voice's.
        .filter(({ mark, ink }, index, all) => !all.slice(0, index).some((over) => over.mark.kind === mark.kind && isSameInk(over.ink, ink)))
        .sort((a, b) => a.away - b.away);
      return first === undefined || (second !== undefined && second.away - first.away < CLEARLY) ? null : first.mark;
    },
    boundsOf(mark) {
      const now = marks.now(mark);
      if (now === null) return [];
      return layout.systems.flatMap((system) =>
        system.allStaves.flatMap((_, staff): Rect[] => {
          const own = inkIn(system).filter((each) => each.staff === staff && sameMark(each.mark, now));
          if (own.length === 0) return [];
          const points = own.flatMap(({ ink }) => ink.flatMap((shape) => shape.points));
          const [xs, ys] = [points.map(({ x }) => x * scale), points.map(({ y }) => y * scale)];
          const [x, y] = [Math.min(...xs), Math.min(...ys)];
          return [{ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }];
        }),
      );
    },
  };
}

/**
 * The ink of every mark of a system. While alphaTab paints it, its glyphs have a `paint` of their own
 * that takes their ink by itself; after, they are as they were.
 */
function inkOfMarks(system: StaffSystem, systems: readonly StaffSystem[], drawn: ICanvas, projection: Projection, parts: ReadonlyMap<string, PartShape>, marks: ScoreMarks): Inked[] {
  const canvas = new InkCanvas(drawn);
  const inked: Inked[] = [];
  const undo: (() => void)[] = [];

  /** Paint with `run` in place of a method of an object, until it is put back. */
  function instead<K extends string>(object: { [Key in K]?: Paint }, method: K, run: (paint: () => void, args: unknown[]) => void): void {
    const original = object[method]!;
    object[method] = (...args) => run(() => original.apply(object, args), args);
    // Its own, over the one of its class.
    undo.push(() => delete object[method]);
  }

  const keep = (staff: number, mark: Mark | null, ink: Shape[]) => {
    if (mark !== null && ink.length > 0) inked.push({ mark, staff, ink });
  };
  const shapeOf = (beat: AtBeat) => parts.get(projection.partIds[beat.voice.bar.staff.track.index] ?? "");
  /** A mark drawn at a beat, as the score has it: on a note of it, when it is of one. */
  function markOf(kind: MarkKind, beat: AtBeat, note?: AtNote): Mark | null {
    const place = placeOf(projection, beat);
    const shape = shapeOf(beat);
    return place && marks.drawnAt({ ...place, kind, ...(note && shape && { key: noteKeyOf(note, shape) }) });
  }
  function markOfBar(kind: MarkKind, bar: AtBar): Mark | null {
    const partId = projection.partIds[bar.staff.track.index];
    const barId = projection.barIds[bar.index];
    return partId === undefined || barId === undefined ? null : marks.drawnAt({ kind, partId, barId, voice: voiceKey(bar.staff.index, 0), at: "0" });
  }
  /** Take the ink of a glyph as that of a mark. */
  const claim = (staff: number, glyph: Glyph, mark: Mark | null) => instead(glyph, "paint", (paint) => keep(staff, mark, canvas.inkOf(paint)));

  function claimArc(staff: number, arc: TieGlyph, id: string): void {
    const { startBeat, startNote, endNote } = arc;
    if (id.startsWith("score.legato.")) {
      // What goes on over a whole system knows its slur by name only.
      const from = startBeat ?? arcNamed(id)?.startBeat;
      claim(staff, arc, from ? markOf("slur", from) : null);
    } else if (/^(score|tab)\.tie\.\d+$/.test(id)) {
      const to = endNote ?? arcNamed(id)?.endNote;
      claim(staff, arc, to ? markOf("tie", to.beat, to) : null);
    } else if (id.startsWith("tab.slur.effect.")) {
      const from = startNote ?? arcNamed(id)?.startNote;
      claim(staff, arc, from ? (from.isHammerPullOrigin ? markOf("legato", from.beat) : markOf("slideOut", from.beat, from)) : null);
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
    const { bar, topEffects, bottomEffects, voiceContainer } = renderer;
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
              keep(staff, group.beats[0] ? markOf("tuplet", group.beats[0]) : null, canvas.inkOf(paint));
            }
          }
        } finally {
          voiceContainer.tupletGroups = groups;
        }
      });
    }
    for (const { info, glyphs } of [...topEffects.bands, ...bottomEffects.bands]) {
      const kind = EFFECTS[info.effectId];
      for (const glyph of glyphs) {
        const { beat } = glyph;
        if (beat === null) continue;
        // One row for three marks of a beat, of which alphaTab draws the first.
        if (info.effectId === "EffectTap") claim(staff, glyph, markOf(beat.slap ? "slap" : beat.pop ? "pop" : "tap", beat));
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
    system.paint(0, 0, canvas);
  } finally {
    // The last put in is the first taken out: a glyph may have been given two.
    for (const putBack of undo.reverse()) putBack();
  }
  return inked;
}
