// The mouse on the score as in MuseScore (docs/spec/views.md, 2.1; docs/spec/commands.md, 5.1): in
// normal mode a click selects, with Shift up to there over staves and bars; in input mode it puts a
// note where the note under the pointer is shown, with Shift in place of the chord there. The mouse is a
// real one; the page is read through `window.__studioTest` and the DOM only.
import { DRUM_PIECES } from "@studio/score-model";

import { ADMIN } from "./environment";
import { allFull, beatsIn, type Box, cursorBox, cursorOf, loggedIn, middleOf, openScore, pageErrors, press, scoreOf, seedScore, startInput, synced, written } from "./pages";
import { expect, type Page, test } from "./test";

const preview = (page: Page) => page.locator("[data-note-preview]");
const selection = (page: Page) => page.locator("[data-selection]");

/** Click in the empty bar the cursor is in, beside its rest: the whole bar is selected; its box. */
async function selectEmptyBar(page: Page): Promise<Box> {
  const at = await cursorBox(page);
  await page.mouse.click(at.x + 2 * at.width, middleOf(at).y);
  await expect(selection(page)).toHaveCount(1);
  return (await selection(page).boundingBox())!;
}

/** The middle of the note head shown under the pointer. */
async function previewAt(page: Page): Promise<{ x: number; y: number }> {
  await expect(preview(page)).toBeVisible();
  return middleOf((await preview(page).locator("ellipse, path, text").first().boundingBox())!);
}

test("in input mode the note a click would put is shown under the pointer, and the click puts it there: inside a rest, on a line, into a chord, and with Shift in its place", async ({ browser }) => {
  const id = seedScore({ title: "滑鼠放音符", owner: ADMIN.username, bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "Alt+ArrowDown", "ArrowRight");
  const line = middleOf(await cursorBox(page)).y;
  const bar = await selectEmptyBar(page);
  expect(await cursorOf(page)).toMatchObject({ barId: (await scoreOf(page)).bars[1]!.id, at: "0" });

  // Nothing is shown before there is a note to put.
  const across = (share: number) => bar.x + bar.width * share;
  await page.mouse.move(across(0.6), line);
  await expect(preview(page)).toHaveCount(0);
  await press(page, "n", "6");
  await page.mouse.move(across(0.61), line);
  await expect(preview(page)).toHaveAttribute("data-head", "half");
  // Another length under a pointer that stands still.
  await page.keyboard.press("5");
  await expect(preview(page)).toHaveAttribute("data-head", "black");

  // From left to right over the empty bar the note goes through its four beats, in their order.
  const shown: number[] = [];
  for (const share of [0.05, 0.35, 0.6, 0.85]) {
    await page.mouse.move(across(share), line);
    const { x, y } = await previewAt(page);
    expect(Math.abs(y - line)).toBeLessThan(1);
    expect(Math.abs(x - across(share))).toBeLessThan(bar.width / 5);
    shown.push(x);
  }
  expect(shown).toEqual([...shown].sort((a, b) => a - b));
  expect(new Set(shown).size).toBe(4);

  // On the third beat, from B4 up to D5: two lines up.
  const step = (await cursorBox(page)).height / 2;
  await page.mouse.move(across(0.6), line - 2 * step);
  expect(Math.abs((await previewAt(page)).y - (line - 2 * step))).toBeLessThan(1);
  await page.mouse.down();
  await page.mouse.up();
  expect(written(await scoreOf(page), 1, 1)).toEqual(["1/2 4 n74"]);
  await allFull(page);
  // Typing goes on after it, with the keyboard.
  expect(await cursorOf(page)).toMatchObject({ at: "3/4" });
  await expect(page.locator("[data-scroller]")).toBeFocused();
  await page.keyboard.press("e");
  expect(written(await scoreOf(page), 1, 1)).toEqual(["1/2 4 n74", "3/4 4 n76"]);

  // On the first of them, two lines down, as long as the length chosen: a chord.
  await press(page, "Escape", "ArrowLeft");
  const head = await cursorBox(page);
  await press(page, "n", "5");
  await page.mouse.click(middleOf(head).x, middleOf(head, 2).y);
  expect(written(await scoreOf(page), 1, 1)).toEqual(["1/2 4 n71+n74", "3/4 4 n76"]);
  // Shift and a click: that note in place of the chord, to put a wrong one right.
  await page.keyboard.down("Shift");
  await page.mouse.click(middleOf(head).x, middleOf(head, 1).y);
  await page.keyboard.up("Shift");
  expect(written(await scoreOf(page), 1, 1)).toEqual(["1/2 4 n72", "3/4 4 n76"]);
  await page.mouse.click(middleOf(head).x, middleOf(head, 2).y);
  await page.mouse.click(middleOf(head).x, middleOf(head).y);
  expect(written(await scoreOf(page), 1, 1)).toEqual(["1/2 4 n71+n72+n74", "3/4 4 n76"]);
  // Another length is written over it, without Shift too.
  await page.keyboard.press("4");
  await page.mouse.click(middleOf(head).x, middleOf(head, 1).y);
  expect(written(await scoreOf(page), 1, 1)).toEqual(["1/2 8 n72", "5/8 8 n71+n72+n74", "3/4 4 n76"]);
  await allFull(page);

  // Off the score, and out of input mode, no note is shown.
  await page.mouse.move(across(0.6), line);
  await expect(preview(page)).toHaveCount(1);
  await page.mouse.move(across(0.6), 5);
  await expect(preview(page)).toHaveCount(0);
  await page.mouse.move(across(0.6), line);
  await expect(preview(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(preview(page)).toHaveCount(0);
  await synced(page);
  expect(errors).toEqual([]);
});

test("a click on a note head selects that note of its chord, which ↑ then moves alone", async ({ browser }) => {
  const id = seedScore({ title: "點音符頭", owner: ADMIN.username, bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "Alt+ArrowDown", "n", "5", "c", "Shift+E", "Shift+G", "d", "Escape");
  await press(page, "Home", "Alt+ArrowUp");
  // On G; E is two lines below it, C four.
  expect(await cursorOf(page)).toMatchObject({ at: "0", line: -1 });
  const top = await cursorBox(page);
  await press(page, "End");
  await page.mouse.click(middleOf(top, 2).x, middleOf(top, 2).y);
  expect(await cursorOf(page)).toMatchObject({ at: "0", line: 1 });
  await expect(page.locator("[data-properties-note]")).toHaveText("E5");
  await page.keyboard.press("ArrowUp");
  expect(written(await scoreOf(page), 1, 0)).toEqual(["0 4 n72+n77+n79", "1/4 4 n74"]);
  await page.mouse.click(middleOf(top, 4).x, middleOf(top, 4).y);
  await page.keyboard.press("Control+ArrowDown");
  expect(written(await scoreOf(page), 1, 0)[0]).toBe("0 4 n60+n77+n79");
  expect(errors).toEqual([]);
});

test("on a TAB the pointer shows the fret typed last and puts it on the string under it; on drums, the head of the piece of the line", async ({ browser }) => {
  const id = seedScore({ title: "滑鼠放格號與鼓", owner: ADMIN.username, bars: 4, parts: [{ name: "鼓 1", kind: "percussion" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "n", "1", "2", "ArrowRight");
  const next = await cursorBox(page);
  // Two strings down, on the next beat.
  const third = middleOf(next, 2, 1);
  await page.mouse.move(third.x, third.y);
  await expect(preview(page)).toHaveAttribute("data-head", "fret");
  await expect(preview(page)).toHaveText("12");
  expect(Math.abs((await previewAt(page)).y - third.y)).toBeLessThan(2);
  await page.mouse.click(third.x, third.y);
  expect(written(await scoreOf(page), 0, 0)).toEqual(["0 4 s1:12", "1/4 4 s3:12"]);

  await press(page, "Escape", "Control+Home", "Alt+ArrowDown");
  await startInput(page);
  await page.keyboard.press("5");
  const start = await cursorBox(page);
  const line = (await cursorOf(page))!.line;
  const on = (of: number) => middleOf(start, of - line);
  const { hiHatClosed, kick, snare } = DRUM_PIECES;
  await page.mouse.move(on(hiHatClosed.line).x, on(hiHatClosed.line).y);
  await expect(preview(page)).toHaveAttribute("data-head", "cross");
  await page.mouse.move(on(kick.line).x, on(kick.line).y);
  await expect(preview(page)).toHaveAttribute("data-head", "black");
  // A line no piece is drawn on.
  await page.mouse.move(on(8).x, on(8).y);
  await expect(preview(page)).toHaveCount(0);
  await page.mouse.click(on(kick.line).x, on(kick.line).y);
  // The kick's place is the second voice; the hi-hat's the first, beside it.
  expect(written(await scoreOf(page), 1, 0, "0:1")).toEqual(["0 4 p36"]);
  const clickAtStart = async (of: number) => {
    await press(page, "Home");
    const beat = middleOf(await cursorBox(page));
    await page.mouse.click(beat.x, beat.y + ((of - (await cursorOf(page))!.line) * start.height) / 2);
  };
  await clickAtStart(hiHatClosed.line);
  expect(written(await scoreOf(page), 1, 0)).toEqual(["0 4 p42"]);
  expect(written(await scoreOf(page), 1, 0, "0:1")).toEqual(["0 4 p36"]);
  // On a beat of its own voice, as long as the length chosen: the click adds to it, as in MuseScore.
  await clickAtStart(snare.line);
  expect(beatsIn(await scoreOf(page), 1, 0).map((beat) => beat.notes)).toEqual([{ p38: {}, p42: {} }]);
  // The snare typed last is what its line gives then too.
  await press(page, "b");
  expect(beatsIn(await scoreOf(page), 1, 0)[1]!.notes).toEqual({ [`p${snare.id}`]: {} });
  await allFull(page);
  await synced(page);
  expect(errors).toEqual([]);
});

test("Shift and a click select from the cursor up to there, over staves and barlines; what is selected is copied and pasted with all its parts, cut, and brought back", async ({ browser }) => {
  const id = seedScore({ title: "跨譜表選取", owner: ADMIN.username, bars: 6, parts: [{ name: "人聲 1", kind: "pitched" }, { name: "鼓 1", kind: "percussion" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  // Four quarters of a guitar, over the barline; a melody and a beat of drums under them.
  await press(page, "Home", "n");
  for (const fret of ["1", "2", "3", "4", "5"]) await press(page, fret, "ArrowRight");
  await press(page, "Escape", "Control+Home", "Alt+ArrowDown", "n", "5", "c", "d", "e", "f", "g", "Escape");
  await press(page, "Control+Home", "Alt+ArrowDown");
  expect((await cursorOf(page))!.partId).toBe((await scoreOf(page)).parts[2]!.id);
  await press(page, "n", "6", "a", "b", "a", "Escape");

  // From the guitar's third quarter to the melody's note in the next bar: the drums are not in it.
  await press(page, "Control+Home", "Alt+ArrowUp", "Alt+ArrowUp", "Alt+ArrowUp", "Control+Home", "ArrowRight", "ArrowRight");
  expect(await cursorOf(page)).toMatchObject({ partId: (await scoreOf(page)).parts[0]!.id, at: "1/2" });
  const from = middleOf(await cursorBox(page));
  await press(page, "Alt+ArrowDown", "ArrowRight", "ArrowRight");
  expect(await cursorOf(page)).toMatchObject({ partId: (await scoreOf(page)).parts[1]!.id, barId: (await scoreOf(page)).bars[1]!.id, at: "0" });
  const to = middleOf(await cursorBox(page));
  await page.mouse.click(from.x, from.y);
  await expect(selection(page)).toHaveCount(0);
  await page.keyboard.down("Shift");
  await page.mouse.click(to.x, to.y);
  await page.keyboard.up("Shift");
  await expect(selection(page)).toHaveCount(1);
  const box = (await selection(page).boundingBox())!;
  expect(box.x).toBeLessThan(from.x);
  expect(box.x + box.width).toBeGreaterThan(to.x);
  expect(box.y).toBeLessThan(from.y);
  expect(box.y + box.height).toBeGreaterThan(to.y);

  const before = await scoreOf(page);
  await press(page, "Control+c");
  // Pasted from the second beat of the fourth bar of the guitar: over its barline again.
  await press(page, "Escape", "Control+Home");
  await press(page, "Alt+ArrowUp", "Alt+ArrowUp", "Control+Home", "Control+ArrowRight", "Control+ArrowRight", "Control+ArrowRight");
  expect(await cursorOf(page)).toMatchObject({ partId: before.parts[0]!.id, barId: before.bars[3]!.id });
  await press(page, "Shift+Digit5", ";", "Control+Home", "Control+ArrowRight", "Control+ArrowRight", "Control+ArrowRight");
  await press(page, "n", ";", "Control+v");
  await expect.poll(async () => written(await scoreOf(page), 0, 3).filter((beat) => !beat.endsWith("rest"))).toEqual(["1/4 4 s1:3", "1/2 4 s1:4", "3/4 4 s1:5"]);
  let score = await scoreOf(page);
  expect(written(score, 1, 3)).toEqual(["1/4 4 n76", "1/2 4 n77", "3/4 4 n79"]);
  expect(written(score, 2, 3)).toEqual([]);
  await allFull(page);

  // Cut from both parts where it was: rests there, the drums as they were.
  await press(page, "Escape");
  await page.mouse.click(from.x, from.y);
  await page.keyboard.down("Shift");
  await page.mouse.click(to.x, to.y);
  await page.keyboard.up("Shift");
  await press(page, "Control+x");
  const music = (beats: string[]) => beats.filter((beat) => !beat.endsWith("rest"));
  await expect.poll(async () => music(written(await scoreOf(page), 0, 0))).toEqual(["0 4 s1:1", "1/4 4 s1:2"]);
  score = await scoreOf(page);
  expect(music(written(score, 0, 1))).toEqual([]);
  expect(music(written(score, 1, 0))).toEqual(["0 4 n72", "1/4 4 n74"]);
  expect(music(written(score, 1, 1))).toEqual([]);
  expect(written(score, 2, 0)).toEqual(written(before, 2, 0));
  await allFull(page);
  await press(page, "Control+z");
  expect(written(await scoreOf(page), 0, 0)).toEqual(written(before, 0, 0));
  expect(written(await scoreOf(page), 1, 1)).toEqual(written(before, 1, 1));
  await synced(page);
  expect(errors).toEqual([]);
});
