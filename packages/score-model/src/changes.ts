// What a transaction changed, coarsely: enough to decide how much of the score to draw again.
import type * as Y from "yjs";

import { allBars, allParts, barsOf, metaOf, partsOf } from "./schema";

/**
 * The bars whose content changed (in any part), or "structure" when something else did: the
 * bars themselves, the parts, the title, or which bars a part has content for.
 */
export type ScoreChange = { kind: "content"; barIds: Set<string> } | { kind: "structure" };

/**
 * Call `listener` after every transaction that changed the score, whoever made it. Returns the
 * function that stops it.
 */
export function observeScore(doc: Y.Doc, listener: (change: ScoreChange, transaction: Y.Transaction) => void): () => void {
  let structure = false;
  let barIds = new Set<string>();
  const onStructure = (): void => {
    structure = true;
  };
  const onParts = (events: Y.YEvent<Y.Map<unknown>>[]): void => {
    for (const event of events) {
      // Inside a part: ["<part>", "content", "<bar>", "<voice>", "<position>", …]. A change at
      // ["<part>", "content"] adds or removes the content of a bar: not a change inside one. What is
      // written in a bar or a part taken out of the score changes nothing in it.
      const [partId, field, barId] = event.path;
      if (field !== "content" || typeof barId !== "string") structure = true;
      else if (partsOf(doc).has(partId as string) && barsOf(doc).has(barId)) barIds.add(barId);
    }
  };
  const afterTransaction = (transaction: Y.Transaction): void => {
    if (!structure && barIds.size === 0) return;
    const change: ScoreChange = structure ? { kind: "structure" } : { kind: "content", barIds };
    structure = false;
    barIds = new Set();
    listener(change, transaction);
  };
  const bars = allBars(doc);
  const parts = allParts(doc);
  const meta = metaOf(doc);
  bars.observeDeep(onStructure);
  meta.observeDeep(onStructure);
  parts.observeDeep(onParts);
  doc.on("afterTransaction", afterTransaction);
  return () => {
    bars.unobserveDeep(onStructure);
    meta.unobserveDeep(onStructure);
    parts.unobserveDeep(onParts);
    doc.off("afterTransaction", afterTransaction);
  };
}
