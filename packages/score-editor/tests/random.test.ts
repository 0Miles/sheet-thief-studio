// Anything a member may do, in any order: every key of the tables, the buttons without one, clicks,
// notes put with the mouse, chords and lyrics, copies and pastes, on every kind of part. Whatever
// was done, the score reads with every bar as long as it is to be, the cursor and the selection
// stand on places that are there, those listening were told, and undo goes back through what was
// done one command at a time. The seeds are fixed: a run that failed fails again.
import { barLength, cursorAt, docToJson, drawnBeatAt, filledBeats, flagsOf, isPlain, lengthOf, LYRIC_FIELDS, MAX_FRET, newId, placesOf, positionOf, readMarks, readScore, sameTuplet, type ScoreJSON, scoreSchema, settleCursor, settleSelection } from "@studio/score-model";
import { expect, test, vi } from "vitest";
import type * as Y from "yjs";

import { type EditorAction, type InputState, KEY_BINDINGS, type LocalPresence, TWO_DIGIT_WINDOW } from "../src/index";
import { another, type Instrument, member, type Member, type MemberOptions, randomOf, upkeep } from "./support";

/** The keys of the tables, those of each context, as pressed on Windows; and those typing is mostly made of. */
const KEYS = KEY_BINDINGS.flatMap((binding) => (binding.action === undefined ? [] : binding.keymap.other.map((combo) => ({ combo, effect: binding.action.effect, context: binding.context }))));
const TYPING = new Set<EditorAction["effect"]>(["pitch", "drum", "fretDigit", "duration", "rest", "nextBeat", "previousBeat", "tuplet", "tie", "repeat", "input", "dots", "up", "down"]);

/** What only a button does. */
const BUTTONS: EditorAction[] = [
  { effect: "dots", dots: 2 },
  { effect: "removeTuplet" },
  { effect: "insertBarAfter" },
  { effect: "fermata" },
  { effect: "slur" },
  { effect: "hairpin", hairpin: "crescendo" },
  { effect: "grace", grace: "acciaccatura" },
  { effect: "articulation", articulation: "marcato" },
  { effect: "dynamic", dynamic: "ff" },
  { effect: "fret", fret: 24 },
  { effect: "setSlapPop", slapPop: "slap" },
  { effect: "setBend", bend: { type: "preBend", semitones: 4 } },
  { effect: "drum", piece: "cowbell", chord: true },
  { effect: "moveChords", by: 1 },
  { effect: "moveChords", by: -1 },
  { effect: "chordDiagrams" },
];

/** The keys of a member's kind of part, pressed by the name the bindings give them: `Ctrl+Shift+KeyZ`. */
function pressCombo({ session }: Member, combo: string): boolean {
  const [code, ...held] = combo.split("+").reverse();
  return session.press({ code: code!, ctrlKey: held.includes("Ctrl"), altKey: held.includes("Alt"), shiftKey: held.includes("Shift") });
}

/**
 * The score reads as it is: nothing in it is left out, it is a version one may keep, and every bar
 * lasts as long as it is to. Undone after another member changed the same tuplet, less than a 64th
 * that no rest can fill may be left at its end (docs/spec/schema.md, section 6): `short`.
 */
function expectSound(doc: Y.Doc, { short = false } = {}): void {
  const { score, invalid } = readScore(doc);
  expect(invalid).toEqual([]);
  expect(scoreSchema.safeParse(score).success).toBe(true);
  expect(flagsOf(score).filter(({ kind }) => kind === "overfull")).toEqual([]);
  for (const part of score.parts) {
    for (const bar of score.bars) {
      for (const beats of Object.values(part.content[bar.id] ?? {})) {
        if (beats.length === 0) continue;
        const filled = filledBeats(beats, bar);
        // One after the other, to the end of the bar.
        let end = 0;
        for (const beat of filled) {
          expect(positionOf(beat.at)!).toBeGreaterThanOrEqual(end - 1e-9);
          end = positionOf(beat.at)! + lengthOf(beat);
        }
        expect(end).toBeLessThanOrEqual(barLength(bar.timeSig) + 1e-9);
        expect(end).toBeGreaterThan(barLength(bar.timeSig) - (short ? lengthOf({ value: 64, dots: 0 }) : 1 / 16));
      }
    }
  }
}

/** Every tuplet has the time it says to itself, between two positions plain beats start at: so one command takes it away. */
function expectWholeTuplets({ parts }: ScoreJSON): void {
  for (const beats of parts.flatMap(({ content }) => Object.values(content).flatMap((voices) => Object.values(voices)))) {
    const spans = beats.map((beat) => ({ tuplet: beat.tuplet, at: positionOf(beat.at)!, end: positionOf(beat.at)! + lengthOf(beat) }));
    for (const { tuplet } of spans) {
      if (tuplet === undefined) continue;
      const [from, to] = [positionOf(tuplet.start)!, positionOf(tuplet.end)!];
      const ofIt = ({ tuplet: its, at, end }: (typeof spans)[number]) => sameTuplet(its, tuplet) && at >= from && end <= to;
      expect([isPlain(from), isPlain(to), spans.filter(({ at, end }) => at < to && end > from).every(ofIt), spans.every((span) => !sameTuplet(span.tuplet, tuplet) || ofIt(span))], JSON.stringify(beats)).toEqual([true, true, true, true]);
    }
  }
}

/** The cursor, the selection and the mark selected stand where there is something, and normal mode says what is selected. */
function expectSettled({ doc, session }: Member): void {
  const { cursor, selection, mark, input } = session;
  expect(cursor).not.toBeNull();
  expect(settleCursor(doc, cursor!)).toEqual(cursor);
  if (selection !== null) {
    expect(settleSelection(doc, selection)).toEqual(selection);
    expect(input.mode).toBe("normal");
  }
  if (mark !== null) {
    expect(readMarks(docToJson(doc)).now(mark)).toEqual(mark);
    expect([selection, input.mode]).toEqual([null, "normal"]);
    expect(cursor).toMatchObject({ partId: mark.partId, barId: mark.barId, voice: mark.voice, at: mark.at });
  }
  if (input.mode === "normal") {
    expect(input.accidental).toBeNull();
    const drawn = drawnBeatAt(doc, cursor!);
    if (drawn?.stored) expect({ value: input.value, dots: input.dots }).toEqual({ value: drawn.duration.value, dots: drawn.duration.dots });
  }
}

/** A member who does one thing after another at random; `did` is told what each was, after it. */
function wander(mine: Member, random: () => number, steps: number, did: (what: string) => void): void {
  const { session, doc, clock } = mine;
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  let clipboard: string | null = null;
  const contextOf = () => {
    const kind = mine.json().parts.find((part) => part.id === session.cursor!.partId)!.kind;
    return KEYS.filter(({ context }) => context === "score" || context === kind);
  };
  for (let step = 0; step < steps; step++) {
    const chance = random();
    if (chance < 0.8) {
      const keys = contextOf();
      const { combo } = pick(chance < 0.55 ? keys.filter(({ effect }) => TYPING.has(effect)) : keys);
      const wait = random() < 0.5 ? 100 : TWO_DIGIT_WINDOW + 100;
      clock.now += wait;
      expect(pressCombo(mine, combo), combo).toBe(true);
      did(combo);
    } else if (chance < 0.87) {
      const action = pick(BUTTONS);
      session.run(action);
      did(JSON.stringify(action));
    } else if (chance < 0.93) {
      const { barId, voice, partId, line } = random() < 0.3 ? cursorAt(doc, pick(mine.json().parts).id, session.cursor!.barId) : session.cursor!;
      session.moveTo({ partId, barId, voice, line, at: pick(placesOf(doc, { partId, barId, voice })) }, { extend: random() < 0.4, bar: random() < 0.2 });
      did("click");
    } else if (chance < 0.94) {
      const at = session.target!;
      if (random() < 0.6) session.nameChord(at, pick(["C", "F#m7b5", "Bb/D", "N.C.", ""]));
      else session.spreadLyrics(at, pick(["la", "la li", "一二三"]), pick(LYRIC_FIELDS));
      did("words");
    } else if (chance < 0.97) {
      const typing = session.input.mode === "input";
      session.placeNote({ ...session.cursor!, at: pick(["0", "1/8", "1/4", "3/8", "3/4"]) }, random() < 0.3 ? { replace: random() < 0.5 } : {});
      if (typing) did("place");
    } else {
      const cut = random() < 0.3;
      const taken = cut ? session.cut() : session.copy();
      if (cut && taken !== null) did("cut");
      clipboard = taken ?? clipboard;
      if (clipboard !== null) {
        session.paste(clipboard);
        did("paste");
      }
    }
  }
}

/** What ids are made with, here and on a page. */
declare const crypto: { getRandomValues(into: ArrayBufferView): ArrayBufferView };

/** Ids, and with them where ordering keys fall, the same for the same seed too: they are made of random bytes, drawn many at a time. */
function seedIds(random: () => number): void {
  let drawn = false;
  vi.spyOn(crypto, "getRandomValues").mockImplementation((into) => {
    new Uint8Array(into.buffer, into.byteOffset, into.byteLength).forEach((_, index, all) => (all[index] = Math.floor(random() * 256)));
    drawn = true;
    return into;
  });
  while (!drawn) newId();
}

/** Run it, and say with which seed and after what it failed. */
function tracked(seed: number, run: (trail: string[]) => void): void {
  const trail: string[] = [];
  seedIds(randomOf(seed));
  try {
    run(trail);
  } catch (error) {
    throw new Error(`seed ${seed}, after: ${trail.slice(-12).join(" , ")}`, { cause: error });
  }
}

const SCORES: Record<string, MemberOptions & { parts: Instrument[] }> = {
  "a staff": { parts: ["pitched"], given: "C5/4 E5+G5/8. D5/16 F5/2" },
  "a keyboard's two staves": { parts: ["grand"], given: "C5/4 E5+G5/8. D5/16 F5/2" },
  "a TAB": { parts: ["fretted"], given: "s1=5/4 s2=7+s3=7/8. s6=3/16 s1=12/2" },
  drums: { parts: ["percussion"], given: "kick+hiHatClosed/4 snare/8. kick/16 crash/2" },
  "a band in 7/8": { parts: ["fretted", "grand", "percussion"], timeSig: { numerator: 7, denominator: 8 }, given: "s1=5/4 s2=7+s3=7/8. s6=3/16 s1=12/4." },
};
const RUNS = 25;
const STEPS = 80;

test.each(Object.entries(SCORES))("on %s, whatever is done leaves a score that reads, a settled cursor, and as many undo steps as commands", (_, options) => {
  for (let seed = 1; seed <= RUNS; seed++) {
    tracked(seed, (trail) => {
      const mine = member({ bars: 3, ...options });
      const { doc, session, clock } = mine;
      const read = () => JSON.stringify(docToJson(doc));
      let presence: LocalPresence = session.presence();
      session.onPresence((now) => (presence = now));
      let input: InputState = session.input;
      session.onInput((now) => (input = now));

      /** The score before each command there is to undo, and before each undone. */
      const before: string[] = [];
      const after: string[] = [];
      let now = read();
      let changing = 0;
      doc.on("afterTransaction", (transaction) => {
        if (transaction.changed.size > 0) changing += 1;
      });
      /** The digit just typed, when it made a step a second one would join. */
      let digit: { value: number; at: number; place: string } | null = null;

      wander(mine, randomOf(seed), STEPS, (what) => {
        trail.push(what);
        const was = now;
        now = read();
        // At most one transaction for a command: never half of one on the others' pages.
        expect(changing).toBeLessThanOrEqual(1);
        if (what === "Ctrl+KeyZ") {
          if (before.length > 0) {
            after.push(was);
            expect(now).toBe(before.pop());
          } else expect(changing).toBe(0);
        } else if (what === "Ctrl+KeyY" || what === "Ctrl+Shift+KeyZ") {
          if (after.length > 0) {
            before.push(was);
            expect(now).toBe(after.pop());
          } else expect(changing).toBe(0);
        } else if (changing === 1) {
          const typed = /^Digit(\d)$/.exec(what)?.[1];
          // The second digit of a fret goes with the first.
          const joins = typed !== undefined && digit !== null && clock.now - digit.at <= TWO_DIGIT_WINDOW && digit.value * 10 + Number(typed) <= MAX_FRET && digit.place === JSON.stringify([session.cursor, session.selection]);
          if (!joins) before.push(was);
          after.length = 0;
          digit = null;
          const onTab = mine.json().parts.find((part) => part.id === session.cursor!.partId)!.kind === "fretted";
          if (typed !== undefined && onTab && !joins) digit = { value: Number(typed), at: clock.now, place: JSON.stringify([session.cursor, session.selection]) };
        } else expect(now).toBe(was);
        // Whatever else is done ends the wait for a second digit.
        if (!/^Digit\d$/.test(what)) digit = null;
        changing = 0;

        expect({ canUndo: session.canUndo, canRedo: session.canRedo }).toEqual({ canUndo: before.length > 0, canRedo: after.length > 0 });
        expectSound(doc);
        expectWholeTuplets(mine.json());
        expectSettled(mine);
        expect(presence).toEqual(session.presence());
        expect(input).toEqual(session.input);
      });

      // Where redo leads: past what the member had undone at the end, too.
      const end = after[0] ?? now;
      const steps = before.length;
      trail.push("undo all");
      while (before.length > 0) {
        session.run({ effect: "undo" });
        expect(read()).toBe(before.pop());
        expectSettled(mine);
      }
      expect(session.canUndo).toBe(false);
      for (let step = 0; step < steps + after.length; step++) session.run({ effect: "redo" });
      expect(read()).toBe(end);
      expect(session.canRedo).toBe(false);
      // There is no other member.
      expect(mine.hints).not.toContain("othersWrote");
    });
  }
}, 120_000);

test("two members typing and undoing at once in one score end with the same one, each with a cursor and a selection that are there", () => {
  for (let seed = 1; seed <= RUNS; seed++) {
    tracked(seed, (trail) => {
      const mine = member({ bars: 3, parts: ["pitched", "fretted"], given: "C5/4 E5+G5/8. D5/16 F5/2" });
      const theirs = another(mine);
      const random = randomOf(seed + 1000);
      for (let turn = 0; turn < 8; turn++) {
        for (const each of [mine, theirs]) {
          const did = (what: string) => trail.push(`${each === mine ? "mine" : "theirs"} ${what}`);
          wander(each, random, 5, did);
          // Undone before the other's came, and after: what both wrote over is among it.
          for (let undone = Math.floor(random() * 4); undone > 0; undone--) {
            each.type("Ctrl+Z");
            did("undo");
          }
        }
        theirs.sync();
        expect(theirs.json()).toEqual(mine.json());
        for (const { doc, session } of [mine, theirs]) {
          expect(readScore(doc).invalid).toEqual([]);
          expect(session.cursor).not.toBeNull();
          expect(settleCursor(doc, session.cursor!)).toEqual(session.cursor);
          expect(session.selection && settleSelection(doc, session.selection)).toEqual(session.selection);
        }
      }
    });
  }
}, 120_000);

/** Undone and done again with nothing written in between, it is the same score. */
function expectThereAndBack({ session, json }: Member, random: () => number): void {
  const before = json();
  for (let back = Math.ceil(random() * 5); back > 0; back--) session.run({ effect: "undo" });
  for (let step = 0; session.canRedo; step++) {
    expect(step).toBeLessThan(10);
    session.run({ effect: "redo" });
  }
  expect(json()).toEqual(before);
}

test("two members taking turns, each seeing what the other did, leave every bar just full, whatever they undo and do again", () => {
  for (const [name, options] of Object.entries(SCORES)) {
    for (let seed = 1; seed <= RUNS; seed++) {
      tracked(seed, (trail) => {
        const mine = member({ bars: 3, ...options });
        const theirs = another(mine);
        const random = randomOf(seed + 2000);
        for (let turn = 0; turn < 60; turn++) {
          const [each, who] = random() < 0.5 ? ([mine, "mine"] as const) : ([theirs, "theirs"] as const);
          if (random() < 0.3) {
            const effect = random() < 0.7 ? "undo" : "redo";
            each.session.run({ effect });
            trail.push(`${name}: ${who} ${effect}`);
          } else wander(each, random, 1, (what) => trail.push(`${name}: ${who} ${what}`));
          theirs.sync();
          expect(theirs.json()).toEqual(mine.json());
          expectSound(mine.doc, { short: true });
          for (const one of [mine, theirs]) expectSettled(one);
          if (random() < 0.1 && !each.session.canRedo) {
            trail.push(`${name}: ${who} undo and redo`);
            expectThereAndBack(each, random);
            theirs.sync();
          }
        }
        // Nothing they took from one another stands in the way of the steps before it.
        for (const each of [mine, theirs]) {
          for (let step = 0; each.session.canUndo; step++) {
            expect(step).toBeLessThan(200);
            each.session.run({ effect: "undo" });
            theirs.sync();
            expectSound(mine.doc, { short: true });
          }
        }
      });
    }
  }
}, 120_000);

/** What says how notes go together, not what is written; and the pickup, which only the first bar is read as. */
const NOT_WRITTEN: readonly string[] = ["anacrusis", "value", "dots", "tuplet", "slur", "hairpin", "grace"];

/**
 * What is written in a score, each thing under where it is: the fields of its bars and parts, the
 * notes, and the marks on beats. A note tied on to goes with the one before it: `tiedOn` gives those,
 * without their ties.
 */
function writtenIn({ bars, parts }: ScoreJSON, tiedOn = false): Map<string, string> {
  const written = new Map<string, string>();
  const put = (where: string, fields: object) => {
    for (const [name, value] of Object.entries(fields)) if (!NOT_WRITTEN.includes(name)) written.set(`${where}/${name}`, JSON.stringify(value));
  };
  for (const { id, ...fields } of bars) if (!tiedOn) put(id, fields);
  for (const { id, content, ...fields } of parts) {
    if (!tiedOn) put(id, fields);
    for (const [barId, voices] of Object.entries(content)) {
      for (const [voice, beats] of Object.entries(voices)) {
        for (const { at, notes, ...marks } of beats) {
          if (!tiedOn) put([id, barId, voice, at].join("/"), marks);
          put([id, barId, voice, at, "notes"].join("/"), Object.fromEntries(Object.entries(notes).flatMap(([key, { tie, ...note }]) => (Boolean(tie) === tiedOn ? [[key, note]] : []))));
        }
      }
    }
  }
  return written;
}

const idsIn = ({ bars, parts }: ScoreJSON): Set<string> => new Set([...bars, ...parts].map(({ id }) => id));

/** A command on the bars or the parts as a whole, at random; the versions are of this score, earlier on. */
function restructure({ session, json }: Member, random: () => number, versions: ScoreJSON[]): string {
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  // One's part undone after the other deleted the rest: there is none.
  if (json().parts.length === 0) return String(session.addPart("vocals"));
  const { id, kind } = pick(json().parts);
  const commands: Record<string, () => unknown> = {
    "add part": () => session.addPart(pick(["guitar6", "vocals", "keys", "drums"])),
    "delete part": () => session.deletePart(id),
    "move part": () => session.movePart(id, null),
    "name part": () => session.setPartName(id, pick(["甲", "乙", "丙"])),
    capo: () => kind === "fretted" && session.setCapo(id, pick([1, 2, 3])),
    "insert bar": () => session.insertBar(pick(["before", "after"])),
    "append bar": () => session.appendBar(),
    "delete bars": () => session.deleteBars(),
    tempo: () => session.setTempo(pick([90, 100, 110])),
    section: () => session.setSection(pick(["A", "B", null])),
    pickup: () => session.toggleAnacrusis(),
    version: () => session.replaceScore(pick(versions)),
  };
  const name = pick(Object.keys(commands));
  commands[name]!();
  return name;
}

test("two members taking turns, who add, delete and restore bars and parts too: undo never removes what the other wrote last", () => {
  let stayed = 0;
  for (let seed = 1; seed <= 2 * RUNS; seed++) {
    tracked(seed, (trail) => {
      const mine = member({ bars: 3, parts: ["pitched", "fretted"], given: "C5/4 E5+G5/8. D5/16 F5/2" });
      const theirs = another(mine);
      const server = another(mine);
      [mine, theirs, server].forEach(({ doc }, index) => (doc.clientID = index + 1));
      const random = randomOf(seed + 3000);
      const versions = [mine.json()];
      /** Who wrote each thing, by a command of their own and not by undoing one. */
      const writers = new Map<string, Set<Member>>();
      /**
       * What each took away by such a command, what their undoing brought back (a version takes away
       * what is in a part that is out of the score too), and what came since with a bar or a part
       * brought back, whoever wrote it: done again, it goes again.
       */
      const tookAway = new Map<Member, Set<string>>([mine, theirs].map((each) => [each, new Set()]));
      for (let turn = 0; turn < 80; turn++) {
        const [each, other, who] = random() < 0.5 ? ([mine, theirs, "mine"] as const) : ([theirs, mine, "theirs"] as const);
        let before = writtenIn(each.json());
        let tiedOn = writtenIn(each.json(), true);
        let ids = idsIn(each.json());
        /** After each command of the member: nothing the other wrote went with an undo, and what they wrote is theirs. */
        const did = (what: string): void => {
          trail.push(`${who} ${what}`);
          const [idsThen, after] = [ids, writtenIn(each.json())];
          // A note is that of whoever wrote it with a tie too: one that lost it to what was put before it reads the same.
          const tiedAfter = writtenIn(each.json(), true);
          const newIn = (now: Map<string, string>, then: Map<string, string>) => [...now].filter(([where, value]) => then.get(where) !== value).map((thing) => thing.join("="));
          const [allBefore, allAfter] = [new Map([...before, ...tiedOn]), new Map([...after, ...tiedAfter])];
          const [came, taken, gone] = [newIn(allAfter, allBefore), newIn(allBefore, allAfter), newIn(before, allAfter)];
          /** Whether its part or its bar was not in the score before. */
          const isWithNew = (thing: string): boolean => {
            const [id, barId, voice] = thing.split("/");
            return !idsThen.has(id!) || (voice !== undefined && !idsThen.has(barId!));
          };
          before = after;
          tiedOn = tiedAfter;
          ids = idsIn(each.json());
          const redone = what === "Ctrl+KeyY" || what === "Ctrl+Shift+KeyZ";
          if (redone || what === "Ctrl+KeyZ") {
            const isTheOthers = (thing: string) => writers.get(thing)?.has(other) && !writers.get(thing)!.has(each) && !(redone && tookAway.get(each)!.has(thing));
            expect(gone.filter(isTheOthers)).toEqual([]);
            for (const thing of came.filter(isWithNew)) for (const again of tookAway.values()) again.add(thing);
            if (!redone) for (const thing of came) tookAway.get(each)!.add(thing);
          } else {
            for (const thing of came) writers.set(thing, (writers.get(thing) ?? new Set()).add(each));
            for (const thing of taken) tookAway.get(each)!.add(thing);
          }
        };
        // Where the other is, mostly: what one adds, the other writes in.
        if (random() < 0.5 && other.session.cursor !== null) each.session.moveTo(other.session.cursor);
        const chance = random();
        if (chance < 0.4) {
          const combo = chance < 0.3 ? "Ctrl+KeyZ" : "Ctrl+KeyY";
          pressCombo(each, combo);
          did(combo);
        } else if (chance < 0.65) did(restructure(each, random, versions));
        else if (each.session.cursor !== null) wander(each, random, 2, did);
        if (random() < 0.1 && !each.session.canRedo) {
          trail.push(`${who} undo and redo`);
          expectThereAndBack(each, random);
        }
        theirs.sync();
        server.receive();
        upkeep(server.doc);
        server.send();
        theirs.receive();
        expect(theirs.json()).toEqual(mine.json());
        expect(readScore(mine.doc).invalid).toEqual([]);
        if (random() < 0.1) versions.push(mine.json());
      }
      stayed += [mine, theirs].flatMap(({ hints }) => hints).filter((hint) => hint === "othersWrote").length;
    });
  }
  // The seeds come to it often enough.
  expect(stayed).toBeGreaterThan(20);
}, 120_000);
