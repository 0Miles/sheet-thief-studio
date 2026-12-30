// A file of lyrics chosen in the lyrics dialog (docs/spec/commands.md, 5.5): a plain text or an LRC
// file, read here in the browser and sent nowhere.
import { lyricsFromFile } from "@studio/score-model";

/** What the picker offers. */
export const LYRICS_TYPES = ".txt,.lrc,text/plain";
/** Many times the words of the longest song: a larger file is something else. */
export const MAX_LYRICS_FILE_BYTES = 256 * 1024;

export type LyricsFileFailure = "tooLarge" | "notText" | "unreadable";

/**
 * The text of a file: UTF-16 where it says so with a byte order mark (Notepad's "Unicode"), else
 * UTF-8, else, for bytes that are not, Big5, in which much of the older lyrics of Taiwan are. Throws
 * for bytes that are none of them.
 */
function decoded(bytes: Uint8Array<ArrayBuffer>): string {
  const read = (encoding: string) => new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return read("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return read("utf-16be");
  try {
    return read("utf-8");
  } catch {
    return read("big5");
  }
}

/** The words in the file, or why there are none: it is too large, it is not text (`decoded`), or the browser cannot read it. */
export async function readLyricsFile(file: File): Promise<{ text: string } | { failure: LyricsFileFailure }> {
  if (file.size > MAX_LYRICS_FILE_BYTES) return { failure: "tooLarge" };
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    // It was moved or deleted after it was chosen.
    return { failure: "unreadable" };
  }
  try {
    const text = decoded(bytes);
    // No text has one: it is some other file, or UTF-16 that does not say so.
    return text.includes("\0") ? { failure: "notText" } : { text: lyricsFromFile(text).trim() };
  } catch {
    return { failure: "notText" };
  }
}
