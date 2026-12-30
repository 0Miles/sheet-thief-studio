// The keys a browser or a system has something of its own on (「待實測」 in docs/spec/keymap.md, the
// `untried` rows of the bindings), pressed in the three engines, as on Windows and as on a Mac:
// the page gets each, does what it is for, and asks the browser not to do its own thing. No more
// than that: Playwright hands a key straight to the page, past the system, the menus and the tab
// strip of a browser's window, and a headless browser has none of them. Whether a window heeds the
// page is tried by hand (docs/spec/testing.md, section 6, item 8).
import { detectKeyPlatform, KEY_BINDINGS, type KeyPlatform } from "@studio/score-editor";

import { ADMIN } from "./environment";
import { beatsIn, cursorOf, logInFromStart, openScore, pageErrors, press, scoreOf, seedScore } from "./pages";
import { expect, test } from "./test";

/** What the page saw of a key, once every listener had it. */
interface Seen {
  code: string;
  /** Sent by the browser, not made by a script. */
  trusted: boolean;
  /** The page asked the browser to do nothing of its own. */
  prevented: boolean;
}

type Watched = Window & { __keys?: Seen[] };

/** The names of the modifiers on the keyboard, as the tables have them, for Playwright. */
const MODIFIERS: Record<string, string> = { Ctrl: "Control", Cmd: "Meta", Option: "Alt" };

/** What the page tells its platform from (`detectKeyPlatform`), as a Mac's browser has it. */
function asOnMac(): void {
  Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" });
  Object.defineProperty(Navigator.prototype, "userAgentData", { configurable: true, get: () => undefined });
}

/** Note every key once the page's own listeners have had it. */
function watchKeys(): void {
  const seen: Seen[] = ((window as Watched).__keys = []);
  window.addEventListener("keydown", (event) => setTimeout(() => seen.push({ code: event.code, trusted: event.isTrusted, prevented: event.defaultPrevented })), true);
}

for (const platform of ["other", "mac"] satisfies KeyPlatform[]) {
  test(`${platform === "mac" ? "on a Mac" : "on Windows and Linux"} the page gets every key not tried in a window yet, does what it is for, and keeps the browser from its own`, async ({ browser }) => {
    test.slow();
    const id = seedScore({ title: "待實測的鍵", owner: ADMIN.username, bars: 4, parts: [{ name: "人聲 1", kind: "pitched" }] });
    const context = await browser.newContext();
    if (platform === "mac") await context.addInitScript(asOnMac);
    await context.addInitScript(watchKeys);
    const page = await context.newPage();
    const errors = pageErrors(page);
    await logInFromStart(page, ADMIN);
    await openScore(page, id);
    expect(detectKeyPlatform({ platform: await page.evaluate(() => navigator.platform) }) === "mac").toBe(platform === "mac");
    const url = page.url();
    const mod = platform === "mac" ? "Cmd" : "Ctrl";
    const alt = platform === "mac" ? "Option" : "Alt";
    const undo = platform === "mac" ? "Meta+z" : "Control+z";
    const tried: string[] = [];

    /** Press a key, written as the tables write it; the page is still there, alone, and has kept the browser from it. */
    async function tryKey(key: string): Promise<void> {
      await page.evaluate(() => void ((window as Watched).__keys!.length = 0));
      await page.keyboard.press(key.split("+").map((part) => MODIFIERS[part] ?? part).join("+"));
      const code = key.split("+").at(-1);
      await expect.poll(() => page.evaluate(() => (window as Watched).__keys!.at(-1)), key).toEqual({ code, trusted: true, prevented: true });
      expect(page.url(), key).toBe(url);
      expect(context.pages(), key).toHaveLength(1);
      expect(await page.evaluate(() => document.hasFocus()), key).toBe(true);
      tried.push(key);
    }

    const first = async (part: number) => beatsIn(await scoreOf(page), part, 0)[0]!;

    // The techniques of a TAB.
    await press(page, "5", "ArrowRight", "7", "ArrowLeft");
    await tryKey(`${alt}+KeyH`);
    expect((await first(0)).notes).toEqual({ s1: { fret: 5, legato: true } });
    await tryKey(`${alt}+KeyB`);
    expect((await first(0)).notes).toEqual({ s1: { fret: 5, legato: true, bend: { type: "bend", semitones: 2 } } });

    // On a staff: intervals over a note, the lengths of a tuplet in its place, its dynamic, text and lyric.
    await press(page, "Alt+ArrowDown", "n", "5", "c", "Escape", "Home");
    for (const [interval, pitch] of [[2, 74], [3, 76], [4, 77], [5, 79], [6, 81], [7, 83], [8, 84], [9, 86]] as const) {
      await tryKey(`${alt}+Digit${interval}`);
      expect(Object.keys((await first(1)).notes), `${interval}`).toEqual(["n72", `n${pitch}`]);
      await press(page, undo);
    }
    // Two, four and eight in a quarter are no tuplets: those divide a dotted one.
    const divide = async (parts: number[]) => {
      for (const actual of parts) {
        await tryKey(`${mod}+Digit${actual}`);
        expect((await first(1)).tuplet, `${actual}`).toMatchObject({ actual });
        await press(page, undo);
        expect((await first(1)).tuplet).toBeUndefined();
      }
    };
    await divide([3, 5, 6, 7, 9]);
    await press(page, ".");
    await divide([2, 4, 8]);
    await tryKey(`${mod}+KeyD`);
    expect(await first(1)).toMatchObject({ dynamic: "pp" });
    const box = page.locator("[data-chord-entry], [data-text-entry], [data-lyric-entry]");
    for (const key of [`${mod}+KeyK`, `${mod}+KeyL`]) {
      await tryKey(key);
      await expect(box, key).toBeFocused();
      await press(page, "Escape");
      await expect(box, key).toHaveCount(0);
      await expect(page.locator("[data-scroller]")).toBeFocused();
    }
    await tryKey(`${mod}+${alt}+Digit2`);
    expect(await cursorOf(page)).toMatchObject({ voice: "0:1" });
    await tryKey(`${mod}+${alt}+Digit1`);
    expect(await cursorOf(page)).toMatchObject({ voice: "0:0" });
    await tryKey(`${mod}+KeyB`);
    expect((await scoreOf(page)).bars).toHaveLength(5);

    for (const [key, panel] of [["F7", "[data-part-panel]"], ["F9", "[data-palette]"], ["F10", "[data-mixer-panel]"]] as const) {
      await tryKey(key);
      await expect(page.locator(panel), key).toBeVisible();
      await tryKey(key);
      await expect(page.locator(panel), key).toBeHidden();
    }

    // All of them: a key marked in the bindings since has to be tried here too.
    const marked = KEY_BINDINGS.filter(({ untried }) => untried).flatMap(({ keymap }) => keymap[platform]);
    expect([...new Set(tried)].sort()).toEqual([...new Set(marked)].sort());
    expect(errors).toEqual([]);
  });
}
