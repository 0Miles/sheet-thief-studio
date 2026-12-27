// Undo and redo of what this member did (docs/adr/0001; docs/spec/commands.md, section 8): each
// change of theirs is a step of its own, told by the session and not by the clock. A step remembers
// where it was typed, so that undoing it goes back there. It holds what the score had before it and
// after it: taking it back puts back what was there, but where another member wrote since; notes they
// took away or wrote over are theirs, and nothing older comes back in their place. Yjs's own
// UndoManager knows whose an item is, not what a beat is: it writes over what others put on one, and
// loses its way in what they took away.
import { barsOf, type BeatDuration, giveWay, lengthOf, LOCAL, metaOf, partsOf, positionOf, type Tuplet } from "@studio/score-model";
import * as Y from "yjs";

/** Whether there is a step to undo, and one to redo. */
export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

export interface History<Place> {
  state(): HistoryState;
  /** Called each time there comes or ceases to be a step to undo or to redo. */
  onChange(listener: (state: HistoryState) => void): () => void;
  /** Undo or redo a step. Where typing was after it and goes back to, before it; the other way round for a redo. Null when nobody kept that, or there was no step. */
  step(effect: "undo" | "redo"): { from: Place; to: Place } | null;
  /** Run a command, and keep where typing was before and after it with the step it made, if it made one; `places` null keeps nothing. */
  keep(run: () => { before: Place; after: Place } | null): void;
  /** Run a change that joins the step of the one before it: the second digit of a fret. */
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

/** A voice brought back with beats another member wrote since in it: which beats came back, and which are theirs. */
interface Mixed {
  keys: readonly string[];
  back: string[];
  since: string[];
}

/** What one transaction did at a key of a map that was there before it: undefined for nothing there. */
interface Change {
  on: Shared;
  key: string;
  before: Held | undefined;
  after: Held | undefined;
}

/** How long the beats of a voice last, by position (`lasting`). */
type Lengths = ReadonlyMap<string, string>;

/** What one transaction did, how long the beats of the voices it wrote in lasted before it, and after it, and the notes maps it left empty. */
interface Changes {
  changes: Change[];
  stood: Map<Shared, { before: Lengths; after: Lengths }>;
  emptied: Set<Shared>;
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
  pieces: ReadonlyMap<string, Held | undefined>;
}

interface Step<Place> {
  /** One, but for a change that joined it. */
  made: Changes[];
  places?: { before: Place; after: Place };
}

/** What a map holds at a key, down to the last field, by the item that says so there; undefined for none. The score is made of nothing but maps and plain values. */
function heldAt(itemAt: (map: Shared, key: string) => Y.Item | null, map: Shared, key: string): Held | undefined {
  const content = itemAt(map, key)?.content;
  if (content === undefined) return undefined;
  if (!(content instanceof Y.ContentType)) return { value: content.getContent().at(-1) };
  const inside: unknown = content.type;
  if (!(inside instanceof Y.Map)) return undefined;
  const fields = [...inside._map.keys()].flatMap((name): [string, Held][] => {
    const field = heldAt(itemAt, inside as Shared, name);
    return field === undefined ? [] : [[name, field]];
  });
  return { map: inside as Shared, fields: new Map(fields) };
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

/** Whether two moments of a key read the same, though its maps may be others. */
function reads(a: Held | undefined, b: Held | undefined): boolean {
  if (!isMap(a) || !isMap(b)) return !isMap(a) && !isMap(b) && (a === undefined) === (b === undefined) && sameValue(a?.value, b?.value);
  return a.fields.size === b.fields.size && [...a.fields].every(([name, held]) => b.fields.has(name) && reads(held, b.fields.get(name)));
}

/** A map in the score, and the keys down to it from the top; undefined for none there. */
function mapAt(top: unknown, keys: readonly string[]): Shared | undefined {
  const map = keys.reduce((around, key) => (around instanceof Y.Map ? (around as Shared).get(key) : undefined), top);
  return map instanceof Y.Map ? (map as Shared) : undefined;
}

/** The map a map is in, and the keys down to it from the top of the score; that of a voice has four: its part, "content", its bar, its voice. */
function pathOf(map: Shared): { top: unknown; keys: string[] } {
  const keys: string[] = [];
  let top: Y.AbstractType<unknown> = map as Y.AbstractType<unknown>;
  for (; top._item !== null; top = top._item.parent as Y.AbstractType<unknown>) keys.unshift(top._item.parentSub ?? "");
  return { top, keys };
}

/** What says how long a beat lasts. */
const LENGTH: readonly string[] = ["value", "dots", "tuplet"];
/** The fields of a beat that say nothing without its notes, or how long they last: written by another member, they hold no beat. */
const WITH_THE_NOTES: readonly string[] = [...LENGTH, "notes", "grace", "slur"];

/** How long what stands at a position lasts, to compare. */
const lasting = (beat: Held | undefined): string => JSON.stringify(isMap(beat) ? LENGTH.map((name) => valueOf(beat.fields.get(name)) ?? null) : null);

/** That length in units (`lengthOf`); 0 for no beat. */
function unitsOf(lasts: string | undefined): number {
  const [value, dots, tuplet] = (JSON.parse(lasts ?? "null") ?? []) as [BeatDuration["value"]?, BeatDuration["dots"]?, Tuplet?];
  return value === undefined ? 0 : lengthOf({ value, dots: dots ?? 0, ...(tuplet && { tuplet }) });
}

export function createHistory<Place>(doc: Y.Doc): History<Place> {
  // The title of the score is undone too.
  const tops: unknown[] = [barsOf(doc), partsOf(doc), metaOf(doc)];
  const undoable: Step<Place>[] = [];
  const redoable: Step<Place>[] = [];
  const listeners = new Set<(state: HistoryState) => void>();
  /** The origin of the transactions that take steps back. */
  const TAKING = {};
  let joining = false;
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
  /** Beats of steps that others took away, as they were then: brought back, they are the same. */
  const away = new Map<Beat, HeldMap>();

  /** Whether a map is a voice of the score, whose keys are positions. */
  const isVoice = (map: Shared): boolean => {
    const { top, keys } = pathOf(map);
    return top === partsOf(doc) && keys.length === 4 && keys[1] === "content";
  };
  /** What a map is now. A beat, and its notes, are followed from map to map (`Beat`); a voice, a bar, a part is whatever is in its place. */
  function current(map: Shared): Shared | undefined {
    if (!map._item?.deleted) return map;
    if (voiceAround(map) !== undefined) return beatOf(map).map;
    const around = map._item.parent as Shared;
    if (voiceAround(around) !== undefined) return mapAt(beatOf(around).map, [map._item.parentSub!]);
    const { top, keys } = pathOf(map);
    return mapAt(top, keys);
  }

  /** The voice whose beat a map is; undefined for any other map. */
  const voiceAround = (map: Shared): Shared | undefined => {
    const around = map._item?.parent;
    return around instanceof Y.Map && isVoice(around as Shared) ? (around as Shared) : undefined;
  };

  /** Whether a map holds the notes of a beat. */
  const isNotes = (map: Shared): boolean => map._item?.parentSub === "notes" && voiceAround(map._item.parent as Shared) !== undefined;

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

  function changesOf(transaction: Y.Transaction): Changes {
    const before = itemBefore(transaction);
    const changes: Change[] = [];
    const stood: Changes["stood"] = new Map();
    const emptied: Changes["emptied"] = new Set();
    for (const [type, keys] of transaction.changed) {
      const on: unknown = type;
      if (!(on instanceof Y.Map) || !tops.includes(pathOf(on as Shared).top)) continue;
      const map = on as Shared;
      for (const key of keys) if (key !== null) changes.push({ on: map, key, before: heldAt(before, map, key), after: heldNow(map, key) });
      if (isNotes(map) && map.size === 0) emptied.add(map);
      const voice = isVoice(map) ? map : voiceAround(isNotes(map) ? (map._item!.parent as Shared) : map);
      if (voice !== undefined && !stood.has(voice)) stood.set(voice, { before: lengthsOf(before, voice), after: lengthsOf(itemNow, voice) });
    }
    for (const change of changes) {
      const beat = beatIn(change);
      if (beat !== undefined) beatOf(beat.map);
      if (isVoice(change.on) && isMap(change.before)) beatOf(change.before.map);
    }
    return { changes, stood, emptied };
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
      if (!(on instanceof Y.Map) || pathOf(on as Shared).top !== partsOf(doc)) return [];
      return [...keys].flatMap((key) => (key === null ? [] : beatsIn(heldAt(before, on as Shared, key))));
    });
  }

  /** After a transaction, the beats it took away that are there again, whoever put them there, reading as they did: they are the beats the steps wrote. */
  function follow(taken: readonly [Beat, HeldMap][], among: Map<Beat, HeldMap>): void {
    for (const [beat, held] of taken) if (beat.map._item?.deleted) among.set(beat, held);
    for (const [beat, held] of among) {
      if (beat.map._item?.deleted) {
        const { top, keys } = pathOf(beat.map);
        const around = mapAt(top, keys.slice(0, -1));
        const now = around && heldNow(around, keys.at(-1)!);
        if (!isMap(now) || !reads(now, held)) continue;
        if (beats.has(now.map)) {
          beat.into = beatOf(now.map);
          beat.into.cut ??= beat.cut;
        } else beats.set((beat.map = now.map), beat);
      }
      among.delete(beat);
    }
  }

  /** Whether what is at a key is what this member's step left there, or reads the same: a beat, or as it was brought back since; any other map, whatever others wrote in it. */
  function asLeft(map: Shared, key: string, left: Held | undefined): boolean {
    const now = heldNow(map, key);
    if (!isMap(now) || !isMap(left)) return reads(now, left);
    return !isVoice(map) || now.map === beatOf(left.map).map || reads(now, left);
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

  /** The notes and the marks on a beat, those another member may hold it with: where each is, and what a step left there. */
  function saidOn(beat: Shared, left: HeldMap): { map: Shared; key: string; left: Held | undefined }[] {
    const notes = beat.get("notes");
    const leftNotes = left.fields.get("notes");
    return [
      ...[...beat.keys()].filter((name) => !WITH_THE_NOTES.includes(name)).map((key) => ({ map: beat, key, left: left.fields.get(key) })),
      ...(notes instanceof Y.Map ? [...notes.keys()].map((key) => ({ map: notes as Shared, key, left: isMap(leftNotes) ? leftNotes.fields.get(key) : undefined })) : []),
    ];
  }

  /** The notes a beat has. */
  const notesOf = (beat: Held | undefined): number => {
    const notes = isMap(beat) ? beat.fields.get("notes") : undefined;
    return isMap(notes) ? notes.fields.size : 0;
  };

  /**
   * What a part or a bar put in the place of another becomes: what was there before, but where
   * another member wrote since. `mixed` is told of each voice that has beats of both.
   */
  function merged(keys: readonly string[], before: Held | undefined, after: Held | undefined, now: Held | undefined, mixed: Mixed[]): Held | undefined {
    if (reads(now, after)) return before;
    // A beat is one thing: another's note is not left on what was there before.
    if (!isMap(before) || !isMap(after) || !isMap(now) || keys.length === 5) return now;
    const names = [...new Set([...before.fields.keys(), ...now.fields.keys()])];
    const fields = new Map(names.flatMap((name): [string, Held][] => {
      const field = merged([...keys, name], before.fields.get(name), after.fields.get(name), now.fields.get(name), mixed);
      return field === undefined ? [] : [[name, field]];
    }));
    if (keys.length === 4) {
      const written = names.filter((at) => fields.has(at) && !reads(before.fields.get(at), now.fields.get(at)));
      const isTheirs = (at: string) => fields.get(at) === now.fields.get(at);
      mixed.push({ keys, back: written.filter((at) => !isTheirs(at)), since: written.filter(isTheirs) });
    }
    return { map: before.map, fields };
  }

  /** Make a beat that gave way whole again, for a step that knew it so; not when another member wrote on it since. Where it is then. */
  function rejoin(beat: Beat): { voice: Shared; at: string } | undefined {
    const { at, whole, pieces, ...cut } = beat.cut!;
    const voice = current(cut.voice);
    const [first] = pieces.keys();
    if (voice === undefined || first === undefined) return undefined;
    const now = heldNow(voice, first);
    if (first === at ? !isMap(now) || now.map !== beat.map || lasting(now) !== lasting(pieces.get(at)) : voice.has(at) || !reads(now, pieces.get(first))) return undefined;
    for (const [piece, left] of pieces) if (piece !== at && reads(heldNow(voice, piece), left)) voice.delete(piece);
    if (first !== at) voice.set(at, made(whole));
    else for (const name of LENGTH) beat.map.set(name, valueOf(whole.fields.get(name)));
    return { voice, at };
  }

  /**
   * Put back what was there before some changes, in the transaction of the step, but where another
   * member wrote since: that stays. So does a beat the step made that they put a note on or said
   * something of, without what the step wrote on it. What comes back gives way to the beats written
   * since in its time, so that a bar is no fuller than it was. `ours` says which notes the step
   * being taken back wrote.
   */
  function takeBack({ changes, stood, emptied }: Changes, ours: (map: Shared, key: string) => boolean): void {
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
    /** Whether a change is as the step left it. */
    const standing = ({ on, key, before, after }: Change): boolean => {
      const map = current(on);
      if (map === undefined || map._item?.deleted) return false;
      if (over.some(({ beat }) => beat === on || beat === on._item?.parent)) return false;
      if (before === undefined && over.some(({ voice, from, to }) => voice === on && positionOf(key)! > from && positionOf(key)! < to)) return false;
      return isLength(on, key) ? lasted.get(on) === true : asLeft(map, key, after);
    };
    const mixed: Mixed[] = [];
    for (const { on, key, before, after } of changes.filter(standing)) {
      const map = current(on)!;
      const there = heldNow(map, key);
      const voice = isVoice(map);
      if (voice && isMap(there) && isMap(after)) {
        const said = saidOn(there.map, after);
        const own = said.filter((each) => asLeft(each.map, each.key, each.left));
        if (own.length < said.length || (before !== undefined && notesOf(after) > 0 && notesOf(there) === 0)) {
          for (const each of own) each.map.delete(each.key);
          continue;
        }
      }
      const put = voice || before === undefined ? before : merged([...pathOf(map).keys, key], before, after, there, mixed);
      if (put !== undefined) map.set(key, made(put));
      else if (there !== undefined) map.delete(key);
      if (voice && before !== undefined) comesBack(map, key, "beat");
      if (isLength(map, key)) comesBack(voiceAround(map)!, map._item!.parentSub!, "length");
    }
    for (const [on, { before }] of stood) {
      const voice = current(on);
      const beats = voice && back.get(voice);
      if (beats !== undefined) letGiveWay(voice!, beats, [...voice!.keys()].filter((at) => !beats.has(at) && lasting(heldNow(voice!, at)) !== before.get(at)), ours);
    }
    for (const { keys, back: ats, since } of mixed) letGiveWay(mapAt(partsOf(doc), keys)!, new Map(ats.map((at) => [at, "beat"])), since, ours);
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

  /** Whether what was done one after the other left the score any different: the second digit of a fret may be the fret there was. */
  const differs = (parts: readonly Changes[]): boolean => {
    const net = new Map<Shared, Map<string, Change>>();
    for (const change of parts.flatMap(({ changes }) => changes)) {
      const keys = net.get(change.on) ?? new Map<string, Change>();
      net.set(change.on, keys.set(change.key, { ...change, before: (keys.get(change.key) ?? change).before }));
    }
    return [...net.values()].some((keys) => [...keys.values()].some(({ before, after }) => !reads(before, after)));
  };

  /** Take back the last step that still changes something; one that others left nothing of is passed over. */
  function take(effect: "undo" | "redo"): Step<Place> | null {
    const [from, to] = effect === "undo" ? [undoable, redoable] : [redoable, undoable];
    for (let step = from.pop(); step !== undefined; step = from.pop()) {
      taken = null;
      const { made: parts, places } = step;
      const start = Y.getState(doc.store, doc.clientID);
      const ours = (map: Shared, key: string): boolean => {
        const id = itemNow(map, key)?.id;
        return id?.client === doc.clientID && id.clock >= start;
      };
      doc.transact(() => [...parts].reverse().forEach((part) => takeBack(part, ours)), TAKING);
      const did = taken as Changes | null;
      if (did === null || (!differs([did]) && differs(parts))) continue;
      to.push({ made: [did], ...(places && { places }) });
      return step;
    }
    return null;
  }

  let told: HistoryState = { canUndo: false, canRedo: false };
  const state = (): HistoryState => ({ canUndo: undoable.length > 0, canRedo: redoable.length > 0 });
  const tell = (): void => {
    const now = state();
    if (now.canUndo === told.canUndo && now.canRedo === told.canRedo) return;
    told = now;
    for (const listener of listeners) listener(now);
  };

  /** After each change of this member's: a new step, unless it joins the one before. */
  const record = (transaction: Y.Transaction): void => {
    if (transaction.origin !== LOCAL && transaction.origin !== TAKING) {
      if (undoable.length + redoable.length > 0) follow(takenAway(transaction), away);
      return;
    }
    const did = changesOf(transaction);
    follow(did.changes.flatMap(({ before }) => beatsIn(before)), new Map());
    if (did.changes.length === 0) return;
    if (transaction.origin === TAKING) {
      taken = did;
      return;
    }
    const last = joining ? undoable.at(-1) : undefined;
    if (last === undefined) undoable.push({ made: [did] });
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
      const places = take(effect)?.places;
      tell();
      if (places === undefined) return null;
      return effect === "undo" ? { from: places.after, to: places.before } : { from: places.before, to: places.after };
    },
    keep(run) {
      const last = undoable.at(-1);
      const places = run();
      const step = undoable.at(-1);
      if (places !== null && step !== undefined && step !== last) step.places = places;
    },
    join(change) {
      joining = true;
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
