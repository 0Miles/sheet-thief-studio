// The start of a score, as a score of its own (docs/spec/library.md, 2.1): what a thumbnail draws.
import type { PartJSON, ScoreJSON } from "./schema";

/**
 * The first `bars` bars of the score's first `parts` parts: a whole, legal score like the one it is
 * taken from, with content for the bars it keeps only. The bars and the beats kept are the same
 * objects, as they were written: what the last bar kept says goes on into the next one (a repeat,
 * a volta, a slur, a hammer-on) goes on into nothing, as it may at the end of any score, and is
 * drawn so.
 */
export function scoreExcerpt(score: ScoreJSON, { bars, parts }: { bars: number; parts: number }): ScoreJSON {
  const kept = score.bars.slice(0, bars);
  const startOf = (part: PartJSON): PartJSON => {
    const content = kept.flatMap(({ id }) => (Object.hasOwn(part.content, id) ? [[id, part.content[id]!] as const] : []));
    // Built from entries, as reading builds it.
    return { ...part, content: Object.fromEntries(content) };
  };
  return { ...score, bars: kept, parts: score.parts.slice(0, parts).map(startOf) };
}
