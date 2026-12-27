// The brackets over tuplets are those of the score (docs/adr/0003), on the page's own thread, where
// the edit views lay out, and in alphaTab's worker, where the Read view does; and a drum note is tied
// over the barline. The page is read through the DOM and `window.__studioTest`.
import { expect, type Page, test } from "./test";
import { EDITOR, ADMIN } from "./environment";
import { drawn, loggedIn, openScore, pageErrors, press, scoreOf, seedScore, synced, written } from "./pages";

/** The number over a tuplet, as the music font has it. */
const NUMBER = { 3: "\uE883", 6: "\uE886" } as const;

/** How many brackets with this number are drawn. */
async function brackets(page: Page, actual: keyof typeof NUMBER): Promise<number> {
  const drawing = (await page.locator("[data-ready]").textContent()) ?? "";
  return drawing.split(NUMBER[actual]).length - 1;
}

test("two tuplets side by side have a bracket each whatever their beats, in the edit view and in the Read view; a drum note over the barline is tied", async ({ browser }) => {
  const id = seedScore({ title: "連音", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }], bars: 2, parts: [{ name: "鼓", kind: "percussion" }] });
  const page = await loggedIn(browser, EDITOR);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "Alt+ArrowDown", "n");
  // A quarter and an eighth of six in the time of four sixteenths, then three eighths of it.
  const sextuplet = async () => {
    await press(page, "Digit5");
    await page.locator('[data-roving="tuplets"]').click();
    await page.locator('[data-tuplet="6"]').click();
  };
  await sextuplet();
  await press(page, "Digit5", "b", "Digit4", "b");
  await sextuplet();
  await press(page, "Digit4", "b", "b", "b");
  // Six sixteenths of three in the time of two eighths.
  await press(page, "Digit5");
  await page.locator('[data-roving="tuplets"]').click();
  await page.locator('[data-tuplet="3"]').click();
  await press(page, "Digit3", "b", "b", "b", "b", "b", "b");
  await press(page, "Digit6", "e");
  await synced(page);
  await drawn(page);

  const score = await scoreOf(page);
  expect(written(score, 1, 0)).toEqual([
    ...["0 4(6:4) p38", "1/6 8(6:4) p38"],
    ...["1/4 8(6:4) p38", "1/3 8(6:4) p38", "5/12 8(6:4) p38"],
    ...["1/2 16(3:2) p38", "13/24 16(3:2) p38", "7/12 16(3:2) p38", "5/8 16(3:2) p38", "2/3 16(3:2) p38", "17/24 16(3:2) p38"],
    "3/4 4 p49",
  ]);
  expect(written(score, 1, 1)).toEqual(["0 4 ~p49"]);
  expect([await brackets(page, 6), await brackets(page, 3)]).toEqual([2, 1]);

  const reader = await loggedIn(browser, EDITOR, { viewport: { width: 900, height: 900 } });
  const inReader = pageErrors(reader);
  await reader.goto(`/scores/${id}`);
  await drawn(reader);
  expect([await brackets(reader, 6), await brackets(reader, 3)]).toEqual([2, 1]);
  expect([errors, inReader]).toEqual([[], []]);
});
