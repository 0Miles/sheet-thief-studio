// A score, a folder, or something in the trash as `LibraryItems` shows it in both views
// (docs/spec/library.md, section 2), and the words under it on each page.
import type { Folder, ScoreSummary } from "@studio/contracts";

import { folderItem, type LibraryItem, scoreItem, type SortBy, type SuggestedFolder, type SuggestedScore, whenText } from "./library";
import type { useLibraryStore } from "./stores/library";
import { strings } from "./strings";

export interface Shown {
  kind: "score" | "folder";
  id: string;
  name: string;
  /** Said with the name wherever it is shown: the artist, what a deleted folder held. */
  about: string | null;
  /** What happened and when, where no heading of a column says it. */
  line: string;
  /** Its cells in the list, one for each of the columns after the name. */
  cells: string[];
  /** What it opens and what can be done to it; null in the trash, where nothing opens. */
  item: LibraryItem | null;
  updatedAt?: string;
}

/** A column of the list after the name. The narrow list shows none of them: each item says its `line` instead. */
export interface Column {
  label: string;
  /** What a press on its heading sorts by, where the page can be sorted. */
  sortBy?: SortBy;
}

type Live = NonNullable<ReturnType<typeof useLibraryStore>["live"]["value"]>;

const text = strings.library;
const OWNER: Column = { label: text.columns.owner };

export const ownerOf = (score: ScoreSummary): string => (score.role === "owner" ? text.me : score.owner.displayName);

/** The page an item is on when it is in no folder: a score of someone else's is never among mine. */
export const topNameOf = (item: LibraryItem): string => (item.kind === "score" && item.score.role !== "owner" ? text.pages.shared : text.pages.mine);

/** What is said of an item once it is in a folder of mine, or at the top when null. */
export function movedText(item: LibraryItem, folderId: string | null, folders: readonly Folder[]): string {
  const folder = folders.find(({ id }) => id === folderId);
  if (folder !== undefined) return text.done.moved(item.name, folder.name);
  const top = topNameOf(item);
  return top === text.pages.mine ? text.done.moved(item.name, top) : text.done.movedOut(item.name);
}

/** An item with its owner, and the last column's words, the line's unless given. */
function shown(item: LibraryItem, line: string, cell = line): Shown {
  const { kind, id, name } = item;
  if (item.kind === "folder") return { kind, id, name, about: null, line, cells: [text.me, cell], item };
  return { kind, id, name, about: item.score.artist, line, cells: [ownerOf(item.score), cell], item, updatedAt: item.score.updatedAt };
}

/** The pages that list by the last change: a folder's contents, and /search. */
export const UPDATED_COLUMNS: Column[] = [OWNER, { label: text.columns.updated, sortBy: "updated" }];

export function shownUpdated({ folders, scores }: Pick<Live, "folders" | "scores">, now: Date): Shown[] {
  return [...folders.map(folderItem), ...scores.map(scoreItem)].map((item) => {
    const when = whenText(item.kind === "folder" ? item.folder.updatedAt : item.score.updatedAt, now);
    return shown(item, text.updated(when), when);
  });
}

export const SHARED_COLUMNS: Column[] = [OWNER, { label: text.columns.shared, sortBy: "added" }];

export function shownShared(score: ScoreSummary, now: Date): Shown {
  const when = whenText(score.addedAt, now);
  return shown(scoreItem(score), text.reasons.shared(when, score.owner.displayName), when);
}

export const REASON_COLUMNS: Column[] = [OWNER, { label: text.columns.reason }];

export function shownSuggestedScore({ score, reason, at }: SuggestedScore, now: Date): Shown {
  const when = whenText(at, now);
  return shown(scoreItem(score), reason === "shared" ? text.reasons.shared(when, score.owner.displayName) : text.reasons[reason](when));
}

export function shownSuggestedFolder({ folder, reason, at }: SuggestedFolder, now: Date): Shown {
  return shown(folderItem(folder), text.reasons[reason](whenText(at, now)));
}

export const OPENED_COLUMNS: Column[] = [OWNER, { label: text.columns.opened }];

export function shownOpened(score: ScoreSummary, now: Date): Shown {
  const when = whenText(score.openedAt!, now);
  return shown(scoreItem(score), text.opened(when), when);
}
