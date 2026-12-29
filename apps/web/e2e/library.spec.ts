// The library (docs/spec/library.md): its two views, the pages at its side, folders, the trash and
// the search, through the pages. Accounts of each test's own: what the library lists is all an
// account has. The tests of the cards ask for the thumbnails, which are the default; the others get the
// list (`logInFromStart`). Deleting a score on its settings page has a test of its own (deleteScore.spec.ts).
import type { Locator } from "@playwright/test";
import type { Folder, ScoreSummary } from "@studio/contracts";

import { strings } from "../src/strings";
import { accountMenu, accountsFor, chooseFor, createScore, drawn, goTo, loggedIn, logIn, logInFromStart, makeNew, openMenuOf, pageErrors, PHONE, scoreOf, seedScore } from "./pages";
import { expect, type Page, test } from "./test";

const text = strings.library;
const { pages, actions } = text;

/** The card or the row of a score, or of a folder, in either view. */
const scoreOn = (page: Page, id: string): Locator => page.locator(`[data-score="${id}"]`);
const folderOn = (page: Page, name: string): Locator => page.locator("[data-folder]").filter({ has: page.getByRole("link", { name, exact: true }) });
/** The link that opens an item of the page, by its whole name. */
const linkTo = (page: Page, name: string): Locator => page.locator("main").getByRole("link", { name, exact: true });
/** A step of the path above a folder's page. */
const stepOf = (page: Page, name: string): Locator => page.getByRole("navigation", { name: text.path }).getByRole("link", { name, exact: true });
/** What was just done, said at the bottom of the page. */
const said = (page: Page, words: string): Locator => page.getByRole("region", { name: text.notices }).getByText(words, { exact: true });

/** Make a folder with "新增", where the page is. */
async function makeFolder(page: Page, name: string): Promise<void> {
  await makeNew(page, text.newFolder);
  const dialog = page.getByRole("dialog", { name: text.newFolder, exact: true });
  await dialog.getByLabel(text.folderName).fill(name);
  await dialog.getByRole("button", { name: text.create, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(folderOn(page, name)).toBeVisible();
}

/** Open a folder shown on the page. */
async function openFolder(page: Page, name: string): Promise<void> {
  await linkTo(page, name).click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
}

/** Put an item of the page in a folder with the dialog of "移動", going into these folders one after the other from where it is. */
async function moveInto(page: Page, item: string, ...folders: string[]): Promise<void> {
  await chooseFor(page, item, actions.move);
  const dialog = page.getByRole("dialog", { name: text.move.title(item) });
  await expect(dialog.getByRole("button", { name: text.move.here })).toBeDisabled();
  for (const folder of folders) await dialog.getByRole("list", { name: text.folders }).getByRole("button", { name: folder, exact: true }).click();
  await dialog.getByRole("button", { name: text.move.to(folders.at(-1)!), exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** What the server lists for the account logged in on the page. */
async function listed(page: Page): Promise<{ scores: ScoreSummary[]; folders: Folder[] }> {
  const { scores } = (await (await page.request.get("/api/scores")).json()) as { scores: ScoreSummary[] };
  const { folders } = (await (await page.request.get("/api/folders")).json()) as { folders: Folder[] };
  return { scores, folders };
}

test("the library shows thumbnails, each drawn; the list chosen instead is kept on the other pages and after reloading", async ({ page }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const owner = account("lib-view", "看縮圖的人");
  const title = `縮圖 ${run}`;
  const id = seedScore({ title, owner: owner.username });
  await logInFromStart(page, owner, { thumbnails: true });

  // Nobody has chosen a view in this browser.
  expect(await page.evaluate(() => localStorage.getItem("studio:library-view"))).toBeNull();
  const views = page.getByRole("radiogroup", { name: text.view });
  await expect(views.getByRole("radio", { name: text.views.thumbnails })).toBeChecked();
  await expect(page.locator('[data-view="thumbnails"]')).toHaveCount(1);
  await expect(scoreOn(page, id).locator('[data-preview="drawn"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: strings.home.suggestedScores })).toBeVisible();
  // No folder of mine: none is suggested.
  await expect(page.getByRole("heading", { name: strings.home.suggestedFolders })).toHaveCount(0);

  await views.locator("label").filter({ has: page.getByRole("radio", { name: text.views.list }) }).click();
  const table = page.getByRole("table", { name: strings.home.suggestedScores });
  await expect(table.getByRole("columnheader")).toHaveText([text.columns.name, text.columns.owner, text.columns.reason, text.columns.actions]);
  await expect(table.locator(`[data-score="${id}"]`)).toContainText(text.me);
  await expect(page.locator('[data-view="thumbnails"]')).toHaveCount(0);

  await page.reload();
  await expect(table.locator(`[data-score="${id}"]`)).toBeVisible();
  await expect(views.getByRole("radio", { name: text.views.list })).toBeChecked();
  await goTo(page, pages.mine);
  await expect(page.getByRole("table", { name: pages.mine }).locator(`[data-score="${id}"]`)).toBeVisible();
  await expect(page.locator('[data-view="thumbnails"]')).toHaveCount(0);

  // And back: the picture is there again.
  await views.locator("label").filter({ has: page.getByRole("radio", { name: text.views.thumbnails }) }).click();
  await expect(scoreOn(page, id).locator('[data-preview="drawn"]')).toBeVisible({ timeout: 30_000 });
  await linkTo(page, title).click();
  await expect(page).toHaveURL(`/scores/${id}`);
  await drawn(page);
  expect(errors).toEqual([]);
});

test("only the cards near what is on the screen have their picture: one further down gets it once scrolled to, and one scrolled away from has none", async ({ browser }) => {
  const { account } = accountsFor(test.info());
  const me = account("lib-near", "捲很多譜的人");
  // Low, and two cards in a row: the first of a dozen are near, the last is not.
  const page = await loggedIn(browser, me, { viewport: { width: 375, height: 300 } }, { thumbnails: true });
  const errors = pageErrors(page);
  const made: string[] = [];
  for (let count = 1; count <= 12; count++) made.push(await createScore(page, `第 ${count} 份`));
  await page.goto("/my-scores");
  const pictureOf = (id: string) => scoreOn(page, id).locator('[data-preview="drawn"]');
  // The last made is the first listed.
  const [last, first] = [made[0]!, made.at(-1)!];
  await expect(pictureOf(first)).toBeVisible({ timeout: 30_000 });
  await expect(pictureOf(last)).toHaveCount(0);

  await scoreOn(page, last).scrollIntoViewIfNeeded();
  await expect(pictureOf(last)).toBeVisible({ timeout: 30_000 });
  await expect(pictureOf(first)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("each page at the side opens: a score is on 近期存取 once opened, one of someone else's on 與我共用的樂譜 and not on 我的樂譜", async ({ page }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const me = account("lib-me", "逛樂譜庫的人");
  const friend = account("lib-friend", "分享的團員");
  const [ownTitle, sharedTitle] = [`自己的 ${run}`, `別人的 ${run}`];
  const own = seedScore({ title: ownTitle, owner: me.username });
  const shared = seedScore({ title: sharedTitle, owner: friend.username, members: [{ username: me.username, role: "viewer" }] });
  await logInFromStart(page, me);
  await expect(scoreOn(page, own)).toBeVisible();
  await expect(scoreOn(page, shared)).toContainText(friend.displayName);

  const side = page.getByRole("navigation", { name: text.nav });
  for (const [name, path] of [
    [pages.recent, "/recent"],
    [pages.mine, "/my-scores"],
    [pages.shared, "/shared"],
    [pages.trash, "/trash"],
    [strings.home.phrases, "/phrases"],
    [strings.home.title, "/"],
  ] as const) {
    await goTo(page, name);
    await expect(page).toHaveURL(path);
    await expect(side.locator('[aria-current="page"]')).toHaveText(name);
  }

  await goTo(page, pages.recent);
  await expect(page.getByText(text.empty.recent)).toBeVisible();
  await goTo(page, pages.shared);
  await expect(scoreOn(page, shared)).toBeVisible();
  await expect(scoreOn(page, own)).toHaveCount(0);
  await goTo(page, pages.mine);
  await expect(scoreOn(page, own)).toBeVisible();
  await expect(scoreOn(page, shared)).toHaveCount(0);

  await linkTo(page, ownTitle).click();
  await drawn(page);
  await page.goto("/recent");
  await expect(page.locator('[data-group="today"]').locator("[data-score]")).toHaveCount(1);
  await expect(page.locator('[data-group="today"]').locator(`[data-score="${own}"]`)).toBeVisible();
  await expect(page.getByRole("heading", { name: text.groups.today })).toBeVisible();
  await expect(page.locator("[data-group]")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("folders are made one in another; a score is moved in by the dialog and by dragging, and back by the path; both are renamed; nobody else sees the folders", async ({ page, browser }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const me = account("lib-fold", "整理的人");
  const mate = account("lib-mate", "同一份譜的團員");
  const [first, second] = [`對話框 ${run}`, `拖曳 ${run}`];
  const byDialog = seedScore({ title: first, owner: me.username, members: [{ username: mate.username, role: "editor" }] });
  const byDrag = seedScore({ title: second, owner: me.username });
  await logInFromStart(page, me, { thumbnails: true });
  await goTo(page, pages.mine);

  await makeFolder(page, "樂團");
  await expect(said(page, text.done.folderMade("樂團"))).toBeVisible();
  await openFolder(page, "樂團");
  await expect(page).toHaveURL(/\/folders\/[0-9a-f-]{36}$/);
  await expect(page.getByText(text.empty.folder)).toBeVisible();
  // Made in the folder that is open.
  await makeFolder(page, "練習中");
  await openFolder(page, "練習中");
  await expect(page.getByRole("navigation", { name: text.path }).getByRole("link")).toHaveText([pages.mine, "樂團", "練習中"]);
  await stepOf(page, "樂團").click();
  await expect(folderOn(page, "練習中")).toBeVisible();
  await stepOf(page, pages.mine).click();
  await expect(page).toHaveURL("/my-scores");
  await expect(folderOn(page, "練習中")).toHaveCount(0);

  // By the dialog, two folders down.
  await moveInto(page, first, "樂團", "練習中");
  await expect(said(page, text.done.moved(first, "練習中"))).toBeVisible();
  await expect(scoreOn(page, byDialog)).toHaveCount(0);
  // By the pointer, onto the folder.
  await scoreOn(page, byDrag).dragTo(folderOn(page, "樂團"));
  await expect(scoreOn(page, byDrag)).toHaveCount(0);
  await expect(page).toHaveURL("/my-scores");
  await openFolder(page, "樂團");
  await expect(scoreOn(page, byDrag)).toBeVisible();
  // On into the folder in this one, then up again by dragging it onto the path.
  await scoreOn(page, byDrag).dragTo(folderOn(page, "練習中"));
  await expect(scoreOn(page, byDrag)).toHaveCount(0);
  await openFolder(page, "練習中");
  await expect(scoreOn(page, byDrag)).toBeVisible();
  await expect(scoreOn(page, byDialog)).toBeVisible();
  await scoreOn(page, byDrag).dragTo(stepOf(page, "樂團"));
  await expect(scoreOn(page, byDrag)).toHaveCount(0);
  await expect(scoreOn(page, byDialog)).toBeVisible();

  // Other names, kept by the server.
  await stepOf(page, "樂團").click();
  await expect(scoreOn(page, byDrag)).toBeVisible();
  await chooseFor(page, "練習中", actions.rename);
  const folderDialog = page.getByRole("dialog", { name: text.rename.folder });
  await expect(folderDialog.getByLabel(text.folderName)).toHaveValue("練習中");
  await folderDialog.getByLabel(text.folderName).fill("  表演  ");
  await folderDialog.getByRole("button", { name: text.rename.save }).click();
  await expect(folderOn(page, "表演")).toBeVisible();
  await expect(folderOn(page, "練習中")).toHaveCount(0);
  const renamed = `改過的 ${run}`;
  await chooseFor(page, second, actions.rename);
  const scoreDialog = page.getByRole("dialog", { name: text.rename.score });
  await scoreDialog.getByLabel(text.scoreTitle).fill(renamed);
  await scoreDialog.getByRole("button", { name: text.rename.save }).click();
  await expect(scoreDialog).toBeHidden();
  await expect(scoreOn(page, byDrag)).toContainText(renamed);
  await page.reload();
  await expect(folderOn(page, "表演")).toBeVisible();
  await expect(scoreOn(page, byDrag)).toContainText(renamed);
  // The folder something happened in last is suggested, with what is in it.
  await goTo(page, strings.home.title);
  await expect(page.getByRole("heading", { name: strings.home.suggestedFolders })).toBeVisible();
  await expect(folderOn(page, "樂團")).toBeVisible();

  // The title is the score's own, not only its row's.
  await linkTo(page, renamed).click();
  await drawn(page);
  await expect(page.getByRole("heading", { name: renamed })).toBeVisible();

  // A member of the score I moved keeps it where it was, has no folder, and finds nothing at mine.
  const { folders } = await listed(page);
  expect(folders.map(({ name }) => name).sort()).toEqual(["樂團", "表演"].sort());
  const other = await loggedIn(browser, mate);
  const otherErrors = pageErrors(other, [{ status: 404, path: `/api/folders/${folders[0]!.id}` }]);
  await expect(scoreOn(other, byDialog)).toBeVisible();
  await expect(other.locator("[data-folder]")).toHaveCount(0);
  await goTo(other, pages.mine);
  await expect(other.getByText(text.empty.mine)).toBeVisible();
  expect((await listed(other)).folders).toEqual([]);
  expect((await listed(other)).scores.map(({ id, folderId }) => ({ id, folderId }))).toEqual([{ id: byDialog, folderId: null }]);
  await other.goto(`/folders/${folders[0]!.id}`);
  await expect(other.getByRole("heading", { name: text.folderNotFound.title })).toBeVisible();
  await expect(other.getByText(folders[0]!.name, { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(otherErrors).toEqual([]);
});

test("a score made in a folder is in that folder, not at the top; the browser's Back closes a dialog with the page it was opened on", async ({ page }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const me = account("lib-made", "在資料夾裡新增的人");
  const title = `資料夾裡的 ${run}`;
  await logInFromStart(page, me);
  await goTo(page, pages.mine);
  await makeFolder(page, "新歌");
  await openFolder(page, "新歌");
  const folder = page.url();

  await makeNew(page, strings.home.newScore);
  const making = page.getByRole("dialog", { name: strings.newScore.title });
  await making.getByLabel(strings.newScore.scoreTitle).fill(title);
  await making.getByRole("button", { name: strings.newScore.create, exact: true }).click();
  await expect(page).toHaveURL(/\/scores\/[0-9a-f-]{36}$/);
  await drawn(page);
  await page.goBack();
  await expect(page).toHaveURL(folder);
  await expect(linkTo(page, title)).toBeVisible();
  await expect(making).toBeHidden();
  await goTo(page, pages.mine);
  await expect(folderOn(page, "新歌")).toBeVisible();
  await expect(linkTo(page, title)).toHaveCount(0);

  await openFolder(page, "新歌");
  await chooseFor(page, title, actions.rename);
  const dialog = page.getByRole("dialog", { name: text.rename.score });
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/my-scores");
  await expect(dialog).toBeHidden();
  // The keyboard goes on from the page that is there now.
  await expect(page.getByRole("heading", { level: 1, name: pages.mine })).toBeFocused();
  expect(errors).toEqual([]);
});

test("the folder that is open has its own menu beside its name: renamed there, the page has the new name; put in the trash there, the page of the folder above comes", async ({ page }) => {
  const errors = pageErrors(page);
  const { account } = accountsFor(test.info());
  const me = account("lib-open", "在資料夾裡整理的人");
  await logInFromStart(page, me);
  await goTo(page, pages.mine);
  await makeFolder(page, "樂團");
  await openFolder(page, "樂團");
  const above = page.url();
  await makeFolder(page, "練習中");
  await openFolder(page, "練習中");
  await expect(page).toHaveTitle(strings.app.pageTitle("練習中"));

  // All that can be done to it but opening it.
  await expect(await openMenuOf(page, "練習中")).toHaveText([actions.rename, actions.move, actions.trash]);
  await page.getByRole("menuitem", { name: actions.rename, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: text.rename.folder });
  await dialog.getByLabel(text.folderName).fill("表演");
  await dialog.getByRole("button", { name: text.rename.save }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "表演", exact: true })).toBeVisible();
  await expect(page).toHaveTitle(strings.app.pageTitle("表演"));

  await chooseFor(page, "表演", actions.trash);
  await page.getByRole("alertdialog", { name: actions.trash }).getByRole("button", { name: text.trash.confirm }).click();
  await expect(page).toHaveURL(above);
  await expect(page.getByRole("heading", { level: 1, name: "樂團", exact: true })).toBeVisible();
  // The button that asked is there still, for the folder above: the keyboard is back on it.
  await expect(page.getByRole("button", { name: text.menuOf("樂團"), exact: true })).toBeFocused();
  await expect(page.getByText(text.empty.folder)).toBeVisible();
  await goTo(page, pages.trash);
  await expect(page.locator("[data-folder]")).toHaveCount(1);
  await expect(page.locator("[data-folder]")).toContainText("表演");
  expect(errors).toEqual([]);
});

test("a folder goes to the trash with the scores I own in it and not with someone else's, comes back with all of them, and is deleted for good only after a dialog", async ({ page, browser }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const me = account("lib-trash", "丟資料夾的人");
  const friend = account("lib-keep", "留著的團員");
  const [ownTitle, theirTitle, looseTitle] = [`我的 ${run}`, `他的 ${run}`, `散的 ${run}`];
  const own = seedScore({ title: ownTitle, owner: me.username, members: [{ username: friend.username, role: "viewer" }] });
  const theirs = seedScore({ title: theirTitle, owner: friend.username, members: [{ username: me.username, role: "editor" }] });
  const loose = seedScore({ title: looseTitle, owner: me.username });
  await logInFromStart(page, me);
  await goTo(page, pages.mine);
  await makeFolder(page, "舊歌");
  await moveInto(page, ownTitle, "舊歌");
  await goTo(page, pages.shared);
  await moveInto(page, theirTitle, "舊歌");
  // Someone else's stays on this page wherever I keep it.
  await expect(scoreOn(page, theirs)).toBeVisible();
  await goTo(page, pages.mine);
  await openFolder(page, "舊歌");
  await expect(scoreOn(page, own)).toBeVisible();
  await expect(scoreOn(page, theirs)).toBeVisible();

  const other = await loggedIn(browser, friend);
  const otherErrors = pageErrors(other, [{ status: 404, path: `/api/scores/${own}` }]);
  await expect(scoreOn(other, own)).toBeVisible();

  const trashFolder = async () => {
    await goTo(page, pages.mine);
    await chooseFor(page, "舊歌", actions.trash);
    const asked = page.getByRole("alertdialog", { name: actions.trash });
    await expect(asked).toContainText(text.trash.folder("舊歌", 1));
    await asked.getByRole("button", { name: text.trash.confirm }).click();
    await expect(asked).toBeHidden();
    await expect(folderOn(page, "舊歌")).toHaveCount(0);
  };
  const inTrash = page.locator("[data-folder]");
  await trashFolder();
  await expect(scoreOn(page, loose)).toBeVisible();
  // The folder alone is in the trash, with how much went with it, and opens nothing.
  await goTo(page, pages.trash);
  await expect(inTrash).toHaveCount(1);
  await expect(inTrash).toContainText("舊歌");
  await expect(inTrash).toContainText(text.scoresInside(1));
  await expect(page.locator("[data-score]")).toHaveCount(0);
  await expect(page.locator("main").getByRole("link")).toHaveCount(0);
  // Nobody can open mine; someone else's is as it was, for both of us.
  await other.goto("/");
  await expect(scoreOn(other, theirs)).toBeVisible();
  await expect(scoreOn(other, own)).toHaveCount(0);
  await other.goto(`/scores/${own}`);
  await expect(other.getByRole("heading", { name: strings.notFound.title })).toBeVisible();
  await goTo(page, pages.shared);
  await expect(scoreOn(page, theirs)).toBeVisible();
  expect((await listed(page)).scores.map(({ id, folderId }) => ({ id, folderId }))).toEqual(expect.arrayContaining([{ id: theirs, folderId: null }]));

  await goTo(page, pages.trash);
  await chooseFor(page, "舊歌", actions.restore);
  await expect(said(page, text.done.restored("舊歌"))).toBeVisible();
  await expect(page.getByText(text.empty.trash)).toBeVisible();
  await goTo(page, pages.mine);
  await openFolder(page, "舊歌");
  await expect(scoreOn(page, own)).toBeVisible();
  await expect(scoreOn(page, theirs)).toBeVisible();
  await other.goto("/");
  await expect(scoreOn(other, own)).toBeVisible();

  // For good: not when the dialog is cancelled.
  await trashFolder();
  await goTo(page, pages.trash);
  await chooseFor(page, "舊歌", actions.deleteForGood);
  const asked = page.getByRole("alertdialog", { name: text.deleteForGood.title });
  await expect(asked).toContainText(text.deleteForGood.folder("舊歌"));
  await asked.getByRole("button", { name: text.cancel, exact: true }).click();
  await expect(asked).toBeHidden();
  await expect(inTrash).toHaveCount(1);
  await chooseFor(page, "舊歌", actions.deleteForGood);
  await asked.getByRole("button", { name: text.deleteForGood.confirm, exact: true }).click();
  await expect(page.getByText(text.empty.trash)).toBeVisible();
  await page.reload();
  await expect(page.getByText(text.empty.trash)).toBeVisible();
  const left = await listed(page);
  expect(left.folders).toEqual([]);
  expect(left.scores.map(({ id }) => id).sort()).toEqual([theirs, loose].sort());

  // The rest of the trash at once.
  await goTo(page, pages.mine);
  await chooseFor(page, looseTitle, actions.trash);
  await page.getByRole("alertdialog", { name: actions.trash }).getByRole("button", { name: text.trash.confirm }).click();
  await expect(page.getByText(text.empty.mine)).toBeVisible();
  await goTo(page, pages.trash);
  await expect(scoreOn(page, loose)).toBeVisible();
  await page.getByRole("button", { name: text.emptyTrash }).click();
  await page.getByRole("alertdialog", { name: text.emptyTrash }).getByRole("button", { name: text.deleteForGood.confirm, exact: true }).click();
  await expect(page.getByText(text.empty.trash)).toBeVisible();
  await expect(page.getByRole("button", { name: text.emptyTrash })).toHaveCount(0);
  expect((await listed(page)).scores.map(({ id }) => id)).toEqual([theirs]);
  expect(errors).toEqual([]);
  expect(otherErrors).toEqual([]);
});

test("the search of the bar finds scores and folders by name, whatever the case and the folder they are in, and its address finds them again", async ({ page }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const me = account("lib-find", "找譜的人");
  const autumn = seedScore({ title: `Autumn Leaves ${run}`, owner: me.username });
  const winter = seedScore({ title: `Winter ${run}`, owner: me.username });
  await logInFromStart(page, me);
  await makeNew(page, text.newFolder);
  const dialog = page.getByRole("dialog", { name: text.newFolder, exact: true });
  await dialog.getByLabel(text.folderName).fill("AUTUMN 演出");
  await dialog.getByRole("button", { name: text.create, exact: true }).click();
  await expect(folderOn(page, "AUTUMN 演出")).toBeVisible();
  await moveInto(page, `Autumn Leaves ${run}`, "AUTUMN 演出");

  await page.getByRole("searchbox", { name: text.search }).fill("  autumn ");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/search?q=autumn");
  await expect(page.locator("[data-found]")).toHaveText(text.found("autumn", 2));
  await expect(scoreOn(page, autumn)).toBeVisible();
  await expect(folderOn(page, "AUTUMN 演出")).toBeVisible();
  await expect(scoreOn(page, winter)).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("searchbox", { name: text.search })).toHaveValue("autumn");
  await expect(page.locator("[data-found]")).toHaveText(text.found("autumn", 2));
  await page.getByRole("searchbox", { name: text.search }).fill("沒有這首");
  await page.getByRole("button", { name: text.submitSearch, exact: true }).click();
  await expect(page.getByText(text.empty.search("沒有這首"))).toBeVisible();
  await expect(page.locator("[data-score], [data-folder]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a score's page, its versions and its settings have the same search, which leaves the score and is none of its keys", async ({ page }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const me = account("lib-find", "從樂譜搜尋的人");
  const id = seedScore({ title: `Spring ${run}`, owner: me.username });
  const other = seedScore({ title: `Summer ${run}`, owner: me.username });
  await logInFromStart(page, me);
  const field = page.getByRole("searchbox", { name: text.search });
  const atHome = (await field.boundingBox())!;
  await page.goto(`/scores/${id}`);
  await drawn(page);
  // Where it is on the first page, too.
  expect(await field.boundingBox()).toEqual(atHome);
  await expect(page.getByRole("navigation", { name: strings.header.pages })).toHaveCount(0);

  // "n" starts the input of notes, a number is a fret and Space plays, but not here.
  const before = await scoreOf(page);
  await field.click();
  await page.keyboard.type("n 5 summer");
  await expect(field).toHaveValue("n 5 summer");
  await expect(page.locator("main")).toHaveAttribute("data-input-mode", "normal");
  expect(await scoreOf(page)).toEqual(before);

  await field.fill(`summer ${run}`);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=summer/);
  await expect(scoreOn(page, other)).toBeVisible();
  await expect(scoreOn(page, id)).toHaveCount(0);
  await expect(field).toHaveValue(`summer ${run}`);
  // The field that was typed in went with the score.
  await expect(page.getByRole("heading", { level: 1, name: pages.search })).toBeFocused();

  for (const path of ["versions", "settings"]) {
    await page.goto(`/scores/${id}/${path}`);
    await expect(field, path).toBeVisible();
  }
  await accountMenu(page).click();
  await page.getByRole("menuitem", { name: strings.home.phrases }).click();
  await expect(page).toHaveURL("/phrases");
  expect(errors).toEqual([]);
});

test("a search begun while the score is still opening keeps the keyboard: none of it goes into the score", async ({ page }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const me = account("lib-early", "急著搜尋的人");
  const id = seedScore({ title: `Early ${run}`, owner: me.username });
  await logInFromStart(page, me);
  let open = () => {};
  const held = new Promise<void>((resolve) => (open = resolve));
  await page.route("**/collab-ticket", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/scores/${id}`);
  const field = page.getByRole("searchbox", { name: text.search });
  await field.click();
  await page.keyboard.type("n 5");
  open();
  await drawn(page);
  await expect(page.locator('[data-sync="synced"]')).toBeVisible();
  await expect(field).toBeFocused();
  const before = await scoreOf(page);
  await page.keyboard.type(" 7");
  await expect(field).toHaveValue("n 5 7");
  expect(await scoreOf(page)).toEqual(before);
  await expect(page.locator("main")).toHaveAttribute("data-input-mode", "normal");
  expect(errors).toEqual([]);
});

test("on a phone the bar of a score is one line: the way home, the search and the account, within the screen", async ({ browser }) => {
  const { run, account } = accountsFor(test.info());
  const me = account("lib-bar", "名字非常非常非常長的一位團員而且還沒有結束");
  const id = seedScore({ title: `手機 ${run}`, owner: me.username });
  const page = await loggedIn(browser, me, PHONE);
  const errors = pageErrors(page);
  await page.goto(`/scores/${id}`);
  await drawn(page);
  const bar = (await page.getByRole("banner").first().boundingBox())!;
  const main = (await page.locator("main").boundingBox())!;
  expect(main.y).toBe(bar.height);
  expect(main.y + main.height).toBeLessThanOrEqual(812);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const field = page.getByRole("searchbox", { name: text.search });
  // Room to type in, and in a size that does not zoom the page.
  expect((await field.boundingBox())!.width).toBeGreaterThan(100);
  expect(await field.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
  // With the text half as large again there is still room, and nothing past the edge.
  await page.evaluate(() => (document.documentElement.style.fontSize = "24px"));
  expect((await field.boundingBox())!.width).toBeGreaterThan(60);
  const arrow = (await accountMenu(page).locator("svg").boundingBox())!;
  expect(arrow.x + arrow.width).toBeLessThanOrEqual(375);
  expect(arrow.x).toBeGreaterThan((await field.boundingBox())!.x + (await field.boundingBox())!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  await page.getByRole("link", { name: strings.home.title, exact: true }).click();
  await expect(page).toHaveURL("/");
  expect(errors).toEqual([]);
});

test("another account that logs in in the same tab sees nothing of the one before, not even while its own lists are awaited", async ({ page }) => {
  const errors = pageErrors(page);
  const { run, account } = accountsFor(test.info());
  const before = account("lib-before", "先登入的人");
  const after = account("lib-after", "後登入的人");
  const title = `先來的 ${run}`;
  const id = seedScore({ title, owner: before.username });
  await logInFromStart(page, before);
  await goTo(page, pages.mine);
  await makeFolder(page, "先來的資料夾");
  await goTo(page, strings.home.title);
  await expect(scoreOn(page, id)).toBeVisible();
  await expect(folderOn(page, "先來的資料夾")).toBeVisible();

  await accountMenu(page).click();
  await page.getByRole("menuitem", { name: strings.header.logout }).click();
  await expect(page).toHaveURL("/login");
  // The answer to the next account's list is kept back until the page has been looked at without it.
  let answer = () => {};
  const looked = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/scores", async (route) => {
    await looked;
    await route.continue();
  });
  await logIn(page, after.username, after.password);
  await expect(page).toHaveURL("/");
  await expect(accountMenu(page)).toHaveText(after.displayName);
  await expect(page.getByText(strings.loading)).toBeVisible();
  await expect(page.locator("[data-score], [data-folder]")).toHaveCount(0);
  answer();
  await expect(page.getByText(strings.home.empty)).toBeVisible();
  for (const name of [pages.recent, pages.mine, pages.shared, pages.trash]) {
    await goTo(page, name);
    await expect(page.getByText(strings.loading)).toBeHidden();
    await expect(page.locator("[data-score], [data-folder]")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("on a phone the pages are in a drawer, which closes on Escape, beside it and on a page chosen; menus are sheets, and nothing is wider than the screen", async ({ browser }) => {
  const { run, account } = accountsFor(test.info());
  const me = account("lib-phone", "用手機的人");
  const title = `手機上名字很長很長很長很長很長的一份樂譜 ${run}`;
  const id = seedScore({ title, owner: me.username });
  const page = await loggedIn(browser, me, PHONE, { thumbnails: true });
  const errors = pageErrors(page);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  await expect(scoreOn(page, id).locator('[data-preview="drawn"]')).toBeVisible({ timeout: 30_000 });
  expect(await wide()).toBe(375);
  // The sidebar has no room: its pages are not there until asked for.
  await expect(page.getByRole("navigation", { name: text.nav })).toHaveCount(0);

  const open = page.getByRole("button", { name: text.openNav });
  const drawer = page.getByRole("dialog", { name: text.nav });
  await open.click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  const box = (await drawer.boundingBox())!;
  await page.touchscreen.tap((box.x + box.width + 375) / 2, 400);
  await expect(drawer).toBeHidden();
  await open.click();
  await drawer.getByRole("link", { name: pages.mine, exact: true }).click();
  await expect(page).toHaveURL("/my-scores");
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: pages.mine })).toBeVisible();

  await makeFolder(page, "手機的資料夾");
  await expect(await openMenuOf(page, title)).toHaveText([actions.open, actions.rename, actions.move, actions.settings, actions.trash]);
  await page.getByRole("menuitem", { name: actions.move, exact: true }).click();
  const move = page.getByRole("dialog", { name: text.move.title(title) });
  await move.getByRole("button", { name: "手機的資料夾", exact: true }).click();
  await move.getByRole("button", { name: text.move.to("手機的資料夾") }).click();
  await expect(move).toBeHidden();
  await openFolder(page, "手機的資料夾");
  await expect(scoreOn(page, id)).toBeVisible();
  // The list has the name only, what the columns say under it.
  await page.locator("label").filter({ has: page.getByRole("radio", { name: text.views.list }) }).click();
  await expect(page.getByRole("columnheader")).toHaveText([text.columns.name, text.columns.actions]);
  await expect(scoreOn(page, id)).toContainText(title);
  expect(await wide()).toBe(375);
  expect(errors).toEqual([]);
});
