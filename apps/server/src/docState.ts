// The stored state of a score (`scores.doc_state`) decoded: for the document its members open
// (collab.ts), and for reading what it holds without opening it (previews.ts).
import { docToJson, dropTooDeep, isNewerSchema, migrateDoc, type Migration, type ScoreJSON, updateWithinDepth } from "@studio/score-model";
import * as Y from "yjs";

/**
 * A score's stored state as the members are sent it (#102): as stored, unless it holds values
 * nested deeper than a value may be (`MAX_VALUE_DEPTH`), written before there was a limit. Those
 * are taken out first (`dropTooDeep`), on a copy, so that no member is sent a value its browser
 * may not decode. Throws when the server cannot decode the state either.
 */
export function withinDepth(docState: Uint8Array): { state: Uint8Array; taken: string[] } {
  if (updateWithinDepth(docState)) return { state: docState, taken: [] };
  const copy = new Y.Doc();
  try {
    Y.applyUpdate(copy, docState);
    const taken = dropTooDeep(copy);
    const state = Y.encodeStateAsUpdate(copy);
    if (!updateWithinDepth(state)) throw new Error("values nested too deep are left once taken out");
    return { state, taken };
  } finally {
    copy.destroy();
  }
}

/**
 * The score a stored state holds, brought to the current schema as a load brings it
 * (docs/spec/schema.md, sections 9 and 10), on a copy: nothing is stored. Throws when this server
 * cannot read it for sure: one it cannot decode, of a newer schema, missing a migration step or
 * failing one.
 */
export function readDocState(docState: Uint8Array, migrations?: readonly Migration[]): ScoreJSON {
  const copy = new Y.Doc();
  try {
    Y.applyUpdate(copy, withinDepth(docState).state);
    if (isNewerSchema(copy)) throw new Error("a score of a newer schema than this server");
    migrateDoc(copy, migrations);
    return docToJson(copy);
  } finally {
    copy.destroy();
  }
}
