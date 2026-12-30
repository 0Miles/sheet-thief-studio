// Lyrics mode (#50; docs/spec/keymap.md, 6.2): Ctrl+L or
// Shift+Enter on a staff or a TAB asks for a box beside the beat; in it Space saves the syllable and goes on
// to the next sung beat, `-` saves it with a `-`, an empty box saves a melisma, Delete in an empty
// box takes the lyric away, ↓ and ↑ go from verse to verse, Enter saves and leaves, Esc leaves. A key that goes to an input method
// does nothing.
import { LYRIC_FIELDS, type LyricField, MAX_LYRIC } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import type { Key, LyricRequest, LyricStep } from "../src/index";
import { band, DRUMS, GUITAR, KEYS, KEYS_LOWER, KEYS_SECOND } from "./band";
import { another, changesOf, keyOf, member, type MemberOptions, undoEach } from "./support";

/** A voice of two bars: C, a rest, E, F in the first, G in the second; the cursor on the C. Lyrics mode's requests are kept. */
function voice(options: MemberOptions = {}) {
  const mine = member({
    parts: ["pitched"],
    given: (score) => {
      score.write("C5/4 r/4 E5/4 F5/4");
      score.write("G5/4", { bar: 1 });
    },
    ...options,
  });
  const { session, json, barIds } = mine;
  const requests: LyricRequest[] = [];
  session.onEditLyric((request) => requests.push(request));
  /** The lyric of each beat written, in a verse. */
  const lyrics = (field: LyricField = "lyric") => barIds.flatMap((barId) => (json().parts[0]!.content[barId]?.["0:0"] ?? []).map((beat) => beat[field] ?? null));
  /** A key in the box of the last request, with `typed` in it. */
  const inBox = (typed: string, key: string, more: Partial<Key> = {}): LyricStep => session.pressLyric(requests.at(-1)!, typed, { ...keyOf(key), ...more });
  /** The same, and the box goes on to the request the key gives, as the page's does. */
  const onward = (typed: string, key: string): LyricStep => {
    const step = inBox(typed, key);
    if (typeof step === "object" && step !== null) requests.push(step);
    return step;
  };
  return { ...mine, requests, lyrics, inBox, onward };
}

test("Shift+Enter or Ctrl+L on a rest starts on the next sung beat, where the cursor goes; -, Space and an empty box save, past the rest and into the next bar, each one undo step", () => {
  for (const key of ["Shift+Enter", "Ctrl+L"]) {
    const { type, session, place, requests, lyrics, inBox, onward } = voice();
    type(`→ ${key}`);
    expect(place()).toMatch(/^0:1\/2 /);
    expect(requests).toEqual([{ cursor: session.cursor, field: "lyric", lyric: "" }]);

    expect(onward("Hel", "-")).toMatchObject({ cursor: { at: "3/4" }, lyric: "" });
    expect(place()).toMatch(/^0:3\/4 /);
    expect(onward("lo", "Space")).toMatchObject({ cursor: { at: "0" } });
    expect(place()).toMatch(/^1:0 /);
    // The last sung beat: an empty box is a melisma, and the box stays there.
    expect(inBox("", "Space")).toEqual({ cursor: session.cursor, field: "lyric", lyric: "" });
    expect(lyrics()).toEqual([null, null, "Hel-", "lo", ""]);
    expect(place()).toMatch(/^1:0 /);
    undoEach(session, lyrics, [
      [null, null, "Hel-", "lo", null],
      [null, null, "Hel-", null, null],
      [null, null, null, null, null],
    ]);
  }
});

test("the box opens with the syllable the beat holds; a syllable of 33 characters is refused and the box stays", () => {
  const { type, requests, lyrics, inBox, onward } = voice();
  type("Shift+Enter");
  expect(requests.at(-1)).toMatchObject({ cursor: { at: "0" }, lyric: "" });
  onward("la", "Space");
  expect(inBox("a".repeat(33), "Space")).toBe("stay");
  // With its -, 33.
  expect(inBox("a".repeat(32), "-")).toBe("stay");
  expect(lyrics()).toEqual(["la", null, null, null, null]);
  expect(onward("a".repeat(32), "Space")).toMatchObject({ cursor: { at: "3/4" } });
  expect(inBox("x", "Esc")).toBe("leave");
  expect(lyrics()).toEqual(["la", null, "a".repeat(32), null, null]);

  type("Home Shift+Enter");
  expect(requests.at(-1)).toMatchObject({ cursor: { at: "0" }, lyric: "la" });
  expect(onward("la", "Space")).toMatchObject({ cursor: { at: "1/2" }, lyric: "a".repeat(32) });
});

test("from input mode it is the lyric of the note just written, and input mode ends: words are typed, not notes", () => {
  const { type, mode, place, requests, onward, shown } = voice();
  type("N D");
  expect(place()).toMatch(/^0:1\/4 /);
  type("Shift+Enter");
  expect(mode()).toBe("normal 4");
  expect(requests).toMatchObject([{ cursor: { at: "0" } }]);
  onward("re", "Space");
  expect(shown()).toMatch(/^D5\/4\{lyric=re\} r\/4 E5\/4 /);
});

test("a selection ends when lyrics mode begins", () => {
  const { type, selected, place } = voice();
  type("Shift+→ Shift+→ Ctrl+L");
  expect(selected()).toBeNull();
  expect(place()).toMatch(/^0:1\/2 /);
});

test("a Space, a -, an Enter, an Esc or a Delete that goes to an input method saves nothing and goes nowhere: Zhuyin chooses its word with them", () => {
  const { type, place, requests, lyrics, inBox, doc } = voice();
  type("Shift+Enter");
  const was = place();
  const changes = changesOf(doc);
  for (const key of ["Space", "-", "Enter", "Esc", "Delete"]) {
    expect(inBox("", key, { isComposing: true })).toBeNull();
    expect(inBox("", key, { keyCode: 229 })).toBeNull();
  }
  expect(changes.count).toBe(0);
  expect(place()).toBe(was);
  expect(requests).toHaveLength(1);
  // The word chosen, Space saves it.
  expect(inBox("你", "Space")).toMatchObject({ lyric: "" });
  expect(lyrics()[0]).toBe("你");
});

test("Delete in an empty box takes the beat's lyric away and goes on, with something typed it is the box's; Enter saves and leaves; every other key is the box's own", () => {
  const { type, place, requests, lyrics, inBox, onward } = voice();
  type("Shift+Enter");
  onward("Hel", "-");
  expect(inBox("lo", "Enter")).toBe("leave");
  expect(lyrics()).toEqual(["Hel-", null, "lo", null, null]);
  expect(place()).toMatch(/^0:1\/2 /);

  type("Home Shift+Enter");
  expect(inBox("Hel-", "Delete")).toBeNull();
  expect(onward("", "Delete")).toMatchObject({ cursor: { at: "1/2" }, lyric: "lo" });
  expect(lyrics()).toEqual([null, null, "lo", null, null]);
  for (const key of ["A", "5", "Backspace", "←"]) expect(inBox("lo", key), key).toBeNull();
  expect(inBox("lo", "-", { shiftKey: true })).toBeNull();
  expect(requests).toHaveLength(4);
});

test("on the last note Space, - and Delete save as anywhere and the box stays, so that words typed on write no notes; Enter and Esc leave", () => {
  const { type, session, lyrics, onward, inBox, place } = voice();
  type("Ctrl+→ Shift+Enter");
  const box = (lyric: string) => ({ cursor: session.cursor, field: "lyric", lyric });
  expect(onward("bee", "Space")).toEqual(box("bee"));
  expect(onward("bee", "Space")).toEqual(box("bee"));
  expect(onward("bee", "-")).toEqual(box("bee-"));
  expect(onward("", "Delete")).toEqual(box(""));
  expect(lyrics().at(-1)).toBeNull();
  expect(place()).toMatch(/^1:0 /);
  expect(inBox("dad", "Enter")).toBe("leave");
  expect(lyrics().at(-1)).toBe("dad");
  expect(inBox("x", "Esc")).toBe("leave");
});

test("on drums they are no keys, the button asks for nothing, and no text goes there", () => {
  const { press, session, requests, json, at } = voice({ parts: ["percussion"], given: "kick/4" });
  const before = json();
  expect(press("Shift+Enter")).toBe(false);
  expect(press("Ctrl+L")).toBe(false);
  expect(session.run({ effect: "lyrics" })).toBe(false);
  expect(requests).toEqual([]);
  expect(session.lyricsPlace()).toBeNull();
  expect(session.setLyric(at("0"), "la")).toBe(false);
  expect(json()).toEqual(before);
});

test("on a TAB the words go under the frets as they do under the notes of a staff", () => {
  const { type, place, requests, shown, onward, inBox } = voice({ parts: ["fretted"], given: "s1=5/4 r/4 s2=7/2" });
  type("Shift+Enter");
  expect(requests).toMatchObject([{ cursor: { at: "0" }, field: "lyric", lyric: "" }]);
  expect(onward("Hel", "-")).toMatchObject({ cursor: { at: "1/2" }, lyric: "" });
  // The cursor is on the string of the note there.
  expect(place()).toBe("0:1/2 @2");
  expect(inBox("lo", "Enter")).toBe("leave");
  expect(shown()).toBe("s1=5/4{lyric=Hel-} r/4 s2=7/2{lyric=lo} | ");
});

describe("the four verses", () => {
  test("↓ saves what is typed and goes to the next verse of the beat, ↑ to the one before; Space goes on in the verse the box is in", () => {
    const { type, session, place, lyrics, onward, inBox } = voice();
    type("Shift+Enter");
    const was = place();
    expect(onward("one", "↓")).toEqual({ cursor: session.cursor, field: "lyric2", lyric: "" });
    expect(onward("two", "↓")).toMatchObject({ field: "lyric3", lyric: "" });
    expect(place()).toBe(was);
    expect(onward("three", "Space")).toMatchObject({ cursor: { at: "1/2" }, field: "lyric3", lyric: "" });
    expect(onward("wide", "-")).toMatchObject({ cursor: { at: "3/4" }, field: "lyric3" });
    type("Home");
    session.selectMark({ ...session.cursor!, kind: "lyric2" });
    type("Shift+Enter");
    // A lyric selected is the one the box opens on.
    expect(onward("zwei", "↑")).toMatchObject({ cursor: { at: "0" }, field: "lyric", lyric: "one" });
    expect(inBox("one", "Enter")).toBe("leave");
    expect(LYRIC_FIELDS.map((field) => lyrics(field)[0])).toEqual(["one", "zwei", "three", null]);
    expect(lyrics("lyric3").slice(0, 3)).toEqual(["three", null, "wide-"]);
  });

  test("each is one undo step; an empty box where no lyric is writes none on the way, and one emptied is a melisma, as with Enter", () => {
    const { type, session, lyrics, onward, json } = voice();
    type("Shift+Enter");
    const before = json();
    for (const key of ["↓", "↓", "↓", "↑", "↑", "↑"]) onward("", key);
    expect(json()).toEqual(before);
    expect(session.canUndo).toBe(false);
    onward("la", "↓");
    onward("li", "↑");
    onward("", "↓");
    expect([lyrics()[0], lyrics("lyric2")[0]]).toEqual(["", "li"]);
    undoEach(session, () => [lyrics()[0], lyrics("lyric2")[0]], [
      ["la", "li"],
      ["la", null],
      [null, null],
    ]);
  });

  test("above the first and below the last the key does nothing, with what is typed not saved; one too long is refused and the box stays", () => {
    const { type, lyrics, onward, inBox, doc } = voice();
    type("Shift+Enter");
    expect(inBox("la", "↑")).toBe("nothing");
    for (const key of ["↓", "↓", "↓"]) onward("", key);
    const changes = changesOf(doc);
    expect(inBox("la", "↓")).toBe("nothing");
    expect(inBox("a".repeat(33), "↑")).toBe("stay");
    expect(changes.count).toBe(0);
    expect(lyrics("lyric4")[0]).toBeNull();
    // Choosing among an input method's words.
    for (const more of [{ isComposing: true }, { keyCode: 229 }]) expect(inBox("ni", "↑", more)).toBeNull();
    expect(inBox("la", "↑", { shiftKey: true })).toBeNull();
  });

  test("the properties panel sets the syllable of any verse", () => {
    const { session, lyrics, at } = voice();
    expect(session.setLyric(at("1/2"), "la", "lyric4")).toBe(true);
    expect([lyrics()[2], lyrics("lyric4")[2]]).toEqual([null, "la"]);
  });
});

test("what another member sang on the beat meanwhile stays when nothing is changed in the box, whichever key is pressed", () => {
  for (const key of ["Space", "Enter", "↓"]) {
    for (const [before, after] of [["", "la"], ["la", "li"]] as const) {
      const mine = voice();
      if (before !== "") mine.session.setLyric(mine.at("0"), before);
      mine.type("Shift+Enter");
      const theirs = another(mine);
      theirs.session.setLyric(theirs.at("0"), after);
      theirs.sync();
      const changes = changesOf(mine.doc);
      const step = mine.inBox(before, key);
      if (key === "Enter") expect(step).toBe("leave");
      else expect(step).toMatchObject(key === "Space" ? { cursor: { at: "1/2" }, field: "lyric" } : { cursor: { at: "0" }, field: "lyric2" });
      expect([mine.lyrics()[0], changes.count], `${key} ${before}`).toEqual([after, 0]);
      mine.inBox("lo", key);
      expect(mine.lyrics()[0]).toBe("lo");
    }
  }
});

test("when another member took the bar away meanwhile, nothing is saved and what is typed or pasted is said to be lost; left as it was, or with Esc, the box just closes", () => {
  const mine = voice();
  mine.type("Shift+Enter");
  const theirs = another(mine);
  theirs.session.deleteBars();
  theirs.send();
  const changes = changesOf(mine.doc);
  for (const key of ["Space", "-", "Enter", "↓", "↑"]) {
    expect(mine.inBox("la", key), key).toBe("gone");
    expect(mine.inBox("", key), key).toBe("leave");
  }
  expect(mine.inBox("la", "Esc")).toBe("leave");
  expect(mine.session.pasteLyrics(mine.requests[0]!, "la lo")).toBe("gone");
  // One syllable is the box's own to take.
  expect(mine.session.pasteLyrics(mine.requests[0]!, "la")).toBeNull();
  expect(changes.count).toBe(0);
});

describe("characters sung one by one, typed at once as an input method gives them", () => {
  test("go on a note each, one undo step, and the box to the note after them; a - joins the last; Enter leaves", () => {
    const { type, session, place, lyrics, onward, inBox } = voice();
    type("Shift+Enter");
    expect(onward("月亮，", "Space")).toEqual({ cursor: session.cursor, field: "lyric", lyric: "" });
    expect(place()).toMatch(/^0:3\/4 /);
    expect(lyrics()).toEqual(["月", null, "亮，", null, null]);
    undoEach(session, lyrics, [[null, null, null, null, null]]);

    type("Home Shift+Enter");
    expect(onward("さくら", "-")).toMatchObject({ cursor: { at: "0" } });
    expect(place()).toMatch(/^1:0 /);
    expect(lyrics()).toEqual(["さ", null, "く", "ら-", null]);
    type("Ctrl+Home Shift+Enter");
    expect(onward("사랑", "↓")).toMatchObject({ cursor: { at: "0" }, field: "lyric2", lyric: "" });
    expect(inBox("太陽", "Enter")).toBe("leave");
    expect([lyrics(), lyrics("lyric2")]).toEqual([["사", null, "랑", "ら-", null], ["太", null, "陽", null, null]]);
    expect(place()).toMatch(/^0:0 /);
  });

  test("past the last note are all on it, none lost, the box staying there; more than it holds are refused whole", () => {
    const { type, session, lyrics, onward, inBox } = voice();
    type("→ → → Shift+Enter");
    expect(onward("月亮代表", "Space")).toEqual({ cursor: session.cursor, field: "lyric", lyric: "亮代表" });
    expect(lyrics()).toEqual([null, null, null, "月", "亮代表"]);
    expect(inBox("月".repeat(MAX_LYRIC + 1), "Space")).toBe("stay");
    // As it was in the box it stays: nobody typed it anew.
    expect(onward("亮代表", "Space")).toMatchObject({ lyric: "亮代表" });
    expect(lyrics()).toEqual([null, null, null, "月", "亮代表"]);
    type("Home Shift+Enter");
    expect(inBox("月".repeat(MAX_LYRIC + 4), "Space")).toBe("stay");
    expect(lyrics()).toEqual([null, null, null, "月", "亮代表"]);
  });

  test("on a note that has several already they stay on it, and the lyrics after it as they were", () => {
    for (const [typed, key, lyric] of [["我們，", "Enter", "我們，"], ["我門", "Space", "我門"], ["我們的", "-", "我們的-"]] as const) {
      const { type, session, lyrics, inBox, at } = voice();
      session.setLyric(at("0"), "我們");
      session.setLyric(at("1/2"), "愛");
      type("Shift+Enter");
      inBox(typed, key);
      expect(lyrics()).toEqual([lyric, null, "愛", null, null]);
    }
  });

  test("on a note only tied on, where the box can be too, the first is on it and the others on the notes after; pasted there too", () => {
    const tied = () => {
      const mine = voice({ parts: ["pitched"], bars: 1, given: "C5/4 ~C5/4 E5/4 F5/4" });
      mine.session.setLyric(mine.at("1/4"), "x");
      mine.type("→ Shift+Enter");
      return mine;
    };
    const typed = tied();
    expect(typed.onward("月亮", "Space")).toMatchObject({ cursor: { at: "3/4" } });
    expect(typed.lyrics()).toEqual([null, "月", "亮", null]);
    const more = tied();
    more.inBox("月亮代表", "Enter");
    expect(more.lyrics()).toEqual([null, "月", "亮", "代表"]);
    const pasted = tied();
    expect(pasted.session.pasteLyrics(pasted.requests[0]!, "la lo")).toMatchObject({ written: 2, left: 0, next: { cursor: { at: "3/4" } } });
    expect(pasted.lyrics()).toEqual([null, "la", "lo", null]);
  });

  test("one with a word in letters, or more letters than a beat holds, is as it was: one syllable", () => {
    const { type, lyrics, onward, inBox } = voice();
    type("Shift+Enter");
    expect(inBox("a".repeat(MAX_LYRIC + 1), "Space")).toBe("stay");
    onward("la_", "Space");
    expect(lyrics()).toEqual(["la_", null, null, null, null]);
  });
});

describe("a text pasted in the box", () => {
  test("of several syllables goes on the notes from there on, in the verse of the box, one undo step, and the box to the note after them", () => {
    const { type, session, place, lyrics, requests, onward } = voice();
    type("Shift+Enter");
    onward("", "↓");
    expect(session.pasteLyrics(requests.at(-1)!, "Hel-lo\nworld")).toEqual({ next: { cursor: session.cursor, field: "lyric2", lyric: "" }, written: 3, left: 0 });
    expect(place()).toMatch(/^1:0 /);
    expect(lyrics("lyric2")).toEqual(["Hel-", null, "lo", "world", null]);
    expect(lyrics()).toEqual([null, null, null, null, null]);
    undoEach(session, () => lyrics("lyric2"), [[null, null, null, null, null]]);
  });

  test("longer than the voice leaves the box on the last note, and tells how many syllables are left over", () => {
    const { type, session, place, lyrics, requests } = voice();
    type("Shift+Enter");
    const pasted = session.pasteLyrics(requests.at(-1)!, "一二三四五六");
    expect(pasted).toEqual({ next: { cursor: session.cursor, field: "lyric", lyric: "四" }, written: 4, left: 2 });
    expect(place()).toMatch(/^1:0 /);
    expect(lyrics()).toEqual(["一", null, "二", "三", "四"]);
  });

  test("of one syllable or none is the box's own to take", () => {
    const { type, session, requests, doc, place } = voice();
    type("Shift+Enter");
    const [was, changes] = [place(), changesOf(doc)];
    for (const text of ["", "  ", "la", " la, ", "hel-"]) expect(session.pasteLyrics(requests[0]!, text), text).toBeNull();
    expect([changes.count, place()]).toEqual([0, was]);
  });

  test("while read-only is refused, the member told", () => {
    const { session, lyrics, refused, at } = voice({ readOnly: true });
    expect(session.pasteLyrics({ cursor: at("0"), field: "lyric", lyric: "" }, "la la")).toBeNull();
    expect(lyrics()).toEqual([null, null, null, null, null]);
    expect(refused.count).toBe(1);
  });
});

describe("a whole text at once", () => {
  test("goes from the cursor's beat on, and the dialog is told how many notes there are; the cursor stays", () => {
    const { type, session, place, lyrics, at } = voice();
    type("→");
    const was = place();
    const there = session.lyricsPlace()!;
    expect(there).toEqual({ from: session.cursor, notes: 3, start: { ...session.cursor, at: "1/2" } });
    expect(session.spreadLyrics(there.from, "Hel-lo world, bye bye", "lyric2")).toEqual({ written: 3, left: 2 });
    expect(place()).toBe(was);
    expect(lyrics("lyric2")).toEqual([null, null, "Hel-", "lo", "world,"]);
    undoEach(session, () => lyrics("lyric2"), [[null, null, null, null, null]]);
    // Where it went the bar is gone since.
    expect(session.spreadLyrics({ ...at("0"), barId: "gone" }, "la la", "lyric")).toEqual({ written: 0, left: 2 });
  });

  test("goes over what is selected, which stays so", () => {
    const { type, session, selected, lyrics, at } = voice();
    type("→ Shift+→ Shift+→");
    const was = selected();
    const there = session.lyricsPlace()!;
    expect(there).toEqual({ from: session.selection, notes: 2, start: at("1/2") });
    expect(session.spreadLyrics(there.from, "la la la", "lyric")).toEqual({ written: 2, left: 1 });
    expect(lyrics()).toEqual([null, null, "la", "la", null]);
    expect(selected()).toBe(was);
  });

  test("with everything selected goes in the voice the cursor is in, not in the first part; on drums in the first", () => {
    const { type, session, json, barIds, at } = band();
    session.moveTo(at("1/4", KEYS));
    type("Ctrl+A");
    const [selection, there] = [session.selection, session.lyricsPlace()!];
    expect(there).toMatchObject({ notes: 6, start: at("0", KEYS) });
    expect(session.spreadLyrics(there.from, "one two", "lyric")).toEqual({ written: 2, left: 0 });
    const sung = (part: number, voice = "0:0") => json().parts[part]!.content[barIds[0]!]![voice]!.map(({ lyric }) => lyric ?? null);
    expect([sung(0), sung(1)]).toEqual([[null, null], ["one", "two", null, null]]);
    expect(session.selection).toEqual(selection);
    for (const [place, start, notes] of [[KEYS_SECOND, KEYS_SECOND, 1], [KEYS_LOWER, KEYS_LOWER, 1], [GUITAR, GUITAR, 3], [DRUMS, GUITAR, 3]] as const) {
      session.moveTo(at("0", place));
      type("Ctrl+A");
      expect(session.lyricsPlace(), JSON.stringify(place)).toMatchObject({ notes, start: { partId: at("0", start).partId, voice: at("0", start).voice, at: "0" } });
    }
    // With a part not on the page too, whose voices are not in it.
    session.moveTo(at("0", KEYS_LOWER));
    session.hide([at("0", DRUMS).partId]);
    type("Ctrl+A");
    expect(session.lyricsPlace()).toMatchObject({ notes: 1, start: { voice: "1:0" } });
    // Selected from a staff on, it is that one.
    session.moveTo(at("0"));
    session.moveTo(at("3/4", KEYS), { extend: true });
    expect(session.lyricsPlace()).toMatchObject({ notes: 2, start: { partId: at("0").partId } });
  });

  test("in input mode goes from the note just written on, and typing goes on where it was", () => {
    const { type, session, place, mode, shown } = voice({ given: () => {} });
    type("N C D");
    const there = session.lyricsPlace()!;
    expect(there).toMatchObject({ from: { at: "1/4" }, notes: 1 });
    session.spreadLyrics(there.from, "la", "lyric");
    expect([place()!.slice(0, 5), mode()]).toEqual(["0:1/2", "input 4"]);
    type("E");
    expect(shown()).toBe("C5/4 D5/4{lyric=la} E5/4 _/4 | ");
  });

  test("is refused while read-only, the member told; where it would go is told all the same", () => {
    const { session, lyrics, refused } = voice({ readOnly: true });
    expect(session.lyricsPlace()).toMatchObject({ notes: 4 });
    expect(session.spreadLyrics(session.cursor!, "la la", "lyric")).toBeNull();
    expect(lyrics()).toEqual([null, null, null, null, null]);
    expect(refused.count).toBe(1);
  });
});

test("where the voice sings no more nothing is asked, and nothing moves", () => {
  const { type, place, requests } = voice();
  type("Ctrl+End");
  const was = place();
  type("Shift+Enter");
  expect(requests).toEqual([]);
  expect(place()).toBe(was);
});

test("read-only, no box is asked for, and a syllable is not saved, the member told once", () => {
  const { type, session, requests, refused, lyrics, at } = voice({ readOnly: true });
  type("Shift+Enter Ctrl+L");
  expect(requests).toEqual([]);
  expect(session.pressLyric({ cursor: at("0"), field: "lyric", lyric: "" }, "la", keyOf("Space"))).toBe("leave");
  expect(lyrics()).toEqual([null, null, null, null, null]);
  expect(refused.count).toBe(1);
});

test("the properties panel sets the syllable of a beat, takes it away with null, and leaves the cursor; one too long is not saved", () => {
  const { type, session, place, lyrics, at } = voice();
  const was = place();
  expect(session.setLyric(at("1/2"), "la")).toBe(true);
  expect(lyrics()).toEqual([null, null, "la", null, null]);
  expect(session.setLyric(at("1/2"), "x".repeat(MAX_LYRIC + 1))).toBe(false);
  expect(session.setLyric(at("1/2"), null)).toBe(true);
  expect(lyrics()).toEqual([null, null, null, null, null]);
  expect(place()).toBe(was);
  type("Ctrl+Z");
  expect(lyrics()).toEqual([null, null, "la", null, null]);
});

test("read-only, the properties panel's syllable is not saved, and the member is told", () => {
  const { session, refused, lyrics, at } = voice({ readOnly: true });
  expect(session.setLyric(at("0"), "la")).toBe(false);
  expect(lyrics()).toEqual([null, null, null, null, null]);
  expect(refused.count).toBe(1);
});

test("Enter in a box with nothing in it, on a beat without a lyric, saves nothing: after Delete on the last note the syllable stays gone", () => {
  const { type, session, lyrics, onward, inBox, json } = voice();
  type("Ctrl+→ Shift+Enter");
  onward("la", "Space");
  expect(onward("", "Delete")).toMatchObject({ lyric: "" });
  const before = json();
  expect(inBox("", "Enter")).toBe("leave");
  expect(json()).toEqual(before);
  expect(lyrics().at(-1)).toBeNull();
  // It was no step either.
  type("Ctrl+Z");
  expect(lyrics().at(-1)).toBe("la");
  // One held on is left as it is, and one emptied is held on.
  expect(session.setLyric(session.cursor!, "")).toBe(true);
  expect(inBox("", "Enter")).toBe("leave");
  expect(lyrics().at(-1)).toBe("");
  session.setLyric(session.cursor!, "la");
  type("Shift+Enter");
  expect(inBox("", "Enter")).toBe("leave");
  expect(lyrics().at(-1)).toBe("");
});
