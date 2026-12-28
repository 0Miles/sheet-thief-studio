// Having to change a temporary password before anything else, and one's own account page
// (docs/spec/accounts.md, section 1; docs/spec/routes.md, section 1).
import { randomBytes } from "node:crypto";

import { expect, test } from "./test";

import { strings } from "../src/strings";
import { accountMenu, logIn, pageErrors, seedAccount } from "./pages";

const text = strings.account;
const CHOSEN = "e2e password of her own";

test("an account with a temporary password is held on /account/password until it has chosen its own, then renames itself on /account", async ({ page }) => {
  // As an admin makes an account, with a temporary password. The test changes it, so it makes
  // an account of its own every time it runs: again, retried, or in another browser.
  const NEWCOMER = { username: `e2e-new-${randomBytes(6).toString("hex")}`, displayName: "新來的帳號", password: "e2e temporary password", isAdmin: false, mustChangePassword: true };
  seedAccount(NEWCOMER);
  const errors = pageErrors(page);
  await page.goto("/login");
  await logIn(page, NEWCOMER.username, NEWCOMER.password);
  await expect(page).toHaveURL("/account/password");
  await expect(page.getByRole("heading", { name: text.forced.title })).toBeVisible();

  // No other page opens meanwhile.
  await page.goto("/account");
  await expect(page).toHaveURL(/\/account\/password/);
  await page.goto("/");
  await expect(page).toHaveURL("/account/password");

  // Two different passwords are not sent.
  await page.getByLabel(text.password.new, { exact: true }).fill(CHOSEN);
  await page.getByLabel(text.password.again).fill(`${CHOSEN}?`);
  await page.getByRole("button", { name: text.forced.submit }).click();
  await expect(page.getByRole("alert")).toHaveText(text.password.mismatch);
  await expect(page).toHaveURL("/account/password");

  await page.getByLabel(text.password.again).fill(CHOSEN);
  await page.getByRole("button", { name: text.forced.submit }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: strings.home.title })).toBeVisible();

  // Nothing left to change: the gate itself now leads to /account.
  await page.goto("/account/password");
  await expect(page).toHaveURL("/account");

  await page.goto("/");
  await accountMenu(page).click();
  await page.getByRole("menuitem", { name: strings.header.account }).click();
  await expect(page).toHaveURL("/account");
  await page.getByLabel(text.displayName.label).fill("  自己取的名稱  ");
  await page.getByRole("button", { name: text.displayName.save }).click();
  await expect(page.getByRole("status")).toHaveText(text.displayName.saved);
  await page.reload();
  await expect(page.getByLabel(text.displayName.label)).toHaveValue("自己取的名稱");
  await expect(accountMenu(page)).toHaveText("自己取的名稱");

  // The password she chose is the one that logs in now; logging out everywhere leaves this page too.
  await page.getByRole("button", { name: text.logoutAll.submit }).click();
  await expect(page).toHaveURL("/login");
  await logIn(page, NEWCOMER.username, CHOSEN);
  await expect(page).toHaveURL("/");
  expect(errors).toEqual([]);
});
