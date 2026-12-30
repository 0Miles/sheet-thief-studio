// Importing a file as a new score on / (#70; docs/spec/import-export.md, section 2): the file is
// read in the browser, its import report shown, and once confirmed the server makes the score and
// it opens. The samples are those of score-render's round-trip test.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import type { BeatJSON, ScoreJSON } from "@studio/score-model";

import { GP7_SAMPLE } from "../../../packages/score-render/tests/fixtures/samples";
import { strings } from "../src/strings";
import { accountsFor, beatsIn, drawn, logInFromStart, pageErrors, scoreOf, storedAs, wordsDrawn } from "./pages";
import { expect, type Page, test } from "./test";

const text = strings.importScore;
const fixture = (name: string) => fileURLToPath(new URL(`../../../packages/score-render/tests/fixtures/${name}`, import.meta.url));

/** Choose a file to import, as the button on / does. */
async function choose(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await page.getByLabel(strings.home.importFile).setInputFiles(file);
}

test("the GP7 sample imported on / shows its report, and once confirmed opens as a new score with its parts and bars", async ({ page }) => {
  const errors = pageErrors(page);
  const { account } = accountsFor(test.info());
  await logInFromStart(page, account("import", "匯入者"));
  await expect(page.getByRole("button", { name: strings.home.importScore, exact: true })).toBeVisible();

  await choose(page, fixture("round-trip.gp"));
  const dialog = page.getByRole("dialog", { name: text.title });
  await expect(dialog.getByText(text.summary(GP7_SAMPLE.parts.length, GP7_SAMPLE.bars.length))).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole("region", { name: text.reportTitle })).toContainText(text.nothingLost);
  // Nothing is made before it is confirmed.
  expect((await (await page.request.get("/api/scores")).json()).scores).toEqual([]);

  await dialog.getByRole("button", { name: text.create }).click();
  await expect(page).toHaveURL(/\/scores\/[0-9a-f-]{36}$/);
  await drawn(page);
  const score = await scoreOf(page);
  expect(score.title).toBe(GP7_SAMPLE.title);
  expect(score.parts.map(({ name, kind }) => ({ name, kind }))).toEqual(GP7_SAMPLE.parts.map(({ name, kind }) => ({ name, kind })));
  expect(score.bars).toHaveLength(GP7_SAMPLE.bars.length);

  // Its row has the file's title and artist, and / lists it as mine.
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  await storedAs(page, id, { title: GP7_SAMPLE.title, artist: GP7_SAMPLE.artist ?? null });
  await page.goto("/");
  await expect(page.getByRole("link").filter({ has: page.getByText(GP7_SAMPLE.title, { exact: true }) })).toBeVisible();
  expect(errors).toEqual([]);
});

test("what a file cannot keep is listed with its bars before anything is made; a file that is no score says so, and nothing is made", async ({ page }) => {
  const errors = pageErrors(page);
  const { account } = accountsFor(test.info());
  await logInFromStart(page, account("report", "看報告的人"));

  // The MusicXML sample has a segno, a coda and a D.S.: jumps the score has not.
  await choose(page, fixture("round-trip.musicxml"));
  const dialog = page.getByRole("dialog", { name: text.title });
  const jump = dialog.locator('[data-loss="jump"]');
  await expect(jump).toContainText(text.losses.jump, { timeout: 30_000 });
  await expect(jump).toContainText(text.times(2, [3, 4]));
  await dialog.getByRole("button", { name: text.cancel }).click();
  await expect(dialog).toBeHidden();

  await choose(page, { name: "notes.gp", mimeType: "application/octet-stream", buffer: Buffer.from("not a score at all") });
  await expect(dialog.getByRole("alert")).toHaveText(text.failures.unreadable, { timeout: 30_000 });
  await expect(dialog.getByRole("button", { name: text.create })).toHaveCount(0);
  await dialog.getByRole("button", { name: text.close }).first().click();
  await expect(dialog).toBeHidden();

  expect((await (await page.request.get("/api/scores")).json()).scores).toEqual([]);
  await expect(page).toHaveURL("/");
  expect(errors).toEqual([]);
});

/** A quarter on the first string of a TAB, with these verses. */
const quarter = (fret: number, verses: readonly string[]) =>
  `<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><technical><string>1</string><fret>${fret}</fret></technical></notations>${verses
    .map((syllable, index) => (syllable === "" ? "" : `<lyric number="${index + 1}"><syllabic>${syllable.endsWith("-") ? "begin" : "single"}</syllabic><text>${syllable.replace("-", "")}</text></lyric>`))
    .join("")}</note>`;
const chordSymbol = (root: string, kind: string, more = "") => `<harmony><root><root-step>${root}</root-step></root><kind>${kind}</kind>${more}</harmony>`;
const STRINGS_OF_GUITAR = ["E2", "A2", "D3", "G3", "B3", "E4"].map((pitch, index) => `<staff-tuning line="${index + 1}"><tuning-step>${pitch[0]}</tuning-step><tuning-octave>${pitch[1]}</tuning-octave></staff-tuning>`).join("");
/** A diagram of x32010. */
const FRAME = `<frame><frame-strings>6</frame-strings><frame-frets>4</frame-frets>${[[5, 3], [4, 2], [3, 0], [2, 1], [1, 0]].map(([string, fret]) => `<frame-note><string>${string}</string><fret>${fret}</fret></frame-note>`).join("")}</frame>`;

/** A song of a guitar: chords, one with its diagram and one a sixteenth before its note, and five verses. */
const SONG = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>Verses</work-title></work>
<part-list><score-part id="P1"><part-name>Guitar</part-name><midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>26</midi-program></midi-instrument></score-part></part-list>
<part id="P1"><measure number="1">
<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>${STRINGS_OF_GUITAR}</staff-details></attributes>
${chordSymbol("C", "major", FRAME)}${quarter(3, ["Hel-", "one", "uno", "eins", "un"])}
${chordSymbol("A", "minor-seventh")}${quarter(5, ["lo", "two", "dos", "zwei", "deux"])}
${quarter(7, ["月", "", "tres"])}
${chordSymbol("G", "major", "<bass><bass-step>B</bass-step></bass>").replace("</harmony>", "<offset>-1</offset></harmony>")}${quarter(8, ["", "four"])}
</measure></part></score-partwise>`;

/** The chord and the verses of each beat written in the first bar of the first part. */
const wordsOf = (score: ScoreJSON): Partial<BeatJSON>[] =>
  beatsIn(score, 0, 0).map(({ chord, lyric, lyric2, lyric3, lyric4 }) => JSON.parse(JSON.stringify({ chord, lyric, lyric2, lyric3, lyric4 })) as Partial<BeatJSON>);

test("the chords and the verses of a file are kept, what is not is told; exported as Guitar Pro 7 and imported again they are the same", async ({ page }) => {
  const errors = pageErrors(page);
  const { account } = accountsFor(test.info());
  await logInFromStart(page, account("words", "匯入歌詞的人"));
  await choose(page, { name: "verses.musicxml", mimeType: "application/xml", buffer: Buffer.from(SONG) });
  const dialog = page.getByRole("dialog", { name: text.title });
  // The fifth verse, and the chord that is not at the start of a beat.
  await expect(dialog.locator('[data-loss="lyricLines"]')).toContainText(text.losses.lyricLines, { timeout: 30_000 });
  await expect(dialog.locator('[data-loss="chord"]')).toContainText(text.losses.chord);
  await expect(dialog.locator("[data-loss]")).toHaveCount(2);
  await dialog.getByRole("button", { name: text.create }).click();
  await expect(page).toHaveURL(/\/scores\/[0-9a-f-]{36}$/);
  await drawn(page);
  const words = wordsOf(await scoreOf(page));
  expect(words).toEqual([
    { chord: { name: "C", diagram: { frets: [0, 1, 0, 2, 3, -1], firstFret: 1 } }, lyric: "Hel-", lyric2: "one", lyric3: "uno", lyric4: "eins" },
    { chord: { name: "Am7" }, lyric: "lo", lyric2: "two", lyric3: "dos", lyric4: "zwei" },
    { lyric: "月", lyric3: "tres" },
    { chord: { name: "G/B" }, lyric2: "four" },
  ]);
  for (const shown of ["Am7", "G/B", "Hel-", "月", "four", "zwei"]) await expect(wordsDrawn(page, shown)).toBeVisible();

  await page.locator("[data-export-menu]").click();
  const downloading = page.waitForEvent("download");
  await page.locator('[data-export="gp7"]').click();
  const file = await (await downloading).path();
  const url = page.url();
  await page.goto("/");
  await choose(page, { name: "verses.gp", mimeType: "application/octet-stream", buffer: await readFile(file) });
  await expect(dialog.getByRole("region", { name: text.reportTitle })).toContainText(text.nothingLost, { timeout: 30_000 });
  await dialog.getByRole("button", { name: text.create }).click();
  await expect(page).toHaveURL(/\/scores\/[0-9a-f-]{36}$/);
  expect(page.url()).not.toBe(url);
  await drawn(page);
  expect(wordsOf(await scoreOf(page))).toEqual(words);
  expect(errors).toEqual([]);
});
