// The library of whoever is logged in (docs/spec/library.md): their scores and their folders, their
// trash, and what they do to them. The pages show these lists; an account that comes after another
// in this tab starts with none of them.
import { deletedFolderList, deletedScoreList, type Folder, folder as folderShape, folderList, type ScoreSummary, scoreList } from "@studio/contracts";
import { defineStore } from "pinia";
import { reactive, ref, shallowRef, watch } from "vue";

import { del, get, patch, patchFor, post, postFor, put, refusal } from "../api";
import { ORDERS, type Sort } from "../library";
import { previews } from "../previews";
import { readStored, writeStored } from "../storage";
import { useSessionStore } from "./session";

/** What an action is on. */
export interface ItemRef {
  kind: "score" | "folder";
  id: string;
}

export type LibraryView = "thumbnails" | "list";
const VIEW_KEY = "studio:library-view";

const pathOf = ({ kind, id }: ItemRef) => `/api/${kind}s/${id}`;
const forGoodPathOf = ({ kind, id }: ItemRef) => `/api/${kind}s/deleted/${id}`;

/** Something the server is asked for again and again: what it last answered stays while it is. */
function asked<T>(request: () => Promise<T>) {
  const value = shallowRef<T | null>(null);
  /** What to say when it could not be asked for; null while all is well. */
  const error = ref<string | null>(null);
  const loading = ref(false);
  /** Whether a page has asked for it since it was emptied: else nothing of it is out of date. */
  let wanted = false;
  /** Only the answer to the latest request counts: an older one may come back after it. */
  let latest = 0;

  async function load(): Promise<void> {
    wanted = true;
    const which = ++latest;
    loading.value = true;
    try {
      const answer = await request();
      if (which !== latest) return;
      value.value = answer;
      error.value = null;
    } catch (failure) {
      if (which !== latest) return;
      error.value = refusal(failure);
      // Still an error of the page: it reaches the console, and the e2e tests' pageerror check.
      throw failure;
    } finally {
      if (which === latest) loading.value = false;
    }
  }

  /** After a change: what the page shows says when it could not be asked for, the change itself was made. */
  async function reload(): Promise<void> {
    if (wanted) await load().catch(() => {});
  }

  function clear(): void {
    latest++;
    wanted = false;
    value.value = error.value = null;
    loading.value = false;
  }

  return { state: reactive({ value, error, loading, load }), reload, clear };
}

export const useLibraryStore = defineStore("library", () => {
  const session = useSessionStore();

  const live = asked<{ scores: ScoreSummary[]; folders: Folder[]; at: Date }>(async () => {
    const [mine, tree] = await Promise.all([get("/api/scores", scoreList), get("/api/folders", folderList)]);
    return { scores: mine.scores, folders: tree.folders, at: new Date() };
  });
  const gone = asked(async () => {
    const [scores, folders] = await Promise.all([get("/api/scores/deleted", deletedScoreList), get("/api/folders/deleted", deletedFolderList)]);
    return { scores: scores.scores, folders: folders.folders, at: new Date() };
  });

  /** How the items are shown, on every page (section 2); this browser remembers it. */
  const view = ref<LibraryView>(readStored(VIEW_KEY) === "list" ? "list" : "thumbnails");
  function setView(chosen: LibraryView): void {
    view.value = chosen;
    writeStored(VIEW_KEY, chosen);
  }
  /** The order of the pages that have one, until the page is loaded again. */
  const sort = ref<Sort>(ORDERS.newest);
  /** That of /shared, which is about who shared what and when. */
  const sharedSort = ref<Sort>(ORDERS.shared);

  // At once, before anything of the next account is asked for or shown.
  watch(
    () => session.me?.accountId,
    () => {
      live.clear();
      gone.clear();
      previews.clear();
    },
    { flush: "sync" },
  );

  /** Ask again for the lists that a page has asked for. */
  const reload = () => Promise.all([live.reload(), gone.reload()]);

  /** Send a change, then ask for the lists again: after a refusal too, which may mean those shown were no longer the server's. */
  async function change<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } finally {
      await reload();
    }
  }

  return {
    live: live.state,
    gone: gone.state,
    view,
    setView,
    sort,
    sharedSort,
    reload,
    createFolder: (name: string, parentId: string | null) => change(() => postFor("/api/folders", { name, parentId }, folderShape)),
    rename: (item: ItemRef, name: string) => change<unknown>(() => (item.kind === "score" ? patch(pathOf(item), { title: name }) : patchFor(pathOf(item), { name }, folderShape))),
    /** Put it in a folder of mine, or at the top when null. */
    move: (item: ItemRef, folderId: string | null) => change<unknown>(() => (item.kind === "score" ? put(`${pathOf(item)}/folder`, { folderId }) : patchFor(pathOf(item), { parentId: folderId }, folderShape))),
    /** `then`: once it is there, before the lists say so; the page that shows it is left. */
    trash: (item: ItemRef, then?: () => Promise<unknown>) =>
      change(async () => {
        await del(pathOf(item));
        await then?.();
      }),
    leave: (scoreId: string) => change(() => post(`/api/scores/${scoreId}/leave`)),
    restore: (item: ItemRef) => change(() => post(`${pathOf(item)}/restore`)),
    deleteForGood: (item: ItemRef) => change(() => del(forGoodPathOf(item))),
    emptyTrash: () => change(() => del("/api/trash")),
  };
});
