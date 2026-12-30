// The marks drawn on the page are clicked as in MuseScore (docs/spec/views.md, 2.1 and 2.2;
// docs/spec/commands.md, 4.1): a real mouse on the ink alphaTab drew, over a score with every kind of
// mark there is. Where each is drawn is read from the box around it once the keyboard selected it.
import { isBarMark, type MarkKind } from "@studio/score-model";

import { EVERY_MARK } from "../../../packages/score-render/tests/fixtures/everyMark";
import { strings } from "../src/strings";
import { ADMIN, EDITOR } from "./environment";
import { beatsIn, type Box, createPhrase, cursorOf, drawn, loggedIn, markSelected, middleOf, openPhrase, openScore, pageErrors, press, runName, scoreOf, seedMarks, synced } from "./pages";
import { expect, type Page, test } from "./test";

/** Those drawn as a line: they are clicked on it, not in the middle of their box. */
const LINES: ReadonlySet<MarkKind> = new Set(["tie", "slur", "hairpin", "legato", "bend", "slideIn", "slideOut"]);

/** A point of the ink of a mark, in one of its boxes: on the longest line drawn inside it, else its middle. */
async function inkIn(page: Page, kind: MarkKind, box: Box): Promise<{ x: number; y: number }> {
  // A bracket over bars has nothing in its middle but its line, at the top.
  if (!LINES.has(kind)) return { x: middleOf(box).x, y: kind === "voltas" ? box.y + 3 : middleOf(box).y };
  const lineIn = (within: Box) => {
    const lines = [...document.querySelectorAll<SVGPathElement>("[data-ready] path")].map((path) => {
      const [length, onScreen] = [path.getTotalLength(), path.getScreenCTM()!];
      const spread = (places: number[]) => (places.length === 0 ? 0 : Math.max(...places) - Math.min(...places));
      const points = Array.from({ length: 101 }, (_, index) => path.getPointAtLength((length * index) / 100).matrixTransform(onScreen));
      const inside = points.filter(({ x, y }) => x > within.x + 1 && y > within.y && x < within.x + within.width - 1 && y < within.y + within.height);
      return { points: inside, whole: inside.length === points.length, reach: spread(inside.map(({ x }) => x)) + spread(inside.map(({ y }) => y)) };
    });
    // One that is all in the box, before a piece of one that goes on beside it: an arc over several notes.
    const [line] = lines.filter(({ reach }) => reach > 0).sort((a, b) => Number(b.whole) - Number(a.whole) || b.reach - a.reach);
    // Not in the middle, where another arc may cross it.
    const point = line?.points[Math.floor(line.points.length * 0.2)];
    return point === undefined ? null : { x: point.x, y: point.y };
  };
  // A system just scrolled to is painted a moment later.
  return (await page.waitForFunction(lineIn, box, { timeout: 5_000 })).jsonValue() as Promise<{ x: number; y: number }>;
}

/**
 * Go with the keyboard through the marks of every staff, and hand on the first two of each kind on a
 * staff; those of the bars are on every staff, and once is enough. How many kinds there were.
 */
async function goThrough(page: Page, each: (kind: MarkKind, boxes: Box[]) => Promise<void>): Promise<number> {
  const seen = new Set<MarkKind>();
  await press(page, "Control+Home", ...Array<string>(12).fill("Alt+ArrowUp"));
  for (const { id, staves } of EVERY_MARK.parts) {
    for (const staff of staves.keys()) {
      const onStaff = async () => {
        const at = (await cursorOf(page))!;
        return at.partId === id && at.voice === `${staff}:0`;
      };
      while (!(await onStaff())) await press(page, "Alt+ArrowDown");
      const here = new Map<MarkKind, number>();
      for (let last = ""; ; ) {
        await page.keyboard.press("BracketRight");
        const [now, cursor] = [await markSelected(page), await cursorOf(page)];
        const place = JSON.stringify([now?.kind, now?.boxes, cursor]);
        if (place === last) break;
        last = place;
        if (now === null) continue;
        const count = here.get(now.kind) ?? 0;
        if (count === 2 || (count === 0 && seen.has(now.kind) && isBarMark(now.kind))) continue;
        await each(now.kind, now.boxes);
        here.set(now.kind, count + 1);
        seen.add(now.kind);
      }
      await press(page, "Control+Home");
    }
  }
  return seen.size;
}

test("every kind of mark is selected by a click on its ink, at scale 1 and another, on each system it is on", async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await loggedIn(browser, ADMIN, { viewport: { width: 1280, height: 1000 } });
  const errors = pageErrors(page);
  const id = seedMarks("點記號");
  await openScore(page, id);
  const before = await scoreOf(page);
  /** At each scale, the kinds of which one goes over the end of a system. */
  const scales: [number, MarkKind[]][] = [[1, ["tie", "hairpin"]], [0.75, ["palmMute"]]];
  for (const [scale, over] of scales) {
    if (scale !== 1) {
      await page.getByLabel(strings.score.display.zoom).selectOption({ label: strings.score.display.scale(scale) });
      await drawn(page);
    }
    /** The kinds clicked on more than one system. */
    const broken = new Set<MarkKind>();
    const seen = await goThrough(page, async (kind, boxes) => {
      for (const index of boxes.keys()) {
        await page.locator("[data-mark]").nth(index).scrollIntoViewIfNeeded();
        const box = (await markSelected(page))!.boxes[index]!;
        const { x, y } = await inkIn(page, kind, box);
        // Nothing selected first: what is after the click is of the click. The page goes back to the
        // cursor then, which may be on another system.
        const scroller = page.locator("[data-scroller]");
        const top = await scroller.evaluate((element) => element.scrollTop);
        await page.keyboard.press("Escape");
        await scroller.evaluate((element, to) => (element.scrollTop = to), top);
        expect(await markSelected(page)).toBeNull();
        await page.mouse.click(x, y);
        const now = await markSelected(page);
        expect(now?.kind, `${kind} at ${JSON.stringify(box)}, scale ${scale}`).toBe(kind);
        expect(now!.boxes).toHaveLength(boxes.length);
        if (new Set(boxes.map((each) => Math.round(each.y / 100))).size > 1) broken.add(kind);
      }
    });
    expect(seen).toBe(37);
    expect([...broken]).toEqual(expect.arrayContaining(over));
  }
  // Only selected: nothing changed.
  expect(await scoreOf(page)).toEqual(before);
  await synced(page);
  expect(errors).toEqual([]);
});

/** Click the first mark of a kind on the staff the cursor is on, on its ink. */
async function clickFirst(page: Page, kind: MarkKind): Promise<void> {
  await page.keyboard.press("Control+Home");
  for (let tries = 0; (await markSelected(page))?.kind !== kind; tries++) {
    if (tries === 60) throw new Error(`no ${kind} on this staff`);
    await page.keyboard.press("BracketRight");
  }
  const at = await inkIn(page, kind, (await markSelected(page))!.boxes[0]!);
  await page.keyboard.press("Escape");
  await page.mouse.click(at.x, at.y);
  expect((await markSelected(page))?.kind).toBe(kind);
}

/**
 * How many points inside the areas nothing may cover are inside a box round the mark selected, or on
 * its line: looked for on a grid of a pixel, as the box goes round such an area.
 */
function markOverReserved(page: Page): Promise<number> {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll<SVGPathElement>("[data-mark]")];
    return [...document.querySelectorAll("[data-reserved]")].reduce((count, area) => {
      const { left, top, right, bottom } = area.getBoundingClientRect();
      for (let x = left; x <= right; x++)
        for (let y = top; y <= bottom; y++)
          if (boxes.some((box) => {
            const point = new DOMPoint(x, y).matrixTransform(box.getScreenCTM()!.inverse());
            return box.isPointInFill(point) || box.isPointInStroke(point);
          })) count += 1;
      return count;
    }, 0);
  });
}

test("the box round a mark is whole at every zoom, and never over the renderer's own mark", async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await loggedIn(browser, ADMIN, { viewport: { width: 1280, height: 1000 } });
  const errors = pageErrors(page);
  await openScore(page, seedMarks("記號的框"));
  for (const scale of [0.5, 2]) {
    await page.getByLabel(strings.score.display.zoom).selectOption({ label: strings.score.display.scale(scale) });
    await drawn(page);
    await expect(page.locator("[data-reserved]")).toHaveCount(1);
    await goThrough(page, async (kind, boxes) => {
      expect(await markOverReserved(page), `${kind}, scale ${scale}`).toBe(0);
      for (const { width, height } of boxes) expect(Math.min(width, height), `${kind}, scale ${scale}`).toBeGreaterThan(3);
    });
  }
  expect(errors).toEqual([]);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the line of the box stands out from the page, in the ${colorScheme} theme (WCAG 1.4.11: 3 to 1)`, async ({ browser }) => {
    const page = await loggedIn(browser, ADMIN, { colorScheme });
    await openScore(page, seedMarks("記號框的顏色"));
    await press(page, "Control+Home", "BracketRight");
    const contrast = await page.locator("[data-mark]").first().evaluate((box) => {
      const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
      const luminance = (color: string) => {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((part) => part / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const under = (element: Element): string => {
        const { backgroundColor } = getComputedStyle(element);
        return backgroundColor === "rgba(0, 0, 0, 0)" && element.parentElement ? under(element.parentElement) : backgroundColor;
      };
      const [line, back] = [luminance(getComputedStyle(box).stroke), luminance(under(box))];
      return (Math.max(line, back) + 0.05) / (Math.min(line, back) + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(3);
  });
}

/** The beats of the first bar of the first part. */
const firstBar = async (page: Page) => beatsIn(await scoreOf(page), 0, 0);

test("Delete takes away the mark selected and nothing else, an undo brings it back selected, a tile puts another in its place, and only who selected it sees it", async ({ browser }) => {
  const id = seedMarks("改記號");
  const [page, viewer] = [await loggedIn(browser, ADMIN), await loggedIn(browser, EDITOR)];
  const errors = [pageErrors(page), pageErrors(viewer)];
  await openScore(page, id);
  await openScore(viewer, id);
  const before = await scoreOf(page);
  await press(page, "Control+Home", ...Array<string>(9).fill("Alt+ArrowUp"));

  await clickFirst(page, "dynamic");
  await expect(page.locator('[data-properties-section="beat"]')).toBeInViewport();
  const { dynamic, ...rest } = (await firstBar(page))[0]!;
  expect(dynamic).toBe("f");
  await page.locator('[data-properties-section="beat"] [data-properties-row="dynamics"] button').first().click();
  expect((await firstBar(page))[0]).toEqual({ ...rest, dynamic: "pp" });
  expect((await markSelected(page))?.kind).toBe("dynamic");
  await page.keyboard.press("Delete");
  expect(await markSelected(page)).toBeNull();
  expect((await firstBar(page))[0]).toEqual(rest);
  await press(page, "Control+z");
  expect((await markSelected(page))?.kind).toBe("dynamic");
  await press(page, "Control+z");
  expect(await scoreOf(page)).toEqual(before);
  await synced(page);

  // Another member sees the cursor on the beat, not the mark.
  await expect(viewer.locator("[data-peer-cursor]")).toHaveCount(1);
  expect(await markSelected(viewer)).toBeNull();

  // Another click, though no bar is there, a move and input mode end it.
  const { x, y } = (await page.locator("[data-ready]").boundingBox())!;
  await page.mouse.click(x + 3, y + 3);
  expect(await markSelected(page)).toBeNull();
  await clickFirst(page, "dynamic");
  await page.keyboard.press("ArrowRight");
  expect(await markSelected(page)).toBeNull();
  await clickFirst(page, "legato");
  await page.keyboard.press("n");
  expect(await markSelected(page)).toBeNull();
  await page.keyboard.press("n");

  // Every bar has a time signature: it stays, and the page says so.
  await clickFirst(page, "timeSig");
  await page.keyboard.press("Delete");
  await expect(page.locator(".score__notice")).toContainText(strings.score.hints.timeSigStays);
  expect(await scoreOf(page)).toEqual(before);

  // A Viewer selects too, and changes nothing.
  await press(viewer, "Control+Home", ...Array<string>(9).fill("Alt+ArrowUp"));
  await clickFirst(viewer, "text");
  await press(viewer, "Delete", "Enter");
  await expect(viewer.locator("[data-text-entry]")).toHaveCount(0);
  expect((await markSelected(viewer))?.kind).toBe("text");
  expect(await scoreOf(viewer)).toEqual(before);
  expect(errors.flat()).toEqual([]);
});

test("a double click on a text, or a lyric, opens its box; a tap selects as a click does", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, seedMarks("點兩下記號"));
  await press(page, "Control+Home", ...Array<string>(9).fill("Alt+ArrowUp"));
  // A finger on a computer's screen: with Playwright's own the page is a tablet's, to read only.
  const screen = await page.context().newCDPSession(page);
  await screen.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await clickFirst(page, "text");
  const text = middleOf((await markSelected(page))!.boxes[0]!);
  await page.keyboard.press("Escape");
  await screen.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [text] });
  await screen.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect((await markSelected(page))?.kind).toBe("text");
  await page.mouse.dblclick(text.x, text.y);
  const entry = page.locator("[data-text-entry]");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("Am");
  await page.keyboard.press("Escape");
  while ((await cursorOf(page))!.partId !== "voice") await page.keyboard.press("Alt+ArrowDown");
  await clickFirst(page, "lyric");
  const lyric = middleOf((await markSelected(page))!.boxes[0]!);
  await page.mouse.dblclick(lyric.x, lyric.y);
  await expect(page.locator("[data-lyric-entry]")).toBeFocused();
  await expect(page.locator("[data-lyric-entry]")).toHaveValue("Hel-");
  expect(errors).toEqual([]);
});

test("in the phrase editor too a click on a mark selects it, and Delete takes it away", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openPhrase(page, await createPhrase(page, runName("點樂句的記號")));
  // Two notes, the first hammered on to the second.
  await press(page, "n", "5", "ArrowRight", "7", "Escape", "Home", "Shift+H");
  const frets = async () => (await firstBar(page)).map((beat) => Object.values(beat.notes));
  expect(await frets()).toEqual([[{ fret: 5, legato: true }], [{ fret: 7 }]]);
  await clickFirst(page, "legato");
  await page.keyboard.press("Backspace");
  expect(await markSelected(page)).toBeNull();
  expect(await frets()).toEqual([[{ fret: 5 }], [{ fret: 7 }]]);
  expect(errors).toEqual([]);
});
