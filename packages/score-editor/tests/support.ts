// What the tests of the editor share: a score and a member editing it, who types keys written as
// the tables of docs/spec/keymap.md write them, and what is on the page in short.
import {
  addPart,
  createScore,
  type Cursor,
  docToJson,
  DRUM_PIECES,
  type DrumPieceName,
  type FilledBeat,
  filledBeats,
  fillMissingContent,
  insertBars,
  type KeySignature,
  type NoteJSON,
  type NoteValue,
  type PartKind,
  putBackWritten,
  type Selection,
  setKeySig,
  type Staff,
  startLine,
  type TimeSignature,
  writeBeat,
} from "@studio/score-model";
import { expect } from "vitest";
import * as Y from "yjs";

import { createEditorSession, type EditorSession, type EditorSessionOptions, type Key, type KeyPlatform, type SessionHint } from "../src/index";
import { comboOf } from "../src/keys";
import { macKeysOf, spelledOut } from "./tables";

export const PLATFORMS: KeyPlatform[] = ["other", "mac"];

/** The kinds of parts there are to type on: a keyboard on two staves among them. */
export type Instrument = PartKind | "grand";
export const INSTRUMENTS: Instrument[] = ["pitched", "grand", "fretted", "percussion"];
export const kindOf = (instrument: Instrument): PartKind => (instrument === "grand" ? "pitched" : instrument);
const GRAND_STAFF: Staff[] = [{ clef: "treble" }, { clef: "bass" }];

/** A key as a keyboard of this platform sends it, written as the tables write it: `Ctrl+Shift+→` is Option+Shift+→ on a Mac. */
export function keyOf(written: string, platform: KeyPlatform = "other"): Key {
  const key = platform === "mac" ? macKeysOf(written)[0] : spelledOut(written);
  if (key === undefined) throw new Error(`${written} is no key on a Mac`);
  return comboOf(key, platform);
}

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACCIDENTALS: Record<string, number> = { "": 0, "#": 1, "##": 2, b: -1, bb: -2 };

/** The note keys and notes of `C5`, `s1=5`, `kick`; `~` before one ties it. */
function noteOf(text: string): [key: string, note: NoteJSON] {
  const tie = text.startsWith("~") ? { tie: true as const } : {};
  const name = text.replace("~", "");
  const string = /^(s\d)=(\d+)$/.exec(name);
  if (string) return [string[1]!, { fret: Number(string[2]), ...tie }];
  const pitch = /^([A-G])(#{0,2}|b{0,2})(\d)$/.exec(name);
  if (pitch) return [`n${(Number(pitch[3]) + 1) * 12 + SEMITONES[pitch[1]!]! + ACCIDENTALS[pitch[2]!]!}`, { spell: `${pitch[1]}${pitch[2]}`, ...tie }];
  const piece = DRUM_PIECES[name as DrumPieceName];
  if (piece === undefined) throw new Error(`${text} is no note`);
  return [`p${piece.id}`, { ...tie }];
}

/** What a field that is not worth a word of its own says: `ghost`, `bend=bend 2`. */
const fieldText = ([name, value]: [string, unknown]): string =>
  value === true ? name : `${name}=${typeof value === "object" && value !== null ? Object.values(value).map((each) => (typeof each === "object" ? JSON.stringify(each) : String(each))).join(" ") : String(value)}`;
const fieldsText = (fields: object): string => {
  const all = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(fieldText);
  return all.length === 0 ? "" : `{${all.join(",")}}`;
};

/** A note in short: `C#5`, `s1=5`, `kick`, a tied one with `~` before it, and what else it holds after it: `s1=5{ghost}`. */
function noteText([key, { tie, fret, spell, ...rest }]: [string, NoteJSON]): string {
  const number = Number(key.slice(1));
  const pitchOf = () => {
    const [letter, ...accidental] = spell!;
    return `${spell}${(number - SEMITONES[letter!]! - ACCIDENTALS[accidental.join("")]!) / 12 - 1}`;
  };
  const name =
    key[0] === "p"
      ? (Object.entries(DRUM_PIECES).find(([, piece]) => piece.id === number)?.[0] ?? key)
      : key[0] === "n" && spell !== undefined
        ? pitchOf()
        : `${key}${fret === undefined ? "" : `=${fret}`}`;
  return `${tie ? "~" : ""}${name}${fieldsText(rest)}`;
}

/** A beat in short: its notes, `r` for a rest that is written or `_` for one nobody wrote, how long it lasts (`/8.`, `/8t3` in a triplet), and its marks: `C5+E5/4{dynamic=pp}`. */
function beatText(beat: FilledBeat): string {
  const { value, dots, tuplet, notes, gap, ...marks } = beat;
  const fields = { ...marks, at: undefined };
  return `${Object.entries(notes).map(noteText).join("+") || (gap ? "_" : "r")}/${value}${".".repeat(dots)}${tuplet ? `t${tuplet.actual}` : ""}${fieldsText(fields)}`;
}

/** Where something is: in the first part, the first bar, the first voice, unless said otherwise. */
export interface Where {
  part?: number;
  bar?: number;
  voice?: string;
  line?: number;
}

/** What is drawn in every bar of a voice, the bars apart by `|`: `C5/4 r/4 _/2 | `. A voice with nothing in it is empty. */
export function shownIn(doc: Y.Doc, { part = 0, voice = "0:0" }: Where = {}): string {
  const { bars, parts } = docToJson(doc);
  return bars.map((bar) => filledBeats(parts[part]?.content[bar.id]?.[voice] ?? [], bar).map(beatText).join(" ")).join(" | ");
}

/** A score of empty bars, two of 4/4 unless told, for these parts, and where things are in it. */
export function scoreOf({ parts = ["fretted"], bars = 2, timeSig }: { parts?: Instrument[]; bars?: number; timeSig?: TimeSignature } = {}) {
  const doc = new Y.Doc();
  // The same each time: the order another copy gets things in depends on it.
  doc.clientID = 0;
  createScore(doc, "Demo");
  const barIds = insertBars(doc, { after: null, count: bars, ...(timeSig && { timeSig }) });
  const partIds = parts.map((part) => addPart(doc, { name: part, kind: kindOf(part), ...(part === "grand" && { staves: GRAND_STAFF.map((staff) => ({ ...staff })) }) }));
  /** The cursor at a position, on the line the part starts on unless told. */
  const at = (position: string, { part = 0, bar = 0, voice = "0:0", line = startLine(kindOf(parts[part]!)) }: Where = {}): Cursor => ({ partId: partIds[part]!, barId: barIds[bar]!, voice, at: position, line });
  /** Write beats one after the other from the start of a bar on, in the words of `shownIn` without marks; `_` leaves the time as it is. */
  const write = (beats: string, where: Where = {}): void => {
    let cursor: Cursor = at("0", where);
    for (const beat of beats.split(" ")) {
      const read = /^(.+)\/(\d+)(\.*)$/.exec(beat);
      if (read === null) throw new Error(`${beat} is no beat`);
      const duration = { value: Number(read[2]) as NoteValue, dots: read[3]!.length as 0 | 1 | 2 };
      const notes = read[1] === "r" ? {} : Object.fromEntries(read[1]!.split("+").map(noteOf));
      const written = writeBeat(doc, cursor, duration, notes);
      if (written === null) throw new Error(`no beat at ${cursor.at}`);
      cursor = written.cursor;
    }
  };
  /** The key of the score from a bar on. */
  const inKey = (keySig: KeySignature, bar = 0) => setKeySig(doc, at("0", { bar }), keySig);
  return { doc, parts, barIds, partIds, at, write, inKey };
}
export type Score = ReturnType<typeof scoreOf>;

export interface MemberOptions extends Partial<EditorSessionOptions> {
  parts?: Instrument[];
  bars?: number;
  timeSig?: TimeSignature;
  /** Written before the member opens the score: nothing of it is a step of theirs. */
  given?: string | ((score: Score) => void);
  /** The line the cursor starts on. */
  line?: number;
  /** The member opens this score, not one of their own. */
  score?: Score;
}

/** A member editing a score of theirs, the cursor at the start of its first bar in normal mode, and a clock the test moves. */
export function member({ parts, bars, timeSig, given, line, score = scoreOf({ ...(parts && { parts }), ...(bars !== undefined && { bars }), ...(timeSig && { timeSig }) }), platform = "other", ...options }: MemberOptions = {}) {
  const { doc, partIds, at } = score;
  if (typeof given === "string") score.write(given);
  else given?.(score);
  const clock = { now: 0 };
  const session = createEditorSession(doc, { platform, cursor: at("0", line === undefined ? {} : { line }), now: () => clock.now, ...options });
  const hints: SessionHint[] = [];
  session.onHint((hint) => hints.push(hint));
  const refused = { count: 0 };
  session.onRefused(() => (refused.count += 1));

  /** Press a key, `wait` milliseconds after the one before; true when the session handled it. */
  const press = (written: string, { wait = 1000, ...more }: Partial<Key> & { wait?: number } = {}): boolean => {
    clock.now += wait;
    return session.press({ ...keyOf(written, platform), ...more });
  };
  /** Keys one after the other, a second apart; `~5` is 100 ms after the one before. Each is one of the session's. */
  const type = (written: string): void => {
    for (const key of written.split(" ")) expect(press(key.replace("~", ""), { wait: key.startsWith("~") ? 100 : 1000 }), `${key} is handled`).toBe(true);
  };
  /** Where a place is in short: `0:1/4`, its bar and position, after its part and voice when they are not the first: `1/1:0 0:1/4`. */
  const placeText = ({ partId, barId, voice, at: position }: Omit<Cursor, "line">): string => {
    const part = partIds.indexOf(partId);
    return `${part === 0 && voice === "0:0" ? "" : `${part}/${voice} `}${docToJson(doc).bars.findIndex((bar) => bar.id === barId)}:${position}`;
  };
  return {
    ...score,
    session,
    hints,
    refused,
    clock,
    press,
    type,
    shown: (where?: Where) => shownIn(doc, where),
    /** Where the cursor is (`placeText`), and its line after `@`: `0:1/4 @3`. */
    place: () => (session.cursor === null ? null : `${placeText(session.cursor)} @${session.cursor.line}`),
    /** The mode and what is typed next: `input 4.`, `normal 8`, `input 4 sharp`. */
    mode: () => `${session.input.mode} ${session.input.value}${".".repeat(session.input.dots)}${session.input.accidental ? ` ${session.input.accidental}` : ""}`,
    /** What is selected: `0:0 – 0:1/2`, `bars 0 – 1`, each end with its part and voice as `place` has them; null for nothing. */
    selected: () => selectionText(session.selection, placeText),
    json: () => docToJson(doc),
  };
}
export type Member = ReturnType<typeof member>;

function selectionText(selection: Selection | null, placeText: (place: Omit<Cursor, "line">) => string): string | null {
  if (selection === null) return null;
  const whole = selection.kind === "bars";
  const ends = [
    placeText({ partId: selection.anchorPartId, barId: selection.anchorBarId, voice: selection.anchorVoice, at: whole ? "" : selection.anchorAt }),
    placeText({ partId: selection.focusPartId, barId: selection.focusBarId, voice: selection.focusVoice, at: whole ? "" : selection.focusAt }),
  ];
  return whole ? `bars ${ends.map((end) => end.replace(/:$/, "")).join(" – ")}` : ends.join(" – ");
}

/** Another member with a copy of the score of their own, and a way to hand each other what they did. */
export function another(mine: Member, options: Partial<EditorSessionOptions> = {}) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(mine.doc));
  const theirs = member({ score: { ...mine, doc }, ...options });
  const hand = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), "remote");
  return { ...theirs, send: () => hand(doc, mine.doc), receive: () => hand(mine.doc, doc), sync: () => (hand(doc, mine.doc), hand(mine.doc, doc)) };
}

/** What the server does to a score its members changed (docs/spec/collab.md, section 4). */
export function upkeep(doc: Y.Doc): void {
  putBackWritten(doc);
  fillMissingContent(doc);
}

/** Numbers from 0 up to 1, the same for the same seed (mulberry32). */
export function randomOf(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Count the transactions that changed the document from now on. */
export function changesOf(doc: Y.Doc): { count: number } {
  const counter = { count: 0 };
  doc.on("afterTransaction", (transaction) => {
    if (transaction.changed.size > 0) counter.count += 1;
  });
  return counter;
}

/**
 * Undo once for each of `states`: what `read` reads goes back to each in turn, one step each. Then
 * there is nothing left to undo, and redo as often brings back what there was.
 */
export function undoEach(session: EditorSession, read: () => unknown, states: unknown[]): void {
  const end = read();
  for (const state of states) {
    expect(session.canUndo).toBe(true);
    session.run({ effect: "undo" });
    expect(read()).toEqual(state);
  }
  expect(session.canUndo).toBe(false);
  for (let step = 0; step < states.length; step++) session.run({ effect: "redo" });
  expect(session.canRedo).toBe(false);
  expect(read()).toEqual(end);
}
