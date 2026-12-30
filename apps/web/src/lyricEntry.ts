// Lyrics mode as a page shows it (docs/spec/keymap.md, 6.2): Shift+Enter asks for the box
// (`EditorSession.onEditLyric`), which goes from sung beat to sung beat and from verse to verse
// (stepEntry.ts). Its keys go to `EditorSession.pressLyric`; a text pasted in it that is more than
// one syllable goes on the notes from its beat on (`EditorSession.pasteLyrics`), what is typed around
// it too.
import type { EditorSession, LyricRequest } from "@studio/score-editor";
import { lyricsFromFile, splitLyrics } from "@studio/score-model";

import { type StepEntryPlace, useStepEntry } from "./stepEntry";
import { strings } from "./strings";

export interface LyricEntryOptions extends StepEntryPlace {
  session: () => EditorSession | undefined;
  /** Tell the member something, above the score. */
  tell: (notice: string) => void;
}

export function useLyricEntry({ session, tell, ...place }: LyricEntryOptions) {
  const entry = useStepEntry<LyricRequest>({
    ...place,
    press: (request, typed, event) => session()?.pressLyric(request, typed, event) ?? null,
    refused: (why) => tell(why === "gone" ? strings.score.lyricGone : strings.score.lyricTooLong),
  });

  /** One syllable is pasted by the browser, as in any field; more go on the notes with what is typed before and after them. */
  function onPaste(event: ClipboardEvent, { before, after }: { before: string; after: string }): void {
    // From a page of an LRC file, without its times.
    const text = lyricsFromFile(event.clipboardData?.getData("text/plain") ?? "");
    if (entry.request.value === null || splitLyrics(text).length < 2) return;
    const pasted = session()?.pasteLyrics(entry.request.value, `${before}${text}${after}`);
    if (!pasted) return;
    event.preventDefault();
    if (pasted === "gone") {
      tell(strings.score.lyricGone);
      entry.close();
      return;
    }
    entry.goOn(pasted.next);
    if (pasted.left > 0) tell(strings.score.lyricsLeft(pasted.left));
  }

  return { ...entry, onPaste };
}
