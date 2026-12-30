// The dialog that puts the words of a song under its notes (src/components/LyricsDialog.vue), and
// the files it reads (src/lyricsFile.ts).
import type { LyricField } from "@studio/score-model";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createApp, h, nextTick, shallowReactive } from "vue";

import LyricsDialog from "../src/components/LyricsDialog.vue";
import { MAX_LYRICS_FILE_BYTES, readLyricsFile } from "../src/lyricsFile";
import { strings } from "../src/strings";
import { stubDialogs, stubPopups } from "./popups";

stubPopups();
stubDialogs();

const text = strings.lyricsDialog;
const file = (...content: BlobPart[]) => new File(content, "lyrics.txt");

const unmount: (() => void)[] = [];
afterEach(() => {
  for (const each of unmount.splice(0)) each();
});

interface Placing {
  notes: number;
  start?: { part: string; bar: number; staff: number | null; voice: number | null };
  gone?: true;
}

async function dialog(given: Placing = { notes: 4 }, verse: LyricField = "lyric") {
  const told: unknown[][] = [];
  const props = shallowReactive<{ placing: Placing | null; words: string; verse: LyricField }>({ placing: given, words: "", verse });
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h(LyricsDialog, { words: props.words, placing: props.placing && { start: null, ...props.placing }, "onUpdate:words": (typed: string) => void (props.words = typed), verse: props.verse, "onUpdate:verse": (chosen: LyricField) => void (props.verse = chosen), onSpread: (given: unknown) => told.push(["spread", given]), onClose: () => told.push(["close"]) }) });
  app.mount(host);
  unmount.push(() => {
    app.unmount();
    host.remove();
  });
  await nextTick();
  const one = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(`dialog ${selector}`);
  const words = one<HTMLTextAreaElement>("textarea")!;
  const type = async (typed: string) => {
    words.value = typed;
    words.dispatchEvent(new Event("input"));
    await nextTick();
  };
  const choose = async (chosen: File) => {
    const picker = one<HTMLInputElement>("[data-lyrics-file]")!;
    Object.defineProperty(picker, "files", { value: [chosen], configurable: true });
    picker.dispatchEvent(new Event("change"));
  };
  const save = () => one("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  const line = () => one(".field-hint")!.textContent;
  const button = () => one<HTMLButtonElement>("[type=submit]")!;
  return { told, props, one, words, type, choose, save, line, button };
}

describe("the lyrics dialog", () => {
  test("says how the syllables and the notes compare, and what becomes of the rest", async () => {
    const { type, line, button } = await dialog();
    expect(line()).toBe("有 4 個音可以放歌詞。");
    expect(button().disabled).toBe(true);
    await type("月亮");
    expect(line()).toBe("2 個音節，4 個音，後面 2 個音的歌詞不變。");
    await type("月亮hel-lo");
    expect(line()).toBe("4 個音節，4 個音，剛好放完。");
    await type("月亮代表我的心");
    expect(line()).toBe("7 個音節，4 個音，最後 3 個音節放不下（從「我」起）。");
    expect(button().disabled).toBe(false);
    await type("la la la la _");
    expect(line()).toBe("5 個音節，4 個音，最後 1 個音節放不下。");
  });

  test("with no note to sing nothing can be put there, and it says so", async () => {
    const { told, type, save, line, button } = await dialog({ notes: 0 });
    await type("la");
    expect(line()).toBe(text.noNotes);
    expect(button().disabled).toBe(true);
    save();
    expect(told).toEqual([]);
  });

  test("tells the words and the verse: the one it was opened on, or another chosen", async () => {
    const { told, one, type, save } = await dialog({ notes: 4 }, "lyric3");
    const verse = one<HTMLSelectElement>("select")!;
    expect(verse.selectedOptions[0]!.text.trim()).toBe(text.verseOf("lyric3"));
    await type("hel-lo");
    save();
    verse.value = [...verse.options].find((option) => option.text.trim() === text.verseOf("lyric2"))!.value;
    verse.dispatchEvent(new Event("change"));
    await nextTick();
    save();
    expect(told).toEqual([
      ["spread", { text: "hel-lo", field: "lyric3" }],
      ["spread", { text: "hel-lo", field: "lyric2" }],
    ]);
  });

  test("says where the first syllable goes: the bar and the part, the staff of several and the second voice too", async () => {
    const { one, props } = await dialog({ notes: 4, start: { part: "吉他", bar: 3, staff: null, voice: null } });
    const about = () => one(".dialog-description")!.textContent;
    expect(about()).toBe(`從「吉他」第 3 小節開始放。${text.help}`);
    props.placing = { notes: 4, start: { part: "鋼琴", bar: 5, staff: 2, voice: 2 } };
    await nextTick();
    expect(about()).toContain("從「鋼琴」第 2 個譜表第 2 聲線的第 5 小節開始放。");
    // The part of a phrase has no name.
    props.placing = { notes: 4, start: { part: "", bar: 1, staff: null, voice: null } };
    await nextTick();
    expect(about()).toContain("從第 1 小節開始放。");
  });

  test("closed without putting the words anywhere, it opens on them again, in their verse", async () => {
    const { props, one, type, line } = await dialog();
    const words = () => document.querySelector<HTMLTextAreaElement>("dialog textarea")!.value;
    await type("月亮");
    const verse = () => one<HTMLSelectElement>("select")!;
    verse().value = [...verse().options].find((option) => option.text.trim() === text.verseOf("lyric2"))!.value;
    verse().dispatchEvent(new Event("change"));
    await nextTick();
    props.placing = null;
    await nextTick();
    props.placing = { notes: 2 };
    await nextTick();
    await nextTick();
    expect([words(), line(), verse().selectedOptions[0]!.text.trim()]).toEqual(["月亮", text.fits(2), text.verseOf("lyric2")]);
  });

  test("once the notes are gone it says so, keeps the words, and has the keyboard in them", async () => {
    const { props, one, type, line } = await dialog();
    await type("月亮");
    one("[type=submit]")!.focus();
    props.placing = { notes: 0, gone: true };
    await nextTick();
    await nextTick();
    const words = one<HTMLTextAreaElement>("textarea")!;
    expect([one("[role=alert]")?.textContent, words.value, line(), document.activeElement === words]).toEqual([text.gone, "月亮", text.noNotes, true]);
  });

  test("the times of an LRC file pasted into it are not words", async () => {
    const { told, type, save, line } = await dialog();
    await type("[00:01.00]月亮");
    expect(line()).toContain("2 個音節");
    save();
    expect(told).toEqual([["spread", { text: "月亮", field: "lyric" }]]);
  });

  test("puts the words of a file in the field, or says why it cannot until something else is given", async () => {
    const { one, words, type, choose } = await dialog();
    await choose(file("\uFEFF[ti:歌]\n[00:01.00]你好\n"));
    await vi.waitFor(() => expect(words.value).toBe("你好"));
    await choose(file(new Uint8Array([0x81, 0x20])));
    await vi.waitFor(() => expect(one("[role=alert]")?.textContent).toBe(text.failures.notText));
    expect(words.value).toBe("你好");
    await type("你");
    expect(one("[role=alert]")).toBeNull();
  });

  test("a file still being read when the dialog is closed leaves the next one alone", async () => {
    const { props, words, choose } = await dialog();
    let read: (content: ArrayBuffer) => void = () => {};
    const slow = Object.assign(file("late"), { arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => (read = resolve)) });
    await choose(slow);
    props.placing = null;
    await nextTick();
    props.placing = { notes: 2 };
    await nextTick();
    read(new TextEncoder().encode("late").buffer as ArrayBuffer);
    await new Promise((resolve) => setTimeout(resolve));
    expect(words.value).toBe("");
  });
});

describe("a file of lyrics", () => {
  test("is read as UTF-8, without the times and the lines about the song", async () => {
    expect(await readLyricsFile(file("[ar:誰]\r\n[00:01.00]月亮\r\n[00:02.00]代表\r\n"))).toEqual({ text: "月亮\n代表" });
  });

  test("is read as UTF-16 when it says so, and as Big5 when it is not UTF-8", async () => {
    const utf16 = (text: string, littleEndian: boolean) => {
      const view = new DataView(new ArrayBuffer(text.length * 2));
      for (let index = 0; index < text.length; index += 1) view.setUint16(index * 2, text.charCodeAt(index), littleEndian);
      return file(view);
    };
    expect(await readLyricsFile(utf16("\uFEFF[00:01.00]月亮\r\n", true))).toEqual({ text: "月亮" });
    expect(await readLyricsFile(utf16("\uFEFF月亮 la", false))).toEqual({ text: "月亮 la" });
    expect(await readLyricsFile(file(new Uint8Array([0xa7, 0x41, 0xa6, 0x6e, 0x0d, 0x0a, 0x6c, 0x61])))).toEqual({ text: "你好\nla" });
  });

  test("is refused when it is too large, or no text", async () => {
    expect(await readLyricsFile(file("a".repeat(MAX_LYRICS_FILE_BYTES + 1)))).toEqual({ failure: "tooLarge" });
    for (const bytes of [[0x81, 0x20], [0xff, 0xfe, 0x41], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]]) expect(await readLyricsFile(file(new Uint8Array(bytes)))).toEqual({ failure: "notText" });
    expect(await readLyricsFile(file("a\0b"))).toEqual({ failure: "notText" });
  });

  test("that is gone since it was chosen is said to be", async () => {
    const gone = Object.assign(file("a"), { arrayBuffer: () => Promise.reject(new DOMException("", "NotFoundError")) });
    expect(await readLyricsFile(gone)).toEqual({ failure: "unreadable" });
  });
});
