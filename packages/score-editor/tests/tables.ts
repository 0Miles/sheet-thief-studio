// The key tables of docs/spec/keymap.md, read from the document itself: what the keymap is checked
// against (keymap.test.ts, rows.test.ts).
import keymapDocument from "../../../docs/spec/keymap.md?raw";
import differencesDocument from "../../../docs/spec/musescore-editing.md?raw";
import type { KeyContext } from "../src/bindings";

export type TableContext = Exclude<KeyContext, "textEntry" | "lyricEntry">;

/** A row of a table: its keys as written there, what they do, the remark, and the keys of a Mac. */
export interface TableRow {
  context: TableContext;
  keys: string[];
  /** The macOS column, one for each of `keys`; undefined for one a Mac has not. */
  mac: (string | undefined)[];
  does: string;
  remark: string;
}

const keymap = keymapDocument.replaceAll("\r\n", "\n");
const differences = differencesDocument.replaceAll("\r\n", "\n");

/** The keys written in a text, each in backquotes. */
export const keysIn = (text: string): string[] => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]!);

/** The rows of the tables in a stretch of the document, their cells apart. */
function rowsOf(text: string): string[][] {
  const lines = text.split("\n").filter((line) => line.startsWith("|"));
  return lines.map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim())).filter(([first]) => first !== undefined && !/^-+$/.test(first) && first !== "鍵" && first !== "MuseScore 的鍵");
}

/** The keys of the macOS column: 「同左」 is the keys of the row, and 「—」 a key a Mac has not. */
function macOf(keys: string[], cell: string): (string | undefined)[] {
  if (cell === "同左") return keys;
  const mac = cell.split(" ").map((each) => (each === "—" ? undefined : keysIn(each)[0]!));
  if (mac.length !== keys.length) throw new Error(`${keys.join(" ")}: the macOS column has ${mac.length} keys`);
  return mac;
}

/** The tables of keys: each `<!-- keys: … -->` begins those of one kind of part, up to the next heading. */
export const TABLE_ROWS: TableRow[] = [...keymap.matchAll(/<!-- keys: (\w+) -->([^]*?)(?=\n##)/g)].flatMap(([, name, text]) => {
  const context = (name === "common" ? "score" : name) as TableContext;
  return rowsOf(text!).map(([written, does, remark, mac]): TableRow => {
    const keys = keysIn(written!);
    return { context, keys, mac: macOf(keys, mac!), does: does!, remark: remark! };
  });
});

/** The keys of MuseScore a page cannot have (docs/spec/musescore-editing.md, section 3). */
export const IMPOSSIBLE_KEYS: string[] = rowsOf(differences.slice(differences.indexOf("### 做不到的鍵"), differences.indexOf("## 4."))).flatMap(([keys]) => keysIn(keys!));

const CODES: Record<string, string> = { "←": "ArrowLeft", "→": "ArrowRight", "↑": "ArrowUp", "↓": "ArrowDown", Esc: "Escape", ".": "Period", "-": "Minus", "=": "Equal", ";": "Semicolon", ",": "Comma", "/": "Slash", "[": "BracketLeft", "]": "BracketRight" };

/** A key of the tables as Windows and Linux have it, by its `code`: `Ctrl+Shift+←` is `Ctrl+Shift+ArrowLeft`, and `+` is `Shift+Equal`. */
export function spelledOut(written: string): string {
  if (written === "+") return "Shift+Equal";
  const parts = written.split("+");
  const key = parts.pop()!;
  const code = CODES[key] ?? (/^\d$/.test(key) ? `Digit${key}` : /^[A-Z]$/.test(key) ? `Key${key}` : key);
  return [...parts, code].join("+");
}

/** What Ctrl and Alt are on a Mac, unless the macOS column says otherwise. */
export const macByRule = (written: string): string => written.replace("Ctrl", "Cmd").replace("Alt", "Option");

/** The macOS column by the key beside it: one key is the same key on a Mac in every table. */
const MAC_KEYS = new Map<string, string | undefined>();
for (const { keys, mac } of TABLE_ROWS) {
  for (const [index, key] of keys.entries()) {
    if (MAC_KEYS.has(key) && MAC_KEYS.get(key) !== mac[index]) throw new Error(`${key} is two keys on a Mac`);
    MAC_KEYS.set(key, mac[index]);
  }
}

/** The same key on a Mac, as the macOS column has it; by the rule for a key that is in no table. None for one a Mac has not. */
export function macKeysOf(written: string): string[] {
  const key = MAC_KEYS.has(written) ? MAC_KEYS.get(written) : macByRule(written);
  return key === undefined ? [] : [spelledOut(key)];
}
