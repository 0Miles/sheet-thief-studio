// The bars and the parts of a score that are taken out of it (docs/spec/schema.md, section 1): a
// bar or a part deleted, or not in a version restored, stays in the document with all it holds,
// marked as out, so that it can come back whole, with what others wrote in it meanwhile. What reads
// the score goes through `InScore`, which leaves them out. Once they have been out long enough the
// server drops them (`dropTakenOut`, bars.ts).
import * as Y from "yjs";

/** The field of a bar or a part that holds its marks, by the id of the step that made each. */
export const OUT = "out";

/** How far the items of each client that says something in a bar or a part went, by client id: what a member had seen there. */
type Seen = Record<string, number>;

/** What a step said of a bar or a part. */
export interface OutMark {
  /** Whether it is out of the score; missing where a step was undone that had put it in: what the other marks say goes. */
  out?: boolean;
  /** When, in milliseconds: the last mark says how it is. */
  at: number;
  /** When undoing took it out, or its music was divided into other bars: what the member saw in it then. Anything else in it puts it back (`putBackWritten`). */
  seen?: Seen;
}

/** Whether a value of the document is a time: one that can be compared with any other, and written after. */
export const isTime = (at: unknown): at is number => Number.isSafeInteger(at);

/** The mark made last of those `counts` counts, and the id of its step: of two made at once the higher id. */
export function lastMark(marks: Iterable<[step: string, mark: unknown]>, counts: (mark: OutMark) => boolean = () => true): [step: string, mark: OutMark] | undefined {
  let last: [string, OutMark] | undefined;
  for (const [step, value] of marks) {
    const mark = value as OutMark | null;
    if (!isTime(mark?.at) || !counts(mark)) continue;
    if (last === undefined || mark.at > last[1].at || (mark.at === last[1].at && step > last[0])) last = [step, mark];
  }
  return last;
}

/** Whether marks say that what they are on is out of the score: none say it is in. */
export function saysOut(marks: Iterable<[step: string, mark: unknown]>): boolean {
  return lastMark(marks, ({ out }) => typeof out === "boolean")?.[1].out === true;
}

const marksOf = (item: unknown): Y.Map<unknown> | undefined => {
  const marks: unknown = item instanceof Y.Map ? item.get(OUT) : undefined;
  return marks instanceof Y.Map ? marks : undefined;
};

/** Whether a bar or a part of the document is in the score. */
export function isInScore(item: unknown): boolean {
  return !saysOut(marksOf(item) ?? []);
}

/**
 * Mark a bar or a part, for a step: a mark for each, so that of two steps made at once neither
 * hides what the other said, and one undone takes back only its own. In the transaction of the step.
 */
export function writeOutMark(item: Y.Map<unknown>, step: string, mark: Omit<OutMark, "at">): void {
  // Made with the bar or the part, so that no two members make it at once.
  if (marksOf(item) === undefined) item.set(OUT, new Y.Map());
  const marks = marksOf(item) as Y.Map<unknown>;
  // Later than those there, whatever the clocks of the members say.
  marks.set(step, { ...mark, at: Math.max(Date.now(), (lastMark(marks)?.[1].at ?? 0) + 1) } satisfies OutMark);
}

/** The bars or the parts that are in the score, by id: only to read. */
export class InScore<T> implements Iterable<[id: string, item: T]> {
  constructor(private readonly all: Y.Map<T>) {}

  get(id: string): T | undefined {
    const item = this.all.get(id);
    return isInScore(item) ? item : undefined;
  }

  has(id: string): boolean {
    return this.all.has(id) && isInScore(this.all.get(id));
  }

  keys(): string[] {
    return [...this].map(([id]) => id);
  }

  *[Symbol.iterator](): Generator<[id: string, item: T]> {
    for (const entry of this.all) if (isInScore(entry[1])) yield entry;
  }
}
