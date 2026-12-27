// A score with a part of each kind and an editor session on it, as a page makes them, for the tests
// of what the score's page and the phrase editor share.
import { createEditorSession, type EditorSession, type Key } from "@studio/score-editor";
import { type Cursor, docToJson, jsonToDoc, observeScore, type ScoreJSON } from "@studio/score-model";
import { shallowRef } from "vue";

const bar = (id: string, more: object = {}) => ({ id, timeSig: { numerator: 4, denominator: 4 }, ...more });
const quarter = (at: string, notes: object) => ({ at, value: 4, dots: 0, notes });

/** A pickup bar with one beat in the guitar, an empty bar, and one with a note of the guitar. */
const SCORE = {
  schemaVersion: 2,
  title: "",
  bars: [bar("b1", { anacrusis: true }), bar("b2"), bar("b3")],
  parts: [
    { id: "gtr", name: "吉他", kind: "fretted", tuning: [64, 59, 55, 50, 45, 40], capo: 0, program: 25, staves: [{ clef: "tab" }], content: { b1: { "0:0": [quarter("0", { s1: { fret: 3 } })] }, b3: { "0:0": [quarter("0", { s2: { fret: 5 } })] } } },
    { id: "pno", name: "鋼琴", kind: "pitched", tuning: [], capo: 0, program: 0, staves: [{ clef: "treble" }, { clef: "bass" }], content: {} },
    { id: "drm", name: "鼓", kind: "percussion", tuning: [], capo: 0, program: 0, staves: [{ clef: "neutral" }], content: {} },
  ],
};

export const at = (partId: string, barId: string, place = "0", line = 1, voice = "0:0"): Cursor => ({ partId, barId, voice, at: place, line });

export function editing(cursor: Cursor | null, { readOnly = false } = {}) {
  const doc = jsonToDoc(SCORE);
  const score = shallowRef<ScoreJSON | null>(docToJson(doc));
  observeScore(doc, () => (score.value = docToJson(doc)));
  const session: EditorSession = createEditorSession(doc, { platform: "other", cursor, readOnly });
  /** The beats of a voice, as their places and notes. */
  const beats = ({ partId, barId, voice }: Cursor) => score.value!.parts.find(({ id }) => id === partId)?.content[barId]?.[voice]?.map(({ at: place, notes }) => [place, notes]) ?? [];
  return { doc, score, session, beats };
}

export const key = (code: string, held: Partial<Key> = {}): Key => ({ code, ...held });
