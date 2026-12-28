// The thumbnail of a score (docs/spec/library.md, 2.1): the top of its first page, as the markup of
// one `<svg>`. It is laid out and painted by alphaTab's own renderer, without an API: hundreds of
// thumbnails need no element, worker or player of their own, and nothing is left to destroy.
import * as alphaTab from "@coderline/alphatab";
import type { ScoreJSON } from "@studio/score-model";

import { paint, setTextFont } from "./alphaTabEngine";
import { projectScore } from "./projection";
import type { ScoreColors } from "./types";

export interface PreviewOptions {
  /** Where the music font is served from, with a trailing slash. */
  fontDirectory: string;
  colors: ScoreColors;
  /** The family list of the score's text, as `EngineOptions.textFont` has it. */
  textFont?: string;
}

/** How wide the page is laid out, and how much of it from its top is painted: the `viewBox` of the `<svg>`. */
const PAGE = { width: 720, height: 1020, padding: [30, 24] };

/**
 * The music font of the thumbnails, under a family of their own: alphaTab takes the font face of its
 * APIs off the page with the last of them, and what is drawn here stays. None of its business either:
 * it tells its own fonts by their family (alphaTabEngine.ts, `watchFont`).
 */
const MUSIC_FONT = "StudioPreviewMusic";
let musicFont: Promise<unknown> | null = null;

/** The music font, downloaded once; asked for again after it could not be had. */
function loadMusicFont(fontDirectory: string): Promise<unknown> {
  // No page to put a font on (the tests).
  if (typeof document === "undefined" || typeof FontFace === "undefined") return Promise.resolve();
  musicFont ??= (async () => {
    const face = new FontFace(MUSIC_FONT, `url(${JSON.stringify(`${fontDirectory}Bravura.woff2`)}) format("woff2"), url(${JSON.stringify(`${fontDirectory}Bravura.woff`)}) format("woff")`);
    try {
      document.fonts.add(await face.load());
    } catch (failure) {
      musicFont = null;
      throw failure;
    }
  })();
  return musicFont;
}

/**
 * What alphaTab painted of a piece of the page, without its `<svg>`, its classes (nothing on the
 * page is to find it by them) and the digits past a hundredth of a pixel, half of the markup. Its
 * texts, between the tags, stay as they are.
 */
function contentOf(svg: string): string {
  return svg
    .replace(/^<svg[^>]*>/, "")
    .replace(/<\/svg>$/, "")
    .replace(/(<g(?: [^>]*?)?) class="[^"]*"/g, "$1")
    .replace(/<[^>]*>/g, (tag) => tag.replace(/(\.\d\d)\d+/g, "$1"));
}

/**
 * The top of the first page of a score as `<svg>` markup, in these colours. Its width is that of what
 * it is put in, its height follows: it may be cut at the bottom only, never at the top or the sides,
 * where alphaTab's own mark is (docs/adr/0003). Null for a score with nothing to draw, and for one
 * alphaTab cannot draw, now or later; rejects when the music font could not be had, which may pass.
 * The layout holds up the page's own thread, the longer the more music there is: a few tens of
 * milliseconds for an ordinary start of a score, which the server bounds in bytes (`PREVIEW_BYTES`).
 */
export async function drawPreview(score: ScoreJSON, { fontDirectory, colors, textFont }: PreviewOptions): Promise<string | null> {
  // alphaTab can lay out neither (alphaTabEngine.ts, `drawNothing`).
  if (score.bars.length === 0 || score.parts.length === 0) return null;
  await loadMusicFont(fontDirectory);
  const settings = new alphaTab.Settings();
  settings.core.engine = "svg";
  settings.core.enableLazyLoading = true; // only the pieces asked for are painted
  settings.display.layoutMode = alphaTab.LayoutMode.Page;
  settings.display.staveProfile = alphaTab.StaveProfile.Default;
  settings.display.padding = PAGE.padding;
  settings.notation.rhythmMode = alphaTab.TabRhythmMode.ShowWithBars;
  paint(settings.display.resources, colors);
  if (textFont) setTextFont(settings.display.resources, textFont);
  const renderer = new alphaTab.rendering.ScoreRenderer(settings);
  const seen: string[] = [];
  const pieces: string[] = [];
  let failed = false;
  renderer.error.on(() => {
    failed = true;
  });
  renderer.partialLayoutFinished.on(({ id, y }) => {
    if (y < PAGE.height) seen.push(id);
  });
  renderer.partialRenderFinished.on(({ x, y, renderResult }) => pieces.push(`<g transform="translate(${x} ${y})">${contentOf(renderResult as string)}</g>`));
  renderer.width = PAGE.width;
  // alphaTab warns on the console of bars too full for the page: on a thumbnail nobody can do anything about it.
  const { logLevel } = alphaTab.Logger;
  alphaTab.Logger.logLevel = alphaTab.LogLevel.Error;
  try {
    const { score: model } = projectScore(score, settings);
    renderer.renderScore(model, model.tracks.map((_, index) => index));
    for (const id of seen) renderer.renderResult(id);
  } catch {
    failed = true;
  } finally {
    alphaTab.Logger.logLevel = logLevel;
    renderer.destroy();
  }
  if (failed) return null;
  const { musicFontSize } = settings.display.resources.engravingSettings;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE.width} ${PAGE.height}" style="display: block; width: 100%; font: ${musicFontSize}px/1 ${MUSIC_FONT}">${pieces.join("")}</svg>`;
}
