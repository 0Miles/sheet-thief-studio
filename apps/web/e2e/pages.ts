// Helpers for the end-to-end tests that go through the real pages: logging in, creating a score,
// opening it and reading it, and collecting the errors a page throws or logs.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

import { type Browser, type BrowserContextOptions, type ConsoleMessage, expect, type Locator, type Page, test, type TestInfo } from "@playwright/test";
import type { Role } from "@studio/contracts";
import { barLength, type BarsFragment, type BeatJSON, blankFragment, type Cursor, filledBeats, jsonToDoc, lengthOf, type MarkKind, type NewPart, PART_PRESETS, positionOf, type ScoreJSON } from "@studio/score-model";
import * as Y from "yjs";

import { EVERY_MARK } from "../../../packages/score-render/tests/fixtures/everyMark";
import { strings } from "../src/strings";
import { ADMIN, EDITOR, RECOGNIZER_URL, SERVER_ENV } from "./environment";

/** An answer the test expects the server to refuse: the browser logs it as an error, which it is not here. */
export interface Refusal {
  status: number;
  /** The end of the URL of the request. */
  path: string;
}

/**
 * Every error the page throws or logs, collected for the test to assert there are none. The
 * browser logs each refused call too: those in `refused` (by default the 401 of GET /api/me, how
 * the page learns that nobody is logged in) are what the test expects, not errors.
 */
export function pageErrors(page: Page, refused: Refusal[] = [{ status: 401, path: "/api/me" }]): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const url = message.location().url;
    const expected = refused.some(({ status, path }) => message.text().includes(String(status)) && url.endsWith(path));
    if (expected) return;
    // Firefox gives an object logged as `JSHandle@object`: the entry is written out once its
    // arguments have been read from the page, with where it was logged from.
    const index = errors.push(message.text()) - 1;
    void describe(message).then((described) => (errors[index] = described));
  });
  return errors;
}

/** A console message as its arguments read in the page, and the script and line that logged it. */
async function describe(message: ConsoleMessage): Promise<string> {
  const { url, lineNumber, columnNumber } = message.location();
  const where = url ? ` (at ${url}:${lineNumber}:${columnNumber})` : "";
  try {
    const args = await Promise.all(
      message.args().map((arg) =>
        arg.evaluate((value) => {
          if (value instanceof Error) return `${value.name}: ${value.message}`;
          if (typeof value !== "object" || value === null) return String(value);
          try {
            return JSON.stringify(value) ?? String(value);
          } catch {
            return Object.prototype.toString.call(value);
          }
        }),
      ),
    );
    return `${args.join(" ")}${where}`;
  } catch {
    // The page is gone: what Playwright gave is all there is.
    return `${message.text()}${where}`;
  }
}

export async function logIn(page: Page, username: string, password: string): Promise<void> {
  await page.getByLabel(strings.login.username).fill(username);
  await page.getByLabel(strings.login.password).fill(password);
  await page.getByRole("button", { name: strings.login.submit }).click();
}

/** How a test logs in: `thumbnails` for the library as someone new to it finds it, each score with the start of its music. */
export interface LoginOptions {
  thumbnails?: boolean;
}

/** Log in as this account from /login, and land on `/`. */
export async function logInFromStart(page: Page, account: { username: string; password: string }, { thumbnails = false }: LoginOptions = {}): Promise<void> {
  await page.goto("/login");
  // The list, unless the test is about the thumbnails, which `/` else reads and draws one after the
  // other for as long as one stays there: every test would pay for them, and one that goes on
  // meanwhile has Firefox and WebKit drop a request and log it as an error of the page.
  if (!thumbnails) await page.evaluate(() => localStorage.setItem("studio:library-view", JSON.stringify("list")));
  await logIn(page, account.username, account.password);
  await expect(page).toHaveURL("/");
  // Until the page has its lists: a test that goes on to another address before then has Firefox
  // abort the page's requests for them (NS_BINDING_ABORTED), and the page reports a list it could
  // not get as an error of the page (stores/library.ts), which the test's error check then hears.
  await expect(page.getByRole("heading", { name: strings.home.title })).toBeVisible();
  await expect(page.getByText(strings.loading)).toBeHidden();
}

/** A page of its own browser context, logged in as this account, on `/`. */
export async function loggedIn(browser: Browser, account: { username: string; password: string }, options: BrowserContextOptions = {}, login: LoginOptions = {}): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await logInFromStart(page, account, login);
  return page;
}

/** Create a score through the API as the account logged in on the page; returns its id. */
export async function createScore(page: Page, title: string): Promise<string> {
  const origin = new URL(page.url()).origin;
  const response = await page.request.post("/api/scores", { data: { title }, headers: { origin } });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Open "新增" of the library (docs/spec/library.md, section 1) and choose what to make. */
export async function makeNew(page: Page, what: string): Promise<void> {
  await page.getByRole("button", { name: strings.library.new, exact: true }).click();
  await page.getByRole("menuitem", { name: what, exact: true }).click();
}

/** Open the menu of a score or a folder of the library, by its name; the items it has. */
export async function openMenuOf(page: Page, name: string): Promise<Locator> {
  await page.getByRole("button", { name: strings.library.menuOf(name), exact: true }).click();
  const items = page.getByRole("menuitem");
  await expect(items.first()).toBeVisible();
  return items;
}

/** Choose this in the menu of a score or a folder of the library. */
export async function chooseFor(page: Page, name: string, action: string): Promise<void> {
  await openMenuOf(page, name);
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** Go to a page of the library by its link at the side. */
export async function goTo(page: Page, name: string): Promise<void> {
  await page.getByRole("navigation", { name: strings.library.nav }).getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
}

/** A name of this run only, for data the tests' database keeps from earlier runs (phrases). */
export function runName(name: string): string {
  return `${name} ${test.info().repeatEachIndex}-${Date.now()}`;
}

/** A read-only link to the score, made through the API as its Owner logged in on the page; returns its token. */
export async function readOnlyLink(page: Page, id: string): Promise<string> {
  const made = await page.request.post(`/api/scores/${id}/link`, { headers: { origin: new URL(page.url()).origin } });
  expect(made.status()).toBe(200);
  return ((await made.json()) as { token: string }).token;
}

/** A phone held upright (the Browser pane's mobile preset): narrower than 768 px, touch, no fine pointer. */
export const PHONE: BrowserContextOptions = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
/** A tablet's width, or a narrow desktop window: the wide Read view, which cannot be typed on. */
export const TABLET: BrowserContextOptions = { viewport: { width: 900, height: 900 } };

/** Create a phrase through the API as the account logged in on the page (a blank 6-string guitar one unless given); returns its id. */
export async function createPhrase(page: Page, name: string, fragment: BarsFragment = blankFragment(PART_PRESETS.guitar6)): Promise<string> {
  const origin = new URL(page.url()).origin;
  const response = await page.request.post("/api/phrases", { data: { name, fragment }, headers: { origin } });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/**
 * What `seedScore` makes: account names, how many bars the score starts with (8 when left out),
 * and the parts it has after the first one every new score has (「吉他 1」); or, for the measure
 * suite, its whole content as a Yjs update in base64 (`state`).
 */
export interface ScoreFixture {
  title: string;
  owner: string;
  members?: { username: string; role: Exclude<Role, "owner"> }[];
  bars?: number;
  /** Parts after the first one, with their kind's staves unless told (a keyboard's two). */
  parts?: Pick<NewPart, "name" | "kind" | "staves">[];
  state?: string;
  /** The schema version the score says it is of: the current one when left out. */
  schemaVersion?: number;
}

/**
 * A score with its members, written straight into the tests' database by the server's own
 * script (apps/server/tests/scoreE2e.ts): data a test needs before it starts, set up without
 * going through the pages (adding members has its own test, members.spec.ts). Returns its id.
 */
export function seedScore(fixture: ScoreFixture): string {
  return (JSON.parse(runServerScript("score:e2e", fixture, "the score")) as { id: string }).id;
}

/** A score with every kind of mark there is, for its owner and a Viewer. Returns its id. */
export function seedMarks(title: string): string {
  return seedScore({ title, owner: ADMIN.username, members: [{ username: EDITOR.username, role: "viewer" }], state: Buffer.from(Y.encodeStateAsUpdate(jsonToDoc(EVERY_MARK))).toString("base64") });
}

/** Run one of the server's e2e scripts on the tests' database, the fixture as its input; returns what it printed. */
function runServerScript(script: string, fixture: object, made: string): string {
  const run = spawnSync("pnpm", ["--silent", "--filter", "@studio/server", script], {
    input: JSON.stringify(fixture),
    env: { ...process.env, ...SERVER_ENV },
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (run.status !== 0) throw new Error(`Could not make ${made}: ${run.stderr}`);
  return run.stdout;
}

/** Bind a Discord id to an account with the server's CLI, as the first admin of a plugin does (docs/spec/karyl-login.md, section 4). */
export function bindDiscord(username: string, discordId: string): void {
  const run = spawnSync("pnpm", ["--silent", "--filter", "@studio/server", "cli", "bind-discord", username, discordId], {
    env: { ...process.env, ...SERVER_ENV },
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (run.status !== 0) throw new Error(`Could not bind the Discord id: ${run.stderr}`);
}

/** A Discord id of this run's own: 18 digits, the first of them `lead` (each spec its own, so that two never share one). */
export function newDiscordId(lead: string): string {
  return `${lead}${BigInt(`0x${randomBytes(7).toString("hex")}`).toString().padStart(17, "0").slice(-17)}`;
}

/** An account as the server's script makes it (apps/server/tests/accountE2e.ts). */
export interface AccountFixture {
  username: string;
  displayName: string;
  password: string;
  isAdmin: boolean;
  mustChangePassword: boolean;
}

/**
 * An account of the test's own, written into the tests' database by the server's script: one the
 * test uses up (it changes its temporary password), so each run, retry and browser makes another.
 */
export function seedAccount(fixture: AccountFixture): void {
  runServerScript("account:e2e", fixture, "the account");
}

/**
 * Accounts of a test's own, whose roles and sessions it changes: every run, retry and browser
 * makes them anew. `run` tells this one apart (in titles too); `account` seeds one and returns it,
 * to log in with.
 */
export function accountsFor(testInfo: TestInfo) {
  const run = `${testInfo.project.name.slice(0, 4)}-${Date.now().toString(36)}`;
  const account = (name: string, displayName: string) => {
    const made = { username: `e2e-${name}-${run}`, displayName, password: "e2e own account password", isAdmin: false, mustChangePassword: false };
    seedAccount(made);
    return made;
  };
  return { run, account };
}

/** Every change typed here has reached the server. */
export async function synced(page: Page): Promise<void> {
  await expect(page.locator('[data-sync="synced"]')).toBeVisible();
}

/**
 * Wait until the server has stored a score's title and artist in its row, which the list of scores
 * reads (GET /api/scores). `synced` says only that the server has the change: it writes the row
 * when it stores the document, a while later (`STORE_DEBOUNCE_MS`, apps/server/src/collab.ts). A
 * page that reads the list before then shows the title as it was (#163).
 */
export async function storedAs(page: Page, id: string, row: { title: string; artist: string | null }): Promise<void> {
  await expect
    .poll(async () => {
      const { scores } = (await (await page.request.get("/api/scores")).json()) as { scores: { id: string; title: string; artist: string | null }[] };
      const listed = scores.find((score) => score.id === id);
      return listed && { title: listed.title, artist: listed.artist };
    })
    .toEqual(row);
}

/** Wait until the score, the phrase or the recognition on the page is drawn (`data-ready`). */
export async function ready(page: Page): Promise<void> {
  await expect(page.locator('[data-ready="true"]')).toBeVisible({ timeout: 30_000 });
}

/** Wait until the score is drawn and in step with the server; the score then has the keyboard. */
export async function drawn(page: Page): Promise<void> {
  await ready(page);
  await synced(page);
}

export async function openScore(page: Page, id: string): Promise<void> {
  await page.goto(`/scores/${id}`);
  await drawn(page);
}

/** Open the phrase in the phrase editor and wait until it is drawn. */
export async function openPhrase(page: Page, id: string): Promise<void> {
  await page.goto(`/phrases/${id}`);
  await ready(page);
}

/** Wait until the score's sound is ready: the player is there, paused. */
export async function soundReady(page: Page): Promise<void> {
  await expect(page.locator('[data-player="paused"]')).toBeVisible({ timeout: 30_000 });
}

/**
 * Wait until the player is where it stays until asked to play, as the page tells it: paused once
 * its sound is ready, or unavailable in a browser it cannot play in (docs/spec/playback.md, 4.1;
 * Playwright's WebKit for Windows has no Web Audio, #129). Which of the two, the page decides.
 */
export async function playerSettled(page: Page): Promise<"paused" | "unavailable"> {
  const player = page.locator('[data-player="paused"], [data-player="unavailable"]');
  await expect(player).toBeVisible({ timeout: 30_000 });
  return (await player.getAttribute("data-player")) as "paused" | "unavailable";
}

/** Open the score and wait until it is drawn, in step with the server, and its sound is ready. */
export async function openToPlay(page: Page, id: string): Promise<void> {
  await openScore(page, id);
  await soundReady(page);
}

export function scoreOf(page: Page): Promise<ScoreJSON> {
  return page.evaluate(() => window.__studioTest!.scoreJson()!);
}

/** The beats of a voice (the first unless told) of a bar of a part, both by index. */
export function beatsIn(score: ScoreJSON, part: number, bar: number, voice = "0:0"): BeatJSON[] {
  const barId = score.bars[bar]!.id;
  return score.parts[part]!.content[barId]?.[voice] ?? [];
}

/** The frets on the first string, beat by beat, in the first voice of a bar of a part, both by index. */
export function firstStringFrets(score: ScoreJSON, part: number, bar: number): (number | undefined)[] {
  return beatsIn(score, part, bar).map((beat) => beat.notes.s1?.fret);
}

/**
 * The beats written in a voice of a bar (indexes as `beatsIn` takes them), each as where it starts,
 * its value and its notes: "0 4 n72", "1/4 8. s1:5+s2:7", "1/2 8(3:2) rest"; a tied note as "~n72".
 */
export function written(score: ScoreJSON, part: number, bar: number, voice = "0:0"): string[] {
  return beatsIn(score, part, bar, voice).map(({ at, value, dots, tuplet, notes }) => {
    const length = `${value}${".".repeat(dots ?? 0)}${tuplet ? `(${tuplet.actual}:${tuplet.normal})` : ""}`;
    const keys = Object.entries(notes).map(([key, { tie, fret }]) => `${tie ? "~" : ""}${key}${fret === undefined ? "" : `:${fret}`}`);
    return `${at} ${length} ${keys.sort().join("+") || "rest"}`;
  });
}

/** In every voice written in, each bar is as long as its time signature says, one beat right after the other; and the page marks nothing. */
export async function allFull(page: Page): Promise<void> {
  const { bars, parts } = await scoreOf(page);
  for (const part of parts) {
    for (const [index, bar] of bars.entries()) {
      for (const [voice, beats] of Object.entries(part.content[bar.id] ?? {})) {
        if (beats.length === 0) continue;
        let end = 0;
        for (const beat of filledBeats(beats, bar)) {
          expect(positionOf(beat.at), `${part.name}, bar ${index + 1}, voice ${voice}: ${beat.at}`).toBe(end);
          end += lengthOf(beat);
        }
        expect(end, `${part.name}, bar ${index + 1}, voice ${voice}`).toBe(barLength(bar.timeSig));
      }
    }
  }
  expect(await page.evaluate(() => window.__studioTest!.flags())).toEqual([]);
}

export function cursorOf(page: Page): Promise<Cursor | null> {
  return page.evaluate(() => window.__studioTest!.cursor());
}

/** Go into input mode with N, unless the page is in it already: the next note goes where the cursor is. */
export async function startInput(page: Page): Promise<void> {
  const main = page.locator("main[data-input-mode]");
  if ((await main.getAttribute("data-input-mode")) === "normal") await page.keyboard.press("n");
  await expect(main).toHaveAttribute("data-input-mode", "input");
}

/** Press these keys one after the other, named as `page.keyboard.press` takes them. */
export async function press(page: Page, ...keys: string[]): Promise<void> {
  for (const key of keys) await page.keyboard.press(key);
}

/**
 * Type one sixteenth per fret from the cursor on, as someone entering notes on a TAB does: the
 * digit writes the beat, → goes on to the rest after it. Sixteenths, so that two members typing
 * six beats each in one bar of 4/4 never fill it, and → never leaves the bar.
 */
export async function typeBeats(page: Page, frets: number[]): Promise<void> {
  await startInput(page);
  await page.keyboard.press("Shift+Digit3");
  for (const fret of frets) {
    await page.keyboard.press(String(fret));
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(20);
  }
}

/**
 * From now on, write down every bar the toolbar shows as playing, in the order it shows them
 * (each once, as it changes); `barsShown` reads them back.
 */
export async function recordBarsShown(page: Page): Promise<void> {
  await page.evaluate(() => {
    const shown: number[] = [];
    (window as unknown as { barsShown: number[] }).barsShown = shown;
    const toolbar = document.querySelector("[data-player]")!;
    new MutationObserver(() => {
      const bar = document.querySelector("[data-playing-bar]")?.getAttribute("data-bar");
      if (bar != null && shown.at(-1) !== Number(bar)) shown.push(Number(bar));
    }).observe(toolbar, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

export function barsShown(page: Page): Promise<number[]> {
  return page.evaluate(() => (window as unknown as { barsShown: number[] }).barsShown);
}

/** Each bar shown is the one after the bar shown before it: playback went on, it never jumped. */
export function oneAfterAnother(bars: number[]): boolean {
  return bars.every((bar, index) => index === 0 || bar === bars[index - 1]! + 1);
}

/** Wait until the toolbar has shown this bar playing (a 4/4 bar lasts 2 seconds at 120). */
export async function untilShown(page: Page, bar: number): Promise<void> {
  await expect.poll(() => barsShown(page), { timeout: 15_000 }).toContain(bar);
}

/** A TAB on one page, one of the recognizer's own test images. */
const TAB_IMAGE = fileURLToPath(new URL("../../../services/recognizer/tests/fixtures/single-page.png", import.meta.url));

/**
 * Have the stand-in recognizer answer this contract fixture, then upload a TAB image from the
 * library as the account logged in on the page: the review page opens, and once recognized,
 * draws the result. The recognition's id.
 */
export async function recognizeImage(page: Page, fixture: string): Promise<string> {
  const answer = await page.request.put(`${RECOGNIZER_URL}/fixture/${fixture}`);
  expect(answer.status()).toBe(204);
  await page.goto("/phrases");
  await page.locator("[data-recognize-input]").setInputFiles(TAB_IMAGE);
  await expect(page).toHaveURL(/\/recognitions\/[0-9a-f-]{36}$/);
  await ready(page);
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

/** The original image of a one-page recognition is shown, loaded. */
export async function originalShown(page: Page): Promise<void> {
  const image = page.locator("[data-original]");
  await expect(image).toHaveCount(1);
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

/** A box of the page, in its pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the cursor is drawn now: on its line, a staff space high (a string's, on a TAB), which is two lines of the cursor. */
export async function cursorBox(page: Page): Promise<Box> {
  const box = await page.locator("[data-cursor]").boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

/** The middle of a box, or a point `lines` lines of the cursor below it (above it for less than 0). */
export function middleOf(box: Box, lines = 0, stepsInBox = 2): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 + (lines * box.height) / stepsInBox };
}

/** The mark selected: what it is and where it is drawn, on the window. Null for none. */
export function markSelected(page: Page): Promise<{ kind: MarkKind; boxes: Box[] } | null> {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll<SVGElement>("[data-mark]")];
    if (boxes[0] === undefined) return null;
    const rects = boxes.map((box) => box.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x, y, width, height }));
    return { kind: boxes[0].dataset["mark"] as MarkKind, boxes: rects };
  });
}

/** Words of the drawing, such as the text of a beat: they are painted a moment after they are scrolled to. */
export function wordsDrawn(page: Page, words: string): Locator {
  return page.locator("[data-ready] text").filter({ hasText: new RegExp(`^${words}$`) }).first();
}

/** One box is round the mark selected, and it is these words'. */
export async function boxOnWords(page: Page, words: string): Promise<void> {
  const at = middleOf((await wordsDrawn(page, words).boundingBox())!);
  const boxes = (await markSelected(page))?.boxes ?? [];
  expect(boxes).toHaveLength(1);
  const { x, y, width, height } = boxes[0]!;
  expect(at.x > x && at.x < x + width && at.y > y && at.y < y + height, `${JSON.stringify(boxes[0])} on ${JSON.stringify(at)}`).toBe(true);
}

/** What a select shows chosen: its value is the place of the option, not what it stands for. */
export const chosen = (select: Locator) => select.locator("option:checked");
/** Choose in a select on a phone, where it is a button that opens a sheet of the options. */
export async function chooseInSheet(page: Page, button: Locator, label: string): Promise<void> {
  await button.click();
  await page.getByRole("option", { name: label, exact: true }).click();
}
/** The member's own menu at the end of the header. */
export const accountMenu = (page: Page) => page.locator("[data-account]");
