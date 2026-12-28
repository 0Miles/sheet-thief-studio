// Writing a score given as plain data into a document: an imported score, a restored version
// (docs/spec/schema.md section 10).
import { generateNKeysBetween } from "fractional-indexing";
import * as Y from "yjs";

import { newId, orderOf } from "./order";
import { isMoved } from "./read";
import { allBars, allParts, type BeatJSON, LOCAL, metaOf, SCHEMA_VERSION, scoreSchema, type YBeat, type YVoice, voiceKeys } from "./schema";
import { isInScore, OUT, writeOutMark } from "./takenOut";

/** A beat as the document holds it: its fields, and its notes in a map of their own. Where it stands is its key in the voice, not a field. Not in a document yet. */
export function beatToY({ notes, ...fields }: Omit<BeatJSON, "at">): YBeat {
  const beat: YBeat = new Y.Map();
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) beat.set(name, value);
  const map = new Y.Map();
  for (const [key, note] of Object.entries(notes)) map.set(key, note);
  beat.set("notes", map);
  return beat;
}

/** Whether what is stored reads the same as a value: whatever the order of its fields, one that is undefined as good as none. */
function isSame(stored: unknown, value: unknown): boolean {
  if (stored === value) return true;
  if (stored instanceof Y.Map) return isSame(stored.toJSON(), value);
  if (typeof stored !== "object" || typeof value !== "object" || stored === null || value === null) return false;
  if (Array.isArray(stored) !== Array.isArray(value)) return false;
  const [has, wants] = [stored, value].map((each) => Object.entries(each).filter(([, field]) => field !== undefined)) as [[string, unknown][], [string, unknown][]];
  const fields = new Map(wants);
  return has.length === wants.length && has.every(([name, field]) => fields.has(name) && isSame(field, fields.get(name)));
}

/** Make a map hold these values (the last of a name) and no others, writing only those that differ. */
function become(map: Y.Map<unknown>, values: Iterable<[name: string, value: unknown]>): void {
  const wanted = new Map([...new Map(values)].filter(([, value]) => value !== undefined));
  for (const name of [...map.keys()]) if (!wanted.has(name)) map.delete(name);
  for (const [name, value] of wanted) if (!isSame(map.get(name), value)) map.set(name, value);
}

/** Take the beats out of a voice, but those at the positions told. One left behind when music was divided (`isMoved`) stays: undoing that writes on it again. */
export function clearVoice(voice: YVoice, but: ReadonlySet<string> = new Set()): void {
  for (const [at, beat] of [...voice]) if (!but.has(at) && !isMoved(beat)) voice.delete(at);
}

/** Put a beat in a voice instead of the one there; on one left behind (`isMoved`), which stays the same. */
export function placeBeat(voice: YVoice, at: string, beat: Omit<BeatJSON, "at">): void {
  const there = voice.get(at);
  if (!isMoved(there)) {
    voice.set(at, beatToY(beat));
    return;
  }
  const { notes, ...fields } = beat;
  const map = there!.get("notes") as Y.Map<unknown>;
  become(there!, [...Object.entries(fields), ["notes", map]]);
  become(map, Object.entries(notes));
}

/** The map in a map, made when there is none. */
function mapIn<T>(map: Y.Map<T>, name: string): Y.Map<unknown> {
  if (!(map.get(name) instanceof Y.Map)) map.set(name, new Y.Map() as T);
  return map.get(name) as Y.Map<unknown>;
}

/** Make the fields of a bar or a part these, but for those that say where it stands, whether it is in the score, and what a part holds. */
function becomeItem(item: Y.Map<unknown>, fields: object): void {
  become(item, [...Object.entries(fields), ["order", item.get("order")], ["content", item.get("content")], [OUT, mapIn(item, OUT)]]);
}

/** Ordering keys: as many as told, between two others, or from nothing (`keysOfARun`). */
type MakeKeys = (count: number, lower: string | null, upper: string | null) => string[];

/**
 * Put these bars or parts in the score, in this order, and take the others out of it. Those that
 * stand in order already keep their keys; the rest get new ones between.
 */
function arrange(all: Y.Map<Y.Map<unknown>>, ids: readonly string[], makeKeys: MakeKeys, step: string): void {
  const wanted = new Set(ids);
  for (const [id, item] of [...all]) {
    if (!(item instanceof Y.Map)) all.delete(id);
    else if (isInScore(item) !== wanted.has(id)) writeOutMark(item, step, { out: !wanted.has(id) });
  }
  let last: string | null = null;
  const keys = ids.map((id) => {
    const key = orderOf(all.get(id));
    if (key === null || (last !== null && key <= last)) return null;
    return (last = key);
  });
  for (let from = 0; from < ids.length; from++) {
    if (keys[from] !== null) continue;
    let to = from;
    while (to < ids.length && keys[to] === null) to++;
    makeKeys(to - from, keys[from - 1] ?? null, keys[to] ?? null).forEach((key, index) => mapIn(all, ids[from + index] as string).set("order", key));
    from = to;
  }
}

/**
 * Make a document the score given (title, artist, bars and parts, by the ids of the score), in one
 * transaction of this member's, writing only what differs from what it holds: what others write
 * at the same moment in what stays the same stays too. A bar or a part the score has not is marked
 * as out (docs/spec/schema.md, section 1); one it has is put back, with new ordering keys from
 * `makeKeys` where it does not stand in order; every bar of every part has all its voices. Throws,
 * writing nothing, when the score does not pass the schema or is of another schema version
 * (migrateJson brings an old one up to date first). What `jsonToDoc` and a restore
 * (`replaceScore`) share.
 */
export function writeScore(doc: Y.Doc, json: unknown, makeKeys: MakeKeys): void {
  const score = scoreSchema.parse(json);
  if (score.schemaVersion !== SCHEMA_VERSION) throw new Error(`jsonToDoc writes schema version ${SCHEMA_VERSION}: migrate version ${score.schemaVersion} first (migrateJson)`);
  const [bars, parts] = [allBars(doc), allParts(doc)];
  const step = newId();
  doc.transact(() => {
    const { schemaVersion, title, artist } = score;
    const meta = metaOf(doc);
    become(meta, [...meta, ...Object.entries({ schemaVersion, title, artist })]);
    arrange(bars, score.bars.map(({ id }) => id), makeKeys, step);
    for (const { id, ...fields } of score.bars) becomeItem(mapIn(bars, id), fields);
    arrange(parts, score.parts.map(({ id }) => id), makeKeys, step);
    for (const { id, content, ...fields } of score.parts) {
      const part = mapIn(parts, id);
      becomeItem(part, fields);
      for (const { id: barId } of score.bars) {
        const voices = mapIn(mapIn(part, "content"), barId);
        const keys = voiceKeys(fields.staves.length);
        become(voices, keys.map((key) => [key, mapIn(voices, key)]));
        for (const key of keys) {
          const voice = mapIn(voices, key) as YVoice;
          const beats = new Map((content[barId]?.[key] ?? []).map(({ at, ...beat }) => [at, beat]));
          clearVoice(voice, new Set(beats.keys()));
          for (const [at, beat] of beats) if (!isSame(voice.get(at), beat)) placeBeat(voice, at, beat);
        }
      }
    }
  }, LOCAL);
}

/**
 * Write a score into a document (`writeScore`): a new document when none is given, an imported
 * score. The ordering keys are made from nothing, in order, without a suffix
 * (docs/spec/schema.md, section 1).
 */
export function jsonToDoc(json: unknown, doc: Y.Doc = new Y.Doc()): Y.Doc {
  writeScore(doc, json, (count, lower, upper) => generateNKeysBetween(lower, upper, count));
  return doc;
}
