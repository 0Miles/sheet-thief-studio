// Typing on drums in the edit view (#44; docs/spec/keymap.md, 4.2): a piece's key writes it and goes
// on, with Shift it joins the beat just written, Delete takes every piece off the cursor's line. Every key goes through the real keyboard;
// the page is read through `window.__studioTest` and the DOM only.
import { DRUM_PIECES, type ScoreJSON } from "@studio/score-model";

import { expect, test } from "./test";
import { ADMIN, EDITOR } from "./environment";
import { beatsIn, cursorOf, drawn, loggedIn, openScore, pageErrors, scoreOf, seedScore, synced, written } from "./pages";

/** A score whose second part is drums; the cursor starts on the guitar, Alt+↓ takes it to the drums. */
function seed(): string {
  return seedScore({ title: "鼓的打譜", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }], bars: 4, parts: [{ name: "鼓 1", kind: "percussion" }] });
}

test("on drums, A, Shift+C, B, Shift+C make two beats, kick and hi-hat, then snare and hi-hat; after reloading the score holds them", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);
  const start = await scoreOf(page);
  await page.keyboard.press("Alt+ArrowDown");
  expect(await cursorOf(page)).toMatchObject({ partId: start.parts[1]!.id, barId: start.bars[0]!.id, at: "0" });

  for (const key of ["a", "Shift+C", "b", "Shift+C"]) await page.keyboard.press(key);
  // The kick, a foot's, is of the second voice (docs/spec/commands.md, 5.1), and Shift adds to it there.
  const drums = (score: ScoreJSON) => Object.fromEntries(["0:0", "0:1"].map((voice) => [voice, written(score, 1, 0, voice)]));
  const typed = { "0:0": ["1/4 4 p38+p42"], "0:1": ["0 4 p36+p42"] };
  expect(drums(await scoreOf(page))).toEqual(typed);
  // Past the two quarters, on the hi-hat's line, where the cursor is drawn.
  expect(await cursorOf(page)).toMatchObject({ at: "1/2", line: DRUM_PIECES.hiHatClosed.line });
  await drawn(page);
  await expect(page.locator("[data-cursor]")).toBeVisible();
  await synced(page);

  await page.reload();
  await drawn(page);
  expect(drums(await scoreOf(page))).toEqual(typed);
  expect(errors).toEqual([]);
});

test("on drums, Delete with the cursor on the hi-hat's line takes off every piece drawn there and keeps the snare", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);
  await page.keyboard.press("Alt+ArrowDown");

  // Snare, closed and open hi-hat: the two hi-hats share a line.
  for (const key of ["b", "Shift+C", "Shift+D"]) await page.keyboard.press(key);
  const drums = async () => beatsIn(await scoreOf(page), 1, 0).map((beat) => beat.notes);
  expect(await drums()).toEqual([{ p38: {}, p42: {}, p46: {} }]);
  expect(await cursorOf(page)).toMatchObject({ line: DRUM_PIECES.hiHatOpen.line });

  await page.keyboard.press("Delete");
  expect(await drums()).toEqual([{ p38: {} }]);
  await synced(page);
  await page.reload();
  await drawn(page);
  expect(await drums()).toEqual([{ p38: {} }]);
  expect(errors).toEqual([]);
});

test("on drums, Ctrl+Alt+2 then A writes the kick in the second voice, drawn as its own voice; Ctrl+Alt+1 goes back to the first (#45)", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);
  await page.keyboard.press("Alt+ArrowDown");
  for (const key of ["c", "c", "Home"]) await page.keyboard.press(key);

  await page.keyboard.press("Control+Alt+Digit2");
  expect(await cursorOf(page)).toMatchObject({ voice: "0:1", at: "0" });
  await page.keyboard.press("a");
  /** The pieces of each beat of a voice of the drums' first bar. */
  const voice = async (key: string) => beatsIn(await scoreOf(page), 1, 0, key).map((beat) => beat.notes);
  expect(await voice("0:1")).toEqual([{ p36: {} }]);
  expect(await voice("0:0")).toEqual([{ p42: {} }, { p42: {} }]);
  expect(await cursorOf(page)).toMatchObject({ voice: "0:1", at: "1/4", line: DRUM_PIECES.kick.line });
  await drawn(page);
  await expect(page.locator("[data-cursor]")).toBeVisible();

  await page.keyboard.press("Control+Alt+Digit1");
  expect(await cursorOf(page)).toMatchObject({ voice: "0:0", at: "1/4" });
  await synced(page);
  await page.reload();
  await drawn(page);
  expect(await voice("0:1")).toEqual([{ p36: {} }]);
  expect(errors).toEqual([]);
});
