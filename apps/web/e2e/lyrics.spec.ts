// Lyrics mode (#50; docs/spec/keymap.md, 6.2; docs/spec/views.md, section 9): Shift+Enter on a
// voice opens a box below the beat; `-` and Space save a syllable and go on to the next sung beat,
// an empty box a melisma, and past the last sung beat lyrics mode ends. On a TAB as on a staff, ↓ and
// ↑ go from verse to verse, and a text of several syllables pasted in the box, or given to the dialog
// (docs/spec/commands.md, 5.5), goes on the notes from there on. Every key goes through the
// real keyboard; the page is read through `window.__studioTest` and the DOM only.
import type { LyricField } from "@studio/score-model";

import { expect, type Page, test } from "./test";

import { overlaps } from "../src/overlay";
import { strings } from "../src/strings";
import { ADMIN, EDITOR } from "./environment";
import { beatsIn, cursorOf, drawn, loggedIn, middleOf, openScore, pageErrors, press, scoreOf, seedScore, synced, wordsDrawn } from "./pages";

/** The syllable of each beat of the first bar of the voice (the second part), null for none. */
async function lyricsOf(page: Page, bar = 0): Promise<(string | null)[]> {
  return beatsIn(await scoreOf(page), 1, bar).map((beat) => beat.lyric ?? null);
}

test("on a voice, Shift+Enter, Hel and -, lo and Space, then Space in the empty box: the three beats sing Hel-, lo and a melisma, and the box stays on the last until Enter", async ({ browser }) => {
  const id = seedScore({ title: "歌詞模式", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }], bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }] });
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);
  const voice = (await scoreOf(page)).parts[1]!.id;
  await page.keyboard.press("Alt+ArrowDown");
  for (const key of ["c", "d", "e", "Home"]) await page.keyboard.press(key);
  const places = beatsIn(await scoreOf(page), 1, 0).map((beat) => beat.at);
  expect(places).toEqual(["0", "1/4", "1/2"]);
  expect(await cursorOf(page)).toMatchObject({ partId: voice, at: "0" });

  const entry = page.locator("[data-lyric-entry]");
  await page.keyboard.press("Shift+Enter");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");
  await page.keyboard.type("Hel");
  await page.keyboard.press("-");
  // The box goes on to the next beat, the cursor with it.
  await expect(entry).toHaveValue("");
  await expect.poll(async () => (await cursorOf(page))?.at).toBe(places[1]);
  await page.keyboard.type("lo");
  await page.keyboard.press("Space");
  await expect.poll(async () => (await cursorOf(page))?.at).toBe(places[2]);
  // An empty box on the last sung beat: a melisma. There is no beat to go on to, and the box stays,
  // or the letters typed next would be notes.
  await page.keyboard.press("Space");
  await expect.poll(() => lyricsOf(page)).toEqual(["Hel-", "lo", ""]);
  await expect(entry).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(entry).toHaveCount(0);
  await expect(page.locator("[data-scroller]")).toBeFocused();
  const expected = ["Hel-", "lo", ""];
  expect(await lyricsOf(page)).toEqual(expected);
  // What was typed in the box was not the score's: no note was entered, and the notes are as they were.
  expect(beatsIn(await scoreOf(page), 1, 0).map((beat) => beat.notes)).toEqual([{ n72: { spell: "C" } }, { n74: { spell: "D" } }, { n76: { spell: "E" } }]);
  await drawn(page);
  await synced(page);

  // Esc leaves without saving; the box opens with the beat's syllable.
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+Enter");
  await expect(entry).toHaveValue("Hel-");
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  await expect(entry).toHaveCount(0);
  expect(await lyricsOf(page)).toEqual(expected);

  await page.reload();
  await drawn(page);
  expect(await lyricsOf(page)).toEqual(expected);
  expect(errors).toEqual([]);
});

test("at the top of the page, the box of lyrics mode on the last bar of the first system opens below its beat and covers no reserved area", async ({ browser }) => {
  const id = seedScore({ title: "歌詞與標記", owner: ADMIN.username, bars: 12, parts: [{ name: "人聲 1", kind: "pitched" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const reserved = page.locator("[data-reserved]");
  await expect(reserved).not.toHaveCount(0);
  const scroller = page.locator("[data-scroller]");
  const entry = page.locator("[data-lyric-entry]");
  const barIds = (await scoreOf(page)).bars.map((bar) => bar.id);
  await page.keyboard.press("Alt+ArrowDown");

  // The last bar of the first system, under the mark: the last whose cursor is as high as the first bar's.
  const tops: number[] = [];
  for (let bar = 0; bar < barIds.length; bar++) {
    tops.push((await page.locator("[data-cursor]").boundingBox())!.y);
    if (bar < barIds.length - 1) await page.keyboard.press("Control+ArrowRight");
  }
  const lastOfFirstSystem = tops.lastIndexOf(tops[0]!);
  expect(lastOfFirstSystem).toBeLessThan(barIds.length - 1);
  for (let bar = barIds.length - 1; bar > lastOfFirstSystem; bar--) await page.keyboard.press("Control+ArrowLeft");
  expect(await cursorOf(page)).toMatchObject({ barId: barIds[lastOfFirstSystem] });
  await page.keyboard.press("g");
  await page.keyboard.press("Shift+Enter");
  await expect(entry).toBeVisible();
  await scroller.evaluate((element) => element.scrollTo(0, 0));
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);

  const box = (await entry.boundingBox())!;
  const areas = await Promise.all((await reserved.all()).map((area) => area.boundingBox()));
  expect(areas.length).toBeGreaterThan(0);
  for (const area of areas) expect(overlaps(box, area!)).toBe(false);
  // Next to the beat it is for: below its cursor.
  const cursor = (await page.locator("[data-cursor]").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(cursor.y + cursor.height);
  expect(box.x).toBeCloseTo(cursor.x, 0);
  await page.keyboard.type("la");
  await page.keyboard.press("Enter");
  await expect(entry).toHaveCount(0);
  expect(beatsIn(await scoreOf(page), 1, lastOfFirstSystem)[0]).toMatchObject({ lyric: "la", notes: { n67: { spell: "G" } } });
  expect(errors).toEqual([]);
});

/** The syllables of a verse on the guitar's first two bars, null for none. */
async function verseOf(page: Page, field: LyricField = "lyric"): Promise<(string | null)[]> {
  const score = await scoreOf(page);
  return [0, 1].flatMap((bar) => beatsIn(score, 0, bar).map((beat) => beat[field] ?? null));
}

/** A page on a new score of a guitar, six quarters over two bars, in normal mode, the cursor on the first. */
async function onTab(page: Page, title: string): Promise<string> {
  const id = seedScore({ title, owner: ADMIN.username, bars: 4 });
  await openScore(page, id);
  await press(page, "3", "ArrowRight", "5", "ArrowRight", "7", "ArrowRight", "8", "ArrowRight", "5", "ArrowRight", "3", "Escape", "Control+Home");
  expect(await verseOf(page)).toEqual([null, null, null, null, null, null]);
  expect(await cursorOf(page)).toMatchObject({ at: "0" });
  return id;
}

const entryOf = (page: Page) => page.locator("[data-lyric-entry]");
const lyricsDialog = (page: Page) => page.getByRole("dialog", { name: strings.lyricsDialog.title });
const lyricsTool = (page: Page) => page.locator('[data-note-toolbar] [data-roving="lyrics"]');

/** Paste a text with the keyboard, as one copied elsewhere. */
async function paste(page: Page, text: string): Promise<void> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
  await press(page, "Control+v");
}

test("on a TAB, Shift+Enter, - and Space sing as on a staff, ↓ goes to the second verse of the same beat and ↑ back, and each verse is a row under the TAB", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const id = await onTab(page, "TAB 歌詞");
  const entry = entryOf(page);
  await press(page, "Shift+Enter");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveAttribute("aria-label", strings.score.lyrics("lyric"));
  await page.keyboard.type("Hel");
  await press(page, "-");
  await expect(entry).toHaveValue("");
  await page.keyboard.type("lo");
  // ↓ saves as Enter does and stays on the beat, in the next verse.
  await press(page, "ArrowDown");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveAttribute("aria-label", strings.score.lyrics("lyric2"));
  await expect(entry).toHaveValue("");
  expect((await cursorOf(page))?.at).toBe("1/4");
  await page.keyboard.type("bye");
  await press(page, "Space");
  await expect(entry).toHaveAttribute("aria-label", strings.score.lyrics("lyric2"));
  await page.keyboard.type("now");
  await press(page, "ArrowUp");
  await expect(entry).toHaveAttribute("aria-label", strings.score.lyrics("lyric"));
  await expect(entry).toHaveValue("");
  // There is no verse over the first: the key does nothing.
  await press(page, "ArrowUp");
  await expect(entry).toHaveAttribute("aria-label", strings.score.lyrics("lyric"));
  await page.keyboard.type("la");
  await press(page, "Enter");
  await expect(entry).toHaveCount(0);
  await expect(page.locator("[data-scroller]")).toBeFocused();
  expect(await verseOf(page)).toEqual(["Hel-", "lo", "la", null, null, null]);
  expect(await verseOf(page, "lyric2")).toEqual([null, "bye", "now", null, null, null]);

  // Under the TAB, the second verse under the first.
  const cursor = (await page.locator("[data-cursor]").boundingBox())!;
  const at = async (words: string) => middleOf((await wordsDrawn(page, words).boundingBox())!);
  const [lo, la, bye, now] = await Promise.all(["lo", "la", "bye", "now"].map(at));
  expect(lo!.y).toBeGreaterThan(cursor.y + cursor.height);
  expect(la!.y).toBeCloseTo(lo!.y, 0);
  expect(bye!.y).toBeGreaterThan(lo!.y + 5);
  expect(now!.y).toBeCloseTo(bye!.y, 0);
  expect(bye!.x).toBeCloseTo(lo!.x, 0);

  // A double click opens a syllable in its own verse.
  await page.mouse.dblclick(now!.x, now!.y);
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("now");
  await expect(entry).toHaveAttribute("aria-label", strings.score.lyrics("lyric2"));
  await press(page, "Escape");

  await synced(page);
  await page.goto(`/scores/${id}`);
  await drawn(page);
  expect(await verseOf(page, "lyric2")).toEqual([null, "bye", "now", null, null, null]);
  expect(errors).toEqual([]);
});

test("the button of the toolbar opens the box with the mouse, which keeps the keyboard; a text of several syllables pasted there goes on the notes from its beat on, in one step of undo", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onTab(page, "貼上歌詞");
  const entry = entryOf(page);
  await press(page, "ArrowRight");
  await lyricsTool(page).click();
  await expect(entry).toBeFocused();
  await page.keyboard.type("oh");
  await expect(entry).toHaveValue("oh");
  await press(page, "Enter");
  await expect(entry).toHaveCount(0);
  await expect(page.locator("[data-scroller]")).toBeFocused();
  expect(await verseOf(page)).toEqual([null, "oh", null, null, null, null]);

  await lyricsTool(page).click();
  await expect(entry).toHaveValue("oh");
  await paste(page, "won-der-ful 世界");
  await expect.poll(() => verseOf(page)).toEqual([null, "won-", "der-", "ful", "世", "界"]);
  // The box is on the last note that got one.
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("界");
  // One syllable is pasted as in any field.
  await paste(page, "地");
  await expect(entry).toHaveValue("地");
  await press(page, "Escape");
  await press(page, "Control+z");
  expect(await verseOf(page)).toEqual([null, "oh", null, null, null, null]);

  // Pasted after what is typed, the two are one text.
  await press(page, "Control+Home");
  await lyricsTool(page).click();
  await page.keyboard.type("won");
  await paste(page, "der ful");
  await expect.poll(() => verseOf(page)).toEqual(["wonder", "ful", null, null, null, null]);
  await press(page, "Escape");

  // More than there are notes: the rest is told, not lost in silence.
  await press(page, "Control+Home");
  await lyricsTool(page).click();
  await paste(page, "one two three four five six seven eight");
  await expect.poll(() => verseOf(page)).toEqual(["one", "two", "three", "four", "five", "six"]);
  await expect(page.getByText(strings.score.lyricsLeft(2))).toBeVisible();
  await press(page, "Escape");
  expect(errors).toEqual([]);
});

test("the dialog puts a whole text of Chinese and English under the notes, says how the syllables and the notes compare, and takes a verse and a file", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onTab(page, "整段歌詞");
  const text = strings.lyricsDialog;
  await page.locator("[data-toggle-palette]").click();
  await page.locator("[data-scroller]").focus();
  const tile = page.locator('[data-palette-section="texts"] [data-tile="lyricsDialog"]');
  await tile.click();
  const dialog = lyricsDialog(page);
  const words = dialog.locator("textarea[name=lyrics]");
  await expect(words).toBeFocused();
  await expect(dialog).toContainText(text.waiting(6));
  await expect(dialog).toContainText(text.start({ part: (await scoreOf(page)).parts[0]!.name, bar: 1, staff: null, voice: null }));
  const spread = dialog.getByRole("button", { name: text.spread });
  await expect(spread).toBeDisabled();
  await page.keyboard.type("月亮，hel-lo");
  await expect(dialog).toContainText(text.fewer(4, 6));
  // Enter is a new line of the text, not the end of it.
  await press(page, "Enter");
  await page.keyboard.type("代表我");
  await expect(dialog).toContainText(text.more(7, 6, "我"));
  await press(page, "Backspace");
  await expect(dialog).toContainText(text.fits(6));
  // A press beside the dialog closes it, and loses nothing.
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await tile.click();
  await expect(words).toHaveValue("月亮，hel-lo\n代表");
  await expect(dialog).toContainText(text.fits(6));
  await spread.click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("[data-scroller]")).toBeFocused();
  const first = ["月", "亮，", "hel-", "lo", "代", "表"];
  expect(await verseOf(page)).toEqual(first);
  for (const syllable of ["月", "hel-", "表"]) await expect(wordsDrawn(page, syllable)).toBeVisible();

  // The second verse, from a file with the times of a karaoke text, from the third note on.
  await press(page, "ArrowRight", "ArrowRight");
  await tile.click();
  // What went under the notes is not kept.
  await expect(words).toHaveValue("");
  await dialog.locator("select[data-lyrics-verse]").selectOption({ label: text.verseOf("lyric2") });
  await dialog.locator("[data-lyrics-file]").setInputFiles({ name: "song.lrc", mimeType: "text/plain", buffer: Buffer.from("\uFEFF[ti:Song]\r\n[00:01.00]good night\r\n[00:03.50][00:09.00]晚安\r\n") });
  await expect(words).toHaveValue(/good night/);
  await expect(dialog).toContainText(text.fits(4));
  await spread.click();
  await expect(dialog).toBeHidden();
  expect(await verseOf(page, "lyric2")).toEqual([null, null, "good", "night", "晚", "安"]);
  expect(await verseOf(page)).toEqual(first);
  await press(page, "Control+z");
  expect(await verseOf(page, "lyric2")).toEqual([null, null, null, null, null, null]);
  await press(page, "Control+Shift+z");

  // A file that is no text says so, and nothing is written.
  await tile.click();
  await dialog.locator("[data-lyrics-file]").setInputFiles({ name: "song.txt", mimeType: "text/plain", buffer: Buffer.from([0, 1, 2, 0, 0, 255, 254, 0]) });
  await expect(dialog.getByRole("alert")).toHaveText(text.failures.notText);
  await press(page, "Escape");
  await expect(dialog).toBeHidden();
  expect(await verseOf(page)).toEqual(first);
  expect(errors).toEqual([]);
});

test("the notes another member deletes under the open dialog: it stays, says so and keeps the words, which go elsewhere", async ({ browser }) => {
  const mine = await loggedIn(browser, ADMIN);
  const errors = pageErrors(mine);
  const text = strings.lyricsDialog;
  const id = await onTab(mine, "歌詞的音被刪掉");
  await synced(mine);
  const theirs = await loggedIn(browser, ADMIN);
  await openScore(theirs, id);
  await mine.locator("[data-toggle-palette]").click();
  const tile = mine.locator('[data-palette-section="texts"] [data-tile="lyricsDialog"]');
  await tile.click();
  const dialog = lyricsDialog(mine);
  const words = dialog.locator("textarea[name=lyrics]");
  await mine.keyboard.type("la lo");
  await press(theirs, "Control+Delete");
  await expect.poll(async () => (await scoreOf(mine)).bars.length).toBe(3);
  await dialog.getByRole("button", { name: text.spread }).click();
  await expect(dialog.getByRole("alert")).toHaveText(text.gone);
  await expect(dialog).toContainText(text.noNotes);
  await expect(words).toBeFocused();
  await expect(words).toHaveValue("la lo");
  await press(mine, "Escape");
  await expect(dialog).toBeHidden();
  await mine.locator("[data-scroller]").focus();
  await press(mine, "Control+Home");
  await tile.click();
  await expect(words).toHaveValue("la lo");
  await dialog.getByRole("button", { name: text.spread }).click();
  await expect(dialog).toBeHidden();
  expect(beatsIn(await scoreOf(mine), 0, 0).map(({ lyric }) => lyric)).toEqual(["la", "lo"]);
  expect(errors).toEqual([]);
});

test("the words kept by the dialog keep their verse: closed by a press beside it and opened again, they go under the notes there, the first verse as it was", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const text = strings.lyricsDialog;
  await onTab(page, "歌詞草稿的段");
  await page.locator("[data-toggle-palette]").click();
  const tile = page.locator('[data-palette-section="texts"] [data-tile="lyricsDialog"]');
  const dialog = lyricsDialog(page);
  const verse = dialog.locator("select[data-lyrics-verse]");
  const spread = dialog.getByRole("button", { name: text.spread });
  const first = ["one", "two", "three", "four", "five", "six"];
  await tile.click();
  await page.keyboard.type(first.join(" "));
  await spread.click();
  await tile.click();
  await verse.selectOption({ label: text.verseOf("lyric2") });
  await dialog.locator("textarea[name=lyrics]").click();
  await page.keyboard.type("uno dos");
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await tile.click();
  await expect(verse.locator("option:checked")).toHaveText(text.verseOf("lyric2"));
  await spread.click();
  await expect(dialog).toBeHidden();
  expect([await verseOf(page), await verseOf(page, "lyric2")]).toEqual([first, ["uno", "dos", null, null, null, null]]);
  // With nothing kept it begins with the first verse again.
  await tile.click();
  await expect(verse.locator("option:checked")).toHaveText(text.verseOf("lyric"));
  await press(page, "Escape");
  expect(errors).toEqual([]);
});

test("the words kept by the dialog and their verse outlive view mode, entered and left; another score begins with none", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  const text = strings.lyricsDialog;
  const other = seedScore({ title: "另一份沒有草稿的譜", owner: ADMIN.username, bars: 2 });
  await onTab(page, "歌詞草稿與檢視模式");
  const tile = page.locator('[data-palette-section="texts"] [data-tile="lyricsDialog"]');
  const dialog = lyricsDialog(page);
  const words = dialog.locator("textarea[name=lyrics]");
  const verse = dialog.locator("select[data-lyrics-verse] option:checked");
  await page.locator("[data-toggle-palette]").click();
  await tile.click();
  await dialog.locator("select[data-lyrics-verse]").selectOption({ label: text.verseOf("lyric2") });
  await words.click();
  await page.keyboard.type("uno dos");
  await press(page, "Escape");
  await expect(dialog).toBeHidden();
  for (const view of ["read", "editable"]) {
    await page.locator("[data-view-mode]").click();
    await expect(page.locator("main")).toHaveAttribute("data-view", view);
    await drawn(page);
  }
  const palette = page.locator("[data-toggle-palette]");
  if ((await tile.count()) === 0) await palette.click();
  await tile.click();
  await expect(words).toHaveValue("uno dos");
  await expect(verse).toHaveText(text.verseOf("lyric2"));
  await dialog.getByRole("button", { name: text.spread }).click();
  await expect(dialog).toBeHidden();
  expect((await verseOf(page, "lyric2")).slice(0, 2)).toEqual(["uno", "dos"]);
  await tile.click();
  await words.click();
  await page.keyboard.type("tres");
  await press(page, "Escape");
  await expect(dialog).toBeHidden();
  // On the same page, which a link to it would load anew.
  await page.evaluate((path) => {
    history.pushState(history.state, "", path);
    window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, `/scores/${other}`);
  await expect(page.locator("[data-title]")).toHaveText("另一份沒有草稿的譜");
  await drawn(page);
  await expect(page.locator("main")).toHaveAttribute("data-view", "editable");
  if ((await tile.count()) === 0) await palette.click();
  await tile.click();
  await expect(words).toHaveValue("");
  expect(errors).toEqual([]);
});

test("some of the notes another member deletes under the open dialog: the words are all kept, those that found no note among them", async ({ browser }) => {
  const mine = await loggedIn(browser, ADMIN);
  const errors = pageErrors(mine);
  const id = await onTab(mine, "一部分的音被刪掉");
  await synced(mine);
  const theirs = await loggedIn(browser, ADMIN);
  await openScore(theirs, id);
  await mine.locator("[data-toggle-palette]").click();
  const tile = mine.locator('[data-palette-section="texts"] [data-tile="lyricsDialog"]');
  await tile.click();
  const dialog = lyricsDialog(mine);
  const typed = "one two three four five six";
  await mine.keyboard.type(typed);
  await expect(dialog).toContainText(strings.lyricsDialog.fits(6));
  // The second bar, with two of the notes.
  await press(theirs, "Control+ArrowRight", "Control+Delete");
  await expect.poll(async () => (await scoreOf(mine)).bars.length).toBe(3);
  await dialog.getByRole("button", { name: strings.lyricsDialog.spread }).click();
  await expect(dialog).toBeHidden();
  await expect(mine.getByText(strings.score.lyricsLeftKept(2))).toBeVisible();
  expect(await verseOf(mine)).toEqual(["one", "two", "three", "four"]);
  await tile.click();
  await expect(dialog.locator("textarea[name=lyrics]")).toHaveValue(typed);
  await press(mine, "Escape");
  expect(errors).toEqual([]);
});

test("the bar another member deletes under the open box of a lyric, or of a text, takes what is typed with it: the box closes and the member is told", async ({ browser }) => {
  const mine = await loggedIn(browser, ADMIN);
  const errors = pageErrors(mine);
  const id = await onTab(mine, "框的拍點被刪掉");
  await synced(mine);
  const theirs = await loggedIn(browser, ADMIN);
  await openScore(theirs, id);
  for (const [key, box, typed, save, told, bars] of [
    ["Shift+Enter", entryOf(mine), "la", "Space", strings.score.lyricGone, 3],
    ["Enter", mine.locator("[data-text-entry]"), "Solo", "Enter", strings.score.textGone, 2],
  ] as const) {
    await press(mine, key);
    await expect(box).toBeFocused();
    await mine.keyboard.type(typed);
    await press(theirs, "Control+Delete");
    await expect.poll(async () => (await scoreOf(mine)).bars.length).toBe(bars);
    await expect(box).toHaveValue(typed);
    await press(mine, save);
    await expect(box).toHaveCount(0);
    await expect(mine.getByText(told)).toBeVisible();
    await expect(mine.locator("[data-scroller]")).toBeFocused();
  }
  expect(errors).toEqual([]);
});
