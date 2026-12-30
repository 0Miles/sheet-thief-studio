// The picture of a chord diagram (docs/spec/schema.md, 6.1) and the one being drawn by hand in the
// chord dialog: where its lines are, what a finger lies over, what each press changes, and how it
// is said in words. The strings are the highest first, as they are stored; a picture has the lowest
// at the left.
import { type ChordDiagramJSON, type ChordSymbolJSON, DIAGRAM_FRETS, MAX_FRET } from "@studio/score-model";

import { strings } from "./strings";

/** The measures of a diagram, in the units of its `viewBox`; the dialog lays its buttons over the same ones. */
export const PICTURE = {
  /** From string to string, and from fret to fret. */
  string: 10,
  fret: 12,
  /** Over the nut, for the "x" and "o". */
  head: 11,
  /** At each side of the neck: at the left for the number of the first fret, at the right so that the neck is in the middle. */
  gutter: 15,
  /** Under the last fret, for the width of its line. */
  foot: 1,
} as const;

export const pictureWidth = (stringCount: number): number => 2 * PICTURE.gutter + (stringCount - 1) * PICTURE.string;
export const PICTURE_HEIGHT = PICTURE.head + DIAGRAM_FRETS * PICTURE.fret + PICTURE.foot;

/** The strings a finger lies over, by their places in `frets`: both hold the fret it is on. */
export interface Barre {
  fret: number;
  from: number;
  to: number;
}

/**
 * What a finger can lie over at a fret: the most strings in a row that hold it, those held higher up
 * among them. One held lower or open would not sound under the finger: in C9 (x32333) it lies over
 * three strings, not over the fifth. Undefined with fewer than two to hold.
 */
export function barreAt(frets: readonly number[], fret: number): Barre | undefined {
  let best: Barre | undefined;
  let holding = 0;
  let from = -1;
  let most = 1;
  for (const [index, held] of frets.entries()) {
    if (held === fret) {
      if (holding === 0) from = index;
      holding += 1;
      if (holding > most) {
        most = holding;
        best = { fret, from, to: index };
      }
    } else if (held >= 0 && held < fret) {
      holding = 0;
    }
  }
  return best;
}

/** Every fret a finger can lie over, the lowest first. */
export function barresOf(frets: readonly number[]): Barre[] {
  const held = [...new Set(frets.filter((fret) => fret > 0))].sort((a, b) => a - b);
  return held.flatMap((fret) => barreAt(frets, fret) ?? []);
}

/** A diagram in words, from the lowest string as players say it: "不彈、3、2、空弦、1、空弦". */
export function diagramInWords({ frets, barres = [] }: ChordDiagramJSON): string {
  const text = strings.chordDiagram;
  const each = [...frets].reverse().map((fret) => (fret < 0 ? text.muted : fret === 0 ? text.open : String(fret)));
  return text.label(each, barres);
}

// Drawn by hand -----------------------------------------------------------------------------------

/** What the chord dialog edits: the chord there, undefined for a new one, and the tuning its diagrams are for (`chordTuning`). */
export interface ChordEditing {
  chord: ChordSymbolJSON | undefined;
  tuning: readonly number[];
}

/** A diagram while it is drawn: with no string played yet it is none (`chordDiagram`). Every fret held is one of those shown. */
export interface DiagramDraft {
  frets: number[];
  firstFret: number;
  /** Also those the frets do not hold now, which come back with them. */
  barres: number[];
}

/** The highest first fret that shows only frets there are. */
export const LAST_FIRST_FRET = MAX_FRET - DIAGRAM_FRETS + 1;

export const blankDraft = (stringCount: number): DiagramDraft => ({ frets: Array.from({ length: stringCount }, () => -1), firstFret: 1, barres: [] });
export const draftOf = ({ frets, firstFret, barres = [] }: ChordDiagramJSON): DiagramDraft => ({ frets: [...frets], firstFret: Math.min(firstFret, LAST_FIRST_FRET), barres: [...barres] });
export const isBlank = ({ frets }: DiagramDraft): boolean => frets.every((fret) => fret < 0);

const withFret = (draft: DiagramDraft, string: number, fret: number): DiagramDraft => ({ ...draft, frets: draft.frets.map((each, index) => (index === string ? fret : each)) });

/** A press on a fret holds the string there; on the one it is held at, lets it ring open. */
export function pressedFret(draft: DiagramDraft, string: number, fret: number): DiagramDraft {
  return withFret(draft, string, draft.frets[string] === fret ? 0 : fret);
}

/** A press over the nut: open, then not played. */
export function pressedHead(draft: DiagramDraft, string: number): DiagramDraft {
  return withFret(draft, string, draft.frets[string] === 0 ? -1 : 0);
}

/** A finger laid over a fret, or lifted from it. */
export function pressedBarre(draft: DiagramDraft, fret: number): DiagramDraft {
  return { ...draft, barres: draft.barres.includes(fret) ? draft.barres.filter((barre) => barre !== fret) : [...draft.barres, fret] };
}

/** The diagram from another first fret: what is held keeps its place in the picture, as a hand that slides along the neck. */
export function movedTo(draft: DiagramDraft, firstFret: number): DiagramDraft {
  const by = firstFret - draft.firstFret;
  return { frets: draft.frets.map((fret) => (fret > 0 ? fret + by : fret)), firstFret, barres: draft.barres.map((barre) => barre + by) };
}
