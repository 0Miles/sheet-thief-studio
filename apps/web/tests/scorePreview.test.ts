// A thumbnail on the page (docs/spec/library.md, 2.1): asked for only near what is on the screen, in
// the theme the page has, and off the page again away from it.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type App, createApp, h, nextTick, reactive } from "vue";

import ScorePreview from "../src/components/ScorePreview.vue";
import { type PreviewOf, previews, type PreviewTheme } from "../src/previews";

/** The one observer of the tab, made with the first thumbnail; the test says what it sees. */
let observer: { tell: IntersectionObserverCallback; options: IntersectionObserverInit; watched: Set<Element> } | undefined;
vi.stubGlobal(
  "IntersectionObserver",
  class {
    watched = new Set<Element>();
    constructor(tell: IntersectionObserverCallback, options: IntersectionObserverInit) {
      observer = { tell, options, watched: this.watched };
    }
    observe(element: Element) {
      this.watched.add(element);
    }
    unobserve(element: Element) {
      this.watched.delete(element);
    }
  },
);
vi.stubGlobal("matchMedia", () => new EventTarget());

/** The pictures asked for and not dropped since. */
let asking: { of: PreviewOf; theme: PreviewTheme; told: (picture: string | null) => void }[];
let app: App;
let props: { id: string; updatedAt: string };

const root = () => document.querySelector(".score-preview")!;
const state = () => root().getAttribute("data-preview");

async function setNear(isIntersecting: boolean): Promise<void> {
  observer!.tell([{ target: root(), isIntersecting } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
  await nextTick();
}

async function tell(picture: string | null): Promise<void> {
  expect(asking).toHaveLength(1);
  asking[0]!.told(picture);
  await nextTick();
}

beforeEach(() => {
  asking = [];
  vi.spyOn(previews, "ask").mockImplementation((of, theme, told) => {
    const question = { of: { ...of }, theme, told };
    asking.push(question);
    return () => {
      asking = asking.filter((each) => each !== question);
    };
  });
  props = reactive({ id: "a", updatedAt: "1" });
  app = createApp({ render: () => h(ScorePreview, props, () => h("i", "icon")) });
  app.mount(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  app.unmount();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("nothing is asked for before the card is near; away from the screen the picture goes, and the question with it", async () => {
  await nextTick();
  expect(observer!.watched.has(root())).toBe(true);
  expect(observer!.options).toEqual({ rootMargin: "400px 0px", scrollMargin: "400px 0px" });
  await setNear(false);
  expect(previews.ask).not.toHaveBeenCalled();

  await setNear(true);
  expect(asking.map(({ of }) => of)).toMatchObject([{ id: "a", updatedAt: "1" }]);
  expect(state()).toBeNull();
  await tell("<svg></svg>");
  expect(state()).toBe("drawn");

  await setNear(false);
  expect(asking).toEqual([]);
  expect(state()).toBeNull();

  await setNear(true);
  const card = root();
  app.unmount();
  expect(asking).toEqual([]);
  expect(observer!.watched.has(card)).toBe(false);
});

test("the same score changed, or another theme, is asked for again and keeps its picture meanwhile; another score has none", async () => {
  await setNear(true);
  await tell("<svg></svg>");
  const before = asking[0]!.theme;

  document.body.style.fontFamily = "serif";
  document.documentElement.setAttribute("data-theme", "dark");
  await vi.waitFor(() => expect(asking[0]!.theme.name).not.toBe(before.name));
  expect(asking).toHaveLength(1);
  expect(asking[0]!.theme.textFont).toBe("serif");
  expect(state()).toBe("drawn");

  props.updatedAt = "2";
  await nextTick();
  expect(asking.map(({ of }) => of)).toMatchObject([{ id: "a", updatedAt: "2" }]);
  expect(state()).toBe("drawn");

  props.id = "b";
  await nextTick();
  expect(asking.map(({ of }) => of)).toMatchObject([{ id: "b", updatedAt: "2" }]);
  expect(state()).toBeNull();
});

test("a score with no picture, or whose picture never comes, keeps what is in its slot", async () => {
  const fallback = root().querySelector(".fallback")!;
  await setNear(true);
  expect(fallback.classList.contains("covered")).toBe(false);
  await tell(null);
  expect(state()).toBeNull();
  expect(fallback.classList.contains("covered")).toBe(false);
  expect(fallback.textContent).toBe("icon");
  await tell("<svg></svg>");
  expect(fallback.classList.contains("covered")).toBe(true);
});

test("what waits after a failure is tried again when the network is back", () => {
  const retry = vi.spyOn(previews, "retry");
  window.dispatchEvent(new Event("online"));
  expect(retry).toHaveBeenCalledOnce();
});
