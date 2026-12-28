// Giving music another time signature (docs/spec/commands.md, section 6): it is divided into bars of
// that, every beat of every part at the time it had in the music, as in MuseScore. And dividing it
// again as it was, for an undo, whatever others wrote in it since (section 8).
import * as Y from "yjs";

import { addBar, type BarRefusal, seenIn, structuralRange } from "./bars";
import type { Cursor, Selection } from "./cursor";
import { idOf, newId, orderOf } from "./order";
import { type Entry, holdOnly, markingsOn, notesOn } from "./overwrite";
import { barLength, positionKey, positionOf, SHORTEST } from "./positions";
import { barAt, type BarOfTime, type BeatOfTime, inBars, inWords, type RebarRefusal } from "./rebar";
import { isMoved, saysMoved } from "./read";
import { allBars, allParts, type BarJSON, barSchema, barsOf, contentOf, divisionsOf, LOCAL, MAX_BARS, parsePlain, type PartKind, partsOf, staffCountOf, type TimeSignature, timeSigSchema, type VoiceAddress, voiceKeys, type YBar } from "./schema";
import { selectionRange, type SelectionRange, settleSelection } from "./selection";
import { isTime, writeOutMark } from "./takenOut";
import { looseningTiesOver } from "./ties";
import { movedBy, spansOf } from "./timedVoice";
import { storedAs, writeField } from "./values";
import { type Drawn, isDrawnPart, readDrawn, type TimedBar } from "./voices";

/** What is written on a bar besides how long it is. */
const MARKS = ["tempo", "keySig", "section", "repeatStart", "repeatEnd", "voltas"] as const;
type Marks = Partial<Pick<BarJSON, (typeof MARKS)[number]>>;

/** Bars one after the other in the score, whatever music is in them. */
interface Layout<Id = string> {
  bars: readonly { id: Id; timeSig: TimeSignature; marks: Marks }[];
  /** How long the first lasts, in units, when it is a pickup bar. */
  pickup?: number | undefined;
}

/** What `divisionsOf` keeps of music divided into other bars: when, and by where they stand (`orderOf`), as the server may drop a bar for good, the first of the bars, and the last of them before it and after it. */
interface DivisionMark {
  at: number;
  from: string;
  last: string[];
}

/** Music divided into other bars, for `divideBack`. */
export interface Division {
  /** The id of its mark (`divisionsOf`), there while it is not undone, and when it was made. */
  id: string;
  at: number;
  was: Layout;
  is: Layout;
  /** What it left in the bars, to tell whether another member wrote there since. */
  left: string;
}

/** What undoing a division did, written back as it was: the way to do it again, or to undo it again. */
export function turnedRound(doc: Y.Doc, { was, is, ...rest }: Division): Division {
  return { ...rest, was: is, is: was, left: wordsOf(stretchNow(doc, was)) };
}

/** Where a place of music divided into other bars is now: at the time it was. Any other stays. */
export function placeNow<Place extends { barId: string; at: string }>({ was, is }: Pick<Division, "was" | "is">, place: Place): Place {
  const index = was.bars.findIndex(({ id }) => id === place.barId);
  if (index < 0) return place;
  const at = timesIn(was)[index]!.from + (positionOf(place.at) ?? 0);
  const times = timesIn(is);
  const bar = barAt(times, at);
  return { ...place, barId: is.bars[bar]!.id, at: positionKey(at - times[bar]!.from) };
}

/** What giving music another time signature did. */
export interface Rebarred {
  selection: Selection | null;
  /** Whether something written on bars is elsewhere now, or gone (`marksIn`), or the pickup, longer than a bar, is none any more. */
  marksMoved: boolean;
  /** Left out when the bars had that time signature: nothing was written. */
  division?: Division;
}

/** A voice of a part, in whichever bar. */
type Voice = Omit<VoiceAddress, "barId">;

/** Bars of the score, by their time from the first of them, and what is in them. */
interface Stretch {
  drawn: Drawn;
  layout: Layout;
  bars: readonly BarOfTime[];
  /** Of every part that is drawn, those taken out of the score too, which may come back. */
  voices: readonly { voice: Voice; kind: PartKind; beats: readonly BeatOfTime[] }[];
}

/**
 * Give music another time signature, one command: the bars of a selection of several, by
 * themselves; else from the cursor's bar up to the next with another time signature. Bars are
 * added or taken out as the music needs, the last filled with silence. A pickup bar keeps what is
 * in it, unless that is longer than a bar now. An old bar becomes the new one that starts nearest
 * to it (`nearestTo`). The selection stays on the music it was on. A string: refused, nothing changed. Null for a time
 * signature out of range (docs/spec/schema.md, section 3), or when the cursor's bar is gone or not
 * whole yet (`readStretch`).
 */
export function setTimeSig(doc: Y.Doc, cursor: Cursor, selection: Selection | null, timeSig: TimeSignature): Rebarred | BarRefusal | RebarRefusal | null {
  const valid = parsePlain(timeSigSchema, timeSig);
  const drawn = readEvery(doc);
  const barIds = barsFrom(drawn, cursor, structuralRange(doc, selection));
  if (!valid.success || barIds.length === 0) return null;
  // One that cannot be read (read as 4/4) is written over too.
  if (barIds.every((barId) => storedAs(timeSigSchema, barsOf(doc).get(barId)?.get("timeSig"), valid.data))) return { selection, marksMoved: false };
  const old = readStretch(doc, drawn, barIds);
  if (old === undefined) return null;
  const { layout: was, bars } = old;
  const pickup = pickupIn(valid.data, was.pickup);
  const count = Math.ceil((bars.at(-1)!.to - (pickup ?? 0)) / barLength(valid.data)) + (pickup === undefined ? 0 : 1);
  const times = timesIn({ bars: Array.from({ length: Math.max(1, count) }, () => ({ timeSig: valid.data })), pickup });
  /** Which old bar a new one is: of those nearest to it, the nearest. */
  const idOfBar = (index: number): string | undefined =>
    bars
      .map(({ from }, each) => ({ id: barIds[each]!, near: nearestTo(times, from), away: Math.abs(from - times[index]!.from) }))
      .filter(({ near }) => near === index)
      .sort((a, b) => a.away - b.away)[0]?.id;
  const { marks, moved: marksMoved } = marksIn(old, times);
  const range = selection && selectionRange(doc, selection);
  const division = divide(doc, old, { pickup, bars: marks.map((each, index) => ({ id: idOfBar(index), timeSig: valid.data, marks: each })) });
  if (typeof division === "string") return division;

  return { selection: selection && range && movedSelection(doc, selection, range, division), marksMoved: marksMoved || pickup !== was.pickup, division };
}

/** The voices of the document as they are drawn, those of the parts taken out of the score too. */
const readEvery = (doc: Y.Doc): Drawn => readDrawn(doc, undefined, allParts(doc));

/** The bars a time signature is set on: those of a range of several, else from the cursor's up to the next with another one. */
function barsFrom(drawn: Drawn, { barId }: Cursor, range: readonly string[] | null): readonly string[] {
  if (range !== null && range.length > 1) return range;
  const start = drawn.barIds.indexOf(range?.[0] ?? barId);
  if (start < 0) return [];
  const was = inWords(drawn.measure(drawn.barIds[start]!).timeSig);
  const end = drawn.barIds.findIndex((id, index) => index > start && inWords(drawn.measure(id).timeSig) !== was);
  return drawn.barIds.slice(start, end < 0 ? undefined : end);
}

/** How long a pickup bar of a time signature is: one longer than a bar is none. */
const pickupIn = (timeSig: TimeSignature, pickup: number | undefined): number | undefined => (pickup !== undefined && pickup <= barLength(timeSig) ? pickup : undefined);

/** Bars one after the other by their time, the first as long as told when it is a pickup bar. */
function timesIn({ bars, pickup }: { bars: readonly Pick<BarJSON, "timeSig">[]; pickup?: number | undefined }): Omit<BarOfTime, "keySig">[] {
  let from = 0;
  return bars.map(({ timeSig }, index) => ({ from, to: (from += index === 0 && pickup !== undefined ? pickup : barLength(timeSig)), timeSig }));
}

/** What a voice holds in a bar: its beats in the time of the bar. */
function beatsIn(bar: TimedBar, keySig: BarOfTime["keySig"]): BeatOfTime[] {
  return spansOf(bar.beats, bar.reader.kind).map(({ at, end, duration, beat }) => ({ at, end, duration, notes: notesOn(beat), markings: markingsOn(bar, beat), keySig }));
}

/**
 * Bars of the score as `divide` takes them. Undefined while one of them is not in every part: where
 * one member made a bar and another a part at once, until the server fills it in (`fillMissingContent`).
 */
function readStretch(doc: Y.Doc, drawn: Drawn, barIds: readonly string[]): Stretch | undefined {
  const every = [...allParts(doc)].flatMap(([partId, part]) => (isDrawnPart(part) ? voiceKeys(staffCountOf(part)).map((voice): Voice => ({ partId, voice })) : []));
  const inBar = every.map((voice) => barIds.map((barId) => {
    const bar = drawn.bar({ ...voice, barId });
    return bar && { kind: bar.reader.kind, beats: beatsIn(bar, drawn.keySig(barId)) };
  }));
  if (inBar.some((bars) => bars.includes(undefined))) return undefined;
  // As long as what is in it, up to a position any beat can go on from; with nothing in it, just not at the time of the bar after it.
  const heard = inBar.filter((_, index) => partsOf(doc).has(every[index]!.partId));
  const pickup = drawn.measure(barIds[0]!).anacrusis ? Math.ceil(Math.max(0, ...heard.flatMap(([first]) => first!.beats.map(({ end }) => end))) / SHORTEST || 1) * SHORTEST : undefined;
  const bars = timesIn({ bars: barIds.map(drawn.measure), pickup }).map((time, index) => ({ ...time, keySig: drawn.keySig(barIds[index]!) }));
  const voices = every.map((voice, index) => ({
    voice,
    kind: inBar[index]![0]!.kind,
    beats: inBar[index]!.flatMap((bar, each) => bar!.beats.map((beat) => inTime(beat, bars[each]!.from))),
  }));
  return { drawn, bars, voices, layout: { pickup, bars: barIds.map((id, index) => ({ id, timeSig: bars[index]!.timeSig, marks: marksOf(barsOf(doc).get(id)!) })) } };
}

/** The bar that starts nearest to a time: the later of two as near. Music divided and divided back is in the bars it was in. */
function nearestTo(bars: readonly Pick<BarOfTime, "from">[], at: number): number {
  const bar = barAt(bars, at);
  const next = bars[bar + 1];
  return at > 0 && next !== undefined && next.from - at <= at - bars[bar]!.from ? bar + 1 : bar;
}

/** A beat so many units further on. */
function inTime(beat: BeatOfTime, units: number): BeatOfTime {
  const { at, end, duration } = beat;
  return { ...beat, at: at + units, end: end + units, duration: duration && { ...duration, ...(duration.tuplet && { tuplet: movedBy(duration.tuplet, units) }) } };
}

/** What is written on a bar, as reading reads it. */
function marksOf(bar: YBar): Marks {
  return Object.fromEntries(
    MARKS.flatMap((field) => {
      const value = parsePlain(barSchema.shape[field].unwrap(), bar.get(field));
      return value.success ? [[field, value.data]] : [];
    }),
  );
}

/**
 * Divide the music of a stretch into the bars of another layout, made where it names none, in one
 * transaction; why not, when it is refused. `again`, a division to undo or redo; left out, a new one,
 * with ids made of what it does: two members who do the same at once do it once.
 */
function divide(doc: Y.Doc, { drawn, layout: was, bars: old, voices }: Stretch, into: Layout<string | undefined>, again?: Pick<Division, "id" | "at">): Division | BarRefusal | RebarRefusal {
  if (drawn.barIds.length - was.bars.length + into.bars.length > MAX_BARS) return "tooManyBars";
  const start = drawn.barIds.indexOf(was.bars[0]!.id);
  let keySig = drawn.keySig(drawn.barIds[start - 1] ?? "");
  const times = timesIn(into).map((time, index): BarOfTime => ({ ...time, keySig: (keySig = into.bars[index]!.marks.keySig ?? keySig) }));
  const written: { voice: Voice; entries: Entry[][] }[] = [];
  for (const { voice, kind, beats } of voices) {
    const entries = inBars(kind, beats, old, times);
    if (typeof entries !== "string") written.push({ voice, entries });
    // A part nobody sees does not refuse what is done to those they see: it stays as it is.
    else if (partsOf(doc).has(voice.partId)) return entries;
  }
  const made = idOf(inWords([was, into, written]));
  const isTaken = divisionsOf(doc).has(made) || into.bars.some((_, index) => allBars(doc).has(`${made}-${index}`));
  const step = again !== undefined || isTaken ? newId() : made;
  const is: Layout = { ...into, bars: into.bars.map((bar, index) => ({ ...bar, id: bar.id ?? `${step}-${index}` })) };
  const { id, at } = again ?? { id: step, at: Math.max(Date.now(), ...marksOfDivisions(doc).map(([, mark]) => mark.at + 1)) };
  const write = (): void => {
    for (const { id: barId } of was.bars) {
      if (is.bars.some((bar) => bar.id === barId)) continue;
      // Empty, so that one another member wrote in at the same moment comes back with only that (`putBackWritten`).
      const bar = barsOf(doc).get(barId)!;
      for (const { voice } of written) holdOnly(drawn.bar({ ...voice, barId })!, [], id);
      for (const field of MARKS) if (bar.has(field)) bar.delete(field);
      writeOutMark(bar, step, { out: true, seen: seenIn(doc, bar) });
    }
    is.bars.forEach(({ id: barId, timeSig, marks }, index) => {
      const there = allBars(doc).get(barId);
      if (there === undefined) addBar(doc, is.bars[index - 1]?.id ?? drawn.barIds[start - 1] ?? null, barId, timeSig);
      else if (!barsOf(doc).has(barId)) writeOutMark(there, step, { out: false });
      const bar = barsOf(doc).get(barId)!;
      writeField(bar, "timeSig", timeSigSchema, timeSig);
      if (index === 0) writeField(bar, "anacrusis", barSchema.shape.anacrusis.unwrap(), is.pickup === undefined ? undefined : true);
      for (const field of MARKS) writeField(bar, field, barSchema.shape[field].unwrap(), marks[field] as never);
    });
    const now = readEvery(doc);
    for (const { voice, entries } of written) entries.forEach((each, index) => holdOnly(now.bar({ ...voice, barId: is.bars[index]!.id })!, each, id));
  };
  doc.transact(() => {
    looseningTiesOver(doc, [was.bars.at(-1)!.id], write);
    if (again !== undefined && divisionsOf(doc).has(id)) divisionsOf(doc).delete(id);
    else divisionsOf(doc).set(id, { at, from: orderIn(doc, was.bars[0]!.id), last: [was, is].map(({ bars }) => orderIn(doc, bars.at(-1)!.id)) } satisfies DivisionMark);
  }, LOCAL);
  return { id, at, was, is, left: wordsOf(stretchNow(doc, is)) };
}

/** Where a bar of the score stands, to compare. */
const orderIn = (doc: Y.Doc, barId: string): string => orderOf(allBars(doc).get(barId))!;

/** The marks that can be read: any other is of another client's making. */
function marksOfDivisions(doc: Y.Doc): [id: string, mark: DivisionMark][] {
  const isMark = (mark: Partial<DivisionMark> | null | undefined): boolean => isTime(mark?.at) && typeof mark?.from === "string" && Array.isArray(mark.last) && mark.last.every((order) => typeof order === "string");
  return ([...divisionsOf(doc)] as [string, DivisionMark][]).filter(([, mark]) => isMark(mark));
}

/** The division made last, of those nobody undid, of music some of these bars are of, and when; undefined for none. Where a beat stands in them says what it is only under the same one. */
export function lastDivision(doc: Y.Doc, bars: Iterable<YBar>): { id: string; at: number } | undefined {
  const orders = [...bars].map((bar) => orderOf(bar) ?? "");
  const over = marksOfDivisions(doc).filter(([, { from, last }]) => orders.some((order) => from <= order && last.some((end) => order <= end)));
  return over.map(([id, { at }]) => ({ id, at })).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).at(-1);
}

/** The last division of the music in a bar, by its id: a place in the bar is another one of the music once this has changed. */
export function dividedBy(doc: Y.Doc, barId: string): string | undefined {
  const bar = allBars(doc).get(barId);
  return bar && lastDivision(doc, [bar])?.id;
}

/**
 * What is written on the bars of a stretch, on the new ones. A tempo, a key and a section name go on
 * the bar that starts nearest to where they were, the later one where there are two. A repeat and a
 * volta stay, as in MuseScore, only where there still is a barline, the end of the stretch being one.
 * Whether any of them is elsewhere now, or gone.
 */
function marksIn({ bars: old, layout }: Stretch, made: readonly Omit<BarOfTime, "keySig">[]): { marks: Marks[]; moved: boolean } {
  const marks = made.map((): Marks => ({}));
  const were = layout.bars.map((bar) => bar.marks);
  const end = old.at(-1)!.to;
  let moved = false;
  const startsAt = (at: number): boolean => made.some(({ from }) => from === at);
  were.forEach((mark, index) => {
    const { from, to } = old[index]!;
    const near = nearestTo(made, from);
    for (const field of ["tempo", "keySig", "section"] as const) {
      if (mark[field] === undefined) continue;
      moved ||= made[near]!.from !== from || marks[near]![field] !== undefined;
      Object.assign(marks[near]!, { [field]: mark[field] });
    }
    if (mark.repeatStart) {
      if (startsAt(from)) marks[near]!.repeatStart = true;
      else moved = true;
    }
    if (mark.repeatEnd !== undefined) {
      if (to === end || startsAt(to)) marks[barAt(made, to - 1)]!.repeatEnd = mark.repeatEnd;
      else moved = true;
    }
    const passes = inWords(mark.voltas);
    if (mark.voltas === undefined || inWords(were[index - 1]?.voltas) === passes) return;
    const after = were.findIndex((each, at) => at > index && inWords(each.voltas) !== passes);
    const until = old[after < 0 ? old.length - 1 : after - 1]!.to;
    if (startsAt(from) && (until === end || startsAt(until))) for (let at = near; at <= barAt(made, until - 1); at++) marks[at]!.voltas = mark.voltas;
    else moved = true;
  });
  return { marks, moved };
}

/** A selection over the same music; one of several whole bars that ended with the last bar divided ends with the last there is now. */
function movedSelection(doc: Y.Doc, selection: Selection, range: SelectionRange, division: Division): Selection | null {
  const { anchorBarId, focusBarId } = selection;
  const moved = (place: { barId: string; at: string }) => placeNow(division, place);
  const [was, last] = [division.was, division.is].map(({ bars }) => bars.at(-1)!.id) as [string, string];
  if (selection.kind === "bars") {
    const barOf = (barId: string): string => (anchorBarId !== focusBarId && barId === was ? last : moved({ barId, at: "0" }).barId);
    return { ...selection, anchorBarId: barOf(anchorBarId), focusBarId: barOf(focusBarId) };
  }
  const anchor = moved({ barId: anchorBarId, at: selection.anchorAt });
  const focus = moved({ barId: focusBarId, at: selection.focusAt });
  // The end that is later is on a beat a barline may divide now: on the last piece of it.
  const end = moved({ barId: range.to.barId, at: positionKey((positionOf(range.to.at) ?? 0) - 1) });
  const [first, second] = range.from.barId === anchorBarId && range.from.at === selection.anchorAt ? [anchor, end] : [end, focus];
  return settleSelection(doc, { ...selection, anchorBarId: first.barId, anchorAt: first.at, focusBarId: second.barId, focusAt: second.at });
}

/** What bars hold and what is written on them, in words: the same as long as nobody writes there. */
const wordsOf = (stretch: Stretch | undefined): string => inWords([stretch?.layout, stretch?.voices.map(({ beats }) => beats)]);

/** The bars from the first to the last of a layout that are in the score now, those others put between them too; undefined when there is none, or as `readStretch` has it. */
function stretchNow(doc: Y.Doc, { bars }: Layout): Stretch | undefined {
  const drawn = readEvery(doc);
  const there = bars.map(({ id }) => drawn.barIds.indexOf(id)).filter((index) => index >= 0);
  return there.length === 0 ? undefined : readStretch(doc, drawn, drawn.barIds.slice(there[0], there.at(-1)! + 1));
}

/**
 * Undo a division, or redo it, when another member wrote in the music since: divide it into the bars
 * it was in, those of the same ids, with what they wrote at its time in the music, and as many bars
 * more as that needs. In the transaction of the undo. What that did, to take it back; undefined,
 * nothing written, when nobody wrote there (it reads as it was left, and `isWhole`: the beats are
 * those the step left, not others put there since that read the same), or when it cannot be (another put in or took out one of
 * the bars, gave one another time signature, wrote in one that is to come back or made a part it has
 * no place in yet, wrote on a beat as it was left behind, whose place is one of the bars before, or
 * wrote a tuplet a barline would cross): the undo then writes back what was there.
 */
export function divideBack(doc: Y.Doc, { was, is, left, ...again }: Division, isWhole: boolean): Division | undefined {
  const now = stretchNow(doc, is);
  const barsIn = ({ bars }: Layout): string => inWords(bars.map(({ id, timeSig }) => ({ id, timeSig })));
  if (now === undefined || (isWhole && wordsOf(now) === left) || barsIn(now.layout) !== barsIn(is)) return undefined;
  const isEvery = (id: string, test: (beat: unknown) => boolean): boolean => now.voices.every(({ voice: { partId, voice } }) => {
    const beats: unknown = (contentOf(allParts(doc).get(partId)!).get(id) as Y.Map<unknown> | undefined)?.get(voice);
    return beats instanceof Y.Map && [...beats.values()].every(test);
  });
  if (!is.bars.every(({ id }) => isEvery(id, (beat) => isMoved(beat) || !(beat instanceof Y.Map && [...beat.keys()].some(saysMoved))))) return undefined;
  if (!was.bars.every(({ id }) => is.bars.some((bar) => bar.id === id) || (!barsOf(doc).has(id) && isEvery(id, isMoved)))) return undefined;
  // Whether it is one goes back too, but where another member said so since.
  const isPickup = (now.layout.pickup === undefined) === (is.pickup === undefined) ? was.pickup : now.layout.pickup;
  const pickup = isPickup && pickupIn(was.bars[0]!.timeSig, now.layout.pickup ?? was.pickup);
  const bars: { id: string | undefined; timeSig: TimeSignature }[] = was.bars.map(({ id, timeSig }) => ({ id, timeSig }));
  const music = Math.max(0, ...now.voices.flatMap(({ beats }) => beats.map(({ end }) => end)));
  while (timesIn({ bars, pickup }).at(-1)!.to < music) bars.push({ id: undefined, timeSig: bars.at(-1)!.timeSig });
  const isAsLeft = inWords(now.layout.bars) === inWords(is.bars);
  const { marks } = isAsLeft ? { marks: bars.map((_, index) => was.bars[index]?.marks ?? {}) } : marksIn(now, timesIn({ bars, pickup }));
  const division = divide(doc, now, { pickup, bars: bars.map((bar, index) => ({ ...bar, marks: marks[index]! })) }, again);
  return typeof division === "string" ? undefined : division;
}
