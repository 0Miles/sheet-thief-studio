// The mouse on a score that has a cursor (docs/spec/views.md, 2.1), for the score's
// page and the phrase editor alike. In normal mode a click selects: a note, a mark, a beat, with
// Shift from the cursor up to there, where nothing is drawn the whole bar; a double click on a chord
// symbol, a text or a lyric opens its box. In input mode it writes a note, with
// Shift over the chord there, and the note it would write is shown under the pointer.
import type { EditorAction, EditorSession } from "@studio/score-editor";
import { type Cursor, filledBeats, lengthOf, type Mark, positionOf, type ScoreJSON, staffAndVoiceOf, voicesOffered } from "@studio/score-model";
import type { Hit, Rect, ScoreRenderer } from "@studio/score-render";
import { type Ref, shallowRef } from "vue";

import { type NotePreview, previewOf } from "./notePreview";

export interface ScorePointerOptions {
  /** None on a page that only plays. */
  session: () => EditorSession | undefined;
  renderer: () => Pick<ScoreRenderer, "hitTest" | "markAt" | "boundsOf"> | undefined;
  score: Readonly<Ref<ScoreJSON | null>>;
  /** What scrolls, and what in it the score is drawn in. */
  scroller: Readonly<Ref<HTMLElement | undefined>>;
  host: Readonly<Ref<HTMLElement | undefined>>;
  reserved: () => readonly Rect[];
  /** The keyboard on the score. */
  focusScore: () => void;
}

/** A place of the page, as an event has it. */
type Point = Pick<PointerEvent, "clientX" | "clientY">;

/** What opens the box of a mark that is typed: a lyric's in its own verse, the mark being the one selected. */
const LYRICS: EditorAction = { effect: "lyrics" };
const BOXES: Partial<Record<Mark["kind"], EditorAction>> = { chord: { effect: "chord" }, text: { effect: "text" }, lyric: LYRICS, lyric2: LYRICS, lyric3: LYRICS, lyric4: LYRICS };

/** The end of a pickup bar that has something in it: no beat is there, but typing goes on from it. */
function isPickupEnd(score: ScoreJSON, { partId, barId, voice, at }: Cursor): boolean {
  const bar = score.bars.find(({ id }) => id === barId);
  const last = bar?.anacrusis && filledBeats(score.parts.find(({ id }) => id === partId)?.content[barId]?.[voice] ?? [], bar).at(-1);
  return !!last && (positionOf(at) ?? 0) >= (positionOf(last.at) ?? 0) + lengthOf(last);
}

export function useScorePointer({ session, renderer, score, scroller, host, reserved, focusScore }: ScorePointerOptions) {
  /** The note under the pointer; null when none is shown. */
  const preview = shallowRef<NotePreview | null>(null);
  /** Where the pointer is while it shows one, for when the score is drawn again under it. */
  let point: Point | null = null;

  const kindOf = (partId: string) => score.value?.parts.find(({ id }) => id === partId)?.kind;

  /** What is under a point: in input mode the place a note of the length chosen goes to, in the voice typed in. */
  function hitAt({ clientX, clientY }: Point): Hit | null {
    const [on, to, box] = [session(), renderer(), host.value?.getBoundingClientRect()];
    if (on === undefined || to === undefined || box === undefined) return null;
    const [x, y] = [clientX - box.left, clientY - box.top];
    if (on.input.mode === "normal") return to.hitTest(x, y);
    const grid = lengthOf({ value: on.input.value, dots: on.input.dots });
    const voice = on.cursor !== null && staffAndVoiceOf(on.cursor.voice)[1] === 1 ? 1 : 0;
    const hit = to.hitTest(x, y, { voice, grid });
    // Over a part that has one voice, whichever is typed in elsewhere.
    return hit !== null && voice === 1 && voicesOffered(kindOf(hit.cursor.partId)) === 1 ? to.hitTest(x, y, { voice: 0, grid }) : hit;
  }

  /** The mark under a point. */
  function markUnder({ clientX, clientY }: Point): Mark | null {
    const box = host.value?.getBoundingClientRect();
    return (box && renderer()?.markAt(clientX - box.left, clientY - box.top)) ?? null;
  }

  /** On the score itself: not its scroll bar nor the room around the page, not a button on it. */
  const onScore = ({ target }: Event): boolean => target !== scroller.value && !(target instanceof Element && target.closest("button") !== null);

  function hidePreview(): void {
    point = null;
    preview.value = null;
  }

  function show(at: Point): void {
    const on = session();
    const cursor = on?.input.mode === "input" ? hitAt(at)?.cursor : undefined;
    const kind = cursor && kindOf(cursor.partId);
    const box = cursor && renderer()?.boundsOf(cursor, { placing: true });
    preview.value = on && cursor && kind && box ? previewOf(kind, cursor.line, on.input, on.noteOn(cursor), box, reserved()) : null;
  }

  /** The score, or what is typed next, changed under a pointer that stands still. */
  function updatePreview(): void {
    if (point !== null) show(point);
  }

  /** Only a pointer that hovers has a place before it presses: not a finger, nor a pen on the glass. */
  function onPointermove(event: PointerEvent): void {
    if (event.pointerType === "touch" || event.buttons !== 0 || session()?.input.mode !== "input" || !onScore(event)) {
      hidePreview();
      return;
    }
    point = { clientX: event.clientX, clientY: event.clientY };
    show(point);
  }

  function onPointerdown(event: PointerEvent): void {
    // The main button only: not a right click for the context menu.
    if (event.button !== 0 || !onScore(event)) return;
    const on = session();
    if (on === undefined) return;
    // Before anything moves: a field of a panel that is left now is applied where the cursor still is.
    focusScore();
    const hit = hitAt(event);
    hidePreview();
    if (on.input.mode === "normal" && !event.shiftKey && hit?.onNote !== true) {
      const mark = markUnder(event);
      if (mark !== null && on.selectMark(mark)) return;
    }
    if (hit === null) {
      // Beside the staves: off the mark, and nowhere else.
      if (on.mark !== null && on.cursor !== null && !event.shiftKey) on.moveTo(on.cursor);
      return;
    }
    if (on.input.mode === "input") on.placeNote(hit.cursor, { replace: event.shiftKey });
    else if (event.shiftKey) on.moveTo(hit.cursor, { extend: true });
    else on.moveTo(hit.cursor, { bar: hit.empty && !(score.value !== null && isPickupEnd(score.value, hit.cursor)) });
  }

  /** The second click of two, after `onPointerdown`: the mark there is the one selected. */
  function onDblclick(event: MouseEvent): void {
    const on = session();
    const kind = on?.mark?.kind;
    const opens = kind && BOXES[kind];
    if (opens === undefined || !onScore(event) || markUnder(event)?.kind !== kind) return;
    on!.run(opens);
  }

  return { preview, onPointerdown, onDblclick, onPointermove, hidePreview, updatePreview };
}
