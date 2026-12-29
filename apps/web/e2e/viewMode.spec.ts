// View mode (docs/spec/views.md, section 1): the Read view chosen on a device that could be typed
// on; and playing together there (docs/spec/playback.md, section 8), each page with a real player.
import { type Browser, expect, type Page, test } from "./test";

import { strings } from "../src/strings";
import { ADMIN, EDITOR } from "./environment";
import { drawn, loggedIn, pageErrors, press, readOnlyLink, scoreOf, seedScore, soundReady } from "./pages";

const text = strings.score;

function seed(bars = 60): string {
  return seedScore({ title: "檢視模式", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }], bars, parts: [{ name: "貝斯", kind: "fretted" }] });
}

const viewMode = (page: Page) => page.locator("[data-view-mode]");
const together = (page: Page) => page.locator("[data-together]");
const main = (page: Page) => page.locator("main");
const tickOf = (page: Page) => page.evaluate(() => window.__studioTest!.tick!());
const speedOf = (page: Page) => page.evaluate(() => window.__studioTest!.player()!.speed);
const player = (page: Page, state: string) => page.locator(`[data-player="${state}"]`);

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await drawn(page);
  await soundReady(page);
}

/** A member's page with the score open in view mode. */
async function viewing(browser: Browser, account: typeof ADMIN, id: string): Promise<Page> {
  const page = await loggedIn(browser, account);
  await open(page, `/scores/${id}`);
  await viewMode(page).click();
  await expect(main(page)).toHaveAttribute("data-view", "read");
  await drawn(page);
  await soundReady(page);
  return page;
}

test("a member who may type chooses view mode: no tool, no cursor, no key changes the score; kept through a reload and the versions page, until left", async ({ browser }) => {
  const id = seed(8);
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await open(page, `/scores/${id}`);
  await expect(main(page)).toHaveAttribute("data-view", "editable");
  // Typed just before: the server has it before the page lets its document go.
  await press(page, "n", "5", "7", "Escape");
  const before = await scoreOf(page);
  await viewMode(page).click();
  await expect(main(page)).toHaveAttribute("data-view", "read");
  await drawn(page);
  expect(await scoreOf(page)).toEqual(before);

  await expect(viewMode(page)).toHaveAttribute("aria-pressed", "true");
  for (const tool of ["[data-cursor]", "[data-edit-title]", "[data-insert-bar]", "[data-append-bar]", "[data-toggle-palette]", "[data-toggle-panel]", "[data-toggle-parts]", "[data-toggle-phrases]", "[data-save-phrase]"]) {
    await expect(page.locator(tool), tool).toHaveCount(0);
  }
  await page.locator("[data-scroller]").focus();
  await press(page, "n", "5", "Delete", "Control+x", "Control+v", "Control+z", "Control+y");
  expect(await scoreOf(page)).toEqual(before);

  await page.reload();
  await expect(main(page)).toHaveAttribute("data-view", "read");
  await page.locator("[data-versions-link]").click();
  await expect(page).toHaveURL(/\/versions$/);
  await page.goBack();
  await expect(main(page)).toHaveAttribute("data-view", "read");
  await viewMode(page).click();
  await expect(main(page)).toHaveAttribute("data-view", "editable");
  await expect(page.locator("[data-cursor]")).toBeVisible();
  expect(await scoreOf(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test("offline with a change the server does not have, view mode is not entered, and the page says why", async ({ browser }) => {
  const page = await loggedIn(browser, EDITOR);
  await open(page, `/scores/${seed(8)}`);
  await page.context().setOffline(true);
  await expect(page.locator('[data-sync="offline"]')).toBeVisible();
  await press(page, "n", "5");
  await viewMode(page).click();
  await expect(page.locator(".score__notice")).toContainText(text.viewMode.offline);
  await expect(main(page)).toHaveAttribute("data-view", "editable");
  await page.context().setOffline(false);
  await expect(page.locator('[data-sync="synced"]')).toBeVisible({ timeout: 15_000 });
  await expect(main(page)).toHaveAttribute("data-view", "editable");
});

test("in view mode a member sees only the parts they choose; another member still sees them all", async ({ browser }) => {
  const id = seed(8);
  const [mine, others] = [await viewing(browser, EDITOR, id), await viewing(browser, ADMIN, id)];
  const [guitar, bass] = (await scoreOf(mine)).parts;
  await mine.locator("[data-display-parts]").click();
  await mine.getByRole("button", { name: text.display.onlyPart(bass!.name) }).click();
  await expect(mine.locator("[data-parts]")).toHaveAttribute("data-parts", bass!.id);
  await expect(others.locator("[data-parts]")).toHaveAttribute("data-parts", `${guitar!.id},${bass!.id}`);
});

test("two members and a guest play together: played, moved, slowed and paused by one, for all; who leaves plays alone", async ({ browser }) => {
  const id = seed();
  const anna = await viewing(browser, ADMIN, id);
  const ben = await viewing(browser, EDITOR, id);
  const guest = await (await browser.newContext()).newPage();
  const errors = [anna, ben, guest].map((page) => pageErrors(page));
  await open(guest, `/s/${await readOnlyLink(anna, id)}`);
  // A guest starts nothing.
  await expect(together(guest)).toBeDisabled();

  await together(anna).click();
  await expect(together(anna)).toHaveText(text.together.playing(1));
  // The others are offered it; nothing sounds unasked.
  for (const [already, page] of [ben, guest].entries()) {
    await expect(page.locator("[data-others-together]")).toContainText(text.together.others(already + 1));
    await page.locator("[data-others-together]").getByRole("button").click();
  }
  for (const page of [anna, ben, guest]) await expect(together(page)).toHaveText(text.together.playing(3));

  await anna.getByRole("button", { name: text.player.play, exact: true }).click();
  for (const page of [anna, ben, guest]) await expect(player(page, "playing")).toBeVisible();
  await expect.poll(() => tickOf(guest)).toBeGreaterThan(960);
  await expect(guest.getByRole("button", { name: text.player.pause, exact: true })).toBeDisabled();
  // One other than who played pauses: all at the very same place.
  await ben.getByRole("button", { name: text.player.pause, exact: true }).click();
  for (const page of [anna, ben, guest]) await expect(player(page, "paused")).toBeVisible();
  // Paused, a player tells where it was put a moment later.
  const ticks = () => Promise.all([anna, ben, guest].map(tickOf));
  await expect.poll(async () => new Set(await ticks()).size).toBe(1);
  expect((await ticks())[0]).toBeGreaterThan(960);

  // The speed is everyone's, and nobody's own afterwards.
  await ben.locator("[data-toggle-mixer]").click();
  await ben.getByLabel(text.mixer.speed).selectOption({ label: text.mixer.percent(0.5) });
  for (const page of [anna, ben, guest]) await expect.poll(() => speedOf(page)).toBe(0.5);

  await ben.getByRole("button", { name: text.player.stop, exact: true }).click();
  // At the start: alphaTab tells tick 1 there.
  for (const page of [anna, ben, guest]) await expect.poll(() => tickOf(page)).toBeLessThanOrEqual(1);

  await together(ben).click();
  await expect(together(ben)).toHaveText(text.together.name);
  await expect.poll(() => speedOf(ben)).toBe(1);
  await expect(together(anna)).toHaveText(text.together.playing(2));
  await ben.getByRole("button", { name: text.player.play, exact: true }).click();
  await expect(player(ben, "playing")).toBeVisible();
  await expect(player(anna, "paused")).toBeVisible();
  // The last two gone, it is over.
  await together(anna).click();
  await guest.close();
  await expect(ben.locator("[data-others-together]")).toHaveCount(0);
  expect(errors).toEqual([[], [], []]);
});

test("one who joins while the others play comes in where they are, and stays within a tenth of a second of them", async ({ browser }) => {
  const id = seed();
  const [anna, ben] = [await viewing(browser, ADMIN, id), await viewing(browser, EDITOR, id)];
  await together(anna).click();
  await anna.getByRole("button", { name: text.player.play, exact: true }).click();
  await expect.poll(() => tickOf(anna)).toBeGreaterThan(3840);
  await ben.locator("[data-others-together]").getByRole("button").click();
  await expect(player(ben, "playing")).toBeVisible();
  // Read one after the other, the second as much later on average as the first: 120 quarter notes a minute, 1.92 ticks a millisecond.
  const apart = async () => {
    const [first, between, last] = [await tickOf(anna), await tickOf(ben), await tickOf(anna)];
    return Math.abs((first! + last!) / 2 - between!) / 1.92;
  };
  await expect.poll(apart, { timeout: 15_000 }).toBeLessThan(100);
  // And stays there: the middle one of some, as one may be read late.
  const later: number[] = [];
  for (let read = 0; read < 7; read++) {
    await anna.waitForTimeout(400);
    later.push(await apart());
  }
  expect(later.sort((a, b) => a - b)[3]).toBeLessThan(100);
});
