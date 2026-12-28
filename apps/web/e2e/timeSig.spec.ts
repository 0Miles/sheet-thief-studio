// Another time signature divides the music into other bars (docs/spec/commands.md, section 6): from
// the palette and the properties panel, on strings, drums and a staff at once, back again, undone,
// and in the phrase editor.
import { addPart, createScore, cursorAt, DRUM_PIECES, insertBars, type NoteJSON, PART_PRESETS, type TypedDuration, writeBeat } from "@studio/score-model";
import * as Y from "yjs";

import { strings } from "../src/strings";
import { ADMIN } from "./environment";
import { expect, type Page, test } from "./test";
import { allFull, chosen, createPhrase, cursorOf, drawn, loggedIn, openPhrase, openScore, pageErrors, press, runName, scoreOf, seedScore, synced, written } from "./pages";

const HALF: TypedDuration = { value: 2 };
const QUARTER: TypedDuration = { value: 4 };
const EIGHTH: TypedDuration = { value: 8 };

/** Three bars of 4/4 in strings, drums and a staff: 3/4 puts a barline in the middle of a half note of the strings, one of the bass drum and a whole one of the staff. */
function threeParts(): string {
  const doc = new Y.Doc();
  createScore(doc, "改拍號");
  const barIds = insertBars(doc, { after: null, count: 3 });
  const write = (partId: string, beats: readonly (readonly [bar: number, at: string, duration: TypedDuration, notes: Record<string, NoteJSON>])[], voice = "0:0") => {
    for (const [bar, at, duration, notes] of beats) writeBeat(doc, { ...cursorAt(doc, partId, barIds[bar]!), voice, at }, duration, notes);
  };
  write(addPart(doc, { name: "吉他 1", kind: "fretted" }), [
    [0, "0", QUARTER, { s2: { fret: 1 } }],
    [0, "1/4", QUARTER, { s2: { fret: 3 } }],
    [0, "1/2", HALF, { s1: { fret: 5 }, s2: { fret: 5 } }],
    [1, "0", QUARTER, { s1: { fret: 7 } }],
    [1, "1/4", { value: 4, dots: 1 }, { s1: { fret: 8 } }],
    [1, "5/8", { value: 4, dots: 1 }, { s1: { fret: 10 } }],
  ]);
  const [kick, snare, hat] = [DRUM_PIECES.kick, DRUM_PIECES.snare, DRUM_PIECES.hiHatClosed].map(({ id }) => `p${id}`) as [string, string, string];
  const drums = addPart(doc, { name: "鼓 1", kind: "percussion" });
  write(drums, [0, 1].flatMap((bar) => ["0", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8"].map((at, index) => [bar, at, EIGHTH, { [hat]: {}, ...(index % 4 === 2 && { [snare]: {} }) }] as const)));
  write(drums, [0, 1].flatMap((bar) => ["0", "1/2"].map((at) => [bar, at, HALF, { [kick]: {} }] as const)), "0:1");
  write(addPart(doc, { name: "旋律", ...PART_PRESETS.vocals }), [
    [0, "0", { value: 1 }, { n72: { spell: "C" } }],
    [1, "0", HALF, { n76: { spell: "E" } }],
    [1, "1/2", HALF, { n74: { spell: "D" } }],
  ]);
  return seedScore({ title: "改拍號", owner: ADMIN.username, state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64") });
}

const signatures = async (page: Page) => (await scoreOf(page)).bars.map(({ timeSig }) => `${timeSig.numerator}/${timeSig.denominator}`);

/** The time signature in the panel of the bar. */
async function setInPanel(page: Page, numerator: number): Promise<void> {
  const field = page.locator('[data-bar-panel] input[name="numerator"]');
  await field.fill(String(numerator));
  await field.press("Enter");
}

test("3/4 from the palette divides the music of every part into other bars, tied over the new barlines; 4/4 in the panel puts it back, and so does undo", async ({ browser }) => {
  const id = threeParts();
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  const before = await scoreOf(page);

  await press(page, "F9");
  await page.locator('[data-palette] [data-palette-section="timeSigs"] summary').click();
  await page.locator('[data-palette] [data-tile="time-3-4"]').click();
  expect(await signatures(page)).toEqual(["3/4", "3/4", "3/4", "3/4"]);
  await allFull(page);
  const divided = await scoreOf(page);
  const bars = (part: number) => [0, 1, 2, 3].map((bar) => written(divided, part, bar));
  expect(bars(0)).toEqual([
    ["0 4 s2:1", "1/4 4 s2:3", "1/2 4 s1:5+s2:5"],
    ["0 4 ~s1:5+~s2:5", "1/4 4 s1:7", "1/2 4 s1:8"],
    ["0 8 ~s1:8", "1/8 4. s1:10"],
    [],
  ]);
  expect(bars(1).map((beats) => beats.length)).toEqual([6, 6, 4, 0]);
  expect([0, 1, 2, 3].map((bar) => written(divided, 1, bar, "0:1"))).toEqual([["0 2 p36", "1/2 4 p36"], ["0 4 ~p36", "1/4 2 p36"], ["0 2 p36"], []]);
  expect(bars(2)).toEqual([["0 2 n72", "1/2 4 ~n72"], ["0 4 ~n72", "1/4 2 n76"], ["0 2 n74"], []]);
  await synced(page);

  await setInPanel(page, 4);
  await expect.poll(() => signatures(page)).toEqual(["4/4", "4/4", "4/4"]);
  expect((await scoreOf(page)).parts).toEqual(before.parts);
  await page.locator("[data-scroller]").focus();
  await press(page, "Control+z");
  expect(await scoreOf(page)).toEqual(divided);
  await press(page, "Control+z");
  expect(await scoreOf(page)).toEqual(before);
  await press(page, "Control+y");
  expect(await scoreOf(page)).toEqual(divided);
  await synced(page);
  await page.reload();
  await drawn(page);
  expect(await scoreOf(page)).toEqual(divided);
  expect(errors).toEqual([]);
});

test("the cursor stays on its music; a tuplet a new barline would cross refuses it, and the page says why", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, threeParts());
  await press(page, "Control+ArrowRight", "ArrowRight");
  const { bars } = await scoreOf(page);
  expect(await cursorOf(page)).toMatchObject({ barId: bars[1]!.id, at: "1/4" });
  await setInPanel(page, 2);
  await expect.poll(() => signatures(page)).toEqual(["4/4", "2/4", "2/4", "2/4", "2/4"]);
  expect(await cursorOf(page)).toMatchObject({ barId: bars[1]!.id, at: "1/4" });
  await page.locator("[data-scroller]").focus();
  await press(page, "Control+z");
  expect(await signatures(page)).toEqual(["4/4", "4/4", "4/4"]);

  // Five in the time of the half note on the third beat: a bar of 7/16 ends in it, and not in its middle.
  await press(page, "Control+Home", "ArrowRight", "ArrowRight", "Control+5");
  const before = await scoreOf(page);
  await page.locator('[data-bar-panel] input[name="numerator"]').fill("7");
  await page.locator('[data-bar-panel] select[name="denominator"]').selectOption({ label: strings.newScore.beatUnits[16] });
  await page.locator('[data-bar-panel] input[name="numerator"]').press("Enter");
  await expect(page.getByText(strings.score.hints.notDivisible)).toBeVisible();
  expect((await scoreOf(page)).parts).toEqual(before.parts);
  await expect(page.locator('[data-bar-panel] input[name="numerator"]')).toHaveValue("4");
  await expect(chosen(page.locator('[data-bar-panel] select[name="denominator"]'))).toHaveText(strings.newScore.beatUnits[4]);
  expect(errors).toEqual([]);
});

test("a phrase is divided into other bars as well", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openPhrase(page, await createPhrase(page, runName("樂句拍號")));
  await press(page, "n", "6", "3", "ArrowRight", "5", "ArrowRight", "7", "Escape");
  await setInPanel(page, 3);
  await expect.poll(async () => (await signatures(page))[0]).toBe("3/4");
  await allFull(page);
  await expect(page.locator('[data-save="saved"]')).toBeVisible();
  expect(errors).toEqual([]);
});
