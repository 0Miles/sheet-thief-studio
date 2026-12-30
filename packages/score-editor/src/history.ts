// Undo and redo of what this member did (docs/adr/0001; docs/spec/commands.md, section 8): each
// change of theirs is a step of its own, told by the session and not by the clock. A step remembers
// where it was typed, so that undoing it goes back there. It holds what the score had before it and
// after it: taking it back puts back what was there, but where another member wrote since; notes they
// took away or wrote over are theirs, and nothing older comes back in their place. Yjs's own
// UndoManager knows whose an item is, not what a beat is: it writes over what others put on one, and
// loses its way in what they took away. A bar or a part is never taken away, only marked as out of
// the score (docs/spec/schema.md, section 1): one a step put in stays, whole, once another member
// wrote in it, and a step whose work is out of the score, under a version another restored, or in
// music another divided into other bars, waits until that is undone.
import { allBars, allParts, type BeatDuration, contentMapOf, divideBack, type Division, divisionsOf, dropLooseTies, giveWay, isInScore, lastDivision, lastRestore, leftBy, lengthOf, LOCAL, metaOf, newId, OUT, type OutMark, positionOf, restoresOf, saysMoved, saysOut, seenIn, type Tuplet, turnedRound, type VoiceAddress, writeOutMark } from "@studio/score-model";
import * as Y from "yjs";

/** Whether there is a step to undo, and one to redo. */
export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

/** Where typing was after a step and goes back to, before it; the other way round for a redo. */
export interface PlacesOf<Place> {
  from: Place;
  to: Place;
  /** How it divided music into other bars. */
  division?: Division | undefined;
}

export interface History<Place> {
  state(): HistoryState;
  /** Called each time there comes or ceases to be a step to undo or to redo. */
  onChange(listener: (state: HistoryState) => void): () => void;
  /** Undo or redo a step; null when nobody kept its places, or nothing changed. */
  step(effect: "undo" | "redo"): PlacesOf<Place> | null;
  /** Run a command, and keep where typing was before and after it with the step it made, if it made one, and the music it divided into other bars; null keeps nothing. */
  keep(run: () => { before: Place; after: Place; division?: Division | undefined } | null): void;
  /** Run a change that joins the step of the one before it, if that made one: the second digit of a fret. */
  join(change: () => void): void;
  destroy(): void;
}

type Shared = Y.Map<unknown>;

/** What a map holds at a key at one moment: a plain value, or a map with all it holds. */
type Held = { value: unknown } | HeldMap;
interface HeldMap {
  map: Shared;
  fields: ReadonlyMap<string, Held>;
}
const isMap = (held: Held | undefined): held is HeldMap => held !== undefined && "map" in held;
const valueOf = (held: Held | undefined): unknown => (held === undefined || isMap(held) ? undefined : held.value);

/** What one transaction did at a key of a map that was there before it: undefined for nothing there. */
interface Change {
  on: Shared;
  key: string;
  before: Held | undefined;
  after: Held | undefined;
}

/** A place of a voice. */
type Spot = VoiceAddress & { at: string };

/** How long the beats of a voice last, by position (`lasting`). */
type Lengths = ReadonlyMap<string, string>;

/** What a transaction did to a bar or a part: whether it was in the score before it and after it, and what it held then, when it came. */
interface Move {
  was: boolean;
  is: boolean;
  held?: HeldMap;
}

/**
 * What one transaction did, how long the beats of the voices it wrote in lasted before it, and after
 * it, with the positions where it left the rest of a beat it wrote over, the notes maps it left
 * empty, and the bars and the parts it put in the score or took out of it.
 */
interface Changes {
  changes: Change[];
  stood: Map<Shared, { before: Lengths; after: Lengths; rests: ReadonlySet<string> }>;
  emptied: Set<Shared>;
  moved: Map<Shared, Move>;
}

/** A beat, through the maps it is written in one after the other: taken away and brought back, it is another map, and steps that wrote in the first mean the last. */
interface Beat {
  map: Shared;
  /** The beat this one turned out to be too. */
  into?: Beat;
  cut?: Cut;
}

/** What an undo made of a beat that gave way to another member's: the beat as it was to come back, and what is there instead, by position. The steps before know the beat whole. */
interface Cut {
  voice: Shared;
  at: string;
  whole: HeldMap;
  pieces: Map<string, Held | undefined>;
}

interface Step<Place> {
  /** One, but for a change that joined it. */
  made: Changes[];
  /** When the version restored last was, once it was made (`lastRestore`). */
  under: number;
  /** The bars it is in, and the last division of the music in them, once it was made (`lastDivision`): the places it wrote at are those of the music only under that one. */
  bars: ReadonlySet<Shared>;
  within: ReturnType<typeof lastDivision>;
  /** Whether it wrote in no music that was there, only whole bars and what is on them: it can be taken back without that division too. */
  onBars: boolean;
  places?: { before: Place; after: Place };
  /** Music it divided into other bars. */
  division?: Division | undefined;
}

/** How many maps are in one another from a part down: the part, its content, a bar, a voice, a beat, its notes. */
const LEVELS = 6;

/** What a map holds at a key, down to the last field, by the item that says so there; undefined for none, and for a beat that is not there (`isLeftBehind`). The score is made of nothing but maps, no more in one another than `LEVELS`, and plain values. */
function heldAt(itemAt: (map: Shared, key: string) => Y.Item | null, map: Shared, key: string, levels = LEVELS): Held | undefined {
  const content = itemAt(map, key)?.content;
  if (content === undefined) return undefined;
  if (!(content instanceof Y.ContentType)) return { value: content.getContent().at(-1) };
  const inside: unknown = content.type;
  if (!(inside instanceof Y.Map) || levels === 0) return undefined;
  const fields = [...inside._map.keys()].flatMap((name): [string, Held][] => {
    const field = heldAt(itemAt, inside as Shared, name, levels - 1);
    return field === undefined ? [] : [[name, field]];
  });
  const held = { map: inside as Shared, fields: new Map(fields) };
  return isLeftBehind(held) ? undefined : held;
}

/** Whether something held is a beat music divided into other bars left behind, as `isMoved` has it now. */
function isLeftBehind({ fields }: HeldMap): boolean {
  const notes = fields.get("notes");
  const names = [...fields.keys()];
  return names.some(saysMoved) && isMap(notes) && notes.fields.size === 0 && names.every((name) => saysMoved(name) || ["notes", ...LENGTH].includes(name));
}

const itemNow = (map: Shared, key: string): Y.Item | null => {
  const item = map._map.get(key);
  return item === undefined || item.deleted ? null : item;
};
const heldNow = (map: Shared, key: string): Held | undefined => heldAt(itemNow, map, key);

/** What was at a key before a transaction, asked before what it took away is cleared. */
const itemBefore =
  ({ beforeState, deleteSet }: Y.Transaction) =>
  (map: Shared, key: string): Y.Item | null => {
    let item = map._map.get(key) ?? null;
    while (item !== null && item.id.clock >= (beforeState.get(item.id.client) ?? 0)) item = item.left;
    return item !== null && (!item.deleted || Y.isDeleted(deleteSet, item.id)) ? item : null;
  };

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether two moments of a key read the same, though its maps may be others; `alike` compares their values. */
function reads(a: Held | undefined, b: Held | undefined, alike = sameValue): boolean {
  if (!isMap(a) || !isMap(b)) return !isMap(a) && !isMap(b) && (a === undefined) === (b === undefined) && alike(a?.value, b?.value);
  return a.fields.size === b.fields.size && [...a.fields].every(([name, held]) => b.fields.has(name) && reads(held, b.fields.get(name), alike));
}

type Tieable = { tie?: true } | undefined;
const sameButTie = (a: unknown, b: unknown): boolean => a !== undefined && b !== undefined && sameValue({ ...(a as object), tie: undefined }, { ...(b as object), tie: undefined });
/** Whether a note is the one left there but for its tie: that goes when something comes before the note, a bar or another's note, and says nothing of who wrote this one. */
const isUntied = (now: unknown, left: unknown): boolean => (left as Tieable)?.tie === true && (now as Tieable)?.tie !== true && sameButTie(now, left);
const withoutTie = (note: unknown): unknown => Object.fromEntries(Object.entries(note as object).filter(([field]) => field !== "tie"));
/** Whether what is there reads as it was left, though others may have taken the ties off its notes. */
const readsAsLeft = (now: Held | undefined, left: Held | undefined): boolean => reads(now, left, (is, was) => sameValue(is, was) || isUntied(is, was));

/**
 * Whether there is something in what is held now that a step did not leave there. Another member
 * wrote it: this one's own later steps are taken back before. Empty maps, which the server fills in
 * too, say nothing, nor does what is gone.
 */
function writtenSince(now: Held | undefined, left: Held | undefined): boolean {
  if (!isMap(now)) return now !== undefined && !readsAsLeft(now, left);
  return [...now.fields].some(([name, held]) => writtenSince(held, isMap(left) ? left.fields.get(name) : undefined));
}

/** The map at the top of the score a map is in, and the keys down to it; that of a voice has four: its part, "content", its bar, its voice. */
function pathOf(map: Shared): { top: unknown; keys: string[] } {
  const keys: string[] = [];
  let top: Y.AbstractType<unknown> = map as Y.AbstractType<unknown>;
  for (; top._item !== null; top = top._item.parent as Y.AbstractType<unknown>) keys.unshift(top._item.parentSub ?? "");
  return { top, keys };
}

/** The place of a beat, or its notes, by the keys down to them. */
const spotOf = ([partId, , barId, voice, at]: readonly string[]): Spot => ({ partId: partId!, barId: barId!, voice: voice!, at: at! });

/** Whether a change to a note only ties it, or takes its tie off: what goes with the bars before it. */
const isTieOnly = ({ before, after }: Change): boolean => isUntied(valueOf(after), valueOf(before)) || isUntied(valueOf(before), valueOf(after));

/** What says how long a beat lasts. */
const LENGTH: readonly string[] = ["value", "dots", "tuplet"];
/** The fields of a beat that say nothing without its notes, or how long they last: written by another member, they hold no beat. */
const WITH_THE_NOTES: readonly string[] = [...LENGTH, "notes", "grace", "slur"];

/** How long what stands at a position lasts, to compare. */
const lasting = (beat: Held | undefined): string => JSON.stringify(isMap(beat) ? LENGTH.map((name) => valueOf(beat.fields.get(name)) ?? null) : null);

const NO_BEAT = lasting(undefined);

/** That length in units (`lengthOf`); 0 for no beat. */
function unitsOf(lasts: string | undefined): number {
  const [value, dots, tuplet] = (JSON.parse(lasts ?? "null") ?? []) as [BeatDuration["value"]?, BeatDuration["dots"]?, Tuplet?];
  return value === undefined ? 0 : lengthOf({ value, dots: dots ?? 0, ...(tuplet && { tuplet }) });
}

/** Undo and redo in a score; `othersWrote` is told when a bar or a part undo or redo would have taken out stays, or comes back, because another member wrote in it. */
export function createHistory<Place>(doc: Y.Doc, othersWrote: () => void): History<Place> {
  const bars = allBars(doc) as unknown as Shared;
  const parts = allParts(doc) as unknown as Shared;
  const divisions = divisionsOf(doc);
  // The title of the score is undone too, and that a version was restored, or music divided.
  const tops: unknown[] = [bars, parts, metaOf(doc), restoresOf(doc), divisions];
  const undoable: Step<Place>[] = [];
  const redoable: Step<Place>[] = [];
  const listeners = new Set<(state: HistoryState) => void>();
  /** The origin of the transactions that take steps back. */
  const TAKING = {};
  let joining = false;
  /** Whether the command run last made a step. */
  let fresh = false;
  /** What the step being taken did to the score. */
  let taken: Changes | null = null;

  /** The beats steps wrote, by each map one was written in: nothing leads from one map to the next, so that those between are let go. */
  const beats = new WeakMap<Shared, Beat>();
  function beatOf(map: Shared): Beat {
    let beat = beats.get(map) ?? { map };
    while (beat.into !== undefined) beat = beat.into;
    beats.set(map, beat);
    return beat;
  }
  /** Beats of steps that others took away, as they were each time: brought back as any of those, they are the same. */
  const away = new Map<Beat, HeldMap[]>();
  /** The bars and the parts undo took out, each with the id of its mark: the server puts them back when another member wrote in them meanwhile (`putBackWritten`). */
  const takenOut = new Map<Shared, string>();

  /** Whether a map is a voice of the score, whose keys are positions. */
  const isVoice = (map: Shared): boolean => {
    const { top, keys } = pathOf(map);
    return top === parts && keys.length === 4 && keys[1] === "content";
  };
  /** What a map is now; undefined once it is gone. A beat, and its notes, are followed from map to map (`Beat`). */
  function current(map: Shared): Shared | undefined {
    if (!map._item?.deleted) return map;
    if (voiceAround(map) !== undefined) return beatOf(map).map;
    const around = map._item.parent as Shared;
    return voiceAround(around) === undefined ? undefined : (beatOf(around).map.get(map._item.parentSub!) as Shared | undefined);
  }

  /** The voice whose beat a map is; undefined for any other map. */
  const voiceAround = (map: Shared): Shared | undefined => {
    const around = map._item?.parent;
    return around instanceof Y.Map && isVoice(around as Shared) ? (around as Shared) : undefined;
  };

  /** Whether a map holds the notes of a beat. */
  const isNotes = (map: Shared): boolean => map._item?.parentSub === "notes" && voiceAround(map._item.parent as Shared) !== undefined;

  /** The bar or the part a map holds the marks of; undefined for any other map. */
  function markedBy(map: Shared): Shared | undefined {
    const item = map._item?.parent as Shared | undefined;
    return map._item?.parentSub === OUT && (item?._item?.parent === bars || item?._item?.parent === parts) ? item : undefined;
  }

  /** The part and the bar a key of a map is of or in, those there are. */
  function itemsAround({ on, key }: Change): (Shared | undefined)[] {
    const { top, keys } = pathOf(on);
    const [id, field, barId] = [...keys, key];
    if (top === bars) return [bars.get(id!) as Shared | undefined];
    if (top !== parts) return [];
    return [parts.get(id!) as Shared | undefined, ...(field === "content" && barId !== undefined ? [bars.get(barId) as Shared | undefined] : [])];
  }

  /** The bar or the part there is now where one was: the one another member put there with the same id, dividing the same music as this one did at the same moment. */
  const inPlaceOf = (item: Shared): Shared => (item._item!.deleted ? (((item._item!.parent as Shared).get(item._item!.parentSub!) as Shared | undefined) ?? item) : item);

  /** Whether a change is one the score shows: not to what is in a bar or a part taken out of it. Whether one is out is shown. */
  const isSeen = (change: Change): boolean => itemsAround(change).every((item) => item !== undefined && (isInScore(item) || markedBy(change.on) === item));

  /** All that is in a bar, in whichever part, or in a part: but whether it is in the score, and where a bar stands, as no member moves one. */
  function holding(item: Shared): HeldMap {
    const isBar = item._item!.parent === bars;
    const own = [...item._map.keys()].filter((name) => name !== OUT && !(isBar && name === "order")).map((name): [string, Held | undefined] => [name, heldNow(item, name)]);
    const inParts = isBar ? [...allParts(doc)].flatMap(([partId, part]): [string, Held | undefined][] => {
      const content = contentMapOf(part);
      return content ? [[`part ${partId}`, heldNow(content as Shared, item._item!.parentSub!)]] : [];
    }) : [];
    return { map: item, fields: new Map([...own, ...inParts].filter((field): field is [string, Held] => field[1] !== undefined)) };
  }

  /** Whether a key of a map says how long a beat lasts. */
  const isLength = (map: Shared, key: string): boolean => LENGTH.includes(key) && voiceAround(map) !== undefined;

  /** The beat a change is on, or put there: the map it had, and where. */
  function beatIn({ on, key, after }: Change): { voice: Shared; at: string; map: Shared } | undefined {
    if (isVoice(on)) return isMap(after) ? { voice: on, at: key, map: after.map } : undefined;
    const map = voiceAround(on) === undefined ? (on._item?.parent as Shared | undefined) : on;
    const voice = map instanceof Y.Map ? voiceAround(map) : undefined;
    return map && voice && { voice, at: map._item!.parentSub!, map };
  }

  const lengthsOf = (itemAt: (map: Shared, key: string) => Y.Item | null, voice: Shared): Lengths => new Map([...voice._map.keys()].map((at) => [at, lasting(heldAt(itemAt, voice, at))]));

  /** Where a transaction left the rest of a beat of a voice it wrote over: on beats it made in the time of that beat, of its notes. */
  function restsIn(before: ReturnType<typeof itemBefore>, voice: Shared, was: Lengths, is: Lengths): ReadonlySet<string> {
    const notesAt = (itemAt: typeof before, at: string): Held | undefined => {
      const beat = heldAt(itemAt, voice, at);
      return isMap(beat) ? beat.fields.get("notes") : undefined;
    };
    const isRest = (at: string): boolean => {
      const units = positionOf(at) ?? 0;
      const over = [...was].find(([from, lasts]) => (positionOf(from) ?? 0) < units && (positionOf(from) ?? 0) + unitsOf(lasts) > units);
      const [notes, whole] = [notesAt(itemNow, at), over && notesAt(before, over[0])];
      return isMap(notes) && isMap(whole) && notes.fields.size > 0 && [...notes.fields.keys()].every((key) => whole.fields.has(key));
    };
    return new Set([...is.keys()].filter((at) => is.get(at) !== NO_BEAT && (was.get(at) ?? NO_BEAT) === NO_BEAT && isRest(at)));
  }

  function changesOf(transaction: Y.Transaction): Changes {
    const before = itemBefore(transaction);
    const changes: Change[] = [];
    const stood: Changes["stood"] = new Map();
    const emptied: Changes["emptied"] = new Set();
    const moved: Changes["moved"] = new Map();
    for (const [type, keys] of transaction.changed) {
      const on: unknown = type;
      if (!(on instanceof Y.Map) || !tops.includes(pathOf(on as Shared).top)) continue;
      const map = on as Shared;
      for (const key of keys) if (key !== null) changes.push({ on: map, key, before: heldAt(before, map, key), after: heldNow(map, key) });
      if (isNotes(map) && map.size === 0) emptied.add(map);
      const voice = isVoice(map) ? map : voiceAround(isNotes(map) ? (map._item!.parent as Shared) : map);
      if (voice !== undefined && !stood.has(voice)) {
        const [was, is] = [lengthsOf(before, voice), lengthsOf(itemNow, voice)];
        stood.set(voice, { before: was, after: is, rests: restsIn(before, voice, was, is) });
      }
      const marked = markedBy(map);
      if (marked !== undefined) moved.set(marked, { was: !saysOut([...map._map.keys()].map((step) => [step, before(map, step)?.content.getContent().at(-1)])), is: isInScore(marked) });
    }
    for (const change of changes) {
      if ((change.on === bars || change.on === parts) && isMap(change.after)) moved.set(change.after.map, { was: false, is: true });
      const beat = beatIn(change);
      if (beat !== undefined) beatOf(beat.map);
      if (isVoice(change.on) && isMap(change.before)) beatOf(change.before.map);
    }
    for (const [item, move] of moved) if (move.is && !move.was) move.held = holding(item);
    return { changes, stood, emptied, moved };
  }

  /** The beats of steps in something held. */
  function beatsIn(held: Held | undefined): [Beat, HeldMap][] {
    if (!isMap(held)) return [];
    return beats.has(held.map) ? [[beatOf(held.map), held]] : [...held.fields.values()].flatMap(beatsIn);
  }

  /** The beats of steps that a transaction of another member took away. */
  function takenAway(transaction: Y.Transaction): [Beat, HeldMap][] {
    const before = itemBefore(transaction);
    return [...transaction.changed].flatMap(([type, keys]) => {
      const on: unknown = type;
      if (!(on instanceof Y.Map) || pathOf(on as Shared).top !== parts) return [];
      return [...keys].flatMap((key) => (key === null ? [] : beatsIn(heldAt(before, on as Shared, key))));
    });
  }

  /** After a transaction, the beats it took away that are there again, whoever put them there, reading as they did: they are the beats the steps wrote. */
  function follow(taken: readonly [Beat, HeldMap][], among: Map<Beat, HeldMap[]>): void {
    const add = (beat: Beat, held: readonly HeldMap[]) => among.set(beat, held.reduce((all: HeldMap[], each) => (all.some((one) => reads(one, each)) ? all : [...all, each]), among.get(beat) ?? []));
    for (const [beat, held] of taken) if (beat.map._item?.deleted) add(beat, [held]);
    for (const [beat, held] of among) {
      if (!beat.map._item?.deleted) continue;
      const now = heldNow(beat.map._item.parent as Shared, beat.map._item.parentSub!);
      if (!isMap(now) || !held.some((each) => reads(now, each))) continue;
      // Its own map again is no other beat: followed to itself, it would be looked for without end.
      const there = beats.has(now.map) ? beatOf(now.map) : beat;
      if (there !== beat) {
        beat.into = there;
        beat.into.cut ??= beat.cut;
        among.delete(beat);
        add(beat.into, held);
      } else beats.set((beat.map = now.map), beat);
    }
  }

  /** Whether what is at a key is what this member's step left there, or reads the same: a beat, or as it was brought back since; any other map, whatever others wrote in it. */
  function asLeft(map: Shared, key: string, left: Held | undefined): boolean {
    const now = heldNow(map, key);
    if (!isMap(now) || !isMap(left)) return readsAsLeft(now, left);
    return !isVoice(map) || now.map === beatOf(left.map).map || readsAsLeft(now, left);
  }

  /** What was held, to put in the score again. */
  function made(held: Held): unknown {
    if (!isMap(held)) return held.value;
    const map: Shared = new Y.Map();
    if (beats.has(held.map)) {
      beatOf(held.map).map = map;
      beats.set(map, beatOf(held.map));
    }
    for (const [name, field] of held.fields) map.set(name, made(field));
    return map;
  }

  /** The notes and the marks on a beat, those another member may hold it with: where each is, what a step left there, and what was there before it. */
  function saidOn(beat: Shared, before: Held | undefined, left: Held): { map: Shared; key: string; before: Held | undefined; left: Held | undefined }[] {
    const inBeat = (held: Held | undefined, key: string) => (isMap(held) ? held.fields.get(key) : undefined);
    const inNotes = (held: Held | undefined, key: string) => inBeat(inBeat(held, "notes"), key);
    const notes = beat.get("notes");
    return [
      ...[...beat.keys()].filter((name) => !WITH_THE_NOTES.includes(name)).map((key) => ({ map: beat, key, before: inBeat(before, key), left: inBeat(left, key) })),
      ...(notes instanceof Y.Map ? [...notes.keys()].map((key) => ({ map: notes as Shared, key, before: inNotes(before, key), left: inNotes(left, key) })) : []),
    ];
  }

  /** The notes a beat has. */
  const notesOf = (beat: Held | undefined): number => {
    const notes = isMap(beat) ? beat.fields.get("notes") : undefined;
    return isMap(notes) ? notes.fields.size : 0;
  };

  /** Make a beat that gave way whole again, for a step that knew it so; not when another member wrote on it since. Where it is then. */
  function rejoin(beat: Beat): { voice: Shared; at: string } | undefined {
    const { at, whole, pieces, ...cut } = beat.cut!;
    const voice = current(cut.voice);
    const [first] = pieces.keys();
    if (voice === undefined || first === undefined) return undefined;
    const now = heldNow(voice, first);
    if (first === at ? !isMap(now) || now.map !== beat.map || lasting(now) !== lasting(pieces.get(at)) : heldNow(voice, at) !== undefined || !reads(now, pieces.get(first))) return undefined;
    for (const [piece, left] of pieces) if (piece !== at && reads(heldNow(voice, piece), left)) voice.delete(piece);
    if (first !== at) voice.set(at, made(whole));
    else for (const name of LENGTH) beat.map.set(name, valueOf(whole.fields.get(name)));
    return { voice, at };
  }

  /** A note of a beat was put back: the pieces cut from that beat, which are tied to it, have it so too, unless another member wrote on them since. */
  function changePieces(notes: Shared, key: string): void {
    const { cut } = beatOf(notes._item!.parent as Shared);
    const voice = cut && current(cut.voice);
    if (cut === undefined || voice === undefined || !cut.pieces.has(cut.at)) return;
    const note = valueOf(heldNow(notes, key));
    for (const [piece, left] of cut.pieces) {
      const now = heldNow(voice, piece);
      const its = isMap(now) ? now.fields.get("notes") : undefined;
      if (piece === cut.at || !isMap(its) || its.fields.size === 0 || !reads(now, left)) continue;
      if (note === undefined) its.map.delete(key);
      else its.map.set(key, { ...note, tie: true });
      cut.pieces.set(piece, heldNow(voice, piece));
    }
  }

  /** Say that undoing takes a bar or a part out of the score, and what the member saw in it. */
  function takeOut(item: Shared, step: string, mark: Pick<OutMark, "out">): void {
    writeOutMark(item, step, { ...mark, seen: seenIn(doc, item) });
    takenOut.set(item, step);
  }

  /** Whether nobody has a beat in a bar or a part: its music was divided into others. */
  const isEmpty = (item: Shared): boolean => [...holding(item).fields.values()].every((field) => !isMap(field) || [...field.fields.values()].every((voice) => !isMap(voice) || voice.fields.size === 0));
  /** Say of all that took a bar out before that what this member wrote in it since goes with it. */
  function goesWith(item: Shared): void {
    const own = doc.clientID;
    const wrote = seenIn(doc, item)[own] ?? 0;
    const marks = item.get(OUT) as Y.Map<OutMark | null>;
    for (const [step, mark] of [...marks]) if (mark?.seen !== undefined && (mark.seen[own] ?? 0) < wrote) marks.set(step, { ...mark, seen: { ...mark.seen, [own]: wrote } });
  }
  /** Whether a change to a mark is no more than that. */
  const isOnlySeen = ({ before, after }: Change): boolean => before !== undefined && after !== undefined && (valueOf(before) as OutMark | null)?.out === (valueOf(after) as OutMark | null)?.out;

  /**
   * Take back what a step did to whether a bar or a part is in the score: its own mark, so that what
   * other steps said goes on. One the step took out is back, though another took it out at the same
   * moment; one it put in and undo takes out, or dividing music again, says what the member saw in it
   * (`putBackWritten`). Where another said otherwise since, that goes on, and what the step said is
   * gone: nobody could take it back once they undid theirs.
   */
  function takeBackMark(item: Shared, step: string, before: Held | undefined, { was, is }: Move, effect: "undo" | "redo"): void {
    const marks = item.get(OUT) as Y.Map<OutMark>;
    if (isInScore(item) !== is) {
      if (marks.get(step)?.out === isInScore(item)) marks.delete(step);
      return;
    }
    const mark = valueOf(before) as OutMark | undefined;
    const out = mark?.out;
    // One that made no difference, as another's stood over it, goes back under that.
    if (was === is && mark !== undefined) marks.set(step, mark);
    else if (out !== undefined) writeOutMark(item, step, { out });
    else marks.delete(step);
    if (was === is || isInScore(item)) return;
    if (was) writeOutMark(item, step, { out: false });
    else if (effect === "undo" || mark?.seen !== undefined) takeOut(item, step, { ...(out !== undefined && { out }) });
  }

  /**
   * Put back what was there before some changes, in the transaction of the step, but where another
   * member wrote since: that stays. So does a beat the step made that they put a note on or said
   * something of, without what the step wrote on it. What comes back gives way to the beats written
   * since in its time, so that a bar is no fuller than it was. `ours` says which notes the step
   * being taken back wrote. A bar or a part the step put in the score that another member wrote in
   * stays, with what the step wrote there and the ties and the pickup its coming changed; only what
   * the step took away in it comes back. Whether there is one. `isLater` says whether later steps of
   * this member wait: what they wrote is not as it will be.
   */
  function takeBack({ changes, stood, emptied, moved }: Changes, effect: "undo" | "redo", ours: (map: Shared, key: string) => boolean, isLater: boolean): boolean {
    const kept = [...moved].flatMap(([item, { held }]) => (held !== undefined && isInScore(inPlaceOf(item)) && writtenSince(holding(inPlaceOf(item)), held) ? [inPlaceOf(item)] : []));
    const barStays = kept.some((item) => item._item!.parent === bars);
    /** Take back whether the bars and the parts are in the score, those the step put in or those it took out. */
    const takeBackMoves = (cameIn: boolean): void => {
      for (const change of changes) {
        const { on, key, before, after } = change;
        const added = (on === bars || on === parts) && isMap(after) ? after.map : undefined;
        const its = added ?? markedBy(on);
        const move = its && moved.get(its);
        const item = its && inPlaceOf(its);
        if (item === undefined || move === undefined || (move.is && !move.was) !== cameIn || item._item!.deleted || kept.includes(item)) continue;
        if (added === undefined && isOnlySeen(change)) continue;
        if (added === undefined) takeBackMark(item, key, before, move, effect);
        else if (isInScore(item)) takeOut(item, newId(), { out: true });
      }
    };
    // What a step wrote in what it put in the score is taken back while it is there.
    takeBackMoves(false);
    /** The beats brought back, and those given their length back, by voice. */
    const back = new Map<Shared, Map<string, "beat" | "length">>();
    const comesBack = (voice: Shared, at: string, what: "beat" | "length") => back.set(voice, (back.get(voice) ?? new Map<string, "beat" | "length">()).set(at, back.get(voice)?.get(at) ?? what));
    for (const change of changes) {
      const spot = beatIn(change);
      const beat = spot && beatOf(spot.map);
      if (beat?.cut === undefined || stood.get(spot!.voice)?.after.get(spot!.at) !== lasting(beat.cut.whole)) continue;
      const joined = rejoin(beat);
      if (joined !== undefined) comesBack(joined.voice, joined.at, beat.cut.pieces.has(joined.at) ? "length" : "beat");
    }
    /** The beats that last as long as the step left them. That is one thing: another's dot is not left on this one's value. */
    const lasted = new Map<Shared, boolean>();
    /** Whether any of the notes the step put on a beat is still there, or it is still the rest the step made of it, by the beat's map. */
    const played = new Map<Shared, boolean>();
    for (const { on, key, after } of changes) {
      const map = current(on);
      const as = map !== undefined && asLeft(map, key, after);
      if (isLength(on, key)) lasted.set(on, lasted.get(on) !== false && as);
      if (!isNotes(on) || (after === undefined && !emptied.has(on))) continue;
      const beat = on._item!.parent as Shared;
      played.set(beat, played.get(beat) === true || (emptied.has(on) ? map?.size === 0 : as));
    }
    /** The time of the beats others took those notes from, or put their own on: what the step left of them after those stays. */
    const over = [...played].flatMap(([beat, still]) => {
      const voice = voiceAround(beat)!;
      const at = beat._item!.parentSub!;
      return still ? [] : [{ beat, voice, from: positionOf(at)!, to: positionOf(at)! + unitsOf(stood.get(voice)?.before.get(at)) }];
    });
    /** The beat before the step that a position was in the time of, but not at the start of. */
    const wholeAt = (voice: Shared, key: string): { at: string; from: number } | undefined => {
      const units = positionOf(key) ?? 0;
      return [...(stood.get(voice)?.before ?? [])].map(([at, lasts]) => ({ at, from: positionOf(at) ?? 0, lasts: unitsOf(lasts) })).find(({ from, lasts }) => from < units && from + lasts > units);
    };
    /** Whether what the step wrote on a beat is still there, or the rest it left of that beat after it is: the beat comes back as long as it was, whatever another made of the length of what the step wrote. */
    const isWrittenOver = (beat: Shared): boolean => {
      const voice = voiceAround(beat)!;
      return played.get(beat) === true || [...(stood.get(voice)?.rests ?? [])].some((key) => wholeAt(voice, key)?.at === beat._item!.parentSub);
    };
    /** Whether a place holds the rest the step left of a beat, after what another wrote in the time of that beat since: they wrote over the beat too, and that stays of it. */
    const isAfterTheirs = ({ on, key }: Change): boolean => {
      const lengths = stood.get(on);
      const whole = lengths?.rests.has(key) ? wholeAt(on, key) : undefined;
      return whole !== undefined && [...(current(on)?.keys() ?? [])].some((at) => !lengths!.before.has(at) && !lengths!.after.has(at) && positionOf(at)! > whole.from && positionOf(at)! < positionOf(key)!);
    };
    /** Whether a change is as the step left it. */
    const standing = (change: Change): boolean => {
      const { on, key, before, after } = change;
      const map = current(on);
      if (map === undefined || map._item?.deleted) return false;
      // That a division left a beat behind is of that division alone, whatever is on the beat.
      if (saysMoved(key)) return asLeft(map, key, after);
      if (over.some(({ beat }) => beat === on || beat === on._item?.parent)) return false;
      if (before === undefined && over.some(({ voice, from, to }) => voice === on && positionOf(key)! > from && positionOf(key)! < to)) return false;
      if (isAfterTheirs(change)) return false;
      return isLength(on, key) ? lasted.get(on) === true || isWrittenOver(on) : asLeft(map, key, after);
    };
    /** The beats that stay for what others wrote on them, by the map of each: what comes back gives way to them too. */
    const theirs = new Set<Shared>();
    /** Where notes are tied over the end of bars that may not all go, or are to be again, or come back though others took off the ties of those in their place: they are untied when nothing before them goes on. */
    const tied: Spot[] = [];
    /** Whether the step was one on whole bars, which takes ties off only because of those. */
    const isOnBars = moved.size > 0 || changes.some(({ on }) => on._item?.parent === bars);
    /** Whether another divided the music at the same moment, and left the beat of a change behind too: it stays so until they undo that. */
    const isLeftToo = (change: Change): boolean => {
      const beat = beatIn(change)?.map;
      return beat !== undefined && !saysMoved(change.key) && [...beat.keys()].some((name) => saysMoved(name) && !changes.some(({ on, key }) => on === beat && key === name));
    };
    /** Whether a division left a beat behind on which nobody wrote since: it is no beat until its mark goes. */
    const isAway = (beat: Shared): boolean => heldNow(voiceAround(beat)!, beat._item!.parentSub!) === undefined;
    const taking = changes.filter((each) => standing(each) && !isLeftToo(each));
    /** Those that are beats again: told before anything is put back on them. */
    const again = new Set(taking.filter(({ on, key, before }) => before === undefined && saysMoved(key) && voiceAround(on) !== undefined && isAway(on)));
    for (const change of taking) {
      const { on, key, before, after } = change;
      const map = current(on)!;
      const there = heldNow(map, key);
      const voice = isVoice(map);
      // The bars, the parts and the places in them stay, whoever made them: marks say what is in the score.
      if (markedBy(on) !== undefined || (!voice && isMap(there))) continue;
      if (after !== undefined && itemsAround(change).some((item) => item !== undefined && kept.includes(item))) continue;
      if (barStays) {
        if (key === "anacrusis") continue;
        if (isNotes(map) && isTieOnly(change)) {
          tied.push(spotOf(pathOf(map).keys));
          continue;
        }
      }
      if (isMap(there) && isMap(after)) {
        const said = saidOn(there.map, before, after);
        const own = said.filter((each) => asLeft(each.map, each.key, each.left));
        if (own.length < said.length || (before !== undefined && notesOf(after) > 0 && notesOf(there) === 0)) {
          // What was on it before the step too is not the step's.
          for (const each of own) if (!reads(each.before, each.left)) each.map.delete(each.key);
          theirs.add(there.map);
          continue;
        }
        // The rest of a note the step wrote over is not the step's own: another who wrote before it, or gave it another length, goes on from it.
        if (stood.get(on)?.rests.has(key) && !reads(there, after)) {
          theirs.add(there.map);
          continue;
        }
      }
      if (before !== undefined) {
        if (voice && !reads(there, after)) tied.push(spotOf([...pathOf(map).keys, key]));
        if (isOnBars && isNotes(map) && isTieOnly(change)) tied.push(spotOf(pathOf(map).keys));
        // A note goes back to what it was, but its tie stays off when that is all others did to it.
        map.set(key, isUntied(valueOf(there), valueOf(after)) ? withoutTie(valueOf(before)) : made(before));
      } else if (there !== undefined) map.delete(key);
      if (voice && before !== undefined) comesBack(map, key, "beat");
      if (again.has(change)) comesBack(voiceAround(map)!, map._item!.parentSub!, "beat");
      if (isNotes(map)) changePieces(map, key);
      if (isLength(map, key)) comesBack(voiceAround(map)!, map._item!.parentSub!, "length");
    }
    for (const [on, { before, after }] of stood) {
      const voice = current(on);
      const beats = voice && back.get(voice);
      if (beats === undefined) continue;
      /** Whether a beat that did not come back is another's: it is not as before the step, or is again though the step took it away. */
      const isSince = (at: string): boolean => {
        const now = lasting(heldNow(voice!, at));
        return !beats.has(at) && (now !== before.get(at) || now !== after.get(at));
      };
      letGiveWay(voice!, beats, [...voice!.keys()].filter((at) => theirs.has(voice!.get(at) as Shared) || isSince(at)), ours);
    }
    takeBackMoves(true);
    for (const item of [...moved.keys()].map(inPlaceOf)) if (!isInScore(item) && isEmpty(item)) goesWith(item);
    // Where later steps wait, the note one goes on from may be as they left it: out of the score its tie shows nowhere yet.
    const isShown = ({ partId, barId }: Spot): boolean => [parts.get(partId), bars.get(barId)].every(isInScore);
    dropLooseTies(doc, isLater ? tied.filter(isShown) : tied);
    return kept.length > 0;
  }

  /**
   * Take the music a division put in the bars it added out of them, but what another wrote there:
   * it is in the bars there were again. The beats are left behind, as those of any bar a division
   * takes away, so that a bar another wrote in too late to be seen comes back with only that.
   */
  function emptyAdded({ moved }: Changes, division: string): void {
    const mapsIn = (held: Held | undefined): [string, HeldMap][] => (isMap(held) ? [...held.fields].filter((field): field is [string, HeldMap] => isMap(field[1])) : []);
    for (const [, voice] of [...moved.values()].flatMap(({ held }) => mapsIn(held)).flatMap(([, part]) => mapsIn(part))) {
      for (const [at, left] of mapsIn(voice)) {
        const now = heldNow(voice.map, at);
        if (!isMap(now)) continue;
        const said = saidOn(now.map, undefined, left);
        const own = said.filter((each) => asLeft(each.map, each.key, each.left));
        for (const each of own) each.map.delete(each.key);
        if (own.length < said.length) continue;
        for (const name of ["grace", "slur"]) now.map.delete(name);
        now.map.set(leftBy(division), true);
      }
    }
  }

  /** Let beats that came back give way to those others wrote since (`giveWay`), and remember what is left of each. */
  function letGiveWay(voice: Shared, back: ReadonlyMap<string, "beat" | "length">, since: readonly string[], ours: (map: Shared, key: string) => boolean): void {
    if (since.length === 0) return;
    const wholes = new Map([...back.keys()].map((at) => [at, heldNow(voice, at)]));
    const [partId, , barId, key] = pathOf(voice).keys;
    const gave = giveWay(doc, { partId: partId!, barId: barId!, voice: key! }, back, new Set(since), (notes, note) => ours(notes as Shared, note));
    for (const [at, pieces] of gave) {
      const whole = wholes.get(at);
      if (isMap(whole)) beatOf(whole.map).cut = { voice, at, whole, pieces: new Map(pieces.map((piece) => [piece, heldNow(voice, piece)])) };
    }
  }

  /** What some changes, one after the other, did in all: the second digit of a fret may be the fret there was. */
  function netOf(made: readonly Changes[]): Change[] {
    const net = new Map<Shared, Map<string, Change>>();
    for (const change of made.flatMap(({ changes }) => changes)) {
      const keys = net.get(change.on) ?? new Map<string, Change>();
      net.set(change.on, keys.set(change.key, { ...change, before: (keys.get(change.key) ?? change).before }));
    }
    return [...net.values()].flatMap((keys) => [...keys.values()]);
  }
  /** Whether some changes left the score any different: a bar or a part that others hold in it, or out of it, is not. */
  const differs = (made: readonly Changes[]): boolean =>
    netOf(made).some(({ on, before, after }) => markedBy(on) === undefined && on !== divisions && !reads(before, after)) || made.some(({ moved }) => [...moved.values()].some(({ was, is }) => was !== is));

  /** Whether all a step did is as it left it. */
  function isWhole(made: readonly Changes[]): boolean {
    const isLeft = ({ on, key, after }: Change): boolean => {
      const map = current(on);
      return map !== undefined && !map._item?.deleted && (markedBy(on) !== undefined || asLeft(map, key, after));
    };
    const isThere = ([item, { is, held }]: [Shared, Move]): boolean => isInScore(inPlaceOf(item)) === is && (held === undefined || !writtenSince(holding(inPlaceOf(item)), held));
    return netOf(made).every(isLeft) && made.every(({ moved }) => [...moved].every(isThere));
  }

  /**
   * Whether a step cannot be taken back now, but may be later: another member restored a version
   * over what it did, and has not undone that; or all it did is in bars and parts out of the score.
   * What was undone is done again only on the version it was undone on. And either only in the bars
   * the music was in then: another divided it since, or undid what they had divided; that is all the
   * same to a step on whole bars.
   */
  function isWaiting({ made, under, bars, within, onBars }: Step<Place>, effect: "undo" | "redo"): boolean {
    const division = lastDivision(doc, bars);
    if (division?.id !== within?.id && !(onBars && (division?.at ?? 0) < (within?.at ?? 0))) return true;
    const now = lastRestore(doc);
    if ((effect === "undo" ? now > under : now !== under) && !isWhole(made)) return true;
    return !made.some(({ changes }) => changes.some(isSeen));
  }
  /** A step that some changes were made in. */
  function stepOf(made: Changes[]): Step<Place> {
    const inBars = new Set(made.flatMap(({ changes }) => changes.flatMap(itemsAround)).filter((item): item is Shared => item?._item?.parent === bars));
    /** Whether a change is to the music of a bar that was there: more than the ties that go with those before it. */
    const isMusic = ({ moved }: Changes, change: Change): boolean => (isVoice(change.on) || beatIn(change) !== undefined) && !isTieOnly(change) && !itemsAround(change).some((item) => item && moved.get(item)?.held !== undefined);
    const onBars = made.every((each) => !each.changes.some((change) => isMusic(each, change)));
    return { made, under: lastRestore(doc), bars: inBars, within: lastDivision(doc, inBars), onBars };
  }
  /** Where the last step that is not waiting is; -1 for none. */
  function nextOf(steps: readonly Step<Place>[], effect: "undo" | "redo"): number {
    let next = steps.length - 1;
    while (next >= 0 && isWaiting(steps[next]!, effect)) next--;
    return next;
  }

  /**
   * Take back the last step that is not waiting and still changes something; one that others left
   * nothing of is passed over. One that would only take away what others wrote in is used up, and no
   * other is taken instead: what was undone before it can still be done again. Music it divided that
   * others wrote in is divided again as it was, with what they wrote (`divideBack`). The places it kept.
   */
  function take(effect: "undo" | "redo"): Pick<Step<Place>, "places" | "division"> | undefined {
    const [from, to] = effect === "undo" ? [undoable, redoable] : [redoable, undoable];
    for (let next = nextOf(from, effect); next >= 0; next = nextOf(from, effect)) {
      const [{ made, places, division }] = from.splice(next, 1) as [Step<Place>];
      taken = null;
      let stays = false;
      let divided: Division | undefined;
      const start = Y.getState(doc.store, doc.clientID);
      const ours = (map: Shared, key: string): boolean => {
        const id = itemNow(map, key)?.id;
        return id?.client === doc.clientID && id.clock >= start;
      };
      doc.transact(() => {
        divided = division && divideBack(doc, division, isWhole(made));
        if (divided !== undefined) return addBarsTo(from, division!, divided);
        if (division !== undefined) for (const each of made) emptyAdded(each, division.id);
        for (const each of [...made].reverse()) stays = takeBack(each, effect, ours, from.length > next) || stays;
      }, TAKING);
      if (stays) othersWrote();
      const did = taken as Changes | null;
      if (did !== null && (differs([did]) || !differs(made))) {
        const step = { ...stepOf([did]), ...(places && { places }), division: divided ?? (division && turnedRound(doc, division)) };
        to.push(step);
        return step;
      }
      if (stays) return undefined;
    }
    return undefined;
  }

  /** Bars more than those a division goes back to, which its music needs with what others wrote in it, are among the bars the last step before it had divided too. */
  function addBarsTo(steps: readonly Step<Place>[], { was }: Division, { is }: Division): void {
    const end = was.bars.at(-1)!.id;
    const step = [...steps].reverse().find(({ division }) => division?.is.bars.some(({ id }) => id === end));
    if (step?.division === undefined) return;
    const { bars } = step.division.is;
    const next = bars.findIndex(({ id }) => id === end) + 1;
    step.division = { ...step.division, is: { ...step.division.is, bars: [...bars.slice(0, next), ...is.bars.slice(was.bars.length), ...bars.slice(next)] } };
  }

  let told: HistoryState = { canUndo: false, canRedo: false };
  const state = (): HistoryState => ({ canUndo: nextOf(undoable, "undo") >= 0, canRedo: nextOf(redoable, "redo") >= 0 });
  const tell = (): void => {
    const now = state();
    if (now.canUndo === told.canUndo && now.canRedo === told.canRedo) return;
    told = now;
    for (const listener of listeners) listener(now);
  };

  /** After a change of another member's: what it did to the beats of steps, whether it put back what undo took out, and which steps wait. */
  function followOthers(transaction: Y.Transaction): void {
    if (undoable.length + redoable.length > 0) follow(takenAway(transaction), away);
    for (const [item, step] of takenOut) {
      if (!isInScore(item)) continue;
      takenOut.delete(item);
      // One the server dropped for good has no marks any more.
      const marks = item.get(OUT) as Y.Map<OutMark> | undefined;
      if (marks?.get(step)?.out === false) othersWrote();
    }
    tell();
  }

  /** After each change of this member's: a new step, unless it joins the one before. */
  const record = (transaction: Y.Transaction): void => {
    if (transaction.origin !== LOCAL && transaction.origin !== TAKING) {
      if (transaction.changed.size > 0) followOthers(transaction);
      return;
    }
    const did = changesOf(transaction);
    // One this member brought back is no news to them.
    for (const [item, { is }] of did.moved) if (is) takenOut.delete(item);
    follow(did.changes.flatMap(({ before }) => beatsIn(before)), new Map());
    if (did.changes.length === 0) return;
    if (transaction.origin === TAKING) {
      taken = did;
      return;
    }
    const last = joining ? undoable.at(-1) : undefined;
    if (last === undefined) undoable.push(stepOf([did]));
    else last.made.push(did);
    redoable.length = 0;
    tell();
  };
  doc.on("afterTransaction", record);

  return {
    state,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    step(effect) {
      const { places, division } = take(effect) ?? {};
      tell();
      if (places === undefined) return null;
      return { ...(effect === "undo" ? { from: places.after, to: places.before } : { from: places.before, to: places.after }), division };
    },
    keep(run) {
      const last = undoable.at(-1);
      const places = run();
      const step = undoable.at(-1);
      fresh = step !== last;
      if (places === null || step === undefined || !fresh) return;
      step.places = { before: places.before, after: places.after };
      step.division = places.division;
    },
    join(change) {
      joining = fresh;
      try {
        change();
      } finally {
        joining = false;
      }
    },
    destroy() {
      doc.off("afterTransaction", record);
      listeners.clear();
    },
  };
}
