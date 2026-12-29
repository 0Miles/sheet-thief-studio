// Playing a score in the edit views (#31; docs/spec/playback.md, section 4, and docs/spec/views.md,
// section 2): from the cursor's bar, clicks that only move the cursor, and playback kept on
// screen until the member presses a key. Every key and click goes through the real keyboard and
// mouse; the page is read through the DOM and `window.__studioTest`. How it sounds is for a
// person to judge (#41): here the positions and the states are checked.
import { expect, test } from "./test";

import { overlaps } from "../src/overlay";
import { strings } from "../src/strings";
import { ADMIN, EDITOR, VIEWER } from "./environment";
import { barsShown, cursorOf, loggedIn, oneAfterAnother, openScore, openToPlay, pageErrors, recordBarsShown, scoreOf, seedScore, soundReady, startInput, untilShown } from "./pages";

const text = strings.score.player;

function seed(bars?: number): string {
  return seedScore({
    title: "播放測試",
    owner: ADMIN.username,
    members: [
      { username: EDITOR.username, role: "editor" },
      { username: VIEWER.username, role: "viewer" },
    ],
    bars,
  });
}


test("with the cursor in bar 5, playing starts at bar 5 and goes on; stop ends it", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openToPlay(page, id);
  const start = await scoreOf(page);
  for (let bar = 1; bar < 5; bar++) await page.keyboard.press("ArrowRight");
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[4]!.id });
  await expect(page.locator("[data-playing-bar]")).toHaveCount(0);

  await recordBarsShown(page);
  await page.getByRole("button", { name: text.play }).click();
  await expect(page.locator('[data-player="playing"]')).toBeVisible();
  await untilShown(page, 6);
  expect(await barsShown(page)).toEqual([5, 6]);
  // Playing moves no cursor.
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[4]!.id });

  await page.getByRole("button", { name: text.stop }).click();
  await expect(page.locator('[data-player="paused"]')).toBeVisible();
  await expect(page.locator("[data-playing-bar]")).toHaveCount(0);
  await expect(page.locator("[data-playhead]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a click on the score while it plays moves the cursor there, and playback goes on where it was; so does a change", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openToPlay(page, id);
  const start = await scoreOf(page);
  // Where bar 6 is drawn, to click on it later: the cursor shows it.
  for (let bar = 1; bar < 6; bar++) await page.keyboard.press("ArrowRight");
  const sixth = (await page.locator("[data-cursor]").boundingBox())!;
  for (let bar = 1; bar < 6; bar++) await page.keyboard.press("ArrowLeft");
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[0]!.id });

  await recordBarsShown(page);
  const scoreTop = (await page.locator("[data-scroller]").boundingBox())!.y;
  // Space plays, as the toolbar's button does.
  await page.keyboard.press("Space");
  await untilShown(page, 2);
  // Where playback is, said in the toolbar, never moves the score: the click lands where bar 6 was seen.
  expect((await page.locator("[data-scroller]").boundingBox())!.y).toBe(scoreTop);
  await page.mouse.click(sixth.x + sixth.width / 2, sixth.y + sixth.height / 2);
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[5]!.id, line: 1 });
  await untilShown(page, 3);

  // A fret typed in bar 6 while it plays: the sound is made again once typing stops, and
  // playback goes on from where it was, without going back.
  await page.keyboard.press("5");
  await expect.poll(async () => (await scoreOf(page)).parts[0]!.content[start.bars[5]!.id]?.["0:0"]?.[0]?.notes.s1?.fret).toBe(5);
  await untilShown(page, 4);
  const shown = await barsShown(page);
  expect(shown[0]).toBe(1);
  expect(oneAfterAnother(shown), shown.join(", ")).toBe(true);
  await expect(page.locator('[data-player="playing"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test("a Viewer plays from the cursor too", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, VIEWER);
  const errors = pageErrors(page);
  await openToPlay(page, id);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await recordBarsShown(page);
  await page.keyboard.press("Space");
  await untilShown(page, 4);
  expect(await barsShown(page)).toEqual([3, 4]);
  await page.keyboard.press("Space");
  await expect(page.locator('[data-player="paused"]')).toBeVisible();
  // Paused, playback stays where it was.
  await expect(page.locator("[data-playing-bar]")).toHaveAttribute("data-bar", "4");
  expect(errors).toEqual([]);
});

test("at the start of every bar, playback is drawn over the beat the cursor is on in that bar, clear of the reserved areas", async ({ browser }) => {
  const id = seed(12);
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openToPlay(page, id);
  const scroller = page.locator("[data-scroller]");
  const playhead = page.locator("[data-playhead]");
  const reserved = await Promise.all((await page.locator("[data-reserved]").all()).map((area) => area.boundingBox()));
  expect(reserved).not.toHaveLength(0);

  for (let bar = 1; bar <= 12; bar++) {
    if (bar > 1) await page.keyboard.press("ArrowRight");
    // Every bar is empty: its one beat, the rest that fills it, lasts the whole bar, so that
    // playback paused right after it starts is still on the bar's first beat.
    await page.keyboard.press("Space");
    await expect(page.locator('[data-player="playing"]')).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.locator('[data-player="paused"]')).toBeVisible();
    await expect(page.locator("[data-playing-bar]")).toHaveAttribute("data-bar", String(bar));
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);

    // The cursor is on the rest of the empty bar, drawn in the middle of it, on the top string;
    // playback is drawn over that beat, the bar's only one, the whole height of the system, but
    // for what it would cover of a reserved area: from the top of the system down to that area's
    // bottom is cut away (src/overlay.ts).
    const cursor = (await page.locator("[data-cursor]").boundingBox())!;
    const played = (await playhead.boundingBox())!;
    expect(played.x, `bar ${bar}`).toBeLessThan(cursor.x);
    expect(played.x + played.width, `bar ${bar}`).toBeGreaterThan(cursor.x + cursor.width);
    const cutAt = reserved.find((area) => Math.abs(played.y - (area!.y + area!.height)) < 0.01);
    expect(played.y <= cursor.y || cutAt !== undefined, `bar ${bar}: ${played.y} is below the cursor's ${cursor.y}`).toBe(true);
    expect(played.y + played.height, `bar ${bar}`).toBeGreaterThanOrEqual(cursor.y + cursor.height);
    for (const area of reserved) expect(overlaps(played, area!), `bar ${bar}`).toBe(false);
  }
  expect(errors).toEqual([]);
});

test("playback that goes off screen is followed; after an arrow key or a scroll it no longer is, until play is pressed again", async ({ browser }) => {
  const id = seed(24);
  // Low enough that the second system of the score is not all on screen with the page at its top,
  // and high enough that the first one is.
  const page = await loggedIn(browser, ADMIN, { viewport: { width: 1280, height: 400 } });
  const errors = pageErrors(page);
  await openToPlay(page, id);
  const scroller = page.locator("[data-scroller]");
  const playhead = page.locator("[data-playhead]");
  const scrollTop = () => scroller.evaluate((element) => element.scrollTop);
  const view = (await scroller.boundingBox())!;
  /** Playback is drawn all in sight. */
  async function inSight(): Promise<boolean> {
    const box = (await playhead.boundingBox())!;
    return box.y >= view.y && box.y + box.height <= view.y + view.height;
  }

  // The last bar of the first system: the cursor goes on to the next one, a line lower, and back.
  // Told by its lower edge: under the engine's mark its upper one is cut.
  const contentBottom = async () => {
    const box = (await page.locator("[data-cursor]").boundingBox())!;
    return box.y + box.height - view.y + (await scrollTop());
  };
  const firstBottom = await contentBottom();
  let last = 1;
  while (true) {
    await page.keyboard.press("ArrowRight");
    if (Math.abs((await contentBottom()) - firstBottom) > 1) break;
    last += 1;
  }
  await page.keyboard.press("ArrowLeft");
  /** Back to the top of the page, with the wheel (it stops following, but nothing plays yet). */
  async function toTop(): Promise<void> {
    await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
    await page.mouse.wheel(0, -2000);
    await expect.poll(scrollTop).toBe(0);
  }
  await toTop();
  await recordBarsShown(page);

  // Played from the end of the first system into the second: the page scrolls with it.
  await page.keyboard.press("Space");
  await untilShown(page, last + 1);
  await expect.poll(scrollTop).toBeGreaterThan(0);
  await expect.poll(inSight).toBe(true);
  await page.getByRole("button", { name: text.stop }).click();
  await toTop();

  // An arrow key while it plays (the cursor is on a rest, where ↑ has no note to change: it does
  // not move, so the page has no cursor to show): from then on the page stays where it is.
  const cursor = await cursorOf(page);
  await page.keyboard.press("Space");
  await expect(page.locator('[data-player="playing"]')).toBeVisible();
  await page.keyboard.press("ArrowUp");
  expect(await cursorOf(page)).toEqual(cursor);
  // A whole bar into the second system, which is not all in sight.
  await untilShown(page, last + 2);
  expect(await inSight()).toBe(false);
  expect(await scrollTop()).toBe(0);

  // Play pressed again (pause, then play: it goes on from where it was): followed again.
  await page.keyboard.press("Space");
  await expect(page.locator('[data-player="paused"]')).toBeVisible();
  await page.keyboard.press("Space");
  await expect.poll(scrollTop).toBeGreaterThan(0);
  await expect.poll(inSight).toBe(true);
  expect(oneAfterAnother((await barsShown(page)).slice(2)), (await barsShown(page)).join(", ")).toBe(true);

  // Scrolled by the member while it plays, here a little by setting the position, as a scroll
  // bar does (no wheel, no key): from then on the page stays where they put it.
  await page.getByRole("button", { name: text.stop }).click();
  await toTop();
  await recordBarsShown(page);
  await page.keyboard.press("Space");
  await expect(page.locator('[data-player="playing"]')).toBeVisible();
  await scroller.evaluate((element) => {
    element.scrollTop += 10;
  });
  const scrolled = await scrollTop();
  expect(scrolled).toBeGreaterThan(0);
  await untilShown(page, last + 2);
  expect(await barsShown(page)).toEqual([last, last + 1, last + 2]);
  expect(await inSight()).toBe(false);
  expect(await scrollTop()).toBe(scrolled);
  expect(errors).toEqual([]);
});

test("further into a bar of several beats, playback is drawn on the beat played", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openToPlay(page, id);
  // Two half notes in the first bar, Shift+6 the length.
  await startInput(page);
  await page.keyboard.press("Shift+Digit6");
  await page.keyboard.press("3");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("5");
  const start = await scoreOf(page);
  expect(start.parts[0]!.content[start.bars[0]!.id]!["0:0"]!.map((beat) => beat.value)).toEqual([2, 2]);
  /** The middle of the cursor on the beat it is on, in x. */
  const middle = async () => {
    const box = (await page.locator("[data-cursor]").boundingBox())!;
    return box.x + box.width / 2;
  };
  const second = await middle();
  await page.keyboard.press("ArrowLeft");
  const first = await middle();

  // Every place playback is drawn at, in order, each once.
  await page.evaluate(() => {
    const drawn: { x: number; width: number }[] = [];
    (window as unknown as { playheads: typeof drawn }).playheads = drawn;
    new MutationObserver(() => {
      const box = document.querySelector("[data-playhead]")?.getBoundingClientRect();
      if (box && drawn.at(-1)?.x !== box.x) drawn.push({ x: box.x, width: box.width });
    }).observe(document.querySelector("[data-scroller]")!, { subtree: true, childList: true, attributes: true });
  });
  await recordBarsShown(page);
  await page.keyboard.press("Space");
  await untilShown(page, 2);
  const [onFirst, onSecond] = await page.evaluate(() => (window as unknown as { playheads: { x: number; width: number }[] }).playheads);
  const holds = (box: { x: number; width: number } | undefined, x: number) => box !== undefined && box.x <= x && x <= box.x + box.width;
  expect(holds(onFirst, first) && !holds(onFirst, second)).toBe(true);
  expect(holds(onSecond, second) && !holds(onSecond, first)).toBe(true);
  expect(errors).toEqual([]);
});

test("a sound font that could not be had: the toolbar says so, asks again once back online, and plays once it is had on retry", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  // The download is cut short, as when the network goes while it comes (#132).
  const soundFont = "**/soundfont/sonivox.sf3";
  let cut = 0;
  await page.route(soundFont, (route) => {
    cut += 1;
    return route.abort("internetdisconnected");
  });
  await openScore(page, id);
  const failed = page.locator('[data-player="failed"]');
  await expect(failed).toContainText(text.failed);
  // The play button asks for it again instead; stop has nothing to stop.
  await expect(page.getByRole("button", { name: text.play })).toHaveCount(0);
  await expect(page.getByRole("button", { name: text.retry })).toBeEnabled();
  await expect(page.getByRole("button", { name: text.stop })).toBeDisabled();
  // Said failed, the toolbar is as wide as when paused: the score is where it will be then.
  await expect(page.locator('[data-sync="synced"]')).toBeVisible();
  const scoreTop = (await page.locator("[data-scroller]").boundingBox())!.y;
  expect(cut).toBe(1);

  // Back online, the page asks for it again by itself; still cut short, it says so again.
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect.poll(() => cut).toBe(2);
  await expect(failed).toBeVisible();

  // To be had now: on retry, it is in, and the score plays.
  await page.unroute(soundFont);
  await page.getByRole("button", { name: text.retry }).click();
  await soundReady(page);
  // Back in step with the server, as when the score was first measured (no offline banner).
  await expect(page.locator("[data-offline]")).toHaveCount(0);
  await expect(page.locator('[data-sync="synced"]')).toBeVisible();
  expect((await page.locator("[data-scroller]").boundingBox())!.y).toBe(scoreTop);
  await page.getByRole("button", { name: text.play }).click();
  await expect(page.locator('[data-player="playing"]')).toBeVisible();
  // What the browser, alphaTab and the engine log of each download cut short, and nothing else:
  // alphaTab tells the API of the failure as an error (with no message), which it logs.
  const ofDownloads = /sonivox\.sf3|ERR_INTERNET_DISCONNECTED|\[AlphaSynth\] Loading failed|\[score-render\]/;
  const apiErrors = errors.filter((error) => error.startsWith("[AlphaTab][API] An unexpected error occurred Error: "));
  expect(apiErrors).toHaveLength(cut);
  expect(errors.filter((error) => !ofDownloads.test(error) && !apiErrors.includes(error))).toEqual([]);
});

test("where the browser says the sound takes 0.8 s to come out, the bar shown is as much behind the player; paused, it is the player's", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  // The machine that runs the tests may have no output at all: a slow one, as over Bluetooth.
  await page.addInitScript(() => Object.defineProperty(AudioContext.prototype, "outputLatency", { get: () => 0.8 }));
  await openToPlay(page, id);
  await recordBarsShown(page);
  await page.evaluate(() => {
    const BAR = 3840;
    const seen: { player?: number; shown?: number } = {};
    (window as unknown as { seen: typeof seen }).seen = seen;
    setInterval(() => {
      if (window.__studioTest!.tick!()! >= BAR) seen.player ??= performance.now();
      if (document.querySelector("[data-playing-bar]")?.getAttribute("data-bar") === "2") seen.shown ??= performance.now();
    }, 5);
  });
  await page.getByRole("button", { name: text.play }).click();
  await untilShown(page, 2);
  const { player, shown } = await page.evaluate(() => (window as unknown as { seen: { player: number; shown: number } }).seen);
  // Later than that when the page is busy, never sooner.
  expect(shown - player).toBeGreaterThan(750);
  expect(shown - player).toBeLessThan(1300);

  // Paused as the player is in the next bar, not yet heard: it goes on from there, and is shown there.
  await expect.poll(() => page.evaluate(() => window.__studioTest!.tick!()), { intervals: [20] }).toBeGreaterThan(2 * 3840 + 100);
  await page.getByRole("button", { name: text.pause }).click();
  await expect(page.locator('[data-player="paused"]')).toBeVisible();
  await expect(page.locator("[data-playing-bar]")).toHaveAttribute("data-bar", "3");
  expect(errors).toEqual([]);
});
