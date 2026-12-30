// The thumbnail of a score (docs/spec/library.md, 2.1), with the real alphaTab, without a browser.
import type { ScoreJSON } from "@studio/score-model";
import { expect, test, vi } from "vitest";

import { drawPreview, type PreviewOptions } from "../src/index";
import { EVERY_MARK } from "./fixtures/everyMark";
import { GP7_SAMPLE } from "./fixtures/samples";

const OPTIONS: PreviewOptions = {
  fontDirectory: "/font/",
  colors: { notation: "rgb(1, 2, 3)", secondary: "rgb(4, 5, 6)", staffLines: "rgb(7, 8, 9)", barLines: "rgb(10, 11, 12)" },
  textFont: '"Noto Sans TC", sans-serif',
};

test.each([
  ["three parts", GP7_SAMPLE],
  ["every mark", EVERY_MARK],
])("%s: one svg in the colours and the typeface given, with nothing the page could find it by", async (_, score) => {
  const markup = (await drawPreview(score, OPTIONS))!;
  expect(markup).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  expect(markup.match(/<svg/g)).toHaveLength(1);
  expect(markup).toContain(`>${score.title}</text>`);
  for (const color of ["#010203", "#040506", "#070809", "#0A0B0C"]) expect(markup.toUpperCase()).toContain(`FILL="${color}"`);
  expect(markup).toContain('"Noto Sans TC", sans-serif');
  expect(markup).not.toMatch(/ (class|id)="/);
  // Tags opened are closed: the pieces are put together as they are.
  expect(markup.match(/<g[ >]/g)?.length).toBe(markup.match(/<\/g>/g)?.length);
});

test("what members wrote is drawn as written, never as markup, its digits all there", async () => {
  const hostile = (name: string) => `${name}</text></svg><script>x()</script><img src=x onerror="x()">'&amp; 3.14159`;
  const [first, ...bars] = EVERY_MARK.bars;
  const [part, ...parts] = EVERY_MARK.parts;
  const beats = part!.content.b0!["0:0"]!;
  const score: ScoreJSON = {
    ...EVERY_MARK,
    title: hostile("title"),
    artist: hostile("artist"),
    bars: [{ ...first!, section: hostile("section") }, ...bars],
    parts: [{ ...part!, name: hostile("part"), content: { ...part!.content, b0: { "0:0": [{ ...beats[0]!, text: hostile("text"), lyric: hostile("lyric"), chord: { name: hostile("chord") } }, ...beats.slice(1)] } } }, ...parts],
  };
  const markup = (await drawPreview(score, OPTIONS))!;
  // The artist is not drawn at all.
  expect([...markup.matchAll(/(\w+)&lt;\/text&gt;/g)].map(([, name]) => name).sort()).toEqual(["chord", "lyric", "part", "section", "text", "title"]);
  expect(markup).toContain("3.14159");
  // Nothing but what alphaTab draws with, and no attribute that runs anything.
  expect(new Set([...markup.matchAll(/<\/?([^\s/>]*)/g)].map(([, tag]) => tag))).toEqual(new Set(["svg", "g", "text", "rect", "path"]));
  expect(markup.match(/<[^>]*>/g)!.filter((tag) => /\son|href/i.test(tag))).toEqual([]);
});

test("a score with no bars or no parts, or one alphaTab cannot draw, has no picture", async () => {
  expect(await drawPreview({ ...GP7_SAMPLE, bars: [] }, OPTIONS)).toBeNull();
  expect(await drawPreview({ ...GP7_SAMPLE, parts: [] }, OPTIONS)).toBeNull();
  expect(await drawPreview({ ...GP7_SAMPLE, parts: [null] } as unknown as ScoreJSON, OPTIONS)).toBeNull();
});

test("nothing is said on the console of a full page", async () => {
  const said = [vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
  await drawPreview(EVERY_MARK, OPTIONS);
  for (const spy of said) expect(spy).not.toHaveBeenCalled();
});
