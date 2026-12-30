// The tools of the score's page in the phrase editor (docs/spec/phrases.md, section 5;
// docs/spec/views.md, 3.2): the note toolbar, the palette, the properties, the drum pads and the
// mouse, on a phrase, which has no key, tempo nor repeats of its own. Keys and mouse are real ones;
// the page is read through `window.__studioTest` and the DOM only.
import { blankFragment, PART_PRESETS } from "@studio/score-model";

import { strings } from "../src/strings";
import { ADMIN } from "./environment";
import { allFull, beatsIn, createPhrase, cursorBox, loggedIn, middleOf, openPhrase, pageErrors, PHONE, press, ready, runName, scoreOf, wordsDrawn, written } from "./pages";
import { expect, type Page, test } from "./test";

const palette = (page: Page) => page.locator("[data-palette]");
const tile = (page: Page, id: string) => palette(page).locator(`[data-tile="${id}"]`);
const tool = (page: Page, id: string) => page.locator(`[data-note-toolbar] [data-roving="${id}"]`);

test("a phrase of a keyboard is written with the toolbar, the mouse, the palette and the properties, and is still so after a reload", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const id = await createPhrase(page, runName("鍵盤樂句工具"), blankFragment(PART_PRESETS.keys));
  await openPhrase(page, id);
  await tool(page, "input").click();
  await tool(page, "duration-4").click();
  await expect(page.locator("[data-scroller]")).toBeFocused();
  await press(page, "c", "Shift+E");
  await tool(page, "sharp").click();
  await press(page, "f");
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 4 n72+n76", "1/4 4 n78"]);

  // Two lines down on the next beat, shown first.
  await press(page, "g");
  const point = middleOf(await cursorBox(page), 2);
  await page.mouse.move(point.x, point.y);
  await expect(page.locator("[data-note-preview]")).toHaveAttribute("data-head", "black");
  await page.mouse.click(point.x, point.y);
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 4 n72+n76", "1/4 4 n78", "1/2 4 n79", "3/4 4 n76"]);
  await allFull(page);

  // The mark of a note goes on the one of the chord the cursor is on, the top one. Of what the bars of a score share there is the time signature only.
  await press(page, "Escape", "Home", "F9");
  await expect(palette(page).locator('[data-palette-section="timeSigs"]')).toBeVisible();
  for (const section of ["keySigs", "repeats"]) await expect(palette(page).locator(`[data-palette-section="${section}"]`)).toHaveCount(0);
  await tile(page, "dynamic-mf").click();
  await tile(page, "tenuto").click();
  expect(beatsIn(await scoreOf(page), 0, 0)[0]).toMatchObject({ dynamic: "mf", notes: { n72: { spell: "C" }, n76: { spell: "E", tenuto: true } } });
  const text = page.locator('[data-properties] input[name="beatText"]');
  await text.fill("主歌");
  await text.press("Enter");
  expect(beatsIn(await scoreOf(page), 0, 0)[0]).toMatchObject({ text: "主歌" });
  const before = await scoreOf(page);
  await tool(page, "undo").click();
  expect(beatsIn(await scoreOf(page), 0, 0)[0]!.text).toBeUndefined();
  await tool(page, "redo").click();
  expect(await scoreOf(page)).toEqual(before);

  await expect(page.locator('[data-save="saved"]')).toBeVisible();
  await page.reload();
  await ready(page);
  expect(written(await scoreOf(page), 0, 0)).toEqual(written(before, 0, 0));
  expect(beatsIn(await scoreOf(page), 0, 0)[0]).toMatchObject({ dynamic: "mf", text: "主歌" });
  expect(errors).toEqual([]);
});

test("a phrase of drums has the drum pads, by key and by pad; one of a TAB its techniques and the fret under the mouse", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openPhrase(page, await createPhrase(page, runName("鼓樂句工具"), blankFragment(PART_PRESETS.drums)));
  await press(page, "n", "4");
  await expect(page.locator("[data-drum-pads]")).toBeVisible();
  await press(page, "a", "Shift+C");
  await page.locator('[data-drum-pads] [data-piece="snare"]').click();
  await expect(page.locator("[data-scroller]")).toBeFocused();
  expect(written(await scoreOf(page), 0, 0)).toEqual(["1/8 8 p38"]);
  expect(written(await scoreOf(page), 0, 0, "0:1")).toEqual(["0 8 p36+p42"]);
  await allFull(page);

  await openPhrase(page, await createPhrase(page, runName("TAB 樂句工具"), blankFragment(PART_PRESETS.guitar6)));
  await expect(page.locator("[data-drum-pads], [data-toggle-drum-pads]")).toHaveCount(0);
  await press(page, "n", "1", "4", "ArrowRight");
  const under = middleOf(await cursorBox(page), 1, 1);
  await page.mouse.move(under.x, under.y);
  await expect(page.locator("[data-note-preview]")).toHaveText("14");
  await page.mouse.click(under.x, under.y);
  await press(page, "Escape", "Shift+Y");
  expect(beatsIn(await scoreOf(page), 0, 0).map((beat) => beat.notes)).toEqual([{ s1: { fret: 14 } }, { s2: { fret: 14, vibrato: true } }]);
  expect(errors).toEqual([]);
});

test("on a phone a phrase has none of the tools", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN, PHONE);
  const errors = pageErrors(page);
  await openPhrase(page, await createPhrase(page, runName("手機看樂句工具"), blankFragment(PART_PRESETS.drums)));
  await expect(page.locator('main[data-view="read"]')).toBeVisible();
  for (const what of ["[data-note-toolbar]", "[data-palette]", "[data-properties]", "[data-drum-pads]", "[data-toggle-panel]", "[data-toggle-palette]", "[data-insert-bar]"]) await expect(page.locator(what), what).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a phrase of a guitar takes chords and lyrics as a score does: both boxes, by key and by button, a double click, and both dialogs", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const id = await createPhrase(page, runName("樂句的和弦與歌詞"));
  await openPhrase(page, id);
  const scroller = page.locator("[data-scroller]");
  await press(page, "3", "ArrowRight", "5", "ArrowRight", "7", "ArrowRight", "8", "Escape", "Home");
  const words = async () => beatsIn(await scoreOf(page), 0, 0).map(({ chord, lyric, lyric2 }) => [chord?.name, lyric, lyric2]);

  const chord = page.locator("[data-chord-entry]");
  await press(page, "k");
  await expect(chord).toBeFocused();
  await page.keyboard.type("em");
  await press(page, "Space");
  await page.keyboard.type("A7");
  await press(page, "Enter");
  await expect(scroller).toBeFocused();
  await press(page, "ArrowRight");
  await tool(page, "chord").click();
  await expect(chord).toBeFocused();
  await page.keyboard.type("D");
  await press(page, "Enter", "Home");
  const lyric = page.locator("[data-lyric-entry]");
  await tool(page, "lyrics").click();
  await expect(lyric).toBeFocused();
  await page.keyboard.type("oh");
  await press(page, "ArrowDown");
  await expect(lyric).toHaveAttribute("aria-label", strings.score.lyrics("lyric2"));
  await page.keyboard.type("ah");
  await press(page, "Enter");
  await expect(scroller).toBeFocused();
  expect(await words()).toEqual([["Em", "oh", "ah"], ["A7", undefined, undefined], ["D", undefined, undefined], [undefined, undefined, undefined]]);

  const at = middleOf((await wordsDrawn(page, "A7").boundingBox())!);
  await page.mouse.dblclick(at.x, at.y);
  await expect(chord).toHaveValue("A7");
  await press(page, "Escape", "Home");

  await press(page, "F9");
  await tile(page, "chordDialog").click();
  const chords = page.getByRole("dialog", { name: strings.chordDialog.title });
  await expect(chords.locator("[name=chord]")).toHaveValue("Em");
  await chords.getByRole("button", { name: strings.chordDialog.save }).click();
  await expect(chords).toBeHidden();
  await expect(scroller).toBeFocused();
  expect(beatsIn(await scoreOf(page), 0, 0)[0]!.chord).toEqual({ name: "Em", diagram: { frets: [0, 0, 0, 2, 2, 0], firstFret: 1 } });
  await tile(page, "chordUp").click();
  expect((await words())[0]![0]).toBe("Fm");
  await tile(page, "chordDown").click();

  await tile(page, "lyricsDialog").click();
  const lyrics = page.getByRole("dialog", { name: strings.lyricsDialog.title });
  await expect(lyrics.locator("textarea")).toBeFocused();
  await page.keyboard.type("春夏秋冬");
  await expect(lyrics).toContainText(strings.lyricsDialog.fits(4));
  await lyrics.getByRole("button", { name: strings.lyricsDialog.spread }).click();
  await expect(lyrics).toBeHidden();
  await expect(scroller).toBeFocused();
  const now = [["Em", "春", "ah"], ["A7", "夏", undefined], ["D", "秋", undefined], [undefined, "冬", undefined]];
  expect(await words()).toEqual(now);

  await expect(page.locator('[data-save="saved"]')).toBeVisible();
  await page.reload();
  await ready(page);
  expect(await words()).toEqual(now);
  expect(errors).toEqual([]);
});
