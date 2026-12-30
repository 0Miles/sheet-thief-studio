// What is drawn over a score of where the member is (docs/spec/views.md, section 9): the cursor in
// each mode, the dashed boxes of the structural commands, and the box a beat's text is typed in.
import { afterEach, expect, test, vi } from "vitest";
import { shallowRef } from "vue";

import type { Rect } from "@studio/score-render";
import { useEditorOverlay } from "../src/editorOverlay";
import { strings } from "../src/strings";
import { at, editing } from "./editing";

afterEach(() => document.body.replaceChildren());

function drawn(width = 600, marks: Rect[] = []) {
  const made = editing(at("gtr", "b3", "0", 2));
  const [focusScore, tell, reveal] = [vi.fn(), vi.fn(), vi.fn()];
  const overlay = useEditorOverlay({
    session: () => made.session,
    renderer: () => ({
      // On the rest in the middle of an empty bar, or where a note placed there goes.
      boundsOf: (_cursor, options) => ({ x: options?.placing ? 100 : 160, y: 50, width: 12, height: 10 }),
      boundsOfSelection: () => [{ x: 80, y: 30, width: 200, height: 60 }],
      boundsOfMark: () => marks,
      boundsOfBars: () => [{ x: 80, y: 20, width: 200, height: 300 }],
    }),
    reserved: () => [],
    scroller: shallowRef({ scrollLeft: 0, clientWidth: width, scrollTop: 0, clientHeight: 400 } as HTMLElement),
    tell,
    reveal,
    focusScore,
  });
  overlay.place();
  return { ...made, ...overlay, focusScore, tell, reveal };
}

test("in input mode the cursor is where the note goes, in a bar as tall as its staff as well", () => {
  const { session, cursorRect, staffRect, place } = drawn();
  expect([cursorRect.value, staffRect.value]).toEqual([{ x: 160, y: 50, width: 12, height: 10 }, null]);
  session.run({ effect: "input" });
  place();
  expect(cursorRect.value).toEqual({ x: 100, y: 50, width: 12, height: 10 });
  expect(staffRect.value).toEqual({ x: 100, y: 30, width: 12, height: 60 });
});

test("the bars a structural command works on are outlined for a selection of bars, or from the panel's section of the bar", () => {
  const { session, structureRects, onPropertiesFocus, place } = drawn();
  expect(structureRects.value).toEqual([]);

  document.body.innerHTML = '<div><button id="note"></button><section data-properties-section="bar"><button id="bar"></button></section></div>';
  const panel = document.body.firstElementChild!;
  for (const type of ["focusin", "focusout"]) panel.addEventListener(type, (event) => onPropertiesFocus(event as FocusEvent));
  const [note, bar] = [document.querySelector<HTMLElement>("#note")!, document.querySelector<HTMLElement>("#bar")!];
  bar.focus();
  expect(structureRects.value).toHaveLength(1);
  note.focus();
  expect(structureRects.value).toEqual([]);
  bar.focus();
  bar.blur();
  expect(structureRects.value).toEqual([]);
  // The panel closes with the keyboard in it.
  bar.focus();
  onPropertiesFocus();
  expect(structureRects.value).toEqual([]);

  session.moveTo(at("gtr", "b2"), { bar: true });
  place();
  expect(structureRects.value).toHaveLength(1);
});

test("the mark selected has a box around each piece of it; it is what is kept in sight, unless a piece is", () => {
  const far = { x: 50, y: 900, width: 40, height: 10 };
  const select = ({ session, place }: ReturnType<typeof drawn>) => {
    session.setText(at("gtr", "b3", "0", 2), "Am");
    session.selectMark({ partId: "gtr", barId: "b3", voice: "0:0", at: "0", kind: "text" });
    place();
  };
  const page = drawn(600, [far, { ...far, y: 1200 }]);
  expect([page.markRects.value, page.shownRect()]).toEqual([[], page.cursorRect.value]);
  select(page);
  expect(page.markRects.value).toEqual([far, { ...far, y: 1200 }].map(({ x, y, width, height }) => ({ x: x - 1.5, y: y - 1.5, width: width + 3, height: height + 3 })));
  expect(page.shownRect()).toEqual(page.markRects.value[0]);
  const seen = drawn(600, [far, { ...far, y: 100 }]);
  select(seen);
  expect(seen.shownRect()).toBeNull();
});

test("the text typed in the box is that of the beat asked for; left, nothing is saved", () => {
  const { session, score, textEntry, openText, closeText, focusScore } = drawn();
  const text = () => score.value!.parts[0]!.content.b3!["0:0"]![0]!.text;
  openText({ cursor: at("gtr", "b3", "0", 2), text: "" });
  expect(textEntry.value?.rect.y).toBeGreaterThanOrEqual(60);
  session.moveTo(at("gtr", "b1"));
  closeText("重");
  expect([textEntry.value, text(), focusScore.mock.calls.length]).toEqual([null, "重", 1]);
  openText({ cursor: at("gtr", "b3", "0", 2), text: "重" });
  closeText(null);
  expect(text()).toBe("重");
});

test("left for another field of the page, the box takes the keyboard back from none", () => {
  const { session, textEntry, openText, closeText, lyrics, focusScore } = drawn();
  openText({ cursor: at("gtr", "b3", "0", 2), text: "" });
  closeText(null, true);
  expect(textEntry.value).toBeNull();
  session.moveTo(at("pno", "b2", "0", 4));
  lyrics.open({ cursor: session.cursor!, field: "lyric", lyric: "" });
  lyrics.close(true);
  expect(lyrics.request.value).toBeNull();
  expect(focusScore).not.toHaveBeenCalled();
  lyrics.open({ cursor: session.cursor!, field: "lyric", lyric: "" });
  lyrics.close();
  expect(focusScore).toHaveBeenCalledOnce();
});

test("near the right edge of what is seen, the boxes open further left, whole", () => {
  const { session, textEntry, openText, chords, lyrics } = drawn(240);
  openText({ cursor: at("gtr", "b3", "0", 2), text: "" });
  expect(textEntry.value!.rect).toMatchObject({ x: 80, width: 160 });
  lyrics.open({ cursor: session.cursor!, field: "lyric", lyric: "" });
  expect(lyrics.rect.value).toMatchObject({ x: 80, width: 160 });
  chords.open({ cursor: session.cursor!, name: "" });
  expect(chords.rect.value).toMatchObject({ x: 80, width: 160 });
});

/** A key pressed in one of the boxes, as the page is told of it. */
const typed = (code: string, held: KeyboardEventInit = {}) => new KeyboardEvent("keydown", { code, cancelable: true, ...held });

test("the box of a chord goes from beat to beat with Space, saving each name, a rest too; Enter closes it, and Esc without saving", () => {
  const { session, score, chords, focusScore } = drawn();
  const chord = (bar: string, beat = 0) => score.value!.parts[0]!.content[bar]?.["0:0"]?.[beat]?.chord;
  session.onEditChord(chords.open);
  session.run({ effect: "chord" });
  expect(chords.request.value).toMatchObject({ name: "", cursor: { barId: "b3", at: "0" } });
  const turn = chords.turn.value;
  const space = typed("Space");
  chords.onKey("am7", space);
  expect([chord("b3")?.name, space.defaultPrevented]).toEqual(["Am7", true]);
  expect(chords.request.value).toMatchObject({ name: "", cursor: { at: "1/4" } });
  expect(chords.turn.value).toBeGreaterThan(turn);
  chords.onKey("", typed("Space", { shiftKey: true }));
  expect(chords.request.value).toMatchObject({ name: "Am7", cursor: { at: "0" } });
  // A letter is the box's own.
  const letter = typed("KeyB");
  chords.onKey("Am7", letter);
  expect(letter.defaultPrevented).toBe(false);
  chords.onKey("Bb", typed("Enter"));
  expect([chord("b3")?.name, chords.request.value, focusScore.mock.calls.length]).toEqual(["Bb", null, 1]);
  session.run({ effect: "chord" });
  chords.onKey("G", typed("Escape"));
  expect([chord("b3")?.name, chords.request.value]).toEqual(["Bb", null]);
});

test("a chord's name that is too long is told of, and the box stays with what is typed; set aside, every box goes", () => {
  const { session, chords, lyrics, textEntry, openText, dropEntries, tell } = drawn();
  chords.open({ cursor: session.cursor!, name: "" });
  const { value: turn } = chords.turn;
  chords.onKey("x".repeat(33), typed("Enter"));
  expect(tell.mock.calls).toEqual([[strings.score.chordTooLong]]);
  expect([chords.request.value === null, chords.turn.value]).toEqual([false, turn]);
  lyrics.open({ cursor: session.cursor!, field: "lyric", lyric: "" });
  openText({ cursor: session.cursor!, text: "" });
  dropEntries();
  expect([chords.request.value, lyrics.request.value, textEntry.value]).toEqual([null, null, null]);
});

test("the arrows go from verse to verse on one beat, and past the last nothing happens but that the key is taken", () => {
  const { session, score, lyrics, tell } = drawn();
  const beat = () => score.value!.parts[0]!.content.b3!["0:0"]![0]!;
  lyrics.open({ cursor: session.cursor!, field: "lyric", lyric: "" });
  lyrics.onKey("la", typed("ArrowDown"));
  lyrics.onKey("lo", typed("ArrowDown"));
  expect(beat()).toMatchObject({ lyric: "la", lyric2: "lo" });
  expect(lyrics.request.value).toMatchObject({ field: "lyric3", lyric: "" });
  lyrics.onKey("", typed("ArrowDown"));
  const { request, turn } = { request: lyrics.request.value, turn: lyrics.turn.value };
  const past = typed("ArrowDown");
  lyrics.onKey("lu", past);
  expect([past.defaultPrevented, lyrics.request.value, lyrics.turn.value]).toEqual([true, request, turn]);
  expect(tell).not.toHaveBeenCalled();
});

test("a text pasted in the box of lyrics goes on the notes from there, what is left over told; one syllable is pasted by the browser", () => {
  const { session, score, lyrics, tell } = drawn();
  const paste = (text: string, around = { before: "", after: "" }) => {
    const event = Object.assign(new Event("paste", { cancelable: true }), { clipboardData: { getData: () => text } }) as unknown as ClipboardEvent;
    lyrics.onPaste(event, around);
    return event.defaultPrevented;
  };
  expect(paste("月亮")).toBe(false);
  lyrics.open({ cursor: session.cursor!, field: "lyric2", lyric: "" });
  expect(paste("月")).toBe(false);
  // One note is there for three syllables.
  expect(paste("[00:01.00]月亮代")).toBe(true);
  expect(score.value!.parts[0]!.content.b3!["0:0"]![0]).toMatchObject({ lyric2: "月" });
  expect(tell.mock.calls).toEqual([[strings.score.lyricsLeft(2)]]);
  expect(lyrics.request.value).toMatchObject({ field: "lyric2", lyric: "月" });
});

test("a text pasted into what is typed in the box of lyrics goes there with it, on both sides of it", () => {
  const { session, score, lyrics } = drawn();
  const sung = (bar: string) => score.value!.parts[0]!.content[bar]!["0:0"]![0]!.lyric;
  const paste = (text: string, around: { before: string; after: string }) => {
    const event = Object.assign(new Event("paste", { cancelable: true }), { clipboardData: { getData: () => text } }) as unknown as ClipboardEvent;
    lyrics.onPaste(event, around);
    return event.defaultPrevented;
  };
  lyrics.open({ cursor: { ...session.cursor!, barId: "b1", line: 1 }, field: "lyric", lyric: "" });
  expect(paste("好", { before: "你", after: "" })).toBe(false);
  expect(paste("[00:01.00]lo wor", { before: "hel-", after: "ld" })).toBe(true);
  expect([sung("b1"), sung("b3")]).toEqual(["hel-", "lo"]);
});

test("the beat of a chord taken away by another member while its box is open: Enter closes it and says so, Esc says nothing", () => {
  const { session, chords, tell, focusScore } = drawn();
  const bar = { ...session.cursor! };
  chords.open({ cursor: bar, name: "" });
  session.moveTo(bar, { bar: true });
  session.run({ effect: "deleteBars" });
  chords.onKey("Am7", typed("Enter"));
  expect([chords.request.value, tell.mock.calls, focusScore.mock.calls.length]).toEqual([null, [[strings.score.chordGone]], 1]);
  chords.open({ cursor: bar, name: "" });
  chords.onKey("Am7", typed("Escape"));
  expect([chords.request.value, tell.mock.calls.length]).toEqual([null, 1]);
});

test("the beat of a lyric taken away by another member while its box is open: a key that saves closes it and says so, a text pasted too, Esc says nothing", () => {
  const { session, lyrics, tell, focusScore } = drawn();
  const request = { cursor: { ...session.cursor! }, field: "lyric", lyric: "" } as const;
  session.moveTo(request.cursor, { bar: true });
  session.run({ effect: "deleteBars" });
  for (const key of ["Space", "Enter"]) {
    lyrics.open(request);
    lyrics.onKey("la", typed(key));
    expect(lyrics.request.value).toBeNull();
  }
  lyrics.open(request);
  const paste = Object.assign(new Event("paste", { cancelable: true }), { clipboardData: { getData: () => "la lo" } }) as unknown as ClipboardEvent;
  lyrics.onPaste(paste, { before: "", after: "" });
  expect([paste.defaultPrevented, lyrics.request.value]).toEqual([true, null]);
  expect(tell.mock.calls).toEqual(Array(3).fill([strings.score.lyricGone]));
  expect(focusScore).toHaveBeenCalledTimes(3);
  lyrics.open(request);
  lyrics.onKey("la", typed("Escape"));
  expect([lyrics.request.value, tell.mock.calls.length]).toEqual([null, 3]);
});

test("the beat of a text taken away by another member while its box is open: what is typed is said to be lost, left as it was nothing is", () => {
  const { session, textEntry, openText, closeText, tell } = drawn();
  const request = { cursor: { ...session.cursor! }, text: "Solo" };
  session.moveTo(request.cursor, { bar: true });
  session.run({ effect: "deleteBars" });
  openText(request);
  closeText("Solo");
  openText(request);
  closeText(null);
  expect(tell).not.toHaveBeenCalled();
  openText(request);
  closeText("Solo 2");
  expect([textEntry.value, tell.mock.calls]).toEqual([null, [[strings.score.textGone]]]);
});

test("a box opened is brought in sight, with the beat it is of: a button is pressed wherever the page was scrolled to", () => {
  const { session, chords, lyrics, openText, reveal } = drawn();
  const cursor = session.cursor!;
  chords.open({ cursor, name: "" });
  lyrics.open({ cursor, field: "lyric", lyric: "" });
  openText({ cursor, text: "" });
  // From the top of the beat to the bottom of the box under it.
  expect(reveal.mock.calls).toEqual(Array(3).fill([{ x: 160, y: 50, width: 160, height: 42 }]));
  // From beat to beat the page goes with the cursor.
  chords.onKey("Am7", typed("Space"));
  expect(reveal).toHaveBeenCalledTimes(3);
});
