// The mouse on a score with a cursor (docs/spec/views.md, 2.1): what a click does in
// each mode, and when the note under the pointer is shown.
import { type Cursor, docToJson, type Mark } from "@studio/score-model";
import type { Hit, HitOptions } from "@studio/score-render";
import { afterEach, expect, test } from "vitest";
import { effectScope, ref } from "vue";

import { useScorePointer } from "../src/scorePointer";
import { at, editing, key } from "./editing";

const scopes: { stop(): void }[] = [];
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
  document.body.replaceChildren();
});

/** A page with a pointer on it, over a drawing that answers with the hit the test gives. */
function page(cursor: Cursor | null, given: { readOnly?: boolean } = {}) {
  const made = editing(cursor, given);
  const scroller = document.body.appendChild(document.createElement("div"));
  const host = scroller.appendChild(document.createElement("div"));
  const button = host.appendChild(document.createElement("button"));
  const asked: (HitOptions | undefined)[] = [];
  const under = { hit: null as Hit | null, mark: null as Mark | null };
  const focused: (Cursor | null)[] = [];
  const scope = effectScope();
  scopes.push(scope);
  const pointer = scope.run(() =>
    useScorePointer({
      session: () => made.session,
      renderer: () => ({
        hitTest: (_x, _y, options) => {
          asked.push(options);
          return under.hit;
        },
        markAt: () => under.mark,
        // Off the rest in the middle of an empty bar when asked where a note goes.
        boundsOf: (_cursor, options) => ({ x: options?.placing ? 94 : 154, y: 45, width: 12, height: 10 }),
      }),
      score: made.score,
      scroller: ref(scroller),
      host: ref(host),
      reserved: () => [],
      // Where the cursor is as the score takes the keyboard.
      focusScore: () => void focused.push(made.session.cursor),
    }),
  )!;
  const event = (more: object = {}) => ({ button: 0, buttons: 0, pointerType: "mouse", shiftKey: false, clientX: 10, clientY: 20, target: host, ...more }) as unknown as PointerEvent;
  const hit = (cursorThere: Cursor, more: Partial<Hit> = {}) => (under.hit = { cursor: cursorThere, onNote: false, empty: false, ...more });
  return { ...made, ...pointer, scroller, button, asked, under, focused, event, hit };
}

test("in normal mode a click selects the beat there; with Shift the selection reaches to it", () => {
  const { session, onPointerdown, event, hit, asked, focused } = page(at("gtr", "b3", "0", 2));
  hit(at("gtr", "b1"));
  onPointerdown(event());
  expect(session.cursor).toEqual(at("gtr", "b1"));
  expect(asked).toEqual([undefined]);
  // The score had the keyboard before the cursor moved: a field left by the click is applied where it was.
  expect(focused).toEqual([at("gtr", "b3", "0", 2)]);
  hit(at("gtr", "b3", "0", 2));
  onPointerdown(event({ shiftKey: true }));
  expect(session.selection).toMatchObject({ kind: "beats", anchorBarId: "b1", focusBarId: "b3" });
});

test("where nothing is drawn a click selects the whole bar, but for the end of a pickup bar with something in it", () => {
  const { session, onPointerdown, event, hit } = page(at("gtr", "b3", "0", 2));
  hit(at("gtr", "b2"), { empty: true });
  onPointerdown(event());
  expect(session.selection).toMatchObject({ kind: "bars", anchorBarId: "b2", focusBarId: "b2" });
  hit(at("gtr", "b1", "1/4"), { empty: true });
  onPointerdown(event());
  expect([session.cursor, session.selection]).toEqual([at("gtr", "b1", "1/4"), null]);
});

/** The text over the guitar's note in the last bar. */
const TEXT: Mark = { partId: "gtr", barId: "b3", voice: "0:0", at: "0", kind: "text" };

test("a click on a mark selects it, whatever beat is nearest; not one on a note, with Shift, in input mode, nor on a mark that is gone", () => {
  const { session, onPointerdown, event, hit, under } = page(at("gtr", "b3", "0", 2));
  session.setText(at("gtr", "b3", "0", 2), "Am");
  under.mark = TEXT;
  hit(at("gtr", "b1"));
  onPointerdown(event());
  expect([session.mark, session.cursor]).toEqual([TEXT, at("gtr", "b3", "0", 2)]);
  // Over the page's top edge, where no staff is near.
  session.moveTo(at("gtr", "b1"));
  under.hit = null;
  onPointerdown(event({ pointerType: "touch" }));
  expect(session.mark).toEqual(TEXT);

  hit(at("gtr", "b1"), { onNote: true });
  onPointerdown(event());
  expect([session.mark, session.cursor]).toEqual([null, at("gtr", "b1")]);
  hit(at("gtr", "b3", "0", 2));
  onPointerdown(event({ shiftKey: true }));
  expect([session.mark, session.selection?.kind]).toEqual([null, "beats"]);
  session.run({ effect: "input" });
  hit(at("gtr", "b2"), { empty: true });
  onPointerdown(event());
  expect(session.mark).toBeNull();
  session.run({ effect: "input" });
  under.mark = { ...TEXT, barId: "b1" };
  onPointerdown(event());
  expect([session.mark, session.cursor?.barId]).toEqual([null, "b2"]);
});

test("a double click on a text opens its box, one on another mark or beside it does not", () => {
  const { session, onPointerdown, onDblclick, event, hit, under } = page(at("gtr", "b3", "0", 2));
  session.setText(at("gtr", "b3", "0", 2), "Am");
  session.run({ effect: "setStroke", stroke: "down" });
  const asked: string[] = [];
  session.onEditText(({ text }) => asked.push(text));
  hit(at("gtr", "b3", "0", 2));
  const twice = () => {
    onPointerdown(event());
    onPointerdown(event());
    onDblclick(event());
  };
  under.mark = { ...TEXT, kind: "stroke" };
  twice();
  under.mark = null;
  twice();
  expect(asked).toEqual([]);
  under.mark = TEXT;
  twice();
  expect(asked).toEqual(["Am"]);
  // The second click off the text: it is not what was clicked twice.
  onPointerdown(event());
  under.mark = null;
  onDblclick(event());
  expect([asked, session.mark]).toEqual([["Am"], TEXT]);
});

test("a double click on a chord opens the chord's box, on a lyric of any verse the box of lyrics in that verse", () => {
  const { session, onPointerdown, onDblclick, event, hit, under } = page(at("gtr", "b3", "0", 2));
  session.nameChord(at("gtr", "b3", "0", 2), "Am");
  session.setLyric(at("gtr", "b3", "0", 2), "la", "lyric3");
  const asked: unknown[] = [];
  session.onEditChord(({ name }) => asked.push(name));
  session.onEditLyric(({ field, lyric }) => asked.push([field, lyric]));
  hit(at("gtr", "b3", "0", 2));
  for (const kind of ["chord", "lyric3"] as const) {
    under.mark = { ...TEXT, kind };
    onPointerdown(event());
    onPointerdown(event());
    onDblclick(event());
  }
  expect(asked).toEqual(["Am", ["lyric3", "la"]]);
});

test("a click on the page where no bar is ends the selection of a mark, not that of notes, and leaves the cursor", () => {
  const { session, onPointerdown, event, hit, under } = page(at("gtr", "b3", "0", 2));
  session.setText(at("gtr", "b3", "0", 2), "Am");
  under.mark = TEXT;
  onPointerdown(event());
  expect(session.mark).toEqual(TEXT);
  under.mark = null;
  onPointerdown(event({ shiftKey: true }));
  expect(session.mark).toEqual(TEXT);
  onPointerdown(event());
  expect([session.mark, session.cursor]).toEqual([null, at("gtr", "b3", "0", 2)]);
  hit(at("gtr", "b1"));
  onPointerdown(event({ shiftKey: true }));
  under.hit = null;
  onPointerdown(event());
  expect(session.selection?.kind).toBe("beats");
});

test("in input mode a click writes the length chosen, in the voice typed in, and into a chord as long; with Shift over it, as in MuseScore", () => {
  const { session, beats, onPointerdown, event, hit, asked } = page(at("pno", "b2", "0", 4, "0:1"));
  session.run({ effect: "input" });
  session.run({ effect: "duration", value: 8 });
  session.run({ effect: "dots", dots: 1 });
  const there = at("pno", "b2", "0", 4, "0:1");
  hit(there, { empty: true });
  onPointerdown(event());
  expect(asked.at(-1)).toMatchObject({ voice: 1 });
  expect(asked.at(-1)!.grid).toBeGreaterThan(0);
  expect(beats(there)).toHaveLength(1);
  hit({ ...there, line: 2 });
  onPointerdown(event());
  expect(Object.keys(beats(there)[0]![1]!)).toHaveLength(2);
  hit({ ...there, line: 0 });
  onPointerdown(event({ shiftKey: true }));
  expect(Object.keys(beats(there)[0]![1]!)).toHaveLength(1);
});

test("the second voice is not asked for on a part that has one", () => {
  const { session, onPointerdown, event, hit, asked } = page(at("pno", "b2", "0", 4, "0:1"));
  session.run({ effect: "input" });
  hit(at("gtr", "b2"), { empty: true });
  onPointerdown(event());
  expect(asked.map((options) => options?.voice)).toEqual([1, 0]);
});

test("only the main button on the score itself does anything: no button on it, no scroll bar", () => {
  const { doc, session, scroller, button, onPointerdown, event, hit, focused } = page(at("gtr", "b3", "0", 2));
  const before = docToJson(doc);
  hit(at("gtr", "b1"));
  for (const not of [{ button: 2 }, { target: scroller }, { target: button }]) onPointerdown(event(not));
  expect([session.cursor, focused, docToJson(doc)]).toEqual([at("gtr", "b3", "0", 2), [], before]);
});

test("read-only, a click moves the cursor and writes nothing", () => {
  const { doc, session, onPointerdown, event, hit } = page(at("gtr", "b3", "0", 2), { readOnly: true });
  const before = docToJson(doc);
  session.run({ effect: "input" });
  hit(at("gtr", "b1"));
  onPointerdown(event());
  expect([session.cursor, docToJson(doc)]).toEqual([at("gtr", "b1"), before]);
});

test("the note under the pointer is there in input mode, for a pointer that hovers over a place", () => {
  const { session, preview, onPointermove, hidePreview, event, hit, under, scroller } = page(at("gtr", "b2"));
  hit(at("gtr", "b2"), { empty: true });
  onPointermove(event());
  expect(preview.value).toBeNull();
  session.run({ effect: "input" });
  onPointermove(event());
  expect(preview.value).toMatchObject({ head: "fret", text: "0", x: 100, y: 50 });
  for (const not of [{ pointerType: "touch" }, { pointerType: "pen", buttons: 1 }, { target: scroller }]) {
    onPointermove(event());
    onPointermove(event(not));
    expect(preview.value).toBeNull();
  }
  onPointermove(event({ pointerType: "pen" }));
  expect(preview.value).not.toBeNull();
  hidePreview();
  expect(preview.value).toBeNull();
  under.hit = null;
  onPointermove(event());
  expect(preview.value).toBeNull();
});

test("a pointer that stands still shows what is typed next, until input mode ends", () => {
  const { session, preview, onPointermove, updatePreview, hidePreview, event, hit } = page(at("gtr", "b2"));
  session.run({ effect: "input" });
  hit(at("gtr", "b2"), { empty: true });
  onPointermove(event());
  session.press(key("Digit7"));
  updatePreview();
  expect(preview.value?.text).toBe("7");
  // The piece a click there writes: the one struck last, the mouse's own not counted.
  session.moveTo(at("drm", "b2", "0", 3));
  hit(at("drm", "b2", "0", 3), { empty: true });
  session.run({ effect: "drum", piece: "sideStick", chord: false });
  updatePreview();
  expect(preview.value?.head).toBe("cross");
  session.run({ effect: "input" });
  updatePreview();
  expect(preview.value).toBeNull();
  // Gone from the score, it comes back with the pointer only.
  session.run({ effect: "input" });
  hidePreview();
  updatePreview();
  expect(preview.value).toBeNull();
});
