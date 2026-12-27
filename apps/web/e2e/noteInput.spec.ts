// Writing notes as in MuseScore, with the keyboard (docs/adr/0007; docs/spec/commands.md, sections 1
// and 5; docs/spec/keymap.md, sections 2 to 4): input mode, a length then a letter or a fret, what
// is written taking the place of what was there, so that every bar stays full. Every key goes
// through the real keyboard; the page is read through `window.__studioTest` and the DOM only.
import { strings } from "../src/strings";
import { ADMIN } from "./environment";
import { allFull, beatsIn, cursorOf, drawn, loggedIn, openScore, pageErrors, press, scoreOf, seedScore, synced, written } from "./pages";
import { expect, type Page, test } from "./test";

const main = (page: Page) => page.locator("main[data-input-mode]");
const tool = (page: Page, id: string) => page.locator(`[data-note-toolbar] [data-roving="${id}"]`);

/** A page on a new score whose second part is this staff, the cursor at its start. */
async function onStaff(page: Page, title: string, bars = 4): Promise<void> {
  const id = seedScore({ title, owner: ADMIN.username, bars, parts: [{ name: "人聲 1", kind: "pitched" }] });
  await openScore(page, id);
  await page.keyboard.press("Alt+ArrowDown");
  expect(await cursorOf(page)).toMatchObject({ partId: (await scoreOf(page)).parts[1]!.id, voice: "0:0", at: "0" });
}

test("on a staff, N, a length and letters write a melody, the bar full after every key; Esc ends it on the last note", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onStaff(page, "旋律");
  await expect(main(page)).toHaveAttribute("data-input-mode", "normal");
  await expect(page.locator("[data-input-cursor]")).toHaveCount(0);

  await page.keyboard.press("n");
  await expect(main(page)).toHaveAttribute("data-input-mode", "input");
  await expect(page.locator("[data-input-cursor]")).toHaveCount(1);
  await expect(tool(page, "input")).toHaveAttribute("aria-pressed", "true");
  // 4 is an eighth, 5 a quarter, 0 a rest.
  await page.keyboard.press("4");
  await expect(tool(page, "duration-8")).toHaveAttribute("aria-pressed", "true");
  for (const key of ["c", "d", "e", "f", "5", "g", "0"]) {
    await page.keyboard.press(key);
    await allFull(page);
  }
  // From the middle line, B4, each the nearest of its name.
  const first = ["0 8 n72", "1/8 8 n74", "1/4 8 n76", "3/8 8 n77", "1/2 4 n79", "3/4 4 rest"];
  expect(written(await scoreOf(page), 1, 0)).toEqual(first);
  // On in the next bar, with a dotted note.
  await press(page, ".", "a", "4", "g");
  expect(written(await scoreOf(page), 1, 1)).toEqual(["0 4. n81", "3/8 8 n79"]);
  await allFull(page);

  await page.keyboard.press("Escape");
  await expect(main(page)).toHaveAttribute("data-input-mode", "normal");
  expect(await cursorOf(page)).toMatchObject({ barId: (await scoreOf(page)).bars[1]!.id, at: "3/8" });
  await synced(page);
  await page.reload();
  await drawn(page);
  expect(written(await scoreOf(page), 1, 0)).toEqual(first);
  expect(errors).toEqual([]);
});

test("a note takes the place of what was there: over the start of a long one the rest of it stays; one past the barline goes on in the next bar, tied", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onStaff(page, "覆蓋");
  // A whole note, then a quarter over its first beat, and one over its third.
  await press(page, "n", "7", "c");
  expect(written(await scoreOf(page), 1, 0)).toEqual(["0 1 n72"]);
  await press(page, "ArrowLeft", "5", "e");
  expect(written(await scoreOf(page), 1, 0)).toEqual(["0 4 n76", "1/4 4 n72", "1/2 2 ~n72"]);
  await allFull(page);
  await press(page, "0", "g");
  expect(written(await scoreOf(page), 1, 0)).toEqual(["0 4 n76", "1/4 4 rest", "1/2 4 n79", "3/4 4 n72"]);
  await allFull(page);

  // A half note on the last beat: a quarter here, and a quarter tied to it over the barline.
  await press(page, "6", "a");
  expect(written(await scoreOf(page), 1, 0).at(-1)).toBe("3/4 4 n81");
  expect(written(await scoreOf(page), 1, 1)).toEqual(["0 4 ~n81"]);
  expect(await cursorOf(page)).toMatchObject({ barId: (await scoreOf(page)).bars[1]!.id, at: "1/4" });
  await allFull(page);
  // The two are one note: ↑ takes both up.
  await press(page, "Escape", "ArrowUp");
  expect(written(await scoreOf(page), 1, 0).at(-1)).toBe("3/4 4 n82");
  expect(written(await scoreOf(page), 1, 1)).toEqual(["0 4 ~n82"]);

  // T in input mode writes the same note again, tied on.
  await press(page, "ArrowRight", "ArrowRight", "n", "5", "c", "t");
  expect(written(await scoreOf(page), 1, 1)).toEqual(["0 4 ~n82", "1/4 4 n84", "1/2 4 ~n84"]);
  await allFull(page);

  // At the end of the score nothing is added: the note stops there and the member is told.
  await press(page, "Escape", "Control+End", "n", "7", "d", "e");
  const { bars } = await scoreOf(page);
  expect(bars).toHaveLength(4);
  expect(written(await scoreOf(page), 1, 3)).toEqual(["0 1 n86"]);
  await expect(page.locator(".score__notice")).toContainText(strings.score.hints.endOfScore);
  expect(errors).toEqual([]);
});

test("a triplet from the length chosen, by its key and from the toolbar's menu, whose button takes it away again", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onStaff(page, "三連音");
  await press(page, "n", "5", "Control+3", "c", "d", "e");
  const triplet = ["0 8(3:2) n72", "1/12 8(3:2) n74", "1/6 8(3:2) n76"];
  expect(written(await scoreOf(page), 1, 0)).toEqual(triplet);
  expect(await cursorOf(page)).toMatchObject({ at: "1/4" });
  await allFull(page);

  // The menu, with the mouse: the keyboard is back on the score at once.
  await press(page, "5");
  await tool(page, "tuplets").click();
  const menu = page.locator("[data-tuplet-menu]");
  await menu.locator('[data-tuplet="3"]').click();
  await expect(menu).toBeHidden();
  await expect(page.locator("[data-scroller]")).toBeFocused();
  await press(page, "f", "g", "a");
  expect(written(await scoreOf(page), 1, 0)).toEqual([...triplet, "1/4 8(3:2) n77", "1/3 8(3:2) n79", "5/12 8(3:2) n81"]);
  await allFull(page);

  // Taken away: its first note as long as all of it.
  await press(page, "Escape");
  await tool(page, "tuplets").click();
  await menu.locator('[data-tuplet="none"]').click();
  expect(written(await scoreOf(page), 1, 0)).toEqual([...triplet, "1/4 4 n77"]);
  await allFull(page);
  expect(errors).toEqual([]);
});

test("accidentals, of the next note in input mode and of the one selected; then ↑, octaves, steps of the key and the other spelling", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onStaff(page, "升降");
  const notes = async () => beatsIn(await scoreOf(page), 1, 0).map((beat) => beat.notes);
  await press(page, "n", "5", "Shift+Equal");
  await expect(tool(page, "sharp")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("c");
  // For that note only.
  await expect(tool(page, "sharp")).toHaveAttribute("aria-pressed", "false");
  // The sign it wrote holds for the rest of the bar, as it is read.
  await press(page, "c", "-", "b");
  await tool(page, "sharp").click();
  await expect(page.locator("[data-scroller]")).toBeFocused();
  await page.keyboard.press("f");
  expect(await notes()).toEqual([{ n73: { spell: "C#" } }, { n73: { spell: "C#" } }, { n70: { spell: "Bb" } }, { n66: { spell: "F#" } }]);

  // On the note selected, the last: natural, then up by a semitone, an octave, a step; and spelled the other way.
  await press(page, "Escape", "=");
  expect((await notes())[3]).toEqual({ n65: { spell: "F" } });
  await press(page, "ArrowUp");
  expect(Object.keys((await notes())[3]!)).toEqual(["n66"]);
  await press(page, "Control+ArrowUp");
  expect(Object.keys((await notes())[3]!)).toEqual(["n78"]);
  await press(page, "=", "Alt+Shift+ArrowUp");
  expect((await notes())[3]).toEqual({ n79: { spell: "G" } });
  await press(page, "ArrowDown");
  const before = (await notes())[3]!.n78!.spell;
  await press(page, "j");
  expect(new Set([before, (await notes())[3]!.n78!.spell])).toEqual(new Set(["F#", "Gb"]));
  await allFull(page);
  expect(errors).toEqual([]);
});

test("Shift and a letter add to the chord just written, Alt and a digit an interval above it; Alt+↑ and Alt+↓ go from note to note of it", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onStaff(page, "和弦");
  await press(page, "n", "6", "c", "Shift+E", "Shift+G");
  expect(written(await scoreOf(page), 1, 0)).toEqual(["0 2 n72+n76+n79"]);
  expect(await cursorOf(page)).toMatchObject({ at: "1/2" });
  // The next letter is a beat of its own again; a third above it, and an octave above that.
  await press(page, "f", "Alt+3", "Alt+8");
  expect(written(await scoreOf(page), 1, 0)[1]).toBe("1/2 2 n77+n81+n93");
  await allFull(page);

  // In normal mode the cursor is on one note of the chord: the one typed last, G.
  await press(page, "Escape", "Home");
  const lines: number[] = [(await cursorOf(page))!.line];
  for (const key of ["Alt+ArrowDown", "Alt+ArrowDown", "Alt+ArrowUp"]) {
    await page.keyboard.press(key);
    lines.push((await cursorOf(page))!.line);
  }
  expect(lines).toEqual([-1, 1, 3, 1]);
  // Delete takes that one.
  await page.keyboard.press("Delete");
  expect(written(await scoreOf(page), 1, 0)[0]).toBe("0 2 n72+n79");
  await allFull(page);
  expect(errors).toEqual([]);
});

test("the second voice is written beside the first, each with its own rhythm, from the toolbar and by key", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onStaff(page, "第二聲線");
  await press(page, "n", "5", "c", "d", "e", "f");
  // In input mode the voices are where the next note goes.
  await press(page, "Escape", "Home", "n");
  await tool(page, "voice-2").click();
  await expect(tool(page, "voice-2")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-scroller]")).toBeFocused();
  await press(page, "6", "a", "g");
  const score = await scoreOf(page);
  expect(written(score, 1, 0)).toEqual(["0 4 n72", "1/4 4 n74", "1/2 4 n76", "3/4 4 n77"]);
  expect(written(score, 1, 0, "0:1").map((beat) => beat.split(" ").slice(0, 2).join(" "))).toEqual(["0 2", "1/2 2"]);
  await allFull(page);
  await press(page, "Control+Alt+Digit1");
  expect(await cursorOf(page)).toMatchObject({ voice: "0:0", barId: score.bars[1]!.id, at: "0" });
  await expect(tool(page, "voice-1")).toHaveAttribute("aria-pressed", "true");

  // In normal mode the note selected goes over with it.
  await press(page, "5", "c", "Escape");
  await tool(page, "voice-2").click();
  expect(await cursorOf(page)).toMatchObject({ voice: "0:1", barId: score.bars[1]!.id, at: "0" });
  const notes = async (voice: string) => written(await scoreOf(page), 1, 1, voice).filter((beat) => !beat.endsWith("rest"));
  expect([await notes("0:0"), await notes("0:1")]).toEqual([[], ["0 4 n72"]]);
  await allFull(page);
  expect(errors).toEqual([]);
});

test("undo and redo by key and by button take one note back at a time, and typing goes on where it was", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onStaff(page, "復原");
  const undo = tool(page, "undo");
  const redo = tool(page, "redo");
  await expect(undo).toHaveAttribute("aria-disabled", "true");
  await press(page, "n", "5", "c", "d", "e");
  const all = ["0 4 n72", "1/4 4 n74", "1/2 4 n76"];
  await expect(undo).not.toHaveAttribute("aria-disabled");
  await expect(redo).toHaveAttribute("aria-disabled", "true");
  await undo.click();
  expect(written(await scoreOf(page), 1, 0)).toEqual(all.slice(0, 2));
  await press(page, "Control+z");
  expect(written(await scoreOf(page), 1, 0)).toEqual(all.slice(0, 1));
  expect(await cursorOf(page)).toMatchObject({ at: "1/4" });
  await redo.click();
  await press(page, "Control+Shift+Z");
  expect(written(await scoreOf(page), 1, 0)).toEqual(all);
  await expect(redo).toHaveAttribute("aria-disabled", "true");
  // Back to before the last one, and on with another.
  await press(page, "Control+z", "g");
  expect(written(await scoreOf(page), 1, 0)).toEqual([...all.slice(0, 2), "1/2 4 n79"]);
  await allFull(page);
  expect(errors).toEqual([]);
});

test("on a TAB, digits write frets in the length chosen, two of them at once a fret of two digits; ↓ goes to the next string of the chord", async ({ browser }) => {
  const id = seedScore({ title: "TAB 輸入", owner: ADMIN.username, bars: 4 });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  // Shift+4, an eighth.
  await press(page, "n", "Shift+Digit4", "1", "2");
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 8 s1:12"]);
  await press(page, "ArrowDown", "1", "0", "ArrowDown", "9");
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 8 s1:12+s2:10+s3:9"]);
  // On the next beat: past the time for a second digit it is another fret in its place.
  await press(page, "ArrowRight", "1");
  await page.waitForTimeout(800);
  await page.keyboard.press("2");
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 8 s1:12+s2:10+s3:9", "1/8 8 s3:2"]);
  // 3 and 7 are no fret there is: the 7 is a fret of its own.
  await press(page, "ArrowRight", "3", "7");
  expect(written(await scoreOf(page), 0, 0)[2]).toBe("1/4 8 s3:7");
  // A rest, which goes on; then a quarter from the numeric keypad.
  await press(page, "ArrowRight", ";", "Numpad5", "5");
  expect(written(await scoreOf(page), 0, 0).slice(3)).toEqual(["3/8 8 rest", "1/2 4 s3:5"]);
  await allFull(page);
  // One undo for both digits.
  await press(page, "ArrowRight", "2", "4", "Control+z");
  expect(written(await scoreOf(page), 0, 0)).toHaveLength(5);
  await synced(page);
  expect(errors).toEqual([]);
});

test("on a TAB in normal mode, ↑ changes the fret and Ctrl+↓ the string at the same pitch, and the keys of the techniques put them on and take them off", async ({ browser }) => {
  const id = seedScore({ title: "TAB 技巧", owner: ADMIN.username, bars: 4 });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "5", "ArrowRight", "7", "Escape", "Home");
  const note = async () => beatsIn(await scoreOf(page), 0, 0)[0]!.notes;
  await press(page, "ArrowUp");
  expect(await note()).toEqual({ s1: { fret: 6 } });
  // Of a guitar's E and B strings, five frets apart.
  await press(page, "Control+ArrowDown");
  expect(await note()).toEqual({ s2: { fret: 11 } });
  await press(page, "Control+ArrowUp", "ArrowDown");
  expect(await note()).toEqual({ s1: { fret: 5 } });

  const techniques: [key: string, marks: object][] = [
    ["Shift+H", { legato: true }],
    ["Shift+Y", { vibrato: true }],
    ["Shift+L", { letRing: true }],
    ["Shift+P", { palmMute: true }],
    ["Shift+G", { ghost: true }],
    ["Shift+K", { tap: true }],
    ["Shift+X", { dead: true }],
    ["Shift+S", { staccato: true }],
    ["Shift+V", { accent: true }],
  ];
  for (const [key, marks] of techniques) {
    await page.keyboard.press(key);
    expect(await note(), key).toEqual({ s1: { fret: 5, ...marks } });
    await page.keyboard.press(key);
    expect(await note(), `${key} again`).toEqual({ s1: { fret: 5 } });
  }
  // Those that go through their values, the first of each.
  await press(page, "Shift+B", "Shift+N");
  expect(await note()).toEqual({ s1: { fret: 5, bend: { type: "bend", semitones: 2 }, harmonic: "natural" } });
  await press(page, "Control+z", "Control+z", "Shift+D", "Shift+E");
  expect(await note()).toEqual({ s1: { fret: 5, slideOut: "legato", slideIn: "inBelow" } });
  await press(page, "Shift+U", "Shift+J");
  expect(beatsIn(await scoreOf(page), 0, 0)[0]).toMatchObject({ stroke: "down", slap: true });
  await synced(page);
  expect(errors).toEqual([]);
});
