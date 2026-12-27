// What a page shows of its session, the page's own keys, and where the keyboard goes after a press in
// the toolbar (docs/spec/views.md, 3.1 and 3.2).
import { afterEach, expect, test, vi } from "vitest";
import { effectScope, nextTick } from "vue";

import { pageKeys, useEditorState, useToolFocus } from "../src/editorState";
import { marksOf } from "../src/marks";
import { at, editing, key } from "./editing";

const scopes: { stop(): void }[] = [];
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
  document.body.replaceChildren();
});

function state(cursor: Parameters<typeof editing>[0]) {
  const made = editing(cursor);
  const shown = useEditorState({ session: () => made.session, score: made.score, platform: "other" });
  shown.follow(made.session);
  return { ...made, ...shown };
}

test("the mode, the voice, the part and whether there is something to undo follow the session", () => {
  const { session, inputting, input, voice, cursorKind, canUndo, canRedo, run, presence } = state(at("gtr", "b2"));
  expect([inputting.value, voice.value, cursorKind.value, canUndo.value, canRedo.value]).toEqual([false, 0, "fretted", false, false]);
  run({ effect: "input" });
  run({ effect: "duration", value: 8 });
  expect([inputting.value, input.value.value]).toEqual([true, 8]);
  run({ effect: "fretDigit", digit: 5 });
  expect([canUndo.value, canRedo.value]).toEqual([true, false]);
  run({ effect: "undo" });
  expect([canUndo.value, canRedo.value]).toEqual([false, true]);
  session.moveTo(at("pno", "b2", "0", 4, "1:1"));
  expect([voice.value, cursorKind.value, presence.value.cursor?.partId]).toEqual([1, "pitched", "pno"]);
});

test("a key is named for the part the cursor is in", () => {
  const { session, keyOf } = state(at("gtr", "b2"));
  expect(keyOf("drumPads")).toBeNull();
  expect(keyOf("properties")).toBe("F8");
  session.moveTo(at("drm", "b2"));
  expect(keyOf("drumPads")).toBe("O");
});

test("a key is the session's or not", () => {
  const { press, run } = state(at("gtr", "b2"));
  run({ effect: "input" });
  expect([press(key("Digit7")), press(key("F3"))]).toEqual([true, false]);
});

test("once a note is typed, what is shown is that note, which a mark or a text of the panels goes on, not the place the cursor went on to", () => {
  const { session, score, press, run, selected, target, propertiesEvents } = state(at("pno", "b2", "0", 4));
  const typed = () => score.value!.parts[1]!.content.b2!["0:0"]!;
  run({ effect: "input" });
  press(key("KeyC"));
  expect(session.cursor!.at).toBe("1/4");
  expect(target.value).toMatchObject({ at: "0" });
  expect(selected.value).toMatchObject({ kind: "pitched", beats: { rest: false }, notes: { count: 1 } });
  for (const group of ["articulations", "ties", "lines", "graces"] as const) expect(marksOf(group, selected.value).map(({ off }) => off), group).not.toContain(true);
  const mf = () => marksOf("dynamics", selected.value).find(({ id }) => id === "dynamic-mf")!;
  run(mf().press);
  expect([mf().pressed, typed()[0]!.dynamic]).toEqual([true, "mf"]);
  run(mf().press);
  expect([mf().pressed, typed()[0]!.dynamic]).toEqual([false, undefined]);
  propertiesEvents.text("Am7");
  propertiesEvents.lyric("la");
  expect([typed().length, typed()[0]!.text, typed()[0]!.lyric]).toEqual([1, "Am7", "la"]);
  session.moveTo(at("pno", "b2", "1/2", 4));
  expect(selected.value.notes).toBeNull();
});

test("a tie is shown as pressed when T would take it off: on both of the notes tied, and on no other", () => {
  const { session, press, run, selected } = state(at("gtr", "b2"));
  run({ effect: "input" });
  press(key("Digit7"));
  session.moveTo(at("gtr", "b2", "1/4"));
  press(key("Digit7"));
  run({ effect: "input" });
  session.moveTo(at("gtr", "b2"));
  expect(selected.value.tied).toBe(false);
  run({ effect: "tie" });
  expect(selected.value.tied).toBe(true);
  session.moveTo(at("gtr", "b2", "1/4"));
  expect(selected.value.tied).toBe(true);
  session.moveTo(at("gtr", "b3", "0", 2));
  expect(selected.value.tied).toBe(false);
});

test("the panels' commands work on the staff and the beat of the cursor", () => {
  const { session, score, paletteEvents, propertiesEvents } = state(at("pno", "b2", "0", 4, "1:0"));
  paletteEvents.clef("treble-8vb");
  expect(score.value!.parts[1]!.staves.map((staff) => staff.clef)).toEqual(["treble", "treble-8vb"]);
  paletteEvents.timeSig({ numerator: 3, denominator: 4 });
  propertiesEvents.tempo(96);
  expect(score.value!.bars[1]).toMatchObject({ timeSig: { numerator: 3, denominator: 4 }, tempo: 96 });
  session.moveTo(at("gtr", "b3", "0", 2));
  propertiesEvents.text("輕");
  expect(score.value!.parts[0]!.content.b3!["0:0"]![0]!.text).toBe("輕");
});

test("in a score with no cursor nothing is of any part, and nothing the panels tell does anything", () => {
  const { score, cursorKind, voice, selected, paletteEvents, propertiesEvents } = state(null);
  const before = score.value;
  paletteEvents.clef("treble-8vb");
  propertiesEvents.text("輕");
  propertiesEvents.lyric("la");
  expect([cursorKind.value, voice.value, selected.value.kind, score.value]).toEqual([null, 0, null, before]);
});

const press = (code: string, init: KeyboardEventInit = {}) => new KeyboardEvent("keydown", { code, cancelable: true, ...init });

test("a page's key does its work once while held down, and the browser nothing of its own", () => {
  const [properties, nextFlag] = [vi.fn(), vi.fn()];
  const onPageKey = pageKeys("other", () => "fretted", { properties, nextFlag });
  const [down, held] = [press("F8"), press("F8", { repeat: true })];
  expect([onPageKey(down, true), onPageKey(held, false), down.defaultPrevented, held.defaultPrevented]).toEqual([true, true, true, true]);
  expect(properties).toHaveBeenCalledOnce();
  onPageKey(press("F8", { shiftKey: true }), true);
  onPageKey(press("F8", { shiftKey: true, repeat: true }), true);
  expect(nextFlag).toHaveBeenCalledTimes(2);
  // One this page has no use for is still not the browser's.
  const mixer = press("F10");
  expect([onPageKey(mixer, true), mixer.defaultPrevented]).toEqual([true, true]);
});

test("Space and the letter of the drum pads are the page's on the score only, and a key taken before is nobody's", () => {
  const [playPause, drumPads, properties] = [vi.fn(), vi.fn(), vi.fn()];
  const onPageKey = pageKeys("other", () => "percussion", { playPause, drumPads, properties });
  for (const code of ["Space", "KeyO"]) {
    const elsewhere = press(code);
    expect([onPageKey(elsewhere, false), elsewhere.defaultPrevented]).toEqual([false, false]);
    expect(onPageKey(press(code), true)).toBe(true);
  }
  expect([playPause.mock.calls.length, drumPads.mock.calls.length]).toEqual([1, 1]);
  const taken = press("F8");
  taken.preventDefault();
  expect(onPageKey(taken, false)).toBe(false);
  expect(properties).not.toHaveBeenCalled();
});

test("after a press with the pointer the score has the keyboard, after one with a key it does not", async () => {
  const [run, focusScore] = [vi.fn(), vi.fn()];
  const scope = effectScope();
  scopes.push(scope);
  const { runTool, onToolClick } = scope.run(() => useToolFocus(run, focusScore))!;
  const tools = document.body.appendChild(document.createElement("div"));
  tools.innerHTML = "<button id='tool'></button><button id='menu' aria-haspopup='menu'></button>";
  tools.addEventListener("click", onToolClick);
  const [tool, menu] = [tools.querySelector<HTMLElement>("#tool")!, tools.querySelector<HTMLElement>("#menu")!];

  tool.dispatchEvent(new KeyboardEvent("keydown", { code: "Enter", bubbles: true }));
  tool.click();
  await nextTick();
  expect(focusScore).not.toHaveBeenCalled();
  for (const each of [tool, menu]) {
    each.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    each.click();
    await nextTick();
  }
  expect(focusScore).toHaveBeenCalledOnce();
  // An item of a menu, which is elsewhere in the page: no click of it reaches the toolbar.
  runTool({ effect: "tuplet", actual: 3 });
  await nextTick();
  expect(run.mock.calls).toEqual([[{ effect: "tuplet", actual: 3 }]]);
  expect(focusScore).toHaveBeenCalledTimes(2);
});

test("so has it after a press on a button of the palette or the properties, wherever the keyboard was; not after one in a field, in a form of the bars or on a section's name", async () => {
  const focusScore = vi.fn();
  const scope = effectScope();
  scopes.push(scope);
  const { onPanelClick } = scope.run(() => useToolFocus(() => {}, focusScore))!;
  const panel = document.body.appendChild(document.createElement("aside"));
  panel.innerHTML = "<input><details><summary></summary><button><svg></svg></button></details><form><button type='button'></button></form>";
  panel.addEventListener("click", onPanelClick);
  const click = async (selector: string, by: Event) => {
    const on = panel.querySelector(selector)!;
    on.dispatchEvent(by);
    on.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await nextTick();
    return focusScore.mock.calls.length;
  };
  const pointed = () => new Event("pointerdown", { bubbles: true });
  expect([await click("input", pointed()), await click("summary", pointed()), await click("form button", pointed()), await click("button", new KeyboardEvent("keydown", { code: "Enter", bubbles: true }))]).toEqual([0, 0, 0, 0]);
  expect(await click("svg", pointed())).toBe(1);
});

test("a text and a lyric go on the one beat selected, wherever the cursor is, and it stays selected", () => {
  // The cursor at the end of a pickup bar, where nothing is drawn.
  const pickup = state(at("gtr", "b1"));
  pickup.press(key("ArrowRight", { shiftKey: true }));
  expect([pickup.presence.value.cursor!.at, pickup.selected.value.beats?.place?.at]).toEqual(["1/4", "0"]);
  pickup.propertiesEvents.text("Em");
  expect(pickup.score.value!.parts[0]!.content.b1!["0:0"]).toMatchObject([{ at: "0", text: "Em" }]);
  expect(pickup.selected.value.beats?.fields.text).toBe("Em");

  // The cursor in a second voice with nothing in it.
  const voice = state(at("pno", "b2", "0", 4));
  for (const action of [{ effect: "input" }, { effect: "duration", value: 1 }] as const) voice.run(action);
  voice.press(key("KeyC"));
  voice.run({ effect: "escape" });
  voice.session.moveTo(at("pno", "b2", "0", 4, "0:1"));
  voice.session.moveTo(at("pno", "b2", "0", 4, "0:1"), { bar: true });
  expect(voice.selected.value.beats?.count).toBe(1);
  voice.propertiesEvents.text("Dm");
  voice.propertiesEvents.lyric("la");
  expect(voice.score.value!.parts[1]!.content.b2).toMatchObject({ "0:0": [{ at: "0", text: "Dm", lyric: "la" }] });
  expect(voice.score.value!.parts[1]!.content.b2!["0:1"] ?? []).toEqual([]);
});

test("in input mode what is shown says what the next note gets, too", () => {
  const { press, run, selected } = state(at("pno", "b2", "0", 4));
  expect(selected.value.next).toBeNull();
  run({ effect: "input" });
  press(key("KeyC"));
  run({ effect: "duration", value: 8 });
  run({ effect: "dots", dots: 1 });
  expect(selected.value).toMatchObject({ beats: { value: 4, dots: 0 }, next: { value: 8, dots: 1 } });
  const pressed = (group: "values" | "dots") => marksOf(group, selected.value).filter((mark) => mark.pressed).map(({ id }) => id);
  expect([pressed("values"), pressed("dots")]).toEqual([["note-8"], ["dot"]]);
});
