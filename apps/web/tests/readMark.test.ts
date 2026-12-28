// The mark tapped in the Read view (docs/spec/views.md, section 5).
import { changeBeatsAt, dividedBy, docToJson, type Mark, type ScoreJSON, writeBeat } from "@studio/score-model";
import type { Rect } from "@studio/score-render";
import { afterEach, expect, test, vi } from "vitest";
import { nextTick, shallowRef } from "vue";

import { useReadMark } from "../src/readMark";
import { at, editing } from "./editing";

afterEach(() => vi.unstubAllGlobals());

const TEXT: Mark = { kind: "text", partId: "gtr", barId: "b3", voice: "0:0", at: "0" };
const BOX: Rect = { x: 100, y: 50, width: 20, height: 10 };

/** The Read view of a score with a text in its last bar, a mark under the pointer as the test says, drawn as it says. */
function reading(coarse = false) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: coarse && query === "(pointer: coarse)" }));
  const { doc, session } = editing(at("gtr", "b3"));
  session.setText(at("gtr", "b3"), "Am");
  const score = shallowRef<ScoreJSON | null>(docToJson(doc));
  const shown = shallowRef(["gtr", "pno"]);
  const page = { under: TEXT as Mark | null, drawn: [BOX] };
  const asked: unknown[][] = [];
  const read = useReadMark({
    renderer: () => ({
      markAt: (...point) => {
        asked.push(point);
        return page.under;
      },
      boundsOfMark: () => page.drawn,
    }),
    score,
    division: (barId) => dividedBy(doc, barId),
    shown,
    host: shallowRef({ getBoundingClientRect: () => ({ left: 10, top: 20 }) } as HTMLElement),
    reserved: () => [],
  });
  const tap = async () => {
    read.tap({ clientX: 120, clientY: 75 } as MouseEvent);
    await nextTick();
  };
  const now = () => [read.mark.value?.kind ?? null, read.boxes.value.length, read.name.value];
  return { ...read, doc, session, score, shown, page, asked, tap, now };
}

test("a tap on a mark puts a box round it and says its name, each time anew; a tap elsewhere ends it", async () => {
  const { tap, now, name, page, asked } = reading();
  expect(now()).toEqual([null, 0, null]);
  await tap();
  expect(now()).toEqual(["text", 1, "拍點文字"]);
  expect(asked).toEqual([[110, 55, undefined]]);
  const told = tap();
  expect(name.value).toBeNull();
  await told;
  expect(name.value).toBe("拍點文字");
  page.under = null;
  await tap();
  expect(now()).toEqual([null, 0, null]);
});

test("a finger is on a mark from farther away", async () => {
  const { tap, asked } = reading(true);
  await tap();
  expect(asked).toEqual([[110, 55, 8]]);
});

test("it stays through a drawing, its box where the mark is then; and ends with the mark, or with its part no longer shown", async () => {
  const { tap, now, place, doc, score, shown, page, end } = reading();
  await tap();
  // Laid out anew, and not painted yet.
  page.drawn = [];
  place();
  expect(now()).toEqual(["text", 0, "拍點文字"]);
  page.drawn = [BOX, { ...BOX, y: 300 }];
  place();
  expect(now()).toEqual(["text", 2, "拍點文字"]);
  shown.value = ["pno"];
  place();
  expect(now()).toEqual([null, 0, null]);

  shown.value = ["gtr"];
  await tap();
  end();
  expect(now()).toEqual([null, 0, null]);
  await tap();
  changeBeatsAt<void>(doc, [at("gtr", "b3")], { field: "text", decide: () => undefined, turn: () => ({ set: { text: null } }) });
  score.value = docToJson(doc);
  place();
  expect(now()).toEqual([null, 0, null]);
});

test("it ends once its music is divided into other bars, though a mark like it is in its place then", async () => {
  const { tap, now, place, doc, session, score } = reading();
  writeBeat(doc, at("gtr", "b2", "3/4"), { value: 4 }, { s1: { fret: 1 } });
  session.setText(at("gtr", "b2", "3/4"), "Bm");
  score.value = docToJson(doc);
  await tap();
  session.moveTo(at("gtr", "b1"));
  session.setTimeSig({ numerator: 3, denominator: 4 });
  score.value = docToJson(doc);
  expect(score.value.parts[0]!.content.b3!["0:0"]![0]).toMatchObject({ at: "0", text: "Bm" });
  place();
  expect(now()).toEqual([null, 0, null]);
});
