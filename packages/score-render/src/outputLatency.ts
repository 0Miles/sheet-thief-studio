// How long the sound takes from alphaTab to the member's ears, as the browser tells it
// (docs/spec/playback.md, section 9). alphaTab's positions are of what it gave the audio system,
// not of what is heard yet: over Bluetooth, some tenths of a second earlier.
import type * as alphaTab from "@coderline/alphatab";

/** What the browser says is asked for again after so long: no event tells that the output is another one, or how long it takes now. */
export const LATENCY_ASKED_EVERY = 1000;
/** No output takes longer: a browser that says so is wrong. */
const LATENCY_MOST = 1000;

/** What the browser tells of how long an audio context's output takes, in milliseconds; 0 when it tells nothing, or what cannot be. */
export function latencyTold(context: Partial<Pick<AudioContext, "outputLatency">> | null | undefined): number {
  const told = (context?.outputLatency ?? 0) * 1000;
  return told > 0 && told <= LATENCY_MOST ? told : 0;
}

/**
 * What alphaTab 1.9 plays through (`AlphaSynthWebAudioOutputBase`), left out of its types: its
 * audio context, null before it is open and after it is closed; and, where there are no audio
 * worklets (a page that is not secure), its script processor while it plays. The only place that
 * knows of them.
 */
interface Output {
  context?: Partial<AudioContext> | null;
  _audioNode?: Partial<ScriptProcessorNode> | null;
}
const outputOf = (player: alphaTab.synth.IAlphaSynth | null) => player?.output as Output | undefined;

/**
 * How long what alphaTab gave its script processor waits there, in milliseconds: it tells its
 * position at the end of a buffer as it fills it, while the one before starts to play. An audio
 * worklet is given blocks of a few milliseconds.
 */
function bufferedIn(output: Output | undefined): number {
  const rate = output?.context?.sampleRate ?? 0;
  return rate > 0 ? (2 * (output?._audioNode?.bufferSize ?? 0) * 1000) / rate : 0;
}

/**
 * How long what a player tells the position of takes to be heard, in milliseconds. A browser that tells none, or one that cannot
 * be (0, as Chromium says until it has played for a moment), leaves the last one it told: 0 at first.
 * `correct` makes of it what it is taken for; what waits in the script processor is added to that.
 */
export function outputLatencyOf(player: () => alphaTab.synth.IAlphaSynth | null, correct: (reported: number) => number): () => number {
  let latency = 0;
  let askedAt = -Infinity;
  return () => {
    const now = performance.now();
    const output = outputOf(player());
    if (now - askedAt >= LATENCY_ASKED_EVERY) {
      const told = latencyTold(output?.context);
      if (told > 0) {
        latency = told;
        askedAt = now;
      }
    }
    return correct(latency) + bufferedIn(output);
  };
}
