// Members who add and delete bars and parts, divide the music and restore versions without seeing at once what the others do
// (docs/spec/commands.md, section 9): what each sends reaches the server late, and the others
// later. Whatever the order, nothing is lost: what another wrote stays, and once all is undone the
// score holds all it held. The seeds are fixed: a run that failed fails again.
import { barsOf, fillMissingContent, lengthOf, partsOf, positionKey, putBackWritten, readScore, type ScoreJSON, settleCursor, startOfScore, writeBeat } from "@studio/score-model";
import { expect, test } from "vitest";
import * as Y from "yjs";

import { another, member, type Member, randomOf } from "./support";

const RUNS = 12;
const STEPS = 50;
const SIXTEENTH = { value: 16, dots: 0 } as const;

/** What a run is like. */
interface Setting {
  members: number;
  /** How many of them, the last ones, restore versions too. */
  restoring: number;
  /** How many of them, the last ones, set time signatures too. */
  dividing: number;
  /**
   * Whether the first member only writes: whatever the others do, what they wrote is there once those
   * undo it all. But where two restore at once: they write the same beats, and the later stays
   * (docs/spec/commands.md, section 9).
   */
  writer: boolean;
}

/**
 * The original music: these bars and parts, and what is in the voice nobody writes in. Not in which
 * order the parts are, nor the tempos and the ties: of what two wrote one over the other, the
 * first's is no longer theirs to undo.
 */
function musicOf({ bars, parts }: ScoreJSON, of: ScoreJSON): unknown {
  const barIds = of.bars.map(({ id }) => id);
  const partIds = of.parts.map(({ id }) => id);
  return {
    bars: bars.filter(({ id }) => barIds.includes(id)).map(({ id, timeSig }) => ({ id, timeSig })),
    parts: partIds.flatMap((partId) => parts.filter(({ id }) => id === partId)).map(({ content, ...part }) => ({ ...part, content: barIds.map((barId) => content[barId]?.["0:0"]?.map((beat) => ({ ...beat, notes: untied(beat.notes) }))) })),
  };
}

const untied = (notes: object) => Object.fromEntries(Object.entries(notes).map(([name, note]: [string, object]) => [name, { ...note, tie: undefined }]));

/**
 * What is heard of the voice nobody writes in, whichever bars it is in once some divided the music:
 * its notes in order, and how long each goes on. Another who put a bar in the middle of a note took
 * off its tie: notes that are the same one after the other count as one. A note may be there twice,
 * or last another time, when one member divided the music while another changed that note or divided
 * it too (docs/spec/commands.md, section 9): in none of these runs.
 */
function heardIn({ bars, parts }: ScoreJSON, of: ScoreJSON): unknown {
  return of.parts.map(({ id }) => {
    const heard: { notes: string; units: number }[] = [];
    for (const beat of bars.flatMap((bar) => parts.find((part) => part.id === id)?.content[bar.id]?.["0:0"] ?? [])) {
      const notes = JSON.stringify(untied(beat.notes));
      if (heard.at(-1)?.notes === notes) heard.at(-1)!.units += lengthOf(beat);
      else heard.push({ notes, units: lengthOf(beat) });
    }
    return heard;
  });
}

/** Every text in a score. */
const textsIn = ({ parts }: ScoreJSON): string[] => parts.flatMap(({ content }) => Object.values(content).flatMap((voices) => Object.values(voices).flatMap((beats) => beats.flatMap(({ text }) => text ?? []))));

/** A run; how many texts the first member wrote. */
function run(seed: number, { members: count, restoring, dividing, writer }: Setting): number {
  const random = randomOf(seed);
  const pick = <T,>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  const trail: string[] = [];
  const first = member({ parts: ["pitched", "pitched", "fretted"], bars: 4, given: ({ write }) => (write("C5/4 D5/4 E5/2"), write("F5/1", { bar: 1 }), write("~F5/1", { bar: 2 }), write("G5/1", { part: 1, bar: 1 }), write("s1=5/4", { part: 2, bar: 2 })) });
  const before = first.json();
  const server = another(first);
  const members = [first, ...Array.from({ length: count - 1 }, () => another(first))];
  [server, ...members].forEach(({ doc }, index) => (doc.clientID = 1 + ((index + seed) % (count + 1))));
  /** Hand what one has to another; the server puts back at once what was written in, and fills in places later (docs/spec/collab.md, section 4). */
  const hand = (from: Member, to: Member): void => {
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), "remote");
    if (to === server) putBackWritten(server.doc);
  };
  const versions = [before];
  /** The texts the first member wrote. */
  const wrote: string[] = [];
  const places = new Set<string>();
  /** Those who have done something: a page opened again has no steps to undo. */
  const busy = new Set<Member>();

  const isThere = ({ doc, session }: Member): void => {
    expect(readScore(doc).invalid).toEqual([]);
    const { cursor } = session;
    if (cursor !== null) expect([partsOf(doc).has(cursor.partId), barsOf(doc).has(cursor.barId)]).toEqual([true, true]);
  };
  const meet = (): void => {
    for (let round = 0; round < 3; round++) {
      for (const each of members) hand(each, server);
      fillMissingContent(server.doc);
      for (const each of members) hand(server, each);
    }
    for (const { json, doc, session } of members) {
      expect(json()).toEqual(server.json());
      // Every part has a place in every bar now.
      if (session.cursor !== null) expect(settleCursor(doc, session.cursor)).toEqual(session.cursor);
    }
  };
  /** A beat with a text of its own in the second voice of a bar, at a place no other member writes at, in whichever bar dividing the music puts it, and this one once: what is written where another beat went away stays instead of it. */
  const write = (each: Member, text: string): void => {
    const { bars, parts } = each.json();
    const [bar, part] = [pick(bars), pick(parts.filter(({ kind }) => kind === "pitched"))];
    if (bar === undefined || part === undefined) return;
    const at = { partId: part.id, barId: bar.id, voice: "0:1", at: positionKey((4 + members.indexOf(each)) * lengthOf(SIXTEENTH)), line: 1 };
    const place = [at.partId, at.barId, at.at].join();
    if (places.has(place)) return;
    places.add(place);
    if (writeBeat(each.doc, at, SIXTEENTH, { n69: { spell: "A" } }) === null) return;
    each.session.setText(at, text);
    if (each === members[0]) wrote.push(text);
  };
  /** A version comes from the server, on a page that has all that was in it. */
  const restore = (each: Member, version: ScoreJSON): void => {
    hand(server, each);
    each.session.replaceScore(version);
  };
  const structure = (each: Member): string => {
    const { session, json } = each;
    const { bars, parts } = json();
    const [bar, part] = [pick(bars), pick(parts)];
    if (session.cursor !== null && bar !== undefined && part !== undefined) session.moveTo({ ...session.cursor, partId: part.id, barId: bar.id, voice: "0:0", at: "0", line: 1 });
    const commands: Record<string, () => unknown> = {
      "insert bar": () => session.insertBar(pick(["before", "after"])),
      "append bar": () => session.appendBar(),
      "delete bars": () => session.deleteBars(),
      "add part": () => session.addPart("vocals"),
      "delete part": () => part && session.deletePart(part.id),
      "move part": () => part && session.movePart(part.id, null),
      ...(members.indexOf(each) >= count - dividing && { "time signature": () => session.setTimeSig({ numerator: pick([3, 4, 6]), denominator: 4 }) }),
      tempo: () => session.setTempo(pick([90, 100, 110])),
      title: () => session.setTitle(pick(["A", "B", "C"])),
      ...(members.indexOf(each) >= count - restoring && { version: () => restore(each, pick(versions)), "version again": () => restore(each, versions.at(-1)!) }),
    };
    const name = pick(Object.keys(commands));
    commands[name]!();
    return name;
  };

  try {
    for (let turn = 0; turn < STEPS; turn++) {
      const at = Math.floor(random() * count);
      const each = members[at]!;
      const chance = random();
      const isWriter = writer && at === 0;
      if (chance < 0.25) {
        const effect = random() < 0.7 ? "undo" : "redo";
        trail.push(`${at} ${effect}`);
        if (!isWriter) each.session.run({ effect });
      } else if (chance < 0.5 && !isWriter) trail.push(`${at} ${structure(each)}`);
      else if (chance < 0.65) {
        trail.push(`${at} text ${at}:${turn}`);
        write(each, `${at}:${turn}`);
      } else if (chance < 0.8) {
        trail.push(`${at} sends`);
        hand(each, server);
      } else if (chance < 0.95) {
        trail.push(`${at} receives`);
        hand(server, each);
      } else {
        trail.push("server");
        fillMissingContent(server.doc);
      }
      if (each.session.canUndo || each.session.canRedo) busy.add(each);
      isThere(each);
      if (random() < 0.05) versions.push(server.json());
      if (random() < 0.05 && !busy.has(each)) {
        trail.push(`${at} opens again`);
        members[at] = another(server, { cursor: startOfScore(server.doc) });
      }
    }
    trail.push("meet");
    meet();
    members.forEach(isThere);
    const undoing = writer ? members.slice(1) : members;
    for (let left = undoing.filter(({ session }) => session.canUndo); left.length > 0; left = undoing.filter(({ session }) => session.canUndo)) {
      const each = pick(left);
      trail.push(`${members.indexOf(each)} undo`);
      each.session.run({ effect: "undo" });
      isThere(each);
      if (random() < 0.5) hand(each, server);
      if (random() < 0.5) hand(server, pick(members));
      if (undoing.every(({ session }) => !session.canUndo)) meet();
      expect(trail.length).toBeLessThan(500);
    }
    const end = server.json();
    if (dividing > 0) expect(heardIn(end, before)).toEqual(heardIn(before, before));
    else expect(musicOf(end, before)).toEqual(musicOf(before, before));
    if (writer) expect(textsIn(end)).toEqual(expect.arrayContaining(wrote));
    return wrote.length;
  } catch (error) {
    throw new Error(`seed ${seed}: ${trail.join(", ")}`, { cause: error });
  }
}

test.each<[string, Setting]>([
  ["two members", { members: 2, restoring: 0, dividing: 0, writer: false }],
  ["two members who restore versions too", { members: 2, restoring: 2, dividing: 0, writer: false }],
  ["three members who restore versions too", { members: 3, restoring: 3, dividing: 0, writer: false }],
  ["one who writes, and two who do the rest", { members: 3, restoring: 1, dividing: 0, writer: true }],
  ["two members, one of whom divides the music", { members: 2, restoring: 0, dividing: 1, writer: false }],
  ["three members, one of whom divides the music", { members: 3, restoring: 0, dividing: 1, writer: false }],
  ["two members who divide the music", { members: 2, restoring: 0, dividing: 2, writer: false }],
  ["one who writes, and one who divides the music and restores versions", { members: 2, restoring: 1, dividing: 1, writer: true }],
])("%s, apart: nothing is lost once all is undone", (_, setting) => {
  let wrote = 0;
  for (let seed = 1; seed <= RUNS; seed++) wrote += run(seed, setting);
  expect(wrote).toBeGreaterThan(RUNS);
});
