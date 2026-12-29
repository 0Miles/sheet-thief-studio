// Flags on the page (#36; docs/spec/flags.md, section 4): their number in the toolbar, Shift+F8 and
// the toolbar's button taking the cursor to the next one, a box on a bar and a mark on a note in
// every view, clear of the reserved areas. Every key goes through the real keyboard; the page is
// read through `window.__studioTest` and the DOM only.
import { addPart, barsOf, createScore, cursorAt, insertBars, writeBeat } from "@studio/score-model";
import * as Y from "yjs";

import { type BrowserContextOptions, expect, type Page, test } from "./test";

import { overlaps } from "../src/overlay";
import { strings } from "../src/strings";
import { ADMIN, EDITOR } from "./environment";
import { cursorOf, drawn, loggedIn, openScore, pageErrors, scoreOf, seedScore, synced } from "./pages";

const text = strings.score.flags;

/** A phone held upright (the Browser pane's mobile preset): narrower than 768 px, touch, no fine pointer. */
const PHONE: BrowserContextOptions = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
/** A tablet's width, or a narrow desktop window: the wide Read view, which cannot be typed on. */
const TABLET: BrowserContextOptions = { viewport: { width: 900, height: 900 } };

const flagsOf = (page: Page) => page.evaluate(() => window.__studioTest!.flags());

/** Four quarters on the first string from the cursor on, in an empty bar of 4/4. */
async function typeQuarters(page: Page, frets: number[]): Promise<void> {
  for (const [index, fret] of frets.entries()) {
    if (index > 0) await page.keyboard.press("ArrowRight");
    await page.keyboard.press(String(fret));
  }
}

/** Make every bar one of 3/4, whatever is in it: what a member who filled them leaves with another who set the time signature at that moment. */
function shortenAll(doc: Y.Doc): void {
  for (const [, bar] of barsOf(doc)) bar.set("timeSig", { numerator: 3, denominator: 4 });
}

/** Give the music from the cursor's bar on 3/4 in the properties panel, open beside the score from the start. */
async function setThreeFour(page: Page): Promise<void> {
  const beats = page.locator('[data-bar-panel] input[name="numerator"]');
  await beats.fill("3");
  await beats.press("Enter");
  await page.locator("[data-scroller]").focus();
}

test("a bar two members made overfull is counted in the toolbar, and Shift+F8 and the toolbar's button take the cursor there", async ({ browser }) => {
  const id = seedScore({ title: "標記測試", owner: ADMIN.username, members: [{ username: EDITOR.username, role: "editor" }] });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const count = page.locator("[data-flag-count]");
  await expect(count).toHaveAttribute("data-count", "0");
  const { bars, parts } = await scoreOf(page);

  // The second bar is filled in 4/4 while another member gives it 3/4: what is written stays, and is flagged.
  const other = await loggedIn(browser, EDITOR);
  const otherErrors = pageErrors(other);
  await openScore(other, id);
  await page.context().setOffline(true);
  await expect(page.locator('[data-sync="offline"]')).toBeVisible();
  await page.keyboard.press("Control+ArrowRight");
  await typeQuarters(page, [5, 7, 8, 9]);
  await expect(count).toHaveAttribute("data-count", "0");
  await other.keyboard.press("Control+ArrowRight");
  await setThreeFour(other);
  await synced(other);
  await page.context().setOffline(false);
  await synced(page);
  await expect(count).toHaveAttribute("data-count", "1");
  await expect(count).toHaveText(text.count(1));
  expect(await flagsOf(page)).toEqual([{ kind: "overfull", partId: parts[0]!.id, barId: bars[1]!.id, voice: "0:0" }]);
  await expect(page.locator('[data-flag][data-kind="overfull"]')).toHaveCount(1);

  await page.keyboard.press("Control+ArrowLeft");
  expect(await cursorOf(page)).toMatchObject({ barId: bars[0]!.id });
  await page.keyboard.press("Shift+F8");
  expect(await cursorOf(page)).toMatchObject({ barId: bars[1]!.id, at: "0" });
  await expect(page.locator("[data-flag-stopped]")).toHaveText(text.kinds.overfull);
  // The only flag: Shift+F8 stays on it.
  await page.keyboard.press("Shift+F8");
  expect(await cursorOf(page)).toMatchObject({ barId: bars[1]!.id });

  await page.keyboard.press("Control+ArrowLeft");
  await expect(page.locator("[data-flag-stopped]")).toHaveCount(0);
  await page.getByRole("button", { name: text.next }).click();
  expect(await cursorOf(page)).toMatchObject({ barId: bars[1]!.id, at: "0" });
  // The score has the keyboard again.
  await page.keyboard.press("6");
  expect((await scoreOf(page)).parts[0]!.content[bars[1]!.id]!["0:0"]!.map((beat) => beat.notes.s1?.fret)).toEqual([6, 7, 8, 9]);
  await synced(page);
  expect(errors).toEqual([]);
  expect(otherErrors).toEqual([]);
});

test("the Read view draws the flags too", async ({ browser }) => {
  // Four quarters in a bar of 3/4, the first of them tied to nothing before it: no key makes such a tie now, two members at once may.
  const doc = new Y.Doc();
  createScore(doc, "看譜標記");
  const [barId] = insertBars(doc, { after: null, count: 1 });
  const partId = addPart(doc, { name: "吉他 1", kind: "fretted" });
  for (const at of ["0", "1/4", "1/2", "3/4"]) writeBeat(doc, { ...cursorAt(doc, partId, barId!), at }, { value: 4 }, { s1: { fret: 5, ...(at === "0" ? { tie: true } : {}) } });
  shortenAll(doc);
  const id = seedScore({ title: "看譜標記", owner: ADMIN.username, state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64") });

  const page = await loggedIn(browser, ADMIN, TABLET);
  const errors = pageErrors(page);
  await page.goto(`/scores/${id}`);
  await drawn(page);
  await expect(page.locator("main")).toHaveAttribute("data-view", "read");
  await expect(page.locator("[data-flag-count]")).toHaveAttribute("data-count", "2");
  expect((await flagsOf(page)).map((flag) => flag.kind)).toEqual(["overfull", "danglingTie"]);
  await expect(page.locator('[data-flag][data-kind="overfull"]')).toHaveCount(1);
  await expect(page.locator('[data-flag][data-kind="danglingTie"]')).toHaveCount(1);
  // No cursor to take anywhere.
  await expect(page.getByRole("button", { name: text.next })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a hammer-on with no note after it on its string is a dangling link, marked on its note, until the note after it is typed", async ({ browser }) => {
  const id = seedScore({ title: "搥弦標記", owner: ADMIN.username });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const { bars, parts } = await scoreOf(page);
  // Four quarters fill the first bar of 4/4; Shift+H on the last, Shift+D (a legato slide) on the third.
  await typeQuarters(page, [5, 7, 9, 7]);
  await page.keyboard.press("Shift+H");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Shift+D");
  const beats = (await scoreOf(page)).parts[0]!.content[bars[0]!.id]!["0:0"]!;
  expect(beats.map((beat) => beat.notes.s1)).toEqual([{ fret: 5 }, { fret: 7 }, { fret: 9, slideOut: "legato" }, { fret: 7, legato: true }]);
  // The slide goes on to the last beat; the hammer-on from the last beat has nothing after it, the next bar empty.
  await expect(page.locator("[data-flag-count]")).toHaveAttribute("data-count", "1");
  expect(await flagsOf(page)).toEqual([{ kind: "danglingLink", partId: parts[0]!.id, barId: bars[0]!.id, voice: "0:0", at: "3/4", noteKey: "s1" }]);
  await expect(page.locator('[data-flag][data-kind="danglingLink"]')).toHaveCount(1);
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.press("Shift+F8");
  expect(await cursorOf(page)).toMatchObject({ barId: bars[0]!.id, at: "3/4", line: 1 });
  await expect(page.locator("[data-flag-stopped]")).toHaveText(text.kinds.danglingLink);

  // A note on its string in the next bar: the hammer-on goes on to it, across the bar line.
  await page.keyboard.press("Control+ArrowRight");
  await page.keyboard.press("5");
  await expect(page.locator("[data-flag-count]")).toHaveAttribute("data-count", "0");
  await expect(page.locator('[data-flag][data-kind="danglingLink"]')).toHaveCount(0);
  expect(await flagsOf(page)).toEqual([]);
  await synced(page);
  expect(errors).toEqual([]);
});

/** Every flag drawn is clear of every reserved area, with the page scrolled to its top. */
async function clearOfReserved(page: Page, what: string): Promise<void> {
  const scroller = page.locator("[data-scroller]");
  await scroller.hover();
  await page.mouse.wheel(0, -100_000);
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(0);
  const areas = await Promise.all((await page.locator("[data-reserved]").all()).map((area) => area.boundingBox()));
  expect(areas.length).toBeGreaterThan(0);
  for (const kind of ["overfull", "danglingTie"]) {
    const marks = await Promise.all((await page.locator(`[data-flag][data-kind="${kind}"]`).all()).map((mark) => mark.boundingBox()));
    expect(marks.length, `${what}: ${kind}`).toBeGreaterThan(0);
    for (const mark of marks) for (const area of areas) expect(overlaps(mark!, area!), `${what}: ${kind} at ${JSON.stringify(mark)}`).toBe(false);
  }
}

test("scrolled to the top, no flag box and no flag mark covers a reserved area, in the edit view, the Read view and the narrow Read view", async ({ browser }) => {
  // In every bar, the bar under the mark among them: a note on the top string, the nearest to the
  // mark, tied with nothing before it there, then notes on the second string, so that the next
  // bar's tie has no note before it either. Four quarters in 3/4: each bar is overfull too.
  const doc = new Y.Doc();
  createScore(doc, "標記與保留區域");
  const barIds = insertBars(doc, { after: null, count: 12 });
  const partId = addPart(doc, { name: "吉他 1", kind: "fretted" });
  for (const barId of barIds) {
    for (const at of ["0", "1/4", "1/2", "3/4"]) {
      const cursor = { ...cursorAt(doc, partId, barId), at };
      writeBeat(doc, cursor, { value: 4 }, at === "0" ? { s1: { fret: 5, tie: true } } : { s2: { fret: 7 } });
    }
  }
  shortenAll(doc);
  const id = seedScore({ title: "標記與保留區域", owner: ADMIN.username, state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64") });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await expect(page.locator("[data-reserved]")).not.toHaveCount(0);
  const flags = await flagsOf(page);
  expect(flags.filter((flag) => flag.kind === "overfull")).toHaveLength(barIds.length);
  expect(flags.filter((flag) => flag.kind === "danglingTie").map((flag) => "noteKey" in flag && flag.noteKey)).toEqual(barIds.map(() => "s1"));
  await expect(page.locator("[data-flag-count]")).toHaveAttribute("data-count", String(2 * barIds.length));
  await clearOfReserved(page, "the edit view");

  const reader = await loggedIn(browser, ADMIN, TABLET);
  const readerErrors = pageErrors(reader);
  await reader.goto(`/scores/${id}`);
  await drawn(reader);
  await expect(reader.locator("main")).toHaveAttribute("data-view", "read");
  await expect(reader.locator("[data-reserved]")).not.toHaveCount(0);
  await clearOfReserved(reader, "the Read view");

  // A phone shows the first part unless told more: the score's only one, more than 10 bars, so the mark is drawn.
  const phone = await loggedIn(browser, ADMIN, PHONE);
  const phoneErrors = pageErrors(phone);
  await phone.goto(`/scores/${id}`);
  await drawn(phone);
  await expect(phone.locator('main[data-layout="narrow"]')).toBeVisible();
  await expect(phone.locator("[data-reserved]")).not.toHaveCount(0);
  await clearOfReserved(phone, "the narrow Read view");
  expect(errors).toEqual([]);
  expect(readerErrors).toEqual([]);
  expect(phoneErrors).toEqual([]);
});
