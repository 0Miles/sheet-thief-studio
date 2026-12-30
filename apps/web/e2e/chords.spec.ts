// Chord symbols and their diagrams (docs/spec/commands.md, 5.5; docs/spec/keymap.md, 6.3;
// docs/spec/views.md, 3.2): the box K, a button or a double click opens at a beat, the dialog of the
// diagram, and what moves a chord a semitone or shows its diagram. Keys and mouse are real ones; the
// page is read through `window.__studioTest` and the DOM only.
import type { BeatJSON } from "@studio/score-model";

import { strings } from "../src/strings";
import { ADMIN } from "./environment";
import { beatsIn, type Box, boxOnWords, cursorOf, drawn, loggedIn, markSelected, middleOf, openScore, pageErrors, PHONE, press, scoreOf, seedScore, synced, wordsDrawn } from "./pages";
import { expect, type Page, test } from "./test";

const text = strings.chordDialog;
const box = (page: Page) => page.locator("[data-chord-entry]");
const dialog = (page: Page) => page.getByRole("dialog", { name: text.title });
const scroller = (page: Page) => page.locator("[data-scroller]");
/** The buttons of the toolbar; the tiles of the palette go by the same names. */
const tool = (page: Page, id: string) => page.locator(`[data-note-toolbar] [data-roving="${id}"]`);
const tile = (page: Page, id: string) => page.locator(`[data-palette-section="texts"] [data-tile="${id}"]`);
/** A place on the neck of the dialog, as a chord book counts strings: the first is the highest. Fret 0 is over the nut. */
const fret = (page: Page, string: number, at: number) => dialog(page).locator(`[data-fret="${string - 1}:${at}"]`);

/** The chord symbols of the beats of the guitar's first bars. */
async function chordsOf(page: Page, bar = 0): Promise<BeatJSON["chord"][]> {
  return beatsIn(await scoreOf(page), 0, bar).map((beat) => beat.chord);
}
const namesOf = async (page: Page, bar = 0) => (await chordsOf(page, bar)).map((chord) => chord?.name);
/** As chord books write a shape, from the lowest string: "x32010". */
async function shapeOf(page: Page, beat = 0): Promise<string | undefined> {
  return (await chordsOf(page))[beat]?.diagram?.frets.map((held) => (held < 0 ? "x" : held)).reverse().join("");
}

/** A page on a new score of a guitar, a voice and drums, four quarters on the guitar, in normal mode, the cursor on the first. */
async function onGuitar(page: Page, title: string): Promise<string> {
  const id = seedScore({ title, owner: ADMIN.username, bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }, { name: "鼓", kind: "percussion" }] });
  await openScore(page, id);
  await press(page, "3", "ArrowRight", "5", "ArrowRight", "7", "ArrowRight", "8", "Escape", "Home");
  expect(beatsIn(await scoreOf(page), 0, 0).map(({ at }) => at)).toEqual(["0", "1/4", "1/2", "3/4"]);
  expect(await cursorOf(page)).toMatchObject({ at: "0" });
  return id;
}

/**
 * The diagram drawn with a chord: under its name six strings side by side, in the middle under it,
 * and no number over them (alphaTab's own drawing puts the name over the grid, and numbers there).
 */
async function diagramDrawn(page: Page, name: string): Promise<void> {
  await expect(async () => {
    const words = (await wordsDrawn(page, name).boundingBox())!;
    const { strings: lines, numbers } = await page.evaluate(({ x, y, width, height }: Box) => {
      const middle = x + width / 2;
      const near = (rect: DOMRect) => rect.x > middle - 30 && rect.right < middle + 30 && rect.y > y - 20 && rect.y < y + height + 60;
      const inScore = <Kind extends Element>(kind: string) => [...document.querySelectorAll<Kind>(`[data-ready] ${kind}`)].map((element) => ({ element, rect: element.getBoundingClientRect() })).filter(({ rect }) => near(rect));
      return {
        // Taller than the stem of a note is wide, upright and thin.
        strings: inScore("rect").filter(({ rect }) => rect.width < 3 && rect.height > 30).map(({ rect }) => ({ x: rect.x, y: rect.y })),
        numbers: inScore("text").filter(({ element }) => /^\d+$/.test(element.textContent ?? "")).map(({ element }) => element.textContent),
      };
    }, words);
    expect(lines, name).toHaveLength(6);
    for (const line of lines) expect(line.y, `a string of ${name} under its name`).toBeGreaterThan(words.y + words.height / 2);
    const across = lines.map(({ x }) => x).sort((a, b) => a - b);
    expect(Math.abs((across[0]! + across[5]!) / 2 - (words.x + words.width / 2)), `${name} over the middle of its grid`).toBeLessThan(3);
    expect(numbers, `numbers over the grid of ${name}`).toEqual([]);
  }).toPass({ timeout: 10_000 });
}

/** Double click on words of the drawing, as one opens them again. */
async function openWords(page: Page, words: string): Promise<void> {
  const { x, y } = middleOf((await wordsDrawn(page, words).boundingBox())!);
  await page.mouse.dblclick(x, y);
}

test("K opens the box of the chord: Space saves and goes on, Shift+Space back, Enter leaves, and each chord is drawn over its beat and undone by itself", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const id = await onGuitar(page, "和弦輸入框");
  await press(page, "k");
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue("");
  // Letters and digits are the box's, not the score's keys; the name is written as chords are spelled.
  await page.keyboard.type("am7");
  await press(page, "Space");
  await expect(box(page)).toHaveValue("");
  await expect.poll(async () => (await cursorOf(page))?.at).toBe("1/4");
  await page.keyboard.type("F#m7b5");
  await press(page, "Space");
  // A beat may have none: Space over an empty box goes on and writes nothing.
  await press(page, "Space");
  await page.keyboard.type("Dm7/G");
  await press(page, "Shift+Space");
  await expect.poll(async () => (await cursorOf(page))?.at).toBe("1/2");
  await press(page, "Shift+Space");
  await expect(box(page)).toHaveValue("F#m7b5");
  await press(page, "Enter");
  await expect(box(page)).toHaveCount(0);
  await expect(scroller(page)).toBeFocused();
  expect(await namesOf(page)).toEqual(["Am7", "F#m7b5", undefined, "Dm7/G"]);
  expect(beatsIn(await scoreOf(page), 0, 0).map(({ notes }) => notes)).toEqual([{ s1: { fret: 3 } }, { s1: { fret: 5 } }, { s1: { fret: 7 } }, { s1: { fret: 8 } }]);

  // Each name is over the staff, at its beat, from the left to the right.
  const places = await Promise.all(["Am7", "F#m7b5", "Dm7/G"].map(async (name) => (await wordsDrawn(page, name).boundingBox())!));
  const lines = (await page.locator("[data-cursor]").boundingBox())!;
  for (const place of places) expect(place.y + place.height).toBeLessThan(lines.y + lines.height);
  expect(places.map(({ x }) => x)).toEqual(places.map(({ x }) => x).sort((a, b) => a - b));

  // Esc saves nothing; an emptied box takes the chord away.
  await press(page, "Home", "k");
  await expect(box(page)).toHaveValue("Am7");
  await page.keyboard.type("C");
  await press(page, "Escape");
  await expect(box(page)).toHaveCount(0);
  expect((await namesOf(page))[0]).toBe("Am7");
  await press(page, "k", "Backspace", "Enter");
  expect(await namesOf(page)).toEqual([undefined, "F#m7b5", undefined, "Dm7/G"]);

  // One step of undo for each: the one taken away, then those written.
  await press(page, "Control+z");
  expect(await namesOf(page)).toEqual(["Am7", "F#m7b5", undefined, "Dm7/G"]);
  await press(page, "Control+z");
  expect(await namesOf(page)).toEqual(["Am7", "F#m7b5", undefined, undefined]);
  await press(page, "Control+z", "Control+z");
  expect(await namesOf(page)).toEqual([undefined, undefined, undefined, undefined]);
  await press(page, "Control+Shift+z", "Control+Shift+z", "Control+Shift+z");
  expect(await namesOf(page)).toEqual(["Am7", "F#m7b5", undefined, "Dm7/G"]);

  await synced(page);
  await page.goto(`/scores/${id}`);
  await drawn(page);
  expect(await namesOf(page)).toEqual(["Am7", "F#m7b5", undefined, "Dm7/G"]);
  await expect(wordsDrawn(page, "Am7")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the button of the toolbar and the tile of the palette open the box with the mouse: it keeps the keyboard and takes what is typed", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "用滑鼠打和弦");
  await tool(page, "chord").click();
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("G7");
  await expect(box(page)).toHaveValue("G7");
  await press(page, "Enter");
  await expect(scroller(page)).toBeFocused();
  expect(await namesOf(page)).toEqual(["G7", undefined, undefined, undefined]);

  await page.locator("[data-toggle-palette]").click();
  await scroller(page).focus();
  await press(page, "ArrowRight");
  await tile(page, "chord").click();
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("Cmaj7");
  await press(page, "Enter");
  await expect(scroller(page)).toBeFocused();
  expect(await namesOf(page)).toEqual(["G7", "Cmaj7", undefined, undefined]);
  expect(await cursorOf(page)).toMatchObject({ at: "1/4" });
  expect(errors).toEqual([]);
});

test("a click on a drawn chord selects it, a double click opens it in the box, and Delete takes it away", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "點和弦");
  await press(page, "ArrowRight", "k");
  await page.keyboard.type("Bm7");
  await press(page, "Enter", "Home");
  await drawn(page);
  const { x, y } = middleOf((await wordsDrawn(page, "Bm7").boundingBox())!);
  await page.mouse.click(x, y);
  await expect.poll(async () => (await markSelected(page))?.kind).toBe("chord");
  await boxOnWords(page, "Bm7");

  await openWords(page, "Bm7");
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue("Bm7");
  await page.keyboard.type("Em9");
  await press(page, "Enter");
  expect(await namesOf(page)).toEqual([undefined, "Em9", undefined, undefined]);
  await expect(wordsDrawn(page, "Em9")).toBeVisible();

  const at = middleOf((await wordsDrawn(page, "Em9").boundingBox())!);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await markSelected(page))?.kind).toBe("chord");
  await press(page, "Delete");
  expect(await namesOf(page)).toEqual([undefined, undefined, undefined, undefined]);
  await expect(wordsDrawn(page, "Em9")).toHaveCount(0);
  expect(beatsIn(await scoreOf(page), 0, 0)[1]!.notes).toEqual({ s1: { fret: 5 } });
  expect(errors).toEqual([]);
});

test("in the dialog with the mouse: a shape suggested for the name, a fret pressed by hand, the diagram drawn, taken away again, then the whole chord", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "和弦指法圖");
  await page.locator("[data-toggle-palette]").click();
  await scroller(page).focus();
  await tile(page, "chordDialog").click();
  await expect(dialog(page)).toBeVisible();
  const name = dialog(page).locator("[name=chord]");
  await expect(name).toBeFocused();
  await expect(dialog(page).locator("[data-no-shapes]")).toHaveText(text.noName);
  // No chord is there yet, so there is none to take away.
  await expect(dialog(page).locator("[data-remove-chord]")).toHaveCount(0);

  // Not a chord anyone could hold: said, and it can be saved all the same.
  await page.keyboard.type("Intro");
  await expect(dialog(page).locator("[data-no-shapes]")).toHaveText(text.notUnderstood);
  await press(page, "Control+a");
  await page.keyboard.type("C");
  const shapes = dialog(page).locator("[data-shape]");
  await expect(shapes.first()).toHaveAttribute("aria-pressed", "true");
  await expect(fret(page, 2, 1)).toHaveAttribute("aria-pressed", "true");
  expect(await shapes.count()).toBeGreaterThan(1);
  await shapes.nth(1).click();
  await expect(shapes.nth(1)).toHaveAttribute("aria-pressed", "true");
  await shapes.first().click();

  // The third fret of the first string by hand: C with the G on top.
  await fret(page, 1, 3).click();
  await expect(fret(page, 1, 3)).toHaveAttribute("aria-pressed", "true");
  // A press beside the dialog, which would lose what was drawn, does not close it.
  await page.mouse.click(5, 5);
  await expect(dialog(page)).toBeVisible();
  await expect(fret(page, 1, 3)).toHaveAttribute("aria-pressed", "true");
  await dialog(page).getByRole("button", { name: text.save }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(scroller(page)).toBeFocused();
  expect(await namesOf(page)).toEqual(["C", undefined, undefined, undefined]);
  expect(await shapeOf(page)).toBe("x32013");
  await diagramDrawn(page, "C");

  // One step of undo.
  await press(page, "Control+z");
  expect(await namesOf(page)).toEqual([undefined, undefined, undefined, undefined]);
  await press(page, "Control+Shift+z");
  expect(await shapeOf(page)).toBe("x32013");

  // The diagram goes, the name stays.
  await tile(page, "chordDialog").click();
  await expect(name).toHaveValue("C");
  await expect(fret(page, 1, 3)).toHaveAttribute("aria-pressed", "true");
  await dialog(page).locator("[data-clear-diagram]").click();
  await expect(fret(page, 1, 3)).toHaveAttribute("aria-pressed", "false");
  await dialog(page).getByRole("button", { name: text.save }).click();
  await expect(dialog(page)).toBeHidden();
  expect((await chordsOf(page))[0]).toEqual({ name: "C" });

  // Cancelled, nothing is changed; then the chord goes. What is typed takes the place of the name there.
  await tile(page, "chordDialog").click();
  await expect(name).toBeFocused();
  await page.keyboard.type("F#m7b5");
  await expect(name).toHaveValue("F#m7b5");
  await dialog(page).getByRole("button", { name: text.cancel }).click();
  await expect(dialog(page)).toBeHidden();
  expect((await chordsOf(page))[0]).toEqual({ name: "C" });
  await tile(page, "chordDialog").click();
  await dialog(page).locator("[data-remove-chord]").click();
  await expect(dialog(page)).toBeHidden();
  await expect(scroller(page)).toBeFocused();
  expect(await namesOf(page)).toEqual([undefined, undefined, undefined, undefined]);
  expect(errors).toEqual([]);
});

test("the whole dialog by keyboard: the name, a shape with the arrows, a fret, the first fret, a barre, saved with Enter; the keyboard goes back to the button", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "鍵盤操作指法圖");
  const opener = page.locator("[data-properties] [data-open-chord-dialog]");
  await opener.focus();
  await press(page, "Enter");
  await expect(dialog(page).locator("[name=chord]")).toBeFocused();
  await page.keyboard.type("f");
  const shapes = dialog(page).locator("[data-shape]");
  await expect(shapes.first()).toHaveAttribute("aria-pressed", "true");
  await press(page, "Tab");
  await expect(shapes.first()).toBeFocused();
  await press(page, "ArrowRight");
  await expect(shapes.nth(1)).toBeFocused();
  await press(page, "Space");
  await expect(shapes.nth(1)).toHaveAttribute("aria-pressed", "true");
  await press(page, "ArrowLeft", "Enter");
  await expect(shapes.first()).toHaveAttribute("aria-pressed", "true");
  await expect(dialog(page)).toBeVisible();

  // The neck is one stop of Tab: the arrows go over its strings and frets.
  await press(page, "Tab");
  const place = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset["fret"]);
  expect(await place()).toBe("5:0");
  await press(page, "ArrowDown", "ArrowRight");
  expect(await place()).toBe("4:1");
  // F is 133211: its barre at the first fret; the fifth string now held there too.
  await press(page, "Space");
  await expect(fret(page, 5, 1)).toHaveAttribute("aria-pressed", "true");
  const firstFret = dialog(page).locator("[name=firstFret]");
  await press(page, "Tab");
  await expect(firstFret).toBeFocused();
  await expect(firstFret).toHaveValue("1");
  await press(page, "ArrowUp", "ArrowUp");
  await expect(firstFret).toHaveValue("3");
  await press(page, "Tab");
  const barre = dialog(page).locator("[data-barre-at]").first();
  await expect(barre).toBeFocused();
  const isOn = await barre.isChecked();
  await press(page, "Space");
  expect(await barre.isChecked()).toBe(!isOn);
  await press(page, "Space");
  await dialog(page).locator("[name=chord]").focus();
  await press(page, "Enter");
  await expect(dialog(page)).toBeHidden();
  await expect(opener).toBeFocused();
  expect((await chordsOf(page))[0]).toEqual({ name: "F", diagram: { frets: [3, 3, 4, 5, 3, 3], firstFret: 3, barres: [3] } });

  // Esc leaves it as it is.
  await press(page, "Enter");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.type("Zzz");
  await press(page, "Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(opener).toBeFocused();
  expect((await chordsOf(page))[0]).toMatchObject({ name: "F" });
  expect(errors).toEqual([]);
});

test("a semitone up and down from the palette, on the chord of one beat and on those of a selection, and the diagrams shown and taken off", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "和弦移調");
  await page.locator("[data-toggle-palette]").click();
  await scroller(page).focus();
  // Without a chord there is nothing to move.
  await expect(tile(page, "chordUp")).toHaveAttribute("aria-disabled", "true");
  await press(page, "k");
  await page.keyboard.type("Am7");
  await press(page, "Space");
  await page.keyboard.type("Bb/D");
  await press(page, "Space");
  await page.keyboard.type("N.C.");
  await press(page, "Enter", "Home");

  await tile(page, "chordUp").click();
  await expect(scroller(page)).toBeFocused();
  expect(await namesOf(page)).toEqual(["Bbm7", "Bb/D", "N.C.", undefined]);
  await tile(page, "chordDown").click();
  await tile(page, "chordDown").click();
  expect((await namesOf(page))[0]).toBe("Abm7");
  await press(page, "Control+z", "Control+z", "Control+z");
  expect((await namesOf(page))[0]).toBe("Am7");

  // The whole bar; a name that is no chord stays as it is.
  await press(page, "Shift+End");
  await tile(page, "chordUp").click();
  expect(await namesOf(page)).toEqual(["Bbm7", "B/D#", "N.C.", undefined]);
  await tile(page, "chordDown").click();
  expect(await namesOf(page)).toEqual(["Am7", "Bb/D", "N.C.", undefined]);

  const diagrams = tile(page, "chordDiagrams");
  await expect(diagrams).toHaveAttribute("aria-pressed", "false");
  await diagrams.click();
  await expect(diagrams).toHaveAttribute("aria-pressed", "true");
  expect(await shapeOf(page)).toBe("x02010");
  expect((await chordsOf(page))[1]!.diagram).toBeDefined();
  expect((await chordsOf(page))[2]).toEqual({ name: "N.C." });
  await diagramDrawn(page, "Am7");
  // Moved, a chord is held where its new name is.
  await tile(page, "chordUp").click();
  expect((await chordsOf(page))[0]!.diagram).not.toEqual((await chordsOf(page))[1]!.diagram);
  expect(await namesOf(page)).toEqual(["Bbm7", "B/D#", "N.C.", undefined]);
  await diagrams.click();
  await expect(diagrams).toHaveAttribute("aria-pressed", "false");
  expect((await chordsOf(page)).map((chord) => chord?.diagram)).toEqual([undefined, undefined, undefined, undefined]);
  expect(errors).toEqual([]);
});

test("over several beats the dialog is of the first chord among them, wherever the selection ends", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "選取幾拍的指法圖");
  await press(page, "ArrowRight", "k");
  await page.keyboard.type("Am7");
  await press(page, "Enter", "Home", "Shift+End");
  await page.locator("[data-toggle-palette]").click();
  await scroller(page).focus();
  await tile(page, "chordDialog").click();
  await expect(dialog(page).locator("[name=chord]")).toHaveValue("Am7");
  await page.keyboard.type("G");
  await press(page, "Enter");
  await expect(dialog(page)).toBeHidden();
  expect(await namesOf(page)).toEqual([undefined, "G", undefined, undefined]);
  expect(errors).toEqual([]);
});

/** All of it in sight: the browser works the ratio out in fractions of a pixel, and may stop just short of 1. */
const IN_SIGHT = 0.99;

test("pressed far down the page, the buttons of the toolbar open their box in sight, over the beat it is of", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const id = seedScore({ title: "捲開再打和弦", owner: ADMIN.username, bars: 60 });
  await openScore(page, id);
  await press(page, "5", "Escape", "Home");
  for (const [button, entry] of [["chord", "[data-chord-entry]"], ["lyrics", "[data-lyric-entry]"], ["text", "[data-text-entry]"]] as const) {
    await scroller(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(page.locator("[data-cursor]")).not.toBeInViewport();
    await tool(page, button).click();
    await expect(page.locator(entry)).toBeFocused();
    await expect(page.locator(entry), button).toBeInViewport({ ratio: IN_SIGHT });
    await expect(page.locator("[data-cursor]"), button).toBeInViewport({ ratio: IN_SIGHT });
    await press(page, "Escape");
  }
  expect(errors).toEqual([]);
});

test("the versions page over the score takes the dialogs of the words away, nothing saved; back on the score the lyrics typed are still there", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const id = await onGuitar(page, "版本頁蓋上對話框");
  await synced(page);
  await page.locator("[data-toggle-palette]").click();
  // The versions page is one step ahead in the history: a dialog has every link of the page under it.
  await page.locator("[data-versions-link]").click();
  await expect(page).toHaveURL(`/scores/${id}/versions`);
  await page.goBack();
  await expect(scroller(page)).toBeFocused();
  const lyrics = page.getByRole("dialog", { name: strings.lyricsDialog.title });
  for (const [tileId, opened, typed] of [["chordDialog", dialog(page), "Am7"], ["lyricsDialog", lyrics, "la la"]] as const) {
    await tile(page, tileId).click();
    await expect(opened).toBeVisible();
    await page.keyboard.type(typed);
    await page.goForward();
    await expect(page).toHaveURL(`/scores/${id}/versions`);
    await expect(opened).toBeHidden();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await page.goBack();
    await expect(scroller(page)).toBeFocused();
    await expect(opened).toBeHidden();
    expect(beatsIn(await scoreOf(page), 0, 0).map(({ chord, lyric }) => [chord, lyric])).toEqual(Array(4).fill([undefined, undefined]));
  }
  await tile(page, "lyricsDialog").click();
  await expect(lyrics.locator("textarea[name=lyrics]")).toHaveValue("la la");
  await press(page, "Escape");
  expect(errors).toEqual([]);
});

test("the bar another member deletes under an open box takes the chord typed with it, and the member is told", async ({ browser }) => {
  const mine = await loggedIn(browser, ADMIN);
  const errors = pageErrors(mine);
  const id = await onGuitar(mine, "拍點被刪掉");
  await synced(mine);
  const theirs = await loggedIn(browser, ADMIN);
  await openScore(theirs, id);
  await press(mine, "k");
  await mine.keyboard.type("Am7");
  await press(theirs, "Control+Delete");
  await expect.poll(async () => (await scoreOf(mine)).bars.length).toBe(3);
  await expect(box(mine)).toHaveValue("Am7");
  await press(mine, "Enter");
  await expect(box(mine)).toHaveCount(0);
  await expect(mine.getByText(strings.score.chordGone)).toBeVisible();
  expect(errors).toEqual([]);
});

/** All of it is in the window: a thumb or the mouse gets at it without the page scrolling sideways. */
async function inWindow(page: Page, what: ReturnType<Page["locator"]>, name: string): Promise<void> {
  await what.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await what.boundingBox())!;
  const { width: across, height: down } = page.viewportSize()!;
  expect(x >= 0 && y >= 0 && x + width <= across + 0.5 && y + height <= down + 0.5, `${name} at ${JSON.stringify({ x, y, width, height })}`).toBe(true);
}

test("in a window made as narrow as a phone the buttons are within it, and both dialogs can be worked", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onGuitar(page, "窄視窗的和弦");
  await page.locator("[data-toggle-panel]").click();
  // The view is told when the page is loaded: one made narrow after is still typed in (docs/spec/views.md, section 7).
  await page.setViewportSize({ width: 375, height: 812 });
  await drawn(page);
  for (const id of ["chord", "lyrics", "text"]) await inWindow(page, tool(page, id), id);
  await tool(page, "chord").click();
  await expect(box(page)).toBeFocused();
  await inWindow(page, box(page), "the box of the chord");
  await page.keyboard.type("C");
  await press(page, "Enter");
  expect((await namesOf(page))[0]).toBe("C");
  await tool(page, "lyrics").click();
  const lyric = page.locator("[data-lyric-entry]");
  await expect(lyric).toBeFocused();
  await inWindow(page, lyric, "the box of the lyrics");
  await press(page, "Escape");

  await page.locator("[data-toggle-palette]").click();
  await scroller(page).focus();
  for (const id of ["chord", "chordDialog", "chordDiagrams", "chordUp", "chordDown", "text", "lyrics", "lyricsDialog"]) await inWindow(page, tile(page, id), `the tile ${id}`);
  await tile(page, "chordDialog").click();
  await expect(dialog(page)).toBeVisible();
  for (const [string, at] of [[6, 0], [1, 0], [6, 5], [1, 5]] as const) await inWindow(page, fret(page, string, at), `string ${string}, fret ${at}`);
  await fret(page, 1, 3).click();
  const save = dialog(page).getByRole("button", { name: text.save });
  for (const button of [save, dialog(page).locator("[data-remove-chord]"), dialog(page).locator("[data-clear-diagram]")]) await inWindow(page, button, "a button of the dialog");
  expect(await dialog(page).evaluate((element) => element.scrollWidth <= element.clientWidth), "the dialog scrolls sideways").toBe(true);
  await save.click();
  await expect(dialog(page)).toBeHidden();
  expect(await shapeOf(page)).toBe("x32013");

  await tile(page, "lyricsDialog").click();
  const lyrics = page.getByRole("dialog", { name: strings.lyricsDialog.title });
  await page.keyboard.type("la la");
  const spread = lyrics.getByRole("button", { name: strings.lyricsDialog.spread });
  for (const button of [lyrics.locator("[data-lyrics-from-file]"), lyrics.locator("[data-lyrics-verse]"), spread]) await inWindow(page, button, "a control of the dialog");
  await spread.click();
  await expect(lyrics).toBeHidden();
  expect(beatsIn(await scoreOf(page), 0, 0).map(({ lyric }) => lyric)).toEqual(["la", "la", undefined, undefined]);
  expect(errors).toEqual([]);
});

test("on a phone, which is not typed on, the chords and the verses are drawn, a tap names them, and there is no button for them", async ({ browser }) => {
  const desk = await loggedIn(browser, ADMIN);
  const id = await onGuitar(desk, "手機看和弦");
  await press(desk, "k");
  await desk.keyboard.type("Am7");
  await press(desk, "Enter", "Shift+Enter");
  await desk.keyboard.type("la");
  await press(desk, "ArrowDown");
  await desk.keyboard.type("lu");
  await press(desk, "Enter");
  await tool(desk, "text").click();
  await press(desk, "Escape");
  await synced(desk);

  const phone = await loggedIn(browser, ADMIN, PHONE);
  const errors = pageErrors(phone);
  await openScore(phone, id);
  await expect(phone.locator("main")).toHaveAttribute("data-layout", "narrow");
  await expect(phone.locator("[data-note-toolbar], [data-palette], [data-properties]")).toHaveCount(0);
  for (const [words, name] of [["Am7", strings.actions.chord("Am7")], ["la", strings.score.lyrics("lyric")], ["lu", strings.score.lyrics("lyric2")]] as const) {
    const { x, y } = middleOf((await wordsDrawn(phone, words).boundingBox())!);
    await phone.touchscreen.tap(x, y);
    await expect(phone.locator("[data-mark-name]")).toHaveText(name);
  }
  expect(errors).toEqual([]);
});
