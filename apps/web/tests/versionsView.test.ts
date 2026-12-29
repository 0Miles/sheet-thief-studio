// The versions page plays a version by the delay the member measured (docs/spec/playback.md, section 10),
// as the score's page does. The engine is a stand-in.
import type { ScoreEngine } from "@studio/score-render";
import { afterEach, expect, test, vi } from "vitest";
import { createApp } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { createPinia } from "pinia";

import { correctLatency } from "../src/calibration";
import VersionsView from "../src/views/VersionsView.vue";

const setLatencyCorrection = vi.fn();
vi.mock("@studio/score-render", async (original) => ({
  ...(await original<object>()),
  createAlphaTabEngine: () => {
    const off = () => () => {};
    const renderer = { failed: false, setColors: () => {}, onRendered: off, onFailed: off };
    return { renderer, player: { state: "paused", setLatencyCorrection, onState: off, onHeard: off, onFinished: off }, destroy: () => {} } as unknown as ScoreEngine;
  },
}));
vi.mock("../src/api", async (original) => ({
  ...(await original<object>()),
  get: (path: string) => Promise.resolve(path.endsWith("/versions") ? { versions: [] } : { id: "s1", title: "樂譜", role: "viewer" }),
}));

afterEach(() => vi.unstubAllGlobals());

test("its player is given the member's delay", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/scores/:id", name: "score", component: { render: () => null } }, { path: "/:all(.*)*", component: { render: () => null } }] });
  const app = createApp(VersionsView, { id: "s1", restoreTarget: {} });
  app.use(createPinia()).use(router).mount(document.body.appendChild(document.createElement("div")));
  await vi.waitFor(() => expect(setLatencyCorrection).toHaveBeenCalledWith(correctLatency));
  app.unmount();
});
