// The start of each score, for its thumbnail (docs/spec/library.md, 2.1; docs/spec/routes.md, 3.3):
// written beside the document with every store (collab.ts), and worked out from the stored state
// the first time it is asked for when no store has written it yet.
import { PREVIEW_BARS, PREVIEW_BYTES, PREVIEW_PARTS, scorePreview } from "@studio/contracts";
import { jsonBytes, type Migration, SCHEMA_VERSION, scoreExcerpt, type ScoreJSON, scoreSchema } from "@studio/score-model";
import type { FastifyInstance } from "fastify";
import { literal, Op } from "sequelize";

import { Score } from "./db/models";
import { readDocState } from "./docState";
import { notFound } from "./http";
import { membership } from "./scores";

/**
 * The value with every string in it, keys too, as jsonb takes it: Postgres refuses the character
 * U+0000 and half of a character that takes two code units, which a member's text may hold. Each
 * becomes U+FFFD, as long as what it stands for.
 */
function storable(value: unknown): unknown {
  if (typeof value === "string") return value.replaceAll("\0", "\uFFFD").replace(/\p{Surrogate}/gu, "\uFFFD");
  if (Array.isArray(value)) return value.map(storable);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [storable(key), storable(item)]));
}

/**
 * What `scores.preview` holds of a score: its first bars and parts, as many of these bars as fit
 * in `PREVIEW_BYTES`. None when the first alone does not: there is nothing to draw then, and the
 * card keeps its icon. Counted up from none, so that no more than one bar too many is measured.
 */
export function previewOf(score: ScoreJSON): ScoreJSON {
  const start = storable(scoreExcerpt(score, { bars: PREVIEW_BARS, parts: PREVIEW_PARTS })) as ScoreJSON;
  let kept = scoreExcerpt(start, { bars: 0, parts: PREVIEW_PARTS });
  for (let bars = 1; bars <= start.bars.length; bars += 1) {
    const longer = scoreExcerpt(start, { bars, parts: PREVIEW_PARTS });
    if (jsonBytes(longer) > PREVIEW_BYTES) break;
    kept = longer;
  }
  return kept;
}

/** What a row holds, when it is a start of the current schema; null for none, one of another schema, or a damaged one. */
function currentPreview(stored: ScoreJSON | null): ScoreJSON | null {
  if (stored?.schemaVersion !== SCHEMA_VERSION) return null;
  const read = scoreSchema.safeParse(stored);
  return read.success ? read.data : null;
}

export function registerPreviews(app: FastifyInstance, { migrations }: { migrations?: readonly Migration[] | undefined }): void {
  app.get<{ Params: { id: string } }>("/api/scores/:id/preview", async (request, reply) => {
    const member = await membership(request.params.id, request.account!.id, ["id", "preview"]);
    if (member === null) return notFound(reply);
    const scoreId = member.score.id;
    const stored = currentPreview(member.score.preview);
    if (stored !== null) return scorePreview.parse({ score: stored });

    // Only now the document's state, the largest column.
    const row = await Score.findOne({ where: { id: scoreId, deletedAt: null }, attributes: ["docState"] });
    if (row === null) return notFound(reply);
    let preview: ScoreJSON;
    try {
      preview = scoreSchema.parse(previewOf(readDocState(row.docState, migrations)));
    } catch (error) {
      request.log.error({ scoreId, error }, "a score this server cannot read: no preview of it");
      return scorePreview.parse({ score: null });
    }
    // Kept for the next who asks: no change of the score (`updated_at` stays). Only where there is
    // still none of this schema: a store made meanwhile wrote a newer one.
    const missing = { [Op.or]: [{ preview: null }, literal(`(preview->>'schemaVersion')::numeric < ${SCHEMA_VERSION}`)] };
    await Score.update({ preview }, { where: { id: scoreId, ...missing }, silent: true });
    return scorePreview.parse({ score: preview });
  });
}
