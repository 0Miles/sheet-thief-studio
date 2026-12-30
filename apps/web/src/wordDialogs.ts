// The two dialogs of the words over and under the notes (docs/spec/commands.md, 5.5), for the edit
// views and the phrase editor alike: a chord with its diagram (ChordDialog.vue), and a whole text of
// lyrics (LyricsDialog.vue). Each is of the place it was asked for on, kept while it is open, and
// what it gives is one command of the session. Closed, the browser gives the keyboard back to what
// had it: the score, or the button pressed with a key.
import type { EditorSession, LyricsPlace } from "@studio/score-editor";
import { type ChordSymbolJSON, chordTuning, type Cursor, LYRIC_FIELDS, type LyricField, type ScoreJSON, staffAndVoiceOf, takesWords } from "@studio/score-model";
import { type Ref, ref, shallowRef } from "vue";

import type { ChordEditing } from "./chordDiagram";
import { strings } from "./strings";

/** What is typed in the dialog of lyrics, a whole song at times: kept until all of it is under the notes, however the dialog is closed. */
export interface LyricsKept {
  words: Ref<string>;
  /** The verse they are for: in another they would take the place of what is sung there. */
  verse: Ref<LyricField>;
}

/** Nothing typed yet. */
export const noLyricsKept = (): LyricsKept => ({ words: ref(""), verse: ref("lyric") });

export interface WordDialogsOptions {
  session: () => EditorSession | undefined;
  /** The score as drawn last. */
  score: Readonly<Ref<ScoreJSON | null>>;
  /** The beat a chord is of. */
  beat: () => Cursor | null;
  /** Tell the member something, above the score. */
  tell: (notice: string) => void;
  /** Those of a page that outlive this view of the score; without them, the dialog's own. */
  lyricsKept?: LyricsKept;
}

/** Where the first syllable goes, counted from 1: `staff` null in a part of one, `voice` null for the first. */
export interface LyricsStart {
  part: string;
  bar: number;
  staff: number | null;
  voice: number | null;
}

/** What the dialog of lyrics is opened with: over how many notes, and from which on. */
export interface LyricsPlacing {
  notes: number;
  /** Null when there is no note. */
  start: LyricsStart | null;
  /** The words were to go on notes gone meanwhile, by another member: none was written. */
  gone?: true;
}

export function useWordDialogs({ session, score, beat, tell, lyricsKept = noLyricsKept() }: WordDialogsOptions) {
  /** The chord edited, and its beat; null while its dialog is closed. */
  const chordEditing = shallowRef<(ChordEditing & { cursor: Cursor }) | null>(null);
  /** Where the lyrics go; null while their dialog is closed. */
  const lyricsPlacing = shallowRef<(LyricsPlacing & Pick<LyricsPlace, "from">) | null>(null);
  const { words: lyricsDraft, verse: lyricsVerse } = lyricsKept;

  function openChord(): void {
    const cursor = beat();
    const part = score.value?.parts.find(({ id }) => id === cursor?.partId);
    const chord = cursor && session()?.chordAt(cursor);
    if (cursor === null || chord === null || part === undefined || !takesWords(part.kind)) tell(strings.score.nothingThere.chord);
    else chordEditing.value = { cursor, chord, tuning: chordTuning(part) };
  }

  /** The chord as the dialog has it, or null to take it away. */
  function setChord(chord: ChordSymbolJSON | null): void {
    const editing = chordEditing.value;
    chordEditing.value = null;
    // Refused only where the beat went meanwhile, by another member.
    if (editing !== null && session()?.setChord(editing.cursor, chord) === false) tell(strings.score.chordGone);
  }

  /** Over the selection, else from the beat worked on; the verse of the words kept, else of the lyric selected, else the first. */
  function openLyrics(): void {
    const on = session();
    const place = on?.lyricsPlace() ?? null;
    if (place === null) {
      tell(strings.score.nothingThere.lyrics);
      return;
    }
    if (lyricsDraft.value.trim() === "") lyricsVerse.value = LYRIC_FIELDS.find((field) => field === on?.mark?.kind) ?? "lyric";
    lyricsPlacing.value = { ...place, start: place.start && startOf(place.start) };
  }

  function startOf({ partId, barId, voice }: Cursor): LyricsStart | null {
    const part = score.value?.parts.find(({ id }) => id === partId);
    const bar = score.value?.bars.findIndex(({ id }) => id === barId) ?? -1;
    if (part === undefined || bar < 0) return null;
    const [staffIndex, voiceIndex] = staffAndVoiceOf(voice);
    return { part: part.name, bar: bar + 1, staff: part.staves.length > 1 ? staffIndex + 1 : null, voice: voiceIndex > 0 ? voiceIndex + 1 : null };
  }

  /**
   * Put under the notes, the words are done with, but where some found none: another member may have
   * taken their notes away since the dialog counted them. With all of those gone it stays, and says so.
   */
  function spreadLyrics({ text, field }: { text: string; field: LyricField }): void {
    const placing = lyricsPlacing.value;
    const spread = placing && session()?.spreadLyrics(placing.from, text, field);
    if (placing && spread?.written === 0) {
      lyricsPlacing.value = { from: placing.from, notes: 0, start: null, gone: true };
      return;
    }
    lyricsPlacing.value = null;
    if (!spread) return;
    if (spread.left > 0) tell(strings.score.lyricsLeftKept(spread.left));
    else lyricsDraft.value = "";
  }

  /** The dialogs go, nothing saved: closed by the member, or the score is set aside. */
  function close(): void {
    chordEditing.value = null;
    lyricsPlacing.value = null;
  }

  return { chordEditing, lyricsPlacing, lyricsDraft, lyricsVerse, openChord, setChord, openLyrics, spreadLyrics, close };
}
