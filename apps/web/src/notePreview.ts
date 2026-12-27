// The note under the pointer in input mode (docs/spec/views.md, 2.1): what a click there would
// write, drawn by ScoreCursor.vue. No DOM here.
import type { InputState, PlacedNote } from "@studio/score-editor";
import type { DrumPieceName, PartKind } from "@studio/score-model";
import type { Rect } from "@studio/score-render";

import { overlaps } from "./overlay";

/** The pieces drawn with a cross: the cymbals, the hi-hats and the side stick. */
const CROSSES: ReadonlySet<DrumPieceName> = new Set(["sideStick", "hiHatClosed", "hiHatHalf", "hiHatOpen", "hiHatPedal", "crash", "ride", "china", "splash"]);

/** A note drawn under the pointer. */
export interface NotePreview {
  /** Its head: that of its length, a cross, or on a string the fret (`text`). */
  head: "black" | "half" | "whole" | "cross" | "fret";
  text?: string;
  /** The middle of the head, and the distance between two lines of its staff. */
  x: number;
  y: number;
  space: number;
  /** The ledger lines up or down to it, past the staff. */
  ledgers: number[];
}

/** How far a ledger line reaches past the middle of its note, in staff spaces. */
export const LEDGER_REACH = 1;

const LAST_LINE = 8;

/** The ledger lines a staff position needs: every other one from past the staff up or down to it. */
function ledgerLines(line: number): number[] {
  const lines: number[] = [];
  for (let at = -2; at >= line; at -= 2) lines.push(at);
  for (let at = LAST_LINE + 2; at <= line; at += 2) lines.push(at);
  return lines;
}

/**
 * The note a click would write at a place, its box (`ScoreRenderer.boundsOf`) being `box`, and
 * `placed` what the place does not say of it (`EditorSession.noteOn`); null where none can be, on a
 * line of drums without a piece, and where it would reach into an area no overlay may cover.
 */
export function previewOf(kind: PartKind, line: number, { value }: Pick<InputState, "value">, placed: PlacedNote | null, box: Rect, reserved: readonly Rect[]): NotePreview | null {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const space = box.height;
  let preview: NotePreview;
  if (placed !== null && "fret" in placed) preview = { head: "fret", text: String(placed.fret), x, y, space, ledgers: [] };
  else {
    if (kind === "percussion" && placed === null) return null;
    const plain = value === 1 ? "whole" : value === 2 ? "half" : "black";
    const ledgers = ledgerLines(line).map((at) => y + ((at - line) * space) / 2);
    preview = { head: placed !== null && CROSSES.has(placed.piece) ? "cross" : plain, x, y, space, ledgers };
  }
  const top = Math.min(y - space / 2, ...preview.ledgers);
  const bottom = Math.max(y + space / 2, ...preview.ledgers);
  const reach = { x: x - LEDGER_REACH * space, y: top, width: 2 * LEDGER_REACH * space, height: bottom - top };
  return reserved.some((area) => overlaps(reach, area)) ? null : preview;
}
