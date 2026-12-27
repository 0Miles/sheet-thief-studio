// The marks of a score one at a time, as a member selects one on the page (docs/spec/commands.md,
// 5.10): which there are, as they are drawn, the beats each is on, and taking one away. A mark is
// named by where it is written and its kind, never by what drew it.
import type * as Y from "yjs";

import { setKeySig, setRepeat, setSection, setTempo, setVoltas } from "./bars";
import { type BeatChange, changeBeatsAt } from "./beatMarkings";
import type { Cursor, Selection } from "./cursor";
import { deleteTupletAt } from "./deleting";
import { linkReaches, slideGoesOn, tieContinues } from "./flags";
import { nearest, onNote, settleCursor } from "./navigation";
import { toggleNotesAt, type NoteToggle } from "./notes";
import { type BeatJSON, EXCLUSIVE_ARTICULATIONS, keySigsOf, type NoteJSON, type PartJSON, type PartKind, type ScoreJSON, staffAndVoiceOf, type VoiceAddress, voiceKey } from "./schema";
import { type FilledBeat, filledBeats, sameTuplet } from "./timedVoice";
import { withoutFields } from "./values";
import { lineOf, notesAt, readDrawn } from "./voices";

/** What is written on a bar, for every part. */
const BAR_MARKS = ["section", "tempo", "keySig", "timeSig", "repeatStart", "voltas", "repeatEnd"] as const;
/** What a beat holds; a fermata is on every staff at its time. */
const BEAT_MARKS = ["tuplet", "grace", "dynamic", "hairpin", "slur", "fermata", "text", "lyric", "stroke", "slap", "pop"] as const;
/** What a note holds, drawn once for all the notes of a beat that have it, but for those of `EACH_NOTE`. */
const NOTE_MARKS = ["tie", "staccato", "tenuto", "accent", "marcato", "legato", "slideIn", "slideOut", "bend", "vibrato", "letRing", "palmMute", "harmonic", "tap"] as const;

type BarMark = (typeof BAR_MARKS)[number];
type BeatMark = (typeof BEAT_MARKS)[number];
type NoteMark = (typeof NOTE_MARKS)[number];
export type MarkKind = "clef" | BarMark | BeatMark | NoteMark;

/** A place of a voice in a bar. */
type Place = VoiceAddress & { at: string };

/**
 * A mark drawn in a score. What goes over several beats (a slur, a hairpin, a line of palm mutes) is
 * one mark, named by the first of them; what is written on a bar by the start of that bar, in the
 * part and on the staff it was found on.
 */
export interface Mark extends Place {
  kind: MarkKind;
  /** The note it is on, of the kinds each note has its own of; left out for those of the whole beat. */
  key?: string;
}

const isIn = <T extends string>(kinds: readonly T[]): ((kind: string) => kind is T) => {
  const all: ReadonlySet<string> = new Set(kinds);
  return (kind): kind is T => all.has(kind);
};
export const isBarMark = isIn(BAR_MARKS);
export const isNoteMark = isIn(NOTE_MARKS);
/** Drawn on each note by itself. */
const isOfEachNote = isIn(["tie", "slideIn", "slideOut", "bend"]);
/** Drawn as one line over the beats in a row that have it. */
const isLine = isIn(["hairpin", "slur", "legato", "vibrato", "letRing", "palmMute", "harmonic"]);

/** The marks a part of a kind holds and the page does not show: alphaTab draws no slur nor articulation on a TAB, and drums have no key. */
const NOT_DRAWN: Partial<Record<PartKind, ReadonlySet<MarkKind>>> = {
  fretted: new Set(["slur", "staccato", "tenuto", "accent", "marcato", "keySig"]),
  percussion: new Set(["keySig"]),
};

/** Marks a beat or a note has one of: putting one on takes the place of another. */
const ONE_OF: readonly (readonly MarkKind[])[] = [EXCLUSIVE_ARTICULATIONS, ["slap", "pop"]];

/** The kinds of mark that take the place of one of a kind, itself first. */
const inPlaceOf = (kind: MarkKind): MarkKind[] => [kind, ...(ONE_OF.find((group) => group.includes(kind)) ?? []).filter((each) => each !== kind)];

/** Whether a change of a field of a note or a beat changes marks of a kind, or takes their place. */
export function changesMark(field: string | undefined, { kind }: Mark): boolean {
  return inPlaceOf(kind).some((each) => each === field);
}

/** Whether two are one mark as it is drawn: a bar's and a fermata are on every staff, and one of a whole beat is every note's of it. */
export function sameMark(a: Mark, b: Mark): boolean {
  if (a.kind !== b.kind || a.barId !== b.barId) return false;
  if (isBarMark(a.kind)) return true;
  if (a.kind === "fermata") return a.at === b.at;
  if (a.partId !== b.partId) return false;
  if (a.kind === "clef") return staffAndVoiceOf(a.voice)[0] === staffAndVoiceOf(b.voice)[0];
  return a.voice === b.voice && a.at === b.at && (a.key === undefined || b.key === undefined || a.key === b.key);
}

/** The marks of a score, as they are drawn (`readMarks`). */
export interface ScoreMarks {
  /** Those that start at a beat, in the order the keyboard goes through them; the clefs with the first bar. */
  at(place: Place): Mark[];
  /** A mark as it is now, named by its first beat; null when it is not there, or not drawn. */
  now(mark: Mark): Mark | null;
  /**
   * The mark something drawn at a place shows: the one there, or the last before it (a dynamic
   * written on a rest is drawn on the next note, a line and a key signature are drawn again on each
   * system). Null when there is none.
   */
  drawnAt(mark: Mark): Mark | null;
  /** The beats a mark is on, in order; none for one of a bar. */
  beatsOf(mark: Mark): Place[];
  /** The bars from the first to the last a mark is on. */
  barsOf(mark: Mark): string[];
}

/** A beat of a voice, and where it is among the others. */
interface Spot {
  part: PartJSON;
  voice: string;
  bar: number;
  index: number;
  beat: FilledBeat;
}

/** A bar of a voice nothing is written in: a whole rest, drawn for a first voice only. */
const EMPTY: readonly FilledBeat[] = [{ at: "0", value: 1, dots: 0, notes: {}, gap: true }];

const isRest = ({ beat }: Spot): boolean => Object.keys(beat.notes).length === 0;

/** Read the marks of a score. What it reads of a voice it reads once. */
export function readMarks(score: ScoreJSON): ScoreMarks {
  const barIndex = new Map(score.bars.map(({ id }, index) => [id, index]));
  const filled = new Map<string, readonly FilledBeat[]>();
  const keys = keySigsOf(score.bars);

  const beatsIn = (part: PartJSON, voice: string, bar: number): readonly FilledBeat[] => {
    const json = score.bars[bar];
    if (json === undefined) return [];
    const key = `${part.id}\n${bar}\n${voice}`;
    const beats = filled.get(key) ?? filledBeats(part.content[json.id]?.[voice] ?? [], json);
    filled.set(key, beats);
    return beats.length === 0 && staffAndVoiceOf(voice)[1] === 0 ? EMPTY : beats;
  };

  function spotAt({ partId, barId, voice, at }: Place): Spot | undefined {
    const part = score.parts.find(({ id }) => id === partId);
    const bar = barIndex.get(barId);
    if (part === undefined || bar === undefined || staffAndVoiceOf(voice)[0] >= part.staves.length) return undefined;
    const beats = beatsIn(part, voice, bar);
    const index = beats.findIndex((beat) => beat.at === at);
    return index < 0 ? undefined : { part, voice, bar, index, beat: beats[index]! };
  }

  /** The beat after another in its voice (`step` 1), or before it (-1), over the barline. */
  function beside(spot: Spot, step: 1 | -1): Spot | undefined {
    const { part, voice } = spot;
    const own = beatsIn(part, voice, spot.bar)[spot.index + step];
    if (own !== undefined) return { ...spot, index: spot.index + step, beat: own };
    const bar = spot.bar + step;
    if (score.bars[bar] === undefined) return undefined;
    const written = beatsIn(part, voice, bar);
    const beats = written.length === 0 ? EMPTY : written;
    const index = step === 1 ? 0 : beats.length - 1;
    return { part, voice, bar, index, beat: beats[index]! };
  }

  /** Whether a link is drawn to the note after it on its string: not over the barline to a beat whose grace chord has none there, which alphaTab does not look past. */
  function linkIsDrawn(key: string, spot: Spot): boolean {
    const after = beside(spot, 1);
    const grace = after?.bar === spot.bar ? undefined : after?.beat.grace;
    return linkReaches(key, after?.beat) && (grace === undefined || grace.notes[key] !== undefined);
  }

  const placeOf = ({ part, voice, bar, beat }: Spot): Place => ({ partId: part.id, barId: score.bars[bar]!.id, voice, at: beat.at });

  function noteHas(kind: NoteMark, spot: Spot, key: string, note: NoteJSON): boolean {
    switch (kind) {
      case "tie":
        // A note of the grace chord on its string comes between.
        return note.tie === true && tieContinues(spot.part.kind, note, spot.beat.grace?.notes[key] ?? beside(spot, -1)?.beat.notes[key]);
      case "legato":
        return note.legato === true && linkIsDrawn(key, spot);
      case "slideOut":
        return note.slideOut !== undefined && (!slideGoesOn(note.slideOut) || linkIsDrawn(key, spot));
      case "tap":
        // One letter is drawn over a beat: slapped, popped, else tapped.
        return note.tap === true && !spot.beat.slap && !spot.beat.pop;
      case "bend":
        // The string is up already at the end of a tie.
        return note.bend !== undefined && !(note.bend.type === "preBend" && noteHas("tie", spot, key, note));
      case "vibrato":
        // Nor does it say again that it shakes where it is bent on from a bend.
        return note.vibrato === true && !(note.bend !== undefined && noteHas("tie", spot, key, note) && beside(spot, -1)?.beat.notes[key]?.bend !== undefined);
      default:
        return note[kind] !== undefined;
    }
  }

  /** The notes of a beat with a mark of a kind that is drawn: one without what it goes on to, or on from, is not. */
  const keysWith = (kind: NoteMark, spot: Spot): string[] => Object.entries(spot.beat.notes).flatMap(([key, note]) => (noteHas(kind, spot, key, note) ? [key] : []));

  function hasMark(kind: BeatMark | NoteMark, spot: Spot, key?: string): boolean {
    if (NOT_DRAWN[spot.part.kind]?.has(kind)) return false;
    if (isNoteMark(kind)) return key === undefined ? keysWith(kind, spot).length > 0 : keysWith(kind, spot).includes(key);
    if (kind === "fermata") return fermatasAt(spot).length > 0 && isOverFirstVoice(spot);
    if (kind === "dynamic") return isDynamicDrawn(spot);
    if (kind === "slur") {
      const after = beside(spot, 1);
      return spot.beat.slur === true && after !== undefined && (after.beat.slur === true || !isRest(after));
    }
    // A melisma's syllable is the empty one, which draws nothing.
    return spot.beat[kind] !== undefined && spot.beat[kind] !== "";
  }

  /** The dynamic drawn on a beat: its own, or the last one written on the rests just before it. A rest has none. */
  function dynamicOn(spot: Spot): BeatJSON["dynamic"] {
    if (isRest(spot)) return undefined;
    let from: Spot | undefined = spot;
    while (from !== undefined && from.beat.dynamic === undefined) {
      from = beside(from, -1);
      if (from !== undefined && !isRest(from)) return undefined;
    }
    return from?.beat.dynamic;
  }

  /** Whether the dynamic written on a beat is drawn: on a rest it is on the next note, unless another is written up to there; and the same of both voices at one place once, the first's. */
  function isDynamicDrawn(spot: Spot): boolean {
    const { dynamic } = spot.beat;
    let on: Spot | undefined = spot;
    while (on !== undefined && isRest(on)) {
      on = beside(on, 1);
      if (on?.beat.dynamic !== undefined) return false;
    }
    if (dynamic === undefined || on === undefined) return false;
    const [staff, voice] = staffAndVoiceOf(spot.voice);
    const first = voice === 0 ? undefined : spotAt({ ...placeOf(on), voice: voiceKey(staff, 0) });
    return first === undefined || dynamicOn(first) !== dynamic;
  }

  /** Whether a first voice has a beat at the time of a beat: a fermata is drawn over those only. */
  function isOverFirstVoice({ bar, beat }: Spot): boolean {
    return score.parts.some((part) => part.staves.some((_, staff) => beatsIn(part, voiceKey(staff, 0), bar).some(({ at }) => at === beat.at)));
  }

  /** The beats, of any part and voice, a fermata is written on at the time of another. */
  function fermatasAt({ bar, beat }: Spot): Spot[] {
    const { id: barId } = score.bars[bar]!;
    return score.parts.flatMap((part) =>
      Object.keys(part.content[barId] ?? {}).flatMap((voice) => {
        const spot = spotAt({ partId: part.id, barId, voice, at: beat.at });
        return spot?.beat.fermata ? [spot] : [];
      }),
    );
  }

  /** Whether two beats next to each other with a mark of a kind are of one line: a hairpin going the same way, a harmonic played the same, anything else always. */
  function isSameLine(kind: MarkKind, a: Spot, b: Spot): boolean {
    if (kind === "hairpin") return a.beat.hairpin === b.beat.hairpin;
    if (kind !== "harmonic") return true;
    const played = ({ beat }: Spot) => Object.values(beat.notes).flatMap(({ harmonic }) => harmonic ?? []);
    return played(a).some((harmonic) => played(b).includes(harmonic));
  }

  /** Whether a line goes on over a beat that has not its mark: one of let ring or palm mutes over a rest, a vibrato over the notes tied on. */
  function goesOver(kind: MarkKind, spot: Spot): boolean {
    if (kind === "letRing" || kind === "palmMute") return isRest(spot);
    return kind === "vibrato" && keysWith("tie", spot).length > 0;
  }

  /** The beat a line goes on to from one of its own, that way; undefined at its end. */
  function alongLine(kind: BeatMark | NoteMark, spot: Spot, step: 1 | -1): Spot | undefined {
    let next = beside(spot, step);
    while (next !== undefined && !hasMark(kind, next) && goesOver(kind, next)) next = beside(next, step);
    if (next === undefined || !hasMark(kind, next) || !isSameLine(kind, next, spot)) return undefined;
    // One arc goes on over a note on its string only.
    if (kind === "legato" && !keysWith(kind, next).some((key) => keysWith(kind, spot).includes(key))) return undefined;
    return next;
  }

  /** The beats of a mark that is on one, in order. */
  function spotsOf(kind: BeatMark | NoteMark, spot: Spot): Spot[] {
    if (kind === "fermata") return fermatasAt(spot);
    if (kind === "tuplet") return beatsIn(spot.part, spot.voice, spot.bar).flatMap((beat, index) => (sameTuplet(beat.tuplet, spot.beat.tuplet) ? [{ ...spot, beat, index }] : []));
    if (!isLine(kind)) return [spot];
    const spots = [spot];
    for (let before = alongLine(kind, spot, -1); before !== undefined; before = alongLine(kind, before, -1)) spots.unshift(before);
    for (let after = alongLine(kind, spot, 1); after !== undefined; after = alongLine(kind, after, 1)) spots.push(after);
    return spots;
  }

  /** The bars around one with the same passes: one bracket. */
  function voltaBars(bar: number): number[] {
    const passes = (index: number) => score.bars[index]?.voltas?.join();
    let [first, last] = [bar, bar];
    while (passes(first - 1) === passes(bar)) first--;
    while (passes(last + 1) === passes(bar)) last++;
    return Array.from({ length: last - first + 1 }, (_, index) => first + index);
  }

  function barHas(kind: BarMark, index: number): boolean {
    const bar = score.bars[index]!;
    const before = score.bars[index - 1];
    // The same key again is not drawn, nor is C major where no other was.
    if (kind === "keySig") return bar.keySig !== undefined && keys[index]!.fifths !== (keys[index - 1]?.fifths ?? 0);
    if (kind === "timeSig") return before === undefined || before.timeSig.numerator !== bar.timeSig.numerator || before.timeSig.denominator !== bar.timeSig.denominator;
    // The first bar says the tempo of the score, written or not.
    return bar[kind] !== undefined || (kind === "tempo" && before === undefined);
  }

  function now(mark: Mark): Mark | null {
    const { kind, key } = mark;
    if (kind === "clef" || isBarMark(kind)) {
      const bar = barIndex.get(mark.barId);
      const part = score.parts.find(({ id }) => id === mark.partId);
      if (bar === undefined || part === undefined || staffAndVoiceOf(mark.voice)[0] >= part.staves.length) return null;
      if (kind !== "clef" && !barHas(kind, bar)) return null;
      return kind === "voltas" ? { ...mark, barId: score.bars[voltaBars(bar)[0]!]!.id } : mark;
    }
    const spot = spotAt(mark);
    if (spot === undefined || !hasMark(kind, spot, key)) return null;
    // On every staff at its time, the one it was found on is as good as any.
    if (kind === "fermata") return mark;
    const first = spotsOf(kind, spot)[0]!;
    // No arc starts on a rest.
    if (kind === "slur" && isRest(first)) return null;
    const keys = isOfEachNote(kind) && key === undefined ? keysWith(kind as NoteMark, spot) : [];
    return { ...mark, ...placeOf(first), ...(keys.length === 1 && { key: keys[0] }) };
  }

  return {
    now,
    at(place) {
      const spot = spotAt(place);
      if (spot === undefined) return [];
      const own = placeOf(spot);
      const first = spot.index === 0;
      const marks: Mark[] = [
        ...(first && spot.bar === 0 ? [{ ...own, kind: "clef" as const }] : []),
        ...(first ? BAR_MARKS.filter((kind) => !NOT_DRAWN[spot.part.kind]?.has(kind)).map((kind) => ({ ...own, kind })) : []),
        ...BEAT_MARKS.map((kind) => ({ ...own, kind })),
        ...NOTE_MARKS.flatMap((kind): Mark[] => (isOfEachNote(kind) ? keysWith(kind, spot).map((key) => ({ ...own, kind, key })) : [{ ...own, kind }])),
      ];
      // Of one over several beats, the first has it.
      return marks.filter((mark) => {
        const there = now(mark);
        return there !== null && there.barId === own.barId && there.at === own.at;
      });
    },
    drawnAt(mark) {
      if (isBarMark(mark.kind)) {
        for (let bar = barIndex.get(mark.barId) ?? -1; bar >= 0; bar--) {
          const there = now({ ...mark, barId: score.bars[bar]!.id });
          if (there !== null) return there;
        }
        return null;
      }
      if (mark.kind === "clef") return now(mark);
      const kind = mark.kind as BeatMark | NoteMark;
      let spot = spotAt(mark);
      while (spot !== undefined && !hasMark(kind, spot)) {
        const before = beside(spot, -1);
        const goesOn = kind === "dynamic" ? before !== undefined && isRest(before) : isLine(kind) && goesOver(kind, spot);
        spot = goesOn ? before : undefined;
      }
      return spot === undefined ? null : now({ ...mark, ...placeOf(spot) });
    },
    beatsOf(mark) {
      const spot = mark.kind === "clef" || isBarMark(mark.kind) ? undefined : spotAt(mark);
      return spot === undefined ? [] : spotsOf(mark.kind as BeatMark | NoteMark, spot).map(placeOf);
    },
    barsOf(mark) {
      const bar = barIndex.get(mark.barId);
      if (bar === undefined) return [];
      if (mark.kind === "voltas") return voltaBars(bar).map((index) => score.bars[index]!.id);
      const last = barIndex.get(this.beatsOf(mark).at(-1)?.barId ?? mark.barId)!;
      return score.bars.slice(bar, last + 1).map(({ id }) => id);
    },
  };
}

/** The mark there now where one was: itself, else the one put in its place (a marcato for an accent); null once there is none. */
export function markNow(score: ScoreJSON, mark: Mark): Mark | null {
  const marks = readMarks(score);
  return inPlaceOf(mark.kind).map((kind) => marks.now({ ...mark, kind })).find((there) => there !== null) ?? null;
}

/**
 * Where the cursor is on a mark: on its first beat, on the note that has it, of several on the one
 * nearest to `line`. Null when its part, bar or voice is gone.
 */
export function cursorOfMark(doc: Y.Doc, mark: Mark, line: number): Cursor | null {
  const { partId, barId, voice, at, kind, key } = mark;
  const drawn = readDrawn(doc);
  const own = isNoteMark(kind) ? notesAt(drawn.at(mark)).filter((note) => (key === undefined ? note.seen[kind] !== undefined : note.key === key)) : [];
  const near = nearest(own.flatMap((note) => lineOf(doc, drawn, note) ?? []).sort((a, b) => a - b), line);
  if (near !== undefined) return { partId, barId, voice, at, line: near };
  const cursor = settleCursor(doc, { partId, barId, voice, at, line });
  return cursor && onNote(doc, cursor);
}

/** The bars of a mark as a selection, for the commands that work on one. */
export function barsUnder(score: ScoreJSON, mark: Mark): Selection {
  const { partId, voice, barId } = mark;
  return { kind: "bars", anchorPartId: partId, anchorVoice: voice, anchorBarId: barId, focusPartId: partId, focusVoice: voice, focusBarId: readMarks(score).barsOf(mark).at(-1) ?? barId };
}

/** Change with a technique the notes a mark is on, in every beat of it, one command; the toggle decides once from all of them. */
export function toggleNotesOfMark<D>(doc: Y.Doc, score: ScoreJSON, mark: Mark, toggle: NoteToggle<D>): void {
  const { kind, key } = mark;
  toggleNotesAt(doc, readMarks(score).beatsOf(mark), toggle, (note) => (key === undefined ? isNoteMark(kind) && note.seen[kind] !== undefined : note.key === key));
}

/** Change every beat a mark is on, one command, decided once from all of them. */
export function changeBeatsOfMark<D>(doc: Y.Doc, score: ScoreJSON, mark: Mark, change: BeatChange<D>): void {
  changeBeatsAt(doc, readMarks(score).beatsOf(mark), change);
}

/**
 * Why a mark is not taken away: every bar has a time signature and every staff a clef, the first bar
 * says the tempo though none is written, and what is written in a part the member does not see
 * is not changed.
 */
export type MarkRefusal = "timeSigStays" | "clefStays" | "tempoStays" | "fermataHidden";

/**
 * Take a mark away, one command: all of it, over every beat it is on, and nothing else; the notes
 * stay. But a tuplet goes with its notes, a rest as long in its place, as in MuseScore. What is
 * written in the parts `hidden` stays. Refused, why.
 */
export function removeMark(doc: Y.Doc, score: ScoreJSON, mark: Mark, hidden: readonly string[] = []): MarkRefusal | null {
  const { kind } = mark;
  const at: Cursor = { partId: mark.partId, barId: mark.barId, voice: mark.voice, at: mark.at, line: 0 };
  switch (kind) {
    case "clef":
      return "clefStays";
    case "timeSig":
      return "timeSigStays";
    case "tempo":
      if (score.bars.find(({ id }) => id === mark.barId)?.tempo === undefined) return "tempoStays";
      setTempo(doc, at, null);
      return null;
    case "keySig":
      setKeySig(doc, at, null);
      return null;
    case "section":
      setSection(doc, at, null);
      return null;
    case "repeatStart":
    case "repeatEnd":
      setRepeat(doc, at, null, { clear: kind === "repeatStart" ? "start" : "end" });
      return null;
    case "voltas":
      setVoltas(doc, at, barsUnder(score, mark), []);
      return null;
    case "tuplet":
      deleteTupletAt(doc, at);
      return null;
    default:
      break;
  }
  if (isNoteMark(kind)) {
    toggleNotesOfMark<void>(doc, score, mark, { field: kind, decide: () => undefined, turn: (stored) => (stored === undefined ? null : withoutFields(stored, [kind])) });
    return null;
  }
  const places = readMarks(score)
    .beatsOf(mark)
    .filter(({ partId }) => !hidden.includes(partId));
  if (places.length === 0) return "fermataHidden";
  changeBeatsAt<void>(doc, places, { field: kind as keyof BeatJSON & BeatMark, decide: () => undefined, turn: () => ({ set: { [kind]: null } }) } as BeatChange<void>);
  return null;
}
