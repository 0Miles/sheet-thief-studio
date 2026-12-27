// Writing music for the tests that draw and play it.
import { type Cursor, cursorAt, docToJson, lengthOf, MAIN_VOICE, type NoteJSON, type NoteValue, positionKey, positionOf, writeBeat } from "@studio/score-model";
import type * as Y from "yjs";

/** The beats stored in the cursor's bar and voice, as reading gives them. */
export function beatsAt(doc: Y.Doc, { partId, barId, voice }: Cursor) {
  return docToJson(doc).parts.find((part) => part.id === partId)?.content[barId]?.[voice] ?? [];
}

/** The cursor on the stored beat with this index, in the bar and voice of another. */
export function onBeat(doc: Y.Doc, cursor: Cursor, index: number): Cursor {
  const beat = beatsAt(doc, cursor)[index];
  if (beat === undefined) throw new Error(`no beat ${index}`);
  return { ...cursor, at: beat.at };
}

/** Write beats one after another in a bar, after those stored there already; the cursor on the last written. */
export function write(doc: Y.Doc, partId: string, barId: string, beats: readonly [NoteValue, Record<string, NoteJSON>][], voice = MAIN_VOICE): Cursor {
  let cursor: Cursor = { ...cursorAt(doc, partId, barId), voice };
  for (const [value, notes] of beats) {
    const last = beatsAt(doc, cursor).at(-1);
    const at = last === undefined ? "0" : positionKey((positionOf(last.at) ?? 0) + lengthOf(last));
    const written = writeBeat(doc, { ...cursor, at }, { value }, notes);
    if (written === null) throw new Error(`no beat can start at ${at}`);
    cursor = written.written;
  }
  return cursor;
}
