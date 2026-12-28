// What is drawn over a score of where the member is, for the score's page and the phrase editor
// alike: the cursor, in input mode the bar it stands in, the selection, the mark selected, the bars a structural command
// works on, and the boxes typed in over the score. All out of the areas the renderer reserves
// (docs/spec/views.md, section 9); drawn by ScoreCursor.vue and the page.
import type { EditorSession, TextRequest } from "@studio/score-editor";
import type { Rect, ScoreRenderer } from "@studio/score-render";
import { type Ref, ref, shallowRef } from "vue";

import { useLyricEntry } from "./lyricEntry";
import { clearOf, entryRect, type MarkBox, markBoxesOf, type Span, structuralEnds, structureBoxesOf } from "./overlay";
import { selectionBoxes } from "./presence";

export interface EditorOverlayOptions {
  /** None on a page that only plays: nothing is drawn. */
  session: () => EditorSession | undefined;
  renderer: () => Pick<ScoreRenderer, "boundsOf" | "boundsOfSelection" | "boundsOfBars" | "boundsOfMark"> | undefined;
  reserved: () => readonly Rect[];
  /** What scrolls the score. */
  scroller: Readonly<Ref<HTMLElement | undefined>>;
  /** Tell the member something, above the score. */
  tell: (notice: string) => void;
  focusScore: () => void;
}

export function useEditorOverlay({ session, renderer, reserved, scroller, tell, focusScore }: EditorOverlayOptions) {
  /** What is seen of the page the score is drawn on. */
  const seen = (): Span => ({ x: scroller.value?.scrollLeft ?? 0, width: scroller.value?.clientWidth ?? 0 });
  /** Where the cursor is drawn; null when its place is not drawn. */
  const cursorRect = shallowRef<Rect | null>(null);
  /** In input mode, the cursor as tall as its staff; null in normal mode. */
  const staffRect = shallowRef<Rect | null>(null);
  /** Where the selection is drawn: a box for each system it is on. */
  const selectionRects = shallowRef<Rect[]>([]);
  /** Where the mark selected is drawn; none without one. */
  const markRects = shallowRef<MarkBox[]>([]);
  /** Where the bars a structural command works on are drawn, dashed over every part. */
  const structureRects = shallowRef<Rect[]>([]);
  /** The box the text of a beat is typed in, while it is open: what it asked for and where it is. */
  const textEntry = shallowRef<{ request: TextRequest; rect: Rect } | null>(null);
  /** The keyboard is in the bar's section of the properties panel. */
  const inBarSection = ref(false);
  /** Lyrics mode, while it is open (docs/spec/keymap.md, 6.2): its box below the beat sung. */
  const lyrics = useLyricEntry({ session, boundsOf: (cursor) => renderer()?.boundsOf(cursor) ?? null, reserved, seen, tell, done: focusScore });

  /** Draw it all again, where it is now: when the cursor, the selection or the mode changed, or after a drawing. */
  function place(): void {
    const [on, to] = [session(), renderer()];
    if (on === undefined || to === undefined) return;
    const { cursor, selection, mark } = on;
    const rect = cursor && to.boundsOf(cursor, { placing: on.input.mode === "input" });
    cursorRect.value = rect && clearOf(rect, reserved());
    const [staff] =
      cursor && on.input.mode === "input"
        ? to.boundsOfSelection({ kind: "bars", anchorPartId: cursor.partId, anchorVoice: cursor.voice, anchorBarId: cursor.barId, focusPartId: cursor.partId, focusVoice: cursor.voice, focusBarId: cursor.barId })
        : [];
    staffRect.value = rect && staff ? clearOf({ ...rect, y: staff.y, height: staff.height }, reserved()) : null;
    selectionRects.value = selection === null ? [] : selectionBoxes(to, selection, reserved());
    markRects.value = mark === null ? [] : markBoxesOf(to, mark, reserved());
    structureRects.value = structureBoxesOf(to, structuralEnds(selection, cursor, inBarSection.value), reserved());
    lyrics.place();
  }

  /**
   * What is to be in sight: the cursor; with a mark selected the mark, which may be drawn far from
   * it (a key signature on each system). None when a piece of the mark is.
   */
  function shownRect(): Rect | null {
    const [first] = markRects.value;
    if (first === undefined) return cursorRect.value;
    const { scrollTop = 0, clientHeight = 0 } = scroller.value ?? {};
    return markRects.value.some(({ y, height }) => y >= scrollTop && y + height <= scrollTop + clientHeight) ? null : first;
  }

  /** The keyboard came into the properties panel, or left it (`focusin`, `focusout`), or the panel closed under it (none). */
  function onPropertiesFocus(event?: FocusEvent): void {
    const now = event?.type === "focusout" ? event.relatedTarget : event?.target;
    const inside = now instanceof Element && now.closest('[data-properties-section="bar"]') !== null;
    if (inside === inBarSection.value) return;
    inBarSection.value = inside;
    place();
  }

  /** The text of a beat is asked for: a box for it opens below the beat, which in input mode is the one just written. */
  function openText(request: TextRequest): void {
    const bounds = renderer()?.boundsOf(request.cursor);
    if (bounds) textEntry.value = { request, rect: entryRect(clearOf(bounds, reserved()), reserved(), seen()) };
  }

  /** The box of a beat's text is closed, its text saved or not: the score has the keyboard again, unless it was `left` for another field or button. */
  function closeText(text: string | null, left = false): void {
    const entry = textEntry.value;
    textEntry.value = null;
    if (entry !== null && text !== null) session()?.setText(entry.request.cursor, text);
    if (!left) focusScore();
  }

  /** The score is set aside: the boxes typed in go, nothing saved. */
  function dropEntries(): void {
    textEntry.value = null;
    lyrics.drop();
  }

  return { cursorRect, staffRect, selectionRects, markRects, structureRects, textEntry, lyrics, place, shownRect, onPropertiesFocus, openText, closeText, dropEntries };
}
