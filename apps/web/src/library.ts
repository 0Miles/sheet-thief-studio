// What the pages of the library show, worked out from my scores and my folders as the server lists
// them (docs/spec/library.md): no DOM, no request, and the time given by the caller.
import { DELETED_SCORE_DAYS, type Folder, type ScoreSummary } from "@studio/contracts";

/** A score or a folder of mine: what the menus, the dialogs and the pointer work on. */
export type LibraryItem = { kind: "score"; id: string; name: string; score: ScoreSummary } | { kind: "folder"; id: string; name: string; folder: Folder };

export const scoreItem = (score: ScoreSummary): LibraryItem => ({ kind: "score", id: score.id, name: score.title, score });
export const folderItem = (folder: Folder): LibraryItem => ({ kind: "folder", id: folder.id, name: folder.name, folder });

const time = (at: string): number => Date.parse(at);
const latest = (one: string, other: string): string => (time(other) > time(one) ? other : one);

// The folders as a tree (section 4) -------------------------------------------------------------

const byId = (folders: readonly Folder[]): Map<string, Folder> => new Map(folders.map((folder) => [folder.id, folder]));

/** A folder and those it is in, from itself to the top: ends at a parent that is not there, and at one already met. */
function upFrom(id: string | null, folders: ReadonlyMap<string, Folder>): Folder[] {
  const path: Folder[] = [];
  const met = new Set<string>();
  for (let folder = id === null ? undefined : folders.get(id); folder !== undefined && !met.has(folder.id); folder = folder.parentId === null ? undefined : folders.get(folder.parentId)) {
    met.add(folder.id);
    path.push(folder);
  }
  return path;
}

/** The path to a folder, from the top down to itself; empty when it is none of mine. */
export function pathTo(id: string | null, folders: readonly Folder[]): Folder[] {
  return upFrom(id, byId(folders)).reverse();
}

/** Where an item is: a live folder of mine, or null for the top, where one whose folder is gone is too. */
export function placeOf(item: LibraryItem, folders: readonly Folder[]): string | null {
  const id = item.kind === "score" ? item.score.folderId : item.folder.parentId;
  return id !== null && folders.some((folder) => folder.id === id) ? id : null;
}

/** What a folder holds, or the top when null: there, only the scores I own; the others in no folder are on /shared. */
export function contentsOf(id: string | null, folders: readonly Folder[], scores: readonly ScoreSummary[]): { folders: Folder[]; scores: ScoreSummary[] } {
  const live = byId(folders);
  const place = (where: string | null) => (where !== null && live.has(where) ? where : null);
  return {
    folders: folders.filter((folder) => place(folder.parentId) === id),
    scores: scores.filter((score) => place(score.folderId) === id && (id !== null || score.role === "owner")),
  };
}

/** Whether an item may be put there: a folder goes neither into itself nor into one it holds. */
export function mayMoveInto(item: LibraryItem, target: string | null, folders: readonly Folder[]): boolean {
  if (target === null) return true;
  const live = byId(folders);
  return live.has(target) && (item.kind === "score" || !upFrom(target, live).some((folder) => folder.id === item.id));
}

/** The scores I own in a folder and in the folders it holds: those that go to the trash with it (section 5). */
export function ownedInside(id: string, folders: readonly Folder[], scores: readonly ScoreSummary[]): ScoreSummary[] {
  const live = byId(folders);
  return scores.filter((score) => score.role === "owner" && upFrom(score.folderId, live).some((folder) => folder.id === id));
}

// Suggestions (section 3) -----------------------------------------------------------------------

const MOST_SCORES = 12;
const MOST_FOLDERS = 6;

/** Why a score is suggested: I opened it, its content changed, or it was shared with me and I have not opened it yet. */
export type ScoreReason = "opened" | "changed" | "shared";
export interface SuggestedScore {
  score: ScoreSummary;
  reason: ScoreReason;
  at: string;
}

/** The last thing that happened to a score, for me; of two at the same time, the one said of me first. */
export function lastOf(score: ScoreSummary): SuggestedScore {
  const events: SuggestedScore[] = [];
  if (score.openedAt !== null) events.push({ score, reason: "opened", at: score.openedAt });
  else if (score.role !== "owner") events.push({ score, reason: "shared", at: score.addedAt });
  events.push({ score, reason: "changed", at: score.updatedAt });
  return events.reduce((last, each) => (time(each.at) > time(last.at) ? each : last));
}

export function suggestedScores(scores: readonly ScoreSummary[], most = MOST_SCORES): SuggestedScore[] {
  return scores
    .map(lastOf)
    .sort((a, b) => time(b.at) - time(a.at))
    .slice(0, most);
}

/** `active`: something happened to a score in it, or in a folder it holds; `made`: nothing since it was made. */
export interface SuggestedFolder {
  folder: Folder;
  reason: "active" | "made";
  at: string;
}

export function suggestedFolders(folders: readonly Folder[], scores: readonly ScoreSummary[], most = MOST_FOLDERS): SuggestedFolder[] {
  const live = byId(folders);
  /** The last thing that happened to a score inside, by folder. */
  const inside = new Map<string, string>();
  for (const score of scores) {
    const { at } = lastOf(score);
    for (const { id } of upFrom(score.folderId, live)) inside.set(id, latest(inside.get(id) ?? at, at));
  }
  return folders
    .map((folder): SuggestedFolder => {
      const at = inside.get(folder.id);
      return at !== undefined && time(at) > time(folder.createdAt) ? { folder, reason: "active", at } : { folder, reason: "made", at: folder.createdAt };
    })
    .sort((a, b) => time(b.at) - time(a.at))
    .slice(0, most);
}

// Recently opened (section 1) -------------------------------------------------------------------

export const DAY_GROUPS = ["today", "yesterday", "week", "month", "older"] as const;
export type DayGroup = (typeof DAY_GROUPS)[number];

/** How many midnights of the reader's calendar are between the two; a day the clocks change is a day too. */
function daysBetween(at: Date, now: Date): number {
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((midnight(now) - midnight(at)) / 86_400_000);
}

function dayGroupOf(at: string, now: Date): DayGroup {
  const days = daysBetween(new Date(at), now);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days <= 7 ? "week" : days <= 30 ? "month" : "older";
}

/** The scores I have opened, the last one first, by when; a group with none is left out. */
export function recentScores(scores: readonly ScoreSummary[], now: Date): { group: DayGroup; scores: ScoreSummary[] }[] {
  const opened = scores.filter((score) => score.openedAt !== null).sort((a, b) => time(b.openedAt!) - time(a.openedAt!));
  return DAY_GROUPS.map((group) => ({ group, scores: opened.filter((score) => dayGroupOf(score.openedAt!, now) === group) })).filter((each) => each.scores.length > 0);
}

// Search and order (sections 1 and 2) -----------------------------------------------------------

/** The folders and the scores whose name, title or artist has the words, whatever their case; none for no words. */
export function found(query: string, folders: readonly Folder[], scores: readonly ScoreSummary[]): { folders: Folder[]; scores: ScoreSummary[] } {
  const words = query.trim().toLocaleLowerCase();
  if (words === "") return { folders: [], scores: [] };
  const has = (text: string | null) => text !== null && text.toLocaleLowerCase().includes(words);
  return { folders: folders.filter((folder) => has(folder.name)), scores: scores.filter((score) => has(score.title) || has(score.artist)) };
}

/** `added`: when a score was shared with me. */
export type SortBy = "name" | "updated" | "added";
export interface Sort {
  by: SortBy;
  descending: boolean;
}
/** The orders that have a name to choose them by. */
export const ORDERS = {
  newest: { by: "updated", descending: true },
  oldest: { by: "updated", descending: false },
  name: { by: "name", descending: false },
  nameDown: { by: "name", descending: true },
  shared: { by: "added", descending: true },
  sharedOldest: { by: "added", descending: false },
} satisfies Record<string, Sort>;
export type Order = keyof typeof ORDERS;

/** As Chinese is looked up, by strokes, 「第 2 首」 before 「第 10 首」. */
const collator = new Intl.Collator("zh-Hant", { numeric: true });

/** Folders, or scores, in an order; those it does not tell apart stay as they were. */
export function sorted<T extends Folder | ScoreSummary>(items: readonly T[], { by, descending }: Sort): T[] {
  const name = (item: T) => ("title" in item ? item.title : item.name);
  const at = (item: T) => time(by === "added" && "addedAt" in item ? item.addedAt : item.updatedAt);
  const compare = by === "name" ? (a: T, b: T) => collator.compare(name(a), name(b)) : (a: T, b: T) => at(a) - at(b);
  return [...items].sort(descending ? (a, b) => compare(b, a) : compare);
}

// Days, as the reader's own calendar says them --------------------------------------------------

/** The time of something today, the day of anything else, with its year when it is another one. */
export function whenText(at: string, now: Date): string {
  const date = new Date(at);
  if (daysBetween(date, now) === 0) return date.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("zh-TW", { year: sameYear ? undefined : "numeric", month: "long", day: "numeric" });
}

/** The day what was deleted then is deleted for good (section 5). */
export function lastDay(deletedAt: string): string {
  const day = new Date(deletedAt);
  day.setDate(day.getDate() + DELETED_SCORE_DAYS);
  return day.toLocaleDateString("zh-TW");
}
