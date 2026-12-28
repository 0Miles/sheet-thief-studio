// One's own cursor over the score, and the note under the pointer (src/components/ScoreCursor.vue).
import { afterEach, expect, test } from "vitest";
import { type App, createApp, h } from "vue";

import ScoreCursor from "../src/components/ScoreCursor.vue";
import type { NotePreview } from "../src/notePreview";

const apps: App[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
  document.body.replaceChildren();
});

const RECT = { x: 100, y: 50, width: 12, height: 10 };

function drawn(props: InstanceType<typeof ScoreCursor>["$props"]) {
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h("svg", [h(ScoreCursor, props)]) });
  app.mount(host);
  apps.push(app);
  return host;
}

/** What a rectangle covers. */
const covers = (rect: Element): number[] => ["x", "y", "width", "height"].map((name) => Number(rect.getAttribute(name)));

/** What a path of `M x y`, `H x` and `V y` covers, its stroke with it. */
function reach(path: Element): number[] {
  const half = Number(path.getAttribute("stroke-width")) / 2;
  const steps = [...path.getAttribute("d")!.matchAll(/([MHV])([\d.]+)(?: ([\d.]+))?/g)];
  const xs = steps.filter(([, kind]) => kind !== "V").map(([, , x]) => Number(x));
  const ys = steps.flatMap(([, kind, first, second]) => (kind === "M" ? [Number(second)] : kind === "V" ? [Number(first)] : []));
  const [left, top] = [Math.min(...xs) - half, Math.min(...ys) - half];
  return [left, top, Math.max(...xs) + half - left, Math.max(...ys) + half - top];
}

test("in normal mode it is one box; nothing is drawn of a cursor that has no place", () => {
  expect(drawn({ rect: RECT, staffRect: null }).querySelectorAll("rect")).toHaveLength(1);
  expect(drawn({ rect: null, staffRect: null }).querySelectorAll("rect")).toHaveLength(0);
});

test("a mark selected has its boxes, their stroke on their outline, and the cursor is pale beside it", () => {
  const host = drawn({ rect: RECT, staffRect: null, marks: [RECT, { ...RECT, y: 90 }], kind: "slur" });
  const marks = [...host.querySelectorAll('[data-mark="slur"]')];
  expect(marks.map(reach)).toEqual([[99.5, 49.5, 13, 11], [99.5, 89.5, 13, 11]]);
  expect(host.querySelector("[data-cursor]")!.classList).toContain("score-cursor--read");
  expect(drawn({ rect: RECT, staffRect: null }).querySelector("[data-cursor]")!.classList).not.toContain("score-cursor--read");
});

test("in input mode it has a bar as tall as the staff and brackets, which do not reach past the box nor over the middle of it", () => {
  const host = drawn({ rect: RECT, staffRect: { ...RECT, y: 30, height: 60 } });
  expect([...host.querySelectorAll("rect")].map(covers)).toEqual([
    [100, 30, 12, 60],
    [100, 50, 12, 10],
  ]);
  const frame = host.querySelector("path")!;
  expect(reach(frame)).toEqual([100, 50, 12, 10]);
  expect(frame.getAttribute("d")).toMatch(/^M103 .*H103M109 .*H109$/);
});

test("in input mode, cut to a sliver by a reserved area, it has no brackets that would reach past it", () => {
  const host = drawn({ rect: { ...RECT, height: 1 }, staffRect: RECT });
  expect(host.querySelector("path")).toBeNull();
  expect(host.querySelector("[data-cursor]")).not.toBeNull();
});

test("the note under the pointer is drawn at its place, as large as the staff", () => {
  const at = { x: 40, y: 20, space: 10, ledgers: [] };
  const note = (preview: NotePreview) => drawn({ rect: null, staffRect: null, preview }).querySelector("[data-note-preview]")!;
  const fret = note({ ...at, head: "fret", text: "12" });
  expect([fret.textContent!.trim(), fret.getAttribute("transform")]).toEqual(["12", "translate(40 20) scale(10)"]);
  expect(note({ ...at, head: "cross" }).querySelector("path")).not.toBeNull();
  const high = note({ ...at, head: "black", ledgers: [30, 20] });
  expect(high.querySelector("ellipse")).not.toBeNull();
  expect([...high.querySelectorAll("line")].map((line) => line.getAttribute("y1"))).toEqual(["1", "0"]);
});
