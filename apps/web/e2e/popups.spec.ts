// The library's lists, popovers and sheets as a member meets them: opened by the mouse or the keys,
// which `selectOption` never does. Where the keyboard is afterwards is what is looked at.
import { strings } from "../src/strings";
import { ADMIN, EDITOR } from "./environment";
import { accountMenu, chosen, loggedIn, logInFromStart, openScore, pageErrors, seedAccount, seedScore } from "./pages";
import { expect, test } from "./test";

const text = strings.score;

test("a zoom chosen in the open list gives the keyboard back to the score", async ({ browser }) => {
  const id = seedScore({ title: "縮放後打字", owner: ADMIN.username });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const zoom = page.getByLabel(text.display.zoom);
  await zoom.click();
  await page.getByRole("option", { name: text.display.scale(0.75), exact: true }).click();
  await expect(chosen(zoom)).toHaveText(text.display.scale(0.75));
  await expect(page.locator("[data-scroller]")).toBeFocused();
  // By the keys too.
  await zoom.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("option", { name: text.display.scale(0.75), exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(chosen(zoom)).toHaveText(text.display.scale(1));
  await expect(page.locator("[data-scroller]")).toBeFocused();
  expect(errors).toEqual([]);
});

test("Esc in an open list closes the list; the panel around it goes with the next one", async ({ browser }) => {
  const id = seedScore({ title: "清單的 Esc", owner: ADMIN.username });
  const page = await loggedIn(browser, ADMIN);
  await openScore(page, id);
  await page.locator("[data-toggle-parts]").click();
  const panel = page.locator("[data-part-panel]");
  await panel.locator("[data-part-name] input").fill("還沒套用");
  const preset = panel.locator("[data-add-part]").getByLabel(text.parts.preset);
  await preset.click();
  const option = page.getByRole("option", { name: strings.presets.bass4, exact: true });
  await expect(option).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(option).toBeHidden();
  await expect(panel.locator("[data-part-name] input")).toHaveValue("還沒套用");
  await expect(preset).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

test("the parts shown are at hand to the keys as their popover opens, and Esc goes back to its button", async ({ browser }) => {
  const id = seedScore({ title: "顯示聲部的鍵盤", owner: ADMIN.username, parts: [{ name: "鼓 1", kind: "percussion" }] });
  const page = await loggedIn(browser, ADMIN);
  await openScore(page, id);
  const button = page.locator("[data-display-parts]");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("checkbox", { name: "吉他 1" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: strings.score.display.onlyPart("吉他 1") })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("checkbox", { name: "鼓 1" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("on a phone a long name leaves the header within the screen, its sheet closes in Chinese, and no field is small enough to zoom the page", async ({ browser }) => {
  const account = { ...EDITOR, username: `e2e-long-${Date.now()}`, displayName: "名字非常非常非常長的一位團員而且還沒有結束" };
  seedAccount(account);
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await logInFromStart(page, account);
  await expect(accountMenu(page)).toBeVisible();
  const box = (await accountMenu(page).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await accountMenu(page).click();
  await page.getByRole("button", { name: strings.close, exact: true }).click();
  await expect(page.getByRole("menuitem", { name: strings.header.logout })).toBeHidden();
  await page.goto("/phrases");
  // The search of the bar and the page's own.
  const fields = page.getByRole("searchbox");
  await expect(fields).toHaveCount(2);
  for (const field of await fields.all()) expect(await field.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
});
