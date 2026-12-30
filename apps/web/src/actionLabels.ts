// What an action of the editor is called: the label of its button in the note toolbar, the palette,
// the properties panel and the drum pads, and with its key the button's tooltip. The words are in
// strings.ts; the key is the page's to name (`keyNameOf` of @studio/score-editor). And what a mark
// drawn on the page is called, which is the name of what puts it there.
import type { EditorAction } from "@studio/score-editor";
import { DEFAULT_TEMPO, type Mark, type NoteJSON, type ScoreJSON, staffAndVoiceOf } from "@studio/score-model";

import { strings } from "./strings";

const text = strings.actions;

/** The name of an action, such as 「四分音符」 or 「搥弦、勾弦」. */
export function actionName(action: EditorAction): string {
  switch (action.effect) {
    case "duration":
      return text.values[action.value];
    case "dots":
      return text.dots[action.dots];
    case "tuplet":
      return text.tuplet(action.actual);
    case "voice":
      return text.voice(action.voice + 1);
    case "fretDigit":
      return text.fretDigit(action.digit);
    case "fret":
      return text.fret(action.fret);
    case "pitch":
      return action.chord ? text.pitchToChord(action.letter) : text.pitch(action.letter);
    case "drum":
      return action.chord ? text.drumToBeat(text.drums[action.piece]) : text.drums[action.piece];
    case "interval":
      return text.interval(action.interval);
    case "accidental":
      return text.accidentals[action.accidental];
    case "articulation":
      return text.articulations[action.articulation];
    case "dynamic":
      return action.dynamic === null ? text.clear.dynamic : text.dynamic(action.dynamic);
    case "hairpin":
      return text.hairpins[action.hairpin];
    case "grace":
      return text.graces[action.grace];
    case "moveChords":
      return action.by === 1 ? text.chordsUp : text.chordsDown;
    case "setSlideOut":
      return action.slide === null ? text.clear.setSlideOut : text.slideOuts[action.slide];
    case "setSlideIn":
      return action.slide === null ? text.clear.setSlideIn : text.slideIns[action.slide];
    case "setHarmonic":
      return action.harmonic === null ? text.clear.setHarmonic : text.harmonics[action.harmonic];
    case "setBend":
      return action.bend === null ? text.clear.setBend : text.bends[action.bend.type];
    case "setStroke":
      return action.stroke === null ? text.clear.setStroke : text.strokes[action.stroke];
    case "setSlapPop":
      return action.slapPop === null ? text.clear.setSlapPop : text.slapPops[action.slapPop];
    default:
      return text.plain[action.effect];
  }
}

/** The name of a mark of a score, with its value, such as 「力度 f」 or 「拍號 3/4」. */
export function markName(score: ScoreJSON, { kind, partId, barId, voice, at, key }: Mark): string {
  const { palette, properties } = strings;
  const { bars, parts } = strings.score;
  const bar = score.bars.find(({ id }) => id === barId);
  const part = score.parts.find(({ id }) => id === partId);
  const beat = part?.content[barId]?.[voice]?.find((each) => each.at === at);
  const notes = key === undefined ? Object.values(beat?.notes ?? {}) : [beat?.notes[key]];
  /** Of the notes it is on, what the first has. */
  const ofNote = <F extends keyof NoteJSON>(field: F) => notes.find((note) => note?.[field] !== undefined)?.[field];
  /** By its value; by its kind alone, should the score have none. */
  const by = <T>(value: T | undefined, name: (value: T) => string, otherwise: string) => (value === undefined ? otherwise : name(value));
  switch (kind) {
    case "clef":
      return by(part?.staves[staffAndVoiceOf(voice)[0]]?.clef, (clef) => (clef === "tab" || clef === "neutral" ? palette.sections.clefs : parts.clefs[clef]), palette.sections.clefs);
    case "section":
      return by(bar?.section, text.section, bars.section);
    case "tempo":
      return text.tempo(bar?.tempo ?? DEFAULT_TEMPO);
    case "keySig":
      return by(bar?.keySig, bars.keyName, bars.keySig);
    case "timeSig":
      return by(bar?.timeSig, palette.timeSig, bars.timeSig);
    case "repeatStart":
      return text.repeatStart;
    case "repeatEnd":
      return by(bar?.repeatEnd, palette.repeat, bars.repeat);
    case "voltas":
      return by(bar?.voltas, palette.volta, palette.sections.repeats);
    case "tuplet":
      return by(beat?.tuplet, ({ actual }) => text.tuplet(actual), properties.tuplet);
    case "dynamic":
      return by(beat?.dynamic, text.dynamic, properties.dynamics);
    case "hairpin":
      return by(beat?.hairpin, (hairpin) => text.hairpins[hairpin], properties.lines);
    case "grace":
      return by(beat?.grace, ({ type }) => text.graces[type], properties.graces);
    case "stroke":
      return by(beat?.stroke, (stroke) => text.strokes[stroke], text.plain.stroke);
    case "slideOut":
      return by(ofNote(kind), (slide) => text.slideOuts[slide], text.plain.slideOut);
    case "slideIn":
      return by(ofNote(kind), (slide) => text.slideIns[slide], text.plain.slideIn);
    case "bend":
      return by(ofNote(kind), ({ type }) => text.bends[type], text.plain.bend);
    case "harmonic":
      return by(ofNote(kind), (harmonic) => text.harmonics[harmonic], text.plain.harmonic);
    case "chord":
      return by(beat?.chord, ({ name }) => text.chord(name), text.plain.chord);
    case "lyric":
    case "lyric2":
    case "lyric3":
    case "lyric4":
      return strings.score.lyrics(kind);
    case "slap":
    case "pop":
      return text.slapPops[kind];
    case "tenuto":
    case "marcato":
      return text.articulations[kind];
    default:
      return text.plain[kind];
  }
}

/** The tooltip of an action's button: its name and, where it has one, its key, such as 「附點（.）」. */
export function actionTitle(action: EditorAction, key: string | null): string {
  return text.withKey(actionName(action), key);
}
