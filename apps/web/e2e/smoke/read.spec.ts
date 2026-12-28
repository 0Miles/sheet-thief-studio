// The Read view smoke test of WebKit (#38; docs/spec/testing.md, section 3): a guest, with no
// cookie, opens a read-only link, sees the score drawn, and the player gets to paused (section 5,
// check 2). Only the `webkit` project runs it. Playwright's WebKit for Windows has no Web Audio:
// there the player says it cannot play instead, with no error either (#129). Everywhere else, CI's
// Linux included, it must get to paused.
import { ADMIN } from "../environment";
import { boxOnWords, drawn, loggedIn, middleOf, pageErrors, PHONE, playerSettled, readOnlyLink, seedMarks, seedScore, wordsDrawn } from "../pages";
import { expect, test } from "../test";

test("a guest opens a read-only link: the score is drawn and the player is paused, or says it cannot play without Web Audio", async ({ browser, browserName }) => {
  const id = seedScore({ title: "瀏覽器看譜測試", owner: ADMIN.username });
  const owner = await loggedIn(browser, ADMIN);
  const token = await readOnlyLink(owner, id);

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  const errors = pageErrors(guest);
  await guest.goto(`/s/${token}`);
  await drawn(guest);
  await expect(guest.locator("main")).toHaveAttribute("data-view", "read");
  expect(await playerSettled(guest)).toBe(browserName === "webkit" && process.platform === "win32" ? "unavailable" : "paused");
  expect(await guestContext.cookies()).toEqual([]);
  expect(errors).toEqual([]);
});

test("a guest on a phone taps a mark: a box is round it and its name is shown, both gone with a tap elsewhere", async ({ browser, browserName }) => {
  const owner = await loggedIn(browser, ADMIN);
  const token = await readOnlyLink(owner, seedMarks("瀏覽器點記號"));
  // Firefox has no emulation of a phone.
  const guest = await (await browser.newContext(browserName === "firefox" ? { viewport: { width: 375, height: 812 } } : PHONE)).newPage();
  const errors = pageErrors(guest);
  await guest.goto(`/s/${token}`);
  await drawn(guest);
  const tap = ({ x, y }: { x: number; y: number }) => (browserName === "firefox" ? guest.mouse.click(x, y) : guest.touchscreen.tap(x, y));
  const name = guest.locator("[data-mark-name]");
  await expect(async () => {
    await tap(middleOf((await wordsDrawn(guest, "Am").boundingBox())!));
    await expect(name).toHaveText("拍點文字", { timeout: 1_000 });
  }).toPass();
  await boxOnWords(guest, "Am");
  const { x, y } = (await guest.locator("[data-ready]").boundingBox())!;
  await tap({ x: x + 3, y: y + 3 });
  await expect(name).toHaveCount(0);
  expect(errors).toEqual([]);
});
