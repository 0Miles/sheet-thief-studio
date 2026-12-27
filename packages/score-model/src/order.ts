// The ids and the ordering keys of bars and parts (docs/spec/schema.md, section 1). The model's own
// but `newId`.
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { customAlphabet, nanoid } from "nanoid";
import * as Y from "yjs";

/** A new id of a bar or a part (docs/spec/schema.md, section 1). */
export function newId(): string {
  return nanoid(10);
}

function orderOf(item: Y.Map<unknown> | undefined): string | null {
  return (item?.get("order") as string | undefined) ?? null;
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
 * ids of `map` in score order (`ordered`), each with a random suffix (`withSuffix`) so that no
 * two members make the same key (docs/spec/schema.md, section 1). No other item's key is
 * changed. Equal keys sort by id; none lies strictly between them, so after an item whose key the
 * next items share (left by members who inserted before the suffix), the new ones go after all
 * of those.
 */
export function keysAfter(map: Y.Map<Y.Map<unknown>>, order: readonly string[], index: number, count: number): string[] {
  const [lower, upper] = boundsAfter(map, order, index);
  const keys = generateNKeysBetween(lower, upper, count);
  return keys.map((key, i) => withSuffix(key, keys[i + 1] ?? upper));
}

/** The keys items put right after the one at `index` of `order` (-1: first) go between, as `keysAfter` takes them. */
export function boundsAfter(map: Y.Map<Y.Map<unknown>>, order: readonly string[], index: number): [lower: string | null, upper: string | null] {
  const keyAt = (at: number) => orderOf(map.get(order[at] as string));
  const lower = index < 0 ? null : keyAt(index);
  let end = index + 1;
  while (lower !== null && end < order.length && keyAt(end) === lower) end++;
  return [lower, end < order.length ? keyAt(end) : null];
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
