// The musical icons (src/musicIcons.ts) and what draws them (src/components/MusicIcon.vue).
import { BEND_TYPES, DYNAMICS, HARMONICS, NOTE_VALUES, SLIDE_INS, SLIDE_OUTS } from "@studio/score-model";
import { afterEach, expect, test } from "vitest";
import { createApp, h } from "vue";

import MusicIcon from "../src/components/MusicIcon.vue";
import { LINE_WIDTH, MUSIC_ICONS, type MusicIconName, type MusicIconShape } from "../src/musicIcons";

const NAMES = Object.keys(MUSIC_ICONS) as MusicIconName[];
const shapeOf = (name: MusicIconName): MusicIconShape => MUSIC_ICONS[name];

/** How many numbers each command of these paths takes. */
const NUMBERS: Readonly<Record<string, number>> = { M: 2, l: 2, h: 1, v: 1, c: 6, z: 0 };

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where a cubic curve is at `t`, on one axis. */
const onCurve = (t: number, from: number, one: number, two: number, to: number): number => (1 - t) ** 3 * from + 3 * (1 - t) ** 2 * t * one + 3 * (1 - t) * t ** 2 * two + t ** 3 * to;

/** The box around a path, its curves followed in 20 steps. Throws on what is no path of this file. */
function boxOf(d: string): Box {
  if (!/^M(?:[Mlhvcz]|-?\d+|[ ])+$/.test(d)) throw new Error(`Not a path of whole numbers: ${d}`);
  const box: Box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  let [x, y, startX, startY] = [0, 0, 0, 0];
  const see = (atX: number, atY: number): void => {
    box.left = Math.min(box.left, atX);
    box.top = Math.min(box.top, atY);
    box.right = Math.max(box.right, atX);
    box.bottom = Math.max(box.bottom, atY);
  };
  for (const [, command, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const numbers = [...rest!.matchAll(/-?\d+/g)].map(Number);
    const each = NUMBERS[command!]!;
    if (each === 0 ? numbers.length > 0 : numbers.length === 0 || numbers.length % each !== 0) throw new Error(`${command} with ${numbers.length} numbers: ${d}`);
    if (command === "z") [x, y] = [startX, startY];
    for (let index = 0; index < numbers.length; index += each) {
      const part = numbers.slice(index, index + each);
      if (command === "M") [x, y, startX, startY] = [part[0]!, part[1]!, part[0]!, part[1]!];
      else if (command === "h") x += part[0]!;
      else if (command === "v") y += part[0]!;
      else {
        if (command === "c") {
          const [oneX, oneY, twoX, twoY, toX, toY] = part as [number, number, number, number, number, number];
          for (let step = 1; step < 20; step += 1) see(onCurve(step / 20, x, x + oneX, x + twoX, x + toX), onCurve(step / 20, y, y + oneY, y + twoY, y + toY));
        }
        x += part[each - 2]!;
        y += part[each - 1]!;
      }
      see(x, y);
    }
  }
  return box;
}

/** The box around a whole icon, the thickness of its lines with it. */
function drawnBox({ paths, lines }: MusicIconShape): Box {
  const boxes = [...paths.map(boxOf), ...lines.map(boxOf).map(({ left, top, right, bottom }) => ({ left: left - LINE_WIDTH / 2, top: top - LINE_WIDTH / 2, right: right + LINE_WIDTH / 2, bottom: bottom + LINE_WIDTH / 2 }))];
  return { left: Math.min(...boxes.map((box) => box.left)), top: Math.min(...boxes.map((box) => box.top)), right: Math.max(...boxes.map((box) => box.right)), bottom: Math.max(...boxes.map((box) => box.bottom)) };
}

const unmount: (() => void)[] = [];

function mounted(name: MusicIconName, attributes: Record<string, string> = {}): SVGElement {
  const host = document.createElement("div");
  const app = createApp({ render: () => h(MusicIcon, { name, ...attributes }) });
  app.mount(host);
  unmount.push(() => app.unmount());
  return host.querySelector("svg")!;
}

afterEach(() => {
  for (const each of unmount.splice(0)) each();
});

test("every icon is drawn wholly inside its view box, in the middle from left to right", () => {
  for (const name of NAMES) {
    const shape = shapeOf(name);
    expect([name, shape.paths.length + shape.lines.length > 0]).toEqual([name, true]);
    const [minX, minY, width, height] = shape.viewBox.split(" ").map(Number) as [number, number, number, number];
    const box = drawnBox(shape);
    expect([name, box.left >= minX, box.top >= minY, box.right <= minX + width, box.bottom <= minY + height]).toEqual([name, true, true, true, true]);
    // No more than 1px off in a 20px button.
    expect([name, Math.abs((box.left + box.right) / 2 - (minX + width / 2)) <= width / 20]).toEqual([name, true]);
  }
});

test("no two icons are the same", () => {
  const drawings = NAMES.map((name) => JSON.stringify(shapeOf(name)));
  expect(new Set(drawings).size).toBe(NAMES.length);
});

test("what the score model names has an icon by that name", () => {
  const named: MusicIconName[] = [
    ...NOTE_VALUES.map((value) => `note-${value}` as const),
    ...DYNAMICS.map((dynamic) => `dynamic-${dynamic}` as const),
    ...SLIDE_OUTS.map((slide) => `slideOut-${slide}` as const),
    ...SLIDE_INS.map((slide) => `slideIn-${slide}` as const),
    ...BEND_TYPES.map((bend) => `bend-${bend}` as const),
    ...HARMONICS.map((harmonic) => `harmonic-${harmonic}` as const),
  ];
  expect(named.filter((name) => !Object.hasOwn(MUSIC_ICONS, name))).toEqual([]);
});

test("the note values stand on one line, and a shorter one is no less tall than a longer one", () => {
  const boxes = NOTE_VALUES.map((value) => drawnBox(shapeOf(`note-${value}`)));
  const bottoms = boxes.map((box) => box.bottom);
  // The heads differ in height by a hair: a quarter of a pixel of a 20px button.
  expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(6);
  // Longest first: the tops only go up, but for the rounding to the grid.
  boxes.slice(1).forEach((box, index) => expect(box.top).toBeLessThanOrEqual(boxes[index]!.top + 1));
});

test("MusicIcon draws the icon in the colour and at the size of the text, hidden from assistive technology", () => {
  const svg = mounted("volta");
  expect(svg.getAttribute("aria-hidden")).toBe("true");
  expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual(["1em", "1em"]);
  expect(svg.getAttribute("viewBox")).toBe(MUSIC_ICONS.volta.viewBox);
  const filled = [...svg.querySelectorAll('path[fill="currentColor"]')];
  const stroked = [...svg.querySelectorAll('path[stroke="currentColor"]')];
  expect(filled.map((path) => path.getAttribute("d"))).toEqual(MUSIC_ICONS.volta.paths);
  expect(stroked.map((path) => path.getAttribute("d"))).toEqual(MUSIC_ICONS.volta.lines);
  expect(stroked.every((path) => path.getAttribute("fill") === "none" && path.getAttribute("stroke-width") === String(LINE_WIDTH))).toBe(true);
});

test("MusicIcon takes a size of its own from the element that holds it", () => {
  const svg = mounted("accent", { width: "24", height: "24" });
  expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual(["24", "24"]);
});
