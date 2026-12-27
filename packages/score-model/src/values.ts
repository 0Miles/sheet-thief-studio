// How the commands write the values of the document: always a copy of their own, never deeper than
// a value may be (#102, #103). The model's own.
import * as Y from "yjs";
import type { z } from "zod";

import { ownFields, writableCopy } from "./depth";
import { LOCAL, type NoteJSON, parsePlain } from "./schema";

/**
 * The values a command writes, each as a copy (`writableCopy`), null and undefined as they are
 * (nothing there, or a field taken away); none at all when one of them nests deeper than
 * `MAX_VALUE_DEPTH` or holds a shared type: the command then writes nothing (#102).
 */
export function writable<T extends readonly unknown[]>(...values: T): T | undefined {
  return writableAll(values) as T | undefined;
}

/** `writable` for a list of values of one type, as many as a command writes (no spread). */
export function writableAll<T>(values: readonly T[]): T[] | undefined {
  const copies: T[] = [];
  for (const value of values) {
    const copy = value === null || value === undefined ? value : (writableCopy(value) as T | undefined);
    if (copy === undefined && value !== undefined) return undefined;
    copies.push(copy as T);
  }
  return copies;
}

/**
 * A note as the commands that rewrite it see it: its own fields (`ownFields`), so that every
 * member decides and writes alike (#103); none for nothing stored.
 */
export function ownNote(value: unknown): NoteJSON | undefined {
  return value === undefined ? undefined : (ownFields(value) as NoteJSON);
}

/** A note a command changes: set to `next` at `key` of the notes of a beat, or removed (null). */
export interface NoteChange {
  map: Y.Map<NoteJSON>;
  key: string;
  next: NoteJSON | null;
}

/**
 * Make note changes, in order, one transaction: each note written as a copy (`writable`), every
 * one or none (#102). `then` follows from them, in the same transaction. False, nothing written,
 * when one cannot be.
 */
export function writeNoteChanges(doc: Y.Doc, changes: readonly NoteChange[], then?: () => void): boolean {
  const copies = writableAll(changes.map(({ next }) => next));
  if (copies === undefined) return false;
  if (changes.length === 0) return true;
  doc.transact(() => {
    changes.forEach(({ map, key }, index) => {
      const next = copies[index] ?? null;
      if (next === null) map.delete(key);
      else map.set(key, next);
    });
    then?.();
  }, LOCAL);
  return true;
}

/** Whether a stored value reads as `value` (docs/spec/schema.md, section 11): one that cannot be read never does. */
export function storedAs<Schema extends z.ZodType>(schema: Schema, stored: unknown, value: z.output<Schema>): boolean {
  const read = parsePlain(schema, stored);
  return read.success && JSON.stringify(read.data) === JSON.stringify(value);
}

/** A copy of a value of the document, down to the plain objects in a list (the staves of a part). */
function copyOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyOf);
  return typeof value === "object" && value !== null ? { ...value } : value;
}

/**
 * Write a field of a bar, a part or the meta, or take it away (undefined), one command: none when
 * it already reads so. The value is copied, so that no two of them share it.
 */
export function writeField<Schema extends z.ZodType>(map: Y.Map<unknown>, name: string, schema: Schema, value: z.output<Schema> | undefined): void {
  if (value === undefined ? !map.has(name) : storedAs(schema, map.get(name), value)) return;
  (map.doc as Y.Doc).transact(() => {
    if (value === undefined) map.delete(name);
    // Every value of a bar or a part is a number, a string, a list or an object of plain fields, or a list of such objects.
    else map.set(name, copyOf(value));
  }, LOCAL);
}

/** A note as stored without some of its fields. */
export function withoutFields(stored: NoteJSON, fields: readonly (keyof NoteJSON)[]): NoteJSON {
  const note = { ...stored };
  for (const field of fields) delete note[field];
  return note;
}

/** The value after `current` in `values`, the first after none, and none after the last. */
export function nextOf<T>(values: readonly T[], current: T | undefined): T | undefined {
  return current === undefined ? values[0] : values[values.indexOf(current) + 1];
}
