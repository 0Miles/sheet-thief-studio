// The drum pads (src/components/DrumPads.vue): the 18 pieces, their keys, and what a pad runs.
import type { EditorAction } from "@studio/score-editor";
import { DRUM_PIECES } from "@studio/score-model";
import { afterEach, expect, test } from "vitest";
import { createApp, h, nextTick, shallowReactive } from "vue";

import DrumPads from "../src/components/DrumPads.vue";

type Props = InstanceType<typeof DrumPads>["$props"];

const unmount: (() => void)[] = [];

function mounted(given: Partial<Props> = {}) {
  const ran: EditorAction[] = [];
  const closed: true[] = [];
  const props = shallowReactive<Props>({ editable: true, keyOf: () => null, ...given });
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h(DrumPads, { ...props, onRun: (action: EditorAction) => ran.push(action), onClose: () => closed.push(true) }) });
  app.mount(host);
  unmount.push(() => {
    app.unmount();
    host.remove();
  });
  const pads = [...host.querySelectorAll<HTMLButtonElement>("[data-piece]")];
  const pad = (piece: string) => pads.find((each) => each.dataset.piece === piece)!;
  return { host, ran, closed, pads, pad };
}

const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const focused = () => (document.activeElement as HTMLElement).dataset.piece;

afterEach(() => {
  for (const each of unmount.splice(0)) each();
});

test("there is a pad for each of the 18 pieces, and it enters its piece", () => {
  const { pads, ran } = mounted();
  expect(pads.map((pad) => pad.dataset.piece)).toEqual(Object.keys(DRUM_PIECES));
  for (const pad of pads) pad.click();
  expect(ran).toEqual(Object.keys(DRUM_PIECES).map((piece) => ({ effect: "drum", piece, chord: false })));
});

test("a pad shows its piece in both languages, and its key where it has one", () => {
  const { pad } = mounted({ keyOf: (action) => (action.effect === "drum" && action.piece === "snare" ? (action.chord ? "Shift+B" : "B") : null) });
  expect(pad("snare").textContent).toContain("小鼓");
  expect(pad("snare").textContent).toContain("Snare");
  expect([pad("snare").querySelector("kbd")!.textContent, pad("snare").title]).toEqual(["B", "小鼓（B）"]);
  expect([pad("cowbell").querySelector("kbd"), pad("cowbell").title]).toEqual([null, "牛鈴"]);
});

test("with Shift held, or the switch on, a pad adds its piece to the beat just written", async () => {
  const { host, pad, ran } = mounted({ keyOf: (action) => (action.effect === "drum" && action.chord ? "Shift+B" : "B") });
  pad("snare").dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  host.querySelector<HTMLInputElement>("[data-to-beat]")!.click();
  await nextTick();
  expect([pad("snare").querySelector("kbd")!.textContent, pad("snare").title]).toEqual(["B", "同一拍加上小鼓（Shift+B）"]);
  pad("crash").click();
  expect(ran).toEqual([
    { effect: "drum", piece: "snare", chord: true },
    { effect: "drum", piece: "crash", chord: true },
  ]);
});

test("the pads are greyed out and enter nothing where the member may not change the score", () => {
  const { pads, ran } = mounted({ editable: false });
  for (const pad of pads) pad.click();
  expect(pads.every((pad) => pad.getAttribute("aria-disabled") === "true" && pad.title.endsWith("：目前不能修改"))).toBe(true);
  expect(ran).toEqual([]);
});

test("the pads are one stop of the Tab key, and the arrow keys go along the rows and between them", async () => {
  const { pads, pad } = mounted();
  // Rows of six, which jsdom does not lay out.
  pads.forEach((each, index) => Object.defineProperty(each, "offsetTop", { value: Math.floor(index / 6) * 48 }));
  expect(pads.filter((each) => each.tabIndex === 0)).toEqual([pad("kick")]);
  pad("kick").focus();
  const visited = ["ArrowRight", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "End", "ArrowRight", "ArrowUp"].map((key) => {
    press(key);
    return pads.findIndex((each) => each.dataset.piece === focused());
  });
  expect(visited).toEqual([1, 7, 13, 13, 7, 17, 0, 0]);
  press("ArrowDown");
  await nextTick();
  expect(pads.filter((each) => each.tabIndex === 0)).toEqual([pads[6]]);
});

test("the panel is closed with its button", () => {
  const { host, closed } = mounted();
  host.querySelector<HTMLButtonElement>("[data-close-drum-pads]")!.click();
  expect(closed).toEqual([true]);
});
