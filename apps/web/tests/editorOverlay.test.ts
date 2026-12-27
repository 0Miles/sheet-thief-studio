// What is drawn over a score of where the member is (docs/spec/views.md, section 9): the cursor in
// each mode, the dashed boxes of the structural commands, and the box a beat's text is typed in.
import { afterEach, expect, test, vi } from "vitest";
import { shallowRef } from "vue";

import type { Rect } from "@studio/score-render";
import { useEditorOverlay } from "../src/editorOverlay";
import { at, editing } from "./editing";

afterEach(() => document.body.replaceChildren());

function drawn(width = 600, marks: Rect[] = [], reserved: Rect[] = []) {
  const made = editing(at("gtr", "b3", "0", 2));
  const focusScore = vi.fn();
  const overlay = useEditorOverlay({
    session: () => made.session,
    renderer: () => ({
      // On the rest in the middle of an empty bar, or where a note placed there goes.
      boundsOf: (_cursor, options) => ({ x: options?.placing ? 100 : 160, y: 50, width: 12, height: 10 }),
      boundsOfSelection: () => [{ x: 80, y: 30, width: 200, height: 60 }],
      boundsOfMark: () => marks,
      boundsOfBars: () => [{ x: 80, y: 20, width: 200, height: 300 }],
    }),
    reserved: () => reserved,
    scroller: shallowRef({ scrollLeft: 0, clientWidth: width, scrollTop: 0, clientHeight: 400 } as HTMLElement),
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

test("the mark selected has a box around each piece of it, out of the reserved areas; it is what is kept in sight, unless a piece is", () => {
  const far = { x: 50, y: 900, width: 40, height: 10 };
  const { session, markRects, cursorRect, place, shownRect } = drawn(600, [far, { ...far, y: 1200 }], [{ x: 60, y: 890, width: 10, height: 15 }]);
  expect([markRects.value, shownRect()]).toEqual([[], cursorRect.value]);
  session.setText(at("gtr", "b3", "0", 2), "Am");
  session.selectMark({ partId: "gtr", barId: "b3", voice: "0:0", at: "0", kind: "text" });
  place();
  // The first in three, lower under the reserved area, and the second.
  expect(markRects.value).toHaveLength(4);
  expect(markRects.value[1]).toEqual({ x: 60.5, y: 905.5, width: 9, height: 6 });
  expect(markRects.value[0]).toEqual({ x: 48.5, y: 898.5, width: 11, height: 13 });
  expect(shownRect()).toEqual(markRects.value[0]);
  // Without a piece an area covers; all of it covered, below that.
  const covered = (width: number) => {
    const under = drawn(600, [far], [{ x: 40, y: 890, width, height: 40 }]);
    under.session.setText(at("gtr", "b3", "0", 2), "Am");
    under.session.selectMark({ partId: "gtr", barId: "b3", voice: "0:0", at: "0", kind: "text" });
    under.place();
    return under.markRects.value;
  };
  expect(covered(30)).toEqual([{ x: 70.5, y: 898.5, width: 21, height: 13 }]);
  expect(covered(100)).toEqual([{ x: 48.5, y: 930.5, width: 43, height: 13 }]);
  const seen = drawn(600, [far, { ...far, y: 100 }]);
  seen.session.setText(at("gtr", "b3", "0", 2), "Am");
  seen.session.selectMark({ partId: "gtr", barId: "b3", voice: "0:0", at: "0", kind: "text" });
  seen.place();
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
