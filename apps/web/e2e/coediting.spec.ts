// Two members, each logged in in a browser of their own, typing in the same bar of one score at
// the same time, in the edit view (docs/ROADMAP.md, question S4; docs/spec/commands.md, section 2).
// Every key goes through the real keyboard; the pages are read through `window.__studioTest`.
import { expect, type Page, test } from "./test";
import type { BeatJSON, ScoreJSON } from "@studio/score-model";

import { strings } from "../src/strings";
import { ADMIN, EDITOR } from "./environment";
import { allFull, beatsIn, cursorBox, cursorOf, loggedIn, middleOf, openScore, pageErrors, press, scoreOf, seedScore, startInput, synced, typeBeats, written } from "./pages";

/** The fourth bar of a new score: empty. */
const BAR = 3;

/** The beats that have a note on a string: where each is in the bar, and its fret. */
function run(beats: BeatJSON[], string: string): [at: string, fret: number][] {
  return beats.flatMap((beat): [string, number][] => {
    const fret = beat.notes[string]?.fret;
    return fret === undefined ? [] : [[beat.at, fret]];
  });
}

/** Wait until every page has sent its changes and all hold the same score; returns that score. */
async function settled(pages: Page[]): Promise<ScoreJSON> {
  await expect
    .poll(
      async () => {
        const synced = await Promise.all(pages.map((page) => page.locator('[data-sync="synced"]').count()));
        const scores = await Promise.all(pages.map((page) => page.evaluate(() => JSON.stringify(window.__studioTest!.scoreJson()))));
        return synced.every((count) => count === 1) && scores.every((score) => score === scores[0]);
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  return scoreOf(pages[0]!);
}

/** From where the edit view starts (the first string of the first bar), go to the empty fourth bar, on a string, in input mode. */
async function goToBar(page: Page, string: number): Promise<void> {
  for (let bar = 0; bar < BAR; bar++) await page.keyboard.press("ArrowRight");
  await startInput(page);
  for (let line = 1; line < string; line++) await page.keyboard.press("ArrowDown");
  const score = await scoreOf(page);
  expect(await cursorOf(page)).toMatchObject({ barId: score.bars[BAR]!.id, at: "0", line: string });
}

test("two members typing in the two halves of one bar at the same time keep every beat where it was typed, and undo only their own", async ({ browser }) => {
  const id = seedScore({ title: "共編測試", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }] });
  const anna = await loggedIn(browser, ADMIN);
  const ben = await loggedIn(browser, EDITOR);
  const errors = [pageErrors(anna), pageErrors(ben)];
  for (const page of [anna, ben]) await openScore(page, id);
  const start = await settled([anna, ben]);
  expect(start.parts).toHaveLength(1);
  expect(beatsIn(start, 0, BAR)).toHaveLength(0);

  await goToBar(anna, 6);
  await goToBar(ben, 1);
  // Ben from the middle of the bar on: past a half rest, Shift+6 and `;`, which Anna types over.
  await ben.keyboard.press("Shift+Digit6");
  await ben.keyboard.press(";");
  expect(await cursorOf(ben)).toMatchObject({ at: "1/2" });
  await synced(ben);
  await settled([anna, ben]);
  const annaRun: [string, number][] = [["0", 1], ["1/16", 2], ["1/8", 3], ["3/16", 4], ["1/4", 5], ["5/16", 6]];
  const benRun: [string, number][] = [["1/2", 7], ["9/16", 8], ["5/8", 9], ["11/16", 7], ["3/4", 8], ["13/16", 9]];
  const frets = (beats: [string, number][]) => beats.map(([, fret]) => fret);
  await Promise.all([typeBeats(anna, frets(annaRun)), typeBeats(ben, frets(benRun))]);

  const typed = beatsIn(await settled([anna, ben]), 0, BAR);
  expect(typed).toHaveLength(annaRun.length + benRun.length);
  expect(run(typed, "s6")).toEqual(annaRun);
  expect(run(typed, "s1")).toEqual(benRun);

  // Anna takes back her last beat (the beat and its fret are one step): Ben's beats are untouched.
  await anna.keyboard.press("Control+z");
  const afterAnna = beatsIn(await settled([anna, ben]), 0, BAR);
  expect(run(afterAnna, "s6")).toEqual(annaRun.slice(0, -1));
  expect(run(afterAnna, "s1")).toEqual(benRun);
  expect(afterAnna).toHaveLength(typed.length - 1);

  // And Ben his: Anna's remaining beats are untouched.
  await ben.keyboard.press("Control+z");
  const afterBen = beatsIn(await settled([anna, ben]), 0, BAR);
  expect(run(afterBen, "s6")).toEqual(annaRun.slice(0, -1));
  expect(run(afterBen, "s1")).toEqual(benRun.slice(0, -1));
  expect(afterBen).toHaveLength(typed.length - 2);

  // Redo brings Anna's beat back without disturbing Ben's.
  await anna.keyboard.press("Control+y");
  const redone = beatsIn(await settled([anna, ben]), 0, BAR);
  expect(run(redone, "s6")).toEqual(annaRun);
  expect(run(redone, "s1")).toEqual(benRun.slice(0, -1));

  expect(errors.flat()).toEqual([]);
});

test("a bar appended stays when that is undone once the other member wrote in it, and the page says why", async ({ browser }) => {
  const id = seedScore({ title: "留下的小節", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }] });
  const anna = await loggedIn(browser, ADMIN);
  const ben = await loggedIn(browser, EDITOR);
  const errors = [pageErrors(anna), pageErrors(ben)];
  for (const page of [anna, ben]) await openScore(page, id);
  const start = await settled([anna, ben]);

  await press(anna, "Control+b");
  const added = await settled([anna, ben]);
  expect(added.bars).toHaveLength(start.bars.length + 1);
  await press(ben, "Control+End", "7");
  const written = await settled([anna, ben]);
  expect(run(beatsIn(written, 0, start.bars.length), "s1")).toEqual([["0", 7]]);

  await press(anna, "Control+z");
  await expect(anna.locator(".score__notice")).toContainText(strings.score.hints.othersWrote);
  expect(await settled([anna, ben])).toEqual(written);
  // One that Ben wrote nothing in goes.
  await press(anna, "Control+b", "Control+z");
  expect((await settled([anna, ben])).bars).toHaveLength(written.bars.length);
  expect(errors.flat()).toEqual([]);
});

test("two members who each put a note in the same empty bar at the same time, on different beats, both keep it where it is, and the bar is full", async ({ browser }) => {
  const id = seedScore({ title: "同一個空小節", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }], bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }] });
  const anna = await loggedIn(browser, ADMIN);
  const ben = await loggedIn(browser, EDITOR);
  const errors = [pageErrors(anna), pageErrors(ben)];
  const pages = [anna, ben];
  for (const page of pages) await openScore(page, id);
  await settled(pages);

  /** Where a quarter goes in the empty bar the cursor is in, in input mode: at its start, and on its third beat. */
  async function places(page: Page) {
    await press(page, "n", "5");
    const at = await cursorBox(page);
    await page.keyboard.press("Escape");
    // The bar's rest is drawn in the middle of it, just before the third beat.
    const rest = await cursorBox(page);
    await page.keyboard.press("n");
    return { first: middleOf(at), third: { x: middleOf(rest).x + 8, y: middleOf(rest).y } };
  }

  for (const page of pages) await press(page, "Alt+ArrowDown");
  // Each with a connection: the two clicks at once.
  const [annas, bens] = [await places(anna), await places(ben)];
  await Promise.all([anna.mouse.click(annas.first.x, annas.first.y), ben.mouse.click(bens.third.x, bens.third.y)]);
  expect(written(await settled(pages), 1, 0)).toEqual(["0 4 n71", "1/2 4 n71"]);
  for (const page of pages) await allFull(page);

  // And neither knowing of the other's: both offline as they write, on the bar after it.
  for (const page of pages) await press(page, "Escape", "Control+Home", "Control+ArrowRight", "Control+ArrowRight");
  for (const page of pages) await page.context().setOffline(true);
  // Its banner is over the score, which moves down.
  for (const page of pages) await expect(page.locator("[data-offline]")).toBeVisible();
  const [here, there] = [await places(anna), await places(ben)];
  await anna.mouse.click(here.first.x, here.first.y);
  await anna.keyboard.press("c");
  await ben.mouse.click(there.third.x, there.third.y);
  await ben.keyboard.press("d");
  expect(written(await scoreOf(anna), 1, 2)).toEqual(["0 4 n71", "1/4 4 n72"]);
  expect(written(await scoreOf(ben), 1, 2)).toEqual(["1/2 4 n71", "3/4 4 n74"]);
  for (const page of pages) await page.context().setOffline(false);
  expect(written(await settled(pages), 1, 2)).toEqual(["0 4 n71", "1/4 4 n72", "1/2 4 n71", "3/4 4 n74"]);
  for (const page of pages) await allFull(page);

  // Each takes back their own last note only.
  await ben.keyboard.press("Control+z");
  expect(written(await settled(pages), 1, 2)).toEqual(["0 4 n71", "1/4 4 n72", "1/2 4 n71"]);
  await anna.keyboard.press("Control+z");
  expect(written(await settled(pages), 1, 2)).toEqual(["0 4 n71", "1/2 4 n71"]);
  // Going offline refuses requests, which the browser logs: only errors of the page itself count.
  expect(errors.flat().filter((error) => !/ERR_INTERNET_DISCONNECTED|WebSocket/.test(error))).toEqual([]);
});
