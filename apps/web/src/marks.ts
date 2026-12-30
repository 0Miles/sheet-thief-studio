// The marks the palette and the properties panel put on the notes and beats selected
// (docs/spec/views.md, 3.2): what each is called and drawn with, whether what is
// selected has it, and what a press does. A press sets a value at once, where a key goes through
// them; the one that is there already is taken away.
import type { EditorAction } from "@studio/score-editor";
import {
  type Articulation,
  ARTICULATIONS,
  BEND_SEMITONES,
  BEND_TYPES,
  DYNAMICS,
  GRACE_TYPES,
  HAIRPINS,
  HARMONICS,
  NOTE_VALUES,
  noteFieldFits,
  type NoteJSON,
  type OnOffTechnique,
  SLIDE_INS,
  SLIDE_OUTS,
  takesWords,
} from "@studio/score-model";

import type { MusicIconName } from "./musicIcons";
import { type Common, MIXED, type SelectedNow } from "./selected";

export interface Mark {
  id: string;
  /** What names it, and its key. */
  action: EditorAction;
  /** What a press does now: the action, or to take away the value that is there. */
  press: EditorAction;
  icon: MusicIconName;
  /** Whether what is selected has it; of values that exclude each other none is pressed where they differ. Undefined for what only does something. */
  pressed: boolean | "mixed" | undefined;
  /** Nothing is selected it could be on. */
  off: boolean;
}

/** The techniques of a string instrument that are on or off, but the articulations. */
const TECHNIQUES = ["legato", "vibrato", "letRing", "palmMute", "dead", "ghost", "tap"] as const satisfies readonly OnOffTechnique[];

const onOff = (value: Common<true>): boolean | "mixed" => (value === MIXED ? "mixed" : value === true);

/** A mark that stays on or off, by one action. */
function toggle(id: MusicIconName, action: EditorAction, pressed: boolean | "mixed", off: boolean): Mark {
  return { id, action, press: action, icon: id, pressed, off };
}

/** What opens a box, or changes what is there: nothing that stays on. */
const doing = (id: MusicIconName, action: EditorAction, off: boolean): Mark => ({ id, action, press: action, icon: id, pressed: undefined, off });

/** One of several values that exclude each other: pressed, it is taken away by `clear`. */
function choice(id: MusicIconName, action: EditorAction, clear: EditorAction, pressed: boolean, off: boolean): Mark {
  return { id, action, press: pressed ? clear : action, icon: id, pressed, off };
}

/** Whether a field fits the notes selected: every field does while several kinds of parts, or none, are. */
const fits = (field: keyof NoteJSON, { kind }: SelectedNow): boolean => kind === null || noteFieldFits(field, kind);

/** Whether the parts selected are offered chord symbols and lyrics: they are while several kinds, or none, are. */
const worded = ({ kind }: SelectedNow): boolean => kind === null || takesWords(kind);

/** The groups of marks, in the order each is offered in; a mark the kind of part selected cannot have is left out. */
const GROUPS = {
  // In input mode the next note's, which is what a press changes.
  values({ next, beats }) {
    const length = next ?? beats;
    return [...NOTE_VALUES].reverse().map((value) => toggle(`note-${value}`, { effect: "duration", value }, length?.value === value, length === null));
  },
  dots({ next, beats }) {
    const length = next ?? beats;
    return [toggle("dot", { effect: "dots", dots: 1 }, length?.dots === 1, length === null), toggle("doubleDot", { effect: "dots", dots: 2 }, length?.dots === 2, length === null)];
  },
  dynamics: ({ beats }) =>
    DYNAMICS.map((dynamic) => choice(`dynamic-${dynamic}`, { effect: "dynamic", dynamic }, { effect: "dynamic", dynamic: null }, beats?.fields.dynamic === dynamic, beats === null)),
  ties: ({ tied, notes }) => [toggle("tie", { effect: "tie" }, tied, notes === null)],
  articulations: (selected) =>
    ARTICULATIONS.filter((articulation) => fits(articulation, selected)).map((articulation: Articulation) =>
      toggle(articulation, { effect: "articulation", articulation }, onOff(selected.notes?.fields[articulation]), selected.notes === null),
    ),
  fermata: ({ beats }) => [toggle("fermata", { effect: "fermata" }, onOff(beats?.fields.fermata), beats === null)],
  lines: ({ beats }) => [
    // A slur starts from a note.
    toggle("slur", { effect: "slur" }, onOff(beats?.fields.slur), beats === null || (beats.rest && beats.fields.slur === undefined)),
    ...HAIRPINS.map((hairpin) => toggle(hairpin, { effect: "hairpin", hairpin }, beats?.fields.hairpin === hairpin, beats === null)),
  ],
  graces: ({ beats }) => GRACE_TYPES.map((grace) => toggle(grace, { effect: "grace", grace }, beats?.fields.grace === grace, beats === null || beats.rest)),
  /** The chord symbol of a beat, in a box at its place; its diagram has the page's dialog. */
  chord: (selected) => (worded(selected) ? [doing("chord", { effect: "chord" }, selected.beats === null)] : []),
  /** What is done to the chord symbols there are. */
  chords(selected) {
    if (!worded(selected)) return [];
    const fields = selected.beats?.fields;
    const none = fields?.chord === undefined;
    return [
      toggle("chordDiagrams", { effect: "chordDiagrams" }, onOff(fields?.diagrams), none),
      doing("chordUp", { effect: "moveChords", by: 1 }, none),
      doing("chordDown", { effect: "moveChords", by: -1 }, none),
    ];
  },
  /** The other words of a beat, each in a box at its place. */
  texts: (selected) => [doing("text", { effect: "text" }, selected.beats === null), ...(worded(selected) ? [doing("lyrics", { effect: "lyrics" }, selected.beats === null)] : [])],
  techniques: (selected) =>
    TECHNIQUES.filter((technique) => fits(technique, selected)).map((technique) =>
      // A dead note needs no fret: it is put on an empty string too.
      toggle(technique, { effect: technique }, onOff(selected.notes?.fields[technique]), selected.notes === null && !(technique === "dead" && selected.kind === "fretted" && selected.beats !== null)),
    ),
  slideOuts: (selected) =>
    fits("slideOut", selected)
      ? SLIDE_OUTS.map((slide) => choice(`slideOut-${slide}`, { effect: "setSlideOut", slide }, { effect: "setSlideOut", slide: null }, selected.notes?.fields.slideOut === slide, selected.notes === null))
      : [],
  slideIns: (selected) =>
    fits("slideIn", selected)
      ? SLIDE_INS.map((slide) => choice(`slideIn-${slide}`, { effect: "setSlideIn", slide }, { effect: "setSlideIn", slide: null }, selected.notes?.fields.slideIn === slide, selected.notes === null))
      : [],
  bends(selected) {
    if (!fits("bend", selected)) return [];
    const now = selected.notes?.fields.bend;
    // Another shape goes as far as the bend there does.
    const { type: shape, semitones } = now === undefined || now === MIXED ? { type: undefined, semitones: BEND_SEMITONES.initial } : now;
    return BEND_TYPES.map((type) => choice(`bend-${type}`, { effect: "setBend", bend: { type, semitones } }, { effect: "setBend", bend: null }, shape === type, selected.notes === null));
  },
  harmonics: (selected) =>
    fits("harmonic", selected)
      ? HARMONICS.map((harmonic) =>
          choice(`harmonic-${harmonic}`, { effect: "setHarmonic", harmonic }, { effect: "setHarmonic", harmonic: null }, selected.notes?.fields.harmonic === harmonic, selected.notes === null),
        )
      : [],
  /** How the hand strikes the strings: of a whole beat. */
  strokes({ kind, beats }) {
    if (kind !== null && kind !== "fretted") return [];
    return [
      ...(["down", "up"] as const).map((stroke) => choice(`stroke-${stroke}`, { effect: "setStroke", stroke }, { effect: "setStroke", stroke: null }, beats?.fields.stroke === stroke, beats === null)),
      ...(["slap", "pop"] as const).map((slapPop) => choice(slapPop, { effect: "setSlapPop", slapPop }, { effect: "setSlapPop", slapPop: null }, beats?.fields[slapPop] === true, beats === null)),
    ];
  },
} satisfies Record<string, (selected: SelectedNow) => Mark[]>;

export type MarkGroup = keyof typeof GROUPS;

/** The marks of a group for what is selected. */
export function marksOf(group: MarkGroup, selected: SelectedNow): Mark[] {
  return GROUPS[group](selected);
}
