// The thumbnails of the library (docs/spec/library.md, 2.1), all pages together: which are drawn,
// one after the other, and the pictures kept. ScorePreview.vue is one of them on a page.
import { scorePreview } from "@studio/contracts";
import type { ScoreJSON } from "@studio/score-model";
import type { ScoreColors } from "@studio/score-render";
import { type ShallowRef, shallowRef } from "vue";

import { ApiError, get } from "./api";
import { followTheme, scoreFontOf } from "./scoreColors";
import { fontDirectory } from "./served";

/** A score as it was at a time: another `updatedAt` is another picture. */
export interface PreviewOf {
  id: string;
  updatedAt: string;
}

/** What the pictures are drawn in; the same `name` is the same picture. */
export interface PreviewTheme {
  name: string;
  colors: ScoreColors;
  textFont: string;
}

export interface PreviewSource {
  /** The start of a score; null when the server cannot read it. */
  read(id: string): Promise<ScoreJSON | null>;
  /** Its picture, as markup; null when there is nothing to draw, or it cannot be drawn. Rejects for what may pass. */
  draw(score: ScoreJSON, theme: PreviewTheme): Promise<string | null>;
}

/** Told the picture, or null for a score that has none. Not told of a failure: what is shown stays. */
type Told = (picture: string | null) => void;

export interface Previews {
  /**
   * Ask for a picture: told at once when it is kept, else when its turn has come. Returns what
   * drops the question; one nobody asks any more is not drawn.
   */
  ask(of: PreviewOf, theme: PreviewTheme, told: Told): () => void;
  /** Try again at once what waits after a failure: the network is back. */
  retry(): void;
  /** Forget the pictures and the questions: another account is here. */
  clear(): void;
}

/** What is kept, that looked at last: how many scores, and how many characters of markup in all. */
const KEPT = { scores: 200, length: 20_000_000 };
/** How many scores are read from the server before their turn, so that the drawing does not wait for each. */
const READ_AHEAD = 4;
/** How long a read or a drawing may take, in milliseconds: one that never ends would hold up the others. */
const TIME_LIMIT = 15_000;
/** How long after each failure it is tried again, in milliseconds; after the last only when told to. */
const RETRY_AFTER = [2_000, 15_000];

interface Kept {
  updatedAt: string;
  /** The start of the score, read once for its pictures in every theme. */
  score: Promise<ScoreJSON | null>;
  /** In the theme asked for last. */
  picture?: { theme: string; markup: string | null };
}

/** A picture cards are waiting for. */
interface Question {
  key: string;
  of: PreviewOf;
  theme: PreviewTheme;
  asking: Set<Told>;
  /** What is kept of its score, from when its read has begun; read once, however long it waits. */
  entry?: Kept | undefined;
  /** The start of its score, once it has come: it can be drawn. */
  score?: ScoreJSON | null | undefined;
  failures: number;
  /** After a failure it stands aside, until it is tried again. */
  aside: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

function inTime<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("a preview took too long")), TIME_LIMIT);
    void work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** The server's own no (the score deleted, the member removed): the same if asked again now. */
const isRefusal = (failure: unknown) => failure instanceof ApiError && failure.status < 500 && failure.status !== 429;

export function createPreviews(source: PreviewSource, limit = KEPT): Previews {
  /** By the id of the score, the one looked at last at the end. */
  const kept = new Map<string, Kept>();
  /** The one asked for first at the front. */
  const queue = new Map<string, Question>();
  let drawing = false;

  /** Keep it as the one looked at last, and no more than the limit of the others. */
  function keep(id: string, entry: Kept): void {
    kept.delete(id);
    kept.set(id, entry);
    let [scores, length] = [0, 0];
    for (const [each, { picture }] of [...kept].reverse()) {
      scores += 1;
      length += picture?.markup?.length ?? 0;
      if (each !== id && (scores > limit.scores || length > limit.length)) kept.delete(each);
    }
  }

  /** What is kept of the score as it was then, read now when nothing is. */
  function keptOf({ id, updatedAt }: PreviewOf): Kept {
    const known = kept.get(id);
    const entry = known?.updatedAt === updatedAt ? known : { updatedAt, score: inTime(source.read(id)) };
    keep(id, entry);
    return entry;
  }

  const isAsked = (question: Question) => queue.get(question.key) === question;

  function failed(question: Question, failure: unknown): void {
    if (!isAsked(question)) return;
    if (isRefusal(failure)) {
      queue.delete(question.key);
      return;
    }
    question.entry = question.score = undefined;
    question.aside = true;
    const wait = RETRY_AFTER[question.failures++];
    if (wait !== undefined) question.timer = setTimeout(() => again(question), wait);
  }

  /** Put one that stands aside at the back of the queue. */
  function again(question: Question): void {
    clearTimeout(question.timer);
    if (!isAsked(question) || !question.aside) return;
    question.aside = false;
    queue.delete(question.key);
    queue.set(question.key, question);
    soon();
  }

  async function read(question: Question): Promise<void> {
    const { of } = question;
    const entry = (question.entry = keptOf(of));
    try {
      question.score = await entry.score;
    } catch (failure) {
      // Not had: read again the next time.
      if (kept.get(of.id) === entry) kept.delete(of.id);
      failed(question, failure);
    }
    next();
  }

  async function draw(question: Question, entry: Kept, score: ScoreJSON | null): Promise<void> {
    const { key, of, theme, asking } = question;
    drawing = true;
    try {
      // Drawn already for one who left while it was, and asks again.
      if (entry.picture?.theme !== theme.name) {
        entry.picture = { theme: theme.name, markup: score && (await inTime(source.draw(score, theme))) };
        // Not when forgotten meanwhile.
        if (kept.get(of.id) === entry) keep(of.id, entry);
      }
      if (isAsked(question)) {
        queue.delete(key);
        for (const told of asking) told(entry.picture.markup);
      }
    } catch (failure) {
      failed(question, failure);
    }
    drawing = false;
    next();
  }

  /** Read the first of the queue, and draw the first of them that has come, one at a time. */
  function next(): void {
    const first = [...queue.values()].filter(({ aside }) => !aside).slice(0, READ_AHEAD);
    for (const question of first) if (!question.entry) void read(question);
    if (drawing) return;
    for (const question of first) {
      if (question.entry && question.score !== undefined) return void draw(question, question.entry, question.score);
    }
  }

  /** After the other cards of the page have asked, or left: those who stay are read together. */
  const soon = () => void Promise.resolve().then(next);

  return {
    ask(of, theme, told) {
      const { id, updatedAt } = of;
      const entry = kept.get(id);
      if (entry?.updatedAt === updatedAt && entry.picture?.theme === theme.name) {
        keep(id, entry);
        told(entry.picture.markup);
        return () => {};
      }
      const key = `${id} ${updatedAt} ${theme.name}`;
      const question = queue.get(key) ?? { key, of: { id, updatedAt }, theme, asking: new Set(), failures: 0, aside: false };
      question.asking.add(told);
      queue.set(key, question);
      again(question);
      soon();
      return () => {
        question.asking.delete(told);
        if (question.asking.size > 0 || !isAsked(question)) return;
        clearTimeout(question.timer);
        queue.delete(key);
        soon();
      };
    },
    retry() {
      for (const question of [...queue.values()]) again(question);
    },
    clear() {
      for (const { timer } of queue.values()) clearTimeout(timer);
      queue.clear();
      kept.clear();
    },
  };
}

/** Once the browser has nothing more urgent to do. */
function idle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => resolve(), { timeout: 500 });
    else setTimeout(resolve, 0); // Safari
  });
}

/** The thumbnails of this tab. alphaTab is loaded with the first one drawn, not with the page. */
export const previews = createPreviews({
  read: async (id) => (await get(`/api/scores/${id}/preview`, scorePreview)).score,
  async draw(score, { colors, textFont }) {
    const { drawPreview } = await import("@studio/score-render");
    await idle();
    return drawPreview(score, { fontDirectory: fontDirectory(), colors, textFont });
  },
});
window.addEventListener("online", () => previews.retry());

let theme: ShallowRef<PreviewTheme> | undefined;

/** The theme the page has now, followed from the first thumbnail on. */
export function previewTheme(): PreviewTheme {
  if (!theme) {
    followTheme(
      {
        setColors(colors) {
          const textFont = scoreFontOf(document.body);
          const now = { name: JSON.stringify([textFont, colors]), colors, textFont };
          if (!theme) theme = shallowRef(now);
          else if (theme.value.name !== now.name) theme.value = now;
        },
      },
      document.body,
    );
  }
  return theme!.value;
}

/** How far from what is on the screen a card is drawn already. */
const NEAR = "400px 0px";
const watched = new WeakMap<Element, (near: boolean) => void>();
let observer: IntersectionObserver | undefined;

/** Tell when an element comes near what is on the screen, and when it leaves it. Returns what stops telling. */
export function watchNear(element: Element, told: (near: boolean) => void): () => void {
  // Without it (jsdom) nothing is near: nothing is drawn.
  if (typeof IntersectionObserver === "undefined") return () => {};
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) watched.get(target)?.(isIntersecting);
    },
    // `scrollMargin` for a page scrolled inside an element: a browser without it draws the cards as they show.
    { rootMargin: NEAR, scrollMargin: NEAR },
  );
  watched.set(element, told);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer?.unobserve(element);
  };
}
