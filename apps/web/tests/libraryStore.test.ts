// The lists of the library (src/stores/library.ts; docs/spec/library.md): the last answer asked for
// counts, those shown stay while others are awaited, and one account never sees another's.
import type { Me, ScoreSummary } from "@studio/contracts";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { previews } from "../src/previews";
import { useLibraryStore } from "../src/stores/library";
import { useSessionStore } from "../src/stores/session";
import { strings } from "../src/strings";

const AT = "2026-12-01T00:00:00.000Z";
const ID = "0198d3b6-0000-7000-8000-000000000001";
const scoreOf = (title: string): ScoreSummary => ({ id: ID, title, artist: null, role: "owner", owner: { accountId: ID, displayName: "我" }, folderId: null, updatedAt: AT, openedAt: null, addedAt: AT });
const account = (accountId: string) => ({ accountId, displayName: accountId }) as unknown as Me;

/** Every request made, with what answers it. */
interface Asked {
  method: string;
  path: string;
  body: unknown;
  answer: (body: unknown, status?: number) => void;
}
let requests: Asked[] = [];
const askedFor = (path: string) => requests.filter((each) => each.path === path);

beforeEach(() => {
  setActivePinia(createPinia());
  requests = [];
  vi.stubGlobal("fetch", (input: string | URL, init: RequestInit = {}) => {
    let resolve!: (response: Response) => void;
    const promise = new Promise<Response>((answer) => (resolve = answer));
    requests.push({
      method: init.method ?? "GET",
      path: new URL(String(input), "http://localhost").pathname,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      answer: (body, status = 200) => resolve(new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })),
    });
    return promise;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Answer the last question for the lists. */
function answerLists(title: string): void {
  askedFor("/api/scores").at(-1)!.answer({ scores: [scoreOf(title)] });
  askedFor("/api/folders").at(-1)!.answer({ folders: [] });
}
const titles = () => useLibraryStore().live.value?.scores.map(({ title }) => title);

test("the lists shown stay while new ones are asked for, and an older answer that comes later is not shown", async () => {
  const library = useLibraryStore();
  const first = library.live.load();
  expect([library.live.value, library.live.loading]).toEqual([null, true]);
  answerLists("一");
  await first;
  expect([titles(), library.live.loading]).toEqual([["一"], false]);

  const older = library.live.load();
  const [olderScores, olderFolders] = [askedFor("/api/scores").at(-1)!, askedFor("/api/folders").at(-1)!];
  const newer = library.live.load();
  expect(titles()).toEqual(["一"]);
  answerLists("三");
  await newer;
  olderScores.answer({ scores: [scoreOf("二")] });
  olderFolders.answer({ folders: [] });
  await older;
  expect(titles()).toEqual(["三"]);
});

test("a failure is told and thrown, with the lists as they were; the next answer takes it back", async () => {
  const library = useLibraryStore();
  const first = library.live.load();
  answerLists("一");
  await first;
  const failed = library.live.load();
  askedFor("/api/scores").at(-1)!.answer({ code: "internal" }, 500);
  await expect(failed).rejects.toThrow();
  expect([library.live.error, library.live.loading, titles()]).toEqual([strings.unknownError, false, ["一"]]);
  const again = library.live.load();
  answerLists("二");
  await again;
  expect([library.live.error, titles()]).toEqual([null, ["二"]]);
});

test("another account, or nobody, starts with nothing, and what was asked for the last one is dropped", async () => {
  const library = useLibraryStore();
  const session = useSessionStore();
  session.me = account("anna");
  const forgotten = vi.spyOn(previews, "clear");
  const first = library.live.load();
  answerLists("安娜的");
  await first;
  const underway = library.live.load();
  session.me = null;
  // At once: not after the next tick, which may draw them.
  expect([library.live.value, library.live.loading]).toEqual([null, false]);
  // The thumbnails of the last one too.
  expect(forgotten).toHaveBeenCalledOnce();
  session.me = account("bert");
  answerLists("安娜的");
  await underway;
  expect(library.live.value).toBeNull();
  // A new name is the same account.
  const mine = library.live.load();
  answerLists("柏特的");
  await mine;
  session.me = { ...account("bert"), displayName: "柏特" };
  expect(titles()).toEqual(["柏特的"]);
});

test("after a change, and after a refused one, the lists a page has asked for are asked for again", async () => {
  const library = useLibraryStore();
  const first = library.live.load();
  answerLists("一");
  await first;

  const moved = library.move({ kind: "score", id: ID }, null);
  expect(requests.at(-1)).toMatchObject({ method: "PUT", path: `/api/scores/${ID}/folder`, body: { folderId: null } });
  requests.at(-1)!.answer(null, 204);
  await vi.waitFor(() => expect(askedFor("/api/scores")).toHaveLength(2));
  answerLists("二");
  await moved;
  expect(titles()).toEqual(["二"]);

  const refused = library.trash({ kind: "folder", id: ID });
  expect(requests.at(-1)).toMatchObject({ method: "DELETE", path: `/api/folders/${ID}` });
  requests.at(-1)!.answer({ code: "not_found" }, 404);
  await vi.waitFor(() => expect(askedFor("/api/scores")).toHaveLength(3));
  answerLists("三");
  await expect(refused).rejects.toMatchObject({ code: "not_found" });
  expect(titles()).toEqual(["三"]);
  // Nobody has looked at the trash.
  expect(askedFor("/api/scores/deleted")).toHaveLength(0);
});

test("thumbnails unless the browser remembers the list", () => {
  const library = useLibraryStore();
  expect(library.view).toBe("thumbnails");
  library.setView("list");
  setActivePinia(createPinia());
  expect(useLibraryStore().view).toBe("list");
  localStorage.clear();
});
