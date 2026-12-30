// A text sung, cut into syllables, and the words of a file of lyrics (docs/spec/commands.md, 5.5).
import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { lyricsFromFile, MAX_LYRIC, splitLyrics, sungApart } from "../src/index";

describe("the syllables of a text", () => {
  test.each<[string, string, string[]]>([
    ["words, at any space, a full-width one and a new line too", "Let it\tbe\u3000let\r\nit\n\nbe", ["Let", "it", "be", "let", "it", "be"]],
    ["the parts of a word, each but the last with its hyphen", "hel-lo won‐der‑ful", ["hel-", "lo", "won-", "der-", "ful"]],
    ["a word broken off by a hyphen at its end, and one by two", "hel- lo hel--lo", ["hel-", "lo", "hel-", "lo"]],
    ["nothing for a hyphen alone", "- la - la -", ["la", "la"]],
    ["a melisma for each underscore", "la _ _ la__ 啊_", ["la", "", "", "la", "", "", "啊", ""]],
    ["each Chinese character", "月亮代表我的心", ["月", "亮", "代", "表", "我", "的", "心"]],
    ["each mora of kana, small ones and the long sign with the one before", "きょうはシャワーっと", ["きょ", "う", "は", "シャ", "ワー", "っ", "と"]],
    ["ん on its own, half-width kana alike", "さんｼｬﾊﾟｰ", ["さ", "ん", "ｼｬ", "ﾊﾟｰ"]],
    ["each Hangul block", "사랑해 너를", ["사", "랑", "해", "너", "를"]],
    ["closing punctuation with the one before, opening with the one after", "「你好，」他說。（完）", ["「你", "好，」", "他", "說。", "（完）"]],
    ["words between characters, whole, and what opens after them with the next", "我love你baby「好」", ["我", "love", "你", "baby", "「好」"]],
    ["the punctuation of words, inside them too", "Don't stop, (oh) \"yeah\"!", ["Don't", "stop,", "(oh)", '"yeah"!']],
    ["punctuation on its own with the word before, or after when it opens", "« Quoi ? » dit-il ...", ["«Quoi?»", "dit-", "il..."]],
    ["what follows a melisma with the syllable it holds on", "day_, oh __.", ["day,", "", "oh.", "", ""]],
    ["signs nobody sings as punctuation, a full-width tilde among them", "啊～～ 啦～ ♪ la | la ♪", ["啊～～", "啦～♪", "la|", "la♪"]],
    ["an ampersand on its own as the word it is sung as, one in a word as part of it", "you & me, 月＆亮 (& R&B)", ["you", "&", "me,", "月", "＆", "亮", "(&", "R&B)"]],
    ["nothing for punctuation with no word, or a text with none", " ... ( ", []],
    ["characters nobody sees left out", "\uFEFFla\u0007 l\u200Ba\u00AD", ["la", "la"]],
  ])("%s", (_, text, syllables) => {
    expect(splitLyrics(text)).toEqual(syllables);
  });

  test("a character of several code units stays in one piece", () => {
    expect(splitLyrics("𠮷野家 e\u0301t\u00e9 👩‍👩‍👧 が")).toEqual(["𠮷", "野", "家", "e\u0301t\u00e9", "👩‍👩‍👧", "が"]);
  });

  test("one too long for a beat goes on in the next, cut between characters", () => {
    expect(splitLyrics("a".repeat(MAX_LYRIC + 3))).toEqual(["a".repeat(MAX_LYRIC), "aaa"]);
    expect(splitLyrics(`${"a".repeat(MAX_LYRIC - 1)}👩‍👧b`)).toEqual(["a".repeat(MAX_LYRIC - 1), "👩‍👧b"]);
    expect(splitLyrics(`a${"\u0301".repeat(40)}`).map((piece) => piece.length)).toEqual([32, 9]);
  });

  test("whatever the text, a beat can hold each of them, and no letter is lost or out of order", () => {
    const text = fc.string({ unit: fc.oneof(fc.constantFrom(..."ab-_ \n'「」（），。你好きょっーン사랑\"!?👍𠮷"), fc.string({ unit: "binary", minLength: 1, maxLength: 1 })), maxLength: 80 });
    fc.assert(
      fc.property(text, (words) => {
        const syllables = splitLyrics(words);
        const letters = (of: string) => of.replace(/[^\p{L}\p{N}]/gu, "");
        expect(letters(syllables.join(""))).toBe(letters(words));
        for (const syllable of syllables) {
          expect(syllable.length).toBeLessThanOrEqual(MAX_LYRIC);
          expect(syllable).not.toMatch(/\s/u);
          expect(syllable).not.toMatch(/\p{Cs}/u);
        }
      }),
    );
  });
});

test("what is typed under a note is one syllable, but characters sung one by one", () => {
  for (const one of ["", "la", "月", "「月」", "きゃ", "la_", "you&me", "a".repeat(MAX_LYRIC + 5), "你".padEnd(9, "，")]) expect(sungApart(one), one).toEqual([one]);
  expect(sungApart("月亮代表")).toEqual(["月", "亮", "代", "表"]);
  expect(sungApart("我love你")).toEqual(["我", "love", "你"]);
  expect(sungApart("月_")).toEqual(["月", ""]);
});

test("the words of a file are what it has but its times, the lines about the song and its byte order mark", () => {
  expect(lyricsFromFile("\uFEFFLet it be\r\nlet it be")).toBe("Let it be\nlet it be");
  const lrc = "[ti:Song]\n[ar: Someone]\r\n[offset:+500]\n[00:12.00][01:15.30]First line\n[00:17]Sec<00:17.50>ond <00:18.10>line\n[Chorus]\nEnd";
  expect(lyricsFromFile(lrc)).toBe("First line\nSecond line\n[Chorus]\nEnd");
  expect(lyricsFromFile("[al:Album]")).toBe("");
  expect(lyricsFromFile("[hash:0a1b]\n[total:215000]\n[Verse 1: Both]\n[00:01.00]好")).toBe("[Verse 1: Both]\n好");
});
