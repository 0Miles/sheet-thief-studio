// The panels around the score and where the keyboard is (docs/spec/views.md, 3.1, 3.2 and section 4;
// docs/spec/keymap.md, section 5): open by the width of the window at first, then as the member left
// them; opened by key or button they have the keyboard, closed they give it back; a view nobody types
// on has none of them. Keys and mouse are real ones; the page is read through `window.__studioTest`
// and the DOM only.
import { ADMIN, VIEWER } from "./environment";
import { drawn, loggedIn, openScore, pageErrors, press, scoreOf, seedScore, synced, TABLET, written } from "./pages";
import { expect, type Page, test } from "./test";

const properties = (page: Page) => page.locator("[data-properties]");
const palette = (page: Page) => page.locator("[data-palette]");
const scroller = (page: Page) => page.locator("[data-scroller]");
const tool = (page: Page, id: string) => page.locator(`[data-note-toolbar] [data-roving="${id}"]`);

test("the width of the window opens the panels at first; then what the member opened and closed stays, on another score and after a reload", async ({ browser }) => {
  const [first, second] = [seedScore({ title: "面板一", owner: ADMIN.username, bars: 4 }), seedScore({ title: "面板二", owner: ADMIN.username, bars: 4 })];
  const wide = await loggedIn(browser, ADMIN, { viewport: { width: 1440, height: 900 } });
  await openScore(wide, first);
  await expect(properties(wide)).toBeVisible();
  await expect(palette(wide)).toBeVisible();
  // They opened by themselves: the score has the keyboard.
  await expect(scroller(wide)).toBeFocused();

  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, first);
  await expect(properties(page)).toBeVisible();
  await expect(palette(page)).toHaveCount(0);
  await expect(page.locator("[data-toggle-panel]")).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-toggle-panel]").click();
  await page.locator("[data-toggle-palette]").click();
  await expect(palette(page)).toBeVisible();
  await expect(properties(page)).toHaveCount(0);

  await page.reload();
  await drawn(page);
  await expect(palette(page)).toBeVisible();
  await expect(properties(page)).toHaveCount(0);
  await expect(scroller(page)).toBeFocused();
  await openScore(page, second);
  await expect(palette(page)).toBeVisible();
  await expect(properties(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a panel opened by its key or button has the keyboard, and gives it back when closed; the parts, the mixer and the phrases stand in for the properties", async ({ browser }) => {
  const id = seedScore({ title: "面板的焦點", owner: ADMIN.username, bars: 4 });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const focusIn = (panel: string) => expect(page.locator(`${panel} :focus, ${panel}:focus`)).toHaveCount(1);

  await press(page, "F8");
  await expect(properties(page)).toHaveCount(0);
  await expect(scroller(page)).toBeFocused();
  await press(page, "F8");
  await focusIn("[data-properties]");
  // Its keys are its own there: nothing is written.
  await press(page, "5", "Space");
  expect(written(await scoreOf(page), 0, 0)).toEqual([]);
  await expect(page.locator('[data-player="playing"]')).toHaveCount(0);
  await press(page, "Escape");
  await expect(properties(page)).toHaveCount(0);
  await expect(scroller(page)).toBeFocused();
  await press(page, "F8");
  await expect(properties(page)).toBeVisible();

  for (const [key, panel] of [["F7", "[data-part-panel]"], ["F10", "[data-mixer-panel]"], ["F4", "[data-phrase-sidebar]"]] as const) {
    await press(page, key);
    await expect(page.locator(panel), key).toBeVisible();
    await expect(properties(page)).toHaveCount(0);
    await focusIn(panel);
    await press(page, key);
    await expect(page.locator(panel)).toBeHidden();
    await expect(properties(page)).toBeVisible();
    await expect(scroller(page)).toBeFocused();
  }
  // The palette beside them, whatever is at the right; closed by its button.
  await press(page, "F9", "F7");
  await expect(palette(page)).toBeVisible();
  await expect(page.locator("[data-part-panel]")).toBeVisible();
  await page.locator("[data-close-palette]").click();
  await expect(palette(page)).toHaveCount(0);
  await expect(scroller(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test("a press in the note toolbar with the mouse leaves the keyboard on the score; by the keyboard alone it stays in the toolbar, one stop of Tab", async ({ browser }) => {
  const id = seedScore({ title: "工具列的焦點", owner: ADMIN.username, bars: 4 });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await tool(page, "input").click();
  await tool(page, "duration-8").click();
  await expect(scroller(page)).toBeFocused();
  await press(page, "5");
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 8 s1:5"]);
  await tool(page, "rest").click();
  await press(page, "7");
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 8 rest", "1/8 8 s1:7"]);

  // The stop of Tab before the score is the toolbar's, on the button used last.
  await press(page, "Shift+Tab");
  await expect(tool(page, "rest")).toBeFocused();
  await press(page, "ArrowLeft", "Enter");
  await expect(page.locator("[data-note-toolbar] :focus")).toHaveAttribute("data-roving", "double-dot");
  await expect(tool(page, "double-dot")).toHaveAttribute("aria-pressed", "true");
  await press(page, "Home");
  await expect(tool(page, "input")).toBeFocused();
  // Letters and digits typed there are not notes.
  await press(page, "9");
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 8 rest", "1/8 8 s1:7"]);
  await press(page, "Tab");
  await expect(scroller(page)).toBeFocused();
  await synced(page);
  expect(errors).toEqual([]);
});

test("a Viewer's view and the Read view have none of the tools, and neither keys nor the mouse write anything", async ({ browser }) => {
  const id = seedScore({ title: "沒有工具的視圖", owner: ADMIN.username, members: [{ username: VIEWER.username, role: "viewer" }], bars: 4, parts: [{ name: "鼓 1", kind: "percussion" }] });
  const viewer = await loggedIn(browser, VIEWER, { viewport: { width: 1600, height: 900 } });
  const reader = await loggedIn(browser, ADMIN, TABLET);
  const errors = [pageErrors(viewer), pageErrors(reader)];
  await openScore(viewer, id);
  await expect(viewer.locator('main[data-view="readOnlyEdit"]')).toBeVisible();
  await openScore(reader, id);
  await expect(reader.locator('main[data-view="read"]')).toBeVisible();
  const before = await scoreOf(viewer);

  const tools = ["[data-note-toolbar]", "[data-palette]", "[data-properties]", "[data-drum-pads]", "[data-part-panel]", "[data-phrase-sidebar]"];
  const toggles = ["[data-toggle-panel]", "[data-toggle-palette]", "[data-toggle-drum-pads]", "[data-toggle-parts]", "[data-toggle-phrases]", "[data-insert-bar]", "[data-append-bar]"];
  for (const page of [viewer, reader]) {
    await scroller(page).focus();
    // Onto the drums; then every key that opens a panel, and some that write.
    await press(page, "Alt+ArrowDown", "F4", "F7", "F8", "F9", "o", "n", "a", "5", "Delete", "Control+b");
    for (const what of [...tools, ...toggles]) await expect(page.locator(what), what).toHaveCount(0);
    const score = (await scroller(page).boundingBox())!;
    await page.mouse.move(score.x + 200, score.y + 200);
    await page.mouse.click(score.x + 200, score.y + 200);
    await expect(page.locator("[data-note-preview]")).toHaveCount(0);
    await expect(page.locator('main[data-input-mode="input"]')).toHaveCount(0);
    expect(await scoreOf(page)).toEqual(before);
  }
  // What a Viewer does have: the cursor, and a selection to copy.
  await press(viewer, "Escape", "Shift+ArrowRight");
  await expect(viewer.locator("[data-selection]")).toHaveCount(1);
  await expect(viewer.locator("[data-cursor]")).toBeVisible();
  expect(errors.flat()).toEqual([]);
});
