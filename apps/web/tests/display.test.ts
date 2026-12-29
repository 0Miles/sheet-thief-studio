// The parts a member chose to see, and the view, as this browser keeps them (docs/spec/views.md, sections 1, 6 and 7).
import { beforeEach, expect, test, vi } from "vitest";

import { hiddenBut, loadNarrowParts, loadViewing, saveNarrowParts, saveViewing, shownParts } from "../src/display";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test("the narrow Read view shows the first part, then those chosen, in the score's order, as far as they are still there", () => {
  expect(loadNarrowParts("s", ["a", "b", "c"])).toEqual(["a"]);
  saveNarrowParts("s", ["c", "b"]);
  expect(loadNarrowParts("s", ["a", "b", "c"])).toEqual(["b", "c"]);
  expect(loadNarrowParts("s", ["a", "c"])).toEqual(["c"]);
  expect(loadNarrowParts("s", ["a"])).toEqual(["a"]);
  expect(loadNarrowParts("s", [])).toEqual([]);
  expect(loadNarrowParts("other", ["a", "b"])).toEqual(["a"]);
});

test("the one part a page of before stored is still the one shown", () => {
  localStorage.setItem("studio.narrowPart.s", JSON.stringify("b"));
  expect(loadNarrowParts("s", ["a", "b"])).toEqual(["b"]);
  localStorage.setItem("studio.narrowPart.s", JSON.stringify({ odd: 1 }));
  expect(loadNarrowParts("s", ["a", "b"])).toEqual(["a"]);
});

test("the parts chosen are kept as those hidden: one added later is shown, one deleted stays hidden for an undo", () => {
  const hidden = hiddenBut(["a", "b", "c"], ["b"], ["gone", "b"]);
  expect(hidden).toEqual(["gone", "a", "c"]);
  expect(shownParts(["a", "b", "c", "new"], hidden)).toEqual(["b", "new"]);
});

test("the Read view chosen for a score is this tab's, for that score, until it is left; storage blocked, it holds for the page only", () => {
  saveViewing("s", true);
  expect([loadViewing("s"), loadViewing("other"), localStorage.length]).toEqual([true, false, 0]);
  saveViewing("s", false);
  expect(loadViewing("s")).toBe(false);
  const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(() => saveViewing("s", true)).not.toThrow();
  blocked.mockRestore();
});
