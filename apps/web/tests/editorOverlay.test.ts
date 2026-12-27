// What is drawn over a score of where the member is (docs/spec/views.md, section 9): the cursor in
// each mode, the dashed boxes of the structural commands, and the box a beat's text is typed in.
import { afterEach, expect, test, vi } from "vitest";
import { shallowRef } from "vue";

import { useEditorOverlay } from "../src/editorOverlay";
import { at, editing } from "./editing";

afterEach(() => document.body.replaceChildren());

function drawn(width = 600) {
  const made = editing(at("gtr", "b3", "0", 2));
  const focusScore = vi.fn();
  const overlay = useEditorOverlay({
    session: () => made.session,
    renderer: () => ({
      // On the rest in the middle of an empty bar, or where a note placed there goes.
      boundsOf: (_cursor, options) => ({ x: options?.placing ? 100 : 160, y: 50, width: 12, height: 10 }),
      boundsOfSelection: () => [{ x: 80, y: 30, width: 200, height: 60 }],
      boundsOfBars: () => [{ x: 80, y: 20, width: 200, height: 300 }],
    }),
    reserved: () => [],
    scroller: shallowRef({ scrollLeft: 0, clientWidth: width } as HTMLElement),
    tell: () => {},
    focusScore,
  });
  overlay.place();
  return { ...made, ...overlay, focusScore };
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
  lyrics.open({ cursor: session.cursor!, lyric: "" });
  lyrics.close(true);
  expect(lyrics.request.value).toBeNull();
  expect(focusScore).not.toHaveBeenCalled();
  lyrics.open({ cursor: session.cursor!, lyric: "" });
  lyrics.close();
  expect(focusScore).toHaveBeenCalledOnce();
});

test("near the right edge of what is seen, both boxes open further left, whole", () => {
  const { session, textEntry, openText, lyrics } = drawn(240);
  openText({ cursor: at("gtr", "b3", "0", 2), text: "" });
  expect(textEntry.value!.rect).toMatchObject({ x: 80, width: 160 });
  lyrics.open({ cursor: session.cursor!, lyric: "" });
  expect(lyrics.rect.value).toMatchObject({ x: 80, width: 160 });
});
