// The mark tapped in the Read view (docs/spec/views.md, section 5): where it is, and what it is
// called, until a tap elsewhere, Esc, or it is there no more. Nothing is done to it there.
import { type Mark, markNow, type ScoreJSON } from "@studio/score-model";
import type { Rect, ScoreRenderer } from "@studio/score-render";
import { type Ref, shallowRef } from "vue";

import { markName } from "./actionLabels";
import { type MarkBox, markBoxesOf } from "./overlay";
import { useNotice } from "./sayAnew";

/** How far from the ink of a mark a finger is still on it, in pixels. */
const FINGER = 8;

export interface ReadMarkOptions {
  renderer: () => Pick<ScoreRenderer, "markAt" | "boundsOfMark"> | undefined;
  score: Readonly<Ref<ScoreJSON | null>>;
  /** The last division of the music in a bar (`dividedBy`). */
  division: (barId: string) => string | undefined;
  /** The parts shown, by id. */
  shown: Readonly<Ref<readonly string[]>>;
  /** What the score is drawn in. */
  host: Readonly<Ref<HTMLElement | undefined>>;
  reserved: () => readonly Rect[];
}

export function useReadMark({ renderer, score, division, shown, host, reserved }: ReadMarkOptions) {
  const mark = shallowRef<Mark | null>(null);
  /** The division its bar was under when it was tapped: under another one, a like mark in its place is not that one. */
  let under: string | undefined;
  /** Where it is drawn, as far as the score is. */
  const boxes = shallowRef<MarkBox[]>([]);
  /** What it is called, told anew with every mark. */
  const { notice: name, say } = useNotice();

  function end(): void {
    mark.value = null;
    boxes.value = [];
    name.value = null;
  }

  /** Find it again: after a drawing, and when a worker told of one more system. */
  function place(): void {
    const [json, to, was] = [score.value, renderer(), mark.value];
    if (was === null) return;
    const now = json && shown.value.includes(was.partId) && division(was.barId) === under ? markNow(json, was) : null;
    if (json === null || to === undefined || now === null) {
      end();
      return;
    }
    mark.value = now;
    boxes.value = markBoxesOf(to, now, reserved());
    if (name.value !== null) name.value = markName(json, now);
  }

  /** A tap, or a click, somewhere on the score: on a mark, or off the one there was. */
  function tap({ clientX, clientY }: MouseEvent): void {
    const [json, box] = [score.value, host.value?.getBoundingClientRect()];
    const reach = window.matchMedia("(pointer: coarse)").matches ? FINGER : undefined;
    const tapped = json && box && renderer()?.markAt(clientX - box.left, clientY - box.top, reach);
    if (!json || !tapped) {
      end();
      return;
    }
    mark.value = tapped;
    under = division(tapped.barId);
    say(markName(json, tapped));
    place();
  }

  return { mark, boxes, name, place, tap, end };
}
