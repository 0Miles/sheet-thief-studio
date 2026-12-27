// The bars of a score, shared by every part: inserting and deleting them, and what is written on
// them (docs/spec/commands.md, section 6). Each command is one transaction, one undo step.
import * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { startOfScore } from "./navigation";
import { boundsAfter, keysOfARun, newId } from "./order";
import {
  barSchema,
  barsOf,
  contentMapOf,
  contentOf,
  emptyBarContent,
  type KeySignature,
  keySigSchema,
  LOCAL,
  MAX_BARS,
  ordered,
  parsePlain,
  partKindOf,
  partsOf,
  staffCountOf,
  type TimeSignature,
  timeSigSchema,
  type YBar,
  type YBeat,
  voiceKeys,
} from "./schema";
import { selectedBarIds } from "./selection";
import { looseningTiesOver } from "./ties";
import { keyed } from "./toPositions";
import { storedAs, writable, writeField } from "./values";
import { timeSigOf } from "./voices";

export interface NewBars {
  /** The bar the new ones follow; null puts them first. */
  after: string | null;
  count: number;
  /** Defaults to the time signature of the bar they follow (or precede), else 4/4. */
  timeSig?: TimeSignature;
}

/**
 * Insert empty bars for every part; returns their ids in order. They take the time signature
 * given, else the one of the bar they follow, else (first) of the bar they precede, and nothing
 * else of it (docs/spec/commands.md, section 6). Put first, they take the pickup away from the bar
 * that was first. None, and nothing changes, when `after` is gone, the score would have more
 * than `MAX_BARS` bars, or the time signature given nests deeper than `MAX_VALUE_DEPTH` (#102).
 */
export function insertBars(doc: Y.Doc, { after, count, timeSig }: NewBars): string[] {
  const bars = barsOf(doc);
  const order = ordered(bars);
  const index = after === null ? -1 : order.indexOf(after);
  const given = writable(timeSig);
  if (given === undefined) return [];
  if ((after !== null && index < 0) || count < 1 || order.length + count > MAX_BARS) return [];
  const ids = Array.from({ length: count }, newId);
  const insert = (): void => {
    const before = index < 0 ? undefined : bars.get(order[index] as string);
    const nextId = order[index + 1];
    const next = nextId === undefined ? undefined : bars.get(nextId);
    // A run of their own: bars two members insert at one place at once each stay together (#58, after #56's review).
    const keys = keysOfARun(count, ...boundsAfter(bars, order, index));
    const signature = given[0] ?? timeSigOf(before ?? next);
    ids.forEach((id, i) => {
      const bar: YBar = new Y.Map();
      bar.set("order", keys[i]);
      bar.set("timeSig", { ...signature });
      bars.set(id, bar);
      // The member who makes a bar makes its place in every part, in the same transaction.
      for (const part of partsOf(doc).values()) contentOf(part).set(id, emptyBarContent(staffCountOf(part)));
    });
    // Only the first bar can be a pickup (docs/spec/schema.md, section 3).
    if (before === undefined && next?.has("anacrusis")) next.delete("anacrusis");
  };
  // What went on from the bar they follow starts anew after them; put first, they may end a pickup bar, which lasts longer then.
  const beside = order[Math.max(index, 0)];
  doc.transact(() => looseningTiesOver(doc, beside === undefined ? [] : [beside], insert), LOCAL);
  return ids;
}

/** Why a structural command did nothing: the score would have more than `MAX_BARS` bars, or none left. */
export type BarRefusal = "tooManyBars" | "lastBar";

/** Where a bar is inserted: before the cursor's bar or after it. */
export type BarSide = "before" | "after";

/** The cursor at the first place of its own voice in another bar. */
function firstPlaceIn(cursor: Cursor, barId: string): Cursor {
  return { ...cursor, barId, at: "0" };
}

/**
 * Insert one empty bar before or after the cursor's bar, for every part, one command; the cursor
 * moves to its first place, in its own voice and on its own line (docs/spec/commands.md, section 6).
 * `"tooManyBars"` at `MAX_BARS` bars; the cursor as it is when its bar is gone.
 */
export function insertBarAt(doc: Y.Doc, cursor: Cursor, side: BarSide): Cursor | BarRefusal {
  const order = ordered(barsOf(doc));
  const index = order.indexOf(cursor.barId);
  if (index < 0) return cursor;
  if (order.length >= MAX_BARS) return "tooManyBars";
  const [barId] = insertBars(doc, { after: side === "after" ? cursor.barId : (order[index - 1] ?? null), count: 1 });
  return barId === undefined ? cursor : firstPlaceIn(cursor, barId);
}

/**
 * The toolbar's +bar at the end of the score: one bar after the last, the cursor moving there as
 * `insertBarAt` moves it. In a score left with no bars (two members deleted the last two at once,
 * docs/spec/commands.md, section 9) it makes the first one, in 4/4, and the cursor goes to the
 * start of the score: what a member with no cursor (null) left can do to go on. Null when there
 * is still nowhere to put the cursor (no part that can be drawn).
 */
export function appendBar(doc: Y.Doc, cursor: Cursor | null): Cursor | BarRefusal | null {
  const last = ordered(barsOf(doc)).at(-1);
  if (last === undefined) {
    const [barId] = insertBars(doc, { after: null, count: 1 });
    if (barId === undefined) return cursor;
    const kept = cursor && partKindOf(partsOf(doc).get(cursor.partId)) !== undefined ? firstPlaceIn(cursor, barId) : null;
    return kept ?? startOfScore(doc);
  }
  const at = cursor ?? startOfScore(doc);
  return at && insertBarAt(doc, { ...at, barId: last }, "after");
}

/**
 * The bars a structural command works on (docs/spec/commands.md, section 6): those the selection
 * reaches into; null without a selection, when each command says what it works on.
 */
export function structuralRange(doc: Y.Doc, selection: Selection | null): string[] | null {
  return selection === null ? null : selectedBarIds(doc, selection);
}

/**
 * Ctrl+Delete: delete the bars of the selection (`structuralRange`), else the cursor's bar, from
 * every part, one command and no question asked: an undo brings them back with what they held
 * then. Beats others send into them meanwhile are lost, the explicit exception to nothing
 * disappearing silently (docs/spec/commands.md, section 9). The cursor moves to the first place of
 * its voice in the bar after them, else in the bar before. `"lastBar"` rather than leave a score
 * with no bars; the cursor as it is when its bars are gone.
 */
export function deleteBarsAt(doc: Y.Doc, cursor: Cursor, selection: Selection | null): Cursor | BarRefusal {
  const bars = barsOf(doc);
  const order = ordered(bars);
  const range = (structuralRange(doc, selection) ?? [cursor.barId]).filter((barId) => order.includes(barId));
  if (range.length === 0) return cursor;
  if (range.length >= order.length) return "lastBar";
  const first = order.indexOf(range[0] as string);
  const last = order.indexOf(range.at(-1) as string);
  const landing = (order[last + 1] ?? order[first - 1]) as string;
  const remove = (): void => {
    for (const barId of range) {
      bars.delete(barId);
      for (const part of partsOf(doc).values()) contentMapOf(part)?.delete(barId);
    }
  };
  doc.transact(() => looseningTiesOver(doc, [order[last] as string], remove), LOCAL);
  return firstPlaceIn(cursor, landing);
}

/**
 * Give bars a time signature, one command (docs/spec/commands.md, section 6): those of the
 * selection (`structuralRange`); without one, the cursor's bar and the bars after it that have
 * the same time signature, up to the next that differs. Only bars whose time signature changes
 * are written. False, and nothing set, for a time signature out of range (docs/spec/schema.md,
 * section 3), or when the cursor's bar is gone.
 */
export function setTimeSig(doc: Y.Doc, cursor: Cursor, selection: Selection | null, timeSig: TimeSignature): boolean {
  const valid = parsePlain(timeSigSchema, timeSig);
  if (!valid.success) return false;
  const bars = barsOf(doc);
  const order = ordered(bars);
  let range = structuralRange(doc, selection);
  if (range === null) {
    const start = order.indexOf(cursor.barId);
    if (start < 0) return false;
    const was = timeSigOf(bars.get(cursor.barId));
    const end = order.findIndex((barId, index) => index > start && !sameTimeSig(timeSigOf(bars.get(barId)), was));
    range = order.slice(start, end < 0 ? undefined : end);
  }
  if (range.length === 0) return false;
  const { numerator, denominator } = valid.data;
  // A time signature that cannot be read (read as 4/4) is written too.
  const changed = range.filter((barId) => !storedAs(timeSigSchema, bars.get(barId)?.get("timeSig"), valid.data));
  if (changed.length > 0) {
    const write = (): void => changed.forEach((barId) => bars.get(barId)?.set("timeSig", { numerator, denominator }));
    doc.transact(() => looseningTiesOver(doc, changed, write), LOCAL);
  }
  return true;
}

function sameTimeSig(a: TimeSignature, b: TimeSignature): boolean {
  return a.numerator === b.numerator && a.denominator === b.denominator;
}

const tempoSchema = barSchema.shape.tempo.unwrap();

/**
 * Change the tempo from the cursor's bar on, written on that bar only, one command; null takes
 * that change away (docs/spec/commands.md, section 6). False, and nothing set, for a tempo out of
 * 20 to 400, or when the cursor's bar is gone. The same tempo writes nothing.
 */
export function setTempo(doc: Y.Doc, cursor: Cursor, tempo: number | null): boolean {
  const bar = barsOf(doc).get(cursor.barId);
  if (bar === undefined || (tempo !== null && !tempoSchema.safeParse(tempo).success)) return false;
  writeField(bar, "tempo", tempoSchema, tempo ?? undefined);
  return true;
}


/**
 * Change the key from the cursor's bar on, written on that bar only, one command; null takes that
 * change away (docs/spec/commands.md, section 6). False, and nothing set, for a key out of range
 * (docs/spec/schema.md, section 3), or when the cursor's bar is gone. The same key writes nothing.
 */
export function setKeySig(doc: Y.Doc, cursor: Cursor, keySig: KeySignature | null): boolean {
  const bar = barsOf(doc).get(cursor.barId);
  const valid = keySig === null ? null : parsePlain(keySigSchema, keySig);
  if (bar === undefined || (valid !== null && !valid.success)) return false;
  writeField(bar, "keySig", keySigSchema, valid?.data);
  return true;
}

const sectionSchema = barSchema.shape.section.unwrap();

/**
 * Name the section that starts at the cursor's bar, one command; null takes the name away
 * (docs/spec/commands.md, section 6). False, and nothing set, for a name not of 1 to 64
 * characters, or when the cursor's bar is gone. The same name writes nothing.
 */
export function setSection(doc: Y.Doc, cursor: Cursor, section: string | null): boolean {
  const bar = barsOf(doc).get(cursor.barId);
  if (bar === undefined || (section !== null && !sectionSchema.safeParse(section).success)) return false;
  writeField(bar, "section", sectionSchema, section ?? undefined);
  return true;
}

/** What `setRepeat` does: repeat its bars `times` times in all, or clear the start or the end of a repeat. */
export type RepeatChange = { times: number } | { clear: "start" | "end" };

const repeatEndSchema = barSchema.shape.repeatEnd.unwrap();
const repeatStartSchema = barSchema.shape.repeatStart.unwrap();

/**
 * The bars a structural command that writes on bars where they are works on: those of the
 * selection (`structuralRange`) still in the score, else the cursor's bar; none when they are gone.
 */
function barsWorkedOn(doc: Y.Doc, cursor: Cursor, selection: Selection | null): string[] {
  const bars = barsOf(doc);
  return (structuralRange(doc, selection) ?? [cursor.barId]).filter((barId) => bars.has(barId));
}

/**
 * A repeat, one command (docs/spec/commands.md, section 6): its start on the first bar of the
 * selection (`structuralRange`), its end, how many times it is played in all (2 to 32), on the
 * last; without a selection, both on the cursor's bar. Either can be cleared alone, from the same
 * bar it is written on. Nothing else is changed: a repeat begun or ended elsewhere stays. False,
 * and nothing set, for a count out of range, or when the bars are gone.
 */
export function setRepeat(doc: Y.Doc, cursor: Cursor, selection: Selection | null, change: RepeatChange): boolean {
  const range = barsWorkedOn(doc, cursor, selection);
  const bars = barsOf(doc);
  const first = bars.get(range[0] as string);
  const last = bars.get(range.at(-1) as string);
  if (first === undefined || last === undefined) return false;
  if ("clear" in change) {
    if (change.clear === "start") writeField(first, "repeatStart", repeatStartSchema, undefined);
    else writeField(last, "repeatEnd", repeatEndSchema, undefined);
    return true;
  }
  if (!repeatEndSchema.safeParse(change.times).success) return false;
  // One transaction: the two writes, when both are needed, are one undo step.
  doc.transact(() => {
    writeField(first, "repeatStart", repeatStartSchema, true);
    writeField(last, "repeatEnd", repeatEndSchema, change.times);
  }, LOCAL);
  return true;
}

const voltasSchema = barSchema.shape.voltas.unwrap();

/**
 * The passes of a repeat the bars of the selection (`structuralRange`), else the cursor's bar,
 * are played on, written on every one of them, one command; none (an empty list) clears them
 * (docs/spec/commands.md, section 6). False, and nothing set, unless the passes are 1 to 8 in
 * increasing order, or when the bars are gone. Bars that already read so are not written.
 */
export function setVoltas(doc: Y.Doc, cursor: Cursor, selection: Selection | null, passes: readonly number[]): boolean {
  const range = barsWorkedOn(doc, cursor, selection);
  const valid = passes.length === 0 ? null : parsePlain(voltasSchema, [...passes]);
  if (range.length === 0 || (valid !== null && !valid.success)) return false;
  const bars = barsOf(doc);
  doc.transact(() => {
    for (const barId of range) writeField(bars.get(barId) as YBar, "voltas", voltasSchema, valid?.data);
  }, LOCAL);
  return true;
}

/**
 * Make the first bar a pickup bar, or a full one again, one command (docs/spec/commands.md,
 * section 6). False, and nothing changed, on any bar but the first: only the first bar can be a
 * pickup (docs/spec/schema.md, section 3). A pickup that cannot be read is no pickup: it is set.
 */
export function toggleAnacrusis(doc: Y.Doc, cursor: Cursor): boolean {
  const bars = barsOf(doc);
  const [first] = ordered(bars);
  const bar = first === cursor.barId ? bars.get(first) : undefined;
  if (bar === undefined) return false;
  const schema = barSchema.shape.anacrusis.unwrap();
  const toggled = storedAs(schema, bar.get("anacrusis"), true) ? undefined : true;
  doc.transact(() => looseningTiesOver(doc, [cursor.barId], () => writeField(bar, "anacrusis", schema, toggled)), LOCAL);
  return true;
}

/**
 * Server only: give every part a place for every bar, and every bar every voice of the staves
 * of its part (a bar and a part made at the same time by two members miss each other). Clients
 * never repair, so that they cannot fight over it. A voice that is a list was made, with its bar or
 * its part, by a member still on schema 1 after the document was migrated: it becomes what the
 * migration would have made of it (`keyed`). Opens no transaction when nothing is missing.
 */
export function fillMissingContent(doc: Y.Doc): void {
  const gaps: (() => void)[] = [];
  for (const part of partsOf(doc).values()) {
    const content = contentMapOf(part);
    if (content === undefined) continue; // not a part that can be read: nothing to fill
    const staves = staffCountOf(part);
    const keys = voiceKeys(staves);
    for (const [barId, bar] of barsOf(doc)) {
      const voices: unknown = content.get(barId);
      if (voices === undefined) gaps.push(() => content.set(barId, emptyBarContent(staves)));
      else if (voices instanceof Y.Map) {
        for (const voice of keys) {
          const beats: unknown = voices.get(voice);
          if (!voices.has(voice)) gaps.push(() => voices.set(voice, new Y.Map<YBeat>()));
          else if (beats instanceof Y.Array) gaps.push(() => voices.set(voice, keyed(part.get("kind"), beats, bar.get("timeSig"))));
        }
      }
    }
  }
  if (gaps.length > 0) doc.transact(() => gaps.forEach((fill) => fill()));
}
