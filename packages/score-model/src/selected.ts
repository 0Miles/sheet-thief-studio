// What a selection holds, voice by voice, as the commands go through it. The model's own.
import type * as Y from "yjs";

import type { Selection } from "./cursor";
import { positionOf } from "./positions";
import type { VoiceAddress } from "./schema";
import { voiceKey } from "./schema";
import { selectionRange } from "./selection";
import type { Drawn, Placed, Slot, TimedBar } from "./voices";

/** What a selection has of a voice in one bar. */
export interface SelectedBar {
  bar: TimedBar;
  /** Whether it has all of the bar. */
  whole: boolean;
  /** What is drawn from its start on, in order, but what only goes on into it; nothing in an empty second voice. */
  slots: Slot[];
}

/** A voice of a selection, through its bars in order. */
export interface SelectedVoice extends Omit<VoiceAddress, "barId"> {
  bars: SelectedBar[];
}

/** Every voice of the staves of a selection, in score order; none when what it starts or ends on is gone. */
export function selectedVoices(doc: Y.Doc, drawn: Drawn, selection: Selection): SelectedVoice[] {
  const range = selectionRange(doc, selection);
  if (range === null) return [];
  const { staves, barIds, from, to } = range;
  const start = positionOf(from.at) ?? 0;
  const end = positionOf(to.at) ?? 0;
  return staves.flatMap(({ partId, staff }) =>
    [0, 1].map((voiceIndex): SelectedVoice => {
      const voice = voiceKey(staff, voiceIndex);
      const bars = barIds.flatMap((barId, index): SelectedBar[] => {
        const bar = drawn.bar({ partId, barId, voice });
        if (bar === undefined) return [];
        const first = index === 0 ? start : 0;
        // Up to the end of the bar is all of it, beats past its end too.
        const last = index < barIds.length - 1 || end >= bar.room ? Infinity : end;
        return [{ bar, whole: first === 0 && last === Infinity, slots: drawn.slots(bar).filter((slot) => slot.drawn && slot.at >= first && slot.at < last) }];
      });
      return { partId, voice, bars };
    }),
  );
}

/** What is drawn of a voice of a selection, through its bars. */
export function placedIn({ bars }: SelectedVoice): Placed[] {
  return bars.flatMap(({ bar, slots }) => slots.map((slot) => ({ bar, slot })));
}
