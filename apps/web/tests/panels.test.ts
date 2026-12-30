// The palette and the properties panel (src/components/PalettePanel.vue, PropertiesPanel.vue): what
// they offer for what is selected, what each press runs or tells the page, and their fields.
import type { EditorAction, KeyPlatform } from "@studio/score-editor";
import { type BeatJSON, type Cursor, DYNAMICS, type Mark, type NoteJSON, type PartJSON, type PartKind, type ScoreJSON, type Selection } from "@studio/score-model";
import { afterEach, expect, test } from "vitest";
import { type Component, createApp, h, nextTick, shallowReactive } from "vue";

import PalettePanel from "../src/components/PalettePanel.vue";
import PropertiesPanel from "../src/components/PropertiesPanel.vue";
import { type SelectedNow, selectedSummary } from "../src/selected";
import { strings } from "../src/strings";
import { stubPopups } from "./popups";

stubPopups();

const unmount: (() => void)[] = [];
afterEach(() => {
  for (const each of unmount.splice(0)) each();
});

/** A component with props the test changes under it, and all it emits, in order. */
function mounted<P extends object>(component: Component, given: P, events: readonly string[]) {
  const told: [string, ...unknown[]][] = [];
  const props = shallowReactive(given);
  const listeners = Object.fromEntries(events.map((name) => [`on${name[0]!.toUpperCase()}${name.slice(1)}`, (...args: unknown[]) => told.push([name, ...args])]));
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h(component, { ...props, ...listeners }) });
  app.mount(host);
  unmount.push(() => {
    app.unmount();
    host.remove();
  });
  const one = <E extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<E>(selector);
  const tile = (id: string) => one<HTMLButtonElement>(`[data-tile="${id}"]`)!;
  const tiles = (within = "") => [...host.querySelectorAll<HTMLElement>(`${within} [data-tile]`)].map((each) => each.dataset.tile);
  return { host, props, told, one, tile, tiles };
}

/** Types in a field and leaves it, or chooses the option of that text, as the browser tells it. */
async function enter(field: HTMLInputElement | HTMLSelectElement, value: string): Promise<void> {
  field.value = field instanceof HTMLSelectElement ? [...field.options].find((option) => option.text.trim() === value)!.value : value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
}

function press(on: HTMLElement, key: string, code = key): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true });
  on.dispatchEvent(event);
  return event;
}

const PLATFORM: KeyPlatform = "other";
const CURSOR: Cursor = { partId: "part", barId: "bar", voice: "0:0", at: "0", line: 1 };
type Beat = Partial<BeatJSON>;
const TUNINGS: Record<PartKind, number[]> = { fretted: [64, 59, 55, 50, 45, 40], pitched: [], percussion: [] };
const CLEFS = { fretted: "tab", pitched: "treble", percussion: "neutral" } as const;

/** What is selected in a bar of these quarters: the first of them, or all. */
function chosen(kind: PartKind, beats: Beat[], { all = false, line = 1 } = {}): SelectedNow {
  const content = { bar: { "0:0": beats.map((beat, index) => ({ at: ["0", "1/4", "1/2", "3/4"][index], value: 4, dots: 0, notes: {}, ...beat })), "0:1": [] } };
  const part = { id: "part", name: "", kind, tuning: TUNINGS[kind], capo: 0, program: 0, staves: [{ clef: CLEFS[kind] }], content } as unknown as PartJSON;
  const score = { schemaVersion: 2, title: "", bars: [{ id: "bar", timeSig: { numerator: 4, denominator: 4 } }], parts: [part] } as ScoreJSON;
  const cursor = { ...CURSOR, line };
  const selection: Selection | null = all
    ? { kind: "beats", anchorPartId: "part", anchorVoice: "0:0", anchorBarId: "bar", anchorAt: "0", focusPartId: "part", focusVoice: "0:0", focusBarId: "bar", focusAt: ["0", "1/4", "1/2", "3/4"][beats.length - 1]! }
    : null;
  return { ...selectedSummary(score, { cursor, selection }), tied: false, next: null };
}
const onString = (note: NoteJSON, beat: Beat = {}, options?: { all?: boolean }) => chosen("fretted", [{ ...beat, notes: { s1: note } }], options);
/** C4 on its ledger line. */
const onStaff = (note: NoteJSON = {}, beat: Beat = {}) => chosen("pitched", [{ ...beat, notes: { n60: note } }], { line: 10 });
const NOTHING = { ...selectedSummary(null, { cursor: null, selection: null }), tied: false, next: null };

const ran = (told: [string, ...unknown[]][]) => told.map(([name, action]) => (name === "run" ? action : name));

// The palette ------------------------------------------------------------------------------------

type PaletteProps = { -readonly [Prop in keyof InstanceType<typeof PalettePanel>["$props"]]: InstanceType<typeof PalettePanel>["$props"][Prop] };
const palette = (given: Partial<PaletteProps> = {}) => {
  const selected = given.selected ?? onString({ fret: 3 });
  const made = mounted<PaletteProps>(PalettePanel, { platform: PLATFORM, kind: selected.kind, editable: true, keyOf: () => null, ...given, selected }, ["run", "timeSig", "keySig", "clef", "repeat", "voltas", "chordDialog", "lyricsDialog", "close"]);
  const sections = () => [...made.host.querySelectorAll<HTMLDetailsElement>("details")].map((each) => each.dataset.paletteSection);
  const search = async (query: string) => {
    await enter(made.one<HTMLInputElement>("input")!, query);
    return made.tiles();
  };
  return { ...made, sections, search };
};

test("the palette offers the strings' techniques on a fretted part only, and the clefs on a staff only", () => {
  const common = ["dynamics", "articulations", "lines", "graces", "texts"];
  const bars = ["repeats", "timeSigs", "keySigs"];
  expect(palette().sections()).toEqual([...common, "techniques", ...bars]);
  expect(palette({ selected: onStaff() }).sections()).toEqual([...common, ...bars, "clefs"]);
  expect(palette({ selected: chosen("percussion", [{ notes: { p38: {} } }], { line: 3 }) }).sections()).toEqual([...common, ...bars]);
});

test("in the phrase editor the palette has no repeats and no keys: a phrase has only its time signature", () => {
  expect(palette({ phrase: true }).sections()).toEqual(["dynamics", "articulations", "lines", "graces", "texts", "techniques", "timeSigs"]);
});

test("a mark of the palette runs its action; a value that is there is taken away", () => {
  const { tile, told } = palette({ selected: onString({ fret: 3, slideOut: "shift", accent: true }, { dynamic: "p", stroke: "down" }) });
  for (const id of ["dynamic-f", "dynamic-p", "accent", "fermata", "crescendo", "acciaccatura", "vibrato", "slideOut-legato", "slideOut-shift", "harmonic-natural", "bend-preBend", "stroke-up", "stroke-down", "slap"]) tile(id).click();
  expect(ran(told)).toEqual([
    { effect: "dynamic", dynamic: "f" },
    { effect: "dynamic", dynamic: null },
    { effect: "articulation", articulation: "accent" },
    { effect: "fermata" },
    { effect: "hairpin", hairpin: "crescendo" },
    { effect: "grace", grace: "acciaccatura" },
    { effect: "vibrato" },
    { effect: "setSlideOut", slide: "legato" },
    { effect: "setSlideOut", slide: null },
    { effect: "setHarmonic", harmonic: "natural" },
    { effect: "setBend", bend: { type: "preBend", semitones: 2 } },
    { effect: "setStroke", stroke: "up" },
    { effect: "setStroke", stroke: null },
    { effect: "setSlapPop", slapPop: "slap" },
  ]);
  expect(["dynamic-p", "accent", "slideOut-shift", "dynamic-f"].map((id) => tile(id).getAttribute("aria-pressed"))).toEqual(["true", "true", "true", "false"]);
});

const C = { name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } };

test("the palette opens the boxes and the dialogs of the words, and changes the chords there are; drums have a text only", () => {
  const words = '[data-palette-section="texts"]';
  const { tiles, tile, told } = palette({ selected: onString({ fret: 3 }, { chord: C }) });
  expect(tiles(words)).toEqual(["chord", "chordDialog", "chordDiagrams", "chordUp", "chordDown", "text", "lyrics", "lyricsDialog"]);
  for (const id of tiles(words)) tile(id!).click();
  expect(ran(told)).toEqual([{ effect: "chord" }, "chordDialog", { effect: "chordDiagrams" }, { effect: "moveChords", by: 1 }, { effect: "moveChords", by: -1 }, { effect: "text" }, { effect: "lyrics" }, "lyricsDialog"]);
  // Only what stays on is a toggle.
  expect(["chordDiagrams", "chord", "chordUp"].map((id) => tile(id).getAttribute("aria-pressed"))).toEqual(["true", null, null]);
  const none = palette();
  expect(none.tiles(words).filter((id) => none.tile(id!).getAttribute("aria-disabled") === "true")).toEqual(["chordDiagrams", "chordUp", "chordDown"]);
  expect(palette({ selected: chosen("percussion", [{ notes: { p38: {} } }], { line: 3 }) }).tiles(words)).toEqual(["text"]);
});

test("time signatures, keys, repeats, voltas and clefs are told to the page, each by its own event", async () => {
  const { tile, told, one } = palette({ selected: onStaff() });
  tile("time-6-8").click();
  tile("key--3").click();
  await enter(one<HTMLSelectElement>("select")!, strings.score.bars.keyModes.minor);
  tile("key--3").click();
  tile("repeat-3").click();
  tile("volta-1-2").click();
  tile("clef-bass").click();
  expect(told).toEqual([
    ["timeSig", { numerator: 6, denominator: 8 }],
    ["keySig", { fifths: -3, mode: "major" }],
    ["keySig", { fifths: -3, mode: "minor" }],
    ["repeat", { times: 3 }],
    ["voltas", [1, 2]],
    ["clef", "bass"],
  ]);
});

test("every tile has a name, and its tooltip the key", () => {
  const { host, tile } = palette({ keyOf: (action) => (action.effect === "vibrato" ? "V" : null) });
  for (const each of host.querySelectorAll("[data-tile]")) expect(each.getAttribute("aria-label")).not.toBe("");
  expect(tile("vibrato").title).toBe(strings.actions.withKey(tile("vibrato").getAttribute("aria-label")!, "V"));
  expect(tile("letRing").title).toBe(tile("letRing").getAttribute("aria-label"));
});

test("while the member may not change the score every tile is greyed out and does nothing", () => {
  const { host, told } = palette({ editable: false });
  for (const each of host.querySelectorAll<HTMLElement>("[data-tile]")) {
    expect(each.getAttribute("aria-disabled")).toBe("true");
    each.click();
  }
  expect(told).toEqual([]);
  expect(host.textContent).toContain(strings.palette.readOnly);
});

test("on a rest the marks of a note are greyed out, but not those of a beat, nor a dead note", () => {
  const { tile } = palette({ selected: chosen("fretted", [{}]) });
  const off = ["accent", "slur", "acciaccatura", "vibrato", "dead", "dynamic-f", "fermata", "time-4-4"].filter((id) => tile(id).getAttribute("aria-disabled") === "true");
  expect(off).toEqual(["accent", "slur", "acciaccatura", "vibrato"]);
});

test("with no cursor nothing can be put on, the bars' values neither", () => {
  const { host } = palette({ selected: NOTHING });
  expect(host.querySelectorAll("[data-tile]:not([aria-disabled])")).toHaveLength(0);
});

test("the search finds marks by their names, by their section and by what the score model calls them", async () => {
  const { search, sections, one } = palette({ selected: onStaff() });
  const staccato = strings.actions.articulations.staccato;
  expect(await search(staccato)).toContain("staccato");
  expect(await search("staccato")).toEqual(["staccato"]);
  expect(await search(strings.palette.sections.dynamics)).toHaveLength(DYNAMICS.length);
  expect(sections()).toEqual(["dynamics"]);
  // Full-width letters, as an input method types them; and several words, all of which must fit.
  expect(await search("ＣＲＥＳＣＥＮＤＯ")).toEqual(["crescendo", "decrescendo"]);
  expect(await search("key  3b")).toEqual(["key--3"]);
  expect(await search("clef bass")).toEqual(["clef-bass"]);
  expect(await search("nothing like it")).toEqual([]);
  expect(one("[data-palette-none]")!.textContent).toBe(strings.palette.noneFound("nothing like it"));
});

test("what the search finds is unfolded; without it each section is as the member left it", async () => {
  const { search, one } = palette();
  const open = (id: string) => one<HTMLDetailsElement>(`[data-palette-section="${id}"]`)!.open;
  expect([open("dynamics"), open("timeSigs")]).toEqual([true, false]);
  await search("4/4");
  expect(open("timeSigs")).toBe(true);
  await search("");
  expect([open("dynamics"), open("timeSigs")]).toEqual([true, false]);
});

test("Esc empties the search first, then closes the palette, as its button does", async () => {
  const { search, one, told } = palette();
  await search("pp");
  press(one("input")!, "Escape");
  await nextTick();
  expect(told).toEqual([]);
  expect(one<HTMLInputElement>("input")!.value).toBe("");
  press(one("input")!, "Escape");
  one("[data-close-palette]")!.click();
  expect(told).toEqual([["close"], ["close"]]);
});

test("the key that opens each of the two panels closes it from inside, the other's does nothing", async () => {
  const left = palette();
  const right = properties(onString({ fret: 3 }));
  await left.search("pp");
  for (const key of ["F8", "F9"]) {
    press(left.one("input")!, key);
    press(right.field("fret")!, key);
  }
  expect([left.told, right.told]).toEqual([[["close"]], [["close"]]]);
  expect(press(right.field("fret")!, "F9").defaultPrevented).toBe(false);
});

test("a group of tiles is one stop of the Tab key, the arrows go on in it; a press of the pointer leaves the focus where it is", () => {
  const { host, tile } = palette();
  const stops = () => [...host.querySelectorAll<HTMLElement>('[data-palette-section="dynamics"] [data-tile][tabindex="0"]')].map((each) => each.dataset.tile);
  expect(stops()).toHaveLength(1);
  const first = tile(stops()[0]!);
  first.focus();
  press(first, "ArrowRight");
  expect((document.activeElement as HTMLElement).dataset.tile).not.toBe(first.dataset.tile);
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  first.dispatchEvent(down);
  expect(down.defaultPrevented).toBe(true);
});

test("pressed with the pointer from a field a tile takes the focus, so that the field is applied first", () => {
  const { field, tile } = properties(onString({ fret: 3 }));
  field("fret")!.focus();
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  tile("stringUp").dispatchEvent(down);
  expect(down.defaultPrevented).toBe(false);
});

// The properties panel ---------------------------------------------------------------------------

type PanelProps = { -readonly [Prop in keyof InstanceType<typeof PropertiesPanel>["$props"]]: InstanceType<typeof PropertiesPanel>["$props"][Prop] };
const BAR: NonNullable<PanelProps["bar"]> = {
  bar: 3,
  range: null,
  timeSig: { numerator: 4, denominator: 4 },
  tempo: undefined,
  tempoInForce: 120,
  keySig: undefined,
  keySigInForce: { fifths: 0, mode: "major" },
  section: undefined,
  repeatStart: false,
  repeatEnd: undefined,
  voltas: [],
  voltaRepeatTimes: 2,
  firstBar: false,
  anacrusis: false,
};
const properties = (selected: SelectedNow, given: Partial<PanelProps> = {}) => {
  const made = mounted<PanelProps>(PropertiesPanel, { platform: PLATFORM, selected, cursor: CURSOR, bar: BAR, editable: true, keyOf: () => null, ...given }, [
    ...["run", "chord", "text", "lyric", "chordDialog", "lyricsDialog", "timeSig", "tempo", "keySig", "section", "repeat", "voltas", "anacrusis", "close"],
  ]);
  const rows = () => [...made.host.querySelectorAll<HTMLElement>("[data-properties-row]")].map((each) => each.dataset.propertiesRow);
  const field = (name: string) => made.one<HTMLInputElement>(`[name="${name}"]`);
  return { ...made, rows, field };
};
const BEAT_ROWS = ["values", "dots", "dynamics", "fermata", "lines", "graces"];

test("the properties panel has the rows the kind of part selected can hold", () => {
  expect(properties(onString({ fret: 3 })).rows()).toEqual(["string", "ties", "articulations", "techniques", "slideOuts", "slideIns", "harmonics", "bends", ...BEAT_ROWS, "strokes"]);
  expect(properties(onStaff()).rows()).toEqual(["pitch", "accidentals", "ties", "articulations", ...BEAT_ROWS]);
  expect(properties(chosen("percussion", [{ notes: { p38: {} } }], { line: 3 })).rows()).toEqual(["ties", "articulations", "techniques", ...BEAT_ROWS]);
});

test("the note is named by its string, its pitch or its drum piece; several by how many they are", () => {
  const named = (selected: SelectedNow) => properties(selected).one("[data-properties-note]")!.textContent;
  expect(named(onString({ fret: 3 }))).toBe(strings.properties.string(1));
  expect(named(onStaff())).toBe("C4");
  expect(named(chosen("percussion", [{ notes: { p36: {} } }], { line: 7 }))).toBe(strings.actions.drums.kick);
  expect(named(chosen("fretted", [{ notes: { s1: { fret: 1 }, s2: { fret: 1 } } }], { all: true }))).toBe(strings.properties.notes(2));
  expect(named(chosen("fretted", [{}]))).toBe(strings.properties.noNote);
});

test("a fret typed is set at once; one out of range or empty goes back to what it was", async () => {
  const { field, told } = properties(onString({ fret: 3 }));
  expect(field("fret")!.value).toBe("3");
  await enter(field("fret")!, "12");
  await enter(field("fret")!, "99");
  expect(field("fret")!.value).toBe("3");
  await enter(field("fret")!, "");
  expect(field("fret")!.value).toBe("3");
  await enter(field("fret")!, "3");
  expect(told).toEqual([["run", { effect: "fret", fret: 12 }]]);
});

test("the accidental a note is written with is pressed, the key's own too", () => {
  const pressed = ({ tile }: ReturnType<typeof properties>) => (["sharp", "flat", "natural"] as const).filter((id) => tile(id).getAttribute("aria-pressed") === "true");
  const natural = properties(onStaff());
  expect(pressed(natural)).toEqual(["natural"]);
  // C♯4 is on the line of C4; in a key of flats the same pitch is D♭4, which its spelling can keep on it.
  const black = chosen("pitched", [{ notes: { n61: { spell: "C#" } } }], { line: 10 });
  const flats = { ...BAR, keySigInForce: { fifths: -5, mode: "major" } } as const;
  expect(pressed(properties(black, { bar: flats }))).toEqual(["sharp"]);
  expect(pressed(properties(chosen("pitched", [{ notes: { n61: {} } }], { all: true }), { bar: flats }))).toEqual(["flat"]);
  natural.tile("sharp").click();
  natural.tile("octaveUp").click();
  expect(ran(natural.told)).toEqual([{ effect: "accidental", accidental: "sharp" }, { effect: "octaveUp" }]);
});

test("in input mode the length, the dots and the accidental pressed are those of the next note, which a press changes", () => {
  const written = onStaff({}, { value: 4 });
  const pressed = (selected: SelectedNow) => ["values", "dots", "accidentals"].map((row) => [...properties(selected).host.querySelectorAll<HTMLElement>(`[data-properties-row="${row}"] [aria-pressed="true"]`)].map((each) => each.dataset.tile));
  expect(pressed(written)).toEqual([["note-4"], [], ["natural"]]);
  expect(pressed({ ...written, next: { mode: "input", value: 8, dots: 1, accidental: null } })).toEqual([["note-8"], ["dot"], []]);
  expect(pressed({ ...written, next: { mode: "input", value: 8, dots: 2, accidental: "flat" } })).toEqual([["note-8"], ["doubleDot"], ["flat"]]);
});

test("a bend's shape and how far it goes are set apart, each keeping the other", async () => {
  const { tile, field, told } = properties(onString({ fret: 3, bend: { type: "bend", semitones: 1 } }));
  expect((field("bend") as unknown as HTMLSelectElement).selectedOptions[0]!.text.trim()).toBe(strings.properties.semitones(1));
  tile("bend-bendRelease").click();
  tile("bend-bend").click();
  await enter(field("bend")!, strings.properties.semitones(3));
  expect(ran(told)).toEqual([
    { effect: "setBend", bend: { type: "bendRelease", semitones: 1 } },
    { effect: "setBend", bend: null },
    { effect: "setBend", bend: { type: "bend", semitones: 3 } },
  ]);
  expect(properties(onString({ fret: 3 })).field("bend")).toBeNull();
});

test("values that differ between the beats selected are said to, with none of them pressed; a mark only some have is mixed", () => {
  const { one, host, tile } = properties(
    chosen("fretted", [{ value: 4, stroke: "down", notes: { s1: { fret: 1, accent: true } } }, { value: 4, stroke: "up", notes: { s1: { fret: 2 } } }], { all: true }),
  );
  expect(one('[data-properties-row="strokes"] [data-mixed]')).not.toBeNull();
  expect(host.querySelectorAll('[data-properties-row="strokes"] [aria-pressed="true"]')).toHaveLength(0);
  expect(one('[data-properties-row="values"] [data-mixed]')).toBeNull();
  expect(tile("note-4").getAttribute("aria-pressed")).toBe("true");
  expect(tile("accent").getAttribute("aria-pressed")).toBe("mixed");
  expect(one("[data-properties-beat]")!.textContent).toBe(strings.properties.beats(2));
});

test("the tuplet of the beat is told, and taken away", () => {
  const { one, told } = properties(onString({ fret: 1 }, { value: 8, tuplet: { actual: 3, normal: 2, start: "0", end: "1/4" } }));
  expect(one('[data-properties-row="tuplet"]')!.textContent).toContain(strings.properties.tupletOf(3, 2));
  one("[data-remove-tuplet]")!.click();
  expect(ran(told)).toEqual([{ effect: "removeTuplet" }]);
  expect(properties(onString({ fret: 1 })).rows()).not.toContain("tuplet");
});

test("the text of the one beat selected is told when it changed, trimmed; of several it is not asked for", async () => {
  const { field, told } = properties(onString({ fret: 1 }, { text: "Am" }));
  expect(field("beatText")!.value).toBe("Am");
  await enter(field("beatText")!, " Am ");
  await enter(field("beatText")!, " C7 ");
  await enter(field("beatText")!, "");
  expect(told).toEqual([
    ["text", "C7"],
    ["text", ""],
  ]);
  expect(properties(chosen("fretted", [{}, { notes: { s1: { fret: 1 } } }], { all: true })).field("beatText")).toBeNull();
});

test("the chord of the one beat is named as chords are spelled, and its diagram is on the button of its dialog", async () => {
  const { field, told, one } = properties(onString({ fret: 1 }, { chord: C }));
  expect(field("beatChord")!.value).toBe("C");
  expect(one("[data-open-chord-dialog] svg")).not.toBeNull();
  await enter(field("beatChord")!, " c ");
  expect([told, field("beatChord")!.value]).toEqual([[], "C"]);
  await enter(field("beatChord")!, "am7");
  await enter(field("beatChord")!, "");
  one("[data-open-chord-dialog]")!.click();
  one("[data-open-lyrics-dialog]")!.click();
  expect(told).toEqual([["chord", "Am7"], ["chord", ""], ["chordDialog"], ["lyricsDialog"]]);
  // A rest has one too, on a staff as well; drums have none.
  const rest = properties(chosen("pitched", [{}]));
  expect([rest.field("beatChord")!.value, rest.one("[data-open-chord-dialog] svg")]).toEqual(["", null]);
  const drums = properties(chosen("percussion", [{ notes: { p38: {} } }], { line: 3 }));
  expect([drums.field("beatChord"), drums.one("[data-open-lyrics-dialog]"), drums.field("beatText") === null]).toEqual([null, null, false]);
});

test("each verse sung on the beat has a field, and the next one an empty one", async () => {
  const names = ({ host }: { host: HTMLElement }) => [...host.querySelectorAll<HTMLInputElement>('[name^="beatLyric"]')].map(({ name }) => name);
  const sung = properties(onString({ fret: 1 }, { lyric: "la", lyric3: "lo" }));
  expect(names(sung)).toEqual(["beatLyric", "beatLyric2", "beatLyric3"]);
  expect(sung.field("beatLyric3")!.getAttribute("aria-label")).toBe(strings.properties.lyrics("lyric3"));
  await enter(sung.field("beatLyric2")!, "li");
  await enter(sung.field("beatLyric3")!, "");
  expect(sung.told).toEqual([
    ["lyric", "li", "lyric2"],
    ["lyric", null, "lyric3"],
  ]);
  expect(names(properties(onStaff()))).toEqual(["beatLyric"]);
  expect(names(properties(onStaff({}, { lyric: "a", lyric2: "b", lyric3: "c", lyric4: "d" })))).toHaveLength(4);
  // On a rest, what is there is only to be taken away.
  expect(names(properties(chosen("pitched", [{ lyric2: "b" }])))).toEqual(["beatLyric2"]);
});

test("a lyric is asked for on a note, not of drums; none is told as null, and one that holds on is cleared by its button", async () => {
  const sung = properties(onStaff({}, { lyric: "la" }));
  await enter(sung.field("beatLyric")!, "lo-");
  await enter(sung.field("beatLyric")!, "");
  expect(sung.told).toEqual([
    ["lyric", "lo-", "lyric"],
    ["lyric", null, "lyric"],
  ]);
  const held = properties(onStaff({}, { lyric: "" }));
  expect(held.field("beatLyric")!.placeholder).toBe(strings.properties.melisma);
  held.one("[data-clear-lyric]")!.click();
  expect(held.told).toEqual([["lyric", null, "lyric"]]);
  expect(properties(chosen("pitched", [{}])).field("beatLyric")).toBeNull();
  expect(properties(chosen("percussion", [{ notes: { p38: {} } }], { line: 3 })).field("beatLyric")).toBeNull();
});

test("a button that goes with what it takes away leaves the keyboard at the name of its section", async () => {
  const triplet = properties(onString({ fret: 1 }, { value: 8, tuplet: { actual: 3, normal: 2, start: "0", end: "1/4" } }));
  triplet.one("[data-remove-tuplet]")!.focus();
  triplet.props.selected = onString({ fret: 1 });
  await nextTick();
  expect(triplet.one("[data-remove-tuplet]")).toBeNull();
  const name = '[data-properties-section="beat"] summary';
  expect(document.activeElement).toBe(triplet.one(name));

  const held = properties(onStaff({}, { lyric: "" }));
  held.one("[data-clear-lyric]")!.focus();
  held.props.selected = onStaff();
  await nextTick();
  expect(document.activeElement).toBe(held.one(name));
  // One that stays keeps it.
  held.tile("fermata").focus();
  held.props.selected = onStaff({}, { fermata: true });
  await nextTick();
  expect(document.activeElement).toBe(held.tile("fermata"));
});

test("what is typed and not applied is gone when the cursor moves", async () => {
  const { field, props } = properties(onString({ fret: 1 }, { text: "Am" }));
  const text = field("beatText")!;
  text.value = "half";
  text.dispatchEvent(new Event("input", { bubbles: true }));
  props.cursor = { ...CURSOR, at: "1/4" };
  await nextTick();
  expect(field("beatText")!.value).toBe("Am");
});

test("the bar's section is the bar panel, without a head of its own, its events told on", async () => {
  const { one, field, told, host } = properties(onString({ fret: 1 }));
  expect(one("[data-bar-panel]")).not.toBeNull();
  expect(host.querySelectorAll("[data-close-panel]")).toHaveLength(1);
  await enter(field("numerator")!, "3");
  field("numerator")!.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  expect(told).toEqual([["timeSig", { numerator: 3, denominator: 4 }]]);
  // It does not take the focus from the score when it appears.
  await nextTick();
  expect(document.activeElement).toBe(document.body);
});

test("with no bar and no beat it says there is nothing, instead of empty sections", () => {
  const { host, one } = properties(NOTHING, { cursor: null, bar: null });
  expect(one("[data-properties-empty]")).not.toBeNull();
  expect(host.querySelectorAll("details")).toHaveLength(0);
});

test("while the member may not change the score nothing in the panel can be used, but it is all shown", () => {
  const { host, told, field } = properties(onString({ fret: 3 }), { editable: false });
  for (const each of host.querySelectorAll<HTMLElement>("[data-tile]")) each.click();
  expect(told).toEqual([]);
  expect(field("fret")!.disabled).toBe(true);
  expect(field("numerator")!.closest("fieldset")!.disabled).toBe(true);
  expect(field("fret")!.value).toBe("3");
});

test("Esc in the panel closes it once, from a field of the bar too, as its button does", () => {
  const { one, field, told } = properties(onString({ fret: 3 }));
  press(field("fret")!, "Escape");
  press(field("numerator")!, "Escape");
  one("[data-close-panel]")!.click();
  expect(told).toEqual([["close"], ["close"], ["close"]]);
});

test("a key is told in the tooltip of the panel's buttons too", () => {
  const keyOf = (action: EditorAction) => (action.effect === "octaveUp" ? "Ctrl+↑" : null);
  const { tile } = properties(onStaff(), { keyOf });
  expect(tile("octaveUp").title).toContain("Ctrl+↑");
  expect(tile("octaveDown").title).not.toContain("Ctrl");
});

test("the section the mark selected is changed in is opened and brought in sight, one the member folds after stays folded; a clef has none", async () => {
  const shown: (string | undefined)[] = [];
  // jsdom scrolls nothing.
  HTMLElement.prototype.scrollIntoView = function () {
    shown.push(this.dataset.propertiesSection);
  };
  const { props, host } = properties(onStaff({ accent: true }, { dynamic: "p" }));
  const section = (id: string) => host.querySelector<HTMLDetailsElement>(`[data-properties-section="${id}"]`)!;
  const mark = (kind: Mark["kind"]): Mark => ({ partId: "part", barId: "bar", voice: "0:0", at: "0", kind });
  for (const [kind, id] of [["accent", "note"], ["dynamic", "beat"], ["tempo", "bar"]] as const) {
    section(id).open = false;
    section(id).dispatchEvent(new Event("toggle"));
    await nextTick();
    expect(section(id).open).toBe(false);
    props.mark = mark(kind);
    await nextTick();
    await nextTick();
    expect(section(id).open).toBe(true);
  }
  props.mark = mark("clef");
  await nextTick();
  await nextTick();
  expect(shown).toEqual(["note", "beat", "bar"]);
});
