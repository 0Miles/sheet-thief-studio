// From schema 1 to schema 2 (docs/adr/0007): the beats of a voice, a list, become beats keyed by
// where they start. What schema 1 was is written down here once more, not taken from the schema
// of today: that one goes on changing, and the scores of schema 1 do not.
import * as Y from "yjs";
import { z } from "zod";

import { ownEntries } from "./depth";
import type { Migration } from "./migrations";
import { lengthOf, positionKey } from "./positions";
import { parsePlain, parsePlainFields } from "./schema";

const text = (min: number, max: number) => z.string().refine((value) => value.length >= min && value.length <= max);

const durationFields = {
  value: z.literal([1, 2, 4, 8, 16, 32, 64]),
  dots: z.literal([0, 1, 2]),
  tuplet: z
    .object({ actual: z.int().min(2).max(12), normal: z.int().min(1).max(12) })
    .refine((tuplet) => tuplet.actual !== tuplet.normal)
    .optional(),
};

/** How long a beat of schema 1 lasts. */
const durationV1 = z.object(durationFields);

/** The fields of a beat of schema 1 but its notes. */
const beatV1 = z.object({
  id: z.string(),
  ...durationFields,
  stroke: z.enum(["down", "up"]).optional(),
  slap: z.literal(true).optional(),
  pop: z.literal(true).optional(),
  dynamic: z.enum(["pp", "p", "mp", "mf", "f", "ff"]).optional(),
  text: text(1, 64).optional(),
  lyric: text(0, 32).optional(),
});

/** The fields only one kind of part had. */
const KIND_OF_FIELD = { stroke: "fretted", slap: "fretted", pop: "fretted", lyric: "pitched" } as const;

/** What means something in schema 2 and did not in schema 1, or the other way round: not taken over, should a beat or a note hold it. */
const NOT_OF_BOTH = { beat: ["id", "at", "fermata", "hairpin", "slur", "grace"], note: ["tenuto", "marcato"] } as const;

/**
 * How long a beat of a part of `kind` lasted for a reader of schema 1, in units; undefined for one
 * it left out. On a part whose kind it could not read, only the kind of its fields is not looked at.
 */
function lengthInV1(kind: unknown, beat: Y.Map<unknown>): number | undefined {
  if (!(beat.get("notes") instanceof Y.Map)) return undefined;
  const fields = Object.fromEntries([...beat.entries()].filter(([name]) => name !== "notes"));
  // Reading kept slap and dropped pop when a beat had both.
  if (fields.slap === true && fields.pop === true) delete fields.pop;
  const read = parsePlainFields(beatV1, fields);
  if (!read.success) return undefined;
  const known = kind === "fretted" || kind === "percussion" || kind === "pitched";
  const fits = Object.entries(KIND_OF_FIELD).every(([field, only]) => !known || kind === only || read.data[field as keyof typeof KIND_OF_FIELD] === undefined);
  return fits ? lengthOf(read.data) : undefined;
}

/** A value of the document to put elsewhere in it: what is in a document cannot be moved in it. */
function copyOf(value: unknown): unknown {
  return value instanceof Y.AbstractType ? value.clone() : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !ArrayBuffer.isView(value) && !(value instanceof Y.AbstractType);
}

function without(value: unknown, names: readonly string[]): unknown {
  return isRecord(value) ? Object.fromEntries(ownEntries(value).filter(([name]) => !names.includes(name))) : value;
}

/** A copy of a beat, its notes among it, those reading left out too: a change of the tuning can bring them back. */
function moved(beat: Y.Map<unknown>): Y.Map<unknown> {
  const copy = new Y.Map<unknown>();
  beat.forEach((value, name) => {
    if ((NOT_OF_BOTH.beat as readonly string[]).includes(name)) return;
    if (name === "notes") copy.set(name, new Y.Map([...(value as Y.Map<unknown>).entries()].map(([key, note]) => [key, copyOf(without(note, NOT_OF_BOTH.note))])));
    else copy.set(name, copyOf(value));
  });
  return copy;
}

/**
 * The beats of a list by position: each where those before it end. One reading left out took no
 * time, as nothing drew or played it, and is not taken over: it would share a place with the next.
 */
export function keyed(kind: unknown, beats: Y.Array<unknown>): Y.Map<unknown> {
  const voice = new Y.Map<unknown>();
  let at = 0;
  beats.forEach((beat) => {
    const length = beat instanceof Y.Map ? lengthInV1(kind, beat) : undefined;
    if (length === undefined) return;
    voice.set(positionKey(at), moved(beat as Y.Map<unknown>));
    at += length;
  });
  return voice;
}

/** The values of a record changed one by one, whatever its keys (one named __proto__ too). */
function mapped(record: unknown, change: (value: unknown) => unknown): unknown {
  return isRecord(record) ? Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value)])) : record;
}

/** The beats of a version's voice, each with where it starts in place of its id. What is not a beat is left for the schema to refuse. */
function placed(beats: unknown): unknown {
  if (!Array.isArray(beats)) return beats;
  let at = 0;
  return beats.map((beat: unknown) => {
    const duration = parsePlain(durationV1, beat);
    if (!isRecord(beat) || !duration.success) return beat;
    const start = positionKey(at);
    at += lengthOf(duration.data);
    return { ...(without(beat, NOT_OF_BOTH.beat) as object), at: start, notes: mapped(beat.notes, (note) => without(note, NOT_OF_BOTH.note)) };
  });
}

/** Beats by position instead of in a list: every rest stays, and a beat past the end of its bar stays past it. */
export const listsToPositions: Migration = {
  from: 1,
  to: 2,
  doc(doc) {
    doc.getMap("parts").forEach((part) => {
      const content = part instanceof Y.Map ? part.get("content") : undefined;
      if (!(content instanceof Y.Map)) return;
      const kind: unknown = (part as Y.Map<unknown>).get("kind");
      content.forEach((voices: unknown) => {
        if (!(voices instanceof Y.Map)) return;
        for (const [key, beats] of [...voices.entries()] as [string, unknown][]) {
          if (beats instanceof Y.Array) voices.set(key, keyed(kind, beats));
          // A map was no voice in schema 1, and is one in schema 2: what reading left out does not come back as music.
          else if (beats instanceof Y.Map) voices.set(key, new Y.Map());
        }
      });
    });
  },
  json(json) {
    if (!isRecord(json) || !Array.isArray(json.parts)) return json;
    return { ...json, parts: json.parts.map((part: unknown) => (isRecord(part) ? { ...part, content: mapped(part.content, (voices) => mapped(voices, placed)) } : part)) };
  },
};
