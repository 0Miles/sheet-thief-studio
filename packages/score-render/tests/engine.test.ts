// The player while it makes a new sound (docs/spec/playback.md, sections 3 and 4.1). alphaTab
// stops and rewinds to make it, and its worker reports every step later, in a fixed order. The
// alphaTab API is replaced here by a stand-in that reports nothing by itself: the test sends the
// worker's reports, in alphaTab 1.9's order (`newSound`), and the stand-in's cached state and
// position change only with them, as alphaTab's do. Everything else is alphaTab's own: the
// settings, the model, the projection, and the tick lookup made with the sound.
import { readFile } from "node:fs/promises";

import * as alphaTab from "@coderline/alphatab";
import { addPart, createScore, type Cursor, docToJson, extendSelection, insertBars, type Mark, type PartKind, type ScoreJSON, selectBars, UNITS } from "@studio/score-model";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as Y from "yjs";

import type { InkMessage } from "../src/ink";
import { createAlphaTabEngine, type EngineOptions, type PlayerState, type Rect, type ScoreColors, type ScoreEngine } from "../src/index";

const { PlayerState: AtState } = alphaTab.synth;
/** A bar of 4/4, in ticks. */
const BAR = 3840;

class Event<T = void> {
  private listeners: ((value: T) => void)[] = [];
  on(listener: (value: T) => void): void {
    this.listeners.push(listener);
  }
  emit(value: T): void {
    for (const listener of this.listeners) listener(value);
  }
}

interface Position {
  currentTick: number;
  endTick: number;
  currentTime: number;
  endTime: number;
}

/**
 * alphaTab's API as far as the engine uses it. What alphaTab does on the page's thread happens at
 * once (the drawing, the tick lookup of a new sound); what its worker reports, the test sends.
 */
class StandIn {
  readonly settings: alphaTab.Settings;
  readonly renderer = {
    /** The one that asks the worker to draw: it has no layout to look into. */
    instance: {},
    preRender: new Event<boolean>(),
    partialLayoutFinished: new Event<{ id: string; y: number; height: number; firstMasterBarIndex: number }>(),
    partialRenderFinished: new Event<{ firstMasterBarIndex: number; lastMasterBarIndex: number }>(),
  };
  readonly postRenderFinished = new Event();
  readonly error = new Event<Error>();
  readonly playerReady = new Event();
  readonly playerStateChanged = new Event<{ state: alphaTab.synth.PlayerState }>();
  readonly playerFinished = new Event();
  readonly playerPositionChanged = new Event<Position>();
  readonly midiLoaded = new Event();
  readonly beatMouseUp = new Event<alphaTab.model.Beat | null>();
  /** The player behind the API: a sound the worker could not take is reported by it alone; the channels' mix is set on it. */
  readonly player = new StandInPlayer();
  score: alphaTab.model.Score | null = null;
  tickCache: alphaTab.midi.MidiTickLookup | null = null;
  /** Where alphaTab drew: nothing, unless a test says where (`drawnLookup`). */
  boundsLookup: alphaTab.rendering.BoundsLookup | null = null;
  isLooping = false;
  metronomeVolume = 0;
  countInVolume = 0;
  playbackSpeed = 1;
  private range: alphaTab.synth.PlaybackRange | null = null;
  /** Every loop the engine gave alphaTab, in order: `start-end`, or `none`. */
  readonly ranges: string[] = [];
  /** The sound font is in: alphaTab makes a new model's sound as it gets the model. */
  ready = false;
  /** What the engine asked of alphaTab, in order; `seek:<tick>` for a position set. */
  readonly calls: string[] = [];
  /** How many notes each sound made holds, in order. */
  readonly heard: number[] = [];
  /** As the worker last reported them (alphaTab's caches). */
  reportedState = AtState.Paused;
  reportedTick = 0;

  /** The tracks drawn last (alphaTab's `tracks`): those of `renderScore`, or of `renderTracks`. */
  tracks: alphaTab.model.Track[] = [];
  /** The workers alphaTab makes in its constructor, in its order: the one that lays out (`useWorkers`), then the player's. */
  readonly layoutWorker: EventTarget | null = null;
  readonly synthWorker: EventTarget | null = null;
  destroyed = false;
  /** The entry of the page's table of music fonts this API uses. */
  readonly webFont: WebFont;
  /**
   * How many other fonts of its font's family were on the page, failed, when this API was made.
   * alphaTab 1.9 checks its font by family (`FontLoadingChecker`: `document.fonts.load` and
   * `check`): with one, the check never passes and alphaTab never draws, telling no one (#198).
   */
  readonly failedNamesakes: number;

  constructor(_element: unknown, settings: alphaTab.Settings) {
    this.settings = settings;
    standIns.push(this);
    // The music font on the page, as alphaTab 1.9 registers it (`_createStyleElements`): one
    // entry of a table of the page for each set of sources, shared by the APIs made with them; a
    // new entry is named after how many the table holds, so a name comes back once entries go.
    const urls = [...(settings.core.smuflFontSources ?? alphaTab.CoreSettings.buildDefaultSmuflFontSources(settings.core.fontDirectory)).values()];
    const sources = urls.join(",");
    let font = webFonts.get(sources);
    if (font === undefined) {
      const family = `alphaTab${webFonts.size === 0 ? "" : webFonts.size}`;
      const face: Face = { family: `"${family}"`, status: "unloaded" };
      // The style element that declares the font, as alphaTab writes it (`_createStyleElements`):
      // off the page, so is its font face.
      const style: Style = {
        textContent: `@font-face { font-display: block; font-family: '${family}'; src: ${urls.map((url) => `url(${JSON.stringify(url)}) format('woff2')`).join(",")}; }`,
        remove: () => {
          for (const [list, item] of [[fonts.faces, face], [fonts.styles, style]] as [unknown[], unknown][]) if (list.includes(item)) list.splice(list.indexOf(item), 1);
        },
      };
      font = { sources, family, face, style, usages: 0 };
      webFonts.set(sources, font);
      fonts.faces.push(face);
      fonts.styles.push(style);
    }
    font.usages += 1;
    this.webFont = font;
    const own = font.face;
    this.failedNamesakes = fonts.faces.filter((face) => face !== own && face.family === own.family && face.status === "error").length;
    (settings.display.resources as unknown as { smuflFontFamilyName: string }).smuflFontFamilyName = font.family;
    const MadeWorker = globalThis.Worker as unknown as (new () => EventTarget) | undefined;
    if (MadeWorker !== undefined) {
      if (settings.core.useWorkers) this.layoutWorker = new MadeWorker();
      if (settings.player.playerMode !== alphaTab.PlayerMode.Disabled) this.synthWorker = new MadeWorker();
    }
    // alphaTab 1.9's own listener, added before any of the page's (`_setupPlayerWrapper`): every
    // time the player is ready, each track drawn gets the volume written in its playback info.
    this.playerReady.on(() => {
      for (const track of this.tracks) {
        const volume = track.playbackInfo.volume / 16;
        this.player.setChannelVolume(track.playbackInfo.primaryChannel, volume);
        this.player.setChannelVolume(track.playbackInfo.secondaryChannel, volume);
      }
    });
  }

  get playbackRange(): alphaTab.synth.PlaybackRange | null {
    return this.range;
  }

  set playbackRange(range: alphaTab.synth.PlaybackRange | null) {
    this.range = range;
    this.ranges.push(range ? `${range.startTick}-${range.endTick}` : "none");
  }

  get playerState(): alphaTab.synth.PlayerState {
    return this.reportedState;
  }

  get tickPosition(): number {
    return this.reportedTick;
  }

  /** alphaTab keeps the position it is sent at once, and tells its worker. */
  set tickPosition(tick: number) {
    this.calls.push(`seek:${tick}`);
    this.reportedTick = tick;
  }

  renderScore(score: alphaTab.model.Score, trackIndexes?: number[]): void {
    this.calls.push("renderScore");
    this.tracks = trackIndexes ? trackIndexes.map((index) => score.tracks[index]!) : [...score.tracks];
    if (score === this.score) return;
    this.score = score;
    this.tickCache = null;
    if (this.ready) this.loadMidiForScore();
  }

  render(): void {
    this.calls.push("render");
  }

  renderTracks(tracks: alphaTab.model.Track[]): void {
    this.calls.push(`renderTracks:${tracks.map((track) => track.index).join(",")}`);
    this.tracks = tracks;
  }

  updateSettings(): void {
    this.calls.push(`updateSettings:${this.settings.display.scale}`);
  }

  /** The tick lookup is made at once, on the page's thread; the worker takes the sound later. */
  loadMidiForScore(): void {
    this.calls.push("loadMidi");
    const file = new alphaTab.midi.MidiFile();
    const generator = new alphaTab.midi.MidiFileGenerator(this.score!, this.settings, new alphaTab.midi.AlphaSynthMidiFileHandler(file));
    generator.generate();
    this.tickCache = generator.tickLookup;
    this.heard.push(file.events.filter((event) => event instanceof alphaTab.midi.NoteOnEvent).length);
  }

  play(): void {
    this.calls.push("play");
  }

  pause(): void {
    this.calls.push("pause");
  }

  stop(): void {
    this.calls.push("stop");
  }

  /** alphaTab downloads the sound font again; the worker reports how that went, as the test sends it. */
  loadSoundFont(data: unknown, append = false): boolean {
    this.calls.push(`loadSoundFont:${String(data)}:${append}`);
    return true;
  }

  /** The last API of an entry takes it off the table, and its font face off the page (alphaTab's `destroy`). */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const font = this.webFont;
    font.usages -= 1;
    if (font.usages > 0) return;
    if (webFonts.get(font.sources) === font) webFonts.delete(font.sources);
    font.style.remove();
  }

  /** The family of the music font on the page, as alphaTab set it. */
  get fontFamily(): string {
    return (this.settings.display.resources as unknown as { smuflFontFamilyName: string }).smuflFontFamilyName;
  }
}

/** A font face of the page: its family as CSS has it, quoted. */
interface Face {
  family: string;
  status: FontFaceLoadStatus;
}

/** A style element of the page, as far as the engine looks at it. */
interface Style {
  textContent: string;
  remove(): void;
}

/** An entry of alphaTab's table of the music fonts registered on the page (`BrowserUiFacade._registeredWebFonts`). */
interface WebFont {
  sources: string;
  family: string;
  face: Face;
  style: Style;
  usages: number;
}

/** alphaTab's table of the page, by the sources of each font. */
const webFonts = new Map<string, WebFont>();

/** The fonts of the page (`document.fonts`), as far as the engine looks at them. */
class StandInFonts extends EventTarget {
  readonly faces: Face[] = [];
  /** The style elements alphaTab put on the page, one for each font face of `faces` it declared. */
  readonly styles: Style[] = [];

  forEach(each: (face: Face) => void): void {
    [...this.faces].forEach(each);
  }

  /** This font face could not be downloaded: the browser says so once. */
  failedFace(face: Face): void {
    face.status = "error";
    this.dispatchEvent(Object.assign(new globalThis.Event("loadingerror"), { fontfaces: [face] }));
  }

  /**
   * The font of the family could not be downloaded: its face on the page that has not failed yet
   * (a face that failed says so once), or one of a family alphaTab has none of.
   */
  failed(family: string): void {
    let face = this.faces.find((each) => each.family === `"${family}"` && each.status !== "error");
    if (face === undefined) {
      face = { family: `"${family}"`, status: "unloaded" };
      this.faces.push(face);
    }
    this.failedFace(face);
  }
}

let fonts: StandInFonts;

/**
 * The mix of alphaTab's synthesizer, by MIDI channel, as its worker keeps it: a new sound changes
 * none of it, and clearing it (`resetChannelStates`) clears the mutes and the solos, not the volumes.
 */
class StandInPlayer {
  /** What alphaTab plays through; its audio context is left out of its types. */
  readonly output: { context: { outputLatency?: number; sampleRate?: number } | null; _audioNode?: { bufferSize: number } } = { context: null };
  readonly midiLoadFailed = new Event<Error>();
  /** The sound font could not be had: the download failed, the server refused it, or its bytes were not one. */
  readonly soundFontLoadFailed = new Event<Error>();
  readonly muted = new Set<number>();
  readonly soloed = new Set<number>();
  readonly volumes = new Map<number, number>();

  resetChannelStates(): void {
    this.muted.clear();
    this.soloed.clear();
  }

  setChannelMute(channel: number, mute: boolean): void {
    if (mute) this.muted.add(channel);
    else this.muted.delete(channel);
  }

  setChannelSolo(channel: number, solo: boolean): void {
    if (solo) this.soloed.add(channel);
    else this.soloed.delete(channel);
  }

  setChannelVolume(channel: number, volume: number): void {
    this.volumes.set(channel, volume);
  }
}

const standIns: StandIn[] = [];

vi.mock("@coderline/alphatab", async (importOriginal) => {
  const real = await importOriginal<typeof import("@coderline/alphatab")>();
  // Looked up when the engine makes its API, after this file has run.
  return {
    ...real,
    AlphaTabApi: function (element: unknown, settings: alphaTab.Settings) {
      return new StandIn(element, settings);
    },
  };
});

/** A score of `bars` empty bars of 4/4 and one guitar, or one part of another kind. */
function scoreOf(bars: number, kind: PartKind = "fretted"): ScoreJSON {
  const doc = new Y.Doc();
  createScore(doc, "Engine");
  insertBars(doc, { after: null, count: bars });
  addPart(doc, { name: "Part", kind });
  return docToJson(doc);
}

/** The cursor on the first part of a score, in its first voice. */
function place(json: ScoreJSON, barId: string, at = "0"): Cursor {
  return { partId: json.parts[0]!.id, barId, voice: "0:0", at, line: 1 };
}

/** The score with a quarter note on the top string of the guitar in a bar, by index. */
function withFret(json: ScoreJSON, bar: number, fret: number): ScoreJSON {
  const barId = json.bars[bar]!.id;
  const parts = json.parts.map((part) => ({ ...part, content: { ...part.content, [barId]: { "0:0": [{ at: "0", value: 4, dots: 0, notes: { s1: { fret } } }] } } }));
  return { ...json, parts } as ScoreJSON;
}

/** The first beat of the first voice of a bar of the guitar, by index, in the model alphaTab has. */
function beatIn(bar: number): alphaTab.model.Beat {
  return api.score!.tracks[0]!.staves[0]!.bars[bar]!.voices[0]!.beats[0]!;
}

let engine: ScoreEngine;
let api: StandIn;
let score: ScoreJSON;
/** Every state and every position the engine told, in order. */
let states: PlayerState[];
let positions: number[];

/** The worker reports a position. */
function at(tick: number): void {
  api.reportedTick = tick;
  api.playerPositionChanged.emit({ currentTick: tick, endTick: 8 * BAR, currentTime: 0, endTime: 0 });
}

/** The worker reports a state. */
function now(state: "playing" | "paused"): void {
  api.reportedState = state === "playing" ? AtState.Playing : AtState.Paused;
  api.playerStateChanged.emit({ state: api.reportedState });
}

/**
 * The worker took a new sound, reporting as alphaTab 1.9 does (`AlphaSynth.loadMidiFile` and the
 * page's side of its messages): it stopped, back at the start; ready (the page's side checks
 * before passing midiLoaded on); midiLoaded; ready again; at the start again.
 */
function newSound(): void {
  at(0);
  now("paused");
  api.playerReady.emit();
  api.midiLoaded.emit();
  api.playerReady.emit();
  at(0);
}

/**
 * The worker could not take the new sound, reporting as alphaTab 1.9 does: it stopped, back at
 * the start; ready (the page's side checks before passing the failure on); the failure, from
 * the player only (the API tells it as an error).
 */
function soundFailed(): void {
  at(0);
  now("paused");
  api.playerReady.emit();
  api.player.midiLoadFailed.emit(new Error("The sound could not be loaded"));
}

/** What the engine asked of alphaTab since the last call to this. */
let seen = 0;
function asked(): string[] {
  const calls = api.calls.slice(seen);
  seen = api.calls.length;
  return calls;
}

/** What the engine looks for in the browser to tell whether alphaTab 1.9 can make its player (`canPlaySound`). */
const AUDIO_GLOBALS = ["AudioContext", "webkitAudioContext", "Worker", "ScriptProcessorNode", "AudioWorkletNode"];

/**
 * A browser with only these of what alphaTab's player needs, on a secure page or not; by default
 * one that can play. Node has none of it; the engine looks for it when it is made.
 */
function browserWith(present: readonly string[] = ["AudioContext", "Worker", "ScriptProcessorNode"], secure = false): void {
  vi.unstubAllGlobals();
  for (const name of AUDIO_GLOBALS) vi.stubGlobal(name, present.includes(name) ? (name === "Worker" ? class extends EventTarget {} : class {}) : undefined);
  vi.stubGlobal("isSecureContext", secure);
  // Where the browser says it is back online.
  vi.stubGlobal("window", new EventTarget());
  // Another page: none of alphaTab's fonts registered on it.
  webFonts.clear();
  fonts = new StandInFonts();
  vi.stubGlobal("document", { fonts, querySelectorAll: (selector: string) => (selector === "style" ? [...fonts.styles] : []) });
}

/** The browser is back online. */
function backOnline(): void {
  window.dispatchEvent(new globalThis.Event("online"));
}

/** An element with nothing drawn in it (what the engine clears when it draws nothing). */
const HOST = { querySelector: () => null } as unknown as HTMLElement;

/** A new engine on an element with nothing drawn in it (`HOST`), and the stand-in for its alphaTab API. */
function makeEngine(options: Partial<EngineOptions> = {}): { made: ScoreEngine; stand: StandIn } {
  standIns.length = 0;
  const made = createAlphaTabEngine(HOST, { fontDirectory: "/font/", soundFont: "/soundfont/test.sf3", ...options });
  return { made, stand: standIns[0]! };
}

/** One more engine on the page, beside those there already (#151): without a player nor a worker, and the stand-in for its alphaTab API. */
function besideEngine(): { made: ScoreEngine; stand: StandIn } {
  const made = createAlphaTabEngine(HOST, { fontDirectory: "/font/", soundFont: null, useWorkers: false });
  return { made, stand: standIns.at(-1)! };
}

/** An engine drawing an 8-bar score, its worker up: alphaTab makes the first sound itself. */
function open(options: Pick<EngineOptions, "seekOnClick"> = {}): void {
  browserWith();
  ({ made: engine, stand: api } = makeEngine({ useWorkers: false, ...options }));
  score = scoreOf(8);
  engine.renderer.setScore(score);
  api.postRenderFinished.emit();
  api.ready = true;
  api.loadMidiForScore();
}

/** From now on, what the engine tells and asks is recorded. */
function listen(): void {
  states = [];
  positions = [];
  engine.player.onState((state) => states.push(state));
  engine.player.onPosition((position) => positions.push(position.tick));
  seen = api.calls.length;
}

/** An engine drawing an 8-bar score, its first sound in place, paused at the start; clicks seek with `seekOnClick`. */
function start(options: Pick<EngineOptions, "seekOnClick"> = {}): void {
  open(options);
  // The sound font is in, and so the player with the first sound.
  newSound();
  listen();
}

/** An engine drawing an 8-bar score whose worker has its first sound, but not the sound font yet: loading. */
function withoutSoundFont(): void {
  open();
  api.midiLoaded.emit();
  listen();
}

/**
 * The sound font could not be had, reported as alphaTab 1.9 does (the player's
 * `soundFontLoadFailed`, the API telling it as an error): the download failed, the server answered
 * with an error, or the worker could not read what came.
 */
function soundFontFailed(): void {
  api.player.soundFontLoadFailed.emit(new Error("Loading failed"));
}

/** The worker has the sound font, and so the player can play (alphaTab's `readyForPlayback`). */
function soundFontIn(): void {
  api.playerReady.emit();
}

beforeEach(() => start());
afterEach(() => vi.unstubAllGlobals());

/** Playing, as alphaTab reports it, at a tick. */
function playingAt(tick: number): void {
  engine.player.play();
  expect(asked()).toEqual(["play"]);
  now("playing");
  at(tick);
  states = [];
  positions = [];
}

/** A change of content, made in place in the model and drawn: the sound is not that of the score any more. */
function changeInPlace(): void {
  engine.renderer.patchBars(score, [score.bars[1]!.id]);
  api.postRenderFinished.emit();
  expect(asked()).toEqual(["render"]);
}

test("the first sound makes the player ready, paused", () => {
  expect(engine.player.state).toBe("paused");
});

test.each([
  ["no audio context", ["Worker", "ScriptProcessorNode", "AudioWorkletNode"], true],
  ["no worker", ["AudioContext", "ScriptProcessorNode", "AudioWorkletNode"], true],
  ["neither output node", ["AudioContext", "Worker"], true],
  ["audio worklets only, on a page that is not a secure context", ["AudioContext", "Worker", "AudioWorkletNode"], false],
])("a browser alphaTab cannot play in (%s): the player is left out, unavailable from the start, and asks nothing of alphaTab", async (_, present, secure) => {
  browserWith(present, secure);
  const { made, stand } = makeEngine();
  expect(stand.settings.player.playerMode).toBe(alphaTab.PlayerMode.Disabled);
  expect(made.player.state).toBe("unavailable");
  made.renderer.setScore(scoreOf(2));
  stand.postRenderFinished.emit();
  const told: PlayerState[] = [];
  made.player.onState((state) => told.push(state));
  const before = stand.calls.length;
  await made.player.load();
  made.player.play();
  made.player.pause();
  made.player.stop();
  made.player.seek(BAR);
  expect(stand.calls.slice(before)).toEqual([]);
  expect(made.player.state).toBe("unavailable");
  expect(told).toEqual([]);
});

test.each([
  ["a script processor", ["AudioContext", "Worker", "ScriptProcessorNode"], false],
  ["audio worklets alone, on a secure page", ["AudioContext", "Worker", "AudioWorkletNode"], true],
  ["the prefixed audio context of older Safari", ["webkitAudioContext", "Worker", "ScriptProcessorNode"], false],
])("a browser that can play with %s has the player, loading until its sound is in", (_, present, secure) => {
  browserWith(present, secure);
  const { made, stand } = makeEngine();
  expect(stand.settings.player.playerMode).toBe(alphaTab.PlayerMode.EnabledSynthesizer);
  expect(made.player.state).toBe("loading");
});

test("with no sound font, the player is left out whatever the browser can do", () => {
  const { made, stand } = makeEngine({ soundFont: null });
  expect(stand.settings.player.playerMode).toBe(alphaTab.PlayerMode.Disabled);
  expect(made.player.state).toBe("loading");
});

test("a sound font that could not be had: the player says it failed, and plays nothing", () => {
  withoutSoundFont();
  expect(engine.player.state).toBe("loading");
  soundFontFailed();
  expect(engine.player.state).toBe("failed");
  expect(states).toEqual(["failed"]);
  engine.player.play();
  expect(asked()).toEqual([]);
});

test("back online, a sound font that could not be had is downloaded again: loading meanwhile, then it plays", () => {
  withoutSoundFont();
  soundFontFailed();
  backOnline();
  expect(asked()).toEqual(["loadSoundFont:/soundfont/test.sf3:false"]);
  expect(engine.player.state).toBe("loading");
  soundFontIn();
  expect(states).toEqual(["failed", "loading", "paused"]);
  engine.player.play();
  expect(asked()).toEqual(["play"]);
});

test("retried, it is downloaded again, as often as it fails; never while it loads or once it is in", () => {
  withoutSoundFont();
  engine.player.retry();
  backOnline();
  expect(asked()).toEqual([]);
  soundFontFailed();
  engine.player.retry();
  // Asked for once: the retry under way is not asked again.
  engine.player.retry();
  backOnline();
  soundFontFailed();
  engine.player.retry();
  expect(asked()).toEqual(["loadSoundFont:/soundfont/test.sf3:false", "loadSoundFont:/soundfont/test.sf3:false"]);
  soundFontIn();
  engine.player.retry();
  backOnline();
  expect(asked()).toEqual([]);
  expect(states).toEqual(["failed", "loading", "failed", "loading", "paused"]);
});

test("back online before the download under way is told failed: it is downloaded again at once", () => {
  withoutSoundFont();
  backOnline();
  expect(asked()).toEqual([]);
  soundFontFailed();
  expect(asked()).toEqual(["loadSoundFont:/soundfont/test.sf3:false"]);
  expect(states).toEqual(["failed", "loading"]);
  // Only once: failing again, it waits for the next time the browser is back online, or a retry.
  soundFontFailed();
  expect(asked()).toEqual([]);
  expect(engine.player.state).toBe("failed");
  soundFontIn();
  expect(engine.player.state).toBe("paused");
});

test("destroyed, the engine does not hear the browser come back online, and tells the page nothing more", () => {
  withoutSoundFont();
  soundFontFailed();
  engine.destroy();
  backOnline();
  expect(asked()).toEqual([]);
  states = [];
  soundFontIn();
  at(BAR);
  expect(states).toEqual([]);
  expect(positions).toEqual([]);
});

test("destroyed while the sound font is downloaded, its failure told after is told to no one", () => {
  withoutSoundFont();
  engine.destroy();
  soundFontFailed();
  backOnline();
  expect(states).toEqual([]);
  expect(asked()).toEqual([]);
});

test.each([
  ["a browser that cannot play", { present: ["AudioContext", "Worker"] }],
  ["no sound font", { soundFont: null }],
] as const)("with %s, neither a retry nor the browser back online downloads anything", (_, setup) => {
  browserWith("present" in setup ? setup.present : undefined);
  const { made, stand } = makeEngine("soundFont" in setup ? { soundFont: setup.soundFont } : {});
  const before = made.player.state;
  made.player.retry();
  backOnline();
  expect(stand.calls).toEqual([]);
  expect(made.player.state).toBe(before);
});

test("changed in place while the sound font was not in: the sound is made again once it is, and nothing older is heard", async () => {
  withoutSoundFont();
  soundFontFailed();
  changeInPlace();
  // Nothing to make the sound with yet.
  await engine.player.load();
  expect(asked()).toEqual([]);
  engine.player.retry();
  expect(asked()).toEqual(["loadSoundFont:/soundfont/test.sf3:false"]);
  soundFontIn();
  expect(asked()).toEqual(["loadMidi"]);
  newSound();
  expect(asked()).toEqual(["seek:0"]);
  expect(engine.player.state).toBe("paused");
});

test("while it plays, a new sound: never paused, the start it went back to is never told, and it plays on from where it was", async () => {
  playingAt(5000);
  changeInPlace();
  const loaded = engine.player.load();
  expect(asked()).toEqual(["loadMidi"]);
  newSound();
  await loaded;
  expect(asked()).toEqual(["seek:5000", "play"]);
  // The worker goes there and plays on.
  at(5000);
  now("playing");
  at(5100);
  expect(states).toEqual([]);
  expect(positions).toEqual([5000, 5100]);
  expect(engine.player.state).toBe("playing");
});

test("paused before alphaTab reported it, then a new sound: it stays paused, where it was", async () => {
  playingAt(5000);
  engine.player.pause();
  expect(asked()).toEqual(["pause"]);
  changeInPlace();
  const loaded = engine.player.load();
  // The worker pauses, then takes the new sound: the page hears of both only now.
  now("paused");
  newSound();
  await loaded;
  expect(asked()).toEqual(["loadMidi", "seek:5000"]);
  expect(engine.player.state).toBe("paused");
  expect(positions).toEqual([]);
});

test("a second new sound before alphaTab reports playing again: it plays on, from the same place", async () => {
  playingAt(5000);
  changeInPlace();
  const first = engine.player.load();
  newSound();
  await first;
  expect(asked()).toEqual(["loadMidi", "seek:5000", "play"]);
  // Changed again before the worker reports the seek and the play.
  changeInPlace();
  const second = engine.player.load();
  expect(asked()).toEqual(["loadMidi"]);
  at(5000);
  now("playing");
  newSound();
  await second;
  expect(asked()).toEqual(["seek:5000", "play"]);
  expect(states).toEqual([]);
  expect(positions).toEqual([]);
});

test("stopped while the new sound is made: it does not play again, and stays at the start", async () => {
  playingAt(5000);
  changeInPlace();
  const loaded = engine.player.load();
  engine.player.stop();
  expect(engine.player.state).toBe("paused");
  newSound();
  await loaded;
  expect(asked()).toEqual(["loadMidi", "stop", "seek:0"]);
  expect(engine.player.state).toBe("paused");
});

test("paused while the new sound is made: it does not play again, and stays where it was", async () => {
  playingAt(5000);
  changeInPlace();
  const loaded = engine.player.load();
  engine.player.pause();
  expect(engine.player.state).toBe("paused");
  newSound();
  await loaded;
  expect(asked()).toEqual(["loadMidi", "pause", "seek:5000"]);
  expect(states).toEqual(["paused"]);
});

test("paused, a change of the bars makes a new sound and playback stays where it was", () => {
  at(5000);
  positions = [];
  const nine = scoreOf(9);
  engine.renderer.setScore(nine);
  expect(asked()).toEqual(["renderScore", "loadMidi"]);
  newSound();
  expect(asked()).toEqual(["seek:5000"]);
  at(5000);
  expect(positions).toEqual([5000]);
  expect(engine.player.state).toBe("paused");
  expect(states).toEqual([]);
});

test("played while a new model's sound is made: it plays from the start of the bar asked, once the sound is in", () => {
  const nine = scoreOf(9);
  engine.renderer.setScore(nine);
  // alphaTab makes the tick lookup of the new model with it, before the worker has the sound.
  const third = engine.player.tickOf(nine.bars[2]!.id);
  expect(third).toBe(2 * BAR);
  engine.player.seek(third!);
  engine.player.play();
  expect(asked()).toEqual(["renderScore", "loadMidi", `seek:${2 * BAR}`]);
  newSound();
  expect(asked()).toEqual([`seek:${2 * BAR}`, "play"]);
});

test("a change of content that needs a new model makes the sound once, not again when asked", async () => {
  // A second voice in a bar: the bars cannot be replaced in place, the model is made again.
  const barId = score.bars[1]!.id;
  const twoVoices: ScoreJSON = {
    ...score,
    parts: score.parts.map((part) => ({ ...part, content: { ...part.content, [barId]: { "0:0": [], "0:1": [{ id: "b1", value: 4, dots: 0, notes: {} }] } } })) as ScoreJSON["parts"],
  };
  engine.renderer.patchBars(twoVoices, [barId]);
  api.postRenderFinished.emit();
  const loaded = engine.player.load();
  newSound();
  await loaded;
  expect(asked().filter((call) => call === "loadMidi")).toEqual(["loadMidi"]);
});

test("a change that waits for the drawing before it is heard too: the sound is made once it is in the model, and is in place only then", async () => {
  const first = withFret(score, 1, 5);
  const second = withFret(first, 2, 7);
  // Drawing the first change; the second waits for it.
  engine.renderer.patchBars(first, [first.bars[1]!.id]);
  engine.renderer.patchBars(second, [second.bars[2]!.id]);
  let inPlace = false;
  const loaded = engine.player.load().then(() => {
    inPlace = true;
  });
  expect(asked()).toEqual(["render"]);
  // The first is drawn: the second goes into the model and is drawn, and the sound is made of both.
  api.postRenderFinished.emit();
  expect(asked()).toEqual(["render", "loadMidi"]);
  expect(api.heard.at(-1)).toBe(2);
  await Promise.resolve();
  expect(inPlace).toBe(false);
  newSound();
  await loaded;
  expect(inPlace).toBe(true);
});

test("a new sound the worker could not take: nothing waits for it any more, and playback goes on from where it was", async () => {
  playingAt(5000);
  changeInPlace();
  const loaded = engine.player.load();
  expect(asked()).toEqual(["loadMidi"]);
  soundFailed();
  await loaded;
  expect(asked()).toEqual(["seek:5000", "play"]);
  at(5000);
  now("playing");
  // The member's pause is alphaTab's to report again.
  engine.player.pause();
  expect(asked()).toEqual(["pause"]);
  expect(engine.player.state).toBe("playing");
  now("paused");
  expect(states).toEqual(["paused"]);
  expect(positions).toEqual([5000]);
});

test("a new zoom asked for while a change is drawn: the score is drawn again at that scale after it", () => {
  engine.renderer.patchBars(score, [score.bars[1]!.id]);
  engine.renderer.setScale(1.5);
  // The drawing under way is at the scale it started with: the page is measured with that one.
  expect(asked()).toEqual(["render"]);
  expect(api.settings.display.scale).toBe(1);
  api.postRenderFinished.emit();
  expect(asked()).toEqual(["updateSettings:1.5", "renderTracks:0"]);
  // Drawn: nothing more to do.
  api.postRenderFinished.emit();
  expect(asked()).toEqual([]);
});

test("the same zoom again draws nothing", () => {
  engine.renderer.setScale(1);
  expect(asked()).toEqual([]);
});

test("with a text font, every text of the score is in that family at its own size, style and weight; without one, alphaTab's own", () => {
  const family = `"Noto Sans TC", system-ui, sans-serif`;
  const { stand } = makeEngine({ textFont: family });
  const resources = stand.settings.display.resources;
  const fonts = [...resources.elementFonts.values(), resources.tablatureFont, resources.graceFont, resources.fingeringFont];
  expect(new Set(fonts.map((font) => font.families.join("|")))).toEqual(new Set(["Noto Sans TC|system-ui|sans-serif"]));
  const title = resources.elementFonts.get(alphaTab.NotationElement.ScoreTitle)!;
  expect([title.size, title.isBold, title.isItalic]).toEqual([32, false, false]);
  expect(resources.tablatureFont.size).toBe(14);
  expect(api.settings.display.resources.elementFonts.get(alphaTab.NotationElement.ScoreTitle)!.families).toEqual(["Georgia", "serif"]);
});

/** The colours of a dark theme, as the page reads them. */
const DARK: ScoreColors = { notation: "rgb(242, 243, 245)", secondary: "rgb(163, 166, 170)", staffLines: "rgb(163, 166, 171)", barLines: "#dbdee1" };

/** The colours alphaTab draws in, as `r,g,b` each. */
function drawnColors(): Record<string, string> {
  const resources = api.settings.display.resources;
  const rgb = (color: alphaTab.model.Color) => `${color.r},${color.g},${color.b}`;
  return {
    notes: rgb(resources.mainGlyphColor),
    title: rgb(resources.scoreInfoColor),
    voices: rgb(resources.secondaryGlyphColor),
    barNumbers: rgb(resources.barNumberColor),
    staffLines: rgb(resources.staffLineColor),
    barLines: rgb(resources.barSeparatorColor),
  };
}

const DARK_DRAWN = { notes: "242,243,245", title: "242,243,245", voices: "163,166,170", barNumbers: "163,166,170", staffLines: "163,166,171", barLines: "219,222,225" };

test("new colours: the score is drawn again in them, each part of the notation in its own", () => {
  engine.renderer.setColors(DARK);
  expect(asked()).toEqual(["updateSettings:1", "renderTracks:0"]);
  expect(drawnColors()).toEqual(DARK_DRAWN);
  api.postRenderFinished.emit();
  // The same colours again: nothing to draw.
  engine.renderer.setColors({ ...DARK });
  expect(asked()).toEqual([]);
});

test("new colours asked for while a change is drawn: the score is drawn again in them after it", () => {
  engine.renderer.patchBars(score, [score.bars[1]!.id]);
  engine.renderer.setColors(DARK);
  // The drawing under way keeps the colours it started with.
  expect(asked()).toEqual(["render"]);
  expect(drawnColors().notes).toBe("0,0,0");
  api.postRenderFinished.emit();
  expect(asked()).toEqual(["updateSettings:1", "renderTracks:0"]);
  expect(drawnColors()).toEqual(DARK_DRAWN);
});

test("a colour alphaTab cannot read leaves the one it had; the others are drawn", () => {
  engine.renderer.setColors({ ...DARK, staffLines: "oklch(70% 0 0)", barLines: "rgb(1, 2)" });
  expect(drawnColors()).toEqual({ ...DARK_DRAWN, staffLines: "165,165,165", barLines: "34,34,17" });
});

test("colours asked for before the score is drawn: its first drawing is in them", () => {
  browserWith();
  ({ made: engine, stand: api } = makeEngine({ useWorkers: false }));
  engine.renderer.setColors(DARK);
  expect(api.calls).toEqual([]);
  engine.renderer.setScore(scoreOf(4));
  expect(api.calls).toEqual(["updateSettings:1", "renderScore"]);
  expect(drawnColors()).toEqual(DARK_DRAWN);
});

test("with seekOnClick, a click on a beat sends playback to it; while a new sound is made, there once it is in", () => {
  start({ seekOnClick: true });
  api.beatMouseUp.emit(beatIn(2));
  expect(asked()).toEqual([`seek:${2 * BAR}`]);
  // Off the beats: nothing.
  api.beatMouseUp.emit(null);
  expect(asked()).toEqual([]);
  engine.renderer.setScore(scoreOf(9));
  expect(asked()).toEqual(["renderScore", "loadMidi"]);
  api.beatMouseUp.emit(beatIn(4));
  newSound();
  expect(asked()).toEqual([`seek:${4 * BAR}`, `seek:${4 * BAR}`]);
});

test("with seekOnClick and a loop, a click outside the loop sends playback to its nearer end", () => {
  start({ seekOnClick: true });
  engine.player.setLoop({ startTick: 2 * BAR, endTick: 4 * BAR });
  // Playback, at the start, goes into the loop.
  expect(asked()).toEqual([`seek:${2 * BAR}`]);
  api.beatMouseUp.emit(beatIn(0));
  api.beatMouseUp.emit(beatIn(6));
  api.beatMouseUp.emit(beatIn(3));
  expect(asked()).toEqual([`seek:${2 * BAR}`, `seek:${4 * BAR}`, `seek:${3 * BAR}`]);
});

test("with seekOnClick a function, a click on a beat tells it the tick, and playback stays where it is", () => {
  const clicked: number[] = [];
  start({ seekOnClick: (tick) => clicked.push(tick) });
  api.beatMouseUp.emit(beatIn(2));
  api.beatMouseUp.emit(null);
  expect(clicked).toEqual([2 * BAR]);
  expect(asked()).toEqual([]);
});

test("a place in the music is told by its bar's id, and found again after bars are added before it", () => {
  const place = engine.player.placeAt(2 * BAR + 100)!;
  expect(place).toEqual({ barId: score.bars[2]!.id, pass: 0, offset: 100 });
  expect(engine.player.tickAt(place)).toBe(2 * BAR + 100);
  expect(engine.player.tickAt({ ...place, barId: "gone" })).toBeNull();
  // A bar of 4/4 at 120 quarter notes a minute lasts 2 s.
  expect(engine.player.timeAt(2 * BAR)).toBe(4000);
  expect(engine.player.tickAtTime(4000)).toBe(2 * BAR);
});

test("without seekOnClick, a click on a beat leaves playback where it is", () => {
  api.beatMouseUp.emit(beatIn(2));
  expect(asked()).toEqual([]);
});

test("a score with no parts, or no bars, is not given to alphaTab: told drawn, playback stopped, no sound made and nothing played until it has both again", async () => {
  const drawn: boolean[] = [];
  engine.renderer.onRendered(({ partial }) => drawn.push(partial));
  for (const empty of [{ ...score, parts: [] }, { ...score, bars: [], parts: [] }, { ...score, bars: [], parts: score.parts.map((part) => ({ ...part, content: {} })) }]) {
    engine.renderer.setScore(empty);
    expect(asked()).toEqual(["stop"]);
    // A change of content arriving for it is not given either.
    engine.renderer.patchBars(empty, []);
    expect(asked()).toEqual(["stop"]);
    await engine.player.load();
    engine.player.play();
    expect(asked()).toEqual([]);
  }
  expect(drawn).toEqual([false, false, false, false, false, false]);
  // Parts again: a new model, drawn and heard anew.
  engine.renderer.setScore(scoreOf(4));
  expect(asked()).toEqual(["renderScore", "loadMidi"]);
});

test("a score of drums only is drawn and heard as any other", () => {
  engine.renderer.setScore(scoreOf(4, "percussion"));
  expect(asked()).toEqual(["renderScore", "loadMidi"]);
  expect(api.score!.tracks.map((track) => track.staves[0]!.isPercussion)).toEqual([true]);
});

/** A score of `bars` empty bars of 4/4 and a part of each kind given, in that order. */
function partsScore(kinds: PartKind[], bars = 4): ScoreJSON {
  const doc = new Y.Doc();
  createScore(doc, "Mixer");
  insertBars(doc, { after: null, count: bars });
  for (const kind of kinds) addPart(doc, { name: kind, kind });
  return docToJson(doc);
}

/** The engine draws a new score, a new model, and the worker takes its sound. */
function newModel(json: ScoreJSON): void {
  engine.renderer.setScore(json);
  api.postRenderFinished.emit();
  newSound();
}

test("mute, solo and volume stay with their part when a part added before it moves it to other channels", () => {
  const two = partsScore(["fretted", "fretted"]);
  newModel(two);
  const [guitar, bass] = two.parts;
  engine.player.setVolume(guitar!.id, 0.5);
  engine.player.setMute(bass!.id, true);
  // Channels: the guitar 0 and 2, the bass 1 and 3.
  expect([...api.player.muted]).toEqual([1, 3]);
  expect(Object.fromEntries(api.player.volumes)).toEqual({ 0: 0.5, 1: 1, 2: 0.5, 3: 1 });

  // A part added between them: the guitar 0 and 3, the new part 1 and 4, the bass 2 and 5.
  const added = partsScore(["fretted"]).parts[0]!;
  newModel({ ...two, parts: [guitar!, added, bass!] });
  expect([...api.player.muted].sort()).toEqual([2, 5]);
  expect(Object.fromEntries(api.player.volumes)).toEqual({ 0: 0.5, 1: 1, 2: 1, 3: 0.5, 4: 1, 5: 1 });

  // Solo too, and moved again.
  engine.player.setMute(bass!.id, false);
  engine.player.setSolo(bass!.id, true);
  expect([...api.player.soloed].sort()).toEqual([2, 5]);
  newModel({ ...two, parts: [bass!, guitar!, added] });
  expect([...api.player.soloed].sort()).toEqual([0, 3]);
  expect(api.player.muted.size).toBe(0);
});

test("every new sound, the volume each part was given stays: alphaTab's own, set when the player is ready again, does not win", async () => {
  const two = partsScore(["fretted", "fretted"]);
  newModel(two);
  const [guitar] = two.parts;
  engine.player.setVolume(guitar!.id, 0.5);
  // Channels: the guitar 0 and 2, the other part 1 and 3, at the volume written in the score.
  const mixed = { 0: 0.5, 1: 1, 2: 0.5, 3: 1 };
  expect(Object.fromEntries(api.player.volumes)).toEqual(mixed);
  // The same score opened again: a new model.
  newModel({ ...two });
  expect(Object.fromEntries(api.player.volumes)).toEqual(mixed);
  // A change in place, heard with `load()`.
  engine.renderer.patchBars(two, [two.bars[1]!.id]);
  api.postRenderFinished.emit();
  const loaded = engine.player.load();
  newSound();
  await loaded;
  expect(Object.fromEntries(api.player.volumes)).toEqual(mixed);
});

test("the sound font in late: the volume given before is kept once the player is ready", () => {
  withoutSoundFont();
  engine.player.setVolume(score.parts[0]!.id, 0.25);
  soundFontIn();
  expect(Object.fromEntries(api.player.volumes)).toEqual({ 0: 0.25, 1: 0.25 });
});

test("parts sharing a channel cannot be told apart: two drum parts, either muted, mute channel 9", () => {
  const drums = partsScore(["percussion", "percussion"]);
  newModel(drums);
  engine.player.setMute(drums.parts[1]!.id, true);
  expect([...api.player.muted]).toEqual([9]);
  engine.player.setVolume(drums.parts[0]!.id, 0.25);
  expect(api.player.volumes.get(9)).toBe(0.25);
});

test("a mix set before the first sound, or for a part not drawn yet, is given once there is one", () => {
  const two = partsScore(["fretted", "fretted"]);
  engine.player.setMute(two.parts[1]!.id, true);
  expect(api.player.muted.size).toBe(0);
  newModel(two);
  expect([...api.player.muted]).toEqual([1, 3]);
});

test("the metronome and the count-in are on at full volume, off at none", () => {
  expect([api.metronomeVolume, api.countInVolume]).toEqual([0, 0]);
  engine.player.setMetronome(true);
  engine.player.setCountIn(true);
  expect([api.metronomeVolume, api.countInVolume]).toEqual([1, 1]);
  engine.player.setMetronome(false);
  expect([api.metronomeVolume, api.countInVolume]).toEqual([0, 1]);
});

test("a selection of bars loops from the start of its first bar to the end of its last, whichever end it was made from", () => {
  const [, second, third] = score.bars.map((bar) => place(score, bar.id));
  const selection = extendSelection(selectBars(third!), third!, second!, "bar");
  expect(engine.player.loopOf(selection)).toEqual({ startTick: BAR, endTick: 3 * BAR });
  expect(engine.player.loopOf({ ...selection, anchorBarId: "gone" })).toBeNull();
});

test("a selection of beats loops from the start of its first beat to the end of its last", () => {
  const barId = score.bars[1]!.id;
  const quarter = (at: string) => ({ at, value: 4, dots: 0, notes: { s1: { fret: 0 } } });
  const json = { ...score, parts: score.parts.map((part) => ({ ...part, content: { [barId]: { "0:0": [quarter("0"), quarter("1/4"), quarter("1/2")] } } })) } as ScoreJSON;
  newModel(json);
  const loop = (from: string, to: string, toBar = barId) => engine.player.loopOf(extendSelection(null, place(json, barId, from), place(json, toBar, to), "beat"));
  expect(loop("1/2", "1/4")).toEqual({ startTick: BAR + 960, endTick: BAR + 3 * 960 });
  // Over a barline, onto the rest nobody wrote at the end of the bar and the whole empty bar after it.
  expect(loop("3/4", "0", score.bars[2]!.id)).toEqual({ startTick: BAR + 3 * 960, endTick: 3 * BAR });
});

test("a selection over several parts loops from the first beat selected in any of them to the end of the last", () => {
  const json = partsScore(["fretted", "pitched"], 2);
  const barId = json.bars[0]!.id;
  json.parts[0]!.content[barId] = { "0:0": [{ at: "1/4", value: 4, dots: 0, notes: { s1: { fret: 0 } } }] };
  json.parts[1]!.content[barId] = { "0:0": [{ at: "1/4", value: 2, dots: 0, notes: { n60: {} } }] };
  newModel(json);
  const [guitar, keys] = json.parts.map((part) => ({ ...place(json, barId, "1/4"), partId: part.id }));
  expect(engine.player.loopOf(extendSelection(null, guitar!, keys!, "beat"))).toEqual({ startTick: 960, endTick: 3 * 960 });
});

test("in a pickup bar a loop goes no further than the bar is played, and the bars after it start where it ends", () => {
  const json = scoreOf(2);
  const [pickup, next] = json.bars;
  pickup!.anacrusis = true;
  json.parts[0]!.content[pickup!.id] = { "0:0": [{ at: "0", value: 4, dots: 0, notes: { s1: { fret: 0 } } }] };
  newModel(json);
  const loop = (barId: string) => engine.player.loopOf(selectBars(place(json, barId)));
  expect(loop(pickup!.id)).toEqual({ startTick: 0, endTick: 960 });
  expect(loop(next!.id)).toEqual({ startTick: 960, endTick: 960 + BAR });
  // The place after its last beat, where nothing is played yet.
  expect(engine.player.loopOf(extendSelection(null, place(json, pickup!.id, "1/4"), place(json, pickup!.id, "1/4"), "beat"))).toBeNull();
});

test("a loop keeps playback where it is inside it, else sends it to the nearer end; alphaTab is given it again with every new sound", () => {
  at(5000);
  engine.player.setLoop({ startTick: BAR, endTick: 3 * BAR });
  expect(api.ranges.at(-1)).toBe(`${BAR}-${3 * BAR}`);
  expect(asked()).toEqual(["seek:5000"]);
  // The same loop again: nothing to do.
  const given = api.ranges.length;
  engine.player.setLoop({ startTick: BAR, endTick: 3 * BAR });
  expect(api.ranges.length).toBe(given);
  expect(asked()).toEqual([]);
  // A seek outside it goes to its nearer end; a stop to its start.
  engine.player.seek(7 * BAR);
  expect(asked()).toEqual([`seek:${3 * BAR}`]);
  engine.player.setLoop({ startTick: 4 * BAR, endTick: 6 * BAR });
  expect(asked()).toEqual([`seek:${4 * BAR}`]);

  // A new sound: the worker forgot the loop, and is given it again.
  engine.renderer.setScore(scoreOf(9));
  api.ranges.length = 0;
  newSound();
  expect(api.ranges).toEqual([`${4 * BAR}-${6 * BAR}`]);
  expect(api.isLooping).toBe(true);

  engine.player.setLoop(null);
  expect(api.ranges.at(-1)).toBe("none");
  expect(api.isLooping).toBe(false);
  engine.player.seek(7 * BAR);
  expect(asked().at(-1)).toBe(`seek:${7 * BAR}`);
});

test("a repeat set while it plays: once the new sound is in, playback goes on in the same bar, at the ticks of the new sound", () => {
  playingAt(4 * BAR + 100);
  // Bars 1 and 2 are now played twice: bar 5 is first played two bars later.
  const repeated = { ...score, bars: score.bars.map((bar, index) => (index === 1 ? { ...bar, repeatEnd: 2 } : bar)) } as ScoreJSON;
  engine.renderer.setScore(repeated);
  expect(asked()).toEqual(["renderScore", "loadMidi"]);
  newSound();
  expect(asked()).toEqual([`seek:${6 * BAR + 100}`, "play"]);
  expect(engine.player.barAt(6 * BAR + 100)).toEqual({ barId: score.bars[4]!.id, index: 4 });
});

test("in the second time through a repeat, a change made: playback goes on in that second time", async () => {
  const repeated = { ...score, bars: score.bars.map((bar, index) => (index === 1 ? { ...bar, repeatEnd: 2 } : bar)) } as ScoreJSON;
  newModel(repeated);
  score = repeated;
  asked();
  // Bar 2, the second time.
  playingAt(3 * BAR + 100);
  changeInPlace();
  const loaded = engine.player.load();
  newSound();
  await loaded;
  expect(asked()).toEqual(["loadMidi", `seek:${3 * BAR + 100}`, "play"]);
});

test("sent elsewhere while the new sound is made: playback goes there, not back to where it was", () => {
  playingAt(4 * BAR + 100);
  const repeated = { ...score, bars: score.bars.map((bar, index) => (index === 1 ? { ...bar, repeatEnd: 2 } : bar)) } as ScoreJSON;
  engine.renderer.setScore(repeated);
  engine.player.seek(BAR);
  // A loop set meanwhile does not send it anywhere either.
  engine.player.setLoop({ startTick: 0, endTick: 8 * BAR });
  newSound();
  expect(asked()).toEqual(["renderScore", "loadMidi", `seek:${BAR}`, `seek:${BAR}`, "play"]);
});

test("at the end of a loop, alphaTab's report from its end is told as the loop's last tick: playback never shows the bar after it", () => {
  engine.player.setLoop({ startTick: BAR, endTick: 3 * BAR });
  at(3 * BAR - 10);
  at(3 * BAR + 20);
  at(BAR);
  expect(positions).toEqual([3 * BAR - 10, 3 * BAR - 1, BAR]);
});

test("while the sound of a repeat set is made, where playback is reads in the new sound's ticks", () => {
  playingAt(4 * BAR + 100);
  const repeated = { ...score, bars: score.bars.map((bar, index) => (index === 1 ? { ...bar, repeatEnd: 2 } : bar)) } as ScoreJSON;
  engine.renderer.setScore(repeated);
  // The page asks, once drawn, with the new tick lookup already made.
  expect(engine.player.position.tick).toBe(6 * BAR + 100);
  expect(engine.player.barAt(engine.player.position.tick)).toEqual({ barId: score.bars[4]!.id, index: 4 });
});

/** The score with two empty bars inserted before its first. */
function twoBarsBefore(json: ScoreJSON): ScoreJSON {
  const first = json.bars[0]!;
  return { ...json, bars: [{ ...first, id: "before-1" }, { ...first, id: "before-2", tempo: undefined }, { ...first, tempo: undefined }, ...json.bars.slice(1)] } as ScoreJSON;
}

test("two bars inserted before it while it plays: once the new sound is in, where playback is stays in the new sound's ticks until alphaTab reports", () => {
  playingAt(4 * BAR + 100);
  engine.renderer.setScore(twoBarsBefore(score));
  expect(engine.player.position.tick).toBe(6 * BAR + 100);
  newSound();
  expect(asked()).toEqual(["renderScore", "loadMidi", `seek:${6 * BAR + 100}`, "play"]);
  // alphaTab has not reported from there yet.
  expect(engine.player.position.tick).toBe(6 * BAR + 100);
  expect(engine.player.barAt(engine.player.position.tick)).toEqual({ barId: score.bars[4]!.id, index: 6 });
});

test("stopped with a loop, playback is at the loop's start at once", () => {
  engine.player.setLoop({ startTick: 2 * BAR, endTick: 4 * BAR });
  asked();
  playingAt(3 * BAR + 100);
  engine.player.stop();
  expect(asked()).toEqual(["stop"]);
  expect(engine.player.position.tick).toBe(2 * BAR);
  // Without one, at the start of the score.
  engine.player.setLoop(null);
  playingAt(3 * BAR);
  engine.player.stop();
  expect(engine.player.position.tick).toBe(0);
});

/**
 * Bars 4-5 looped, near the end of bar 5, when a repeat is set on bar 2: the music of the loop is
 * two bars later in the new sound.
 */
function loopThenRepeat(): void {
  engine.player.setLoop({ startTick: 3 * BAR, endTick: 5 * BAR });
  asked();
  playingAt(5 * BAR - 100);
  engine.renderer.setScore({ ...score, bars: score.bars.map((bar, index) => (index === 1 ? { ...bar, repeatEnd: 2 } : bar)) } as ScoreJSON);
  expect(asked()).toEqual(["renderScore", "loadMidi"]);
}

test("a loop, then a repeat set before it while it plays; the page sets the loop again before the sound is in: the same music plays on", () => {
  loopThenRepeat();
  engine.player.setLoop({ startTick: 5 * BAR, endTick: 7 * BAR });
  newSound();
  expect(asked()).toEqual([`seek:${7 * BAR - 100}`, "play"]);
  expect(api.ranges.at(-1)).toBe(`${5 * BAR}-${7 * BAR}`);
});

test("a loop, then a repeat set before it while it plays; the sound is in before the page sets the loop again: the same music plays on", () => {
  loopThenRepeat();
  newSound();
  expect(asked()).toEqual([`seek:${7 * BAR - 100}`, "play"]);
  expect(api.ranges.at(-1)).toBe(`${5 * BAR}-${7 * BAR}`);
  expect(engine.player.settings().loop).toEqual({ startTick: 5 * BAR, endTick: 7 * BAR });
  // The page's loop, set again, is that one: nothing moves.
  engine.player.setLoop({ startTick: 5 * BAR, endTick: 7 * BAR });
  expect(asked()).toEqual([]);
});

test("the settings tell the speed, the metronome, the count-in, the loop and the mix of each part given one", () => {
  const partId = score.parts[0]!.id;
  engine.player.setSpeed(0.75);
  engine.player.setMetronome(true);
  engine.player.setMute(partId, true);
  engine.player.setLoop({ startTick: BAR, endTick: 2 * BAR });
  expect(engine.player.settings()).toEqual({
    speed: 0.75,
    metronome: true,
    countIn: false,
    loop: { startTick: BAR, endTick: 2 * BAR },
    parts: { [partId]: { mute: true, solo: false, volume: 1 } },
  });
});

// --- What alphaTab needs to draw and to play, and could not have (#151) ---

/** A worker reports an error before it said anything: its script could not be had. */
function workerFailed(worker: EventTarget | null): void {
  worker!.dispatchEvent(new globalThis.Event("error"));
}

/** The engine's alphaTab API was replaced by a new one: its stand-in is the one in use from now on. */
function newApi(): StandIn {
  const made = standIns.at(-1)!;
  expect(made).not.toBe(api);
  api = made;
  seen = 0;
  return made;
}

test("the music font could not be had: the score is told failed; retried, a new API asks for it from other sources and draws the score asked for last, the player starting over with the member's settings", () => {
  const told: boolean[] = [];
  engine.renderer.onFailed((failed) => told.push(failed));
  const old = api;
  engine.player.setVolume(score.parts[0]!.id, 0.5);
  engine.player.setSpeed(0.75);
  engine.player.setMetronome(true);
  expect(engine.renderer.failed).toBe(false);
  fonts.failed(api.fontFamily);
  expect(engine.renderer.failed).toBe(true);
  expect(told).toEqual([true]);
  // The player is not the score's to stop.
  expect(engine.player.state).toBe("paused");

  engine.renderer.retry();
  newApi();
  expect(old.destroyed).toBe(true);
  const sources = fontSourcesOf(api);
  expect(sources).toHaveLength(3);
  for (const source of sources) expect(source).toMatch(/^\/font\/Bravura\.\w+\?attempt=\d+$/);
  expect(engine.renderer.failed).toBe(false);
  expect(told).toEqual([true, false]);
  expect(states).toEqual(["loading"]);
  expect([api.playbackSpeed, api.metronomeVolume]).toEqual([0.75, 1]);
  expect(asked()).toEqual(["renderScore"]);
  const rendered: boolean[] = [];
  engine.renderer.onRendered(({ partial }) => rendered.push(partial));
  // What the old API still reports is told to no one.
  old.postRenderFinished.emit();
  old.playerReady.emit();
  expect(rendered).toEqual([]);
  expect(engine.player.state).toBe("loading");
  api.postRenderFinished.emit();
  expect(rendered).toEqual([false]);
  // The new player has the sound font, and the sound of the score: paused at the start, with the member's mix.
  firstSound();
  expect(engine.player.state).toBe("paused");
  expect(api.player.volumes.get(0)).toBe(0.5);
  engine.player.play();
  expect(asked()).toContain("play");
});

test("a font that failed for an engine still on the page fails at once for one made with its sources; one made after the failure is told asks for it from other sources", () => {
  // The browser said so before the second engine listened.
  api.webFont.face.status = "error";
  const shared = makeEngine();
  expect(shared.stand.webFont).toBe(api.webFont);
  expect(shared.made.renderer.failed).toBe(true);
  fonts.failed(api.fontFamily);
  const { made, stand } = makeEngine();
  expect(stand.fontFamily).not.toBe(api.fontFamily);
  expect(made.renderer.failed).toBe(false);
});

test("in the Read view, the worker that lays out could not be had: the score is told failed; an error once it has started is not that", () => {
  const Worker = globalThis.Worker;
  const started = makeEngine({ useWorkers: true });
  started.stand.layoutWorker!.dispatchEvent(new globalThis.Event("message"));
  workerFailed(started.stand.layoutWorker);
  expect(started.made.renderer.failed).toBe(false);

  const { made, stand } = makeEngine({ useWorkers: true });
  // The global constructor is alphaTab's own again once the API is made.
  expect(globalThis.Worker).toBe(Worker);
  workerFailed(stand.layoutWorker);
  expect(made.renderer.failed).toBe(true);
  expect(made.player.state).toBe("loading");
  made.renderer.retry();
  expect(standIns.at(-1)).not.toBe(stand);
  expect(made.renderer.failed).toBe(false);
});

test("the worker that makes the sound could not be had: the player failed, the score as it is; retried, a new API draws the score anew and the player starts over", () => {
  open();
  listen();
  workerFailed(api.synthWorker);
  expect(engine.player.state).toBe("failed");
  expect(engine.renderer.failed).toBe(false);
  expect(states).toEqual(["failed"]);
  engine.player.retry();
  newApi();
  expect(states).toEqual(["failed", "loading"]);
  expect(asked()).toEqual(["renderScore"]);
  firstSound();
  expect(engine.player.state).toBe("paused");
});

test("back online, a score that could not be drawn is asked for again; back online before it was told failed, at once, this once", () => {
  fonts.failed(api.fontFamily);
  backOnline();
  newApi();
  expect(engine.renderer.failed).toBe(false);
  backOnline();
  fonts.failed(api.fontFamily);
  newApi();
  expect(engine.renderer.failed).toBe(false);
  fonts.failed(api.fontFamily);
  expect(standIns.at(-1)).toBe(api);
  expect(engine.renderer.failed).toBe(true);
});

test("with nothing failed, a retry of the renderer makes no new API", () => {
  engine.renderer.retry();
  expect(standIns).toEqual([api]);
  expect(asked()).toEqual([]);
});

test("destroyed, a failure reported after is told to no one, and nothing is asked for again", () => {
  const told: boolean[] = [];
  engine.renderer.onFailed((failed) => told.push(failed));
  engine.destroy();
  fonts.failed(api.fontFamily);
  workerFailed(api.synthWorker);
  backOnline();
  engine.renderer.retry();
  expect(told).toEqual([]);
  expect(states).toEqual([]);
  expect(standIns).toEqual([api]);
});

/** The music font's sources as an API was given them: none when they are alphaTab's own. */
function fontSourcesOf(stand: StandIn): string[] {
  return [...(stand.settings.core.smuflFontSources?.values() ?? [])];
}

/** What the engine told and asked so far is forgotten (those of `listen()` go on listening). */
function heardFromNow(): void {
  states = [];
  positions = [];
  seen = api.calls.length;
}

/** The sound font is in and the worker has the sound of the score the new API drew. */
function firstSound(): void {
  api.ready = true;
  api.loadMidiForScore();
  newSound();
}

test("a font of another family that could not be had is not the score's; the score's own, told failed more than once, is told the page once", () => {
  const told: boolean[] = [];
  engine.renderer.onFailed((failed) => told.push(failed));
  fonts.failed("Noto Sans TC");
  fonts.failed(`${api.fontFamily}Other`);
  expect(engine.renderer.failed).toBe(false);
  expect(told).toEqual([]);
  // One event for each face of the family.
  fonts.failed(api.fontFamily);
  fonts.failed(api.fontFamily);
  expect(engine.renderer.failed).toBe(true);
  expect(told).toEqual([true]);
  expect(standIns).toEqual([api]);
});

test("the global Worker is the browser's own once the engine is made, and once it has made a new API", () => {
  browserWith();
  const Worker = globalThis.Worker;
  const { made, stand } = makeEngine({ useWorkers: true });
  expect(globalThis.Worker).toBe(Worker);
  // alphaTab was given a constructor that makes the browser's workers.
  expect(stand.layoutWorker).toBeInstanceOf(Worker);
  expect(stand.synthWorker).toBeInstanceOf(Worker);
  workerFailed(stand.layoutWorker);
  made.renderer.retry();
  expect(standIns).toHaveLength(2);
  expect(globalThis.Worker).toBe(Worker);
  expect(standIns[1]!.layoutWorker).toBeInstanceOf(Worker);
});

test("retried, the score asked for last is drawn with the parts shown and at the scale asked for, and those listening before hear the new API", () => {
  const two = partsScore(["fretted", "fretted"]);
  engine.renderer.setScore(two, [two.parts[1]!.id]);
  api.postRenderFinished.emit();
  engine.renderer.setScale(1.5);
  api.postRenderFinished.emit();
  const drawn: boolean[] = [];
  const painted: string[][] = [];
  engine.renderer.onRendered(({ partial }) => drawn.push(partial));
  engine.renderer.onPainted((barIds) => painted.push(barIds));
  heardFromNow();
  fonts.failed(api.fontFamily);
  // The player's retry is the score's.
  engine.player.retry();
  newApi();
  expect(asked()).toEqual(["renderScore"]);
  expect(api.settings.display.scale).toBe(1.5);
  expect(api.score!.tracks).toHaveLength(2);
  expect(api.tracks.map((track) => track.index)).toEqual([1]);
  expect(drawn).toEqual([]);
  api.renderer.partialRenderFinished.emit({ firstMasterBarIndex: 0, lastMasterBarIndex: 1 });
  api.postRenderFinished.emit();
  expect(drawn).toEqual([false]);
  expect(painted).toEqual([[two.bars[0]!.id, two.bars[1]!.id]]);
  firstSound();
  expect(states).toEqual(["loading", "paused"]);
});

test("retried, the new API draws in the colours asked for last", () => {
  engine.renderer.setColors(DARK);
  api.postRenderFinished.emit();
  fonts.failed(api.fontFamily);
  engine.renderer.retry();
  newApi();
  expect(drawnColors()).toEqual(DARK_DRAWN);
  expect(asked()).toEqual(["renderScore"]);
});

test("the player's worker failed: the score's retry makes the new API too", () => {
  workerFailed(api.synthWorker);
  expect(engine.renderer.failed).toBe(false);
  engine.renderer.retry();
  newApi();
  expect(engine.player.state).toBe("loading");
});

test("only the sound font failed: the score's retry downloads it again, with the API as it is", () => {
  withoutSoundFont();
  soundFontFailed();
  engine.renderer.retry();
  expect(standIns).toEqual([api]);
  expect(asked()).toEqual(["loadSoundFont:/soundfont/test.sf3:false"]);
  expect(states).toEqual(["failed", "loading"]);
  expect(engine.renderer.failed).toBe(false);
});

test("a new API has the member's mix, loop, speed, metronome and count-in; the player loads, then is paused", () => {
  const two = partsScore(["fretted", "fretted"], 8);
  newModel(two);
  const [guitar, bass] = two.parts;
  engine.player.setVolume(guitar!.id, 0.5);
  engine.player.setSolo(guitar!.id, true);
  engine.player.setMute(bass!.id, true);
  engine.player.setLoop({ startTick: BAR, endTick: 3 * BAR });
  engine.player.setSpeed(0.75);
  engine.player.setMetronome(true);
  engine.player.setCountIn(true);
  const before = engine.player.settings();
  heardFromNow();
  fonts.failed(api.fontFamily);
  engine.renderer.retry();
  newApi();
  expect(states).toEqual(["loading"]);
  // Nothing of the mix yet: the new player is not ready.
  expect(api.player.volumes.size).toBe(0);
  api.postRenderFinished.emit();
  firstSound();
  expect(states).toEqual(["loading", "paused"]);
  // Channels: the guitar 0 and 2, the bass 1 and 3.
  expect(Object.fromEntries(api.player.volumes)).toEqual({ 0: 0.5, 1: 1, 2: 0.5, 3: 1 });
  expect([...api.player.soloed].sort()).toEqual([0, 2]);
  expect([...api.player.muted].sort()).toEqual([1, 3]);
  expect(api.ranges.at(-1)).toBe(`${BAR}-${3 * BAR}`);
  expect(api.isLooping).toBe(true);
  expect([api.playbackSpeed, api.metronomeVolume, api.countInVolume]).toEqual([0.75, 1, 1]);
  expect(engine.player.settings()).toEqual(before);
  expect(before).toEqual({
    speed: 0.75,
    metronome: true,
    countIn: true,
    loop: { startTick: BAR, endTick: 3 * BAR },
    parts: { [guitar!.id]: { mute: false, solo: true, volume: 0.5 }, [bass!.id]: { mute: true, solo: false, volume: 1 } },
  });
});

test("a new API while it played: playback is at the start again, and plays from there", () => {
  playingAt(5000);
  fonts.failed(api.fontFamily);
  engine.renderer.retry();
  newApi();
  api.postRenderFinished.emit();
  firstSound();
  expect(states).toEqual(["loading", "paused"]);
  expect(positions.length).toBeGreaterThan(0);
  expect(new Set(positions)).toEqual(new Set([0]));
  asked();
  engine.player.play();
  expect(asked()).toEqual(["play"]);
});

test("a sound waited for on the API replaced is waited for no more, whether it was being made or waited for a drawing", async () => {
  // Being made by the worker.
  changeInPlace();
  const making = engine.player.load();
  expect(asked()).toEqual(["loadMidi"]);
  fonts.failed(api.fontFamily);
  engine.renderer.retry();
  await making;

  // Waiting for the drawing under way.
  start();
  const first = withFret(score, 1, 5);
  const second = withFret(first, 2, 7);
  engine.renderer.patchBars(first, [first.bars[1]!.id]);
  engine.renderer.patchBars(second, [second.bars[2]!.id]);
  const waiting = engine.player.load();
  workerFailed(api.synthWorker);
  engine.player.retry();
  await waiting;
  // The new API draws the score asked for last, both changes in it.
  newApi();
  expect(asked()).toEqual(["renderScore"]);
  firstSound();
  expect(api.heard.at(-1)).toBe(2);
});

test("what the API replaced reports after is told to no one: ready, a position, a state, a sound font or a worker that failed, a drawing", () => {
  const old = api;
  const told: boolean[] = [];
  const drawn: boolean[] = [];
  engine.renderer.onFailed((failed) => told.push(failed));
  engine.renderer.onRendered(({ partial }) => drawn.push(partial));
  fonts.failed(api.fontFamily);
  engine.renderer.retry();
  newApi();
  heardFromNow();
  expect(told).toEqual([true, false]);

  old.playerReady.emit();
  old.midiLoaded.emit();
  old.playerPositionChanged.emit({ currentTick: 2 * BAR, endTick: 8 * BAR, currentTime: 0, endTime: 0 });
  old.playerStateChanged.emit({ state: AtState.Playing });
  old.playerFinished.emit();
  old.player.soundFontLoadFailed.emit(new Error("Loading failed"));
  old.player.midiLoadFailed.emit(new Error("The sound could not be loaded"));
  workerFailed(old.synthWorker);
  old.postRenderFinished.emit();
  old.renderer.partialRenderFinished.emit({ firstMasterBarIndex: 0, lastMasterBarIndex: 0 });
  // Its font face, off the page by now, told failed once more.
  fonts.failedFace(old.webFont.face);

  expect(engine.player.state).toBe("loading");
  expect(states).toEqual([]);
  expect(positions).toEqual([]);
  expect(drawn).toEqual([]);
  expect(told).toEqual([true, false]);
  expect(engine.renderer.failed).toBe(false);
  expect(standIns.at(-1)).toBe(api);
  expect(asked()).toEqual([]);
});

test("a worker of the API replaced, failing after, is not the new one's failure", () => {
  browserWith();
  const { made, stand } = makeEngine({ useWorkers: true });
  workerFailed(stand.layoutWorker);
  made.renderer.retry();
  expect(made.renderer.failed).toBe(false);
  workerFailed(stand.layoutWorker);
  workerFailed(stand.synthWorker);
  expect(made.player.state).toBe("loading");
  expect(made.renderer.failed).toBe(false);
  expect(standIns).toHaveLength(2);
});

test("back online, a player whose worker could not be had is made again with a new API; back online before its worker is told failed, at once, this once", () => {
  workerFailed(api.synthWorker);
  expect(states).toEqual(["failed"]);
  backOnline();
  newApi();
  expect(states).toEqual(["failed", "loading"]);

  backOnline();
  expect(standIns.at(-1)).toBe(api);
  workerFailed(api.synthWorker);
  newApi();
  expect(engine.player.state).toBe("loading");
  // Failed again: it stays so until the browser is back online once more, or a retry.
  workerFailed(api.synthWorker);
  expect(standIns.at(-1)).toBe(api);
  expect(engine.player.state).toBe("failed");
  backOnline();
  newApi();
  expect(engine.player.state).toBe("loading");
});

test("the music font is asked for from alphaTab's own sources until one failed on the page; from then on every API made asks with another ?attempt each time it failed", async () => {
  // A page on which no font has failed yet: the engine's module anew.
  vi.resetModules();
  const fresh = await import("../src/index");
  browserWith();
  standIns.length = 0;
  const make = () => fresh.createAlphaTabEngine(HOST, { fontDirectory: "/font/", soundFont: "/soundfont/test.sf3", useWorkers: false });
  /** The attempt every source of an API carries; null when none carries a query. */
  const attemptOf = (stand: StandIn): string | null => {
    const sources = fontSourcesOf(stand);
    if (sources.every((source) => !source.includes("?"))) return null;
    expect(sources).toHaveLength(3);
    const attempts = sources.map((source) => /^\/font\/Bravura\.\w+\?attempt=(\d+)$/.exec(source)?.[1]);
    expect(attempts[0]).toBeDefined();
    expect(new Set(attempts).size).toBe(1);
    return attempts[0]!;
  };
  const first = make();
  make();
  expect(standIns.map(attemptOf)).toEqual([null, null]);

  fonts.failed(standIns[0]!.fontFamily);
  first.renderer.retry();
  expect(standIns).toHaveLength(3);
  const afterOne = attemptOf(standIns[2]!);
  expect(afterOne).not.toBeNull();
  // Another view opened on the page.
  make();
  expect(attemptOf(standIns[3]!)).toBe(afterOne);

  fonts.failed(standIns[2]!.fontFamily);
  first.renderer.retry();
  expect(standIns).toHaveLength(5);
  const afterTwo = attemptOf(standIns[4]!);
  expect(afterTwo).not.toBeNull();
  expect(afterTwo).not.toBe(afterOne);
  make();
  expect(attemptOf(standIns[5]!)).toBe(afterTwo);
});

test("destroyed, the worker that lays out failing after is told to no one either", () => {
  browserWith();
  const { made, stand } = makeEngine({ useWorkers: true });
  const told: boolean[] = [];
  const heard: PlayerState[] = [];
  made.renderer.onFailed((failed) => told.push(failed));
  made.player.onState((state) => heard.push(state));
  made.destroy();
  workerFailed(stand.layoutWorker);
  workerFailed(stand.synthWorker);
  fonts.failed(stand.fontFamily);
  backOnline();
  made.player.retry();
  expect(told).toEqual([]);
  expect(heard).toEqual([]);
  expect(made.renderer.failed).toBe(false);
  expect(standIns).toEqual([stand]);
});

test("while the score cannot be drawn, what alphaTab reports as a drawing (a resize lays out nothing and says it is done) is not told as one", () => {
  const drawn: boolean[] = [];
  engine.renderer.onRendered(({ partial }) => drawn.push(partial));
  engine.renderer.setScore(scoreOf(4));
  fonts.failed(api.fontFamily);
  api.postRenderFinished.emit();
  expect(drawn).toEqual([]);
  // Once it is had, the new API's drawing is.
  engine.renderer.retry();
  newApi();
  api.postRenderFinished.emit();
  expect(drawn).toEqual([false]);
});

test("the player's worker failing once it has started is alphaTab's to report: the player stays as it is, and nothing is asked for again", () => {
  api.synthWorker!.dispatchEvent(new globalThis.Event("message"));
  workerFailed(api.synthWorker);
  expect(engine.player.state).toBe("paused");
  expect(engine.renderer.failed).toBe(false);
  backOnline();
  expect(standIns).toEqual([api]);
});

test("two engines on the page whose fonts both failed: one retried is not taken for failed by the other's font, whose family alphaTab gives it again", () => {
  // The score's (S), then a phrase's preview (P), made once S's font had failed.
  const told: boolean[] = [];
  const drawn: boolean[] = [];
  engine.renderer.onFailed((failed) => told.push(failed));
  engine.renderer.onRendered(({ partial }) => drawn.push(partial));
  fonts.failed(api.fontFamily);
  const { made: preview, stand: previewApi } = besideEngine();
  fonts.failed(previewApi.fontFamily);
  expect([engine.renderer.failed, preview.renderer.failed]).toEqual([true, true]);

  engine.renderer.retry();
  newApi();
  // alphaTab's table held P's font alone: S's new one has the name of P's, whose failed face the engine took off the page first (#198).
  expect(api.fontFamily).toBe(previewApi.fontFamily);
  expect(api.webFont).not.toBe(previewApi.webFont);
  expect(engine.renderer.failed).toBe(false);
  expect(told).toEqual([true, false]);
  api.postRenderFinished.emit();
  expect(drawn).toEqual([false]);
  // P's is still to be retried, by itself.
  expect(preview.renderer.failed).toBe(true);
  // S's own new font failing is S's.
  fonts.failedFace(api.webFont.face);
  expect(engine.renderer.failed).toBe(true);
  expect(preview.renderer.failed).toBe(true);
});

test("an engine made with the sources of one still on the page, its font still coming: both are told when it fails", () => {
  const told: boolean[] = [];
  const { made: other, stand } = besideEngine();
  expect(stand.webFont).toBe(api.webFont);
  other.renderer.onFailed((failed) => told.push(failed));
  fonts.failed(api.fontFamily);
  expect([engine.renderer.failed, other.renderer.failed]).toEqual([true, true]);
  expect(told).toEqual([true]);
});

/**
 * The score's engine (S) and a phrase's preview (P, made once S's font had failed) with both
 * fonts failed, then S retried: alphaTab's table held P's font alone, so S's new font has the name
 * of P's, whose failed face the engine took off the page before it made S's new API (#198).
 * Returns P and its API.
 */
function retriedBesideAFailedPreview(): { preview: ScoreEngine; previewApi: StandIn } {
  fonts.failed(api.fontFamily);
  const { made: preview, stand: previewApi } = besideEngine();
  fonts.failed(previewApi.fontFamily);
  engine.renderer.retry();
  newApi();
  expect(api.fontFamily).toBe(previewApi.fontFamily);
  expect(api.webFont).not.toBe(previewApi.webFont);
  expect([engine.renderer.failed, preview.renderer.failed]).toEqual([false, true]);
  return { preview, previewApi };
}

test("a third engine made beside one retried and one still failed shares the font of the one retried: the failed face of the same name is not its own", () => {
  const { previewApi } = retriedBesideAFailedPreview();
  const sources = fontSourcesOf(api);
  const { made: third, stand: thirdApi } = besideEngine();
  expect(thirdApi.webFont).toBe(api.webFont);
  expect(thirdApi.fontFamily).toBe(previewApi.fontFamily);
  expect(third.renderer.failed).toBe(false);
  // Nor did it count as one more failure of the font: the next engine asks from the same sources.
  expect(fontSourcesOf(besideEngine().stand)).toEqual(sources);
  // The font they share failing is both's.
  fonts.failedFace(api.webFont.face);
  expect([engine.renderer.failed, third.renderer.failed]).toEqual([true, true]);
});

test("the engine retried gone, one made after it registers the font anew under the name of the one still failed, and is not failed", () => {
  const { previewApi } = retriedBesideAFailedPreview();
  engine.destroy();
  const { made, stand } = besideEngine();
  expect(stand.fontFamily).toBe(previewApi.fontFamily);
  expect(stand.webFont).not.toBe(previewApi.webFont);
  expect(stand.webFont).not.toBe(api.webFont);
  expect(made.renderer.failed).toBe(false);
  // Its own face failing is its own.
  fonts.failedFace(stand.webFont.face);
  expect(made.renderer.failed).toBe(true);
});

test("the face of the engine still failed, told failed again while it is on the page, is not the retried engine's of the same name", () => {
  const { previewApi } = retriedBesideAFailedPreview();
  // A browser that kept the face on the page, its style element gone or not.
  fonts.faces.push(previewApi.webFont.face);
  fonts.failedFace(previewApi.webFont.face);
  expect(engine.renderer.failed).toBe(false);
  expect(standIns.at(-1)).toBe(api);
});

// --- What the review of #151 left (#198) ---

/**
 * Where alphaTab drew, as far as the engine reads it to place the cursor in an empty bar: one system of one bar, of the first staff of the first part.
 */
function drawnLookup(): alphaTab.rendering.BoundsLookup {
  const box = { x: 0, y: 0, w: 800, h: 100 };
  const staff = { index: 0, track: { index: 0 } };
  const beat = { beat: { index: 0, isRest: true, playbackStart: 0, voice: { index: 0, bar: { index: 0, staff } } }, visualBounds: box, realBounds: box, onNotesX: 400 };
  const masterBar = { realBounds: box, bars: [{ bar: { index: 0, staff, voices: [{ index: 0 }] }, visualBounds: box, beats: [beat] }] };
  return { staffSystems: [{ realBounds: box, bars: [masterBar] }], findMasterBarByIndex: () => masterBar } as unknown as alphaTab.rendering.BoundsLookup;
}

test("a point of the page is told as the place there, as the options ask for it, and as none while nothing is drawn", () => {
  const cursor = { ...place(score, score.bars[0]!.id), line: 6 };
  expect(engine.renderer.hitTest(690, 90)).toBeNull();
  api.boundsLookup = drawnLookup();
  expect(engine.renderer.hitTest(690, 90)).toEqual({ cursor, onNote: false, empty: false });
  // The rest of the bar divided into quarters, from its glyph at 400 to the end of the bar at 800.
  expect(engine.renderer.hitTest(690, 90, { voice: 0, grid: UNITS / 4 })).toEqual({ cursor: { ...cursor, at: "3/4" }, onNote: false, empty: false });
});

test("only the player's worker failed: retried, the page is told once that the score starts over, the old drawing still there but placed nowhere, before the new one is told drawn", () => {
  browserWith();
  ({ made: engine, stand: api } = makeEngine({ useWorkers: false }));
  score = scoreOf(12);
  engine.renderer.setScore(score);
  api.boundsLookup = drawnLookup();
  api.postRenderFinished.emit();
  // The ticks of its sound, which alphaTab makes with the model: where playback is can be placed.
  api.loadMidiForScore();
  const cursor = place(score, score.bars[0]!.id);
  expect(engine.renderer.boundsOf(cursor)).not.toBeNull();
  expect(engine.renderer.boundsAtTick(0)).toEqual({ x: 0, y: 0, width: 800, height: 100 });

  const old = api;
  const told: string[] = [];
  let playbackAt: unknown = "not asked";
  engine.renderer.onStartOver(() => {
    told.push(`over, old API gone: ${old.destroyed}, cursor: ${JSON.stringify(engine.renderer.boundsOf(cursor))}`);
    playbackAt = engine.renderer.boundsAtTick(0);
  });
  engine.renderer.onRendered(() => told.push("drawn"));
  workerFailed(api.synthWorker);
  expect(engine.renderer.failed).toBe(false);
  expect(told).toEqual([]);
  engine.player.retry();
  expect(told).toEqual(["over, old API gone: false, cursor: null"]);
  // Nor is playback placed on the old drawing, whose ticks and places the old API still held then.
  expect(playbackAt).toBeNull();
  expect(old.destroyed).toBe(true);
  newApi();
  api.postRenderFinished.emit();
  expect(told).toEqual(["over, old API gone: false, cursor: null", "drawn"]);
});

test("what a worker tells of the ink of the systems it paints is what the marks and alphaTab's own mark are found by, until it paints others", () => {
  browserWith();
  ({ made: engine, stand: api } = makeEngine({ useWorkers: true, scale: 2 }));
  score = scoreOf(12);
  const { renderer } = engine;
  let told = 0;
  renderer.onMarksTold(() => (told += 1));
  const [barId, partId] = [score.bars[0]!.id, score.parts[0]!.id];
  const tempo: Mark = { kind: "tempo", partId, barId, voice: "0:0", at: "0" };
  const lay = (...ids: string[]) => {
    api.renderer.preRender.emit(false);
    // The title first, which is no system; the pieces are at the scale of the page.
    api.renderer.partialLayoutFinished.emit({ id: "title", y: 0, height: 40, firstMasterBarIndex: -1 });
    ids.forEach((id, index) => api.renderer.partialLayoutFinished.emit({ id, y: 40 + 300 * index, height: 300, firstMasterBarIndex: 6 * index }));
    api.boundsLookup = drawnLookup();
    api.postRenderFinished.emit();
  };
  const paint = (resultId: string, attribution: Rect | null, at?: number) => {
    const points = [0, 1, 2, 3].map((corner) => ({ x: at! + (corner % 3 === 0 ? 0 : 10), y: corner < 2 ? 20 : 30 }));
    const marks = at === undefined ? [] : [{ kind: "tempo" as const, staff: 0, drawnFor: { track: 0, staff: 0, bar: 0 }, ink: [{ outline: "box" as const, points }] }];
    api.layoutWorker!.dispatchEvent(new MessageEvent("message", { data: { cmd: "studio.ink", resultId, ink: { attribution, marks } } satisfies InkMessage }));
  };
  renderer.setScore(score);
  lay("a", "b");
  expect([renderer.markAt(110, 90), renderer.boundsOfMark(tempo), renderer.reservedRects()]).toEqual([null, [], []]);

  paint("a", { x: 300, y: 5, width: 60, height: 10 }, 50);
  expect(told).toBe(1);
  expect(renderer.markAt(110, 90)).toEqual(tempo);
  expect([renderer.markAt(128, 90), renderer.markAt(128, 90, 8)]).toEqual([null, tempo]);
  expect(renderer.boundsOfMark(tempo)).toEqual([{ x: 100, y: 80, width: 20, height: 20 }]);
  // A pixel of the page around it.
  const reserved = [{ x: 599, y: 49, width: 122, height: 22 }];
  expect(renderer.reservedRects()).toEqual(reserved);

  // The system kept, the one after it laid out anew.
  lay("a", "c");
  expect(renderer.boundsOfMark(tempo)).toHaveLength(1);
  // All of it laid out anew: what was drawn is on the page until the worker has painted.
  lay("d", "e");
  expect([renderer.markAt(110, 90), renderer.boundsOfMark(tempo)]).toEqual([null, []]);
  expect(renderer.reservedRects()).toEqual(reserved);
  paint("d", null, 60);
  expect(renderer.boundsOfMark(tempo)).toEqual([{ x: 120, y: 80, width: 20, height: 20 }]);
  expect(renderer.reservedRects()).toEqual([]);
});

test("with nothing failed, or the sound font alone, a retry does not start the score over", () => {
  let over = 0;
  engine.renderer.onStartOver(() => (over += 1));
  engine.renderer.retry();
  expect(over).toBe(0);

  withoutSoundFont();
  engine.renderer.onStartOver(() => (over += 1));
  soundFontFailed();
  engine.renderer.retry();
  expect(asked()).toEqual(["loadSoundFont:/soundfont/test.sf3:false"]);
  expect(over).toBe(0);
});

test("the music font failed before a score with no bars was asked for: not told drawn while it cannot be; once it is had, on retry, told once", () => {
  browserWith();
  const { made, stand } = makeEngine({ useWorkers: false });
  let drawn = 0;
  made.renderer.onRendered(() => (drawn += 1));
  fonts.failed(stand.fontFamily);
  const blank = scoreOf(1);
  made.renderer.setScore({ ...blank, bars: [], parts: blank.parts.map((part) => ({ ...part, content: {} })) });
  expect(made.renderer.failed).toBe(true);
  expect(drawn).toBe(0);
  made.renderer.retry();
  expect(standIns.at(-1)).not.toBe(stand);
  expect(made.renderer.failed).toBe(false);
  expect(drawn).toBe(1);
});

/** Every value `onFailed` tells from now on, each with what `failed` said as it was told. */
function failuresTold(): { told: boolean[]; read: boolean[] } {
  const heard = { told: [] as boolean[], read: [] as boolean[] };
  engine.renderer.onFailed((failed) => {
    heard.told.push(failed);
    heard.read.push(engine.renderer.failed);
  });
  return heard;
}

test("retried while the font cannot be had by the new API either, failed at once: the page is told the score starts over, and not again that it failed", () => {
  const heard = failuresTold();
  let over = 0;
  engine.renderer.onStartOver(() => (over += 1));
  fonts.failed(api.fontFamily);
  // Another engine made since asks from the sources the retry will; its font failed, as the browser has it.
  const { stand: other } = besideEngine();
  other.webFont.face.status = "error";
  engine.renderer.retry();
  newApi();
  expect(api.webFont).toBe(other.webFont);
  expect(engine.renderer.failed).toBe(true);
  expect(heard).toEqual({ told: [true], read: [true] });
  expect(over).toBe(1);
});

test("failed, had again on retry, then failed again: told each change of it, once, as it is by then", () => {
  const heard = failuresTold();
  fonts.failed(api.fontFamily);
  engine.renderer.retry();
  newApi();
  expect(heard).toEqual({ told: [true, false], read: [true, false] });
  fonts.failed(api.fontFamily);
  fonts.failed(api.fontFamily);
  expect(heard).toEqual({ told: [true, false, true], read: [true, false, true] });
});

test("two engines whose fonts both failed: the failed font of the one is off the page before the other, retried, makes its new API, which alphaTab names the same; each has its own on its own retry", () => {
  fonts.failed(api.fontFamily);
  const { made: preview, stand: previewApi } = besideEngine();
  fonts.failed(previewApi.fontFamily);
  // Still there while nothing is asked for again.
  expect(fonts.faces).toContain(previewApi.webFont.face);

  engine.renderer.retry();
  newApi();
  expect(api.fontFamily).toBe(previewApi.fontFamily);
  expect(api.failedNamesakes).toBe(0);
  expect(fonts.faces).not.toContain(previewApi.webFont.face);
  expect([engine.renderer.failed, preview.renderer.failed]).toEqual([false, true]);

  // The preview's retry leaves the score's font, had by now, on the page.
  api.webFont.face.status = "loaded";
  preview.renderer.retry();
  const previewNew = standIns.at(-1)!;
  expect(previewNew).not.toBe(previewApi);
  expect(previewNew.failedNamesakes).toBe(0);
  expect(fonts.faces).toContain(api.webFont.face);
  expect(fonts.faces).toContain(previewNew.webFont.face);
  expect([engine.renderer.failed, preview.renderer.failed]).toEqual([false, false]);
});

test("two engines sharing a font, both back online while it came: when it fails each is told and asks again, the second though the first's retry took the font off the page", () => {
  const { made: other, stand } = besideEngine();
  expect(stand.webFont).toBe(api.webFont);
  const told: boolean[] = [];
  other.renderer.onFailed((failed) => told.push(failed));
  backOnline();
  fonts.failed(api.fontFamily);
  // Each made a new API of its own, the first engine's first.
  expect(standIns).toHaveLength(4);
  expect(told).toEqual([true, false]);
  expect([engine.renderer.failed, other.renderer.failed]).toEqual([false, false]);
  expect(standIns.map((each) => each.destroyed)).toEqual([true, true, false, false]);
});

describe("what is heard (docs/spec/playback.md, section 9)", () => {
  /** The ticks heard, in order. */
  let heard: number[];

  /** The browser says how long its output takes, in seconds; undefined where it says nothing. */
  const outputTakes = (outputLatency: number | undefined) => {
    api.player.output.context = { outputLatency };
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    // Made anew, on this clock.
    start();
    heard = [];
    engine.player.onHeard(({ tick }) => heard.push(tick));
  });
  afterEach(() => vi.useRealTimers());

  test("while playing, each position is heard as much later as the output takes; the player is controlled by the one reported", () => {
    outputTakes(0.2);
    playingAt(100);
    at(200);
    expect(positions).toEqual([200]);
    expect([engine.player.position.tick, engine.player.heard.tick, heard]).toEqual([200, 0, []]);
    vi.advanceTimersByTime(150);
    at(300);
    vi.advanceTimersByTime(50);
    expect([engine.player.position.tick, engine.player.heard.tick, heard]).toEqual([300, 200, [100, 200]]);
    vi.advanceTimersByTime(150);
    expect([engine.player.heard.tick, heard]).toEqual([300, [100, 200, 300]]);
  });

  test.each([undefined, 0, -0.1, Number.NaN, Infinity, 3])("a browser that says %s: heard as it is reported", (told) => {
    outputTakes(told);
    playingAt(100);
    expect([heard, engine.player.heard.tick]).toEqual([[100], 100]);
  });

  test("no audio context yet: heard as it is reported", () => {
    playingAt(100);
    expect(heard).toEqual([100]);
  });

  test("the page may correct what the browser says, also while playing", () => {
    outputTakes(0.05);
    const told: number[] = [];
    let more = 200;
    engine.player.setLatencyCorrection((reported) => {
      told.push(reported);
      return reported + more;
    });
    playingAt(100);
    vi.advanceTimersByTime(249);
    expect(heard).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(heard).toEqual([100]);
    more = 0;
    at(200);
    vi.advanceTimersByTime(50);
    expect([heard, new Set(told)]).toEqual([[100, 200], new Set([50])]);
  });

  test("where the browser says nothing, the page is given 0, and what it makes of it holds", () => {
    engine.player.setLatencyCorrection((reported) => reported + 200);
    playingAt(100);
    vi.advanceTimersByTime(199);
    expect(heard).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(heard).toEqual([100]);
  });

  test("at another speed, where playback was that long ago: the latency is one of time, not of music", () => {
    outputTakes(0.2);
    engine.player.setSpeed(0.5);
    playingAt(0);
    // Half speed at 120 quarter notes a minute: 0.96 ticks a millisecond.
    for (let ms = 10; ms <= 1000; ms += 10) {
      vi.advanceTimersByTime(10);
      at(Math.round(ms * 0.96));
    }
    expect(engine.player.position.tick).toBe(960);
    expect(engine.player.heard.tick).toBe(Math.round(800 * 0.96));
  });

  test("the output changes while playing: asked again within a second, and nothing heard goes back", () => {
    outputTakes(0.3);
    playingAt(0);
    let tick = 0;
    const play = (ms: number) => {
      for (let passed = 0; passed < ms; passed += 10) {
        vi.advanceTimersByTime(10);
        at((tick += 10));
      }
    };
    play(500);
    expect(engine.player.position.tick - engine.player.heard.tick).toBe(300);
    outputTakes(0.02);
    play(1000);
    expect(engine.player.position.tick - engine.player.heard.tick).toBe(20);
    outputTakes(0.3);
    play(1500);
    expect(engine.player.position.tick - engine.player.heard.tick).toBe(300);
    // One it says nothing of any more is taken to be as it was.
    outputTakes(0);
    play(1500);
    expect(engine.player.position.tick - engine.player.heard.tick).toBe(300);
    expect(heard).toEqual([...heard].sort((a, b) => a - b));
  });

  test("told only once it has played for a moment, as Chromium does: from then on", () => {
    outputTakes(0);
    playingAt(100);
    outputTakes(0.2);
    at(110);
    expect(heard).toEqual([100]);
    vi.advanceTimersByTime(200);
    expect(heard).toEqual([100, 110]);
  });

  test("a loop goes back, and playback is sent elsewhere, when it is heard", () => {
    outputTakes(0.2);
    engine.player.setLoop({ startTick: BAR, endTick: 2 * BAR });
    asked();
    playingAt(2 * BAR - 10);
    at(2 * BAR);
    at(BAR + 5);
    vi.advanceTimersByTime(199);
    expect(heard).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(heard).toEqual([2 * BAR - 10, 2 * BAR - 1, BAR + 5]);
    engine.player.seek(BAR + 500);
    at(BAR + 500);
    expect(engine.player.heard.tick).toBe(BAR + 5);
    vi.advanceTimersByTime(200);
    expect(engine.player.heard.tick).toBe(BAR + 500);
  });

  test("paused, it is shown where it goes on from at once, and nothing given out before comes after", () => {
    outputTakes(0.2);
    playingAt(100);
    at(200);
    const told: number[] = [];
    engine.player.onState(() => told.push(engine.player.heard.tick));
    engine.player.pause();
    now("paused");
    expect([told, heard]).toEqual([[200], [200]]);
    // As alphaTab goes back to the start of the beat: nothing sounds, so it is not waited for.
    at(0);
    expect([engine.player.heard.tick, heard]).toEqual([0, [200, 0]]);
    vi.advanceTimersByTime(1000);
    expect(heard).toEqual([200, 0]);
  });

  test("at the end alphaTab reports the start, then that it paused: the page is told the start while it still plays, and scrolls there", () => {
    outputTakes(0.2);
    playingAt(8 * BAR - 100);
    const told: string[] = [];
    engine.player.onHeard(({ tick }) => told.push(`heard ${tick}`));
    engine.player.onState((state) => told.push(state));
    at(0);
    now("paused");
    vi.advanceTimersByTime(1000);
    expect(told).toEqual(["heard 0", "paused"]);
  });

  test("on a page that is not secure, what waits in the script processor is not heard yet either", () => {
    outputTakes(0.1);
    api.player.output.context!.sampleRate = 40_960;
    api.player.output._audioNode = { bufferSize: 4096 };
    playingAt(100);
    vi.advanceTimersByTime(299);
    expect(heard).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(heard).toEqual([100]);
  });

  test("another score while it plays: heard in the same music at once, and nothing in the ticks of the old one", () => {
    outputTakes(0.2);
    playingAt(4 * BAR + 100);
    at(4 * BAR + 300);
    engine.renderer.setScore(twoBarsBefore(score));
    expect(engine.player.heard.tick).toBe(6 * BAR + 300);
    vi.advanceTimersByTime(1000);
    expect(heard).toEqual([]);
  });

  test("stopped, it is at the start at once", () => {
    outputTakes(0.2);
    playingAt(5 * BAR);
    engine.player.stop();
    expect(engine.player.heard.tick).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(heard).toEqual([]);
  });

  test("a new sound: no position in the ticks of the old one is heard any more", async () => {
    outputTakes(0.2);
    playingAt(3 * BAR);
    at(3 * BAR + 100);
    changeInPlace();
    const loaded = engine.player.load();
    expect(engine.player.heard.tick).toBe(3 * BAR + 100);
    vi.advanceTimersByTime(1000);
    expect(heard).toEqual([]);
    newSound();
    await loaded;
    now("playing");
    at(3 * BAR + 110);
    expect(engine.player.heard.tick).toBe(3 * BAR + 100);
    vi.advanceTimersByTime(200);
    expect(heard).toEqual([3 * BAR + 110]);
  });

  test("destroyed, nothing on its way out is told", () => {
    outputTakes(0.2);
    playingAt(100);
    engine.destroy();
    vi.advanceTimersByTime(1000);
    expect(heard).toEqual([]);
  });
});

test("alphaTab still has its audio context where the engine reads it", async () => {
  // Not in its types: should an update of alphaTab rename it, the latency would silently be none.
  const source = await readFile(new URL("../node_modules/@coderline/alphatab/dist/alphaTab.core.mjs", import.meta.url), "utf8");
  const output = source.slice(source.indexOf("class AlphaSynthWebAudioOutputBase"));
  expect(output.slice(0, 1500)).toMatch(/^\tcontext = null;$/m);
  expect(output).toContain("this.context = WebAudioHelper.createAudioContext();");
  expect(source.slice(source.indexOf("class AlphaSynthScriptProcessorOutput"))).toMatch(/^\t\tthis\._audioNode = ctx\.createScriptProcessor\(/m);
  // What the engine reaches it through, on alphaTab's side of its worker.
  expect(source).toMatch(/class AlphaSynthWebWorkerApi[\s\S]{0,600}get output\(\) \{\s*return this\._output;/);
});
