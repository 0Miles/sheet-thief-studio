// Where the keyboard is, and what becomes of a text half typed, between the score and the panels at
// its sides (docs/spec/views.md, 3.1; docs/spec/keymap.md, sections 5 and 6), and what the panels
// leave of the score (views.md, 3.2 and section 9). What a real browser alone does: the focus that
// a press moves, the `change` of a field that is left. Keys and mouse are real ones; the page is
// read through `window.__studioTest` and the DOM only.
import { ADMIN } from "./environment";
import { beatsIn, cursorBox, cursorOf, loggedIn, middleOf, openScore, pageErrors, press, scoreOf, seedScore, synced, written } from "./pages";
import { expect, type Page, test } from "./test";

const properties = (page: Page) => page.locator("[data-properties]");
const palette = (page: Page) => page.locator("[data-palette]");
const scroller = (page: Page) => page.locator("[data-scroller]");
const beatText = (page: Page) => properties(page).locator('input[name="beatText"]');
const firstBeat = async (page: Page, bar = 0) => beatsIn(await scoreOf(page), 0, bar)[0]!;

/** A page on a new score of one guitar, 1280 px wide, the properties panel open at its side. */
async function onGuitar(page: Page, title: string, bars = 4): Promise<void> {
  await openScore(page, seedScore({ title, owner: ADMIN.username, bars }));
  await expect(properties(page)).toBeVisible();
}

test("Esc in a field of the properties panel drops what was typed, in the text and in the fret, and closes the panel", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "放棄欄位");
  await press(page, "5", "Escape");
  await beatText(page).fill("Em7");
  await press(page, "Enter");
  const before = await firstBeat(page);
  expect(before).toMatchObject({ text: "Em7", notes: { s1: { fret: 5 } } });

  for (const [field, typed, held] of [["beatText", "ZZZ", "Em7"], ["fret", "7", "5"]] as const) {
    const input = properties(page).locator(`input[name="${field}"]`);
    await expect(input, field).toHaveValue(held);
    await input.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(typed);
    await expect(input, field).toHaveValue(typed);
    await press(page, "Escape");
    await expect(properties(page), field).toHaveCount(0);
    await expect(scroller(page), field).toBeFocused();
    expect(await firstBeat(page), field).toEqual(before);
    await press(page, "F8");
    await expect(input, field).toHaveValue(held);
  }
  // Left any other way, a field is applied.
  await beatText(page).fill("Am");
  await scroller(page).focus();
  expect((await firstBeat(page)).text).toBe("Am");
  await synced(page);
  expect(errors).toEqual([]);
});

test("a text typed in the panel is applied to its beat before Shift+F8 takes the cursor on, and the score has the keyboard", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "下一個標記");
  // A hammer-on to nothing in the second bar is the flag to go to.
  await press(page, "5", "Control+ArrowRight", "7", "Shift+H", "Escape", "Control+Home");
  await expect(page.locator("[data-flag-count]")).toHaveAttribute("data-count", "1");
  await beatText(page).click();
  await page.keyboard.type("Em");
  await press(page, "Shift+F8");
  expect(await cursorOf(page)).toMatchObject({ barId: (await scoreOf(page)).bars[1]!.id });
  expect((await firstBeat(page)).text).toBe("Em");
  expect(await firstBeat(page, 1)).not.toHaveProperty("text");
  await expect(beatText(page)).toHaveValue("");
  await expect(scroller(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test("a tile pressed, or another panel opened by its key, applies what was typed in a field first", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "先套用欄位");
  await press(page, "5", "Escape");
  const fret = properties(page).locator('input[name="fret"]');
  await fret.fill("7");
  await properties(page).locator('[data-tile="stringDown"]').click();
  expect((await firstBeat(page)).notes).toEqual({ s2: { fret: 12 } });
  await expect(scroller(page)).toBeFocused();

  for (const key of ["F10", "F7", "F4"]) {
    await beatText(page).fill(key);
    await press(page, key);
    await expect(properties(page), key).toHaveCount(0);
    expect((await firstBeat(page)).text, key).toBe(key);
    await expect(scroller(page), key).not.toBeFocused();
    await press(page, key);
    await expect(properties(page), key).toBeVisible();
  }
  await synced(page);
  expect(errors).toEqual([]);
});

test("Tab in the menu of tuplets, opened with the pointer, goes on from its button; a button that goes leaves the keyboard in the panel", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "焦點不掉");
  await press(page, "5", "Escape");
  const toolbar = page.locator("[data-note-toolbar]");
  await toolbar.locator('[data-roving="tuplets"]').click();
  await expect(page.locator("[data-tuplet-menu]")).toBeVisible();
  await press(page, "Tab");
  await expect(page.locator("[data-tuplet-menu]")).toBeHidden();
  // The toolbar is one stop: the next is after it and before the score, or the score itself, never past it.
  expect(await page.evaluate(() => {
    const score = document.querySelector("[data-scroller]")!;
    const now = document.activeElement!;
    return now === score || (now.compareDocumentPosition(score) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  })).toBe(true);

  await scroller(page).focus();
  await press(page, "Control+3");
  const remove = properties(page).locator("[data-remove-tuplet]");
  await remove.focus();
  await press(page, "Enter");
  await expect(remove).toHaveCount(0);
  await expect(properties(page).locator('[data-properties-section="beat"] summary')).toBeFocused();
  // The page's keys work from there.
  await press(page, "F8");
  await expect(properties(page)).toHaveCount(0);
  await expect(scroller(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test("a click from the box over the score into a field of the panel leaves the keyboard in the field: no letter writes a note", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, seedScore({ title: "從輸入框到欄位", owner: ADMIN.username, bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }] }));
  await press(page, "Alt+ArrowDown", "c", "d", "Escape", "Home");
  for (const [key, box] of [["Enter", "[data-text-entry]"], ["Shift+Enter", "[data-lyric-entry]"]] as const) {
    await press(page, key);
    await expect(page.locator(box)).toBeFocused();
    await page.keyboard.type("Bm");
    await beatText(page).click();
    await expect(page.locator(box)).toHaveCount(0);
    await expect(beatText(page), key).toBeFocused();
    await page.keyboard.type("g");
    await expect(beatText(page), key).toHaveValue("g");
    await press(page, "Backspace");
    await scroller(page).focus();
    expect(written(await scoreOf(page), 1, 0), key).toEqual(["0 4 n72", "1/4 4 n74"]);
  }
  const [beat] = beatsIn(await scoreOf(page), 1, 0);
  expect(beat).not.toHaveProperty("text");
  expect(beat).not.toHaveProperty("lyric");
  expect(errors).toEqual([]);
});

test("a press on a tile gives the keyboard to the score, from the search, after a section is folded, and once the menu of tuplets is left", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "按了記號接著打");
  await press(page, "5");
  await page.locator("[data-toggle-palette]").click();
  const search = palette(page).locator("input");
  await expect(search).toBeFocused();
  await palette(page).locator('[data-tile="dynamic-mp"]').click();
  await expect(scroller(page)).toBeFocused();
  await press(page, "ArrowRight", "7");
  await expect(search).toHaveValue("");
  expect(beatsIn(await scoreOf(page), 0, 0)).toMatchObject([{ dynamic: "mp", notes: { s1: { fret: 5 } } }, { notes: { s1: { fret: 7 } } }]);

  // The name of a section folds it and takes no focus.
  await search.focus();
  const section = palette(page).locator('[data-palette-section="graces"]');
  await scroller(page).focus();
  await section.locator("summary").click();
  await expect(scroller(page)).toBeFocused();
  await section.locator("summary").click();
  await expect(scroller(page)).toBeFocused();
  await palette(page).locator('[data-tile="dynamic-f"]').click();
  await expect(scroller(page)).toBeFocused();

  await page.locator('[data-note-toolbar] [data-roving="tuplets"]').click();
  await expect(page.locator("[data-tuplet-menu]")).toBeVisible();
  await press(page, "Escape");
  await expect(page.locator("[data-tuplet-menu]")).toBeHidden();
  await expect(scroller(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test("a button that opens a panel looks pressed while the panel is open", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "開著的面板");
  // The pointer is off the button, whose look under it is another.
  const look = (toggle: string) => page.locator(toggle).evaluate((button) => [getComputedStyle(button).backgroundColor, getComputedStyle(button).color].join(" / "));
  for (const [toggle, key] of [["[data-toggle-palette]", "F9"], ["[data-toggle-panel]", "F8"], ["[data-toggle-parts]", "F7"], ["[data-toggle-mixer]", "F10"], ["[data-toggle-phrases]", "F4"]] as const) {
    const button = page.locator(toggle);
    const seen: Record<string, string> = {};
    for (let press = 0; press < 2; press++) {
      const pressed = (await button.getAttribute("aria-pressed"))!;
      await expect.poll(async () => (seen[pressed] = await look(toggle))).not.toBe("");
      await page.keyboard.press(key);
      await expect(button, toggle).toHaveAttribute("aria-pressed", pressed === "true" ? "false" : "true");
    }
    await expect.poll(() => look(toggle), toggle).toBe(seen[(await button.getAttribute("aria-pressed"))!]);
    expect(seen.true, toggle).not.toBe(seen.false);
  }
  expect(errors).toEqual([]);
});

test("neither Shift and a click nor a drag selects the text of the drawing", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "不選取文字");
  await press(page, "5", "ArrowRight", "7", "ArrowRight", "8", "Escape");
  const to = middleOf(await cursorBox(page));
  await press(page, "Home");
  const from = middleOf(await cursorBox(page));
  const selected = () => page.evaluate(() => getSelection()!.toString());
  await page.mouse.click(from.x, from.y);
  await page.keyboard.down("Shift");
  await page.mouse.click(to.x, to.y);
  await page.keyboard.up("Shift");
  await expect(page.locator("[data-selection]")).toHaveCount(1);
  expect(await selected()).toBe("");
  await page.mouse.move(from.x, from.y - 100);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y + 40, { steps: 4 });
  await page.mouse.up();
  expect(await selected()).toBe("");
  await page.mouse.dblclick(from.x, from.y);
  expect(await selected()).toBe("");
  expect(errors).toEqual([]);
});

test("the box for a text at the right end of a system stays in sight beside the panel", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "右邊的輸入框", 12);
  // The rightmost note there is of the first system: its last bar, full of sixteenths.
  const bars = (await scoreOf(page)).bars.length;
  let last = 0;
  const top = (await cursorBox(page)).y;
  for (let bar = 1; bar < bars; bar++) {
    await press(page, "Control+ArrowRight");
    if (Math.abs((await cursorBox(page)).y - top) < 1) last = bar;
  }
  await press(page, "Control+Home");
  for (let bar = 0; bar < last; bar++) await press(page, "Control+ArrowRight");
  for (const fret of ["5", "6", "7", "8"]) await press(page, fret, "ArrowRight");
  await press(page, "Escape", "Control+Home");
  for (let bar = 0; bar < last; bar++) await press(page, "Control+ArrowRight");
  await press(page, "End", "Enter");
  const entry = page.locator("[data-text-entry]");
  await expect(entry).toBeFocused();
  const box = (await entry.boundingBox())!;
  const seen = await scroller(page).evaluate((element) => ({ right: element.getBoundingClientRect().left + element.clientWidth, over: element.scrollWidth - element.clientWidth }));
  expect(box.x + box.width).toBeLessThanOrEqual(seen.right);
  expect(seen.over).toBe(0);
  // It is there because it was moved: from its beat on it would not fit.
  expect((await cursorBox(page)).x + box.width).toBeGreaterThan(seen.right);
  expect(errors).toEqual([]);
});

test("with text twice as large and both panels open, the score keeps room to type in, and the export menu stays in the window", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "放大的文字");
  await press(page, "F9");
  await expect(palette(page)).toBeVisible();
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  // 20rem by 15rem, less the scroll bar of the row.
  await expect.poll(async () => (await scroller(page).boundingBox())!.width).toBeGreaterThanOrEqual(640);
  expect((await scroller(page).boundingBox())!.height).toBeGreaterThan(440);
  // What does not fit is scrolled to: the note typed can be seen.
  await scroller(page).focus();
  await press(page, "5");
  await page.locator("[data-cursor]").scrollIntoViewIfNeeded();
  await expect(page.locator("[data-cursor]")).toBeInViewport();

  const menu = page.locator("[data-export-menu]");
  await menu.locator("summary").click();
  const width = page.viewportSize()!.width;
  for (const item of await menu.locator("[data-export]").all()) {
    const box = (await item.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  expect(errors).toEqual([]);
});
