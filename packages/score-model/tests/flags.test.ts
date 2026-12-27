// What a score's flags are (docs/spec/flags.md, docs/adr/0007): computed from the score as plain
// data, never stored, in the order Shift+F8 goes through them.
import { expect, test } from "vitest";

import { type BeatJSON, type Cursor, type Flag, flagsOf, type InvalidContentFlag, nextFlag, type NoteJSON, type PartJSON, SCHEMA_VERSION, type ScoreJSON, stillAt } from "../src/index";

/** A quarter at a position, holding these notes. */
const quarter = (at: string, notes: Record<string, NoteJSON> = {}): BeatJSON => ({ at, value: 4, dots: 0, notes });

/** A guitar whose content is given by bar id, each bar's first voice holding the beats given. */
function guitar(id: string, content: Record<string, BeatJSON[]>): PartJSON {
  return {
    id,
    name: id,
    kind: "fretted",
    tuning: [64, 59, 55, 50, 45, 40],
    capo: 0,
    program: 25,
    staves: [{ clef: "tab" }],
    content: Object.fromEntries(Object.entries(content).map(([barId, beats]) => [barId, { "0:0": beats }])),
  };
}

/** A score of bars of 3/4 ("a", "b", "c"), with these parts. */
function score(...parts: PartJSON[]): ScoreJSON {
  const timeSig = { numerator: 3, denominator: 4 } as const;
  return { schemaVersion: SCHEMA_VERSION, title: "Demo", bars: ["a", "b", "c"].map((id) => ({ id, timeSig })), parts };
}

/** Quarters on string 3, one after the other: three fill a bar of 3/4. */
const full = (...notes: NoteJSON[]): BeatJSON[] => notes.map((note, index) => quarter(["0", "1/4", "1/2", "3/4"][index]!, { s3: note }));

/** Where a flag of a note stands, its bar and its position: "a:1/4". */
const where = (flag: Flag) => ("at" in flag ? `${flag.barId}:${flag.at}` : undefined);

const danglingTies = (flags: Flag[]) => flags.filter((flag) => flag.kind === "danglingTie");

test("a tie on the same string and fret as the note just before it, in its bar or the last of the bar before, is not flagged", () => {
  const flags = flagsOf(score(guitar("g", { a: full({ fret: 5 }, { fret: 5, tie: true }, { fret: 7 }), b: full({ fret: 7, tie: true }, { fret: 7, tie: true }, { fret: 2 }) })));
  expect(flags).toEqual([]);
});

test("a tie on another fret than the note before is dangling, in its bar as from the bar before", () => {
  const flags = flagsOf(score(guitar("g", { a: full({ fret: 5 }, { fret: 6, tie: true }, { fret: 7 }), b: full({ fret: 8, tie: true }, { fret: 1 }, { fret: 1 }) })));
  expect(flags).toEqual([
    { kind: "danglingTie", partId: "g", barId: "a", voice: "0:0", at: "1/4", noteKey: "s3" },
    { kind: "danglingTie", partId: "g", barId: "b", voice: "0:0", at: "0", noteKey: "s3" },
  ]);
});

test("a tie with no note before it is dangling: the first beat of the score, after a rest, after a beat without that string, after an empty bar", () => {
  const part = guitar("g", {
    a: [quarter("0", { s3: { fret: 5, tie: true } }), quarter("1/4"), quarter("1/2", { s3: { fret: 5, tie: true } })],
    b: [quarter("0", { s2: { fret: 5 } }), quarter("1/4", { s3: { fret: 5, tie: true } }), quarter("1/2", { s3: { fret: 5 } })],
    c: [quarter("0", { s3: { fret: 5, tie: true } }), quarter("1/4"), quarter("1/2")],
  });
  expect(danglingTies(flagsOf(score(part))).map(where)).toEqual(["a:0", "a:1/2", "b:1/4"]);
  // The bar before the first beat of c is b, whose last beat holds fret 5 on string 3; emptied, there is no note before it.
  part.content.b = { "0:0": [] };
  expect(danglingTies(flagsOf(score(part))).map(where)).toEqual(["a:0", "a:1/2", "c:0"]);
});

test("the note before is looked for in the same voice of the same part only", () => {
  const first = guitar("g", { a: full({ fret: 5 }, { fret: 5 }, { fret: 5 }) });
  const second = guitar("h", { a: [], b: full({ fret: 5, tie: true }, { fret: 5 }, { fret: 5 }) });
  // Bar a of the second guitar is empty: what the first guitar holds there does not count.
  expect(danglingTies(flagsOf(score(first, second)))).toEqual([{ kind: "danglingTie", partId: "h", barId: "b", voice: "0:0", at: "0", noteKey: "s3" }]);
  const voices = guitar("g", { a: [] });
  voices.content.a = { "0:0": [quarter("0", { s3: { fret: 5 } })], "0:1": [quarter("0", { s3: { fret: 5, tie: true } })] };
  expect(danglingTies(flagsOf(score(voices))).map((flag) => [flag.voice, where(flag)])).toEqual([["0:1", "a:0"]]);
});

test("on a pitched part, a tie continues the same pitch on the beat before", () => {
  const bass: PartJSON = {
    id: "p",
    name: "p",
    kind: "pitched",
    tuning: [],
    capo: 0,
    program: 0,
    staves: [{ clef: "treble" }],
    content: { a: { "0:0": [quarter("0", { n60: {} }), quarter("1/4", { n60: { tie: true } }), quarter("1/2", { n62: { tie: true } })] } },
  };
  expect(danglingTies(flagsOf(score(bass)))).toEqual([{ kind: "danglingTie", partId: "p", barId: "a", voice: "0:0", at: "1/2", noteKey: "n62" }]);
});

test("on a keyboard part, a tie looks for the same pitch on the beat before in its own staff and voice, in its bar or the last of the bar before (#49)", () => {
  const keys: PartJSON = {
    id: "k",
    name: "k",
    kind: "pitched",
    tuning: [],
    capo: 0,
    program: 0,
    staves: [{ clef: "treble" }, { clef: "bass" }],
    content: {
      // C♯5 then D♭5, the same pitch spelled otherwise: it goes on. Then E5 tied to a chord without it.
      a: {
        "0:0": [quarter("0", { n73: { spell: "C#" } }), quarter("1/4", { n73: { spell: "Db", tie: true }, n76: { spell: "E" } }), quarter("1/2", { n77: { spell: "F" }, n79: { spell: "G", tie: true } })],
        "1:0": [{ at: "0", value: 2, dots: 1, notes: { n48: { spell: "C" } } }],
      },
      // Across the bar line: F5 goes on from the F before; on the bass staff C3 goes on, D3 does not.
      b: {
        "0:0": [quarter("0", { n77: { spell: "F", tie: true }, n74: { spell: "D", tie: true } })],
        "1:0": [quarter("0", { n48: { spell: "C", tie: true }, n50: { spell: "D", tie: true } })],
        "1:1": [quarter("0", { n48: { spell: "C", tie: true } })],
      },
    },
  };
  expect(danglingTies(flagsOf(score(keys))).map((flag) => "noteKey" in flag && [flag.voice, where(flag), flag.noteKey])).toEqual([
    ["0:0", "a:1/2", "n79"],
    ["0:0", "b:0", "n74"],
    ["1:0", "b:0", "n50"],
    // The second voice of the bass staff has nothing before it: the first voice's C does not count.
    ["1:1", "b:0", "n48"],
  ]);
});

test("time nothing is written in is a rest: no bar is too short, and a tie or a link does not go on over it", () => {
  const part = guitar("g", {
    a: [quarter("0", { s3: { fret: 5, legato: true } }), quarter("1/2", { s3: { fret: 5, tie: true } })],
    // The last quarter of bar b is empty: what bar c starts with has nothing just before it.
    b: [quarter("0", { s3: { fret: 5, tie: true } }), quarter("1/4", { s3: { fret: 7, slideOut: "shift" } })],
    c: [quarter("0", { s3: { fret: 7, tie: true } })],
  });
  expect(flagsOf(score(part))).toEqual([
    { kind: "danglingLink", partId: "g", barId: "a", voice: "0:0", at: "0", noteKey: "s3" },
    { kind: "danglingTie", partId: "g", barId: "a", voice: "0:0", at: "1/2", noteKey: "s3" },
    { kind: "danglingLink", partId: "g", barId: "b", voice: "0:0", at: "1/4", noteKey: "s3" },
    { kind: "danglingTie", partId: "g", barId: "c", voice: "0:0", at: "0", noteKey: "s3" },
  ]);
});

test("a voice is overfull when a beat starts before the one before it ends, or goes on past the end of the bar: once for each voice and bar", () => {
  const beat = (at: string, value: 1 | 2 | 4, dots: 0 | 1 = 0): BeatJSON => ({ at, value, dots, notes: {} });
  const overfull = (...beats: BeatJSON[]) => flagsOf(score(guitar("g", { a: beats })));
  const flag = { kind: "overfull", partId: "g", barId: "a", voice: "0:0" };
  // Full, or with room left; a beat right where the one before it ends.
  expect([overfull(), overfull(beat("0", 2, 1)), overfull(beat("0", 4), beat("1/4", 2)), overfull(beat("1/2", 4))]).toEqual([[], [], [], []]);
  expect(overfull(beat("0", 2), beat("1/4", 2))).toEqual([flag]);
  // Under a longer one that is not the one just before it.
  expect(overfull(beat("0", 2, 1), beat("1/4", 4), beat("1/2", 4))).toEqual([flag]);
  // Past the bar, after it, and right at its end.
  expect([overfull(beat("1/2", 2)), overfull(beat("5/4", 4)), overfull(beat("3/4", 4))]).toEqual([[flag], [flag], [flag]]);
  // Both, and more than once: one flag.
  expect(overfull(beat("0", 1), beat("1/4", 1), beat("1/2", 1))).toEqual([flag]);
  // Tuplets fill their bar exactly.
  const triplet = (at: string): BeatJSON => ({ at, value: 2, dots: 0, tuplet: { actual: 3, normal: 2, start: "0", end: "1" }, notes: {} });
  const timeSig = { numerator: 4, denominator: 4 } as const;
  const inFour = score(guitar("g", { a: [triplet("0"), triplet("1/3"), triplet("2/3")] }));
  inFour.bars[0]!.timeSig = timeSig;
  expect(flagsOf(inFour)).toEqual([]);
  // Each voice by itself.
  const part = guitar("g", { a: [beat("0", 2, 1)] });
  part.content.a!["0:1"] = [beat("0", 1)];
  part.content.b = { "0:0": [beat("0", 1)] };
  expect(flagsOf(score(part))).toEqual([{ ...flag, voice: "0:1" }, { ...flag, barId: "b" }]);
});

test("a pickup bar is as long as what is in it: a tie goes on from its last beat into the next bar; past its time signature it is overfull as any", () => {
  const part = guitar("g", { a: [quarter("0", { s3: { fret: 1 } })], b: [quarter("0", { s3: { fret: 1, tie: true } })] });
  const pickup = score(part);
  // As a bar like any other, the rest of its time is between the two.
  expect(flagsOf(pickup).map((flag) => [flag.kind, where(flag)])).toEqual([["danglingTie", "b:0"]]);
  pickup.bars[0]!.anacrusis = true;
  expect(flagsOf(pickup)).toEqual([]);
  part.content.a = { "0:0": full({ fret: 1 }, { fret: 1 }, { fret: 1 }, { fret: 1 }) };
  expect(flagsOf(pickup)).toEqual([{ kind: "overfull", partId: "g", barId: "a", voice: "0:0" }]);
});

test("flags come in score order, the invalid content read among them: by part, bar, voice, then position", () => {
  const long: BeatJSON = { at: "0", value: 1, dots: 0, notes: { s3: { fret: 5, tie: true } } };
  const first = guitar("g", { a: [long], b: full({ fret: 1 }, { fret: 1 }, { fret: 1 }) });
  first.content.b!["0:1"] = [{ ...long, notes: { s3: { fret: 2, tie: true } } }, quarter("1/2", { s3: { fret: 7, tie: true } })];
  const second = guitar("h", { a: [long] });
  const invalid: InvalidContentFlag[] = [
    { kind: "invalidContent", partId: "h", barId: "a", voice: "0:0", at: "gone", what: "beat" },
    { kind: "invalidContent", partId: "g", barId: "b", voice: "0:1", at: "1/12", what: "beat" },
    { kind: "invalidContent", partId: "g", barId: "b", voice: "0:0", at: "1/4", noteKey: "s9", what: "note" },
    { kind: "invalidContent", partId: "lost", what: "part.kind" },
    { kind: "invalidContent", barId: "c", what: "bar.timeSig" },
    { kind: "invalidContent", partId: "g", what: "part.name" },
    { kind: "invalidContent", what: "meta.title" },
  ];
  expect(flagsOf(score(first, second), invalid)).toEqual([
    { kind: "invalidContent", what: "meta.title" },
    { kind: "invalidContent", barId: "c", what: "bar.timeSig" },
    { kind: "invalidContent", partId: "g", what: "part.name" },
    { kind: "overfull", partId: "g", barId: "a", voice: "0:0" },
    { kind: "danglingTie", partId: "g", barId: "a", voice: "0:0", at: "0", noteKey: "s3" },
    { kind: "invalidContent", partId: "g", barId: "b", voice: "0:0", at: "1/4", noteKey: "s9", what: "note" },
    { kind: "overfull", partId: "g", barId: "b", voice: "0:1" },
    { kind: "danglingTie", partId: "g", barId: "b", voice: "0:1", at: "0", noteKey: "s3" },
    { kind: "invalidContent", partId: "g", barId: "b", voice: "0:1", at: "1/12", what: "beat" },
    { kind: "danglingTie", partId: "g", barId: "b", voice: "0:1", at: "1/2", noteKey: "s3" },
    { kind: "overfull", partId: "h", barId: "a", voice: "0:0" },
    { kind: "danglingTie", partId: "h", barId: "a", voice: "0:0", at: "0", noteKey: "s3" },
    // Where nothing can stand: after what is in the score.
    { kind: "invalidContent", partId: "h", barId: "a", voice: "0:0", at: "gone", what: "beat" },
    { kind: "invalidContent", partId: "lost", what: "part.kind" },
  ]);
});

// Shift+F8 (docs/spec/flags.md, section 4): the cursor goes to the next flag, in the order of the list,
// from the first again after the last.
const at = (partId: string, barId: string, position = "0", line = 1): Cursor => ({ partId, barId, voice: "0:0", at: position, line });

test("Shift+F8 goes from the cursor to the next flag after it in score order, and from the last back to the first", () => {
  const part = guitar("g", {
    a: full({ fret: 1 }, { fret: 1 }, { fret: 1 }),
    b: [quarter("0", { s3: { fret: 1 } }), { at: "1/4", value: 1, dots: 0, notes: { s2: { fret: 4, tie: true } } }],
    c: [],
  });
  const json = score(part);
  const flags = flagsOf(json);
  expect(flags.map((flag) => flag.kind)).toEqual(["overfull", "danglingTie"]);
  // From bar a: the overfull bar b, its first beat, on the line the cursor was on.
  const bar = nextFlag(json, flags, at("g", "a", "1/4", 4));
  expect(bar).toEqual({ flag: flags[0], cursor: at("g", "b", "0", 4) });
  // Stopped there, the next is the tie on b's second beat, on its string.
  const tie = nextFlag(json, flags, at("g", "b", "0", 4), { stopped: bar });
  expect(tie).toEqual({ flag: flags[1], cursor: at("g", "b", "1/4", 2) });
  expect(stillAt(tie, at("g", "b", "1/4", 2), flags)).toBe(true);
  // Moved onto the first beat of b without Shift+F8: past the bar's flag, the tie is next.
  expect(nextFlag(json, flags, at("g", "b", "0"))?.flag).toEqual(flags[1]);
  // From the tie, or from anywhere after it: back to the first.
  expect(nextFlag(json, flags, at("g", "b", "1/4", 2), { stopped: tie })?.flag).toEqual(flags[0]);
  // A stop the cursor has left is no longer one: on from the cursor.
  expect(stillAt(bar, at("g", "b", "1/4", 2), flags)).toBe(false);
  expect(nextFlag(json, flags, at("g", "a", "0"), { stopped: tie })?.flag).toEqual(flags[0]);
  expect(nextFlag(json, flags, at("g", "c"))?.flag).toEqual(flags[0]);
  // Without a cursor (none yet), the first.
  expect(nextFlag(json, flags, null)?.flag).toEqual(flags[0]);
  expect(nextFlag(json, [], at("g", "a", "0"))).toBeNull();
});

test("two flags on one beat are stopped at one after the other; a flag Shift+F8 stopped at that is gone goes on from where it was", () => {
  const part = guitar("g", { a: [quarter("0", { s1: { fret: 1, tie: true }, s2: { fret: 2, tie: true } }), quarter("1/4"), quarter("1/2", { s3: { fret: 3, tie: true } })] });
  const json = score(part);
  const flags = flagsOf(json);
  expect(flags).toHaveLength(3);
  const first = nextFlag(json, flags, null)!;
  expect(first.cursor).toEqual(at("g", "a", "0", 1));
  expect(nextFlag(json, flags, first.cursor, { stopped: first })).toEqual({ flag: flags[1], cursor: at("g", "a", "0", 2) });
  // The first tie is untied: the flag Shift+F8 stopped at is no longer there.
  const untied = flagsOf(score(guitar("g", { a: [quarter("0", { s1: { fret: 1 }, s2: { fret: 2, tie: true } }), quarter("1/4"), quarter("1/2", { s3: { fret: 3, tie: true } })] })));
  expect(stillAt(first, first.cursor, untied)).toBe(false);
  expect(nextFlag(json, untied, first.cursor, { stopped: first })?.flag).toEqual(untied[1]);
});

test("Shift+F8 does not stop where the cursor cannot go: the parts not given, a part or a bar not in the score, the score as a whole", () => {
  const long: BeatJSON = { at: "0", value: 1, dots: 0, notes: {} };
  const first = guitar("g", { a: [long] });
  const second = guitar("h", { b: [long] });
  const json = score(first, second);
  const invalid: InvalidContentFlag[] = [
    { kind: "invalidContent", what: "meta.title" },
    { kind: "invalidContent", partId: "lost", what: "part.kind" },
    { kind: "invalidContent", partId: "g", barId: "gone", what: "bar" },
  ];
  const flags = flagsOf(json, invalid);
  expect(nextFlag(json, flags, null)?.cursor).toEqual(at("g", "a", "0"));
  expect(nextFlag(json, flags, at("g", "a", "0"))?.cursor).toEqual(at("h", "b", "0"));
  // Only the first guitar is shown: Shift+F8 stays in it.
  expect(nextFlag(json, flags, at("g", "a", "0"), { partIds: ["g"] })?.cursor).toEqual(at("g", "a", "0"));
  // A part's invalid content goes to its first bar; one in a voice the part does not have, to its first voice.
  const named = flagsOf(json, [{ kind: "invalidContent", partId: "h", what: "part.name" }, { kind: "invalidContent", partId: "h", barId: "c", voice: "5:0", what: "voice" }]);
  expect(nextFlag(json, named, at("g", "a", "0"), { partIds: ["h"] })?.cursor).toEqual(at("h", "a"));
  expect(nextFlag(json, named, at("h", "b", "0"), { partIds: ["h"] })?.cursor).toEqual(at("h", "c"));
});

test("Shift+F8 goes to the place that holds a beat reading left out, and to the first place of a voice with nothing in it", () => {
  const part = guitar("g", { a: [quarter("0"), quarter("1/4")] });
  const json = score(part);
  const to = (flag: Omit<InvalidContentFlag, "kind" | "what">) => {
    const flags = flagsOf(json, [{ kind: "invalidContent", what: "beat", partId: "g", ...flag }]);
    return nextFlag(json, flags, null)?.cursor;
  };
  // In the middle of the second quarter; in the rest after it; at no position at all.
  expect(to({ barId: "a", voice: "0:0", at: "3/8" })).toEqual(at("g", "a", "1/4"));
  expect(to({ barId: "a", voice: "0:0", at: "5/8" })).toEqual(at("g", "a", "1/2"));
  expect(to({ barId: "a", voice: "0:0", at: "x1" })).toEqual(at("g", "a", "0"));
  expect(to({ barId: "c", voice: "0:0", at: "1/2" })).toEqual(at("g", "c", "0"));
});

// Links (#27): a hammer-on or pull-off, and a slide out that goes on to a note, go on to the note
// on its string on the beat just after it, in its bar or the first beat of the next bar.
const danglingLinks = (flags: Flag[]) => flags.filter((flag) => flag.kind === "danglingLink").map(where);

test("a link with a note on its string on the beat after it, in its bar, is not dangling", () => {
  const flags = flagsOf(score(guitar("g", { a: full({ fret: 5, legato: true }, { fret: 7, slideOut: "legato" }, { fret: 9, slideOut: "shift" }), b: full({ fret: 5 }, { fret: 5 }, { fret: 5 }) })));
  expect(flags).toEqual([]);
});

test("a link on the last beat of its bar goes on to the first beat of the next bar", () => {
  const flags = flagsOf(score(guitar("g", { a: full({ fret: 5 }, { fret: 5 }, { fret: 5, legato: true }), b: full({ fret: 7 }, { fret: 7 }, { fret: 7 }) })));
  expect(flags).toEqual([]);
});

test("a link with no note after it is dangling: on the last beat of the score, before a rest, before an empty bar, and when the next bar starts with a rest", () => {
  const part = guitar("g", {
    a: [quarter("0", { s3: { fret: 5, legato: true } }), quarter("1/4"), quarter("1/2", { s3: { fret: 5, slideOut: "shift" } })],
    b: [],
    c: [quarter("0", { s3: { fret: 5, slideOut: "legato" } }), quarter("1/4", { s3: { fret: 7 } }), quarter("1/2", { s3: { fret: 9, legato: true } })],
  });
  const flags = flagsOf(score(part));
  expect(danglingLinks(flags)).toEqual(["a:0", "a:1/2", "c:1/2"]);
  expect(flags.find((flag) => flag.kind === "danglingLink")).toEqual({ kind: "danglingLink", partId: "g", barId: "a", voice: "0:0", at: "0", noteKey: "s3" });
  part.content.b = { "0:0": [quarter("0"), quarter("1/4", { s3: { fret: 2 } }), quarter("1/2", { s3: { fret: 3 } })] };
  expect(danglingLinks(flagsOf(score(part)))).toEqual(["a:0", "a:1/2", "c:1/2"]);
});

test("a link goes on on its own string only: a note on another string after it leaves it dangling", () => {
  const part = guitar("g", { a: full({ fret: 5, legato: true }, { fret: 7 }, { fret: 7 }) });
  part.content.a!["0:0"]![1] = quarter("1/4", { s2: { fret: 7 } });
  part.content.b = { "0:0": [quarter("0", { s4: { fret: 5 } })] };
  part.content.a!["0:0"]![2] = quarter("1/2", { s3: { fret: 5, slideOut: "legato" } });
  expect(danglingLinks(flagsOf(score(part)))).toEqual(["a:0", "a:1/2"]);
});

test("a slide out up or down, and a slide in, go on to no note: they are never dangling", () => {
  const flags = flagsOf(score(guitar("g", { a: full({ fret: 5, slideOut: "outUp" }, { fret: 5, slideIn: "inBelow" }, { fret: 5, slideOut: "outDown" }) })));
  expect(danglingLinks(flags)).toEqual([]);
});

test("the note after is looked for in the same voice only, and a tie and a link on one note are two flags, the tie first", () => {
  const voices = guitar("g", { a: [] });
  voices.content.a = { "0:0": [quarter("0", { s3: { fret: 5, legato: true, tie: true } })], "0:1": [quarter("0", { s3: { fret: 5 } }), quarter("1/4", { s3: { fret: 7 } })] };
  expect(flagsOf(score(voices)).map((flag) => [flag.kind, flag.voice, where(flag)])).toEqual([
    ["danglingTie", "0:0", "a:0"],
    ["danglingLink", "0:0", "a:0"],
  ]);
});
