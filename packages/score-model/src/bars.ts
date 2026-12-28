// The bars of a score, shared by every part: inserting and deleting them, and what is written on
// them (docs/spec/commands.md, section 6), but their time signature (timeSig.ts). Each command is one transaction, one undo step.
import * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { startOfScore } from "./navigation";
import { boundsAfter, keysAfter, keysOfARun, newId } from "./order";
import { isMoved } from "./read";
import {
  allBars,
  allParts,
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
  type YBar,
  type YBeat,
  type YPart,
  voiceKeys,
} from "./schema";
import { selectedBarIds } from "./selection";
import { isInScore, lastMark, OUT, type OutMark, writeOutMark } from "./takenOut";
import { looseningTiesOver } from "./ties";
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
    const keys = keysOfARun(count, ...boundsAfter(allBars(doc), order, index));
    const signature = given[0] ?? timeSigOf(before ?? next);
    ids.forEach((id, i) => makeBar(doc, id, keys[i]!, signature));
    // Only the first bar can be a pickup (docs/spec/schema.md, section 3).
    if (before === undefined && next?.has("anacrusis")) next.delete("anacrusis");
  };
  // What went on from the bar they follow starts anew after them; put first, they may end a pickup bar, which lasts longer then.
  const beside = order[Math.max(index, 0)];
  doc.transact(() => looseningTiesOver(doc, beside === undefined ? [] : [beside], insert), LOCAL);
  return ids;
}

/** Make an empty bar, in the transaction of the command. */
function makeBar(doc: Y.Doc, id: string, order: string, timeSig: TimeSignature): void {
  const bar: YBar = new Y.Map();
  bar.set("order", order);
  bar.set("timeSig", { ...timeSig });
  bar.set(OUT, new Y.Map());
  allBars(doc).set(id, bar);
  // The member who makes a bar makes its place in every part, in the same transaction: in those taken out too, which may come back.
  for (const part of allParts(doc).values()) contentOf(part).set(id, emptyBarContent(staffCountOf(part)));
}

/** Make an empty bar of a known id after another, null for first, in the transaction of the command. */
export function addBar(doc: Y.Doc, after: string | null, id: string, timeSig: TimeSignature): void {
  const order = ordered(barsOf(doc));
  const [key] = keysAfter(allBars(doc), order, after === null ? -1 : order.indexOf(after), 1);
  makeBar(doc, id, key!, timeSig);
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
 * every part, one command and no question asked. They are marked as out (docs/spec/schema.md,
 * section 1): an undo brings them back with all they hold, what others send into them meanwhile
 * too (docs/spec/commands.md, section 9). The cursor moves to the first place of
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
  const step = newId();
  const remove = (): void => range.forEach((barId) => writeOutMark(bars.get(barId) as YBar, step, { out: true }));
  doc.transact(() => looseningTiesOver(doc, [order[last] as string], remove), LOCAL);
  return firstPlaceIn(cursor, landing);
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
 * of its part (a bar and a part made at the same time by two members miss each other), those taken
 * out of the score too, which may come back. Clients never repair, so that they cannot fight over
 * it. Opens no transaction when nothing is missing.
 */
export function fillMissingContent(doc: Y.Doc): void {
  const gaps: (() => void)[] = [];
  for (const part of allParts(doc).values()) {
    const content = contentMapOf(part);
    if (content === undefined) continue; // not a part that can be read: nothing to fill
    const staves = staffCountOf(part);
    const keys = voiceKeys(staves);
    for (const barId of allBars(doc).keys()) {
      const voices: unknown = content.get(barId);
      if (voices === undefined) gaps.push(() => content.set(barId, emptyBarContent(staves)));
      else if (voices instanceof Y.Map) {
        for (const voice of keys) if (!voices.has(voice)) gaps.push(() => voices.set(voice, new Y.Map<YBeat>()));
      }
    }
  }
  if (gaps.length > 0) doc.transact(() => gaps.forEach((fill) => fill()));
}

/** The items that say something in a map, but in some of its fields, down to the last field: not the maps in it, which the server fills in too, nor a beat that is not there (`isMoved`). Not one call in another: a client may have put maps in one another without end. */
function itemsIn(map: Y.Map<unknown>, but: readonly string[] = []): Y.Item[] {
  const items: Y.Item[] = [];
  const maps = [map];
  for (const each of maps) {
    for (const [name, item] of each._map) {
      if (item.deleted || (each === map && but.includes(name))) continue;
      if (!(item.content instanceof Y.ContentType)) items.push(item);
      else if (item.content.type instanceof Y.Map && !isMoved(item.content.type)) maps.push(item.content.type as Y.Map<unknown>);
    }
  }
  return items;
}

/** The items that say something in a part, or in a bar, in whichever part: no member moves a bar, so where it stands says nothing. */
function itemsOf(doc: Y.Doc, item: YBar | YPart): Y.Item[] {
  if (item.parent !== allBars(doc)) return itemsIn(item, [OUT]);
  const barId = item._item?.parentSub as string;
  const contents = [...allParts(doc).values()].map((part) => contentMapOf(part)?.get(barId));
  return [...itemsIn(item, [OUT, "order"]), ...contents.flatMap((voices) => (voices instanceof Y.Map ? itemsIn(voices) : []))];
}

/** What a member sees in a bar or a part, to tell what others write in it that has not come yet (`OutMark`): how far the items of each client in it go. */
export function seenIn(doc: Y.Doc, item: YBar | YPart): Record<string, number> {
  const seen: Record<string, number> = {};
  for (const { id } of itemsOf(doc, item)) seen[id.client] = Math.max(seen[id.client] ?? 0, id.clock + 1);
  return seen;
}

/**
 * Server only: put back the bars and the parts that undoing, or music divided into other bars, took
 * out while another member wrote in them, which whoever took them out had not seen then (docs/spec/commands.md, section 9). On the server, as
 * either member may have left by the time the two meet. Opens no transaction when there is none.
 */
export function putBackWritten(doc: Y.Doc): void {
  for (const items of [allBars(doc), allParts(doc)]) {
    for (const item of items.values()) {
      if (isInScore(item)) continue;
      const marks = [...(item.get(OUT) as Y.Map<OutMark | null>)];
      // One taken out in full sight of what is in it stays out, whatever undoing had not seen before that.
      const since = lastMark(marks, ({ seen }) => !seen)?.[1].at ?? 0;
      const undone = marks.flatMap(([, mark]) => (mark?.seen && mark.at > since ? [mark.seen] : []));
      if (undone.length === 0 || itemsOf(doc, item).every(({ id }) => undone.every((seen) => id.clock < (seen[id.client] ?? 0)))) continue;
      const [step] = lastMark(marks) as [string, OutMark];
      // What stands after a bar goes on from it now, not from the bar before.
      const order = ordered(allBars(doc)).filter((barId) => barsOf(doc).has(barId) || allBars(doc).get(barId) === item);
      const before = order[order.indexOf(item._item?.parentSub as string) - 1];
      doc.transact(() => looseningTiesOver(doc, before === undefined ? [] : [before], () => writeOutMark(item, step, { out: false })));
    }
  }
}

/** Server only: drop the bars and the parts that have been out of the score since before a time, with all they hold (docs/spec/collab.md, section 4). Opens no transaction when there is none. */
export function dropTakenOut(doc: Y.Doc, before: number): void {
  const old = (items: Y.Map<Y.Map<unknown>>): string[] =>
    [...items].filter(([, item]) => !isInScore(item) && (lastMark(item.get(OUT) as Y.Map<unknown>) as [string, OutMark])[1].at < before).map(([id]) => id);
  const [bars, parts] = [old(allBars(doc)), old(allParts(doc))];
  if (bars.length + parts.length === 0) return;
  doc.transact(() => {
    for (const partId of parts) allParts(doc).delete(partId);
    for (const barId of bars) {
      allBars(doc).delete(barId);
      for (const part of allParts(doc).values()) contentMapOf(part)?.delete(barId);
    }
  });
}
