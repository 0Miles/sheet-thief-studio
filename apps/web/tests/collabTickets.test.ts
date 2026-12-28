// The tickets of a score's page (src/api.ts; docs/spec/routes.md, 3.3): the first one opens the
// score, which the library lists as opened then; those of the reconnections after it do not.
import { afterEach, expect, test, vi } from "vitest";

import { collabTickets } from "../src/api";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the score is said to be opened until a ticket is had, not when the page connects again", async () => {
  const sent: unknown[] = [];
  let up = false;
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit) => {
    sent.push([init.method, new URL(String(input), "http://localhost").pathname, JSON.parse(init.body as string)]);
    return new Response(JSON.stringify(up ? { ticket: "t", role: "editor" } : { code: "internal_error" }), { status: up ? 200 : 503 });
  });
  const ask = collabTickets("s1");
  const path = "/api/scores/s1/collab-ticket";
  await expect(ask()).rejects.toMatchObject({ status: 503 });
  up = true;
  expect(await ask()).toEqual({ ticket: "t", role: "editor" });
  await ask();
  expect(sent).toEqual([
    ["POST", path, { opening: true }],
    ["POST", path, { opening: true }],
    ["POST", path, { opening: false }],
  ]);
  // The page opened again opens the score again.
  await collabTickets("s1")();
  expect(sent.at(-1)).toEqual(["POST", path, { opening: true }]);
});
