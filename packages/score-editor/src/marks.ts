// Marks set to one value at once, as the palette and the properties panel do, where a key goes
// through the values (`slideOutCycle` and the like, of the model). Each is applied by the model's
// own commands, at the cursor or over a selection.
import type { BeatChange, BeatJSON, NoteJSON, NoteToggle } from "@studio/score-model";

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** This value of a field on the notes there are, or the field taken away (null); it makes no note. */
export function noteSetter<F extends keyof NoteJSON>(field: F, value: NonNullable<NoteJSON[F]> | null): NoteToggle<void> {
  return {
    field,
    decide: () => undefined,
    turn(stored) {
      if (stored === undefined || sameValue(stored[field], value ?? undefined)) return stored ?? null;
      const note = { ...stored };
      if (value === null) delete note[field];
      else note[field] = value;
      return note;
    },
  };
}

/** This stroke on every beat, or none (null). */
export function strokeSetter(stroke: NonNullable<BeatJSON["stroke"]> | null): BeatChange<void> {
  return {
    field: "stroke",
    decide: () => undefined,
    turn: ({ markings }) => ((markings.stroke ?? null) === stroke ? null : { set: { stroke } }),
  };
}

/** Every beat slapped, popped, or neither (null): never both (docs/spec/schema.md, section 6). */
export function slapPopSetter(slapPop: "slap" | "pop" | null): BeatChange<void> {
  return {
    field: "slap",
    decide: () => undefined,
    turn: ({ markings: { slap, pop } }) =>
      (slap === true) === (slapPop === "slap") && (pop === true) === (slapPop === "pop") ? null : { set: { slap: slapPop === "slap" || null, pop: slapPop === "pop" || null } },
  };
}
