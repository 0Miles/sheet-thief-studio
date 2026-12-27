// Lyrics mode (#50; docs/spec/keymap.md, 6.2): Ctrl+L or
// Shift+Enter on a staff asks for a box beside the beat; in it Space saves the syllable and goes on
// to the next sung beat, `-` saves it with a `-`, an empty box saves a melisma, Delete in an empty
// box takes the lyric away, Enter saves and leaves, Esc leaves. A key that goes to an input method
// does nothing.
import { MAX_LYRIC } from "@studio/score-model";
import { expect, test } from "vitest";

import type { Key, LyricRequest, LyricStep } from "../src/index";
import { changesOf, keyOf, member, type MemberOptions, undoEach } from "./support";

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
  /** The lyric of each beat written. */
  const lyrics = () => barIds.flatMap((barId) => json().parts[0]!.content[barId]!["0:0"]!.map((beat) => beat.lyric ?? null));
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
    expect(requests).toEqual([{ cursor: session.cursor, lyric: "" }]);

    expect(onward("Hel", "-")).toMatchObject({ cursor: { at: "3/4" }, lyric: "" });
    expect(place()).toMatch(/^0:3\/4 /);
    expect(onward("lo", "Space")).toMatchObject({ cursor: { at: "0" } });
    expect(place()).toMatch(/^1:0 /);
    // The last sung beat: an empty box is a melisma, and the box stays there.
    expect(inBox("", "Space")).toEqual({ cursor: session.cursor, lyric: "" });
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
  const box = (lyric: string) => ({ cursor: session.cursor, lyric });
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

test("on a TAB and on drums they are no keys, and the button asks for nothing", () => {
  for (const [instrument, note] of [
    ["fretted", "s1=5/4"],
    ["percussion", "kick/4"],
  ] as const) {
    const { press, session, requests } = voice({ parts: [instrument], given: note });
    expect(press("Shift+Enter")).toBe(false);
    expect(press("Ctrl+L")).toBe(false);
    expect(session.run({ effect: "lyrics" })).toBe(false);
    expect(requests).toEqual([]);
  }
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
  expect(session.pressLyric({ cursor: at("0"), lyric: "" }, "la", keyOf("Space"))).toBe("leave");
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
  expect(inBox("", "Enter")).toBe("leave");
  expect(lyrics().at(-1)).toBe("");
});
