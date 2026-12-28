// alphaTab's worker with our `alphaTabModel.ts` in it, which lays out the scores it is sent and plays
// them. Named as alphaTab's own. The layout stays in here: with each system it paints it tells the
// engine where the ink of its marks is (ink.ts), first, so that what is on the page is known.
import "./alphaTabModel";
import "@coderline/alphatab/worker";
import { rendering } from "@coderline/alphatab/core";

import { type InkMessage, inkOf, type LaidOut } from "./ink";

const { renderResult } = rendering.ScoreRenderer.prototype;
rendering.ScoreRenderer.prototype.renderResult = function (resultId) {
  try {
    const renderer = this as unknown as LaidOut;
    const system = renderer.layout.systems[renderer.layout._systemPartialIds.indexOf(resultId)];
    if (system) postMessage({ cmd: "studio.ink", resultId, ink: inkOf(system, renderer) } satisfies InkMessage);
  } finally {
    renderResult.call(this, resultId);
  }
};
