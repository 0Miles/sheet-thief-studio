// A score stored in schema 1, the first published schema, opened in the page of today
// (docs/adr/0007; docs/spec/schema.md, section 9): its beats, a list then, stand at their places,
// the bar they left short is full, and it is typed in and stored as any score.
import * as Y from "yjs";

import { docV1, guitarV1 } from "../../../packages/score-model/tests/fixtures/scoreV1";
import { ADMIN, VIEWER } from "./environment";
import { allFull, cursorOf, drawn, loggedIn, openScore, pageErrors, press, scoreOf, seedScore, synced, written } from "./pages";
import { expect, test } from "./test";

test("a score of schema 1 opens with every note where it was, its bars full, and what is typed in it is kept", async ({ browser }) => {
  const triplet = { value: 8, dots: 0, tuplet: { actual: 3, normal: 2 } };
  const old = guitarV1([
    { id: "a", value: 4, dots: 1, dynamic: "mf", notes: { s6: { fret: 3 }, s1: { fret: 3 } } },
    { id: "b", value: 8, dots: 0, notes: { s2: { fret: 12, vibrato: true } } },
    { id: "c", ...triplet, notes: { s1: { fret: 1 } } },
    { id: "d", ...triplet, notes: { s1: { fret: 2 } } },
    { id: "e", ...triplet, notes: { s1: { fret: 4 } } },
  ]);
  const state = Buffer.from(Y.encodeStateAsUpdate(docV1({ ...old, title: "舊格式的譜" }))).toString("base64");
  const id = seedScore({ title: "舊格式的譜", owner: ADMIN.username, members: [{ username: VIEWER.username, role: "viewer" }], state, schemaVersion: 1 });
  const page = await loggedIn(browser, ADMIN);
  const errors = pageErrors(page);
  await openScore(page, id);
  // Not one the page is behind on.
  await expect(page.locator("[data-behind]")).toHaveCount(0);
  const beats = ["0 4. s1:3+s6:3", "3/8 8 s2:12", "1/2 8(3:2) s1:1", "7/12 8(3:2) s1:2", "2/3 8(3:2) s1:4"];
  let score = await scoreOf(page);
  expect(score.schemaVersion).toBe(2);
  expect(written(score, 0, 0)).toEqual(beats);
  expect(score.parts[0]!.content.b1!["0:0"]![0]).toMatchObject({ dynamic: "mf" });
  expect(score.parts[0]!.content.b1!["0:0"]![1]!.notes).toEqual({ s2: { fret: 12, vibrato: true } });
  await allFull(page);

  // On the rest of its last beat, which nobody wrote then nor now.
  await press(page, "End");
  expect(await cursorOf(page)).toMatchObject({ barId: "b1", at: "3/4" });
  await press(page, "Shift+Digit5", "7");
  expect(written(await scoreOf(page), 0, 0)).toEqual([...beats, "3/4 4 s1:7"]);
  await allFull(page);
  await synced(page);

  // Stored so: for the page opened again, and for another member.
  await page.reload();
  await drawn(page);
  score = await scoreOf(page);
  expect(written(score, 0, 0)).toEqual([...beats, "3/4 4 s1:7"]);
  const viewer = await loggedIn(browser, VIEWER);
  await openScore(viewer, id);
  expect(await scoreOf(viewer)).toEqual(score);
  expect(errors).toEqual([]);
});
