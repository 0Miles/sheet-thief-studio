// The clipboard (docs/spec/phrases.md, section 2; docs/spec/commands.md, 5.6): what a copy writes
// as `text/plain`, a prefix and a fragment's JSON, so that it goes across tabs, scores and into the
// phrase editor, and what a paste reads back. Bars pasted are dropped (`dropFragment`, through
// the editor's drop); a range pasted is written over what is there (`pasteRange`).
import type * as Y from "yjs";

import type { Selection } from "./cursor";
import type { DropHint, DropRefusal } from "./drop";
import { type BarsFragment, type Fragment, fragmentOfBars, fragmentSchema, MAX_FRAGMENT_BYTES } from "./phrases";
import { fragmentOfRange, type RangeHint, type RangeRefusal } from "./ranges";
import { docToJson } from "./read";
import { selectionRange, singlePartOf } from "./selection";

/** What the clipboard's text starts with: its number goes up once the fragments change in a way that is not only additions. */
export const CLIPBOARD_PREFIX = "sheet-thief-studio/fragment@2";

/** The prefix and the line feed after it, which a clipboard of Windows may have made CR LF. */
const HEAD = new RegExp(`^${CLIPBOARD_PREFIX.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}\\r?\\n`);

/** A fragment as the clipboard holds it: the prefix, a line feed, its JSON. */
export function clipboardText(fragment: Fragment): string {
  return `${CLIPBOARD_PREFIX}\n${JSON.stringify(fragment)}`;
}

/**
 * The fragment the clipboard's text holds; undefined for any text without the prefix (another
 * version's too), or whose JSON is not a fragment. JSON longer than `MAX_FRAGMENT_BYTES` UTF-16
 * units is not even parsed: in UTF-8 it is at least as many bytes, more than a fragment may be.
 */
export function fragmentOfClipboard(text: string): Fragment | undefined {
  const head = HEAD.exec(text);
  if (head === null || text.length - head[0].length > MAX_FRAGMENT_BYTES) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(text.slice(head[0].length));
  } catch {
    return undefined;
  }
  const parsed = fragmentSchema.safeParse(json);
  return parsed.success ? parsed.data : undefined;
}

/** Told apart by its kind: that of its part, not "range". */
export function isBarsFragment(fragment: Fragment): fragment is BarsFragment {
  return fragment.kind !== "range";
}

/**
 * What a copy of the selection writes (docs/spec/commands.md, 5.6): whole bars of every staff of
 * one part, a fragment of bars; anything else, whole bars of other staves too, a range. Only what
 * reading reads goes in, as the score is drawn. Undefined when what it names is gone, or it takes
 * no time.
 */
export function fragmentOfSelection(doc: Y.Doc, selection: Selection): Fragment | undefined {
  const score = docToJson(doc);
  const partId = singlePartOf(selection);
  const part = score.parts.find((each) => each.id === partId);
  if (selection.kind === "bars" && part !== undefined && selectionRange(score, selection)?.staves.length === part.staves.length) return fragmentOfBars(score, { ...selection, partId: part.id });
  return fragmentOfRange(score, selection);
}

/** What the shell tells the member after a paste. */
export type PasteHint = DropHint | RangeHint;

/** Why a paste did nothing: the clipboard holds no fragment (`"nothing"`), or the fragment was refused. */
export type PasteRefusal = "nothing" | DropRefusal | RangeRefusal;
