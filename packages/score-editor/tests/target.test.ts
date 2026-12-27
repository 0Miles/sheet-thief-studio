// What a mark, a panel or a text works on without a selection, which is what a page shows of it
// (docs/spec/commands.md, section 1): `EditorSession.target` and `EditorSession.tied`.
import { drawnBeatAt } from "@studio/score-model";
import { describe, expect, test } from "vitest";

import { member } from "./support";

describe("the beat worked on", () => {
  test("is the one just written, though the cursor went on, until the cursor is moved; in normal mode the cursor's", () => {
    const { session, type } = member({ parts: ["pitched"] });
    expect(session.target).toEqual(session.cursor);
    type("N C");
    expect(session.cursor!.at).toBe("1/4");
    expect(session.target).toMatchObject({ at: "0", line: session.cursor!.line });
    type("→");
    expect(session.target!.at).toBe(session.cursor!.at);
  });

  test("on a staff in input mode is on the note nearest, which is the one a mark goes on", () => {
    const { session, type, at, doc } = member({ parts: ["pitched"], given: "C5/4" });
    type("N");
    session.moveTo(at("0", { line: 0 }));
    expect(session.target!.line).toBe(3);
    type("Shift+S");
    expect(drawnBeatAt(doc, session.target!)?.rest).toBe(false);
  });

  test("is told of also when it changes and the cursor does not", () => {
    const { session, type, at } = member({ given: "s1=5/4" });
    let told = 0;
    session.onPresence(() => (told += 1));
    type("N");
    session.moveTo(at("1/4"));
    told = 0;
    // On a TAB the cursor stays on the fret typed: the beat worked on is the same one.
    type("7");
    expect(session.target).toEqual(session.cursor);
    expect(told).toBe(0);
  });

  test("is the tuplet once one is made, so that its button takes it out again, and a triplet just made is not made of the note before", () => {
    const { session, type, shown } = member({ parts: ["pitched"] });
    type("N C Ctrl+3");
    expect(shown()).toBe("C5/4 r/8t3 r/8t3 r/8t3 _/2 | ");
    expect(session.target!.at).toBe("1/4");
    expect(session.run({ effect: "removeTuplet" })).toBe(true);
    expect(shown()).toMatch(/^C5\/4 [_r]\/4 _\/2 \| $/);
  });
});

test("tied says whether T would untie, and never in input mode", () => {
  const { session, type } = member({ given: "s1=5/4 s1=5/4" });
  expect(session.tied).toBe(false);
  type("T");
  expect(session.tied).toBe(true);
  type("N");
  expect(session.tied).toBe(false);
  type("N T");
  expect(session.tied).toBe(false);
});
