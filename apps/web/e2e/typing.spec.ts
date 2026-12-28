// Typing on a score the server keeps, in the edit view (#19; docs/spec/views.md, sections 1-4
// and 9). Every key goes through the real keyboard, every click through the real mouse; the page
// is read through `window.__studioTest` and the DOM only.
import { expect, test } from "./test";
import type { Rect } from "@studio/score-render";

import { overlaps } from "../src/overlay";
import { strings } from "../src/strings";
import { ADMIN, EDITOR, VIEWER } from "./environment";
import { beatsIn, cursorOf, drawn, loggedIn, openScore, pageErrors, scoreOf, seedScore, startInput, synced } from "./pages";

/** The beats of the first voice of a bar (by index) of the first part. */
function seed(bars?: number): string {
  return seedScore({
    title: "打譜測試",
    owner: ADMIN.username,
    members: [
      { username: EDITOR.username, role: "editor" },
      { username: VIEWER.username, role: "viewer" },
    ],
    bars,
  });
}

test("an Editor moves with the arrows, types a fret and shortens it; after reloading the score holds both", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);
  const start = await scoreOf(page);
  expect(await cursorOf(page)).toEqual({ partId: start.parts[0]!.id, barId: start.bars[0]!.id, voice: "0:0", at: "0", line: 1 });

  // On a rest there is no note for ↓ to change: in input mode it goes to the string below.
  await page.keyboard.press("ArrowRight");
  await startInput(page);
  await page.keyboard.press("ArrowDown");
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[1]!.id, at: "0", line: 2 });
  await page.keyboard.press("5");
  // Out of input mode, on the note just typed: Q changes that one, not the next.
  await page.keyboard.press("Escape");
  await page.keyboard.press("q");
  await synced(page);

  await page.reload();
  await drawn(page);
  const typed = beatsIn(await scoreOf(page), 0, 1);
  expect(typed).toHaveLength(1);
  expect(typed[0]).toMatchObject({ value: 8, dots: 0, notes: { s2: { fret: 5 } } });
  expect(errors).toEqual([]);
});

test("a digit in an empty bar writes a quarter and starts input mode, the cursor staying on it; → goes on to the rest after it; another member sees the frets", async ({ browser }) => {
  const id = seed();
  const editor = await loggedIn(browser, EDITOR);
  const owner = await loggedIn(browser, ADMIN);
  const errors = [pageErrors(editor), pageErrors(owner)];
  await openScore(editor, id);
  await openScore(owner, id);

  const main = editor.locator("main");
  await expect(main).toHaveAttribute("data-input-mode", "normal");
  await editor.keyboard.press("5");
  await expect(main).toHaveAttribute("data-input-mode", "input");
  expect(beatsIn(await scoreOf(editor), 0, 0)).toEqual([{ at: "0", value: 4, dots: 0, notes: { s1: { fret: 5 } } }]);
  // A fret stays under the cursor, for another string of the chord.
  expect(await cursorOf(editor)).toMatchObject({ at: "0", line: 1 });

  await editor.keyboard.press("ArrowRight");
  expect(await cursorOf(editor)).toMatchObject({ at: "1/4", line: 1 });
  await editor.keyboard.press("7");
  const both = beatsIn(await scoreOf(editor), 0, 0);
  expect(both.map((beat) => [beat.at, beat.notes.s1?.fret])).toEqual([["0", 5], ["1/4", 7]]);
  expect(await cursorOf(editor)).toMatchObject({ at: "1/4" });
  await synced(editor);

  // The Owner, in a browser context of their own, gets both frets.
  await expect.poll(async () => beatsIn(await scoreOf(owner), 0, 0).map((beat) => beat.notes.s1?.fret)).toEqual([5, 7]);
  expect(errors.flat()).toEqual([]);
});

test("an Editor jumps a bar with Ctrl+→, dots a beat with ., goes back with Home and undoes with Ctrl+Z; Ctrl+Alt+2 on a guitar says it has one voice", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);
  const start = await scoreOf(page);

  await page.keyboard.press("Control+ArrowRight");
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[1]!.id, at: "0" });
  await page.keyboard.press("3");
  await page.keyboard.press("Escape");
  await page.keyboard.press(".");
  // The last place of the bar: the rest after the dotted quarter that reaches its end.
  await page.keyboard.press("End");
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[1]!.id, at: "1/2" });
  await page.keyboard.press("Home");
  const beat = beatsIn(await scoreOf(page), 0, 1)[0]!;
  expect(beat).toMatchObject({ value: 4, dots: 1, notes: { s1: { fret: 3 } } });
  expect(await cursorOf(page)).toMatchObject({ barId: start.bars[1]!.id, at: "0" });

  await page.keyboard.press("Control+z");
  expect(beatsIn(await scoreOf(page), 0, 1)[0]).toMatchObject({ dots: 0 });

  const notice = page.getByRole("status").filter({ hasText: strings.score.hints.oneVoice });
  await page.keyboard.press("Control+Alt+Digit2");
  await expect(notice).toBeVisible();
  expect(await cursorOf(page)).toMatchObject({ voice: "0:0", at: "0" });
  await synced(page);
  expect(errors).toEqual([]);
});

test("an Editor bends a note with Shift+B, 2 semitones, and makes it 3 in the properties panel; after reloading the score holds the bend", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);

  await page.keyboard.press("7");
  const bendOf = async () => beatsIn(await scoreOf(page), 0, 0)[0]!.notes.s1;
  expect(await bendOf()).toEqual({ fret: 7 });
  await page.keyboard.press("Shift+B");
  expect(await bendOf()).toEqual({ fret: 7, bend: { type: "bend", semitones: 2 } });
  // No key goes by semitones: the panel does, open beside the score from the start.
  await page.locator('[data-properties] select[name="bend"]').selectOption({ label: strings.properties.semitones(3) });
  expect(await bendOf()).toEqual({ fret: 7, bend: { type: "bend", semitones: 3 } });
  // The cursor stays on the note and its string.
  expect(await cursorOf(page)).toMatchObject({ at: "0", line: 1 });
  await synced(page);

  await page.reload();
  await drawn(page);
  expect(await bendOf()).toEqual({ fret: 7, bend: { type: "bend", semitones: 3 } });
  expect(errors).toEqual([]);
});

test("an Editor steps a note through the harmonics with Shift+N, each drawn without an error; after reloading the score holds the harmonic", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);

  await page.keyboard.press("1");
  await page.keyboard.press("2");
  const noteOf = async () => beatsIn(await scoreOf(page), 0, 0)[0]!.notes.s1;
  expect(await noteOf()).toEqual({ fret: 12 });
  for (const harmonic of ["natural", "pinch", "artificial"] as const) {
    await page.keyboard.press("Shift+N");
    expect(await noteOf()).toEqual({ fret: 12, harmonic });
    await drawn(page);
  }
  await page.keyboard.press("Shift+N");
  expect(await noteOf()).toEqual({ fret: 12 });
  await page.keyboard.press("Shift+N");
  expect(await noteOf()).toEqual({ fret: 12, harmonic: "natural" });
  await synced(page);

  await page.reload();
  await drawn(page);
  expect(await noteOf()).toEqual({ fret: 12, harmonic: "natural" });
  expect(errors).toEqual([]);
});

test("a Viewer moves the cursor but changes nothing; the notice that a Viewer cannot edit shows only the first time", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, VIEWER);
  const errors = pageErrors(page);
  await openScore(page, id);
  const before = await scoreOf(page);
  const notice = page.getByRole("status").filter({ hasText: strings.score.viewerCannotEdit });

  await page.keyboard.press("5");
  await expect(notice).toBeVisible();
  await page.keyboard.press("q");
  await page.keyboard.press("6");
  await page.getByRole("button", { name: strings.score.dismiss }).click();
  await expect(notice).toHaveCount(0);

  // The score has the keyboard again: more refused keys, then a move that is allowed.
  await page.keyboard.press("7");
  await page.keyboard.press("Delete");
  await page.keyboard.press("ArrowRight");
  expect(await cursorOf(page)).toMatchObject({ barId: before.bars[1]!.id });
  await expect(notice).toHaveCount(0);
  expect(await scoreOf(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test("at the top of a score of more than 10 bars, the cursor never covers an area reserved for the engine's mark", async ({ browser }) => {
  const id = seed(12);
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const reserved = page.locator("[data-reserved]");
  await expect(reserved).not.toHaveCount(0);
  const scroller = page.locator("[data-scroller]");
  const barIds = (await scoreOf(page)).bars.map((bar) => bar.id);

  /**
   * The cursor is drawn where it is now, clear of every reserved area, with the page at the top,
   * and so is the bar it stands in while in input mode; returns where it is drawn. The areas are
   * read again each time: typing lays the system out again.
   */
  async function clearAt(bar: number, at: string): Promise<Rect> {
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);
    expect(await cursorOf(page)).toMatchObject({ barId: barIds[bar], at, line: 1 });
    const cursor = await page.locator("[data-cursor]").boundingBox();
    expect(cursor).not.toBeNull();
    const inputting = (await page.locator("main").getAttribute("data-input-mode")) === "input";
    const staff = inputting ? await page.locator("[data-input-cursor]").boundingBox() : null;
    expect(staff !== null).toBe(inputting);
    const areas = await Promise.all((await reserved.all()).map((area) => area.boundingBox()));
    expect(areas.length).toBeGreaterThan(0);
    for (const area of areas) for (const box of staff ? [cursor!, staff] : [cursor!]) expect(overlaps(box, area!), `bar ${bar + 1}, ${at}`).toBe(false);
    return cursor!;
  }

  // On the top string, the rest of every empty bar; the first system's bars share a top, but the
  // last, where the mark cuts the cursor. The one before it, full, leaves that one no room: it is then the last.
  const tops: number[] = [];
  for (let bar = 0; bar < barIds.length; bar++) {
    tops.push((await clearAt(bar, "0")).y);
    await page.keyboard.press("ArrowRight");
  }
  const underMark = tops.lastIndexOf(tops[0]!);
  expect(underMark).toBeLessThan(barIds.length - 1);
  // It is cut there, by a pixel or two, not drawn clear of the area anyway.
  expect(tops[underMark + 1]).toBeGreaterThan(tops[0]! + 1);
  expect(tops[underMark + 1]).toBeLessThan(tops[0]! + 5);
  for (let bar = barIds.length - 1; bar > underMark; bar--) await page.keyboard.press("ArrowLeft");

  // Four beats in that bar, the last of them under the mark: each beat, and the rest after each but the last (the
  // bar is then full, and → goes on to the next bar).
  for (const at of ["0", "1/4", "1/2", "3/4"]) {
    await clearAt(underMark, at);
    await page.keyboard.press("1");
    const typed = await clearAt(underMark, at);
    // Their stems lift the mark: the last one, under it, is whole.
    if (at === "3/4") expect(typed.y).toBeCloseTo(tops[0]!, 0);
    await page.keyboard.press("ArrowRight");
  }
  expect(beatsIn(await scoreOf(page), 0, underMark)).toHaveLength(4);
  expect(errors).toEqual([]);
});

test("a click on a beat of the score puts the cursor on that beat", async ({ browser }) => {
  const id = seed();
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);

  await page.keyboard.press("5");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("7");
  // Out of input mode, where a click would write a note.
  await page.keyboard.press("Escape");
  const typed = beatsIn(await scoreOf(page), 0, 0);
  // Where the first beat is drawn: the cursor shows it.
  await page.keyboard.press("ArrowLeft");
  expect(await cursorOf(page)).toMatchObject({ at: "0" });
  const box = (await page.locator("[data-cursor]").boundingBox())!;
  await page.keyboard.press("ArrowRight");
  expect(await cursorOf(page)).toMatchObject({ at: "1/4" });

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await cursorOf(page)).toMatchObject({ at: "0", line: 1 });
  expect(beatsIn(await scoreOf(page), 0, 0)).toEqual(typed);
  expect(errors).toEqual([]);
});
