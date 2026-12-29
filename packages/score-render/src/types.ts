// What the rest of the app knows about drawing and playing a score. Nothing here names the
// engine behind it (docs/adr/0003): everything is addressed by the ids of the score.
import type { Cursor, Mark, ScoreJSON, Selection } from "@studio/score-model";

import type { PartMix } from "./channels";

/** A rectangle in CSS pixels, relative to the top-left corner of the element the score is drawn in. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How long each step of the last drawing took, in milliseconds. Diagnostic: the measurements read it. */
export interface RenderTimings {
  /** Building the engine's model from the score (the projection). */
  project: number;
  /** The engine's own pass over that model (links, durations, positions in time). */
  finish: number;
  /** From handing the model to the engine to its layout being ready. */
  render: number;
}

/** A note head as the engine drew it (a fret number, in tablature), under the key the score gives its note ("s2", "p38", "n61"). */
export interface NoteHead {
  key: string;
  rect: Rect;
}

/** How `ScoreRenderer.hitTest` looks for a place. */
export interface HitOptions {
  /** Prefer this voice of the staff: the place is one of its, unless the point is on a note of the other. */
  voice?: 0 | 1 | undefined;
  /**
   * Placing notes of this length, in units of the score (`UNITS` in a whole note): the places
   * include one every so far inside a rest, but not one of a tuplet, and all are in `voice` when it is given.
   * The rests a pickup bar is drawn with after what is in a voice count, and so does the end of the bar.
   */
  grid?: number | undefined;
}

/** What is under a point of the page. */
export interface Hit {
  /** The place and line nearest to the point; on a note, the note's, but its line only when no note is being placed. */
  cursor: Cursor;
  /** On a drawn note head (a fret number, in tablature), but not one of a grace chord. */
  onNote: boolean;
  /** On no beat as it is drawn, notes nor rest: a click there is on the bar. */
  empty: boolean;
}

export interface RenderedEvent {
  /** Only the bars from the first changed one were laid out again. */
  partial: boolean;
  timings: RenderTimings;
}

export type Unsubscribe = () => void;

/**
 * The colours a score is drawn in, each a CSS colour as `#rgb`, `#rrggbb`, `rgb()` or `rgba()`:
 * the page gives the theme's, so that the score reads on a light page and on a dark one.
 */
export interface ScoreColors {
  /** Notes, rests, clefs, beams, techniques, the score's title and the parts' names. */
  notation: string;
  /** Voices after the first, and bar numbers: quieter than the notation. */
  secondary: string;
  staffLines: string;
  barLines: string;
}

export interface ScoreRenderer {
  /** Draw a score from scratch. `partIds` are the parts to show; left out, all of them. */
  setScore(score: ScoreJSON, partIds?: readonly string[]): void;
  /**
   * Draw the same score again after the content of some bars changed and nothing else did
   * (same bars, same parts, same time signatures). Anything else needs `setScore`.
   */
  patchBars(score: ScoreJSON, barIds: readonly string[]): void;
  /** Change which parts are shown, without changing the score. */
  showParts(partIds: readonly string[]): void;
  /** Draw the score bigger or smaller: 1 is its own size. */
  setScale(scale: number): void;
  /** Draw the score in these colours, from the next drawing on; drawn again at once when they changed. */
  setColors(colors: ScoreColors): void;
  /**
   * Where the cursor is on the page: on the beat that starts at its position, or where that time is
   * inside a rest. Null when its bar is not drawn (yet). With `placing`, where a note placed there
   * goes: at the start of a bar with nothing in it, not on its rest, which is drawn in the middle.
   */
  boundsOf(cursor: Cursor, options?: { placing?: boolean }): Rect | null;
  /**
   * Where a selection is on the page: one rectangle for each system it is on, over the staves it
   * covers. None when they are not drawn (yet).
   */
  boundsOfSelection(selection: Selection): Rect[];
  /**
   * Where the bars a structural command works on are drawn, from one to the other: a box for each
   * system they are on, over every part shown (docs/spec/commands.md, section 6). None when they
   * are not drawn (yet).
   */
  boundsOfBars(anchorBarId: string, focusBarId: string): Rect[];
  /**
   * Where the note heads of the beat that starts at the cursor's position are drawn, as the engine
   * reports them, but those of its grace chord; none where none starts, or when it is not drawn.
   * Diagnostic: the measurements compare them with `boundsOf`.
   */
  noteHeadsOf(cursor: Cursor): NoteHead[];
  /**
   * Where playback is on the page at a tick (`ScorePlayer.heard`): the beat played then, as
   * tall as its system, so that the page can keep it on screen. At the start of a bar it is
   * the bar's first beat, a rest too. Null before the sound is made, or when
   * that place is not drawn.
   */
  boundsAtTick(tick: number): Rect | null;
  /** The place nearest to a point of the page and what is drawn there, or null outside any bar. */
  hitTest(x: number, y: number, options?: HitOptions): Hit | null;
  /**
   * The mark (a dynamic, a slur, a clef...) whose ink is at a point of the page, or a few pixels from
   * it, or `reach` of them, as a finger needs; null when none is, or two as near. A note head under
   * the point goes before it: ask `hitTest` first. Of a score laid out in a worker (the Read view),
   * the marks are known system by system, as those are painted (`onMarksTold`).
   */
  markAt(x: number, y: number, reach?: number): Mark | null;
  /** Where a mark is drawn: a box for each system and staff it is on. None when it is not drawn, or known (`onMarksTold`). */
  boundsOfMark(mark: Mark): Rect[];
  /**
   * Areas of the page that no overlay may cover (cursors, name tags, selections, notices...): that
   * of alphaTab's own mark, a pixel around it. An overlay that would reach into one moves away from
   * it. Where it was drawn last while a worker has yet to tell of a new drawing (`onMarksTold`), and
   * none before the first.
   */
  reservedRects(): Rect[];
  /**
   * Called every time a drawing is laid out and `boundsOf` answers for it. Not while the score
   * cannot be drawn (`failed`), a score with no bars or no parts included.
   */
  onRendered(listener: (event: RenderedEvent) => void): Unsubscribe;
  /**
   * Called when a piece of the page has been painted, with the bars it holds. Painting is lazy:
   * only the pieces on screen are painted, each a moment after `onRendered`.
   */
  onPainted(listener: (barIds: string[]) => void): Unsubscribe;
  /**
   * Called when a worker told where the marks of a system are, and alphaTab's own among them, just
   * before the system is painted: `markAt`, `boundsOfMark` and `reservedRects` answer for it from now
   * on. Never where the score is laid out on the page's own thread: there they do from `onRendered` on.
   */
  onMarksTold(listener: () => void): Unsubscribe;
  /**
   * What the engine needs to draw could not be had: the music font, or the worker that lays out
   * the score (#151). Nothing is drawn until `retry()` has them; the engine retries by itself once
   * the browser is back online.
   */
  readonly failed: boolean;
  /**
   * Called when `failed` changes, and only then, with its new value: true when it fails, false
   * once a retry has made a new API that has not failed. A retry whose new API fails as it is
   * made tells nothing: the score was failed, and still is.
   */
  onFailed(listener: (failed: boolean) => void): Unsubscribe;
  /**
   * Called when a retry starts over with a new alphaTab API (the music font or a worker could
   * not be had, the player's worker alone included; never for the soundfont alone), before
   * anything else is told of it. What was drawn is still on the page, about to be taken off it,
   * and nothing of the score is placed any more: `boundsOf` and `boundsAtTick` answer null, the
   * others nothing, until the next `onRendered`, which does not come while the new API cannot draw
   * either (`failed`).
   */
  onStartOver(listener: () => void): Unsubscribe;
  /**
   * The same as `ScorePlayer.retry()`. With nothing failed, nothing. When the music font or a
   * worker could not be had (`failed`, or the player's worker, #151): download all of it again
   * with a new alphaTab API, and draw the score asked for last from scratch; the player starts
   * over too ("loading"). Otherwise, when only the soundfont could not be had: download it again.
   */
  retry(): void;
  destroy(): void;
}

/**
 * "loading" until the soundfont and the sound of the score are in place. "failed" when the
 * soundfont, or the worker that makes the sound (#151), could not be had (the network went, the
 * server refused it): `retry()` asks for it again, as the player does itself once the browser is
 * back online, "loading" meanwhile.
 * "unavailable" from the start, and for good, in a browser that cannot play (no Web Audio):
 * nothing plays, the score is still drawn (docs/spec/playback.md, 4.1).
 */
export type PlayerState = "loading" | "paused" | "playing" | "failed" | "unavailable";

/** A bar as playback finds it: its id, and its index in the score as the sound has it. */
export interface PlayedBar {
  barId: string;
  index: number;
}

/**
 * A place in the music that means the same in every browser, whatever its sound was made of: a bar
 * by its id, which time it is played (0 the first), and how many ticks into it.
 */
export interface PlayPlace {
  barId: string;
  pass: number;
  offset: number;
}

export interface PlayerPosition {
  /** 960 ticks in a quarter note, from the start of the score. */
  tick: number;
  endTick: number;
  milliseconds: number;
  endMilliseconds: number;
}

/** What `ScorePlayer.settings` tells: the mix by part id, of the parts given one only. */
export interface PlayerSettings {
  speed: number;
  metronome: boolean;
  countIn: boolean;
  loop: PlayRange | null;
  parts: Record<string, PartMix>;
}

/** A stretch of the score to play, in ticks. */
export interface PlayRange {
  startTick: number;
  endTick: number;
}

/**
 * Playing the score the renderer shows. The mixer settings (mute, solo, volume, speed, loop,
 * metronome, count-in) belong to the member, not to the score (docs/spec/playback.md, section 1):
 * the player keeps them, by part id, through every new sound until they are changed.
 */
export interface ScorePlayer {
  /**
   * Make the sound match the score shown now. While playing, playback goes on from where it
   * was; resolves once the new sound is in place.
   */
  load(): Promise<void>;
  /**
   * The same as `ScoreRenderer.retry()`. With nothing failed, nothing. When the music font or a
   * worker could not be had (the score's `failed`, or this player "failed" for its worker, #151):
   * download all of it again with a new alphaTab API, the score drawn anew, whatever the state
   * of the player, "loading" meanwhile. Otherwise, when only the soundfont could not be had
   * ("failed"): download it again, "loading" meanwhile.
   */
  retry(): void;
  play(): void;
  pause(): void;
  stop(): void;
  readonly state: PlayerState;
  /** Where playback is, by what was given to the audio system: what playing is controlled by. */
  readonly position: PlayerPosition;
  /**
   * Where playback is by what is heard: `position` of a moment ago while playing, as long as the
   * sound takes to come out (what the browser says, or `setLatencyCorrection` makes of it); the same otherwise. What is drawn (docs/spec/playback.md, section 9).
   */
  readonly heard: PlayerPosition;
  seek(tick: number): void;
  /** The tick a bar starts at, the first time it is played; null for a bar not in the score drawn. */
  tickOf(barId: string): number | null;
  /** The bar played at a tick; null before the sound is made. */
  barAt(tick: number): PlayedBar | null;
  /** The place in the music played at a tick; null before the sound is made. */
  placeAt(tick: number): PlayPlace | null;
  /**
   * The tick of a place in the music in the sound in place: the last pass of a bar played fewer
   * times, no further into it than it lasts. Null before the sound is made, or for a bar it does not have.
   */
  tickAt(place: PlayPlace): number | null;
  /**
   * How long playback takes from the start to a tick, in milliseconds at the tempo of the score
   * (speed 1), and the tick it is at after so long: neither past the end. Null before the sound is made.
   */
  timeAt(tick: number): number | null;
  tickAtTime(milliseconds: number): number | null;
  /**
   * The ticks a selection is played over, the first time it is: from the start of its first beat
   * or bar to the end of its last, over all the staves it covers (docs/spec/playback.md, section 4). Null before the sound is made, or for what is not in the
   * score drawn.
   */
  loopOf(selection: Selection): PlayRange | null;
  /**
   * Parts sharing a MIDI channel (drums with drums, parts past the limit) cannot be told apart:
   * the channel is muted when any of them is, played alone when any of them is, and as loud as the
   * quietest of them.
   */
  setMute(partId: string, mute: boolean): void;
  setSolo(partId: string, solo: boolean): void;
  /** 0 is silent, 1 the volume written in the score. */
  setVolume(partId: string, volume: number): void;
  /** 1 is the tempo of the score. */
  setSpeed(speed: number): void;
  /**
   * Play a range again and again; null plays the whole score once. Playback inside the new range
   * stays where it is; outside it, it goes to the nearer end.
   */
  setLoop(range: PlayRange | null): void;
  /** A click on every beat while playing; off at first. */
  setMetronome(on: boolean): void;
  /** One bar of clicks before playing starts; off at first. */
  setCountIn(on: boolean): void;
  /**
   * What to take for the time the sound takes to come out, in milliseconds, given what the browser
   * says (0 while it says nothing): for `heard`. Asked again with each position while playing.
   */
  setLatencyCorrection(correct: (reported: number) => number): void;
  /** The settings it plays with now, as the engine holds them. Diagnostic: the e2e tests read it. */
  settings(): PlayerSettings;
  onState(listener: (state: PlayerState) => void): Unsubscribe;
  onPosition(listener: (position: PlayerPosition) => void): Unsubscribe;
  /**
   * Called with each position as it is heard, and as playing pauses or ends, before `onState`.
   * A stop, or a new sound, moves `heard` at once and tells no one: alphaTab reports from there soon.
   */
  onHeard(listener: (position: PlayerPosition) => void): Unsubscribe;
  /** Called when playback reaches the end of the score and stops there; not at the end of a loop. */
  onFinished(listener: () => void): Unsubscribe;
}
