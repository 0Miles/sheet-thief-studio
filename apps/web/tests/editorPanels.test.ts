// The panels around a score that is typed on: which are open, what is kept of it, and who has the
// keyboard after (docs/spec/views.md, 3.2).
import type { PartKind } from "@studio/score-model";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";

import { loadPanels, PALETTE_FROM, PANELS_KEY, PROPERTIES_FROM, useEditorPanels } from "../src/editorPanels";

const scopes: { stop(): void }[] = [];
beforeEach(() => localStorage.clear());
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
  vi.unstubAllGlobals();
});

function panels(width: number, given: { editable?: boolean; kind?: PartKind | null; beside?: number } = {}) {
  vi.stubGlobal("innerWidth", width);
  const editable = ref(given.editable ?? true);
  const kind = ref<PartKind | null>(given.kind ?? "fretted");
  const inputting = ref(false);
  const focused: string[] = [];
  const focusable = (name: string) => ref({ focus: () => void focused.push(name) });
  const scope = effectScope();
  scopes.push(scope);
  const made = scope.run(() =>
    useEditorPanels({
      editable: () => editable.value,
      kind: () => kind.value,
      inputting: () => inputting.value,
      properties: focusable("properties"),
      palette: focusable("palette"),
      focusScore: () => void focused.push("score"),
      beside: given.beside ?? 0,
    }),
  )!;
  return { ...made, editable, kind, inputting, focused };
}

test("until the member chooses, the width of the window decides, and nothing takes the keyboard", async () => {
  const at = (width: number) => {
    const { propertiesOpen, paletteOpen, drumPadsOpen, focused } = panels(width);
    return [propertiesOpen.value, paletteOpen.value, drumPadsOpen.value, focused.length];
  };
  expect(at(PROPERTIES_FROM - 1)).toEqual([false, false, false, 0]);
  expect(at(PROPERTIES_FROM)).toEqual([true, false, false, 0]);
  expect(at(PALETTE_FROM)).toEqual([true, true, false, 0]);
  await nextTick();
  expect(localStorage.getItem(PANELS_KEY)).toBeNull();
});

test("what the page has beside the score takes its room from what opens by itself, not from what the member opened", () => {
  const at = (width: number) => {
    const { propertiesOpen, paletteOpen } = panels(width, { beside: 400 });
    return [propertiesOpen.value, paletteOpen.value];
  };
  expect(at(PROPERTIES_FROM + 399)).toEqual([false, false]);
  expect(at(PROPERTIES_FROM + 400)).toEqual([true, false]);
  expect(at(PALETTE_FROM + 400)).toEqual([true, true]);
  localStorage.setItem(PANELS_KEY, JSON.stringify({ properties: true, palette: false }));
  expect(at(PROPERTIES_FROM)).toEqual([true, false]);
});

test("a panel opened has the keyboard, one closed gives it back to the score, and both choices are kept", async () => {
  const { propertiesOpen, paletteOpen, toggleProperties, togglePalette, closePalette, focused } = panels(1000);
  toggleProperties();
  togglePalette();
  await nextTick();
  expect([propertiesOpen.value, paletteOpen.value]).toEqual([true, true]);
  expect(focused).toEqual(["properties", "palette"]);
  toggleProperties();
  closePalette();
  expect(focused).toEqual(["properties", "palette", "score", "score"]);
  expect(loadPanels()).toEqual({ properties: false, palette: false });

  // Closed is a choice too: a wide window does not open it again. Neither does it take the keyboard.
  const again = panels(PALETTE_FROM);
  expect([again.propertiesOpen.value, again.paletteOpen.value, again.focused.length]).toEqual([false, false, 0]);
});

test("another panel stands in place of the properties, which come back when it closes; it is not kept", async () => {
  const { side, propertiesOpen, toggleSide, closeSide, toggleProperties, focused } = panels(PROPERTIES_FROM);
  toggleSide("mixer");
  expect([side.value, propertiesOpen.value]).toEqual(["mixer", false]);
  toggleSide("parts");
  expect(side.value).toBe("parts");
  toggleSide("parts");
  expect([side.value, propertiesOpen.value]).toEqual([null, true]);
  toggleSide("phrases");
  closeSide();
  expect([side.value, focused.at(-1)]).toEqual([null, "score"]);
  expect(localStorage.getItem(PANELS_KEY)).toBeNull();

  // Asked for while another panel is there, the properties take its place.
  toggleSide("mixer");
  toggleProperties();
  await nextTick();
  expect([side.value, propertiesOpen.value, focused.at(-1)]).toEqual([null, true, "properties"]);
});

test("the score has the keyboard before another panel takes the place of the properties: a field typed in there is left, and applied", () => {
  vi.stubGlobal("innerWidth", PROPERTIES_FROM);
  const left: boolean[] = [];
  const scope = effectScope();
  scopes.push(scope);
  const made = scope.run(() => useEditorPanels({ editable: () => true, kind: () => "fretted", inputting: () => false, properties: ref(null), palette: ref(null), focusScore: () => void left.push(made.propertiesOpen.value) }))!;
  for (const panel of ["mixer", "parts", "phrases"] as const) {
    made.toggleSide(panel);
    expect([left.shift(), made.side.value], panel).toEqual([true, panel]);
    made.closeSide();
    left.length = 0;
  }
});

test("the drum pads open once input mode starts on drums, and are there on drums only", async () => {
  const { drumPadsOpen, onDrums, inputting, kind, focused } = panels(1000, { kind: "fretted" });
  inputting.value = true;
  await nextTick();
  expect([onDrums.value, drumPadsOpen.value]).toEqual([false, false]);
  kind.value = "percussion";
  await nextTick();
  expect([onDrums.value, drumPadsOpen.value]).toEqual([true, true]);
  inputting.value = false;
  await nextTick();
  expect(drumPadsOpen.value).toBe(true);
  kind.value = "pitched";
  expect(drumPadsOpen.value).toBe(false);
  expect(focused).toEqual([]);
});

test("drum pads closed by the member stay closed in input mode, until they open them", async () => {
  const { drumPadsOpen, toggleDrumPads, closeDrumPads, inputting, focused } = panels(1000, { kind: "percussion" });
  toggleDrumPads();
  expect(drumPadsOpen.value).toBe(true);
  closeDrumPads();
  inputting.value = true;
  await nextTick();
  expect(drumPadsOpen.value).toBe(false);
  expect(focused).toEqual(["score", "score"]);
  toggleDrumPads();
  expect([drumPadsOpen.value, loadPanels().drumPads]).toEqual([true, true]);
});

test("a view that is not typed on has none of them, whatever was chosen, and its keys choose nothing", () => {
  const { propertiesOpen, paletteOpen, drumPadsOpen, toggleProperties, togglePalette, toggleDrumPads, focused } = panels(PALETTE_FROM, { editable: false, kind: "percussion" });
  toggleProperties();
  togglePalette();
  toggleDrumPads();
  expect([propertiesOpen.value, paletteOpen.value, drumPadsOpen.value]).toEqual([false, false, false]);
  expect(focused).toEqual([]);
  expect(localStorage.getItem(PANELS_KEY)).toBeNull();
});

test("what is stored and cannot be read is no choice", () => {
  for (const stored of ["{", "null", '"open"', '{"properties":"yes","palette":1}']) {
    localStorage.setItem(PANELS_KEY, stored);
    expect(loadPanels()).toEqual({});
  }
  localStorage.setItem(PANELS_KEY, '{"properties":false,"palette":"yes"}');
  expect(loadPanels()).toEqual({ properties: false });
});
