// Selecting part of a score (docs/spec/commands.md, section 4): how a selection is extended as the
// cursor moves, and what it holds, asked of the document or of the score read from it. Nothing here
// changes the document.
import * as Y from "yjs";

import type { Cursor, Selection } from "./cursor";
import { barLength, lengthOf, positionKey, positionOf } from "./positions";
import { COMMON_TIME, isVoiceKey, ordered, partsOf, type ScoreJSON, staffAndVoiceOf, staffCountOf, type VoiceAddress, voiceKey, type YBeat } from "./schema";
import { selectedVoices } from "./selected";
import { filledBeats, placeHolding, placesIn, type TimedBeat } from "./timedVoice";
import { type BarMeasure, isDrawnPart, readDrawn, timedVoicesOf } from "./voices";

/** How a selection is extended: beat by beat (Shift+←/→, Shift+click), bar by bar (Shift+Nav+←/→), or to the staff beside (Shift+↑/↓). */
export type SelectionStep = "beat" | "bar" | "staff";

/** A selection on a page without some parts, which are then not in it (`Selection.hidden`), whatever it left out before. */
export function withoutHidden(selection: Selection, hidden: readonly string[]): Selection {
  if (hidden.length > 0) return { ...selection, hidden };
  if (selection.hidden === undefined) return selection;
  const whole = { ...selection };
  delete whole.hidden;
  return whole;
}

/** The whole bar of the cursor selected, on its staff: a click where nothing is drawn. */
export function selectBars({ partId, voice, barId }: Cursor): Selection {
  return { kind: "bars", anchorPartId: partId, anchorVoice: voice, anchorBarId: barId, focusPartId: partId, focusVoice: voice, focusBarId: barId };
}

/** Every bar of every staff on the member's page selected (Ctrl+A); null in a score with no part, or no bar, that can be drawn. */
export function selectAll(doc: Y.Doc, hidden: readonly string[] = []): Selection | null {
  const { parts: drawn, barIds } = wholeOfDoc(doc);
  const parts = drawn.filter(({ id }) => !hidden.includes(id));
  const [first, last] = [parts[0], parts.at(-1)];
  if (first === undefined || last === undefined || barIds.length === 0) return null;
  const all: Selection = {
    kind: "bars",
    anchorPartId: first.id,
    anchorVoice: voiceKey(0, 0),
    anchorBarId: barIds[0]!,
    focusPartId: last.id,
    focusVoice: voiceKey(last.staves - 1, 0),
    focusBarId: barIds.at(-1)!,
  };
  return withoutHidden(all, hidden);
}

/**
 * The selection once the cursor moved from `from` to `to` with Shift held: `selection` extended,
 * or one started where the cursor was. Its focus follows the cursor, over barlines and staves.
 * Extended bar by bar it becomes whole bars, and stays so. Extended to the staff beside it keeps the
 * time it had, though the cursor may come to a beat there that started before it (`selectionRange`).
 */
export function extendSelection(selection: Selection | null, from: Cursor, to: Cursor, step: SelectionStep): Selection {
  const anchor =
    selection === null
      ? { anchorPartId: from.partId, anchorVoice: from.voice, anchorBarId: from.barId }
      : { anchorPartId: selection.anchorPartId, anchorVoice: selection.anchorVoice, anchorBarId: selection.anchorBarId };
  const focus = { focusPartId: to.partId, focusVoice: to.voice, focusBarId: to.barId };
  if (step === "bar" || selection?.kind === "bars") return { kind: "bars", ...anchor, ...focus };
  return { kind: "beats", ...anchor, anchorAt: selection?.anchorAt ?? from.at, ...focus, focusAt: step === "staff" ? (selection?.focusAt ?? from.at) : to.at };
}

/** What a selection covers: every voice of its staves, from one position up to another. */
export interface SelectionRange {
  /** In score order. */
  staves: { partId: string; staff: number }[];
  /** In score order. */
  barIds: string[];
  from: { barId: string; at: string };
  /** `at` is where it ends, not in it: the length of the bar when it goes to its end. */
  to: { barId: string; at: string };
}

/** What a selection is found in: the document as it is drawn, or a score read from one. */
interface Whole {
  parts: readonly { id: string; staves: number }[];
  barIds: readonly string[];
  measure(barId: string): BarMeasure;
  /** The voices of a part in a bar, as `placesIn` takes them; undefined when the voice of the address is not there. */
  voices(address: VoiceAddress): Readonly<Record<string, readonly TimedBeat[]>> | undefined;
}

function wholeOf(source: Y.Doc | ScoreJSON): Whole {
  return source instanceof Y.Doc ? wholeOfDoc(source) : wholeOfScore(source);
}

function wholeOfScore({ parts, bars }: ScoreJSON): Whole {
  const byId = new Map(parts.map((part) => [part.id, part]));
  const measures = new Map(bars.map((bar) => [bar.id, bar]));
  return {
    parts: parts.map((part) => ({ id: part.id, staves: part.staves.length })),
    barIds: bars.map((bar) => bar.id),
    measure: (barId) => measures.get(barId) ?? { timeSig: COMMON_TIME },
    voices: ({ partId, barId, voice }) => {
      const part = byId.get(partId);
      return part !== undefined && measures.has(barId) && isVoiceKey(voice, part.staves.length) ? (part.content[barId] ?? {}) : undefined;
    },
  };
}

function wholeOfDoc(doc: Y.Doc): Whole {
  const drawn = readDrawn(doc);
  const parts = partsOf(doc);
  return {
    parts: ordered(parts).flatMap((id) => {
      const part = parts.get(id);
      return isDrawnPart(part) ? [{ id, staves: staffCountOf(part) }] : [];
    }),
    barIds: drawn.barIds,
    measure: drawn.measure,
    voices: (address) => (drawn.bar(address) === undefined ? undefined : timedVoicesOf(drawn, address)),
  };
}

/** One end of a selection: a place, and the end of what is drawn there. */
interface End extends VoiceAddress {
  at: string;
  bar: number;
  from: number;
  end: number;
}

/** An end of a range of beats, where it stands now: at the place that is, or holds, its position. Undefined when its part, bar or voice is gone. */
function endOf(whole: Whole, address: VoiceAddress, position: string): End | undefined {
  const bar = whole.barIds.indexOf(address.barId);
  const voices = bar < 0 ? undefined : whole.voices(address);
  if (voices === undefined) return undefined;
  const measure = whole.measure(address.barId);
  const at = placeHolding(placesIn(voices, address.voice, measure), position);
  const from = positionOf(at) ?? 0;
  const own = voices[address.voice] ?? [];
  const beats = own.length > 0 ? own : (voices[voiceKey(staffAndVoiceOf(address.voice)[0], 0)] ?? []);
  const beat = filledBeats(beats, measure).find((each) => each.at === at);
  // Nothing drawn at the end of a pickup bar; an empty voice is a rest as long as its bar.
  const end = beat !== undefined ? from + lengthOf(beat) : beats.length > 0 ? from : barLength(measure.timeSig);
  return { ...address, at, bar, from, end };
}

const anchorOf = (selection: Selection): VoiceAddress => ({ partId: selection.anchorPartId, barId: selection.anchorBarId, voice: selection.anchorVoice });
const focusOf = (selection: Selection): VoiceAddress => ({ partId: selection.focusPartId, barId: selection.focusBarId, voice: selection.focusVoice });

/**
 * The ends of a selection of beats, the anchor first; undefined when one of them is gone. One at a
 * time nothing starts at on its own staff, as going from staff to staff leaves the focus, is at that
 * time all the same when something starts there on another staff selected, and ends when that does:
 * first of all on the voice of the other end, which the time was selected on.
 */
function endsOf(whole: Whole, selection: Extract<Selection, { kind: "beats" }>): [End, End] | undefined {
  const startsAt = (end: End | undefined, position: string): end is End => end !== undefined && end.at === position && end.end > end.from;
  const onStaves = (address: VoiceAddress, position: string, other: VoiceAddress): End | undefined => {
    const own = endOf(whole, address, position);
    if (own === undefined || own.at === position) return own;
    const across = endOf(whole, { ...other, barId: address.barId }, position);
    if (startsAt(across, position)) return { ...own, at: position, from: across.from, end: across.end };
    const others = stavesOf(whole, selection)
      .filter(({ partId, staff }) => partId !== address.partId || staff !== staffAndVoiceOf(address.voice)[0])
      .flatMap(({ partId, staff }) => [0, 1].map((voiceIndex) => endOf(whole, { partId, barId: address.barId, voice: voiceKey(staff, voiceIndex) }, position)))
      .filter((end) => startsAt(end, position));
    return others.length === 0 ? own : { ...own, at: position, from: others[0]!.from, end: Math.max(...others.map(({ end }) => end)) };
  };
  const anchor = onStaves(anchorOf(selection), selection.anchorAt, focusOf(selection));
  const focus = onStaves(focusOf(selection), selection.focusAt, anchorOf(selection));
  return anchor && focus && [anchor, focus];
}

/** The staves from one end of a selection to the other, in score order, but those of the parts hidden; none when a part of an end, or its staff, is gone. */
function stavesOf({ parts }: Whole, selection: Selection): SelectionRange["staves"] {
  const staves = parts.flatMap(({ id, staves: count }) => Array.from({ length: count }, (_, staff) => ({ partId: id, staff })));
  const [anchor = -1, focus = -1] = [anchorOf(selection), focusOf(selection)].map(({ partId, voice }) => staves.findIndex((each) => each.partId === partId && each.staff === staffAndVoiceOf(voice)[0]));
  if (anchor < 0 || focus < 0) return [];
  return staves.slice(Math.min(anchor, focus), Math.max(anchor, focus) + 1).filter(({ partId }) => !selection.hidden?.includes(partId));
}

/** The bars from one end of a selection to the other, in score order; none when either is gone. */
function barsBetween({ barIds }: Whole, selection: Selection): string[] {
  const anchor = barIds.indexOf(selection.anchorBarId);
  const focus = barIds.indexOf(selection.focusBarId);
  return anchor < 0 || focus < 0 ? [] : barIds.slice(Math.min(anchor, focus), Math.max(anchor, focus) + 1);
}

/** What a selection covers, in the document or in the score read from it; null once something it starts or ends on is gone. */
export function selectionRange(source: Y.Doc | ScoreJSON, selection: Selection): SelectionRange | null {
  const whole = wholeOf(source);
  const staves = stavesOf(whole, selection);
  const barIds = barsBetween(whole, selection);
  const [first] = barIds;
  const last = barIds.at(-1);
  if (staves.length === 0 || first === undefined || last === undefined) return null;
  if (selection.kind === "bars") {
    return { staves, barIds, from: { barId: first, at: "0" }, to: { barId: last, at: positionKey(barLength(whole.measure(last).timeSig)) } };
  }
  const ends = endsOf(whole, selection);
  if (ends === undefined) return null;
  const [anchor, focus] = ends;
  const order = anchor.bar - focus.bar || anchor.from - focus.from;
  const [earlier, later] = order <= 0 ? [anchor, focus] : [focus, anchor];
  // Both ends at one time, on two staves: up to the longer of the two.
  const end = order === 0 ? Math.max(anchor.end, focus.end) : later.end;
  return { staves, barIds, from: { barId: first, at: earlier.at }, to: { barId: last, at: positionKey(end) } };
}

/** The bars a selection reaches into, in score order; none once either end is gone. */
export function selectedBarIds(source: Y.Doc | ScoreJSON, selection: Selection): string[] {
  return selectionRange(source, selection)?.barIds ?? [];
}

/** The part a selection is in; null when it goes over several. */
export function singlePartOf(selection: Selection): string | null {
  return selection.anchorPartId === selection.focusPartId ? selection.anchorPartId : null;
}

/** A beat of a selection, and where it is. */
export interface SelectedBeat extends VoiceAddress {
  at: string;
  beat: YBeat;
}

/** The beats stored in a selection, those reading keeps, in score order: by part, bar, voice, then position. */
export function beatsIn(doc: Y.Doc, selection: Selection): SelectedBeat[] {
  const drawn = readDrawn(doc);
  const barIndex = new Map(drawn.barIds.map((barId, index) => [barId, index]));
  const byPart = new Map<string, SelectedBeat[]>();
  for (const { partId, bars } of selectedVoices(doc, drawn, selection)) {
    const beats = bars.flatMap(({ bar, slots }) => slots.flatMap(({ at, beat }) => (beat === undefined ? [] : [{ partId, barId: bar.barId, voice: bar.voice, at: positionKey(at), beat }])));
    byPart.set(partId, [...(byPart.get(partId) ?? []), ...beats]);
  }
  // The voices of a part come one after the other: the sort is stable, so each bar keeps their order.
  return [...byPart.values()].flatMap((beats) => beats.sort((a, b) => barIndex.get(a.barId)! - barIndex.get(b.barId)!));
}

/**
 * The selection where it stands after a change (an undo, another member's): each end at the place
 * that is, or holds, its position, as `settleCursor` has a cursor, or at the time a beat of another
 * staff selected tells (`endsOf`). Null once a part, bar or voice
 * it starts or ends on is gone. The same selection when nothing about it changed.
 */
export function settleSelection(doc: Y.Doc, selection: Selection): Selection | null {
  const whole = wholeOfDoc(doc);
  if (selection.kind === "bars") return [anchorOf(selection), focusOf(selection)].every((address) => endOf(whole, address, "0") !== undefined) ? selection : null;
  const ends = endsOf(whole, selection);
  if (ends === undefined) return null;
  const [anchor, focus] = ends;
  if (anchor.at === selection.anchorAt && focus.at === selection.focusAt) return selection;
  return { ...selection, anchorAt: anchor.at, focusAt: focus.at };
}
