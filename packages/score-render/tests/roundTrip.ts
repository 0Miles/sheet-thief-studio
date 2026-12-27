// Importing and exporting scores in the tests, and what they compare them by.
import { type BeatJSON, defaultSpelling, keySigsOf, type PartJSON, type ScoreJSON } from "@studio/score-model";

import { exportGp7, type ImportReportItem, type ImportResult, importScore } from "../src/index";

/** A score as the tests compare scores: ids are an import's own, so bars and parts are numbered. */
export function withoutIds(score: ScoreJSON): unknown {
  const barNames = new Map(score.bars.map((bar, index) => [bar.id, `bar ${index + 1}`]));
  return {
    ...score,
    bars: score.bars.map(({ id, ...bar }) => ({ ...bar, id: barNames.get(id) })),
    parts: score.parts.map((part, index) => ({
      ...part,
      id: `part ${index + 1}`,
      content: Object.fromEntries(Object.entries(part.content).map(([barId, voices]) => [barNames.get(barId), voices])),
    })),
  };
}

/**
 * A score with every pitched note spelled: a note with no spelling of its own as the key in force
 * spells it. Guitar Pro 7 writes the accidental of every note, so a note that had none comes back
 * with the one it was drawn with (docs/spec/import-export.md, section 4).
 */
export function spelled(score: ScoreJSON): ScoreJSON {
  const keys = new Map(keySigsOf(score.bars).map((key, index) => [score.bars[index]!.id, key]));
  const spellNotes = (notes: BeatJSON["notes"], barId: string): BeatJSON["notes"] =>
    Object.fromEntries(Object.entries(notes).map(([key, note]) => [key, { ...note, spell: note.spell ?? defaultSpelling(Number(key.slice(1)), keys.get(barId)!) }]));
  const spell = (beat: BeatJSON, barId: string): BeatJSON => ({
    ...beat,
    notes: spellNotes(beat.notes, barId),
    ...(beat.grace && { grace: { ...beat.grace, notes: spellNotes(beat.grace.notes, barId) } }),
  });
  return {
    ...score,
    parts: score.parts.map((part): PartJSON => {
      if (part.kind !== "pitched") return part;
      const content = Object.fromEntries(Object.entries(part.content).map(([barId, voices]) => [barId, Object.fromEntries(Object.entries(voices).map(([voice, beats]) => [voice, beats.map((beat) => spell(beat, barId))]))]));
      return { ...part, content };
    }),
  };
}

export function imported(result: ImportResult): { score: ScoreJSON; report: ImportReportItem[] } {
  if (!result.ok) throw new Error(`the import failed: ${result.failure}`);
  return result;
}

/** Export a score as Guitar Pro 7 and import it again. */
export function again(score: ScoreJSON): { score: ScoreJSON; report: ImportReportItem[] } {
  return imported(importScore(exportGp7(score), "again.gp"));
}
