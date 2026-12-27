// The drum pads under the score (docs/spec/views.md, 3.1 and 3.2; docs/spec/keymap.md, 4.2): there
// once input mode starts on drums, each pad writes its piece as its key does, with Shift or the
// switch into the beat just written; `O` closes them, and that is remembered. Keys and mouse are
// real ones; the page is read through `window.__studioTest` and the DOM only.
import { DRUM_PIECES, type DrumPieceName } from "@studio/score-model";

import { ADMIN } from "./environment";
import { allFull, cursorOf, drawn, loggedIn, openScore, pageErrors, press, scoreOf, seedScore, synced, written } from "./pages";
import { expect, type Page, test } from "./test";

const pads = (page: Page) => page.locator("[data-drum-pads]");
const pad = (page: Page, piece: DrumPieceName) => pads(page).locator(`[data-piece="${piece}"]`);
/** The first bar of the drums, a voice of it: the kick is written in the second, the rest in the first (docs/spec/commands.md, 5.1). */
const beats = async (page: Page, voice = "0:0") => written(await scoreOf(page), 1, 0, voice);

test("a beat typed with keys and pads: the pads come with input mode, write their pieces, and leave the keyboard on the score", async ({ browser }) => {
  const id = seedScore({ title: "鼓墊", owner: ADMIN.username, bars: 4, parts: [{ name: "鼓 1", kind: "percussion" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const scroller = page.locator("[data-scroller]");
  await expect(page.locator("[data-toggle-drum-pads]")).toHaveCount(0);
  await press(page, "Alt+ArrowDown");
  await expect(page.locator("[data-toggle-drum-pads]")).toBeVisible();
  await expect(pads(page)).toHaveCount(0);
  await press(page, "n", "4");
  await expect(pads(page)).toBeVisible();
  await expect(pads(page).locator("[data-piece]")).toHaveCount(Object.keys(DRUM_PIECES).length);
  await expect(scroller).toBeFocused();

  // Kick and hi-hat by key, snare by its pad, a cowbell, which has no key, into its beat with Shift.
  await press(page, "a", "Shift+C", "c");
  await pad(page, "snare").click();
  await expect(scroller).toBeFocused();
  await pad(page, "cowbell").click({ modifiers: ["Shift"] });
  expect(await beats(page)).toEqual(["1/8 8 p42", "1/4 8 p38+p56"]);
  expect(await beats(page, "0:1")).toEqual(["0 8 p36+p42"]);
  // The switch, for a mouse alone: every pad adds then.
  const toBeat = pads(page).locator("[data-to-beat]");
  await toBeat.check();
  await pad(page, "tomFloor").click();
  await toBeat.uncheck();
  expect((await beats(page))[1]).toBe("1/4 8 p38+p43+p56");
  // The focus is on the switch: a pad gives the keyboard back to the score.
  await pad(page, "china").click();
  await press(page, "Shift+X", "0", "h");
  expect(await beats(page)).toEqual(["1/8 8 p42", "1/4 8 p38+p43+p56", "3/8 8 p52", "1/2 8 rest", "5/8 8 p43"]);
  const score = await scoreOf(page);
  expect(score.parts[1]!.content[score.bars[0]!.id]!["0:0"]![2]!.notes).toEqual({ p52: { ghost: true } });
  await allFull(page);
  await press(page, "Control+z");
  expect(await beats(page)).toHaveLength(4);
  await synced(page);
  expect(errors).toEqual([]);
});

test("the pads by the keyboard alone: one stop of Tab, the arrows go from pad to pad, Enter writes and the keyboard stays on the pad", async ({ browser }) => {
  const id = seedScore({ title: "鍵盤按鼓墊", owner: ADMIN.username, bars: 4, parts: [{ name: "鼓 1", kind: "percussion" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "Alt+ArrowDown", "n");
  await pads(page).locator("[data-to-beat]").focus();
  // Past the button that closes them.
  await press(page, "Tab", "Tab");
  await expect(pad(page, "kick")).toBeFocused();
  await press(page, "Enter", "ArrowRight", "Enter");
  await expect(pad(page, "snare")).toBeFocused();
  await press(page, "Shift+Enter", "End", "Space");
  const last = pads(page).locator("[data-piece]:focus");
  await expect(last).toHaveCount(1);
  const id18 = DRUM_PIECES[(await last.getAttribute("data-piece")) as DrumPieceName].id;
  // Space on a pad is the pad's own: nothing plays.
  await expect(page.locator('[data-player="playing"]')).toHaveCount(0);
  expect(await beats(page, "0:1")).toEqual(["0 4 p36"]);
  expect(await beats(page)).toEqual(["1/4 4 p38", `1/2 4 p${id18}`]);
  expect(errors).toEqual([]);
});

test("O closes the pads and opens them again; closed, they stay so in input mode, after a reload too", async ({ browser }) => {
  const id = seedScore({ title: "記住鼓墊", owner: ADMIN.username, bars: 4, parts: [{ name: "鼓 1", kind: "percussion" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "Alt+ArrowDown", "a");
  await expect(pads(page)).toBeVisible();
  await press(page, "o");
  await expect(pads(page)).toHaveCount(0);
  await expect(page.locator("[data-scroller]")).toBeFocused();
  // Nothing was written by it.
  expect([await beats(page), await beats(page, "0:1")]).toEqual([[], ["0 4 p36"]]);
  await synced(page);
  await page.reload();
  await drawn(page);
  await press(page, "Alt+ArrowDown", "n");
  await expect(page.locator('main[data-input-mode="input"]')).toBeVisible();
  await expect(pads(page)).toHaveCount(0);
  await press(page, "o");
  await expect(pads(page)).toBeVisible();
  // On the guitar there are none; back on the drums they are open as they were.
  await press(page, "Escape", "Control+Home", "Alt+ArrowUp");
  expect((await cursorOf(page))!.partId).toBe((await scoreOf(page)).parts[0]!.id);
  await expect(pads(page)).toHaveCount(0);
  await press(page, "Alt+ArrowDown");
  await expect(pads(page)).toBeVisible();
  expect(errors).toEqual([]);
});
