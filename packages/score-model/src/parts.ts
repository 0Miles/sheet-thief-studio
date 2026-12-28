// The score as a whole and its parts (docs/spec/commands.md, section 7): each command one
// transaction, one undo step.
import * as Y from "yjs";

import { writeScore } from "./build";
import { type Migration, migrateJson, MIGRATIONS } from "./migrations";
import { keysAfter, keysOfARun, newId } from "./order";
import {
  allBars,
  allParts,
  emptyBarContent,
  KIND_DEFAULTS,
  LOCAL,
  MAX_TITLE,
  metaOf,
  metaSchema,
  ordered,
  parsePlain,
  type PartKind,
  partKindOf,
  partSchemas,
  partsOf,
  type PitchedClef,
  restoresOf,
  SCHEMA_VERSION,
  type ScoreJSON,
  type Staff,
  stringCountOf,
  withinPartLimits,
  type YPart,
} from "./schema";
import { isTime, OUT, writeOutMark } from "./takenOut";
import { writable, writeField } from "./values";


/** Standard guitar tuning, from the first string: E4 B3 G3 D3 A2 E2. */
export const STANDARD_GUITAR = [64, 59, 55, 50, 45, 40];

export function createScore(doc: Y.Doc, title: string): void {
  doc.transact(() => {
    metaOf(doc).set("schemaVersion", SCHEMA_VERSION);
    metaOf(doc).set("title", title);
  }, LOCAL);
}

export interface NewPart {
  name: string;
  kind: PartKind;
  tuning?: number[];
  capo?: number;
  /** Defaults to 25 (steel guitar), 0 for drums and pitched parts. */
  program?: number;
  /** Defaults to one staff: tablature, the drum staff, or the treble clef. */
  staves?: Staff[];
}

/**
 * Add a part after the last one, with a place for the content of every bar. Its tuning and staves
 * are written as copies (`writableCopy`); throws, adding nothing, for either nested deeper than
 * `MAX_VALUE_DEPTH` (#102): no part of that shape is one the caller meant.
 */
export function addPart(doc: Y.Doc, { name, kind, tuning, capo = 0, program = KIND_DEFAULTS[kind].program, staves = KIND_DEFAULTS[kind].staves }: NewPart): string {
  const written = writable(tuning ?? (kind === "fretted" ? STANDARD_GUITAR : []), staves);
  if (written === undefined) throw new RangeError("addPart: a tuning or staves nested deeper than a value of the document may be");
  const [writtenTuning, writtenStaves] = written;
  const id = newId();
  doc.transact(() => {
    const parts = allParts(doc);
    const order = ordered(partsOf(doc));
    const part: YPart = new Y.Map();
    part.set("order", keysAfter(parts, order, order.length - 1, 1)[0]);
    part.set("name", name);
    part.set("kind", kind);
    part.set("tuning", writtenTuning);
    part.set("capo", capo);
    part.set("program", program);
    part.set("staves", writtenStaves);
    part.set(OUT, new Y.Map());
    const content = new Y.Map();
    // Those taken out of the score too: they may come back.
    for (const barId of allBars(doc).keys()) content.set(barId, emptyBarContent(staves.length));
    part.set("content", content);
    parts.set(id, part);
  }, LOCAL);
  return id;
}

/**
 * Give the score a title, one command (docs/spec/commands.md, 7.3): 1 to 100 characters; false,
 * and nothing set, for any other length. The same title writes nothing.
 */
export function setTitle(doc: Y.Doc, title: string): boolean {
  if (title.length < 1 || title.length > MAX_TITLE) return false;
  writeField(metaOf(doc), "title", metaSchema.shape.title, title);
  return true;
}

const artistSchema = metaSchema.shape.artist.unwrap();

/**
 * Name who plays the score, one command (docs/spec/commands.md, 7.3): up to 100 characters, an
 * empty name taking it away. False, and nothing set, for a longer one. The same name writes nothing.
 */
export function setArtist(doc: Y.Doc, artist: string): boolean {
  if (artist.length > MAX_TITLE) return false;
  writeField(metaOf(doc), "artist", artistSchema, artist === "" ? undefined : artist);
  return true;
}

/** When a version was last restored, of the restores nobody has undone (`restoresOf`); 0 for none. */
export function lastRestore(doc: Y.Doc): number {
  return Math.max(0, ...[...restoresOf(doc).values()].filter(isTime));
}

/**
 * Restore a version in place (docs/spec/collab.md, 8.5): one command, one transaction of this
 * member's, that makes the score what the version is (title, artist, every bar and part, by its
 * id), writing only what differs (`writeScore`): what the version has not is taken out of the
 * score, not away, and comes back when that is undone. A version of an older schema is brought up
 * to date first (`migrateJson`). Throws, changing nothing, when it cannot be: newer than this code,
 * missing a step, or not a score. Bars or parts others add meanwhile, which this document has not
 * seen, stay beside those of the version.
 */
export function replaceScore(doc: Y.Doc, version: unknown, migrations: readonly Migration[] = MIGRATIONS): void {
  const score = migrateJson(version, migrations);
  doc.transact(() => {
    writeScore(doc, score, keysOfARun);
    restoresOf(doc).set(newId(), Math.max(Date.now(), lastRestore(doc) + 1));
  }, LOCAL);
}

// Parts (docs/spec/commands.md, 7.1 and 7.2) ------------------------------------------------------

/**
 * Why a command on parts did nothing: the score has as many parts as it may (`MAX_PARTS`, or
 * `MAX_NON_PERCUSSION_PARTS` but drums), or the part is the last one, which cannot be deleted.
 */
export type PartRefusal = "tooManyParts" | "lastPart";

/**
 * Whether a part of `kind` may be added (docs/spec/commands.md, 7.1): the parts of the score, in
 * score order, with it, stay within both limits (`withinPartLimits`). A part whose kind cannot be
 * read counts as one that is not drums: never fewer parts than the document holds.
 */
export function canAddPart(doc: Y.Doc, kind: PartKind): boolean {
  const parts = partsOf(doc);
  const kinds = ordered(parts).map((id) => partKindOf(parts.get(id)) ?? "fretted");
  return withinPartLimits([...kinds, kind]);
}

/**
 * Add a part after the last one, as `addPart` does, one command: refused when the score would
 * have more parts than it may (`canAddPart`). Two members adding parts at once can still pass the
 * limits; such a score reads as usual (docs/spec/commands.md, 7.1).
 */
export function addPartWithin(doc: Y.Doc, part: NewPart): string | PartRefusal {
  return canAddPart(doc, part.kind) ? addPart(doc, part) : "tooManyParts";
}

/**
 * Delete a part, one command: it is marked as out (docs/spec/schema.md, section 1), and an undo
 * brings it back with all it holds (docs/spec/commands.md, 7.1). The member is asked first (`barsWithContent`), not here. False
 * when the part is gone; `"lastPart"` for the only part of the score, which is kept.
 */
export function deletePart(doc: Y.Doc, partId: string): boolean | PartRefusal {
  const parts = partsOf(doc);
  const part = parts.get(partId);
  if (part === undefined) return false;
  if (ordered(parts).every((id) => id === partId)) return "lastPart";
  doc.transact(() => writeOutMark(part, newId(), { out: true }), LOCAL);
  return true;
}

/**
 * Move a part right after another (`after`; null puts it first), one command: only its own
 * ordering key changes, a new one from `keysAfter`, so that two members moving parts at once each
 * keep theirs where they put it (docs/spec/schema.md, section 1). False, and nothing changed, when
 * either part is gone or they are the same; true, writing nothing, when it is already there.
 */
export function movePart(doc: Y.Doc, partId: string, after: string | null): boolean {
  const parts = partsOf(doc);
  const part = parts.get(partId);
  const order = ordered(parts);
  if (part === undefined || !order.includes(partId) || after === partId) return false;
  const rest = order.filter((id) => id !== partId);
  const index = after === null ? -1 : rest.indexOf(after);
  if (after !== null && index < 0) return false;
  if (order[index + 1] === partId) return true;
  doc.transact(() => part.set("order", keysAfter(allParts(doc), rest, index, 1)[0]), LOCAL);
  return true;
}

const partNameSchema = partSchemas.fretted.shape.name;

/** Rename a part, one command: 1 to 64 characters, else false and nothing set; false when the part is gone. The same name writes nothing. */
export function setPartName(doc: Y.Doc, partId: string, name: string): boolean {
  const part = partsOf(doc).get(partId);
  if (part === undefined || name.length < 1 || !partNameSchema.safeParse(name).success) return false;
  writeField(part, "name", partNameSchema, name);
  return true;
}

/** A part whose kind reads as one of `kinds`; undefined when it is gone or of another kind. */
function partOfKind(doc: Y.Doc, partId: string, kinds: readonly PartKind[]): YPart | undefined {
  const part = partsOf(doc).get(partId);
  const kind = partKindOf(part);
  return kind !== undefined && kinds.includes(kind) ? part : undefined;
}

const tuningSchema = partSchemas.fretted.shape.tuning;

/**
 * Tune a fretted part, one command (docs/spec/commands.md, 7.2): the whole tuning replaced, from
 * the first string, as many strings as it has. Frets stay, so the notes sound at new pitches.
 * False, and nothing set, for another number of strings or a pitch out of 0 to 127, or for a part
 * that is not fretted, is gone, or whose tuning cannot be read. The same tuning writes nothing.
 */
export function setTuning(doc: Y.Doc, partId: string, tuning: readonly number[]): boolean {
  const part = partOfKind(doc, partId, ["fretted"]);
  const valid = parsePlain(tuningSchema, [...tuning]);
  if (part === undefined || !valid.success || valid.data.length !== stringCountOf(part)) return false;
  writeField(part, "tuning", tuningSchema, valid.data);
  return true;
}

const capoSchema = partSchemas.fretted.shape.capo;

/** Put the capo of a fretted part on a fret, 0 (none) to 24, one command; false, and nothing set, otherwise or for any other part. The same fret writes nothing. */
export function setCapo(doc: Y.Doc, partId: string, capo: number): boolean {
  const part = partOfKind(doc, partId, ["fretted"]);
  if (part === undefined || !capoSchema.safeParse(capo).success) return false;
  writeField(part, "capo", capoSchema, capo);
  return true;
}

const programSchema = partSchemas.fretted.shape.program;

/**
 * Give a part the General MIDI program, 0 to 127, it is played with, one command; false, and
 * nothing set, otherwise or for drums, which play on the percussion channel. The same program
 * writes nothing.
 */
export function setProgram(doc: Y.Doc, partId: string, program: number): boolean {
  const part = partOfKind(doc, partId, ["fretted", "pitched"]);
  if (part === undefined || !programSchema.safeParse(program).success) return false;
  writeField(part, "program", programSchema, program);
  return true;
}

const pitchedStavesSchema = partSchemas.pitched.shape.staves;

/** The clefs a staff of a pitched part can have, in the order the panel offers them. */
export const PITCHED_CLEFS: readonly PitchedClef[] = pitchedStavesSchema.element.shape.clef.options;

/**
 * Give a staff of a pitched part (0 is the first) a clef, one command (docs/spec/commands.md,
 * 7.2): the staves are replaced whole, as many as before. It only changes how the staff is drawn:
 * notes are keyed by pitch. False, and nothing set, for a staff it has not or a clef it cannot
 * have, or for a part that is not pitched: neither a fretted part's tablature nor the drum staff
 * changes. Staves that cannot be read are read as the default (one treble staff) and written over
 * from that. The same clef writes nothing.
 */
export function setClef(doc: Y.Doc, partId: string, staff: number, clef: PitchedClef): boolean {
  const part = partOfKind(doc, partId, ["pitched"]);
  if (part === undefined) return false;
  const read = parsePlain(pitchedStavesSchema, part.get("staves"));
  const staves = read.success ? read.data : KIND_DEFAULTS.pitched.staves;
  if (!Number.isInteger(staff) || staff < 0 || staff >= staves.length) return false;
  const next = parsePlain(
    pitchedStavesSchema,
    staves.map((each, index) => ({ clef: index === staff ? clef : each.clef })),
  );
  if (!next.success) return false;
  writeField(part, "staves", pitchedStavesSchema, next.data);
  return true;
}

/**
 * How many bars of the score a part holds something in: a beat, a rest too, in any voice it has
 * (docs/spec/commands.md, 7.1). What the member is told before deleting it.
 */
export function barsWithContent(score: ScoreJSON, partId: string): number {
  const part = score.parts.find((each) => each.id === partId);
  if (part === undefined) return 0;
  return score.bars.filter((bar) => Object.values(part.content[bar.id] ?? {}).some((beats) => beats.length > 0)).length;
}
