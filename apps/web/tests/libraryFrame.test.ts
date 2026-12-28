// The frame of the library and its pages, with the server played by the test (docs/spec/library.md):
// what is listed where, by which names, and what the menus and the dialogs do.
import type { DeletedScore, Folder, Me, ScoreSummary } from "@studio/contracts";
import { createPinia } from "pinia";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type App, createApp, nextTick } from "vue";

import { ApiError } from "../src/api";
import RootApp from "../src/App.vue";
import { router } from "../src/router";
import { useSessionStore } from "../src/stores/session";
import { strings } from "../src/strings";
import { stubPopups } from "./popups";

vi.mock("../src/components/ScorePreview.vue", () => ({ default: { props: ["id", "updatedAt"], render: () => null } }));
// What reads a file to import: alphaTab is not wanted here.
vi.mock("@studio/score-render", () => ({ importScore: () => ({ ok: true, score: { title: "讀到的", artist: null, parts: [], bars: [] }, report: [] }) }));

const text = strings.library;
const id = (n: number) => `0198d3b6-0000-7000-8000-${String(n).padStart(12, "0")}`;
const [ME, OTHER, ROOT, INNER, MINE, SHARED, INSIDE, GONE] = [1, 2, 3, 4, 5, 6, 7, 8].map(id) as [string, string, string, string, string, string, string, string];
const NOW = new Date().toISOString();

const score = (scoreId: string, title: string, more: Partial<ScoreSummary> = {}): ScoreSummary => ({ id: scoreId, title, artist: null, role: "owner", owner: { accountId: ME, displayName: "米爾" }, folderId: null, updatedAt: NOW, openedAt: null, addedAt: NOW, ...more });
const folder = (folderId: string, name: string, parentId: string | null = null): Folder => ({ id: folderId, name, parentId, createdAt: NOW, updatedAt: NOW });

const refused = (code: string, status: number) => new Response(JSON.stringify({ code }), { status, headers: { "Content-Type": "application/json" } });

/** What asks something: a toast is a dialog too, by its element. */
const DIALOG = "dialog[open]:not(.toast)";

let server: { scores: ScoreSummary[]; folders: Folder[]; deleted: DeletedScore[] };
/** The changes sent, as "METHOD path body". */
let sent: string[];
/** What was asked for, by path. */
let asked: string[];
/** Paths the server fails at. */
let failing: Set<string>;
/** What answers the changes. */
let answer: () => Response | Promise<Response>;
let scrolls: number;
let app: App | null = null;

beforeEach(() => {
  stubPopups();
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });
  scrolls = 0;
  vi.stubGlobal("scrollTo", () => scrolls++);
  // As index.html has it: requests go from it, whatever the page.
  document.head.innerHTML = '<base href="/">';
  server = {
    scores: [score(MINE, "我的曲子"), score(SHARED, "別人的曲子", { role: "viewer", owner: { accountId: OTHER, displayName: "安娜" } }), score(INSIDE, "夾裡的曲子", { folderId: INNER })],
    folders: [folder(ROOT, "樂團"), folder(INNER, "夏天", ROOT)],
    deleted: [{ id: GONE, title: "刪掉的", artist: null, deletedAt: new Date(2026, 0, 1).toISOString() }],
  };
  sent = [];
  asked = [];
  failing = new Set();
  answer = () => new Response(null, { status: 204 });
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    const path = new URL(String(input), "http://localhost").pathname;
    const method = init.method ?? "GET";
    if (method !== "GET") {
      sent.push(`${method} ${path}${typeof init.body === "string" ? ` ${init.body}` : ""}`);
      return answer();
    }
    asked.push(path);
    if (failing.has(path)) return refused("internal_error", 500);
    const answers: Record<string, unknown> = {
      "/api/scores": { scores: server.scores },
      "/api/folders": { folders: server.folders },
      "/api/scores/deleted": { scores: server.deleted },
      "/api/folders/deleted": { folders: [] },
    };
    return new Response(JSON.stringify(answers[path] ?? { code: "not_found" }), { status: path in answers ? 200 : 404, headers: { "Content-Type": "application/json" } });
  });
});
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function open(path: string): Promise<void> {
  app = createApp(RootApp);
  app.use(createPinia());
  // What the server refuses is told on the page, and thrown for the console besides.
  app.config.errorHandler = (failure) => {
    if (!(failure instanceof ApiError)) throw failure;
  };
  const session = useSessionStore();
  session.me = { accountId: ME, username: "miles", displayName: "米爾", isAdmin: false, mustChangePassword: false } as Me;
  vi.spyOn(session, "load").mockResolvedValue();
  app.use(router);
  await router.push(path);
  app.mount(document.body.appendChild(document.createElement("div")));
  await listed();
}
/** The page has what it asked for. */
const listed = () => vi.waitFor(() => expect(document.querySelector("main .waiting")).toBeNull());

const main = () => document.querySelector("main")!;
const items = () => [...main().querySelectorAll("[data-score], [data-folder]")].map((item) => item.getAttribute("data-score") ?? item.getAttribute("data-folder"));
const heading = () => main().querySelector("h1")!.textContent;
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>("button, a")].find((each) => each.getAttribute("aria-label") === name || each.textContent!.trim() === name)!;
const said = () => [...document.querySelectorAll(".toast")].map((toast) => toast.textContent).join();

/** Open an item's menu. */
async function menuOf(name: string): Promise<HTMLElement> {
  button(text.menuOf(name), main()).click();
  const menu = () => document.querySelector<HTMLElement>(`[role=menu][data-popover-open][aria-label="${text.menuOf(name)}"]`)!;
  await vi.waitFor(() => expect(menu()?.querySelector("[role=menuitem]")).toBeTruthy());
  return menu();
}
/** Press one of what is in an item's menu, and wait for its dialog. */
async function choose(name: string, action: string): Promise<void> {
  const item = button(action, await menuOf(name));
  expect(item, action).toBeTruthy();
  item.click();
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).not.toBeNull());
}
const dialog = () => document.querySelector<HTMLDialogElement>(DIALOG)!;
/** Press one of what is under "新增", and wait for its dialog. */
async function makeNew(what: string): Promise<void> {
  button(text.new).click();
  await vi.waitFor(() => expect(document.querySelector("[role=menu][data-popover-open]")).not.toBeNull());
  button(what, document.querySelector("[role=menu][data-popover-open]")!).click();
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).not.toBeNull());
}
/** Type into the first field of the dialog, and send its form. */
async function fill(value: string): Promise<void> {
  const field = dialog().querySelector("input")!;
  field.value = value;
  field.dispatchEvent(new Event("input"));
  await nextTick();
  field.form!.dispatchEvent(new Event("submit", { cancelable: true }));
}
/** A file chosen in the browser's own dialog. */
function chooseFile(): void {
  const picker = document.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(picker, "files", { configurable: true, value: [new File(["x"], "歌.gp")] });
  picker.dispatchEvent(new Event("change"));
}
/** Drag an item onto a place that takes one. */
function dragOnto(dragged: Element, target: Element): void {
  const fire = (on: Element, type: string) => on.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: { setData() {} }, relatedTarget: null }));
  fire(dragged, "dragstart");
  fire(target, "dragover");
  fire(target, "drop");
  fire(dragged, "dragend");
}

test("the first page suggests folders, then scores, as thumbnails until the list is chosen", async () => {
  await open("/");
  expect(heading()).toBe(strings.home.title);
  const sections = [...main().querySelectorAll("section")].map((section) => document.getElementById(section.getAttribute("aria-labelledby")!)!.textContent);
  expect(sections).toEqual([strings.home.suggestedFolders, strings.home.suggestedScores]);
  expect([...main().querySelectorAll("[data-view]")].map((each) => each.getAttribute("data-view"))).toEqual(["thumbnails", "thumbnails"]);
  main().querySelector<HTMLInputElement>("input[value=list]")!.click();
  await nextTick();
  expect([...main().querySelectorAll("[data-view]")].map((each) => each.getAttribute("data-view"))).toEqual(["list", "list"]);
  expect(items()).toHaveLength(5);
  // One link to each, and nothing that can be pressed within something that can be.
  expect(main().querySelectorAll("a a, a button, button a, button button")).toHaveLength(0);
});

test("my scores are mine and in no folder; a folder has all it holds under its path; the others' are apart", async () => {
  await open("/my-scores");
  expect([heading(), items()]).toEqual([text.pages.mine, [ROOT, MINE]]);
  await router.push(`/folders/${INNER}`);
  await listed();
  expect([heading(), items()]).toEqual(["夏天", [INSIDE]]);
  expect([...main().querySelectorAll(".breadcrumb-link")].map((step) => step.textContent)).toEqual([text.pages.mine, "樂團", "夏天"]);
  // A folder is in "my scores" at the side.
  expect(document.querySelector(".shell-sidebar [aria-current=page]")!.textContent).toBe(text.pages.mine);
  await router.push("/shared");
  await listed();
  expect([heading(), items()]).toEqual([text.pages.shared, [SHARED]]);
});

test("a folder that is none of mine is not found, in the frame", async () => {
  await open(`/folders/${GONE}`);
  await vi.waitFor(() => expect(heading()).toBe(text.folderNotFound.title));
  expect(document.querySelector(".shell-sidebar")).not.toBeNull();
});

test("the search of the bar goes to its page, which says how many it found", async () => {
  await open("/");
  const field = document.querySelector<HTMLInputElement>("[role=search] input")!;
  field.value = " 曲子 ";
  field.dispatchEvent(new Event("input"));
  field.form!.requestSubmit();
  await vi.waitFor(() => expect(heading()).toBe(text.pages.search));
  await listed();
  expect(router.currentRoute.value.query).toEqual({ q: "曲子" });
  expect(items()).toHaveLength(3);
  expect(main().querySelector("[role=status]")!.textContent).toBe(text.found("曲子", 3));
  await router.push("/recent");
  await nextTick();
  expect(field.value).toBe("");
});

test("a menu has what my role lets me do, and a new name is sent and said", async () => {
  await open("/my-scores");
  await choose("我的曲子", text.actions.rename);
  const field = dialog().querySelector("input")!;
  expect(field.value).toBe("我的曲子");
  field.value = "新的名字";
  field.dispatchEvent(new Event("input"));
  await nextTick();
  server.scores[0] = score(MINE, "新的名字");
  field.form!.dispatchEvent(new Event("submit", { cancelable: true }));
  await vi.waitFor(() => expect(said()).toContain(text.done.renamed("新的名字")));
  expect(sent).toEqual([`PATCH /api/scores/${MINE} {"title":"新的名字"}`]);
  expect(main().textContent).toContain("新的名字");

  await router.push("/shared");
  await listed();
  const menu = await menuOf("別人的曲子");
  expect([...menu.querySelectorAll("[role=menuitem]")].map((item) => item.textContent!.trim())).toEqual([text.actions.open, text.actions.move, text.actions.settings, text.actions.leave]);
});

test("what goes to the trash with a folder is said before it does", async () => {
  await open("/my-scores");
  await choose("樂團", text.actions.trash);
  expect(dialog().textContent).toContain(text.trash.folder("樂團", 1));
  button(text.trash.confirm, dialog()).click();
  await vi.waitFor(() => expect(sent).toEqual([`DELETE /api/folders/${ROOT}`]));
});

test("the dialog of moving starts where the item is and offers no folder a folder cannot go into", async () => {
  await open("/my-scores");
  await choose("我的曲子", text.actions.move);
  const submit = () => dialog().querySelector<HTMLButtonElement>(".move-item__submit")!;
  expect(submit().disabled).toBe(true);
  dialog().querySelector<HTMLElement>(`[data-move-into="${ROOT}"]`)!.click();
  await nextTick();
  expect(dialog().querySelector("[data-move-here]")).toBe(document.activeElement);
  expect(dialog().querySelector(`[data-move-into="${INNER}"]`)).not.toBeNull();
  submit().click();
  await vi.waitFor(() => expect(sent).toEqual([`PUT /api/scores/${MINE}/folder {"folderId":"${ROOT}"}`]));
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).toBeNull());
  await choose("樂團", text.actions.move);
  expect(dialog().querySelector("[data-move-into]")).toBeNull();
});

test("the trash opens nothing, says until when, restores and empties", async () => {
  await open("/trash");
  expect([heading(), items()]).toEqual([text.pages.trash, [GONE]]);
  expect(main().querySelector("a")).toBeNull();
  expect(main().textContent).toContain(text.until("2026/1/31"));
  button(text.actions.restore, await menuOf("刪掉的")).click();
  await vi.waitFor(() => expect(said()).toContain(text.done.restored("刪掉的")));
  button(text.emptyTrash).click();
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).not.toBeNull());
  expect(sent).toEqual([`POST /api/scores/${GONE}/restore`]);
  button(text.deleteForGood.confirm, dialog()).click();
  await vi.waitFor(() => expect(sent.at(-1)).toBe("DELETE /api/trash"));
});

test("an item is dragged onto a folder; a file is not taken", async () => {
  await open("/my-scores");
  const [target, dragged] = [main().querySelector(`[data-folder="${ROOT}"]`)!, main().querySelector(`[data-score="${MINE}"]`)!];
  const event = (type: string) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: { setData() {} }, relatedTarget: null });
  const fire = (on: Element, type: string) => on.dispatchEvent(event(type));
  // `dispatchEvent` is false once the default is prevented: that is how a place takes what is over it.
  expect(fire(target, "dragover")).toBe(true);
  fire(dragged, "dragstart");
  expect(fire(target, "dragover")).toBe(false);
  await nextTick();
  expect(target.classList.contains("card-into")).toBe(true);
  fire(target, "drop");
  fire(dragged, "dragend");
  await vi.waitFor(() => expect(said()).toContain(text.done.moved("我的曲子", "樂團")));
  expect(sent).toEqual([`PUT /api/scores/${MINE}/folder {"folderId":"${ROOT}"}`]);
});

test("the drawer has the pages, closes on the way to one, and gives the keyboard back to its button", async () => {
  await open("/");
  const toggle = document.querySelector<HTMLButtonElement>("[data-open-nav]")!;
  toggle.click();
  await vi.waitFor(() => expect(document.querySelector("[data-nav-drawer][open]")).not.toBeNull());
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  button(text.pages.recent, document.querySelector("[data-nav-drawer]")!).click();
  await vi.waitFor(() => expect(heading()).toBe(text.pages.recent));
  expect(document.querySelector("[data-nav-drawer][open]")).toBeNull();
  expect(document.activeElement).toBe(toggle);
});

test("a score of someone else's is never said to go to my scores, where it is not", async () => {
  server.scores[1] = { ...server.scores[1]!, folderId: ROOT };
  await open(`/folders/${ROOT}`);
  await choose("別人的曲子", text.actions.move);
  button(text.pages.shared, dialog()).click();
  await nextTick();
  const submit = () => dialog().querySelector<HTMLButtonElement>(".move-item__submit")!;
  expect([dialog().querySelector("[data-move-here]")!.textContent, submit().textContent]).toEqual([text.pages.shared, text.move.to(text.pages.shared)]);
  submit().click();
  await vi.waitFor(() => expect(said()).toContain(text.done.movedOut("別人的曲子")));
  expect(sent).toEqual([`PUT /api/scores/${SHARED}/folder {"folderId":null}`]);
});

test("nor when it is dragged onto the path; a score of mine is", async () => {
  server.scores = [score(MINE, "我的曲子", { folderId: ROOT }), { ...server.scores[1]!, folderId: ROOT }];
  await open(`/folders/${ROOT}`);
  const top = main().querySelector(".breadcrumb-item")!;
  dragOnto(main().querySelector(`[data-score="${SHARED}"]`)!, top);
  await vi.waitFor(() => expect(said()).toContain(text.done.movedOut("別人的曲子")));
  dragOnto(main().querySelector(`[data-score="${MINE}"]`)!, top);
  await vi.waitFor(() => expect(said()).toContain(text.done.moved("我的曲子", text.pages.mine)));
});

test("what is made in a folder goes there, and elsewhere at the top", async () => {
  await open(`/folders/${INNER}`);
  await makeNew(strings.home.newScore);
  await fill("新曲");
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatch(/^POST \/api\/scores \{"title":"新曲"/);
  expect(sent[0]).toContain(`"folderId":"${INNER}"`);
  await router.push("/my-scores");
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).toBeNull());
  await makeNew(strings.home.newScore);
  await fill("新曲");
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).not.toContain("folderId");
});

test("a file is chosen from the menu, and what is read of it goes in the folder", async () => {
  await open(`/folders/${INNER}`);
  const picked = vi.spyOn(document.querySelector<HTMLInputElement>("input[type=file]")!, "click").mockImplementation(chooseFile);
  await makeNew(text.importFile);
  expect(picked).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(button(strings.importScore.create, dialog()).hasAttribute("disabled")).toBe(false));
  button(strings.importScore.create, dialog()).click();
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatch(/^POST \/api\/scores\/import /);
  expect(sent[0]).toContain(`"folderId":"${INNER}"`);
});

test("a dialog goes with the page it was opened on", async () => {
  await open("/my-scores");
  for (const [what, title] of [
    [text.newFolder, text.newFolder],
    [strings.home.newScore, strings.newScore.title],
    [text.importFile, strings.importScore.title],
  ] as const) {
    await router.push(`/folders/${INNER}`);
    vi.spyOn(document.querySelector<HTMLInputElement>("input[type=file]")!, "click").mockImplementation(chooseFile);
    await makeNew(what);
    expect(dialog().textContent).toContain(title);
    router.back();
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/my-scores"));
    await vi.waitFor(() => expect(document.querySelector(DIALOG), title).toBeNull());
  }
});

test("the keyboard of a dialog that goes with its page goes to the name of the page that comes", async () => {
  await open("/my-scores");
  await router.push(`/folders/${INNER}`);
  await listed();
  await choose("夾裡的曲子", text.actions.rename);
  const field = dialog().querySelector("input")!;
  field.focus();
  router.back();
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(main().querySelector("h1")));
  expect(heading()).toBe(text.pages.mine);
});

test("one whose request is under way stays to say what came of it, and what it makes goes where it was asked for", async () => {
  await open("/my-scores");
  await router.push(`/folders/${INNER}`);
  await makeNew(text.newFolder);
  let refuse!: () => void;
  answer = () => new Promise((resolve) => (refuse = () => resolve(refused("limit_exceeded", 422))));
  await fill("新夾");
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  router.back();
  await vi.waitFor(() => expect(heading()).toBe(text.pages.mine));
  refuse();
  await vi.waitFor(() => expect(dialog().textContent).toContain(text.refused.tooManyFolders));
  await fill("新夾");
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).toBe(`POST /api/folders {"name":"新夾","parentId":"${INNER}"}`);
});

test("the keyboard goes to the name of a page whose link went with the last one, and stays on one that did not", async () => {
  await open("/my-scores");
  const follow = async (link: HTMLElement, to: string) => {
    link.focus();
    link.click();
    await vi.waitFor(() => expect(heading()).toBe(to));
  };
  await follow(button("樂團", main()), "樂團");
  await vi.waitFor(() => expect(document.activeElement).toBe(main().querySelector("h1")));
  await follow(button(text.pages.mine, main()), text.pages.mine);
  await vi.waitFor(() => expect(document.activeElement).toBe(main().querySelector("h1")));
  const side = button(text.pages.recent, document.querySelector(".shell-sidebar")!);
  await follow(side, text.pages.recent);
  await listed();
  expect(document.activeElement).toBe(side);
});

test("the tab is named by the page, or by the folder, and by the app alone outside the frame", async () => {
  await open("/my-scores");
  expect(document.title).toBe(strings.app.pageTitle(text.pages.mine));
  await router.push(`/folders/${INNER}`);
  await vi.waitFor(() => expect(document.title).toBe(strings.app.pageTitle("夏天")));
  await router.push("/phrases");
  await vi.waitFor(() => expect(document.title).toBe(strings.app.pageTitle(strings.home.phrases)));
  await router.push("/nowhere");
  await vi.waitFor(() => expect(document.title).toBe(strings.app.name));
});

test("a folder that is not in the lists is asked for before it is said to be missing", async () => {
  await open("/");
  server.folders.push(folder(GONE, "還原的"));
  await router.push(`/folders/${GONE}`);
  await nextTick();
  expect(heading()).toBe(text.pages.folder);
  await vi.waitFor(() => expect(heading()).toBe("還原的"));
});

test("the lists are asked for with another search, and when the tab is looked at again", async () => {
  await open("/search?q=a");
  server.scores.push(score(GONE, "banana"));
  await router.push("/search?q=banana");
  await vi.waitFor(() => expect(items()).toEqual([GONE]));
  asked = [];
  document.dispatchEvent(new Event("visibilitychange"));
  // Not the trash, which no page has shown.
  await vi.waitFor(() => expect(asked).toEqual(["/api/scores", "/api/folders"]));
});

test("a folder that is none of mine stays not found while the lists are asked for again", async () => {
  await open(`/folders/${GONE}`);
  expect(heading()).toBe(text.folderNotFound.title);
  const link = main().querySelector<HTMLElement>("a")!;
  link.focus();
  asked = [];
  document.dispatchEvent(new Event("visibilitychange"));
  await nextTick();
  expect(heading()).toBe(text.folderNotFound.title);
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await nextTick();
  expect(document.activeElement).toBe(link);
});

test("another search starts at its top, the same page where it was", async () => {
  await open("/search?q=a");
  await nextTick();
  scrolls = 0;
  await router.push("/search?q=a#main");
  await nextTick();
  expect(scrolls).toBe(0);
  await router.push("/search?q=b");
  await vi.waitFor(() => expect(scrolls).toBe(1));
});

test("what is shared with me says by whom and when, the last one first, in an order of its own", async () => {
  const at = (day: number) => new Date(2025, 0, day, 12).toISOString();
  const theirs = { role: "viewer", owner: { accountId: OTHER, displayName: "安娜" } } as const;
  server.scores = [score(MINE, "乙", { ...theirs, updatedAt: at(9), addedAt: at(1) }), score(SHARED, "甲", { ...theirs, updatedAt: at(8), addedAt: at(3) }), score(INSIDE, "丙", { ...theirs, updatedAt: at(7), addedAt: at(2) })];
  await open("/shared");
  expect(items()).toEqual([SHARED, INSIDE, MINE]);
  expect(main().querySelector(`[data-score="${SHARED}"]`)!.textContent).toContain(text.reasons.shared("2025年1月3日", "安娜"));
  const orders = () => [...main().querySelectorAll<HTMLOptionElement>("select[name=library-sort] option")].map((option) => option.textContent!.trim());
  expect(orders()).toEqual([text.sorts.shared, text.sorts.name, text.sorts.newest]);

  main().querySelector<HTMLInputElement>("input[value=list]")!.click();
  await nextTick();
  expect([...main().querySelectorAll("thead th")].map((each) => each.textContent!.trim())).toEqual([text.columns.name, text.columns.owner, text.columns.shared, text.columns.actions]);
  expect([...main().querySelectorAll(`[data-score="${SHARED}"] td`)].slice(0, 2).map((cell) => cell.textContent)).toEqual(["安娜", "2025年1月3日"]);
  button(text.columns.shared, main()).click();
  await nextTick();
  expect(items()).toEqual([MINE, INSIDE, SHARED]);
  // The order a heading was turned to has its name too.
  expect(orders()).toEqual([text.sorts.shared, text.sorts.name, text.sorts.newest, text.sorts.sharedOldest]);
  await router.push("/my-scores");
  await listed();
  expect(main().querySelector<HTMLSelectElement>("select[name=library-sort]")!.selectedOptions[0]!.textContent!.trim()).toBe(text.sorts.newest);
});

test("the open folder has its menu beside its name; in the trash, it gives way to the folder it was in", async () => {
  await open("/my-scores");
  await router.push(`/folders/${INNER}`);
  await listed();
  const menu = await menuOf("夏天");
  expect([...menu.querySelectorAll("[role=menuitem]")].map((item) => item.textContent!.trim())).toEqual([text.actions.rename, text.actions.move, text.actions.trash]);
  button(text.actions.trash, menu).click();
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).not.toBeNull());
  answer = () => {
    server.folders = server.folders.filter((each) => each.id !== INNER);
    return new Response(null, { status: 204 });
  };
  const names: (string | null)[] = [];
  const watching = new MutationObserver(() => names.push(heading()));
  watching.observe(main(), { childList: true, subtree: true, characterData: true });
  button(text.trash.confirm, dialog()).click();
  await vi.waitFor(() => expect(said()).toContain(text.done.trashed("夏天")));
  watching.disconnect();
  expect([heading(), router.currentRoute.value.path]).toEqual(["樂團", `/folders/${ROOT}`]);
  expect(names).not.toContain(text.folderNotFound.title);
  await vi.waitFor(() => expect(document.activeElement).toBe(main().querySelector("h1")));

  button(text.actions.trash, await menuOf("樂團")).click();
  await vi.waitFor(() => expect(document.querySelector(DIALOG)).not.toBeNull());
  button(text.trash.confirm, dialog()).click();
  await vi.waitFor(() => expect(heading()).toBe(text.pages.mine));
});

test("a folder whose lists cannot be had is not called my scores, and what is made there goes into it", async () => {
  failing.add("/api/folders");
  await open(`/folders/${INNER}`);
  await vi.waitFor(() => expect(main().querySelector("[role=alert]")).not.toBeNull());
  expect(heading()).toBe(text.pages.folder);
  await makeNew(text.newFolder);
  await fill("新夾");
  await vi.waitFor(() => expect(sent).toEqual([`POST /api/folders {"name":"新夾","parentId":"${INNER}"}`]));
});

test("the order is chosen from a list, or by the headings of the table; folders stay first", async () => {
  const at = (day: number) => new Date(2025, 0, day, 12).toISOString();
  const [B, D] = [OTHER, GONE];
  server.scores = [score(MINE, "一", { updatedAt: at(1) }), score(B, "二", { updatedAt: at(2) })];
  server.folders = [{ ...folder(ROOT, "一夾"), updatedAt: at(3) }, { ...folder(D, "二夾"), updatedAt: at(4) }];
  await open("/my-scores");
  expect(items()).toEqual([D, ROOT, B, MINE]);
  const select = main().querySelector<HTMLSelectElement>("select[name=library-sort]")!;
  select.selectedIndex = [...select.options].findIndex((option) => option.textContent!.trim() === text.sorts.name);
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await nextTick();
  expect(items()).toEqual([ROOT, D, MINE, B]);

  main().querySelector<HTMLInputElement>("input[value=list]")!.click();
  await nextTick();
  const sorts = () => [...main().querySelectorAll("thead th")].map((each) => each.getAttribute("aria-sort"));
  expect(sorts()).toEqual(["ascending", null, null, null]);
  const press = async (heading: string) => {
    button(heading, main().querySelector("thead")!).click();
    await nextTick();
  };
  await press(text.columns.name);
  expect([items(), sorts()]).toEqual([[D, ROOT, B, MINE], ["descending", null, null, null]]);
  await press(text.columns.name);
  expect(items()).toEqual([ROOT, D, MINE, B]);
  await press(text.columns.updated);
  expect([items(), sorts()]).toEqual([[D, ROOT, B, MINE], [null, null, "descending", null]]);
});

test("a score is left, and one in the trash is deleted for good, once asked", async () => {
  await open("/shared");
  await choose("別人的曲子", text.actions.leave);
  expect(sent).toEqual([]);
  button(strings.settings.members.leave.confirm, dialog()).click();
  await vi.waitFor(() => expect(said()).toContain(text.done.left("別人的曲子")));
  await router.push("/trash");
  await listed();
  await choose("刪掉的", text.actions.deleteForGood);
  button(text.deleteForGood.confirm, dialog()).click();
  await vi.waitFor(() => expect(said()).toContain(text.done.deletedForGood("刪掉的")));
  expect(sent).toEqual([`POST /api/scores/${SHARED}/leave`, `DELETE /api/scores/deleted/${GONE}`]);
});
