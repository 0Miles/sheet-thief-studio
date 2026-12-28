// The ids and the ordering keys of bars and parts (docs/spec/schema.md, section 1). The model's own
// but `newId`.
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { customAlphabet, nanoid } from "nanoid";
import type * as Y from "yjs";

import { ordered } from "./schema";

/** A new id of a bar or a part (docs/spec/schema.md, section 1). */
export function newId(): string {
  return nanoid(10);
}

/** An id made of a text: the same for members who make the same at the same moment. */
export function idOf(text: string): string {
  const hashes = [0x811c9dc5, 0x9e3779b9].map((seed) => {
    let hash = seed;
    for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193 + 2 * seed);
    return (hash ^ (hash >>> 15)) >>> 0;
  });
  return hashes.map((hash) => hash.toString(36)).join("");
}

/** The ordering key of a bar or a part; null when it has none. */
export function orderOf(item: Y.Map<unknown> | undefined): string | null {
  const order = item?.get("order");
  return typeof order === "string" ? order : null;
}

/** The digits of an ordering key (fractional-indexing's base 62). */
const KEY_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const keySuffix = customAlphabet(KEY_DIGITS, 5);

/**
 * A key above `key` and below `upper`, ending in a random suffix: the keys fractional-indexing
 * makes between two keys are the same for everyone, so two members inserting at the same place
 * at once would make the same key, and no key lies between two equal keys. A suffix of five
 * base-62 digits makes that all but impossible. The fractional part of a key must not end in 0.
 * When `key` is a prefix of `upper` (`a1` below `a1Yx3pQ`, which is common: keys made between
 * suffixed keys often are), `key` and a suffix may reach past `upper`: a key between `key` and
 * `upper` is taken first, until the suffix fits.
 */
function withSuffix(key: string, upper: string | null): string {
  const suffix = keySuffix().replace(/0$/, "1");
  let base = key;
  // Each step at least one digit closer to `upper`, which has finitely many: a few at most.
  while (upper !== null && base + suffix >= upper) base = generateKeyBetween(base, upper);
  return base + suffix;
}

/**
 * Ordering keys for `count` items put right after the one at `index` of `order` (-1: first), the
 * ids of those of `all` in the score, in order (`ordered`), each with a random suffix (`withSuffix`)
 * so that no two members make the same key (docs/spec/schema.md, section 1). No other item's key is
 * changed.
 */
export function keysAfter(all: Y.Map<Y.Map<unknown>>, order: readonly string[], index: number, count: number): string[] {
  const [lower, upper] = boundsAfter(all, order, index);
  const keys = generateNKeysBetween(lower, upper, count);
  return keys.map((key, i) => withSuffix(key, keys[i + 1] ?? upper));
}

/**
 * The keys items put right after the one at `index` of `order` (-1: first) go between, as
 * `keysAfter` takes them: right before the next in the score, so after those taken out of it that
 * stand between. Equal keys sort by id; none lies strictly between them, so before an item whose key
 * the one before it shares (left by members who inserted before the suffix), the new ones go after
 * all of those.
 */
export function boundsAfter(all: Y.Map<Y.Map<unknown>>, order: readonly string[], index: number): [lower: string | null, upper: string | null] {
  const ids = ordered(all);
  const keyAt = (at: number) => orderOf(all.get(ids[at] as string));
  const next = order[index + 1];
  let end = next === undefined ? ids.length : ids.indexOf(next);
  const lower = end === 0 ? null : keyAt(end - 1);
  while (lower !== null && end < ids.length && keyAt(end) === lower) end++;
  return [lower, end < ids.length ? keyAt(end) : null];
}

/**
 * `count` ordering keys in a row, between `lower` and `upper` (none: from nothing), for items
 * written all at once (a restore, bars inserted or appended), in an interval of their own: a stem
 * made as `keysAfter` makes a first key (`withSuffix`: a key between the two and five random
 * digits), each key the stem followed by the fraction a key between "a0" and "a1" has, in order.
 * Every key of the run sorts after the stem and before any other stem, so two runs made at once
 * at the same place never mix. `keysAfter` itself would not do: each of its keys has a suffix of
 * its own, so two runs made at once would take turns (a0x, a0y, a1x, a1y…).
 */
export function keysOfARun(count: number, lower: string | null = null, upper: string | null = null): string[] {
  if (count === 0) return [];
  const stem = withSuffix(generateKeyBetween(lower, upper), upper);
  return generateNKeysBetween("a0", "a1", count).map((key) => stem + key.slice("a0".length));
}
