// The palette and the properties panel (docs/spec/views.md, 3.2; docs/spec/commands.md, 5.4 and
// section 6): each mark put on what is selected with a press, and the keyboard still on the score.
// Keys and mouse are real ones; the page is read through `window.__studioTest` and the DOM only.
import type { BeatJSON } from "@studio/score-model";

import { strings } from "../src/strings";
import { ADMIN } from "./environment";
import { allFull, beatsIn, cursorOf, drawn, loggedIn, openScore, pageErrors, press, scoreOf, seedScore, synced, written } from "./pages";
import { expect, type Page, test } from "./test";

const palette = (page: Page) => page.locator("[data-palette]");
const tile = (page: Page, id: string) => palette(page).locator(`[data-tile="${id}"]`);
const properties = (page: Page) => page.locator("[data-properties]");
const row = (page: Page, id: string) => properties(page).locator(`[data-properties-row="${id}"]`);
const scroller = (page: Page) => page.locator("[data-scroller]");

/** Open a section of the palette that is folded away at first. */
const unfold = (page: Page, section: string) => palette(page).locator(`[data-palette-section="${section}"] summary`).click();

/** The marks of each beat of the melody's first bar, but its rhythm and notes. */
async function marks(page: Page): Promise<Partial<BeatJSON>[]> {
  const rhythm = new Set(["at", "value", "dots", "notes"]);
  return beatsIn(await scoreOf(page), 1, 0).map((beat) => Object.fromEntries(Object.entries(beat).filter(([field]) => !rhythm.has(field))));
}

/** A page on a new score, a melody of four quarters in its second part, the cursor on the first. */
async function onMelody(page: Page, title: string): Promise<void> {
  const id = seedScore({ title, owner: ADMIN.username, bars: 6, parts: [{ name: "人聲 1", kind: "pitched" }] });
  await openScore(page, id);
  await press(page, "Alt+ArrowDown", "n", "5", "c", "d", "e", "f", "Escape", "Home");
  expect(await cursorOf(page)).toMatchObject({ at: "0" });
}

test("dynamics, articulations, a fermata and a grace note from the palette go on the note selected, and a second press takes them off", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onMelody(page, "記號面板");
  await page.locator("[data-toggle-palette]").click();
  // Opened by its button it has the keyboard; back on the score, a press on a tile leaves it there.
  await expect(palette(page).locator("input")).toBeFocused();
  await scroller(page).focus();

  await tile(page, "dynamic-f").click();
  await expect(scroller(page)).toBeFocused();
  await expect(tile(page, "dynamic-f")).toHaveAttribute("aria-pressed", "true");
  await tile(page, "fermata").click();
  await tile(page, "acciaccatura").click();
  expect((await marks(page))[0]).toEqual({ dynamic: "f", fermata: true, grace: { type: "acciaccatura", notes: { n72: { spell: "C" } } } });
  // One dynamic for another; the other kind of grace note for this one.
  await tile(page, "dynamic-pp").click();
  await tile(page, "appoggiatura").click();
  expect((await marks(page))[0]).toMatchObject({ dynamic: "pp", grace: { type: "appoggiatura" } });
  for (const id of ["dynamic-pp", "fermata", "appoggiatura"]) await tile(page, id).click();
  expect(await marks(page)).toEqual([{}, {}, {}, {}]);

  // Of the notes: accent, tenuto and marcato take each other's place, staccato stays beside them.
  const note = async () => beatsIn(await scoreOf(page), 1, 0)[0]!.notes.n72;
  for (const id of ["staccato", "accent", "tenuto"]) await tile(page, id).click();
  expect(await note()).toEqual({ spell: "C", staccato: true, tenuto: true });
  await tile(page, "marcato").click();
  expect(await note()).toEqual({ spell: "C", staccato: true, marcato: true });
  // The keyboard goes on where it was: the note is still the one selected.
  await press(page, "Shift+S", "ArrowRight", "Control+d");
  expect(await note()).toEqual({ spell: "C", marcato: true });
  expect((await marks(page))[1]).toEqual({ dynamic: "pp" });
  await allFull(page);
  await synced(page);
  await page.reload();
  await drawn(page);
  expect((await marks(page))[1]).toEqual({ dynamic: "pp" });
  expect(errors).toEqual([]);
});

test("a dynamic over the beats selected goes on the first of them only, and a second press takes it off", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  await onMelody(page, "選取的力度");
  await page.locator("[data-toggle-palette]").click();
  await scroller(page).focus();
  await press(page, "Shift+ArrowRight", "Shift+ArrowRight");
  await tile(page, "dynamic-f").click();
  await expect(tile(page, "dynamic-f")).toHaveAttribute("aria-pressed", "true");
  expect(await marks(page)).toEqual([{ dynamic: "f" }, {}, {}, {}]);
  await tile(page, "dynamic-f").click();
  await expect(tile(page, "dynamic-f")).toHaveAttribute("aria-pressed", "false");
  expect(await marks(page)).toEqual([{}, {}, {}, {}]);
});

test("a slur and a hairpin from the palette go over the beats selected, each one step of undo", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onMelody(page, "圓滑線與漸強");
  await press(page, "F9");
  await scroller(page).focus();
  await press(page, "Shift+ArrowRight", "Shift+ArrowRight");
  await tile(page, "slur").click();
  // From each note to the next: the last of them starts none.
  expect(await marks(page)).toEqual([{ slur: true }, { slur: true }, {}, {}]);
  await tile(page, "crescendo").click();
  expect(await marks(page)).toEqual([{ slur: true, hairpin: "crescendo" }, { slur: true, hairpin: "crescendo" }, { hairpin: "crescendo" }, {}]);
  await expect(page.locator("[data-selection]")).toHaveCount(1);
  await tile(page, "decrescendo").click();
  expect((await marks(page)).map(({ hairpin }) => hairpin)).toEqual(["decrescendo", "decrescendo", "decrescendo", undefined]);
  await press(page, "Control+z", "Control+z");
  expect(await marks(page)).toEqual([{ slur: true }, { slur: true }, {}, {}]);
  expect(errors).toEqual([]);
});

test("time and key signature, repeat, volta and clef from the palette go on the bars and the staff of the cursor", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onMelody(page, "小節的記號");
  await press(page, "F9");
  await scroller(page).focus();
  for (const section of ["timeSigs", "keySigs", "repeats", "clefs"]) await unfold(page, section);
  const bars = async () => (await scoreOf(page)).bars;

  // From the third bar on, 3/4, and D major: the four bars there were are five of 3/4 and one that is not full.
  await scroller(page).focus();
  await press(page, "Control+ArrowRight", "Control+ArrowRight");
  await tile(page, "time-3-4").click();
  expect((await bars()).map(({ timeSig }) => `${timeSig.numerator}/${timeSig.denominator}`)).toEqual(["4/4", "4/4", "3/4", "3/4", "3/4", "3/4", "3/4", "3/4"]);
  await tile(page, "key-2").click();
  expect((await bars()).map(({ keySig }) => keySig)).toEqual([undefined, undefined, { fifths: 2, mode: "major" }, undefined, undefined, undefined, undefined, undefined]);
  await expect(scroller(page)).toBeFocused();
  // In that key F is F♯, and three quarters fill the bar.
  await press(page, "5", "f", "c", "e", "d");
  expect(beatsIn(await scoreOf(page), 1, 2).map((beat) => Object.values(beat.notes)[0]!.spell)).toEqual(["F#", "C#", "E"]);
  expect(written(await scoreOf(page), 1, 3)).toHaveLength(1);
  await allFull(page);

  // Bars three and four repeated, the fourth on the first pass and the fifth on the second.
  await press(page, "Escape", "Control+Home", "Control+ArrowRight", "Control+ArrowRight", "Control+Shift+ArrowRight");
  await tile(page, "repeat-2").click();
  expect((await bars()).map(({ repeatStart, repeatEnd }) => [repeatStart, repeatEnd])).toEqual([[undefined, undefined], [undefined, undefined], [true, undefined], [undefined, 2], [undefined, undefined], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
  await press(page, "Escape");
  await tile(page, "volta-1").click();
  await press(page, "Control+ArrowRight");
  await tile(page, "volta-2").click();
  expect((await bars()).map(({ voltas }) => voltas)).toEqual([undefined, undefined, undefined, [1], [2], undefined, undefined, undefined]);

  // The clef of the staff: its notes keep their pitches.
  const before = written(await scoreOf(page), 1, 0);
  await tile(page, "clef-bass").click();
  expect((await scoreOf(page)).parts[1]!.staves).toEqual([{ clef: "bass" }]);
  expect(written(await scoreOf(page), 1, 0)).toEqual(before);
  await synced(page);
  await page.reload();
  await drawn(page);
  expect((await bars())[3]).toMatchObject({ voltas: [1], repeatEnd: 2 });
  expect(errors).toEqual([]);
});

test("the palette is searched by name; Esc empties the search, then closes the palette", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onMelody(page, "搜尋記號");
  await press(page, "F9");
  const search = palette(page).locator("input");
  await expect(search).toBeFocused();
  // Letters and digits are the search's here, not notes: `f` finds forte, not the note F.
  const before = await scoreOf(page);
  await page.keyboard.type("ff");
  await expect(tile(page, "dynamic-ff")).toBeVisible();
  await expect(tile(page, "dynamic-pp")).toHaveCount(0);
  expect(await scoreOf(page)).toEqual(before);
  // On to the tile with the keyboard, and on with Enter.
  await tile(page, "dynamic-ff").focus();
  await page.keyboard.press("Enter");
  expect((await marks(page))[0]).toEqual({ dynamic: "ff" });
  await expect(tile(page, "dynamic-ff")).toBeFocused();
  await search.focus();
  await press(page, "Escape");
  await expect(search).toHaveValue("");
  await expect(tile(page, "dynamic-pp")).toBeVisible();
  await press(page, "Escape");
  await expect(palette(page)).toHaveCount(0);
  await expect(scroller(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test("the properties of a note of a TAB: its fret typed, a technique, a bend and how far it goes, a harmonic", async ({ browser }) => {
  const id = seedScore({ title: "屬性面板 TAB", owner: ADMIN.username, bars: 4 });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  await press(page, "5", "ArrowRight", "7", "Escape", "Home");
  const note = async () => beatsIn(await scoreOf(page), 0, 0)[0]!.notes.s1;
  const fret = properties(page).locator('input[name="fret"]');
  await expect(fret).toHaveValue("5");
  await fret.fill("9");
  await fret.press("Enter");
  expect(await note()).toEqual({ fret: 9 });
  // One no guitar has is not set.
  await fret.fill("99");
  await fret.press("Enter");
  await expect(fret).toHaveValue("9");
  expect(await note()).toEqual({ fret: 9 });

  await row(page, "techniques").locator('[data-tile="vibrato"]').click();
  await row(page, "bends").locator('[data-tile="bend-bend"]').click();
  await properties(page).locator('select[name="bend"]').selectOption({ label: strings.properties.semitones(4) });
  expect(await note()).toEqual({ fret: 9, vibrato: true, bend: { type: "bend", semitones: 4 } });
  await row(page, "bends").locator('[data-tile="bend-preBend"]').click();
  expect(await note()).toEqual({ fret: 9, vibrato: true, bend: { type: "preBend", semitones: 4 } });
  await row(page, "bends").locator('[data-tile="bend-preBend"]').click();
  await row(page, "harmonics").locator('[data-tile="harmonic-pinch"]').click();
  expect(await note()).toEqual({ fret: 9, vibrato: true, harmonic: "pinch" });

  // The panel follows the cursor, and tells where two notes selected differ.
  await scroller(page).focus();
  await press(page, "ArrowRight");
  await expect(fret).toHaveValue("7");
  await press(page, "Shift+ArrowLeft");
  await expect(fret).toHaveCount(0);
  await expect(row(page, "techniques").locator('[data-tile="vibrato"]')).toHaveAttribute("aria-pressed", "mixed");
  await expect(row(page, "harmonics").locator("[data-mixed]")).toBeVisible();
  await row(page, "strokes").locator('[data-tile="stroke-down"]').click();
  expect(beatsIn(await scoreOf(page), 0, 0).map((beat) => beat.stroke)).toEqual(["down", "down"]);
  expect(errors).toEqual([]);
});

test("the properties of a beat of a staff: its length and dots, text and lyric, each a change of the beat selected; of a bar, its tempo", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await onMelody(page, "屬性面板拍點");
  await expect(properties(page).locator("[data-properties-note]")).toHaveText("C5");
  // An eighth: a rest is left after it.
  await row(page, "values").locator('[data-tile="note-8"]').click();
  expect(written(await scoreOf(page), 1, 0).slice(0, 1)).toEqual(["0 8 n72"]);
  await allFull(page);
  await row(page, "values").locator('[data-tile="note-4"]').click();
  // Dotted, over the start of the note after it.
  await row(page, "dots").locator('[data-tile="dot"]').click();
  expect(written(await scoreOf(page), 1, 0).slice(0, 2)).toEqual(["0 4. n72", "3/8 8 n74"]);
  await allFull(page);

  const text = properties(page).locator('input[name="beatText"]');
  await text.fill("Am7");
  await text.press("Enter");
  const lyric = properties(page).locator('input[name="beatLyric"]');
  await lyric.fill("啦");
  // Left without Enter, by a click on the score, it is applied where the cursor was.
  const box = (await page.locator("[data-append-bar]").boundingBox())!;
  await page.mouse.click(box.x + box.width * 2, box.y + 60);
  expect((await marks(page))[0]).toEqual({ text: "Am7", lyric: "啦" });

  const tempo = properties(page).locator('[data-panel-tempo] input[name="tempo"]');
  await tempo.fill("96");
  await tempo.press("Enter");
  expect((await scoreOf(page)).bars[0]!.tempo).toBe(96);
  await synced(page);
  expect(errors).toEqual([]);
});

test("the properties of a beat of a TAB: its chord with its diagram, a verse of lyrics and the next one, each a change of the beat selected", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, seedScore({ title: "和弦與歌詞的屬性", owner: ADMIN.username, bars: 4 }));
  await press(page, "3", "ArrowRight", "5", "Escape", "Home");
  const first = async () => beatsIn(await scoreOf(page), 0, 0)[0]!;
  const field = (name: string) => properties(page).locator(`input[name="${name}"]`);

  await field("beatChord").fill("am7");
  await field("beatChord").press("Enter");
  expect((await first()).chord).toEqual({ name: "Am7" });
  await expect(field("beatChord")).toHaveValue("Am7");
  // Another spelling of the same name is no change: undo below takes the chord, not this.
  await field("beatChord").fill("am7");
  await field("beatChord").press("Enter");
  await expect(field("beatChord")).toHaveValue("Am7");
  await scroller(page).focus();
  await press(page, "Control+z");
  expect((await first()).chord).toBeUndefined();
  await press(page, "Control+Shift+z");

  // The diagram has its dialog, and its picture is on the button then.
  const opener = properties(page).locator("[data-open-chord-dialog]");
  await expect(opener.locator("svg")).toHaveCount(0);
  await opener.click();
  const dialog = page.getByRole("dialog", { name: strings.chordDialog.title });
  await expect(dialog.locator("[name=chord]")).toHaveValue("Am7");
  await dialog.getByRole("button", { name: strings.chordDialog.save }).click();
  await expect(dialog).toBeHidden();
  await expect(scroller(page)).toBeFocused();
  expect((await first()).chord).toEqual({ name: "Am7", diagram: { frets: [0, 1, 0, 2, 0, -1], firstFret: 1 } });
  await expect(opener.getByRole("img")).toHaveAccessibleName(strings.chordDiagram.label(["不彈", "空弦", "2", "空弦", "1", "空弦"], []));

  // One field for each verse there is, and the next.
  await expect(field("beatLyric")).toBeVisible();
  await expect(field("beatLyric2")).toHaveCount(0);
  await field("beatLyric").fill("la");
  await field("beatLyric").press("Enter");
  await expect(field("beatLyric2")).toBeVisible();
  await field("beatLyric2").fill("lu");
  await field("beatLyric2").press("Enter");
  await expect(field("beatLyric3")).toBeVisible();
  expect(await first()).toMatchObject({ lyric: "la", lyric2: "lu" });
  await expect(field("beatLyric2")).toHaveAccessibleName(strings.properties.lyrics("lyric2"));
  await field("beatLyric2").fill("");
  await field("beatLyric2").press("Enter");
  expect(await first()).not.toHaveProperty("lyric2");
  await expect(field("beatLyric3")).toHaveCount(0);

  // The other beat has neither.
  await scroller(page).focus();
  await press(page, "ArrowRight");
  await expect(field("beatChord")).toHaveValue("");
  await expect(field("beatLyric")).toHaveValue("");
  await properties(page).locator("[data-open-lyrics-dialog]").click();
  await expect(page.getByRole("dialog", { name: strings.lyricsDialog.title })).toContainText(strings.lyricsDialog.waiting(1));
  await press(page, "Escape");
  await expect(scroller(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test("on drums there are no chords and no lyrics: their buttons are greyed out and say why, their tiles and fields are not there, their keys do nothing, and the text of a beat is as elsewhere", async ({ browser }) => {
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, seedScore({ title: "鼓的文字", owner: ADMIN.username, bars: 4, parts: [{ name: "鼓", kind: "percussion" }] }));
  const tool = (id: string) => page.locator(`[data-note-toolbar] [data-roving="${id}"]`);
  await page.locator("[data-toggle-palette]").click();
  await scroller(page).focus();
  for (const id of ["chord", "lyrics", "text"]) await expect(tool(id)).not.toHaveAttribute("aria-disabled");
  await press(page, "Alt+ArrowDown", "b", "Escape", "Home");
  const before = await scoreOf(page);
  for (const id of ["chord", "lyrics"]) {
    await expect(tool(id)).toHaveAttribute("aria-disabled", "true");
    await expect(tool(id)).toHaveAttribute("title", new RegExp(strings.noteToolbar.why.noWords));
    // Greyed out it still takes a press, and does nothing: Playwright has to be told.
    await tool(id).click({ force: true });
  }
  await expect(palette(page).locator('[data-palette-section="texts"] [data-tile]')).toHaveCount(1);
  for (const row of ["[data-properties-chord]", "[data-properties-lyric]", "[data-open-lyrics-dialog]"]) await expect(properties(page).locator(row)).toHaveCount(0);
  await scroller(page).focus();
  await press(page, "k", "Shift+Enter", "Control+k", "Control+l");
  await expect(page.locator(".score-entry")).toHaveCount(0);
  expect(await scoreOf(page)).toEqual(before);

  await tile(page, "text").click();
  await expect(page.locator("[data-text-entry]")).toBeFocused();
  await page.keyboard.type("fill");
  await press(page, "Enter");
  expect(beatsIn(await scoreOf(page), 1, 0)[0]).toMatchObject({ text: "fill" });
  expect(errors).toEqual([]);
});
