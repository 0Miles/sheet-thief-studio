// A text sung, cut into the syllables that go under the notes one by one (docs/spec/commands.md,
// 5.5), and the words in a file of lyrics. Pure functions.
import { MAX_LYRIC } from "./schema";

const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });

const SPACE = /^\s+$/u;
/** The hyphens a keyboard or a page gives, the one of an East Asian keyboard among them. */
const HYPHEN = /^[-\u2010\u2011\uff0d]$/u;
const MELISMA = /^[_\uff3f]$/u;
/** Each is sung on a note of its own: a Chinese character, a kana, a Hangul block. */
const WHOLE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** Kana that are one mora with the one before: the small ones (but っ, sung on its own) and the long sign, of either width. */
const JOINED_KANA = /^[ぁぃぅぇぉゃゅょゎァィゥェォャュョヮー\uff67-\uff6e\uff70]/u;
/** Signs too, which nobody sings: the "～" of a held note, the "♪" around a line, the "|" of a barline. Emoji stay words, and so does "&", sung as "and". */
const PUNCTUATION = /^(?![&＆])[\p{P}\p{Sm}\p{Sc}\p{Sk}\u2669-\u266f]/u;
const OPENING = /[\p{Ps}\p{Pi}]$/u;
/** What opens at the end of a word run into a character sung on its own: it goes with that one. */
const OPENING_TAIL = /[\p{Ps}\p{Pi}]+$/u;

/**
 * The syllables of a text, in order, each as it is stored on a beat. A space ends a word; a "-" in
 * or after a word ends a syllable and stays on it (the word goes on); a Chinese character, a mora
 * of kana and a Hangul block are each one. Punctuation goes with the syllable before it, or with
 * the one after when it opens. A "_" is a melisma, the empty syllable; a "-" alone is nothing. One
 * too long for a beat goes on in the next.
 */
export function splitLyrics(text: string): string[] {
  const syllables: string[] = [];
  // What is read and not yet a syllable of `syllables`: punctuation alone, a word, or a character that is whole.
  let pending = "";
  let state: "punctuation" | "word" | "whole" = "punctuation";
  const end = (from = "") => {
    if (state !== "punctuation") syllables.push(pending);
    pending = state === "punctuation" ? pending + from : from;
    state = "punctuation";
  };
  /** Punctuation on its own, as before a French "?", goes with the last syllable that is not a melisma, unless it opens. */
  const close = () => {
    let last = syllables.length - 1;
    while (syllables[last] === "") last -= 1;
    if (pending === "" || last < 0 || OPENING.test(pending)) return;
    syllables[last] += pending;
    pending = "";
  };
  for (const { segment } of graphemes.segment(withoutControls(text))) {
    if (SPACE.test(segment)) {
      end();
      close();
    } else if (HYPHEN.test(segment)) {
      if (state !== "punctuation") pending += "-";
      end();
    } else if (MELISMA.test(segment)) {
      end();
      syllables.push("");
    } else if (state === "whole" && JOINED_KANA.test(segment)) {
      pending += segment;
    } else if (WHOLE.test(segment) || JOINED_KANA.test(segment)) {
      const opens = state === "word" ? (OPENING_TAIL.exec(pending)?.[0] ?? "") : "";
      pending = pending.slice(0, pending.length - opens.length);
      end(opens);
      pending += segment;
      state = "whole";
    } else if (PUNCTUATION.test(segment)) {
      if (state === "whole" && OPENING.test(segment)) end(segment);
      else pending += segment;
    } else {
      if (state === "whole") end();
      pending += segment;
      state = "word";
    }
  }
  end();
  close();
  return syllables.flatMap(cut);
}

/** What is typed under one note, as an input method gives a phrase at once: the syllables of it when it has characters sung one by one, else all of it as it is. */
export function sungApart(typed: string): string[] {
  const syllables = splitLyrics(typed);
  return syllables.length > 1 && Array.from(typed).some((character) => WHOLE.test(character)) ? syllables : [typed];
}

/** A text without the characters nobody sees, but the spaces and the joiners letters and emoji are written with. */
function withoutControls(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, (character) => (/[\s\u200c\u200d]/u.test(character) ? character : ""));
}

/** A syllable in pieces a beat can hold, cut between characters as a reader counts them; one of those longer than a beat holds, between its code points. */
function cut(syllable: string): string[] {
  if (syllable.length <= MAX_LYRIC) return [syllable];
  const pieces: string[] = [""];
  const parts = Array.from(graphemes.segment(syllable), ({ segment }) => segment).flatMap((segment) => (segment.length > MAX_LYRIC ? [...segment] : [segment]));
  for (const part of parts) {
    if (pieces.at(-1)!.length + part.length > MAX_LYRIC) pieces.push("");
    pieces[pieces.length - 1] += part;
  }
  return pieces;
}

/** The time a line or a word of an LRC file is sung at: "[01:23.45]", "<01:23.45>". */
const LRC_TIME = /\[\d+:\d{1,2}(?:[.:]\d{1,3})?\]|<\d+:\d{1,2}(?:[.:]\d{1,3})?>/gu;
/** A line of an LRC file about the song, not of it: "[ar:Artist]"; the longer names are those of Chinese players. */
const LRC_ABOUT = /^[^\S\n]*\[(?:ar|ti|al|au|lr|by|re|ve|offset|length|tool|la|id|#|total|hash|sign|qq|kana|language)\s*:[^\n]*\][^\S\n]*(?:\n|$)/gimu;

/** The words in a file of lyrics (.txt or .lrc): without its byte order mark, and without the times and the lines about the song an LRC file has. */
export function lyricsFromFile(text: string): string {
  return text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n").replace(LRC_ABOUT, "").replace(LRC_TIME, "");
}
