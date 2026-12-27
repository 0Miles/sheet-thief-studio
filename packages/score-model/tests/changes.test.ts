// What a transaction is told to have changed (`observeScore`), whoever made it and however: the
// bars whose content did, or the structure of the score. The same for a member's own commands, one
// after the other: navigation.test.ts.
import { expect, test } from "vitest";
import * as Y from "yjs";

import { deleteSelection, observeScore, partsOf, type ScoreChange, setTempo, setTitle, writeBeat } from "../src/index";
import { copyOf, editing, fret, HALF, QUARTER, wholeBars } from "./editing";
import { undoOf } from "./support";

/** What `observeScore` tells of a document from now on, and whose the transactions were. */
function told(doc: Y.Doc) {
  const changes: ScoreChange[] = [];
  const local: boolean[] = [];
  const stop = observeScore(doc, (change, transaction) => {
    changes.push(change);
    local.push(transaction.local);
  });
  return { changes, local, stop };
}

test("what another member did, and an undo, name the bars they changed as a command does", () => {
  const { doc, at, barIds } = editing({ bars: 3 });
  writeBeat(doc, at("0"), QUARTER, fret(1));
  const theirs = copyOf(doc);
  writeBeat(theirs, at("1/2", { bar: 1 }), QUARTER, fret(2));
  writeBeat(theirs, at("3/4", { bar: 1 }), HALF, fret(3));

  const undo = undoOf(doc);
  const { changes, local, stop } = told(doc);
  // All they did comes at once.
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(theirs));
  writeBeat(doc, at("0"), QUARTER, fret(5));
  undo.undo();
  // The second and third bars emptied, beat by beat.
  deleteSelection(doc, wholeBars(at("0", { bar: 1 }), at("0", { bar: 2 })), at("0", { bar: 1 }));
  stop();
  const [first, second, third] = barIds as [string, string, string];
  expect(changes).toEqual([
    { kind: "content", barIds: new Set([second, third]) },
    { kind: "content", barIds: new Set([first]) },
    { kind: "content", barIds: new Set([first]) },
    { kind: "content", barIds: new Set([second, third]) },
  ]);
  expect(local).toEqual([false, true, true, true]);
});

test("a change of the title or of a bar is one of structure, and so is one that comes with a change inside a bar; what changes nothing is not told", () => {
  const { doc, at, partIds } = editing();
  const { changes, stop } = told(doc);
  setTitle(doc, "Another");
  setTempo(doc, at("0"), 90);
  doc.transact(() => {
    writeBeat(doc, at("0"), QUARTER, fret(1));
    setTempo(doc, at("0"), 80);
  });
  // A bar's place in a part goes: not a change inside the bar.
  (partsOf(doc).get(partIds[0]!)!.get("content") as Y.Map<unknown>).delete(at("0").barId);
  expect(changes).toEqual(Array.from({ length: 4 }, () => ({ kind: "structure" })));
  doc.getMap("elsewhere").set("a", 1);
  doc.transact(() => {});
  expect(changes).toHaveLength(4);
  stop();
});
