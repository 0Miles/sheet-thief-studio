// A box over the score that stays open as it goes from beat to beat (docs/spec/keymap.md, 6.2 and
// 6.3), for the edit views and the phrase editor alike: the syllables of lyrics mode (lyricEntry.ts)
// and the chord symbols. The editor session asks for it, its keys go back to the session, which
// saves and says where the box goes next; it is below the beat it is on, out of the reserved areas
// (docs/spec/views.md, section 9). And the text field in it, for LyricEntry.vue and ChordEntry.vue.
import type { Cursor } from "@studio/score-model";
import type { Rect } from "@studio/score-render";
import { nextTick, onMounted, type Ref, ref, shallowRef, watch } from "vue";

import { around, clearOf, entryRect, type Span } from "./overlay";

/** Where such a box can be, and what comes after it. */
export interface StepEntryPlace {
  /** Where a beat is drawn now; null when it is not. */
  boundsOf: (cursor: Cursor) => Rect | null;
  reserved: () => readonly Rect[];
  /** What is seen of the page the score is drawn on: the box stays in it. */
  seen: () => Span;
  /** The page scrolls to a box just opened, and the beat it is of: a button opens it wherever the member scrolled to. */
  reveal: (box: Rect) => void;
  /** The box is closed: the score has the keyboard again. */
  done: () => void;
}

export interface StepEntryOptions<Request> extends StepEntryPlace {
  /**
   * What a key does with what is typed: the box goes on to a beat, it closes, or it stays as it is,
   * for what is typed cannot be saved (`"stay"`) or the key leads nowhere (`"nothing"`); or it closes
   * with what is typed lost, its beat gone (`"gone"`). Null for a key that is the box's own.
   */
  press: (request: Request, typed: string, event: KeyboardEvent) => Request | "leave" | "stay" | "gone" | "nothing" | null;
  /** What was typed cannot be saved: the member is told why. */
  refused: (why: "stay" | "gone") => void;
}

export function useStepEntry<Request extends { cursor: Cursor }>({ boundsOf, reserved, seen, reveal, done, press, refused }: StepEntryOptions<Request>) {
  /** What the box is asked for, while it is open. */
  const request = shallowRef<Request | null>(null);
  /** Counts the texts the box was given: at the end of a voice it is given another on the same beat. */
  const turn = ref(0);
  /** Where the box is: below its beat. */
  const rect = shallowRef<Rect | null>(null);

  /** Put the box below its beat, as drawn now (after each drawing too); where it was while the beat is not drawn. */
  function place(): void {
    const bounds = request.value && boundsOf(request.value.cursor);
    const at = bounds && clearOf(bounds, reserved());
    if (at) rect.value = entryRect(at, reserved(), seen());
  }

  /** The session asks for the box, below the beat it names; none where that is not drawn. */
  function open(asked: Request): void {
    goOn(asked);
    const beat = boundsOf(asked.cursor);
    if (beat === null || rect.value === null) drop();
    else reveal(around(beat, rect.value));
  }

  /** The box goes to a beat, holding what is there. */
  function goOn(next: Request): void {
    request.value = next;
    turn.value += 1;
    place();
  }

  /** `left`: for another field or button of the page, which has the keyboard now. */
  function close(left = false): void {
    if (request.value === null) return;
    drop();
    if (!left) done();
  }

  /** A key in the box, with what is typed. */
  function onKey(typed: string, event: KeyboardEvent): void {
    const step = request.value && press(request.value, typed, event);
    if (step === null) return;
    event.preventDefault();
    if (step === "stay" || step === "gone") refused(step);
    if (step === "leave" || step === "gone") close();
    else if (step !== "stay" && step !== "nothing") goOn(step);
  }

  /** The box goes without the page's word: the score is set aside. */
  function drop(): void {
    request.value = null;
    rect.value = null;
  }

  return { request, turn, rect, place, open, goOn, onKey, close, drop };
}

/**
 * The text field of such a box: what it holds, all of it selected when the box opens and each time
 * it is given another text (`turn` changes, on the same beat too): typing replaces it, Backspace
 * empties it.
 */
export function useStepField(input: Readonly<Ref<HTMLInputElement | null>>, props: { readonly initial: string; readonly turn: number }): Ref<string> {
  const value = ref(props.initial);

  function selectAll(): void {
    input.value?.focus({ preventScroll: true });
    input.value?.select();
  }

  watch(
    () => props.turn,
    async () => {
      value.value = props.initial;
      await nextTick();
      selectAll();
    },
  );
  onMounted(selectAll);

  return value;
}
