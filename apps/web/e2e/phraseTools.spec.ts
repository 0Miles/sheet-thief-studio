// The tools of the score's page in the phrase editor (docs/spec/phrases.md, section 5;
// docs/spec/views.md, 3.2): the note toolbar, the palette, the properties, the drum pads and the
// mouse, on a phrase, which has no key, tempo nor repeats of its own. Keys and mouse are real ones;
// the page is read through `window.__studioTest` and the DOM only.
import { blankFragment, PART_PRESETS } from "@studio/score-model";

import { ADMIN } from "./environment";
import { allFull, beatsIn, createPhrase, cursorBox, loggedIn, middleOf, openPhrase, pageErrors, PHONE, press, ready, runName, scoreOf, written } from "./pages";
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
