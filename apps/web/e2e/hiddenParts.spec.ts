// The parts a member does not show, on the score they type on (docs/spec/views.md, section 6):
// neither the keyboard nor a selection reaches them, so nothing is changed that is not seen. Keys
// and mouse are real ones; the page is read through `window.__studioTest` and the DOM only.
import { strings } from "../src/strings";
import { ADMIN } from "./environment";
import { cursorBox, cursorOf, loggedIn, middleOf, openScore, pageErrors, press, scoreOf, seedScore, synced, written } from "./pages";
import { expect, type Page, test } from "./test";

const selection = (page: Page) => page.locator("[data-selection]");
const pageParts = (page: Page) => page.locator("[data-parts]");

test("a part hidden between two that are shown is not selected with them: Delete leaves it, and the cursor goes past it", async ({ browser }) => {
  const id = seedScore({ title: "隱藏的聲部", owner: ADMIN.username, bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }, { name: "鼓 1", kind: "percussion" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const { parts } = await scoreOf(page);
  const [guitar, , drums] = parts.map((part) => part.id);
  // A quarter and another in each part, the drums' in their first voice.
  await press(page, "5", "ArrowRight", "7", "Escape", "Home", "Alt+ArrowDown", "n", "5", "c", "d", "Escape", "Home", "Alt+ArrowDown");
  expect(await cursorOf(page)).toMatchObject({ partId: drums });
  await press(page, "n", "5", "b", "b", "Escape", "Control+Home");

  await page.getByText(strings.score.display.parts).click();
  await page.getByRole("checkbox", { name: parts[1]!.name }).uncheck();
  await expect(pageParts(page)).toHaveAttribute("data-parts", `${guitar},${drums}`);
  await page.getByText(strings.score.display.parts).click();
  await page.locator("[data-scroller]").focus();

  // From the drums to the guitar and back, past the part between them.
  await press(page, "Control+Home", "Alt+ArrowUp", "Alt+ArrowUp", "Alt+ArrowUp");
  expect(await cursorOf(page)).toMatchObject({ partId: guitar });
  await press(page, "Alt+ArrowDown", "Control+Home");
  expect(await cursorOf(page)).toMatchObject({ partId: drums });
  const onDrums = middleOf(await cursorBox(page));
  await press(page, "Alt+ArrowUp", "Control+Home");
  expect(await cursorOf(page)).toMatchObject({ partId: guitar, at: "0" });

  // By the keyboard: one staff further is the drums.
  await press(page, "Shift+ArrowDown");
  expect(await cursorOf(page)).toMatchObject({ partId: drums });
  await expect(selection(page)).toHaveCount(1);
  const before = await scoreOf(page);
  await press(page, "Delete");
  let score = await scoreOf(page);
  expect(written(score, 0, 0)).toEqual(["0 4 rest", "1/4 4 s1:7"]);
  expect(written(score, 1, 0)).toEqual(written(before, 1, 0));
  expect(written(score, 1, 0)).toEqual(["0 4 n72", "1/4 4 n74"]);
  expect(written(score, 2, 0)).toEqual(["0 4 rest", "1/4 4 p38"]);
  await press(page, "Control+z");

  // By the mouse.
  await press(page, "Escape", "Control+Home", "Alt+ArrowUp", "Control+Home");
  expect(await cursorOf(page)).toMatchObject({ partId: guitar, at: "0" });
  await page.keyboard.down("Shift");
  await page.mouse.click(onDrums.x, onDrums.y);
  await page.keyboard.up("Shift");
  expect(await cursorOf(page)).toMatchObject({ partId: drums });
  await press(page, "Delete");
  score = await scoreOf(page);
  expect([0, 2].map((part) => written(score, part, 0)[0])).toEqual(["0 4 rest", "0 4 rest"]);
  expect(written(score, 1, 0)).toEqual(written(before, 1, 0));
  await synced(page);
  expect(errors).toEqual([]);
});
