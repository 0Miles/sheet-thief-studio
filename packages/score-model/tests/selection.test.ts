// Selecting (docs/spec/commands.md, section 4), as MuseScore does: a stretch of time over a run of
// staves, every voice of them, over barlines and parts.
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";

import {
  allBars,
  beatsIn,
  type Cursor,
  deletePart,
  docToJson,
  extendSelection,
  makeTupletAt,
  movePart,
  placesOf,
  selectAll,
  selectBars,
  type Selection,
  selectedBarIds,
  selectionRange,
  setTimeSig,
  settleSelection,
  singlePartOf,
  toggleAnacrusis,
  writeBeat,
  deleteSelection,
  moveByStaff,
} from "../src/index";
import { type Editing, editing, fret, HALF, over, QUARTER, typeNotes, wholeBars, WHOLE } from "./editing";
import { transactionsOf } from "./support";

/** A guitar, a keyboard on two staves and drums, over three bars; the guitar's first bar full of quarters. */
function band() {
  const made = editing({ parts: ["fretted", "grand", "percussion"], bars: 3 });
  typeNotes(made.doc, made.at("0"), [1, 2, 3, 4].map((number) => fret(number)));
  return made;
}

/** What a selection covers in short: the staves as "part:staff", then "bar:from–bar:to". */
function covered({ doc, barIds, partIds }: Editing, selection: Selection): string | null {
  const range = selectionRange(doc, selection);
  if (range === null) return null;
  const staves = range.staves.map(({ partId, staff }) => `${partIds.indexOf(partId)}:${staff}`).join(" ");
  const [from, to] = [range.from, range.to].map(({ barId, at }) => `${barIds.indexOf(barId)}:${at}`);
  return `${staves} | ${from}–${to}`;
}

test("everything selected is every bar of every staff that is drawn, and nothing in a score with no part", () => {
  const made = band();
  expect(covered(made, selectAll(made.doc)!)).toBe("0:0 1:0 1:1 2:0 | 0:0–2:1");
  expect(selectAll(new Y.Doc())).toBeNull();
});

describe("extending", () => {
  test("Shift with an arrow starts at the cursor and goes to where it moved, over barlines, either way", () => {
    const { at } = band();
    const one = extendSelection(null, at("1/2"), at("3/4"), "beat");
    expect(one).toEqual(over(at("1/2"), at("3/4")));
    const two = extendSelection(one, at("3/4"), at("0", { bar: 1 }), "beat");
    expect(two).toEqual(over(at("1/2"), at("0", { bar: 1 })));
    // The anchor stays where it was, whatever side of it the cursor is on.
    expect(extendSelection(two, at("0", { bar: 1 }), at("0"), "beat")).toEqual(over(at("1/2"), at("0")));
  });

  test("to another staff, the anchor stays on its own", () => {
    const { at } = band();
    const down = extendSelection(over(at("0"), at("1/4")), at("1/4"), at("0", { part: 1 }), "beat");
    expect(down).toEqual(over(at("0"), at("0", { part: 1 })));
  });

  test("by whole bars it becomes a selection of bars, and stays one", () => {
    const { at } = band();
    const bars = extendSelection(over(at("1/4"), at("1/2")), at("1/2"), at("0", { bar: 1 }), "bar");
    expect(bars).toEqual(wholeBars(at("0"), at("0", { bar: 1 })));
    expect(extendSelection(bars, at("0", { bar: 1 }), at("0", { bar: 2 }), "beat")).toEqual(wholeBars(at("0"), at("0", { bar: 2 })));
    expect(extendSelection(null, at("1/4"), at("0", { bar: 1 }), "bar")).toEqual(bars);
  });

  test("a click where nothing is drawn selects the bar of its staff", () => {
    const { at } = band();
    expect(selectBars(at("1/4", { part: 1, voice: "1:0", line: 3 }))).toEqual(wholeBars(at("0", { part: 1, voice: "1:0" })));
  });
});

describe("what it covers", () => {
  test("beats: from the start of the earlier end to the end of what is drawn at the later one, whichever was first", () => {
    const made = band();
    const { at } = made;
    expect(covered(made, over(at("1/4"), at("1/2")))).toBe("0:0 | 0:1/4–0:3/4");
    expect(covered(made, over(at("1/2"), at("1/4")))).toBe("0:0 | 0:1/4–0:3/4");
    expect(covered(made, over(at("3/4"), at("3/4")))).toBe("0:0 | 0:3/4–0:1");
    // A whole-bar rest nobody wrote is drawn there.
    expect(covered(made, over(at("0", { bar: 1 }), at("3/4")))).toBe("0:0 | 0:3/4–1:1");
  });

  test("a rest nobody wrote counts as it is drawn, and so does a beat of a tuplet", () => {
    const made = editing();
    writeBeat(made.doc, made.at("0"), QUARTER, fret(1));
    makeTupletAt(made.doc, made.at("1/4"), QUARTER, 3);
    expect(covered(made, over(made.at("0"), made.at("1/2")))).toBe("0:0 | 0:0–0:1");
    expect(covered(made, over(made.at("0"), made.at("1/3")))).toBe("0:0 | 0:0–0:5/12");
  });

  test("bars: whole ones, as long as each is, a shorter one too", () => {
    const made = band();
    const { doc, at } = made;
    setTimeSig(doc, at("0", { bar: 2 }), null, { numerator: 3, denominator: 4 });
    expect(covered(made, wholeBars(at("1/4"), at("0", { bar: 2 })))).toBe("0:0 | 0:0–2:3/4");
    expect(selectedBarIds(doc, wholeBars(at("0", { bar: 2 }), at("0", { bar: 1 })))).toEqual(made.barIds.slice(1));
  });

  test("the staves from one end to the other, in the order of the score, every part between them whole", () => {
    const made = band();
    const { doc, at, partIds } = made;
    expect(covered(made, over(at("0", { part: 2 }), at("0")))).toBe("0:0 1:0 1:1 2:0 | 0:0–0:1");
    expect(covered(made, over(at("0", { part: 1, voice: "1:0" }), at("0", { part: 2 })))).toBe("1:1 2:0 | 0:0–0:1");
    // Two voices of one staff are one staff.
    expect(covered(made, over(at("0", { part: 1 }), at("0", { part: 1, voice: "0:1" })))).toBe("1:0 | 0:0–0:1");
    movePart(doc, partIds[2]!, partIds[0]!);
    expect(covered(made, over(at("0"), at("0", { part: 2 })))).toBe("0:0 2:0 | 0:0–0:1");
  });

  test("both ends at one time on two staves: up to the longer of what is drawn there", () => {
    const made = band();
    const { doc, at } = made;
    typeNotes(doc, at("0", { part: 1 }), [{ n60: {} }], HALF);
    expect(covered(made, over(at("0"), at("0", { part: 1 })))).toBe("0:0 1:0 | 0:0–0:1/2");
    expect(covered(made, over(at("0", { part: 1 }), at("0")))).toBe("0:0 1:0 | 0:0–0:1/2");
  });

  test("in a pickup bar nothing is drawn after the last beat: the place there ends the range where it is", () => {
    const made = editing();
    toggleAnacrusis(made.doc, made.at("0"));
    typeNotes(made.doc, made.at("0"), [fret(1), fret(2)]);
    expect(covered(made, over(made.at("0"), made.at("1/2")))).toBe("0:0 | 0:0–0:1/2");
  });

  test("whether it is in one part, whose music a phrase is saved from", () => {
    const { at, partIds } = band();
    expect(singlePartOf(over(at("0", { part: 1 }), at("0", { part: 1, voice: "1:0" })))).toBe(partIds[1]);
    expect(singlePartOf(wholeBars(at("0"), at("0", { part: 2 })))).toBeNull();
  });
});

test("the beats stored in it: by part, then bar, voice and position, those reading leaves out not among them", () => {
  const { doc, at, partIds, barIds, stored } = band();
  typeNotes(doc, at("0", { bar: 1 }), [fret(5)]);
  for (const voice of ["1:0", "0:1", "0:0"]) typeNotes(doc, at("0", { part: 1, voice }), [{ n60: {} }, { n62: {} }], HALF);
  writeBeat(doc, at("0", { bar: 1, part: 1 }), WHOLE, { n64: {} });
  stored().get("3/4")!.set("dots", 3);
  const seen = beatsIn(doc, over(at("1/2"), at("0", { bar: 1, part: 1, voice: "1:0" }))).map(({ partId, barId, voice, at: position }) => [partIds.indexOf(partId), barIds.indexOf(barId), voice, position].join(" "));
  expect(seen).toEqual(["0 0 0:0 1/2", "0 1 0:0 0", "1 0 0:0 1/2", "1 0 0:1 1/2", "1 0 1:0 1/2", "1 1 0:0 0"]);
  expect(beatsIn(doc, over(at("0", { bar: 2 }), at("0", { bar: 2 })))).toEqual([]);
});

describe("after a change", () => {
  test("each end stands on the place that holds its position; one nothing happened to is the same selection", () => {
    const { doc, at } = band();
    const selection = over(at("1/4"), at("3/4"));
    expect(settleSelection(doc, selection)).toBe(selection);
    expect(settleSelection(doc, wholeBars(at("0")))).toEqual(wholeBars(at("0")));
    writeBeat(doc, at("1/2"), HALF, fret(9));
    expect(settleSelection(doc, selection)).toEqual(over(at("1/4"), at("1/2")));
  });

  test("once a part or a bar it starts or ends on is gone, it is none; one between them gone, it goes on", () => {
    const { doc, at, partIds, barIds } = band();
    const parts = over(at("0"), at("0", { part: 2 }));
    const bars = wholeBars(at("0"), at("0", { bar: 2 }));
    deletePart(doc, partIds[1]!);
    allBars(doc).delete(barIds[1]!);
    expect(settleSelection(doc, parts)).toBe(parts);
    expect(selectionRange(doc, parts)!.staves).toEqual([
      { partId: partIds[0], staff: 0 },
      { partId: partIds[2], staff: 0 },
    ]);
    expect(selectedBarIds(doc, bars)).toEqual([barIds[0], barIds[2]]);
    deletePart(doc, partIds[2]!);
    allBars(doc).delete(barIds[2]!);
    for (const selection of [parts, bars]) {
      expect(settleSelection(doc, selection)).toBeNull();
      expect(selectionRange(doc, selection)).toBeNull();
      expect(selectedBarIds(doc, selection)).toEqual([]);
      expect(beatsIn(doc, selection)).toEqual([]);
    }
  });
});

test("whatever is written and selected, it covers the same in the document as in the score read from it, and asking writes nothing", () => {
  const place = fc.record({ bar: fc.nat(2), part: fc.nat(2), voice: fc.constantFrom("0:0", "0:1", "1:0", "1:1"), index: fc.nat(20) });
  const write = fc.record({ place, value: fc.constantFrom(1 as const, 2 as const, 4 as const, 8 as const), tuplet: fc.boolean() });
  fc.assert(
    fc.property(fc.array(write, { maxLength: 8 }), place, place, fc.boolean(), fc.boolean(), (writes, from, to, bars, pickup) => {
      const { doc, at } = editing({ parts: ["fretted", "grand", "percussion"], bars: 3 });
      if (pickup) toggleAnacrusis(doc, at("0"));
      const cursorOf = ({ bar, part, voice, index }: typeof from): Cursor => {
        const address = { bar, part, voice: part === 1 ? voice : "0:0" };
        const places = placesOf(doc, at("0", address));
        return at(places[index % places.length]!, address);
      };
      for (const { place: where, value, tuplet } of writes) {
        if (tuplet) makeTupletAt(doc, cursorOf(where), { value }, 3);
        else writeBeat(doc, cursorOf(where), { value }, {});
      }
      const transactions = transactionsOf(doc);
      const selection = bars ? wholeBars(cursorOf(from), cursorOf(to)) : over(cursorOf(from), cursorOf(to));
      const range = selectionRange(doc, selection);
      expect(range).not.toBeNull();
      expect(selectionRange(docToJson(doc), selection)).toEqual(range);
      expect(settleSelection(doc, selection)).toBe(selection);
      expect(transactions.count).toBe(0);
    }),
    { numRuns: 300 },
  );
});

describe("from staff to staff (Shift+↑, Shift+↓)", () => {
  test("the time selected stays, whatever is drawn on the staff the cursor comes to", () => {
    const made = band();
    const { doc, at } = made;
    writeBeat(doc, at("0", { part: 1, voice: "1:0" }), WHOLE, { n40: {} });
    // The first staff of the keyboard is empty, its second holds a whole note.
    const from = at("1/2");
    const one = moveByStaff(doc, from, 1);
    expect(one.at).toBe("0");
    const down = extendSelection(null, from, one, "staff");
    expect(covered(made, down)).toBe("0:0 1:0 | 0:1/2–0:3/4");
    expect(selectionRange(docToJson(doc), down)).toEqual(selectionRange(doc, down));
    expect(settleSelection(doc, down)).toEqual(down);
    const further = extendSelection(down, one, moveByStaff(doc, one, 1), "staff");
    expect(covered(made, further)).toBe("0:0 1:0 1:1 | 0:1/2–0:3/4");
    expect(covered(made, extendSelection(further, moveByStaff(doc, one, 1), from, "staff"))).toBe("0:0 | 0:1/2–0:3/4");
    deleteSelection(doc, down, from);
    expect(made.shown().split(" | ")[0]).toBe("s1=1/4 s1=2/4 r/4 s1=4/4");
  });

  test("a longer beat or rest that starts at that time in another voice of the staves come to does not make it longer", () => {
    const made = band();
    const { doc, at } = made;
    // The upper staff's second voice has a half, then a half rest that starts with the third quarter.
    typeNotes(doc, at("0", { part: 1 }), [{ n60: {} }, { n62: {} }, { n64: {} }, { n65: {} }]);
    writeBeat(doc, at("0", { part: 1, voice: "0:1" }), HALF, { n48: {} });
    writeBeat(doc, at("0", { part: 1, voice: "1:0" }), WHOLE, { n40: {} });
    const from = at("1/2");
    const upper = moveByStaff(doc, from, 1);
    const one = extendSelection(null, from, upper, "staff");
    expect(covered(made, one)).toBe("0:0 1:0 | 0:1/2–0:3/4");
    const lower = moveByStaff(doc, upper, 1);
    const two = extendSelection(one, upper, lower, "staff");
    expect(covered(made, two)).toBe("0:0 1:0 1:1 | 0:1/2–0:3/4");
    expect(selectionRange(docToJson(doc), two)).toEqual(selectionRange(doc, two));
  });

  test("a stretch of several beats stays as long, whichever end the cursor is on", () => {
    const made = band();
    const { doc, at } = made;
    for (const selection of [over(at("1/4"), at("1/2")), over(at("1/2"), at("1/4"))]) {
      const cursor = at(selection.kind === "beats" ? selection.focusAt : "0");
      expect(covered(made, extendSelection(selection, cursor, moveByStaff(doc, cursor, 1), "staff"))).toBe("0:0 1:0 | 0:1/4–0:3/4");
    }
  });

  test("a beat clicked on another staff is selected from its start", () => {
    const made = band();
    const { at } = made;
    expect(covered(made, extendSelection(null, at("1/2"), at("0", { part: 1 }), "beat"))).toBe("0:0 1:0 | 0:0–0:3/4");
  });

  test("once the beats the time was told by are gone, the end is at what is drawn on its own staff", () => {
    const made = band();
    const { doc, at } = made;
    const down = extendSelection(null, at("1/2"), at("0", { part: 1 }), "staff");
    writeBeat(doc, at("0"), WHOLE, fret(9));
    expect(settleSelection(doc, down)).toEqual(over(at("0"), at("0", { part: 1 })));
  });
});
