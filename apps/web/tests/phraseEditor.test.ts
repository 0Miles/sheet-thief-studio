// The phrase editor put together (src/components/PhraseEditor.vue): the note toolbar, the panels,
// the drum pads, the mouse and the keys on a phrase, and what of them a page and a device get. The
// engine is a stand-in: nothing is drawn, every place is the same box.
import { type BarsFragment, blankFragment, type Cursor, type Mark, type ScoreJSON } from "@studio/score-model";
import type { Hit, ScoreEngine } from "@studio/score-render";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createApp, h, nextTick } from "vue";

import PhraseEditor from "../src/components/PhraseEditor.vue";
import { PANELS_KEY } from "../src/editorPanels";
import { strings } from "../src/strings";
import { stubPopups } from "./popups";

stubPopups();
// Which jsdom has not.
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  },
  close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  },
});

const BOX = { x: 10, y: 20, width: 12, height: 10 };
/** What is under the pointer, as the tests set it. */
let hit: Hit | null = null;
let mark: Mark | null = null;
let drawn: () => void = () => {};
/** The score the engine was given last: its ids are the editor's own. */
let given: ScoreJSON | null = null;

function fakeEngine(): ScoreEngine {
  const off = () => () => {};
  const renderer = {
    failed: false,
    setScore: (json: ScoreJSON) => void (given = json),
    patchBars: () => {},
    setColors: () => {},
    retry: () => {},
    reservedRects: () => [],
    boundsOf: () => BOX,
    boundsOfSelection: () => [{ ...BOX, height: 60 }],
    boundsOfBars: () => [{ ...BOX, height: 60 }],
    boundsAtTick: () => null,
    hitTest: () => hit,
    markAt: () => mark,
    boundsOfMark: () => [BOX],
    onRendered: (listener: () => void) => {
      drawn = listener;
      return () => {};
    },
    onStartOver: off,
    onMarksTold: off,
    onFailed: off,
  };
  const player = { state: "paused", position: { tick: 0 }, heard: { tick: 0 }, load: () => Promise.resolve(), loopOf: () => null, setLoop: () => {}, setLatencyCorrection: () => {}, tickOf: () => 0, onState: off, onPosition: off, onHeard: off, onFinished: off };
  return { renderer, player, destroy: () => {} } as unknown as ScoreEngine;
}
vi.mock("@studio/score-render", async (original) => ({ ...(await original<object>()), createAlphaTabEngine: () => fakeEngine() }));

const GUITAR = blankFragment({ kind: "fretted", tuning: [64, 59, 55, 50, 45, 40], staves: [{ clef: "tab" }] });
const DRUMS = blankFragment({ kind: "percussion", tuning: [], staves: [{ clef: "neutral" }] });
const PIANO = blankFragment({ kind: "pitched", tuning: [], staves: [{ clef: "treble" }, { clef: "bass" }] });

const unmount: (() => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  hit = null;
  mark = null;
  // jsdom scrolls nothing.
  HTMLElement.prototype.scrollIntoView = () => {};
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("innerWidth", 1024);
});
afterEach(() => {
  for (const each of unmount.splice(0)) each();
  vi.unstubAllGlobals();
});

interface Exposed {
  focus(): void;
  openParts(): void;
}

async function mounted(fragment: BarsFragment, options: { editable?: boolean; asideWidth?: number } = {}) {
  const changes: BarsFragment[] = [];
  const host = document.body.appendChild(document.createElement("div"));
  const slots = Object.fromEntries(["lead", "trail", "banners", "aside", "default"].map((name) => [name, () => h("i", { "data-slot": name })]));
  let editor: Exposed | null = null;
  const app = createApp({
    render: () =>
      h(PhraseEditor, { editable: true, desktopOnly: "desktop", ...options, fragment, onChange: (changed: BarsFragment) => changes.push(changed), ref: (made: unknown) => void (editor = made as Exposed | null) }, slots),
  });
  app.mount(host);
  unmount.push(() => {
    app.unmount();
    host.remove();
  });
  drawn();
  await nextTick();
  const one = <E extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<E>(selector);
  const scroller = one("[data-scroller]")!;
  const press = async (code: string, held: KeyboardEventInit = {}, on: Element = document.activeElement!) => {
    const event = new KeyboardEvent("keydown", { code, key: code, bubbles: true, cancelable: true, ...held });
    on.dispatchEvent(event);
    await nextTick();
    await nextTick();
    return event;
  };
  /** A press of the main button on the score itself. */
  const click = async (held: MouseEventInit = {}) => {
    one("[data-ready]")!.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true, cancelable: true, ...held }));
    await nextTick();
  };
  const notes = () => Object.values(changes.at(-1)?.bars[0]?.voices ?? {}).flat().map((beat) => Object.keys(beat.notes));
  return { host, one, scroller, press, click, changes, notes, editor: () => editor! };
}

/** This place of the phrase's first bar is under the pointer. */
function under(cursor: Partial<Cursor>, more: Partial<Hit> = {}): void {
  hit = { cursor: { partId: given!.parts[0]!.id, barId: given!.bars[0]!.id, voice: "0:0", at: "0", line: 1, ...cursor }, onNote: false, empty: false, ...more };
}

test("a phrase that can be typed on has the note toolbar and its toggles, the page's own things around it, and the keyboard on it", async () => {
  const { host, one, scroller } = await mounted(GUITAR);
  expect(one("main")!.dataset).toMatchObject({ view: "editable", inputMode: "normal" });
  expect(one("[data-note-toolbar]")).not.toBeNull();
  for (const toggle of ["[data-toggle-palette]", "[data-toggle-panel]", "[data-toggle-parts]"]) expect(one(toggle), toggle).not.toBeNull();
  expect(one("[data-toggle-drum-pads]")).toBeNull();
  expect([...host.querySelectorAll<HTMLElement>("[data-slot]")].map((each) => each.dataset.slot)).toEqual(["lead", "trail", "banners", "aside", "default"]);
  expect(document.activeElement).toBe(scroller);
  expect(one("[data-cursor]")).not.toBeNull();
});

test("one that cannot be typed on has none of what changes it, and no key changes it", async () => {
  localStorage.setItem(PANELS_KEY, JSON.stringify({ properties: true, palette: true, drumPads: true }));
  const { one, press, changes, editor } = await mounted(DRUMS, { editable: false });
  for (const each of ["[data-note-toolbar]", "[data-palette]", "[data-properties]", "[data-drum-pads]", "[data-cursor]", "[data-append-bar]", "[data-toggle-panel]"]) expect(one(each), each).toBeNull();
  expect(one("[data-desktop-only]")).not.toBeNull();
  expect(one("main")!.dataset.inputMode).toBeUndefined();
  for (const code of ["KeyA", "KeyN", "F8", "F9", "KeyO"]) await press(code);
  editor().openParts();
  await nextTick();
  expect(changes).toEqual([]);
  for (const each of ["[data-palette]", "[data-properties]", "[data-drum-pads]", "[data-part-panel]"]) expect(one(each), each).toBeNull();
});

test("a key types, tells the whole fragment, and is undone from the toolbar", async () => {
  const { one, press, notes } = await mounted(GUITAR);
  await press("KeyN");
  expect(one("main")!.dataset.inputMode).toBe("input");
  expect(one("[data-input-cursor]")).not.toBeNull();
  await press("Digit3");
  expect(notes()).toEqual([["s1"]]);
  const undo = one<HTMLButtonElement>('[data-roving="undo"]')!;
  expect(undo.getAttribute("aria-disabled")).toBeNull();
  undo.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  undo.click();
  await nextTick();
  expect(notes()).toEqual([]);
  expect(document.activeElement).toBe(one("[data-scroller]"));
});

test("a click on a mark selects it, and Delete takes it alone away; a double click on a text opens its box", async () => {
  const { one, press, click, changes } = await mounted(GUITAR);
  for (const code of ["KeyN", "Digit3", "Escape", "Enter"]) await press(code);
  const box = () => one<HTMLInputElement>("[data-text-entry]");
  const opened = box()!;
  opened.value = "Am";
  opened.dispatchEvent(new Event("input", { bubbles: true }));
  await press("Enter", {}, opened);
  const first = () => Object.values(changes.at(-1)!.bars[0]!.voices).flat()[0]!;
  expect(first()).toMatchObject({ text: "Am" });
  under({});
  mark = { partId: given!.parts[0]!.id, barId: given!.bars[0]!.id, voice: "0:0", at: "0", kind: "text" };
  await click();
  expect(one("[data-mark]")!.dataset.mark).toBe("text");
  one("[data-ready]")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  await nextTick();
  expect(box()!.value).toBe("Am");
  await press("Escape", {}, box()!);
  await press("Delete");
  expect(first().text).toBeUndefined();
  expect(Object.keys(first().notes)).toHaveLength(1);
  expect(one("[data-mark]")).toBeNull();
});

test("a click selects, on the empty bar all of it, and in input mode writes the note shown under the pointer", async () => {
  const { one, press, click, changes, notes } = await mounted(GUITAR);
  under({}, { empty: true });
  await click();
  expect(one("[data-selection]")).not.toBeNull();
  expect(changes).toEqual([]);
  await press("Escape");
  await press("KeyN");
  under({ line: 2 });
  one("[data-ready]")!.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
  await nextTick();
  expect(one("[data-note-preview]")!.dataset.head).toBe("fret");
  one("[data-scroller]")!.dispatchEvent(new Event("scroll"));
  await nextTick();
  expect(one("[data-note-preview]")).toBeNull();
  await click();
  under({ line: 3 });
  await click();
  expect(notes()).toEqual([["s2", "s3"]]);
  under({ line: 4 });
  await click({ shiftKey: true });
  expect(notes()).toEqual([["s4"]]);
});

test("a mark pressed with the pointer goes on the note just typed, and the keys go on typing, wherever the keyboard was", async () => {
  const { one, press, notes, changes, scroller } = await mounted(PIANO);
  await press("KeyN");
  await press("KeyC");
  await press("F9");
  expect((document.activeElement as HTMLInputElement).name).toBe("palette-search");
  const tile = one("[data-tile='dynamic-mp']")!;
  tile.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  tile.click();
  await nextTick();
  await nextTick();
  expect(document.activeElement).toBe(scroller);
  expect(tile.getAttribute("aria-pressed")).toBe("true");
  await press("KeyD");
  expect(notes()).toHaveLength(2);
  expect(Object.values(changes.at(-1)!.bars[0]!.voices).flat()[0]).toMatchObject({ dynamic: "mp" });
});

test("Esc in a field of the properties drops what was typed there; the panel's own key applies it", async () => {
  const { one, press, notes, changes } = await mounted(GUITAR);
  await press("KeyN");
  await press("Digit3");
  await press("F8");
  // As a browser does: a field that is left tells that it changed, when the member typed in it.
  const typing = async (value: string) => {
    const field = one<HTMLInputElement>("[name=beatText]")!;
    field.focus();
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.addEventListener("blur", () => field.dispatchEvent(new Event("change", { bubbles: true })), { once: true });
    await nextTick();
  };
  const text = () => Object.values(changes.at(-1)!.bars[0]!.voices).flat()[0]!.text;
  await typing("Am7");
  await press("Escape");
  expect([one("[data-properties]"), text(), notes()]).toEqual([null, undefined, [["s1"]]]);
  await press("F8");
  await typing("Am7");
  await press("F8");
  expect([one("[data-properties]"), text()]).toEqual([null, "Am7"]);
});

test("at the end of the phrase the box of lyrics stays on its beat, showing the syllable as it was saved", async () => {
  const { one, press, changes } = await mounted(PIANO);
  await press("KeyN");
  await press("KeyC");
  await press("Enter", { shiftKey: true });
  const box = () => one<HTMLInputElement>("[data-lyric-entry]")!;
  box().value = "la";
  box().dispatchEvent(new Event("input", { bubbles: true }));
  await press("Minus", { key: "-" });
  const lyric = () => Object.values(changes.at(-1)!.bars[0]!.voices).flat()[0]!.lyric;
  expect(box().value).toBe(lyric());
  expect(lyric()).toContain("-");
  await press("Enter");
  expect(one("[data-lyric-entry]")).toBeNull();
  expect(lyric()).toContain("-");
});

test("each box opened with a press on the toolbar keeps the keyboard, and gives it back to the score", async () => {
  const { one, press, scroller, changes } = await mounted(GUITAR);
  for (const code of ["KeyN", "Digit3", "Escape"]) await press(code);
  for (const [id, box] of [["chord", "[data-chord-entry]"], ["lyrics", "[data-lyric-entry]"], ["text", "[data-text-entry]"]] as const) {
    const tool = one<HTMLButtonElement>(`[data-roving="${id}"]`)!;
    tool.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    tool.click();
    await nextTick();
    await nextTick();
    const opened = one<HTMLInputElement>(box);
    expect(opened, id).not.toBeNull();
    expect(document.activeElement, id).toBe(opened);
    opened!.value = "am";
    opened!.dispatchEvent(new Event("input", { bubbles: true }));
    await press("Enter", {}, opened!);
    expect([one(box), document.activeElement === scroller], id).toEqual([null, true]);
  }
  expect(Object.values(changes.at(-1)!.bars[0]!.voices).flat()[0]).toMatchObject({ chord: { name: "Am" }, lyric: "am", text: "am" });
});

test("the dialogs of a chord and of a whole text open from the palette, and put what they give on the phrase", async () => {
  const { one, press, changes } = await mounted(GUITAR);
  for (const code of ["KeyN", "Digit3", "Escape", "F9"]) await press(code);
  const first = () => Object.values(changes.at(-1)!.bars[0]!.voices).flat()[0]!;
  const dialog = () => document.querySelector<HTMLElement>("dialog[open]");
  const open = async (tile: string) => {
    one(`[data-tile="${tile}"]`)!.click();
    await nextTick();
    await nextTick();
    return dialog()!;
  };
  const type = async (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
  };
  const submit = async () => {
    dialog()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await nextTick();
    await nextTick();
  };
  await type((await open("chordDialog")).querySelector("input")!, "C");
  await submit();
  expect([first().chord?.name, dialog()]).toEqual(["C", null]);
  await type((await open("lyricsDialog")).querySelector("textarea")!, "la lo");
  await submit();
  expect([first().lyric, dialog()]).toEqual(["la", null]);
  expect(one("main")!.textContent).toContain(strings.score.lyricsLeft(1));
});

test("the properties and the palette open with their keys, focused, with what a phrase has only, and give the keyboard back", async () => {
  const { one, press, scroller } = await mounted(GUITAR);
  await press("F8");
  const properties = one("[data-properties]")!;
  expect(properties.contains(document.activeElement)).toBe(true);
  expect(one("[data-panel-time-sig]")).not.toBeNull();
  expect(one("[data-panel-tempo]")).toBeNull();
  await press("F9");
  expect(one("[data-palette]")!.contains(document.activeElement)).toBe(true);
  expect([one('[data-palette-section="timeSigs"]') === null, one('[data-palette-section="repeats"]')]).toEqual([false, null]);
  await press("F9");
  expect(document.activeElement).toBe(scroller);
  await press("F8");
  expect([one("[data-palette]"), one("[data-properties]")]).toEqual([null, null]);
});

test("a time signature of the properties is of the phrase's bar, whose box is drawn while the member is at it", async () => {
  const { one, press, changes } = await mounted(GUITAR);
  await press("F8");
  expect(one("[data-structure]")).toBeNull();
  const beats = one<HTMLInputElement>('input[name="numerator"]')!;
  beats.focus();
  await nextTick();
  expect(one("[data-structure]")).not.toBeNull();
  beats.value = "3";
  beats.dispatchEvent(new Event("input", { bubbles: true }));
  beats.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(changes.at(-1)?.bars[0]?.timeSig).toEqual({ numerator: 3, denominator: 4 });
  await press("Escape");
  expect(one("[data-structure]")).toBeNull();
});

test("the panel of the tuning opens in place of the properties, by its key, its button, or the page, with the keyboard", async () => {
  localStorage.setItem(PANELS_KEY, JSON.stringify({ properties: true }));
  const { one, press, editor, scroller } = await mounted(GUITAR);
  expect(one("[data-properties]")).not.toBeNull();
  editor().openParts();
  editor().openParts();
  await nextTick();
  await nextTick();
  expect([one("[data-part-panel]") === null, one("[data-properties]")]).toEqual([false, null]);
  expect((document.activeElement as HTMLSelectElement).name).toBe("tuning");
  await press("Escape");
  expect([one("[data-part-panel]"), one("[data-properties]") === null]).toEqual([null, false]);
  expect(document.activeElement).toBe(scroller);
  await press("F7");
  expect(one("[data-part-panel]")).not.toBeNull();
});

test("a phrase of drums has the drum pads, from input mode on, and no tuning", async () => {
  const { one, press, notes, scroller } = await mounted(DRUMS);
  expect([one("[data-drum-pads]"), one("[data-toggle-parts]"), one("[data-toggle-drum-pads]") === null]).toEqual([null, null, false]);
  await press("KeyN");
  one<HTMLButtonElement>('[data-piece="cowbell"]')!.click();
  await nextTick();
  expect(notes()).toHaveLength(1);
  await press("KeyO", {}, scroller);
  expect(one("[data-drum-pads]")).toBeNull();
  await press("F7", {}, scroller);
  expect(one("[data-part-panel]")).toBeNull();
});

test("F-keys of panels a phrase does not have do nothing, nor does the browser", async () => {
  const { press, one } = await mounted(PIANO);
  for (const code of ["F4", "F10"]) expect((await press(code)).defaultPrevented, code).toBe(true);
  expect(one("[data-part-panel]")).toBeNull();
});

test("what the page has beside the phrase keeps the panels from opening by themselves until there is room for both", async () => {
  vi.stubGlobal("innerWidth", 1280);
  expect((await mounted(GUITAR)).one("[data-properties]")).not.toBeNull();
  expect((await mounted(GUITAR, { asideWidth: 448 })).one("[data-properties]")).toBeNull();
});
