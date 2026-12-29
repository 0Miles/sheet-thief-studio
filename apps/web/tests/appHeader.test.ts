// The bar at the top of every page (docs/spec/library.md, section 1): where it has the search of the
// library, and where the pages are then.
import type { Me } from "@studio/contracts";
import { createPinia } from "pinia";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type App, createApp, h, nextTick } from "vue";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

import AppHeader from "../src/components/AppHeader.vue";
import { useSessionStore } from "../src/stores/session";
import { strings } from "../src/strings";
import { stubPopups } from "./popups";

const { home, header, library } = strings;
let app: App | null = null;
let router: Router;

beforeEach(stubPopups);
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
});

async function mount(props: { framed?: boolean; search?: boolean }, me: Partial<Me> | null, path = "/scores/1"): Promise<void> {
  const page = { render: () => null };
  router = createRouter({
    history: createMemoryHistory(),
    routes: [...["home", "phrases", "admin", "account", "login", "search"].map((name) => ({ path: name === "home" ? "/" : `/${name}`, name, component: page })), { path: "/scores/:id", component: page }],
  });
  await router.push(path);
  app = createApp({ render: () => h(AppHeader, props) });
  app.use(createPinia());
  useSessionStore().me = me === null ? null : ({ accountId: "a", username: "miles", displayName: "米爾", isAdmin: false, mustChangePassword: false, ...me } as Me);
  app.use(router);
  app.mount(document.body.appendChild(document.createElement("div")));
}

const field = () => document.querySelector<HTMLInputElement>("header input[type=search]");
const nav = () => document.querySelector("header nav");
async function menu(): Promise<string[]> {
  document.querySelector<HTMLElement>("[data-account]")!.click();
  await vi.waitFor(() => expect(document.querySelector("[role=menuitem]")).not.toBeNull());
  return [...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent!.trim());
}
async function searchFor(words: string): Promise<void> {
  field()!.value = words;
  field()!.dispatchEvent(new Event("input"));
  await nextTick();
  field()!.form!.dispatchEvent(new Event("submit", { cancelable: true }));
}

test("on a score's page the search takes the place of the pages, which are in the menu", async () => {
  await mount({ search: true }, { isAdmin: true });
  expect(field()!.getAttribute("aria-label")).toBe(library.search);
  expect(nav()).toBeNull();
  expect(await menu()).toEqual([home.title, home.phrases, header.admin, header.account, header.logout]);
});

test("the menu of a score's page has the admin's page for admins only", async () => {
  await mount({ search: true }, {});
  expect(await menu()).toEqual([home.title, home.phrases, header.account, header.logout]);
});

test("in the frame of the library the search is there, and the menu leaves the pages to its side", async () => {
  await mount({ framed: true }, { isAdmin: true });
  expect(field()).not.toBeNull();
  expect(nav()).toBeNull();
  expect(await menu()).toEqual([header.account, header.logout]);
});

test("any other page keeps the links to the pages, and has no search", async () => {
  await mount({}, {});
  expect(field()).toBeNull();
  expect([...nav()!.querySelectorAll("a")].map((link) => link.textContent)).toEqual([home.title, home.phrases]);
});

test("a guest has neither search nor pages, and one who must change the password first only logs out", async () => {
  await mount({ search: true }, null);
  expect(field()).toBeNull();
  expect(nav()).toBeNull();
  expect(document.querySelector("[data-account]")).toBeNull();
  // The name stays, on a phone too: nothing has its place.
  expect(document.querySelector(".app-header--search")).toBeNull();
  app!.unmount();
  await mount({ search: true }, { mustChangePassword: true });
  expect(field()).toBeNull();
  expect(nav()).toBeNull();
  expect(await menu()).toEqual([header.logout]);
});

test("a search from a score opens the page of what was found; one of nothing but spaces stays", async () => {
  await mount({ search: true }, {});
  await searchFor("   ");
  await nextTick();
  expect(router.currentRoute.value.path).toBe("/scores/1");
  await searchFor("  autumn ");
  await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe("/search?q=autumn"));
});
