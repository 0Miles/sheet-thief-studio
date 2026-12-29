// The delay of the sound, measured by tapping (docs/spec/playback.md, section 10). The member is
// played by the page: they see the lamp, hear each click so long after the audio system had it, and
// tap a little late to both.
import { expect, type Page, test } from "./test";

import { strings } from "../src/strings";
import { ADMIN, EDITOR } from "./environment";
import { loggedIn, openToPlay, pageErrors, recordBarsShown, seedScore, untilShown } from "./pages";

const text = strings.score.calibration;
const HEARD_AFTER = 300;

function seed(): string {
  return seedScore({ title: "校正測試", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }] });
}

/** Tap to the lamp, or to the clicks, for as long as the page is open. */
async function tapAlong(page: Page): Promise<void> {
  await page.addInitScript((heardAfter) => {
    const TAPS_AFTER = 40;
    const BEAT = 1000;
    Object.defineProperty(AudioContext.prototype, "outputLatency", { get: () => 0.05 });
    const tap = () => document.querySelector("[data-pad]")?.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));
    new MutationObserver((changes) => {
      for (const { target } of changes) if ((target as Element).hasAttribute("data-lit") && document.querySelector('[data-step="flash"]')) setTimeout(tap, TAPS_AFTER);
    }).observe(document, { subtree: true, attributeFilter: ["data-lit"] });
    // The clicks are the only buffer a page plays in a loop.
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when = 0) {
      play.call(this, when);
      if (!this.loop || document.querySelector('[data-step="click"]') === null) return;
      let beat = 0;
      const listen = setInterval(() => {
        if (document.querySelector('[data-step="click"]') === null) return clearInterval(listen);
        if (this.context.currentTime * 1000 < when * 1000 + beat * BEAT) return;
        beat++;
        setTimeout(tap, heardAfter + TAPS_AFTER);
      }, 2);
    };
  }, HEARD_AFTER);
}

async function openCalibration(page: Page) {
  await page.locator("[data-toggle-mixer]").click();
  await page.locator("[data-calibrate]").click();
  const dialog = page.getByRole("dialog", { name: text.title });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("tapped to the flashes, then to the clicks: the delay is found, kept, and playback is drawn as much later", async ({ browser }) => {
  test.slow();
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await tapAlong(page);
  await openToPlay(page, id);
  const dialog = await openCalibration(page);
  const pad = dialog.locator("[data-pad]");
  await expect(pad).toBeFocused();
  await page.keyboard.press("Space");
  await expect(dialog.locator('[data-step="click"]')).toBeVisible({ timeout: 30_000 });
  await expect(pad).toHaveText(text.start);
  await expect(pad).toBeFocused();
  await page.keyboard.press("Enter");
  const slider = dialog.getByLabel(text.delay);
  await expect(slider).toBeFocused({ timeout: 30_000 });
  const found = Number(await slider.inputValue());
  expect(Math.abs(found - HEARD_AFTER)).toBeLessThanOrEqual(40);

  // Set by hand, and kept with what the browser told.
  await page.keyboard.press("ArrowRight");
  await dialog.locator("[data-save]").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("[data-calibrate]")).toBeFocused();
  await openToPlay(page, id);
  await page.locator("[data-toggle-mixer]").click();
  await expect(page.getByLabel(text.apply(found + 5))).toBeChecked();

  await recordBarsShown(page);
  await page.evaluate(() => {
    const seen: { player?: number; shown?: number } = {};
    (window as unknown as { seen: typeof seen }).seen = seen;
    setInterval(() => {
      if (window.__studioTest!.tick!()! >= 3840) seen.player ??= performance.now();
      if (document.querySelector("[data-playing-bar]")?.getAttribute("data-bar") === "2") seen.shown ??= performance.now();
    }, 5);
  });
  await page.getByRole("button", { name: strings.score.player.play }).click();
  await untilShown(page, 2);
  await page.waitForFunction(() => (window as unknown as { seen: { shown?: number } }).seen.shown !== undefined);
  const { player, shown } = await page.evaluate(() => (window as unknown as { seen: { player: number; shown: number } }).seen);
  // Both are looked for every 5 ms, and later when the page is busy; the browser alone tells of 50 ms.
  expect(shown - player).toBeGreaterThan(found - 150);
  expect(shown - player).toBeLessThan(found + 500);
  expect(errors).toEqual([]);
});

test("set with the slider alone; opened while the score plays, it pauses; closed, nothing is kept", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openToPlay(page, id);
  await page.getByRole("button", { name: strings.score.player.play }).click();
  await expect(page.locator('[data-player="playing"]')).toBeVisible();
  const dialog = await openCalibration(page);
  await expect(page.locator('[data-player="paused"]')).toBeAttached();
  await dialog.getByRole("button", { name: text.bySlider }).click();
  const slider = dialog.getByLabel(text.delay);
  await expect(slider).toBeFocused();
  // The lamp goes with the clicks, until stopped.
  // Looked for in every frame: it is lit for 120 ms at a time.
  await page.waitForFunction(() => document.querySelector("[data-lit]") !== null);
  await slider.fill("200");
  await dialog.getByRole("button", { name: text.stop, exact: true }).click();
  await expect(dialog.getByRole("button", { name: text.play })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator("[data-apply-calibration]")).toHaveCount(0);

  await page.locator("[data-calibrate]").click();
  await dialog.getByRole("button", { name: text.bySlider }).click();
  await slider.fill("200");
  await dialog.locator("[data-save]").click();
  await expect(page.getByLabel(text.apply(200))).toBeChecked();
  await page.getByLabel(text.apply(200)).uncheck();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("studio.calibration")!) as object)).toMatchObject({ delay: 200, on: false });

  // Back in the browser's history to the versions page, which is shown over the score: the dialog goes.
  await page.goto(`/scores/${id}/versions`);
  await page.locator(`a[href="/scores/${id}"]`).first().click();
  await expect(page.locator("[data-toggle-mixer]")).toBeVisible();
  await openCalibration(page);
  await page.goBack();
  await expect(page).toHaveURL(/versions$/);
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});
