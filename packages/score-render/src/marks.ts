// Which mark of the score is drawn where (docs/spec/views.md, 2.2; docs/adr/0003), from the ink of the
// systems (ink.ts). It works on what a worker found as on what is laid out on the page's own thread.
import { type Mark, readMarks, sameMark, voiceKey } from "@studio/score-model";

import { noteKeyOf, type PartShape } from "./geometry";
import type { MarkInk, Point, Shape, SystemInk } from "./ink";
import { placeOf, type Projection } from "./projection";
import type { Rect } from "./types";

/** How far from its ink a mark is still under a mouse pointer, in pixels of the page. */
const REACH = 4;
/** How much nearer than another a mark has to be: between two as near, neither is meant. In pixels of a score at scale 1 or more; drawn smaller, all is as much nearer to another. */
const CLEARLY = 1;
/** A line is thin, and its ink exact; a sign is known by its box, more than its ink: a line this much farther away counts as near. In pixels as `CLEARLY`. */
const LINE_LEAD = 1.5;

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

/** A system on the page, in the coordinates of the layout, at scale 1. */
export interface DrawnSystem {
  y: number;
  height: number;
  /** Its ink; undefined while it is not told: a worker does as it paints the system. */
  ink(): SystemInk | undefined;
}

/** The marks of one drawing of a score. Places are on its surface, in pixels of the page. */
export interface DrawnMarks {
  /** The mark at a point: the one whose ink is nearest, within `reach`; null when none is, or when two in different places are as near. */
  at(x: number, y: number, reach?: number): Mark | null;
  /** Where a mark is drawn: a box for each system and staff it is on, in the order of the page. */
  boundsOf(mark: Mark): Rect[];
  /** Where alphaTab's own mark is; null when it is not drawn, undefined while that is not known. */
  attribution(): Rect | null | undefined;
}

/** A mark of the score, and its ink on a staff of a system. */
interface Inked extends Pick<MarkInk, "staff" | "ink"> {
  mark: Mark;
}

/** Find the marks of a drawing. Each system is looked at once, when it is first asked about. */
export function drawnMarks(systems: readonly DrawnSystem[], scale: number, projection: Projection, parts: ReadonlyMap<string, PartShape>): DrawnMarks {
  const marks = readMarks(projection.json);
  const found = new Map<SystemInk, Inked[]>();

  /** The mark of the score something is drawn for; null when the score has it no more. */
  function markOf({ kind, drawnFor: { track, staff, bar, beat: at } }: MarkInk): Mark | null {
    const [partId, barId] = [projection.partIds[track], projection.barIds[bar]];
    if (partId === undefined || barId === undefined) return null;
    if (at === undefined) return marks.drawnAt({ kind, partId, barId, voice: voiceKey(staff, 0), at: "0" });
    const beat = projection.score.tracks[track]?.staves[staff]?.bars[bar]?.voices[at.voice]?.beats[at.index];
    const place = beat && placeOf(projection, beat);
    const [note, shape] = [at.note === undefined ? undefined : beat?.notes[at.note], parts.get(partId)];
    return place ? marks.drawnAt({ ...place, kind, ...(note && shape && { key: noteKeyOf(note, shape) }) }) : null;
  }

  function inkIn(system: DrawnSystem): Inked[] {
    const told = system.ink();
    if (told === undefined) return [];
    const known =
      found.get(told) ??
      told.marks.flatMap((each): Inked[] => {
        const mark = markOf(each);
        return mark === null ? [] : [{ mark, staff: each.staff, ink: each.ink }];
      });
    found.set(told, known);
    return known;
  }

  /** The box over some points of a system, on the page. */
  function boxOf(system: DrawnSystem, points: readonly Point[]): Rect {
    const [xs, ys] = [points.map(({ x }) => x * scale), points.map(({ y }) => (system.y + y) * scale)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  return {
    at(x, y, reach = REACH) {
      const system = systems.find((each) => y / scale >= each.y && y / scale <= each.y + each.height);
      if (system === undefined) return null;
      const at = { x: x / scale, y: y / scale - system.y };
      const [clearly, lead] = [CLEARLY * Math.min(scale, 1), LINE_LEAD * Math.min(scale, 1)];
      // By mark: the two ends of one are not two as near.
      const near: { mark: Mark; ink: Shape[]; away: number }[] = [];
      for (const { mark, ink } of inkIn(system)) {
        const away = Math.min(...ink.map((shape) => distanceTo(shape, at) * scale - (shape.outline === "box" ? 0 : lead)));
        const known = near.find((each) => sameMark(each.mark, mark));
        if (known === undefined) near.push({ mark, ink, away });
        else if (away < known.away) Object.assign(known, { ink, away });
      }
      const [first, second] = near
        .filter(({ away }) => away <= reach)
        // Of the brackets of two voices in one place, the first voice's.
        .filter(({ mark, ink }, index, all) => !all.slice(0, index).some((over) => over.mark.kind === mark.kind && isSameInk(over.ink, ink)))
        .sort((a, b) => a.away - b.away);
      return first === undefined || (second !== undefined && second.away - first.away < clearly) ? null : first.mark;
    },
    boundsOf(mark) {
      const now = marks.now(mark);
      if (now === null) return [];
      return systems.flatMap((system) => {
        const own = inkIn(system).filter((each) => sameMark(each.mark, now));
        const staves = [...new Set(own.map(({ staff }) => staff))].sort((a, b) => a - b);
        return staves.map((staff) =>
          boxOf(
            system,
            own.flatMap((each) => (each.staff === staff ? each.ink.flatMap(({ points }) => points) : [])),
          ),
        );
      });
    },
    attribution() {
      const first = systems[0];
      const told = first?.ink();
      if (first === undefined || told === undefined) return undefined;
      if (told.attribution === null) return null;
      const { x, y, width, height } = told.attribution;
      return boxOf(first, [
        { x, y },
        { x: x + width, y: y + height },
      ]);
    },
  };
}
