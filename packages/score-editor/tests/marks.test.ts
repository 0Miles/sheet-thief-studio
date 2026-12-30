// The mark selected (docs/spec/commands.md, 4.1): what selects one and ends it, and what the keys
// and the palette do to it alone.
import { type Mark, type MarkKind, readMarks } from "@studio/score-model";
import { expect, test } from "vitest";

import type { EditorAction, EditorSession } from "../src/index";
import { another, changesOf, type Instrument, member, type Member, type MemberOptions, undoEach } from "./support";

/** A member in a score where the keys `before` were pressed, and the mark of a kind there, selected as a click on it does. */
function open(given: string, before: string, options: MemberOptions = {}) {
  const mine = member({ given, ...options });
  if (before !== "") mine.type(before);
  return { ...mine, ...selecting(mine) };
}
function selecting({ session, at, json }: Member) {
  /** The mark of a kind that is drawn at a position. */
  const markAt = (kind: MarkKind, position = "0", more: Partial<Mark> & { bar?: number } = {}): Mark => {
    const { bar = 0, ...rest } = more;
    const { partId, barId, voice } = at(position, { bar });
    const mark = readMarks(json()).now({ partId, barId, voice, at: position, kind, ...rest });
    if (mark === null) throw new Error(`no ${kind} at ${position}`);
    return mark;
  };
  return {
    markAt,
    select: (kind: MarkKind, position?: string, more?: Partial<Mark> & { bar?: number }) => expect(session.selectMark(markAt(kind, position, more))).toBe(true),
    /** What is selected of marks, in short: `tie 0:1/4 n72`. */
    selectedMark: () => session.mark && [session.mark.kind, `${json().bars.findIndex(({ id }) => id === session.mark!.barId)}:${session.mark.at}`, session.mark.key].filter(Boolean).join(" "),
  };
}
const staff = (given: string, before = "", options: MemberOptions = {}) => open(given, before, { parts: ["pitched"], ...options });

test("the cursor goes to its first beat, on its note, and the selection and input mode end", () => {
  const { session, type, select, selectedMark, place, selected, mode } = staff("C5+E5/4 C5+E5/4 C5/4 D5/4", "Shift+→ Shift+→ S", { given: (score) => score.write("C5+E5/4 ~C5+~E5/4 C5/4 D5/4") });
  // The beats of a slur, from any of them.
  select("slur", "1/4");
  expect([selectedMark(), place(), selected()]).toEqual(["slur 0:0", expect.stringMatching(/^0:0 /), null]);
  select("tie", "1/4", { key: "n76" });
  const upper = place();
  select("tie", "1/4", { key: "n72" });
  expect(place()).not.toBe(upper);
  type("N");
  expect(session.mark).toBeNull();
  select("slur");
  expect(mode()).toBe("normal 4");
  expect(selectedMark()).toBe("slur 0:0");
});

test("a move, a selection, a click elsewhere, Esc and input mode end it, and leave the score", () => {
  const { doc, session, type, select, at } = staff("C5/4 D5/4", "Ctrl+D");
  const changes = changesOf(doc);
  for (const end of [() => type("→"), () => type("Shift+→"), () => type("Esc"), () => type("N"), () => session.moveTo(at("0")), () => session.moveTo(at("0"), { bar: true }), () => type("Ctrl+A")]) {
    select("dynamic");
    expect(session.mark).not.toBeNull();
    end();
    expect(session.mark).toBeNull();
  }
  expect(changes.count).toBe(0);
});

test("one that is not there is not selected, and nothing changes", () => {
  const { session, markAt, type, place } = staff("C5/4 D5/4", "Ctrl+D →");
  const dynamic = markAt("dynamic");
  const before = place();
  expect(session.selectMark({ ...dynamic, at: "1/4" })).toBe(false);
  expect(session.selectMark({ ...dynamic, partId: "gone" })).toBe(false);
  expect([session.mark, place()]).toEqual([null, before]);
  type("Esc");
});

/** Marks on the first of two notes, or over both: the keys that put one there, the action, or what a box saves. */
const MARKS: [kind: MarkKind, instrument: Instrument, put: string | EditorAction | ((session: EditorSession) => boolean), at?: string][] = [
  ["dynamic", "pitched", "Ctrl+D"],
  ["slur", "pitched", "Shift+→ S"],
  ["hairpin", "pitched", "Shift+→ Shift+,"],
  ["accent", "pitched", "Shift+V"],
  ["grace", "pitched", "/"],
  ["fermata", "pitched", { effect: "fermata" }],
  ["stroke", "fretted", { effect: "setStroke", stroke: "down" }],
  ["slap", "fretted", { effect: "setSlapPop", slapPop: "slap" }],
  ["legato", "fretted", "Shift+H"],
  ["slideOut", "fretted", "Shift+D Shift+D Shift+D"],
  ["bend", "fretted", "Shift+B"],
  ["vibrato", "fretted", "Shift+Y"],
  ["letRing", "fretted", "Shift+→ Shift+L"],
  ["palmMute", "fretted", "Shift+P"],
  ["harmonic", "fretted", "Shift+N"],
  ["tap", "fretted", "Shift+K"],
  ["text", "percussion", (session) => session.setText(session.cursor!, "fill")],
  ["chord", "fretted", (session) => session.setChord(session.cursor!, { name: "Am", diagram: { frets: [0, 1, 2, 2, 0, -1], firstFret: 1 } })],
  ["lyric", "fretted", (session) => session.setLyric(session.cursor!, "la")],
  ["lyric2", "pitched", (session) => session.setLyric(session.cursor!, "la", "lyric2")],
  ["lyric3", "pitched", (session) => session.setLyric(session.cursor!, "la", "lyric3")],
  ["lyric4", "pitched", (session) => session.setLyric(session.cursor!, "la", "lyric4")],
];

test.each(MARKS)("Delete and Backspace take a %s away on a %s part, in one step, and leave the notes; undone, it is selected again", (kind, instrument, put) => {
  for (const key of ["Delete", "Backspace"]) {
    const mine = member({ parts: [instrument], given: { fretted: "s1=5/4 s1=7/4", percussion: "snare/4 kick/4", pitched: "C5/4 D5/4", grand: "C5/4 D5/4" }[instrument] });
    const { doc, session, shown, type } = mine;
    const { select, selectedMark } = selecting(mine);
    const plain = shown();
    if (typeof put === "string") type(put);
    else if (typeof put === "function") put(session);
    else session.run(put);
    const marked = shown();
    expect(marked).not.toBe(plain);
    select(kind);
    const changes = changesOf(doc);
    type(key);
    expect(changes.count).toBe(1);
    expect(shown()).toBe(plain);
    expect(session.mark).toBeNull();
    type("Ctrl+Z");
    expect(shown()).toBe(marked);
    expect(selectedMark()).toBe(`${kind} 0:0${session.mark!.key ? ` ${session.mark!.key}` : ""}`);
    type("Ctrl+Y");
    expect([shown(), session.mark]).toEqual([plain, null]);
  }
});

test("one tie of a chord goes, by Delete and by its own key; the other stays", () => {
  for (const key of ["Delete", "T"]) {
    const { select, session, type, shown } = staff("C5+E5/4 ~C5+~E5/4");
    select("tie", "1/4", { key: "n76" });
    expect(session.tied).toBe(true);
    type(key);
    expect(shown()).toBe("C5+E5/4 ~C5+E5/4 _/2 | ");
  }
});

test("a tuplet goes with its notes, a rest as long in its place", () => {
  const { select, type, shown, place, session } = staff("C5/4 D5/4", "Ctrl+3");
  select("tuplet");
  type("Delete");
  expect(shown()).toBe("r/4 D5/4 _/2 | ");
  expect(place()).toMatch(/^0:0 /);
  undoEach(session, shown, ["C5/8t3 r/8t3 r/8t3 D5/4 _/2 | ", "C5/4 D5/4 _/2 | "]);
});

test("a tile or a key of the same kind takes its place, there only; the same one again takes it away", () => {
  const { session, type, shown, select, selectedMark } = staff("C5/4 D5/4 E5/4", "Shift+V → Shift+V");
  select("accent");
  type("Shift+O");
  expect(shown()).toBe("C5{marcato}/4 D5{accent}/4 E5/4 _/4 | ");
  expect(selectedMark()).toBe("marcato 0:0");
  type("Shift+O");
  expect(shown()).toBe("C5/4 D5{accent}/4 E5/4 _/4 | ");
  expect(session.mark).toBeNull();
  session.run({ effect: "dynamic", dynamic: "p" });
  select("dynamic");
  session.run({ effect: "dynamic", dynamic: "ff" });
  expect(shown()).toBe("C5/4{dynamic=ff} D5{accent}/4 E5/4 _/4 | ");
  expect(selectedMark()).toBe("dynamic 0:0");
});

test("a hairpin turned the other way is turned over every beat of it", () => {
  const { type, shown, select, selectedMark } = staff("C5/4 D5/4 E5/4", "Shift+→ Shift+→ Shift+,");
  select("hairpin", "1/4");
  type("Shift+.");
  expect(shown()).toBe("C5/4{hairpin=decrescendo} D5/4{hairpin=decrescendo} E5/4{hairpin=decrescendo} _/4 | ");
  expect(selectedMark()).toBe("hairpin 0:0");
});

test("a technique of a TAB is changed on the notes that have it, not on the others of the chord", () => {
  const { session, type, shown, select } = open("s1=5+s2=7/4", "Shift+B");
  select("bend");
  session.run({ effect: "setBend", bend: { type: "preBend", semitones: 1 } });
  expect(shown()).toMatch(/^s1=5\{bend=preBend 1\}\+s2=7\/4 /);
  type("Shift+Y");
  // Another kind goes on the note, and the bend stays selected.
  expect(session.mark?.kind).toBe("bend");
});

test("the keys of notes do nothing to the note under a mark", () => {
  const { doc, session, type, select } = staff("C5/4 D5/4", "Ctrl+D");
  select("dynamic");
  const changes = changesOf(doc);
  type("↑ ↓ Ctrl+↑ 5 . Q W C Shift+E 0 R Alt+3 + Ctrl+3 Ctrl+Alt+2");
  expect(changes.count).toBe(0);
  expect(session.mark?.kind).toBe("dynamic");
  // Nor is a mark something to put elsewhere.
  expect([session.copy(), session.cut()]).toEqual([null, null]);
  expect(changes.count).toBe(0);
});

test("what has to be there stays, and the member is told why", () => {
  const { doc, type, select, hints, session } = staff("C5/4");
  const changes = changesOf(doc);
  for (const kind of ["timeSig", "clef", "tempo"] as const) {
    select(kind);
    type("Delete");
    expect(session.mark?.kind).toBe(kind);
  }
  expect(hints).toEqual(["timeSigStays", "clefStays", "tempoStays"]);
  expect(changes.count).toBe(0);
});

test("what is written on bars goes by itself, and is still selected while it is changed", () => {
  const { session, type, select, json, selectedMark } = staff("C5/4", "", { bars: 3 });
  session.setTempo(90);
  session.setSection("Verse");
  session.setRepeat({ times: 3 });
  select("tempo");
  session.setTempo(100);
  expect(selectedMark()).toBe("tempo 0:0");
  type("Delete");
  expect(json().bars[0]).toMatchObject({ section: "Verse", repeatEnd: 3 });
  expect(json().bars[0]!.tempo).toBeUndefined();
  select("repeatEnd");
  type("Delete");
  expect(json().bars[0]!.repeatEnd).toBeUndefined();
  expect(json().bars[0]!.section).toBe("Verse");
});

test("another member taking the mark away ends it; one who changes something else does not, and is not told of it", () => {
  const mine = member({ parts: ["pitched"], given: "C5/4 D5/4" });
  mine.type("Ctrl+D");
  const { select, selectedMark } = selecting(mine);
  const theirs = another(mine);
  select("dynamic");
  expect(JSON.stringify(mine.session.presence())).not.toContain("dynamic");
  theirs.type("→ Shift+V");
  theirs.send();
  expect(selectedMark()).toBe("dynamic 0:0");
  let told = 0;
  mine.session.onPresence(() => (told += 1));
  theirs.session.moveTo(theirs.at("0"));
  theirs.session.run({ effect: "dynamic", dynamic: null });
  theirs.send();
  expect([mine.session.mark, told]).toEqual([null, 1]);
});

test("another member dividing the music into other bars, or undoing that, ends it: a mark like it is in its place now, which Delete does not take", () => {
  const mine = member({ parts: ["pitched"], bars: 2, given: ({ write }) => (write("C5/4 D5/4 E5/4 F5/4"), write("G5/4 A5/4 B5/4 C5/4", { bar: 1 })) });
  mine.type("Shift+Ctrl+End Shift+V Esc Home");
  const { select, selectedMark } = selecting(mine);
  const theirs = another(mine);
  for (const divide of [() => theirs.session.setTimeSig({ numerator: 3, denominator: 4 }), () => theirs.type("Ctrl+Z")]) {
    select("accent", "1/4", { bar: 1 });
    divide();
    theirs.send();
    expect([mine.session.mark, mine.json()]).toEqual([null, theirs.json()]);
    expect(selecting(mine).markAt("accent", "1/4", { bar: 1 }).kind).toBe("accent");
  }
  select("accent", "1/4", { bar: 1 });
  theirs.session.moveTo(theirs.at("0"));
  theirs.type("Shift+V");
  theirs.send();
  expect(selectedMark()).toBe("accent 1:1/4");
});

test("a slur another member makes start sooner is still selected, the cursor on its beat now", () => {
  const mine = member({ parts: ["pitched"], given: "C5/4 D5/4 E5/4 F5/4" });
  const { select, selectedMark } = selecting(mine);
  mine.type("→ Shift+→ S");
  const theirs = another(mine);
  select("slur", "1/4");
  theirs.type("Shift+→ S");
  theirs.send();
  expect(selectedMark()).toBe("slur 0:0");
  expect(mine.place()).toMatch(/^0:0 /);
});

test("who only looks at the score may select a mark, and not take it away", () => {
  const mine = member({ parts: ["pitched"], given: "C5/4 D5/4" });
  mine.type("Ctrl+D");
  const theirs = another(mine, { readOnly: true });
  const { select } = selecting(theirs);
  select("dynamic");
  expect(theirs.session.run({ effect: "delete" })).toBe(false);
  expect(theirs.refused.count).toBe(1);
  expect(theirs.session.mark?.kind).toBe("dynamic");
  expect(theirs.shown()).toBe(mine.shown());
});

test("a part no longer shown takes its mark with it, and none of a hidden part is selected", () => {
  const mine = member({ parts: ["pitched", "pitched"], given: "C5/4" });
  mine.type("Ctrl+D");
  const { select, markAt } = selecting(mine);
  const dynamic = markAt("dynamic");
  select("dynamic");
  mine.session.hide([mine.partIds[0]!]);
  expect(mine.session.mark).toBeNull();
  expect(mine.session.selectMark(dynamic)).toBe(false);
  expect(mine.session.cursor?.partId).toBe(mine.partIds[1]);
});

test("a fermata goes from every part shown at its time, one in a hidden part stays and says why", () => {
  const mine = member({ parts: ["pitched", "pitched"], given: (score) => (score.write("C5/4"), score.write("E5/4", { part: 1 })) });
  mine.session.run({ effect: "fermata" });
  mine.session.moveTo(mine.at("0", { part: 1 }));
  mine.session.run({ effect: "fermata" });
  const { select } = selecting(mine);
  const plain = (part: number) => mine.shown({ part });
  select("fermata");
  mine.type("Delete");
  expect([plain(0), plain(1)]).toEqual(["C5/4 _/4 _/2 | ", "E5/4 _/4 _/2 | "]);
  mine.type("Ctrl+Z");
  mine.session.hide([mine.partIds[1]!]);
  select("fermata");
  mine.type("Delete");
  expect([plain(0), plain(1)]).toEqual(["C5/4 _/4 _/2 | ", "E5/4{fermata} _/4 _/2 | "]);
});

test("the text of a beat is edited from its mark: Enter opens its box, and the mark stays selected with the new text", () => {
  const mine = member({ parts: ["pitched"], given: "C5/4 D5/4" });
  mine.session.setText(mine.at("0"), "Am");
  const { select } = selecting(mine);
  const asked: (string | null | undefined)[] = [];
  mine.session.onEditText(({ text }) => asked.push(text));
  select("text");
  mine.type("Enter");
  expect(asked).toEqual(["Am"]);
  mine.session.setText(mine.at("0"), "C7");
  expect(mine.session.mark?.kind).toBe("text");
  mine.session.setText(mine.at("0"), "");
  expect(mine.session.mark).toBeNull();
});

test("each mark is reached from the keyboard, in the order of the score, there and back", () => {
  const { type, select, selectedMark, session, place } = staff("C5/4 D5/4", "Ctrl+D Shift+V Shift+→ S", { bars: 1 });
  type("Ctrl+Home");
  const seen = [];
  for (let step = 0; step < 12; step++) {
    type("]");
    seen.push(selectedMark() ?? place()!.replace(/ .*/, ""));
  }
  expect(seen.slice(0, 9)).toEqual(["clef 0:0", "tempo 0:0", "timeSig 0:0", "dynamic 0:0", "slur 0:0", "accent 0:0", "0:1/4", "0:1/2", "0:1/2"]);
  select("slur");
  type("[");
  expect(selectedMark()).toBe("dynamic 0:0");
  // From typing, too, which ends.
  type("N ]");
  expect(session.input.mode).toBe("normal");
});
