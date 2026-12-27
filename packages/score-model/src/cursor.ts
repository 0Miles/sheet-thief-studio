// Where a member is in a score, and what they have selected: both plain data, which goes to the
// others as it is (docs/spec/views.md, section 8).

/**
 * Where a member stands (docs/adr/0007): a place in a voice of a bar, and a line there. Nothing
 * in it names a beat: a place is a position, so it is still there whatever becomes of its beat.
 */
export interface Cursor {
  partId: string;
  barId: string;
  /** "staff:voice". */
  voice: string;
  /** The key of a position in the bar (`positionKey`). */
  at: string;
  /** Fretted parts: the string (1 is the highest). Other kinds: the staff position. */
  line: number;
}

/**
 * A stretch of time over a run of staves, every voice of them, as in MuseScore. The anchor is where
 * it started, the focus follows the cursor. "beats" goes from the start of the earlier end up to
 * the end of the beat drawn at the later one; "bars" is whole bars. Its fields are plain values side by
 * side, compared one by one.
 */
export type Selection = (
  | {
      kind: "beats";
      anchorPartId: string;
      anchorVoice: string;
      anchorBarId: string;
      anchorAt: string;
      focusPartId: string;
      focusVoice: string;
      focusBarId: string;
      focusAt: string;
    }
  | { kind: "bars"; anchorPartId: string; anchorVoice: string; anchorBarId: string; focusPartId: string; focusVoice: string; focusBarId: string }
) & {
  /**
   * The parts the member who selected does not have on their page (docs/spec/views.md, section 6):
   * one that lies between the ends is not selected. Left out for none. Not told to the others.
   */
  hidden?: readonly string[];
};
