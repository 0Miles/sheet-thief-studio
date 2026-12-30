// What the overlays drawn over the score share: none of them may cover an area the renderer
// reserves (docs/spec/views.md, section 9). An overlay in the way moves, the reserved area stays.
import { type Cursor, type Flag, type Mark, type PartJSON, type Selection, voiceKey } from "@studio/score-model";
import type { Rect, ScoreRenderer } from "@studio/score-render";

/** The two rectangles share some area; touching edges do not count. */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The same place, or both none. */
export function sameRect(a: Rect | null, b: Rect | null): boolean {
  return a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

/** The least rectangle with both in it. */
export function around(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/**
 * The rectangle moved out of every reserved area it reaches into. Reserved areas lie above a
 * staff, so it goes below them: what reaches lower than an area is cut at the area's bottom
 * edge, anything else is moved under it.
 */
export function clearOf(rect: Rect, reserved: readonly Rect[]): Rect {
  let clear = rect;
  for (const area of reserved) {
    if (!overlaps(clear, area)) continue;
    const below = area.y + area.height;
    const bottom = clear.y + clear.height;
    clear = bottom > below ? { ...clear, y: below, height: bottom - below } : { ...clear, y: below };
  }
  return clear;
}

/**
 * A filled box (a selection) out of the reserved areas, cut only where it is under one: the part
 * of it left and right of an area stays as it is, the part under the area goes as `clearOf` has
 * it. A box over a whole system keeps its height on every bar but the one under the mark. None of
 * the pieces is empty.
 */
export function clearPieces(rect: Rect, reserved: readonly Rect[]): Rect[] {
  const area = reserved.find((each) => overlaps(rect, each));
  if (area === undefined) return [rect];
  const rest = reserved.filter((each) => each !== area);
  const left = Math.max(area.x, rect.x);
  const right = Math.min(area.x + area.width, rect.x + rect.width);
  const pieces: Rect[] = [];
  if (left > rect.x) pieces.push(...clearPieces({ ...rect, width: left - rect.x }, rest));
  pieces.push(...clearPieces(clearOf({ ...rect, x: left, width: right - left }, [area]), rest));
  if (right < rect.x + rect.width) pieces.push(...clearPieces({ ...rect, x: right, width: rect.x + rect.width - right }, rest));
  return pieces;
}

/** The size of the box a beat's text is typed in, and how far below the cursor it opens: an overlay as docs/spec/views.md, section 9, has them. */
export const ENTRY_BOX = { width: 160, height: 28, gap: 4 };

/** From where to where of the page is seen, from left to right. */
export type Span = Pick<Rect, "x" | "width">;

/**
 * Where the box of a beat's text opens: just below the cursor, at its own size, further left where
 * it would reach past what is `seen`, and below every reserved area it would reach into. Moved, never cut as `clearOf` cuts: a box that is shorter
 * than its text cannot be typed in.
 */
export function entryRect(cursor: Rect, reserved: readonly Rect[], seen: Span): Rect {
  const x = Math.max(seen.x, Math.min(cursor.x, seen.x + seen.width - ENTRY_BOX.width));
  let box: Rect = { x, y: cursor.y + cursor.height + ENTRY_BOX.gap, width: ENTRY_BOX.width, height: ENTRY_BOX.height };
  for (const area of reserved) if (overlaps(box, area)) box = { ...box, y: area.y + area.height };
  return box;
}

/** How far the box of the mark selected reaches around its ink: a tie, or a dot, is seen in it. */
const MARK_MARGIN = 2;
/** The width of its stroke, drawn inside it as a flag's box is. */
export const MARK_STROKE = 1;

/** The box round a mark, less half its stroke: a rectangle, but for what a reserved area has of its upper right corner. */
export interface MarkBox extends Rect {
  corner?: Pick<Rect, "width" | "height">;
}

/**
 * Where the mark selected is drawn: a box for each system and staff it is on, always with all of its
 * ink in it. The reserved area is over the end of a system, and no ink is under it: the box has less
 * margin on the side it is on; or it goes round the area, where a bend or an arc goes up beside it.
 */
export function markBoxesOf(renderer: Pick<ScoreRenderer, "boundsOfMark">, mark: Mark, reserved: readonly Rect[]): MarkBox[] {
  return renderer.boundsOfMark(mark).flatMap((ink) => {
    const box = grow(ink, MARK_MARGIN);
    const area = reserved.find((each) => overlaps(box, each));
    const [right, below] = area ? [box.x + box.width - area.x, area.y + area.height - box.y] : [0, 0];
    const under = below <= MARK_MARGIN;
    const beside = !under && right <= MARK_MARGIN;
    const rect = shrink({ x: box.x, y: under ? box.y + below : box.y, width: beside ? box.width - right : box.width, height: under ? box.height - below : box.height }, MARK_STROKE / 2);
    return rect === null ? [] : [under || beside ? rect : { ...rect, corner: { width: right, height: below } }];
  });
}

/** The outline of a box, for its stroke to be drawn on. */
export function outlineOf({ x, y, width, height, corner = { width: 0, height: 0 } }: MarkBox): string {
  const [right, bottom] = [x + width, y + height];
  return `M${x} ${y}H${right - corner.width}V${y + corner.height}H${right}V${bottom}H${x}Z`;
}

/** As much of a part as says where it is drawn: its id and its staves. */
export type DrawnPart = Pick<PartJSON, "id" | "staves">;

/** Bars of a part selected on all its staves, whichever staff was pointed at: what is done to a part's bars is drawn so. */
export function barsOfPart({ id, staves }: DrawnPart, anchorBarId: string, focusBarId: string): Selection {
  return { kind: "bars", anchorPartId: id, anchorVoice: voiceKey(0, 0), anchorBarId, focusPartId: id, focusVoice: voiceKey(staves.length - 1, 0), focusBarId };
}

/** A flag as drawn (docs/spec/flags.md, section 4): a box on a bar, or a mark on a note. */
export interface FlagMark {
  kind: Flag["kind"];
  shape: "box" | "note";
  rect: Rect;
}

/** The width of a box's stroke: it is drawn inside the box, which is shrunk by half of it. */
export const FLAG_STROKE = 2;
/** How far a note's mark reaches around its head. */
const NOTE_MARGIN = 2;

/** The rectangle made smaller by `by` on every side; null when nothing is left of it. */
function shrink(rect: Rect, by: number): Rect | null {
  const width = rect.width - 2 * by;
  const height = rect.height - 2 * by;
  return width > 0 && height > 0 ? { x: rect.x + by, y: rect.y + by, width, height } : null;
}

/** The rectangle made larger by `by` on every side. */
function grow(rect: Rect, by: number): Rect {
  return { x: rect.x - by, y: rect.y - by, width: rect.width + 2 * by, height: rect.height + 2 * by };
}

/**
 * Where the flags of the parts shown are drawn, each out of the reserved areas: a note's flag
 * (a dangling tie or link) is a mark around its head; one of a bar (overfull, invalid content
 * in a bar) a box on the bar of its part, or of every part shown when it is the bar's
 * own. Invalid content that has no bar is only counted, in the toolbar.
 */
export function flagMarksOf(
  renderer: Pick<ScoreRenderer, "boundsOfSelection" | "noteHeadsOf">,
  flags: readonly Flag[],
  parts: readonly DrawnPart[],
  reserved: readonly Rect[],
): FlagMark[] {
  return flags.flatMap((flag): FlagMark[] => {
    const { kind, barId } = flag;
    if (barId === undefined) return [];
    if (kind === "danglingTie" || kind === "danglingLink") {
      if (!parts.some((part) => part.id === flag.partId)) return [];
      // The heads of every note of the beat: the line the cursor is given does not matter.
      const head = renderer.noteHeadsOf({ partId: flag.partId, barId, voice: flag.voice, at: flag.at, line: 1 }).find((each) => each.key === flag.noteKey);
      if (head === undefined) return [];
      return [{ kind, shape: "note", rect: clearOf(grow(head.rect, NOTE_MARGIN), reserved) }];
    }
    const flagged = flag.partId === undefined ? parts : parts.filter((part) => part.id === flag.partId);
    return flagged.flatMap((part) =>
      renderer.boundsOfSelection(barsOfPart(part, barId, barId)).flatMap((box) => {
        const rect = shrink(clearOf(box, reserved), FLAG_STROKE / 2);
        return rect === null ? [] : [{ kind, shape: "box" as const, rect }];
      }),
    );
  });
}

/** The width of the dashed stroke of a structural box, drawn inside it as a flag's box is. */
export const STRUCTURE_STROKE = FLAG_STROKE;

/**
 * The first and last bar a structural box is drawn over, to show that what is done there changes
 * every part (docs/spec/commands.md, sections 1 and 6): a bar range's always; while the member is
 * in the bar's section of the properties panel, a beat range's bars, else the cursor's. Null when
 * none is drawn.
 */
export function structuralEnds(selection: Selection | null, cursor: Cursor | null, inBarSection: boolean): [anchor: string, focus: string] | null {
  if (selection !== null && (selection.kind === "bars" || inBarSection)) return [selection.anchorBarId, selection.focusBarId];
  if (!inBarSection) return null;
  return cursor === null ? null : [cursor.barId, cursor.barId];
}

/** Where the structural boxes are drawn, over every part shown and out of the reserved areas, shrunk by half their stroke. */
export function structureBoxesOf(renderer: Pick<ScoreRenderer, "boundsOfBars">, ends: [string, string] | null, reserved: readonly Rect[]): Rect[] {
  if (ends === null) return [];
  return renderer.boundsOfBars(...ends).flatMap((box) => {
    const rect = shrink(clearOf(box, reserved), STRUCTURE_STROKE / 2);
    return rect === null ? [] : [rect];
  });
}
