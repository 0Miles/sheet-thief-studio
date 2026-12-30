// The keymap as data (docs/spec/keymap.md):
// which key does what, on which kind of part, and the keys each platform keeps for itself. A
// change of the keymap is a change of the rows here; the platform layer's tests then check them on
// both platforms (keymap.md, 1.3).
import { type DrumPieceName, NOTE_LETTERS, type NoteValue, type OnOffTechnique, type PartKind } from "@studio/score-model";

import type { EditorAction } from "./actions";
import type { Chord, KeyPlatform } from "./keys";

/**
 * What a key the browser handles does: it fires its `copy`, `cut` or `paste` event, where the
 * clipboard's work is done (keymap.md, 1.1; docs/spec/phrases.md).
 */
export type NativeEffect = "copy" | "cut" | "paste";

/**
 * What a key the page handles does, outside the score: playing (docs/spec/playback.md, section 4),
 * going to the next flag, which the page computes from the score it draws (docs/spec/flags.md,
 * section 4), and opening or closing its panels; the drum pads on a drum part only.
 */
export type PageEffect = "playPause" | "nextFlag" | "partsPanel" | "properties" | "palette" | "mixer" | "phraseSidebar" | "drumPads";

/**
 * What a key does in a text box of the score (keymap.md, section 6): the text of a beat, typed
 * there, is saved, or the box is left without saving it.
 */
export type TextEntryEffect = "saveEntry" | "cancelEntry";

/**
 * What a key does in the box of lyrics mode (keymap.md, 6.2), besides Enter and Esc of every text
 * box: the syllable typed is saved and the box goes on to the next sung beat, as it is (Space) or
 * with a `-` at its end (the word goes on), or to the verse below or above on the same beat (↓, ↑);
 * in an empty box Delete takes the beat's lyric away.
 */
export type LyricEntryEffect = "nextSyllable" | "joinSyllable" | "removeSyllable" | "nextVerse" | "previousVerse";

/**
 * What a key does in the box of chord symbols (keymap.md, 6.3), besides Enter and Esc of every text
 * box: the name typed is saved and the box goes to the next or the previous beat.
 */
export type ChordEntryEffect = "nextChord" | "previousChord";

/**
 * Where a key works: on the score whatever the kind of the part, on parts of one kind only, in
 * a text box of the score (`textEntryEffectOf`), or in the box of lyrics mode or of chord symbols,
 * which have a text box's keys too (`lyricEntryEffectOf`, `chordEntryEffectOf`). No key of the
 * score works in any of these boxes.
 */
export type KeyContext = "score" | PartKind | EntryContext;

/** The contexts of the boxes typed in over the score. */
export type EntryContext = "textEntry" | "lyricEntry" | "chordEntry";

interface BindingKeys {
  /** The keys, on every platform unless `mac` says otherwise; the first is the one shown (`formatChord`). */
  keys: readonly Chord[];
  /**
   * The keys on a Mac, where they are not those of `keys`: a Mac has no `Insert` key, some keys
   * of Windows are the browser's on a Mac (keymap.md, 1.3), and a Mac's delete key is Backspace.
   */
  mac?: readonly Chord[];
  /**
   * The keys as the specification writes them for each platform, for the tests: modifiers by the
   * name on the keyboard (`Ctrl`, `Alt`, `Shift`, `Win`; on a Mac `Ctrl`, `Option`, `Shift`, `Cmd`)
   * and the key by its `code`, as in `"Cmd+Shift+KeyZ"`.
   */
  keymap: Record<KeyPlatform, readonly string[]>;
  /**
   * A browser or a system does something of its own on this key, and whether a page can keep it from
   * that has not been tried (「待實測」 in the tables). What is on such a key can be done without it:
   * by a button, or by a row with a key that is sure, which comes first; an interval note by note
   * (docs/spec/keymap.md, 1.2).
   */
  untried?: true;
}

/** What each kind of row has not: a row says one thing a key does. */
interface NoOther {
  action?: undefined;
  native?: undefined;
  page?: undefined;
  entry?: undefined;
}

/** Where a key of the score works: every binding but a box's. */
interface ScoreKeys extends BindingKeys {
  context: Exclude<KeyContext, EntryContext>;
}

/** A key the session handles (`EditorSession.press`): the shell then calls `preventDefault`. */
export interface SessionBinding extends ScoreKeys, Omit<NoOther, "action"> {
  /** What it does: the same action a button gives to `EditorSession.run`. */
  action: EditorAction;
  /** Held down, the key's auto-repeat runs it again: moves, and what goes a step at a time (keymap.md, 1.1). */
  repeat?: true;
}

/** A key left to the browser: it is not `preventDefault`-ed, so that the browser fires its event. */
export interface NativeBinding extends ScoreKeys, Omit<NoOther, "native"> {
  native: NativeEffect;
}

/** A key the session leaves to the page, which does what it is for (`pageEffectOf`). */
export interface PageBinding extends ScoreKeys, Omit<NoOther, "page"> {
  page: PageEffect;
}

/** A key of a text box of the score: the box does what it is for (`textEntryEffectOf`). */
export interface TextEntryBinding extends BindingKeys, Omit<NoOther, "entry"> {
  entry: TextEntryEffect;
  context: "textEntry";
}

/** A key of the box of lyrics mode: the page hands it to `EditorSession.pressLyric`. */
export interface LyricEntryBinding extends BindingKeys, Omit<NoOther, "entry"> {
  entry: LyricEntryEffect;
  context: "lyricEntry";
}

/** A key of the box of chord symbols: the page hands it to `EditorSession.pressChord`. */
export interface ChordEntryBinding extends BindingKeys, Omit<NoOther, "entry"> {
  entry: ChordEntryEffect;
  context: "chordEntry";
}

export type KeyBinding = SessionBinding | NativeBinding | PageBinding | TextEntryBinding | LyricEntryBinding | ChordEntryBinding;

const DIGITS = [..."0123456789"];
const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** The keys of the browser's tabs and windows, with Ctrl or Cmd, and Shift or not. */
const TAB_KEYS = ["KeyT", "KeyW", "KeyN"].flatMap((code) => [code, `Shift+${code}`]);

/** The keys of the browser's zoom, with Ctrl or Cmd. */
const ZOOM_KEYS = ["Equal", "Shift+Equal", "NumpadAdd", "Minus", "NumpadSubtract", "Digit0", "Numpad0"];

/** The names of the modifiers in the specification, for the abstract ones of a chord. */
const NAMED: Record<KeyPlatform, Record<string, string>> = {
  other: { Mod: "Ctrl", Nav: "Ctrl", Alt: "Alt" },
  mac: { Mod: "Cmd", Nav: "Option", Alt: "Option" },
};

/** The same keys on both platforms. */
const both = (...keys: string[]): Record<KeyPlatform, readonly string[]> => ({ other: keys, mac: keys });

/** The keys with a modifier each platform has its own of: `held("Mod", "KeyZ")` is Ctrl+Z, and Cmd+Z on a Mac. */
const held = (modifiers: string, ...codes: string[]): Pick<BindingKeys, "keys" | "keymap"> => {
  const named = (platform: KeyPlatform) => modifiers.split("+").map((modifier) => NAMED[platform][modifier] ?? modifier).join("+");
  return {
    keys: codes.map((code) => `${modifiers}+${code}`),
    keymap: { other: codes.map((code) => `${named("other")}+${code}`), mac: codes.map((code) => `${named("mac")}+${code}`) },
  };
};

/** Keys written alike on both platforms: without a modifier, or with Shift only. */
const plainly = (...keys: string[]): Pick<BindingKeys, "keys" | "keymap"> => ({ keys, keymap: both(...keys) });

/** The note value of each digit from 1, the shortest first. */
const DIGIT_VALUES: readonly NoteValue[] = [64, 32, 16, 8, 4, 2, 1];

/** The drum pieces on the letters from A: the default of MuseScore's large drum kit. */
const LETTER_PIECES: readonly DrumPieceName[] = ["kick", "snare", "hiHatClosed", "hiHatOpen", "crash", "ride", "tomHigh", "tomFloor"];

/** The letter, with Shift, of each technique turned on and off on a note of a fretted part; staccato and accent have theirs on every part. */
const TECHNIQUE_KEYS: Record<Exclude<OnOffTechnique, "accent" | "staccato" | "legato">, string> = {
  dead: "KeyX",
  vibrato: "KeyY",
  letRing: "KeyL",
  palmMute: "KeyP",
  ghost: "KeyG",
  tap: "KeyK",
};

/** The digits that choose a duration, and 0 a rest, on a staff and on drums: on the row of digits or the numeric keypad. */
const lengthKeys = (context: "pitched" | "percussion"): SessionBinding[] => [
  ...DIGIT_VALUES.map((value, index): SessionBinding => ({ action: { effect: "duration", value }, context, ...plainly(`Digit${index + 1}`, `Numpad${index + 1}`) })),
  { action: { effect: "rest" }, context, ...plainly("Digit0", "Numpad0") },
];

/** ↑ and ↓: what they do is the kind of part's and the mode's, the pitch, the fret, the string or the line. */
const arrowKeys = (context: PartKind): SessionBinding[] => [
  { action: { effect: "up" }, context, repeat: true, ...plainly("ArrowUp") },
  { action: { effect: "down" }, context, repeat: true, ...plainly("ArrowDown") },
];

/** Chord symbols and lyrics, in boxes the page opens (`EditorSession.onEditChord`, `onEditLyric`): not on drums (`takesWords`). */
const wordKeys = (context: "pitched" | "fretted"): SessionBinding[] => [
  { action: { effect: "chord" }, context, ...plainly("KeyK") },
  // The browser's search box.
  { action: { effect: "chord" }, context, untried: true, ...held("Mod", "KeyK") },
  { action: { effect: "lyrics" }, context, ...plainly("Shift+Enter") },
  // The browser's address bar.
  { action: { effect: "lyrics" }, context, untried: true, ...held("Mod", "KeyL") },
];

export const KEY_BINDINGS: readonly KeyBinding[] = [
  // Section 3.1: the keys of every kind of part.
  { action: { effect: "input" }, context: "score", ...plainly("KeyN") },
  { action: { effect: "escape" }, context: "score", ...plainly("Escape") },
  { action: { effect: "dots", dots: 1 }, context: "score", ...plainly("Period", "NumpadDecimal") },
  { action: { effect: "shorter" }, context: "score", repeat: true, ...plainly("KeyQ") },
  { action: { effect: "longer" }, context: "score", repeat: true, ...plainly("KeyW") },
  { action: { effect: "shorterDotted" }, context: "score", repeat: true, ...plainly("Shift+KeyQ") },
  { action: { effect: "longerDotted" }, context: "score", repeat: true, ...plainly("Shift+KeyW") },
  { action: { effect: "tie" }, context: "score", ...plainly("KeyT") },
  { action: { effect: "repeat" }, context: "score", ...plainly("KeyR") },
  // The browser's tabs.
  ...[2, 3, 4, 5, 6, 7, 8, 9].map((actual): SessionBinding => ({ action: { effect: "tuplet", actual }, context: "score", untried: true, ...held("Mod", `Digit${actual}`) })),
  // AltGr of European keyboards, which Windows sends as Ctrl+Alt.
  { action: { effect: "voice", voice: 0 }, context: "score", untried: true, ...held("Mod+Alt", "Digit1") },
  { action: { effect: "voice", voice: 1 }, context: "score", untried: true, ...held("Mod+Alt", "Digit2") },
  { action: { effect: "nextBeat" }, context: "score", repeat: true, ...plainly("ArrowRight") },
  { action: { effect: "previousBeat" }, context: "score", repeat: true, ...plainly("ArrowLeft") },
  // Nav: Ctrl, and Option on a Mac, where macOS takes Ctrl with the arrows and Cmd+←/→ is back and forward.
  { action: { effect: "nextBar" }, context: "score", repeat: true, ...held("Nav", "ArrowRight") },
  { action: { effect: "previousBar" }, context: "score", repeat: true, ...held("Nav", "ArrowLeft") },
  { action: { effect: "scoreStart" }, context: "score", repeat: true, ...held("Mod", "Home") },
  { action: { effect: "scoreEnd" }, context: "score", repeat: true, ...held("Mod", "End") },
  // On a Mac's laptop keyboard, Fn+← and Fn+→ send Home and End.
  { action: { effect: "barStart" }, context: "score", repeat: true, ...plainly("Home") },
  { action: { effect: "barEnd" }, context: "score", repeat: true, ...plainly("End") },
  { action: { effect: "noteAbove" }, context: "score", repeat: true, ...held("Alt", "ArrowUp") },
  { action: { effect: "noteBelow" }, context: "score", repeat: true, ...held("Alt", "ArrowDown") },
  // MuseScore's Alt+→ and Alt+← go through the browser's history, and through the bars on a Mac.
  { action: { effect: "nextMark" }, context: "score", repeat: true, ...plainly("BracketRight") },
  { action: { effect: "previousMark" }, context: "score", repeat: true, ...plainly("BracketLeft") },
  { action: { effect: "selectNextBeat" }, context: "score", repeat: true, ...plainly("Shift+ArrowRight") },
  { action: { effect: "selectPreviousBeat" }, context: "score", repeat: true, ...plainly("Shift+ArrowLeft") },
  { action: { effect: "selectNextBar" }, context: "score", repeat: true, ...held("Nav+Shift", "ArrowRight") },
  { action: { effect: "selectPreviousBar" }, context: "score", repeat: true, ...held("Nav+Shift", "ArrowLeft") },
  { action: { effect: "selectStaffAbove" }, context: "score", repeat: true, ...plainly("Shift+ArrowUp") },
  { action: { effect: "selectStaffBelow" }, context: "score", repeat: true, ...plainly("Shift+ArrowDown") },
  // Home and End are the bar's here, so with Shift they are too.
  { action: { effect: "selectBarStart" }, context: "score", ...plainly("Shift+Home") },
  { action: { effect: "selectBarEnd" }, context: "score", ...plainly("Shift+End") },
  { action: { effect: "selectScoreStart" }, context: "score", ...held("Mod+Shift", "Home") },
  { action: { effect: "selectScoreEnd" }, context: "score", ...held("Mod+Shift", "End") },
  // Otherwise the browser selects the text of the page.
  { action: { effect: "selectAll" }, context: "score", ...held("Mod", "KeyA") },
  // The key marked delete on a Mac keyboard sends Backspace, and comes first there; Fn+delete sends Delete.
  { action: { effect: "delete" }, context: "score", keys: ["Delete", "Backspace"], mac: ["Backspace", "Delete"], keymap: { other: ["Delete", "Backspace"], mac: ["Backspace", "Delete"] } },
  {
    action: { effect: "deleteBars" },
    context: "score",
    keys: ["Mod+Delete", "Mod+Backspace"],
    mac: ["Mod+Backspace", "Mod+Delete"],
    keymap: { other: ["Ctrl+Delete", "Ctrl+Backspace"], mac: ["Cmd+Backspace", "Cmd+Delete"] },
  },
  // A Mac has no Insert key.
  { action: { effect: "insertBarBefore" }, context: "score", keys: ["Insert"], mac: ["Shift+KeyI"], keymap: { other: ["Insert"], mac: ["Shift+KeyI"] } },
  // Firefox's bookmarks.
  { action: { effect: "appendBar" }, context: "score", untried: true, ...held("Mod", "KeyB") },
  { action: { effect: "articulation", articulation: "staccato" }, context: "score", ...plainly("Shift+KeyS") },
  { action: { effect: "articulation", articulation: "accent" }, context: "score", ...plainly("Shift+KeyV") },
  { action: { effect: "articulation", articulation: "marcato" }, context: "score", ...plainly("Shift+KeyO") },
  { action: { effect: "slur" }, context: "score", ...plainly("KeyS") },
  // `<` and `>` on an American keyboard.
  { action: { effect: "hairpin", hairpin: "crescendo" }, context: "score", ...plainly("Shift+Comma") },
  { action: { effect: "hairpin", hairpin: "decrescendo" }, context: "score", ...plainly("Shift+Period") },
  { action: { effect: "grace", grace: "acciaccatura" }, context: "score", ...plainly("Slash") },
  // The browser's bookmark.
  { action: { effect: "nextDynamic" }, context: "score", untried: true, ...held("Mod", "KeyD") },
  // The text of a beat, in a box the page opens (`EditorSession.onEditText`).
  { action: { effect: "text" }, context: "score", ...plainly("Enter", "NumpadEnter") },
  { action: { effect: "undo" }, context: "score", ...held("Mod", "KeyZ") },
  // Not Cmd+Y on a Mac: it is the history of Safari and Chrome.
  { action: { effect: "redo" }, context: "score", keys: ["Mod+KeyY", "Mod+Shift+KeyZ"], mac: ["Mod+Shift+KeyZ"], keymap: { other: ["Ctrl+KeyY", "Ctrl+Shift+KeyZ"], mac: ["Cmd+Shift+KeyZ"] } },
  // Windows' older Shift+Delete and Shift+Insert fire the same events; a Mac has neither.
  { native: "copy", context: "score", ...held("Mod", "KeyC") },
  { native: "cut", context: "score", keys: ["Mod+KeyX", "Shift+Delete"], mac: ["Mod+KeyX"], keymap: { other: ["Ctrl+KeyX", "Shift+Delete"], mac: ["Cmd+KeyX"] } },
  { native: "paste", context: "score", keys: ["Mod+KeyV", "Shift+Insert"], mac: ["Mod+KeyV"], keymap: { other: ["Ctrl+KeyV", "Shift+Insert"], mac: ["Cmd+KeyV"] } },
  { page: "playPause", context: "score", ...plainly("Space") },
  // The function keys are a Mac's own without Fn: each has a button in the toolbar as well.
  { page: "partsPanel", context: "score", untried: true, ...plainly("F7") },
  { page: "properties", context: "score", ...plainly("F8") },
  { page: "palette", context: "score", untried: true, ...plainly("F9") },
  { page: "mixer", context: "score", untried: true, ...plainly("F10") },
  { page: "nextFlag", context: "score", ...plainly("Shift+F8") },
  { page: "phraseSidebar", context: "score", ...plainly("F4") },

  // Section 3.2: a staff.
  ...lengthKeys("pitched"),
  ...NOTE_LETTERS.flatMap((letter): SessionBinding[] => [
    { action: { effect: "pitch", letter, chord: false }, context: "pitched", ...plainly(`Key${letter}`) },
    { action: { effect: "pitch", letter, chord: true }, context: "pitched", ...plainly(`Shift+Key${letter}`) },
  ]),
  // Chrome on Linux switches its tabs with them.
  ...[2, 3, 4, 5, 6, 7, 8, 9].map((interval): SessionBinding => ({ action: { effect: "interval", interval }, context: "pitched", untried: true, ...held("Alt", `Digit${interval}`) })),
  // `+` is Shift and the key of `=`.
  { action: { effect: "accidental", accidental: "sharp" }, context: "pitched", ...plainly("Shift+Equal", "NumpadAdd") },
  { action: { effect: "accidental", accidental: "flat" }, context: "pitched", ...plainly("Minus", "NumpadSubtract") },
  { action: { effect: "accidental", accidental: "natural" }, context: "pitched", ...plainly("Equal") },
  ...arrowKeys("pitched"),
  { action: { effect: "stepUp" }, context: "pitched", repeat: true, ...held("Alt+Shift", "ArrowUp") },
  { action: { effect: "stepDown" }, context: "pitched", repeat: true, ...held("Alt+Shift", "ArrowDown") },
  { action: { effect: "octaveUp" }, context: "pitched", ...held("Mod", "ArrowUp") },
  { action: { effect: "octaveDown" }, context: "pitched", ...held("Mod", "ArrowDown") },
  { action: { effect: "respell" }, context: "pitched", ...plainly("KeyJ") },
  // Drums have no tenuto, and on a TAB it is the key of the harmonics.
  { action: { effect: "articulation", articulation: "tenuto" }, context: "pitched", ...plainly("Shift+KeyN") },
  ...wordKeys("pitched"),

  // Section 3.3: a TAB. The row of digits types frets, so the durations are on it with Shift, and on the keypad without.
  ...DIGITS.map((digit): SessionBinding => ({ action: { effect: "fretDigit", digit: Number(digit) }, context: "fretted", ...plainly(`Digit${digit}`) })),
  ...DIGIT_VALUES.map((value, index): SessionBinding => ({ action: { effect: "duration", value }, context: "fretted", ...plainly(`Shift+Digit${index + 1}`, `Numpad${index + 1}`) })),
  { action: { effect: "rest" }, context: "fretted", ...plainly("Semicolon") },
  ...arrowKeys("fretted"),
  { action: { effect: "stringUp" }, context: "fretted", ...held("Mod", "ArrowUp") },
  { action: { effect: "stringDown" }, context: "fretted", ...held("Mod", "ArrowDown") },
  // The menus of Firefox on Windows have Alt with a letter.
  { action: { effect: "legato" }, context: "fretted", ...plainly("Shift+KeyH") },
  { action: { effect: "legato" }, context: "fretted", untried: true, ...held("Alt", "KeyH") },
  { action: { effect: "bend" }, context: "fretted", ...plainly("Shift+KeyB") },
  { action: { effect: "bend" }, context: "fretted", untried: true, ...held("Alt", "KeyB") },
  ...(Object.entries(TECHNIQUE_KEYS) as [keyof typeof TECHNIQUE_KEYS, string][]).map(([effect, code]): SessionBinding => ({ action: { effect }, context: "fretted", ...plainly(`Shift+${code}`) })),
  { action: { effect: "slideOut" }, context: "fretted", ...plainly("Shift+KeyD") },
  { action: { effect: "slideIn" }, context: "fretted", ...plainly("Shift+KeyE") },
  { action: { effect: "harmonic" }, context: "fretted", ...plainly("Shift+KeyN") },
  { action: { effect: "stroke" }, context: "fretted", ...plainly("Shift+KeyU") },
  { action: { effect: "slapPop" }, context: "fretted", ...plainly("Shift+KeyJ") },
  ...wordKeys("fretted"),

  // Section 3.4: drums.
  ...lengthKeys("percussion"),
  ...LETTER_PIECES.flatMap((piece, index): SessionBinding[] => [
    { action: { effect: "drum", piece, chord: false }, context: "percussion", ...plainly(`Key${LETTERS[index]!}`) },
    { action: { effect: "drum", piece, chord: true }, context: "percussion", ...plainly(`Shift+Key${LETTERS[index]!}`) },
  ]),
  ...arrowKeys("percussion"),
  { page: "drumPads", context: "percussion", ...plainly("KeyO") },
  { action: { effect: "ghost" }, context: "percussion", ...plainly("Shift+KeyX") },

  // docs/spec/keymap.md, section 6: in a text box. Return, on a Mac, is the same key.
  { entry: "saveEntry", context: "textEntry", ...plainly("Enter", "NumpadEnter") },
  { entry: "cancelEntry", context: "textEntry", ...plainly("Escape") },
  // Section 6.2 there: in the box of lyrics mode, which has Enter and Esc as well. `-` on the row of
  // digits or on the numeric keypad; Delete is Fn+delete on a Mac, whose delete key is the box's
  // Backspace.
  { entry: "nextSyllable", context: "lyricEntry", ...plainly("Space") },
  { entry: "joinSyllable", context: "lyricEntry", ...plainly("Minus", "NumpadSubtract") },
  { entry: "removeSyllable", context: "lyricEntry", ...plainly("Delete") },
  { entry: "nextVerse", context: "lyricEntry", ...plainly("ArrowDown") },
  { entry: "previousVerse", context: "lyricEntry", ...plainly("ArrowUp") },
  // Section 6.3 there: in the box of chord symbols, with Enter and Esc as well.
  { entry: "nextChord", context: "chordEntry", ...plainly("Space") },
  { entry: "previousChord", context: "chordEntry", ...plainly("Shift+Space") },
];

/**
 * The keys no binding may be on (keymap.md, 1.2): the operating system takes them first, the
 * browser cannot be kept from them, or they take the focus away. The browser's keys the keymap uses
 * all the same are not here but marked in their rows (`untried`). Written as `KeyBinding.keymap` is.
 */
export const FORBIDDEN_KEYS: Record<KeyPlatform, readonly string[]> = {
  other: [
    ...TAB_KEYS.map((key) => `Ctrl+${key}`),
    "Ctrl+Tab",
    "Ctrl+PageUp",
    "Ctrl+PageDown",
    "Alt+F4",
    // The address bar, reloading, full screen, the developer tools.
    "F5",
    "F6",
    "F11",
    "F12",
    "Ctrl+KeyR",
    "Ctrl+Shift+KeyI",
    ...["P", "F", "H", "J", "E", "U"].map((letter) => `Ctrl+Key${letter}`),
    "Ctrl+Shift+KeyB",
    // Zoom.
    ...ZOOM_KEYS.map((key) => `Ctrl+${key}`),
    // The menus of Firefox on Windows (Alt+D is the address bar).
    ...LETTERS.filter((letter) => !"BH".includes(letter)).map((letter) => `Alt+Key${letter}`),
    // Linux desktops switch workspaces and open terminals with them; on Windows, AltGr is Ctrl+Alt.
    ...LETTERS.map((letter) => `Ctrl+Alt+Key${letter}`),
    ...DIGITS.filter((digit) => !"12".includes(digit)).map((digit) => `Ctrl+Alt+Digit${digit}`),
    ...["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Delete", "Backspace"].map((code) => `Ctrl+Alt+${code}`),
  ],
  mac: [
    // Taken by macOS before the browser: Mission Control and Spaces, the input sources, Spotlight,
    // switching and hiding apps, screenshots, locking the screen, emoji, the Dock.
    ...["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].map((code) => `Ctrl+${code}`),
    "Ctrl+Space",
    "Ctrl+Option+Space",
    "Cmd+Space",
    "Cmd+Tab",
    "Cmd+Backquote",
    "Cmd+KeyH",
    "Cmd+Option+KeyH",
    "Cmd+KeyM",
    "Cmd+KeyQ",
    "Cmd+Option+Escape",
    "Cmd+Shift+Digit3",
    "Cmd+Shift+Digit4",
    "Cmd+Shift+Digit5",
    "Ctrl+Cmd+KeyQ",
    "Ctrl+Cmd+Space",
    "Cmd+Option+KeyD",
    // The browser's: tabs and windows, the address bar, reloading, back and forward, finding,
    // printing, saving, bookmarks, history, settings, zoom, the developer tools, full screen.
    ...TAB_KEYS.map((key) => `Cmd+${key}`),
    "Cmd+Digit1",
    "Cmd+Option+ArrowLeft",
    "Cmd+Option+ArrowRight",
    "Cmd+Shift+BracketLeft",
    "Cmd+Shift+BracketRight",
    "Ctrl+Tab",
    "Cmd+KeyR",
    "Cmd+Shift+KeyR",
    "Cmd+BracketLeft",
    "Cmd+BracketRight",
    "Cmd+ArrowLeft",
    "Cmd+ArrowRight",
    ...["F", "G", "E", "P", "S", "Y", "I"].map((letter) => `Cmd+Key${letter}`),
    "Cmd+Shift+KeyB",
    "Cmd+Option+KeyB",
    "Cmd+Comma",
    ...ZOOM_KEYS.map((key) => `Cmd+${key}`),
    ...["I", "J", "C", "U"].map((letter) => `Cmd+Option+Key${letter}`),
    "Ctrl+Cmd+KeyF",
    // Option with a letter types a character, or is a dead key (keymap.md, 1.2).
    // F1-F12 without Fn are the Mac's own keys too, but not here: a page cannot tell them from
    // Fn with a function key, which sends the same code; what a function key does on a Mac has a
    // toolbar button as well (keymap.md, 1.2).
    ...LETTERS.filter((letter) => !"BH".includes(letter)).map((letter) => `Option+Key${letter}`),
  ],
};
