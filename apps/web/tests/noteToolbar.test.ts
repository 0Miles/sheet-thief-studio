// The note toolbar (src/components/NoteToolbar.vue): what each button says, shows and runs.
import type { EditorAction, InputState } from "@studio/score-editor";
import { afterEach, expect, test } from "vitest";
import { createApp, h, nextTick, shallowReactive } from "vue";

import NoteToolbar from "../src/components/NoteToolbar.vue";
import { MIXED, type SelectedBeats, type SelectedNow } from "../src/selected";
import { isShown, stubPopups } from "./popups";

stubPopups();

type Given = InstanceType<typeof NoteToolbar>["$props"];
/** What the page gives the toolbar, which the tests change under it. */
type Props = { -readonly [Prop in keyof Given]: Given[Prop] };

const NORMAL: InputState = { mode: "normal", value: 4, dots: 0, accidental: null };
const NO_BEAT_FIELDS: SelectedBeats["fields"] = {
  ...{ stroke: undefined, dynamic: undefined, slap: undefined, pop: undefined, fermata: undefined, hairpin: undefined, slur: undefined, grace: undefined },
  ...{ chord: undefined, diagrams: undefined, text: undefined, lyric: undefined, lyric2: undefined, lyric3: undefined, lyric4: undefined },
};
const NOTHING: SelectedNow = { kind: "pitched", partId: "part", voice: 0, barCount: 0, beats: null, notes: null, tied: false, next: null };

const beats = (given: Partial<SelectedBeats>): SelectedBeats => ({ count: 1, place: undefined, chordPlace: undefined, value: 4, dots: 0, tuplet: undefined, rest: false, fields: NO_BEAT_FIELDS, ...given });

const unmount: (() => void)[] = [];

function mounted(given: Partial<Props> = {}) {
  const ran: EditorAction[] = [];
  const left = { count: 0 };
  const props = shallowReactive<Props>({ input: NORMAL, kind: "pitched", editable: true, canUndo: true, canRedo: true, voice: 0, keyOf: () => null, selected: NOTHING, ...given });
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h(NoteToolbar, { ...props, onRun: (action: EditorAction) => ran.push(action), onLeave: () => (left.count += 1) }) });
  app.mount(host);
  unmount.push(() => {
    app.unmount();
    host.remove();
  });
  const button = (id: string) => host.querySelector<HTMLButtonElement>(`[data-roving="${id}"]`)!;
  const ids = (selector = "") => [...host.querySelectorAll<HTMLElement>(`[data-roving]${selector}`)].map((each) => each.dataset.roving);
  return { host, props, ran, left, button, ids };
}

const press = (key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(event);
  return event;
};
const focused = () => (document.activeElement as HTMLElement).dataset;
const menu = () => document.querySelector<HTMLElement>("[data-tuplet-menu]")!;

afterEach(() => {
  for (const each of unmount.splice(0)) each();
});

test("the buttons stand in the order of MuseScore: the pencil, the durations from the shortest, dots, rest, tie, accidentals, tuplets, voices, then the words, undo and redo", () => {
  expect(mounted().ids()).toEqual([
    "input",
    ...["duration-64", "duration-32", "duration-16", "duration-8", "duration-4", "duration-2", "duration-1"],
    ...["dot", "double-dot", "rest", "tie"],
    ...["sharp", "flat", "natural"],
    "tuplets",
    ...["voice-1", "voice-2"],
    ...["chord", "lyrics", "text"],
    ...["undo", "redo"],
  ]);
});

test("a button runs the action of its key", () => {
  const { button, ids, ran } = mounted();
  for (const id of ids(":not([aria-haspopup])")) button(id!).click();
  expect(ran).toEqual([
    { effect: "input" },
    ...[64, 32, 16, 8, 4, 2, 1].map((value) => ({ effect: "duration", value })),
    { effect: "dots", dots: 1 },
    { effect: "dots", dots: 2 },
    { effect: "rest" },
    { effect: "tie" },
    ...["sharp", "flat", "natural"].map((accidental) => ({ effect: "accidental", accidental })),
    { effect: "voice", voice: 0 },
    { effect: "voice", voice: 1 },
    ...["chord", "lyrics", "text"].map((effect) => ({ effect })),
    { effect: "undo" },
    { effect: "redo" },
  ]);
});

test("a button is labelled by the name of its action, its tooltip with the key", () => {
  const { button } = mounted({ keyOf: (action) => (action.effect === "duration" && action.value === 4 ? "5" : null) });
  expect([button("duration-4").getAttribute("aria-label"), button("duration-4").title]).toEqual(["四分音符", "四分音符（5）"]);
  expect([button("double-dot").getAttribute("aria-label"), button("double-dot").title]).toEqual(["雙附點", "雙附點"]);
});

test("in input mode the toolbar shows what the next note gets, not what is selected", () => {
  const { ids } = mounted({ input: { mode: "input", value: 8, dots: 1, accidental: "sharp" }, selected: { ...NOTHING, beats: beats({ value: 2 }), tied: true } });
  expect(ids("[aria-pressed=true]")).toEqual(["input", "duration-8", "dot", "sharp", "voice-1"]);
  // Nothing that stays on there: it ties one more note on.
  expect(ids("[aria-pressed]")).not.toContain("tie");
});

test("in normal mode it shows the length and the tie of what is selected, and the accidentals only do something", () => {
  const { ids } = mounted({ selected: { ...NOTHING, beats: beats({ value: 2, dots: 2 }), tied: true } });
  expect(ids("[aria-pressed=true]")).toEqual(["duration-2", "double-dot", "tie", "voice-1"]);
  expect(ids("[aria-pressed]")).not.toContain("sharp");
});

test("beats of several lengths press no duration, and notes T would tie press no tie", () => {
  const { ids } = mounted({ selected: { ...NOTHING, beats: beats({ count: 2, value: MIXED, dots: MIXED }) } });
  expect(ids("[aria-pressed=true]")).toEqual(["voice-1"]);
});

test("with nothing selected it shows the length the next note would get", () => {
  expect(mounted({ input: { ...NORMAL, value: 16 } }).ids("[aria-pressed=true]")).toEqual(["duration-16", "voice-1"]);
});

test("what a kind of part has not is greyed out in its place, says why, and runs nothing", () => {
  const drums = mounted({ kind: "percussion" });
  expect(drums.ids("[aria-disabled=true]")).toEqual(["sharp", "flat", "natural", "chord", "lyrics"]);
  expect(drums.button("sharp").title).toMatch(/：只有五線譜聲部能用$/);
  for (const id of ["chord", "lyrics"]) expect(drums.button(id).title).toMatch(/：鼓聲部沒有和弦與歌詞$/);
  for (const id of ["sharp", "chord", "lyrics"]) drums.button(id).click();
  expect(drums.ran).toEqual([]);
  drums.button("tie").click();
  expect(drums.ran).toEqual([{ effect: "tie" }]);

  const guitar = mounted({ kind: "fretted" });
  expect(guitar.ids("[aria-disabled=true]")).toEqual(["sharp", "flat", "natural", "voice-2"]);
  guitar.button("voice-2").click();
  expect(guitar.ran).toEqual([]);

  // Several kinds selected at once: the staves among them may have accidentals.
  expect(mounted({ kind: null }).ids("[aria-disabled=true]")).toEqual([]);
});

test("a member who may not change the score can only go from voice to voice", () => {
  const { button, ids, ran } = mounted({ editable: false });
  expect(ids(":not([aria-disabled])")).toEqual(["voice-1", "voice-2"]);
  for (const id of ids()) button(id!).click();
  expect(ran.map((action) => action.effect)).toEqual(["voice", "voice"]);
  expect(isShown(menu())).toBe(false);
});

test("undo and redo are greyed out while there is nothing to undo or redo", async () => {
  const { ids, props } = mounted({ canUndo: false, canRedo: false });
  expect(ids("[aria-disabled=true]")).toEqual(["undo", "redo"]);
  props.canUndo = true;
  await nextTick();
  expect(ids("[aria-disabled=true]")).toEqual(["redo"]);
});

test("the toolbar is one stop of the Tab key, and the arrow keys, Home and End go through it, greyed buttons too", async () => {
  const { button, ids } = mounted({ canUndo: false, canRedo: false });
  expect(ids("[tabindex='0']")).toEqual(["input"]);
  button("input").focus();
  expect(press("ArrowRight").defaultPrevented).toBe(true);
  expect(focused().roving).toBe("duration-64");
  press("End");
  expect(focused().roving).toBe("redo");
  press("ArrowRight");
  expect(focused().roving).toBe("input");
  press("ArrowLeft");
  press("ArrowLeft");
  expect(focused().roving).toBe("undo");
  await nextTick();
  // Tab leaves it to the browser, and comes back to where the member was.
  expect(press("Tab").defaultPrevented).toBe(false);
  expect(ids("[tabindex='0']")).toEqual(["undo"]);
  press("Home");
  expect(focused().roving).toBe("input");
});

test("the tuplet menu offers 2 to 9 with their keys, and running one closes it with the focus back on its button", async () => {
  const { button, ran } = mounted({ keyOf: (action) => (action.effect === "tuplet" ? `Ctrl+${action.actual}` : null) });
  const trigger = button("tuplets");
  trigger.focus();
  expect([trigger.getAttribute("aria-expanded"), isShown(menu())]).toEqual(["false", false]);
  trigger.click();
  await nextTick();
  expect([trigger.getAttribute("aria-expanded"), isShown(menu())]).toEqual(["true", true]);
  const items = [...menu().querySelectorAll<HTMLElement>("[role=menuitem]")];
  expect(items.map((item) => item.dataset.tuplet)).toEqual(["2", "3", "4", "5", "6", "7", "8", "9", "none"]);
  expect(items[1]!.textContent).toContain("三連音");
  expect(items[1]!.querySelector("kbd")!.textContent).toBe("Ctrl+3");

  expect(focused().tuplet).toBe("2");
  press("ArrowDown");
  expect(focused().tuplet).toBe("3");
  items[1]!.click();
  await nextTick();
  expect(ran).toEqual([{ effect: "tuplet", actual: 3 }]);
  expect([trigger.getAttribute("aria-expanded"), isShown(menu()), focused().roving]).toEqual(["false", false, "tuplets"]);
});

test("the tuplet menu opens with the down arrow, its keys go round, and Escape or Tab closes it", async () => {
  const { button, ran } = mounted();
  for (const closing of ["Escape", "Tab"]) {
    button("tuplets").focus();
    press("ArrowDown");
    await nextTick();
    press("ArrowUp");
    // Past the last, greyed out: there is no tuplet here.
    expect(focused().tuplet).toBe("9");
    press("ArrowDown");
    expect(focused().tuplet).toBe("2");
    press("End");
    expect(focused().tuplet).toBe("9");
    press("Home");
    expect(focused().tuplet).toBe("2");
    press(closing);
    await nextTick();
    expect([closing, isShown(menu()), focused().roving]).toEqual([closing, false, "tuplets"]);
  }
  expect(ran).toEqual([]);
});

test("opened with the pointer, the menu closed by Escape gives the keyboard back to the score; opened with a key it does not", async () => {
  const { button, left } = mounted();
  for (const [detail, times] of [
    [0, 0],
    [1, 1],
  ] as const) {
    button("tuplets").focus();
    button("tuplets").dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
    await nextTick();
    expect(focused().tuplet).toBe("2");
    press("Escape");
    await nextTick();
    expect([isShown(menu()), left.count]).toEqual([false, times]);
  }
});

test("Tab goes on from the button of the menu, opened with the pointer too: not from the score", async () => {
  const { button, left } = mounted();
  button("tuplets").focus();
  button("tuplets").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  await nextTick();
  expect(press("Tab").defaultPrevented).toBe(false);
  expect([isShown(menu()), focused().roving, left.count]).toEqual([false, "tuplets", 0]);
});

test("a tuplet is taken away from the menu only where there is one", async () => {
  const { button, props, ran } = mounted();
  const none = () => menu().querySelector<HTMLElement>("[data-tuplet=none]")!;
  button("tuplets").click();
  await nextTick();
  none().click();
  expect([none().getAttribute("aria-disabled"), none().title, ran]).toEqual(["true", "選取的地方沒有連音", []]);
  props.selected = { ...NOTHING, beats: beats({ tuplet: { actual: 3, normal: 2 } }) };
  await nextTick();
  none().click();
  expect(ran).toEqual([{ effect: "removeTuplet" }]);
});

test("the tuplet menu closes when the score becomes read-only", async () => {
  const { button, props } = mounted();
  button("tuplets").click();
  await nextTick();
  props.editable = false;
  await nextTick();
  expect(isShown(menu())).toBe(false);
});
