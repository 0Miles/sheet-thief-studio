// The beat a member taps to (docs/spec/playback.md, section 10): flashes, clicks, or both with the
// flashes later by a delay. The clicks are played by an audio context of its own, made as alphaTab
// makes its own, so that they take as long to be heard.
import { latencyTold } from "@studio/score-render";
import { readonly, ref } from "vue";

import { BEAT } from "./tapping";

export type BeatKind = "flash" | "click" | "both";

/** How long a flash is, in milliseconds: well under three a second. */
const FLASH = 120;
/** The context's clock is compared with the page's over the last frames only: it stands still while the output is changed. */
const COMPARED = 60;

/** One beat of sound: a click, and silence until the next. */
function clickBuffer(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, Math.round((BEAT / 1000) * context.sampleRate), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let at = 0; at < 0.03 * context.sampleRate; at++) {
    const time = at / context.sampleRate;
    samples[at] = 0.6 * Math.sin(2 * Math.PI * 1500 * time) * Math.exp(-time * 200);
  }
  return buffer;
}

const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** `delayOf`: how much later than the clicks the flashes are, with both. */
export function useBeat(delayOf: () => number) {
  /** The lamp is lit. */
  const lit = ref(false);
  const running = ref<BeatKind | null>(null);
  let context: AudioContext | undefined;
  let source: AudioBufferSourceNode | undefined;
  /** When the first beat is: the flash's by the page's clock, the click's by the context's; both in milliseconds. */
  let flashFrom = 0;
  let clickFrom = 0;
  /** How far the context's clock was ahead of the page's, at each of the last frames. */
  let ahead: number[] = [];
  /** How late each flash was drawn. */
  let late: number[] = [];
  let frame = 0;
  let reported = 0;

  /** By the page's clock, when alphaTab would tell that a click plays: the context's clock goes on by blocks, and is right as one starts. */
  const clicksFrom = () => clickFrom - Math.max(...ahead);

  function draw(): void {
    frame = requestAnimationFrame(draw);
    const now = performance.now();
    if (context !== undefined) {
      if (context.state === "running") ahead = [...ahead.slice(1 - COMPARED), context.currentTime * 1000 - now];
      reported = latencyTold(context) || reported;
    }
    if (running.value === "click" || (running.value === "both" && ahead.length === 0)) return;
    const since = now - (running.value === "both" ? clicksFrom() + delayOf() : flashFrom);
    const into = ((since % BEAT) + BEAT) % BEAT;
    const nowLit = since >= 0 && into < FLASH;
    if (nowLit && !lit.value) late.push(into);
    lit.value = nowLit;
  }

  /** To be called as a press is over too: Safari lets a page sound only then, for a touch. */
  function wake(): void {
    if (context?.state !== "running") void context?.resume().catch(() => {});
  }

  /** To be called as the member presses something: no browser lets a page sound before. */
  function start(kind: BeatKind): void {
    stop();
    // Open during the flashes too: headphones take a moment to wake up.
    context ??= new AudioContext();
    wake();
    running.value = kind;
    late = [];
    flashFrom = performance.now() + BEAT;
    if (kind !== "flash") {
      source = new AudioBufferSourceNode(context, { buffer: clickBuffer(context), loop: true });
      source.connect(context.destination);
      clickFrom = context.currentTime * 1000 + BEAT;
      source.start(clickFrom / 1000);
    }
    draw();
  }

  function stop(): void {
    cancelAnimationFrame(frame);
    source?.stop();
    source?.disconnect();
    source = undefined;
    lit.value = false;
    running.value = null;
  }

  return {
    lit: readonly(lit),
    running: readonly(running),
    start,
    stop,
    wake,
    /** When the first beat was, as seen on the page or given to the audio system; null while no sound comes out. */
    origin: (): number | null => (running.value === "flash" ? flashFrom + median(late) : ahead.length === 0 ? null : clicksFrom()),
    /** What the browser tells of the delay of the clicks, in milliseconds; 0 for nothing. */
    reported: () => reported,
    /** The member is done: the output is given back. */
    close(): void {
      stop();
      void context?.close().catch(() => {});
      context = undefined;
      ahead = [];
      reported = 0;
    },
  };
}
