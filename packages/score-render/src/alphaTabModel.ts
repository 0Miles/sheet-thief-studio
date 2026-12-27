// alphaTab's model, with two things told from the score where alphaTab guesses them: which beats of a
// tuplet are together (docs/adr/0007), and which note a tied drum note goes on from. Both are worked
// out as alphaTab finishes a score, which its worker does again with the copy it is sent
// (alphaTab.worker.ts): said of a finished score, they would be lost there.
import { model } from "@coderline/alphatab/core";

type AtBeat = InstanceType<typeof model.Beat>;
type AtNote = InstanceType<typeof model.Note>;

/** Mark a beat as the last of its tuplet. No beam goes on past one, so this draws nothing; Guitar Pro 7 files keep it. */
export function endTuplet(beat: AtBeat): void {
  beat.beamingMode = model.BeatBeamingMode.ForceSplitToNext;
}

/** Whether no beam goes on from a beat to the next one, as from the last of a tuplet (`endTuplet`). */
export function endsBeam(beat: AtBeat): boolean {
  return beat.beamingMode === model.BeatBeamingMode.ForceSplitToNext;
}

/** Take a beat into a tuplet, unless it is of another: alphaTab ends one after as many equal beats as it is of, or when it lasts as long as a plain note. */
model.TupletGroup.prototype.check = function (beat) {
  const last = this.beats.at(-1);
  if (last !== undefined) {
    if (beat.graceType !== model.GraceType.None) return true;
    if (beat.voice !== this.voice || endsBeam(last) || beat.tupletNumerator !== last.tupletNumerator || beat.tupletDenominator !== last.tupletDenominator) return false;
  }
  this.beats.push(beat);
  this.totalDuration += beat.displayDuration;
  // One bracket over all of it, not a number on each beat.
  this.isFull = true;
  return true;
};

/** How many bars back alphaTab looks for the note a tie comes from. */
const BARS_BACK = 3;

/** The last note before a drum note of the same piece. */
function strikeBefore(note: AtNote): AtNote | null {
  for (let beat = note.beat.previousBeat; beat !== null && beat.voice.bar.index >= note.beat.voice.bar.index - BARS_BACK; beat = beat.previousBeat) {
    const strike = beat.notes.find((each) => each.percussionArticulation === note.percussionArticulation);
    if (strike) return strike;
  }
  return null;
}

const { findTieOrigin } = model.Note;
/** alphaTab ties a drum note to the one at its index in the beat before, whatever piece that is. */
model.Note.findTieOrigin = (note) => (note.isPercussion ? strikeBefore(note) : findTieOrigin(note));
