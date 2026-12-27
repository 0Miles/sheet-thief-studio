// What an action of the editor is called: the label of its button in the note toolbar, the palette,
// the properties panel and the drum pads, and with its key the button's tooltip. The words are in
// strings.ts; the key is the page's to name (`keyNameOf` of @studio/score-editor).
import type { EditorAction } from "@studio/score-editor";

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

/** The tooltip of an action's button: its name and, where it has one, its key, such as 「附點（.）」. */
export function actionTitle(action: EditorAction, key: string | null): string {
  return text.withKey(actionName(action), key);
}
