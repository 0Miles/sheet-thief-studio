// What two projections are compared by: what alphaTab draws and what it plays.
import * as alphaTab from "@coderline/alphatab";

import type { Projection } from "../src/projection";

/** Where a note of the model is, or null for none. */
const where = (note: alphaTab.model.Note | null) => note && [note.beat.voice.bar.index, note.beat.voice.index, note.beat.index, note.string, note.isPercussion ? note.percussionArticulation : note.realValue];

/** Everything of a projection that is drawn or played, in a form that can be compared. */
export function everythingIn({ score, times, barIds, partIds }: Projection) {
  return {
    barIds,
    partIds,
    times: [...times.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
    bars: score.masterBars.map((bar) => [bar.start, bar.calculateDuration()]),
    beats: score.tracks.flatMap((track) =>
      track.staves.flatMap((staff) =>
        staff.bars.flatMap((bar) =>
          bar.voices.flatMap((voice) =>
            voice.beats.map((beat) => ({
              at: [track.index, staff.index, bar.index, voice.index, beat.index],
              around: [beat.previousBeat, beat.nextBeat].map((other) => other && [other.voice.bar.index, other.index, other.isRest]),
              length: [beat.duration, beat.dots, beat.tupletNumerator, beat.tupletDenominator, beat.overrideDisplayDuration],
              // The brackets: which beats one is over.
              tuplet: beat.tupletGroup && [beat.tupletGroup.isFull, ...beat.tupletGroup.beats.map((other) => other.index)],
              kind: [beat.isRest, beat.isEmpty, beat.graceType],
              // Of a rest too, which the drawing goes on over.
              among: [beat.isLetRing, beat.isPalmMute],
              time: [beat.displayStart, beat.displayDuration, beat.playbackStart, beat.playbackDuration],
              marks: [beat.crescendo, beat.isLegatoOrigin, beat.fermata !== null, beat.dynamics, !beat.isRest && beat.showDynamics === true, beat.text, beat.lyrics, beat.chord && [beat.chord.name, beat.chord.showDiagram, beat.chord.firstFret, beat.chord.strings, beat.chord.barreFrets]],
              notes: beat.notes.map((note) => ({
                is: [note.string, note.fret, note.realValue, note.accentuated],
                links: [note.isHammerPullOrigin, note.slideOutType, note.isTieDestination],
                to: [note.tieOrigin, note.tieDestination, note.hammerPullOrigin, note.hammerPullDestination, note.slideOrigin, note.slideTarget].map(where),
              })),
            })),
          ),
        ),
      ),
    ),
  };
}

/** Every note and pitch bend alphaTab plays for a projection, with its tick. */
export function soundOf({ score }: Projection): string[] {
  const file = new alphaTab.midi.MidiFile();
  new alphaTab.midi.MidiFileGenerator(score, new alphaTab.Settings(), new alphaTab.midi.AlphaSynthMidiFileHandler(file)).generate();
  return file.events.map((event) => {
    if (event instanceof alphaTab.midi.NoteOnEvent) return `on ${event.track} ${event.tick} ${event.noteKey} ${event.noteVelocity}`;
    if (event instanceof alphaTab.midi.NoteOffEvent) return `off ${event.track} ${event.tick} ${event.noteKey}`;
    if (event instanceof alphaTab.midi.NoteBendEvent) return `bend ${event.track} ${event.tick} ${event.noteKey} ${event.value}`;
    return `${event.type} ${event.track} ${event.tick}`;
  });
}
