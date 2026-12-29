// Measuring the delay of the sound (src/components/CalibrationDialog.vue; docs/spec/playback.md,
// section 10): the steps, and what stops them. The audio context is a stand-in whose clock is the page's.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp, h, nextTick, reactive } from "vue";

import CalibrationDialog from "../src/components/CalibrationDialog.vue";
import { CALIBRATION_KEY } from "../src/calibration";
import { strings } from "../src/strings";
import { BEAT, TAPS } from "../src/tapping";

const text = strings.score.calibration;

/** The browser lets the page sound: Safari, only once a touch is over. */
let allowed = true;
let contexts: StandInContext[] = [];
class StandInContext {
  state = "suspended";
  sampleRate = 1000;
  /** How long its clock stood still. */
  stood = 0;
  outputLatency = 0.05;
  destination = {};
  private from = 0;
  constructor() {
    contexts.push(this);
  }
  get currentTime() {
    return this.state === "running" ? (performance.now() - this.from - this.stood) / 1000 : 0;
  }
  resume() {
    if (allowed && this.state === "suspended") {
      this.state = "running";
      this.from = performance.now();
    }
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
}
class StandInSource {
  connect() {}
  disconnect() {}
  start() {}
  stop() {}
}

const props = reactive({ visible: false, playing: false });
let closed = 0;
let unmount = () => {};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.stubGlobal("AudioContext", StandInContext);
  vi.stubGlobal("AudioBufferSourceNode", StandInSource);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  localStorage.clear();
  allowed = true;
  contexts = [];
  closed = 0;
  Object.assign(props, { visible: false, playing: false });
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h(CalibrationDialog, { ...props, onClose: () => closed++ }) });
  app.mount(host);
  unmount = () => {
    app.unmount();
    host.remove();
  };
  props.visible = true;
  await settled();
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settled(): Promise<void> {
  for (let tick = 0; tick < 4; tick++) await nextTick();
}
async function pass(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await settled();
}
const one = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector);
const button = (label: string) => [...document.querySelectorAll("button")].find((each) => each.textContent.trim() === label)!;
const step = () => one("[data-step]")!.dataset.step;

/** A press of the pad, by the page's clock as the test has it. */
async function press(): Promise<void> {
  const event = new MouseEvent("pointerdown", { button: 0, bubbles: true });
  Object.defineProperty(event, "timeStamp", { value: performance.now() });
  one("[data-pad]")!.dispatchEvent(event);
  await settled();
}
/** The pad started, and tapped so long after each beat. */
async function tap(after: number, taps = TAPS): Promise<void> {
  await press();
  await pass(BEAT + after);
  for (let at = 0; at < taps; at++) {
    await press();
    if (at < taps - 1) await pass(BEAT);
  }
}

test("flashes, then clicks, then the difference, which is kept", async () => {
  await tap(30);
  await pass(1000);
  expect(step()).toBe("click");
  await tap(280);
  await pass(1000);
  expect(step()).toBe("adjust");
  const delay = Number(one<HTMLInputElement>("input")!.value);
  // The flashes are drawn in frames of 16 ms.
  expect(Math.abs(delay - 250)).toBeLessThanOrEqual(20);
  one("[data-save]")!.click();
  expect(JSON.parse(localStorage.getItem(CALIBRATION_KEY)!)).toEqual({ delay, reported: 50, on: true });
  expect(closed).toBe(1);
});

test("the output stands still for a moment while tapping: each tap is by the clicks as they were then", async () => {
  await tap(30);
  await pass(1000);
  await tap(430, 12);
  // The clicks come later from here on, and the member goes along.
  contexts[0]!.stood += 300;
  await pass(BEAT + 300);
  for (let at = 0; at < 4; at++) {
    await press();
    await pass(BEAT);
  }
  await pass(1000);
  expect(step()).toBe("adjust");
  expect(Math.abs(Number(one<HTMLInputElement>("input")!.value) - 400)).toBeLessThanOrEqual(40);
});

test("on its way out the dialog can be pressed still: nothing starts", async () => {
  props.visible = false;
  await nextTick();
  one("[data-pad]")?.dispatchEvent(new MouseEvent("pointerdown", { button: 0, bubbles: true }));
  expect(contexts).toEqual([]);
});

test("one tap too many starts nothing", async () => {
  await tap(30);
  await pass(300);
  await press();
  await pass(700);
  expect([step(), button(text.start)]).toEqual(["click", one("[data-pad]")]);
});

test.each([
  ["too few", async () => tap(30, 5), text.few],
  ["on no beat", async () => {
    await press();
    await pass(BEAT);
    for (let at = 0; at < TAPS; at++) {
      await press();
      await pass(730);
    }
  }, text.unsteady],
])("taps %s: said, and tried again from there", async (_, taps, said) => {
  await taps();
  await pass(30 * BEAT);
  expect([step(), one("[data-error]")?.textContent]).toEqual(["flash", said]);
  await press();
  expect(one("[data-error]")).toBeNull();
});

test("sound is asked for again as a press is over", async () => {
  allowed = false;
  await press();
  expect(contexts[0]!.state).toBe("suspended");
  allowed = true;
  one("[data-pad]")!.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true }));
  expect(contexts[0]!.state).toBe("running");
  // And is no second press.
  await settled();
  expect(one("[data-pad]")!.textContent).toContain(text.tap);
});

describe("the score plays", () => {
  test("tapping stops, and starts again only once it does not", async () => {
    await tap(30, 5);
    props.playing = true;
    await settled();
    expect(one("[data-playing]")).not.toBeNull();
    await press();
    expect(one("[data-pad]")!.textContent.trim()).toBe(text.start);
    props.playing = false;
    await settled();
    await press();
    expect(one("[data-pad]")!.textContent).toContain(text.tap);
  });

  test("nothing can be kept meanwhile", async () => {
    props.playing = true;
    await settled();
    button(text.bySlider).click();
    await settled();
    expect([contexts.length, one<HTMLButtonElement>("[data-save]")!.disabled]).toEqual([0, true]);
  });
});

test.each(["closed", "taken off the page"])("%s: the output is given back, and nothing goes on", async (how) => {
  await tap(30, 5);
  if (how === "closed") props.visible = false;
  else unmount();
  await settled();
  expect([contexts.map(({ state }) => state), vi.getTimerCount()]).toEqual([["closed"], 0]);
});
