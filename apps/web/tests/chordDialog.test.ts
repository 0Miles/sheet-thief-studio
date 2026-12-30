// A chord's diagram as a picture and in words, what each press on one being drawn changes
// (src/chordDiagram.ts), and the dialog that names, draws, saves and takes away a chord
// (src/components/ChordDialog.vue).
import { chordDiagram, type ChordDiagramJSON, type ChordSymbolJSON, chordSymbolSchema, MAX_CHORD_NAME, STANDARD_GUITAR, usualShape } from "@studio/score-model";
import { afterEach, describe, expect, test } from "vitest";
import { createApp, h, nextTick, shallowReactive } from "vue";

import { barreAt, barresOf, blankDraft, type ChordEditing, diagramInWords, draftOf, isBlank, LAST_FIRST_FRET, movedTo, pressedBarre, pressedFret, pressedHead } from "../src/chordDiagram";
import ChordDiagram from "../src/components/ChordDiagram.vue";
import ChordDialog from "../src/components/ChordDialog.vue";
import { strings } from "../src/strings";
import { stubDialogs, stubPopups } from "./popups";

stubPopups();
stubDialogs();

const text = strings.chordDialog;
const BASS = [43, 38, 33, 28];

/** Frets as players write them, the lowest string first: "x32010". */
const written = (frets: string) => [...frets].reverse().map((fret) => (fret === "x" ? -1 : Number(fret)));
const diagram = (frets: string, options?: Parameters<typeof chordDiagram>[1]): ChordDiagramJSON => chordDiagram(written(frets), options)!;

const unmount: (() => void)[] = [];
afterEach(() => {
  for (const each of unmount.splice(0)) each();
});

function mount(render: () => ReturnType<typeof h>): HTMLElement {
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render });
  app.mount(host);
  unmount.push(() => {
    app.unmount();
    host.remove();
  });
  return host;
}

describe("what a finger lies over", () => {
  test("the strings held at its fret, those held higher up among them", () => {
    expect(barreAt(written("133211"), 1)).toEqual({ fret: 1, from: 0, to: 5 });
    expect(barreAt(written("x13331"), 1)).toEqual({ fret: 1, from: 0, to: 4 });
  });

  test("not past a string held lower or open, which would not sound: in C9 it is three strings of the four", () => {
    expect(barreAt(written("x32333"), 3)).toEqual({ fret: 3, from: 0, to: 2 });
    expect(barreAt(written("202000"), 2)).toBeUndefined();
  });

  test("a string not played does not lift it", () => {
    expect(barreAt(written("2x222x"), 2)).toEqual({ fret: 2, from: 1, to: 5 });
  });

  test("one string is no barre", () => {
    expect(barreAt(written("x32010"), 1)).toBeUndefined();
    expect(barresOf(written("x32010"))).toEqual([]);
    expect(barresOf(written("133211")).map(({ fret }) => fret)).toEqual([1, 3]);
  });
});

describe("drawing a diagram", () => {
  test("a press on a fret holds the string there, and one on the same fret lets it ring open", () => {
    const held = pressedFret(blankDraft(6), 1, 1);
    expect(held.frets).toEqual([-1, 1, -1, -1, -1, -1]);
    expect(pressedFret(held, 1, 1).frets[1]).toBe(0);
    expect(pressedFret(held, 1, 3).frets[1]).toBe(3);
  });

  test("a press over the nut is open, then not played, then open again", () => {
    const open = pressedHead(draftOf(diagram("x32010")), 1);
    expect(open.frets[1]).toBe(0);
    expect(pressedHead(open, 1).frets[1]).toBe(-1);
    expect(pressedHead(pressedHead(open, 1), 1).frets[1]).toBe(0);
  });

  test("another first fret takes what is held along, and its barres, but not the open strings", () => {
    expect(movedTo(draftOf(diagram("133211", { barres: [1] })), 3)).toEqual({ frets: written("355433"), firstFret: 3, barres: [3] });
    expect(movedTo(draftOf(diagram("x32010")), 2).frets).toEqual(written("x43020"));
  });

  test("one from the end of the neck shows no fret there is not", () => {
    const last = draftOf({ frets: [36, 36, 36, -1], firstFret: 36 });
    expect(last).toMatchObject({ frets: [36, 36, 36, -1], firstFret: LAST_FIRST_FRET });
  });

  test("a barre is put on and taken off", () => {
    const on = pressedBarre(draftOf(diagram("133211")), 1);
    expect(on.barres).toEqual([1]);
    expect(pressedBarre(on, 1).barres).toEqual([]);
  });

  test("with no string played there is no diagram", () => {
    expect(isBlank(blankDraft(6))).toBe(true);
    expect(isBlank(pressedHead(blankDraft(6), 0))).toBe(false);
  });
});

describe("the picture", () => {
  const drawn = (shown: ChordDiagramJSON) => {
    const svg = mount(() => h(ChordDiagram, { diagram: shown })).querySelector("svg")!;
    const count = (mark: string) => svg.querySelectorAll(`[data-${mark}]`).length;
    return { svg, count };
  };

  test("at the nut: the nut, an x and an o over the strings not held, and no number", () => {
    const { svg, count } = drawn(diagram("x32010"));
    expect([count("nut"), count("muted"), count("open"), count("held"), count("barre")]).toEqual([1, 1, 2, 3, 0]);
    expect(svg.querySelector("[data-first-fret]")).toBeNull();
  });

  test("up the neck: the number of the first fret in place of the nut, and the finger over the strings", () => {
    const { svg, count } = drawn(diagram("577655", { firstFret: 5, barres: [5] }));
    expect([count("nut"), count("held"), count("barre")]).toEqual([0, 6, 1]);
    expect(svg.querySelector("[data-first-fret]")!.textContent).toBe("5");
  });

  test("the lowest string is at the left", () => {
    const { svg } = drawn(diagram("3xxxx1"));
    const [first, sixth] = [...svg.querySelectorAll("[data-held]")].map((dot) => Number(dot.getAttribute("cx")));
    expect(sixth).toBeLessThan(first!);
  });

  test("it is said from the lowest string, with its barres", () => {
    expect(drawn(diagram("x32010")).svg.getAttribute("aria-label")).toBe("指法：不彈、3、2、空弦、1、空弦");
    expect(diagramInWords(diagram("133211", { barres: [1] }))).toBe("指法：1、3、3、2、1、1；第 1 格封閉");
  });
});

/** The dialog open on a chord, and what it told the page. */
async function dialog(chord?: ChordSymbolJSON, tuning: readonly number[] = STANDARD_GUITAR) {
  const told: unknown[][] = [];
  const props = shallowReactive<{ editing: ChordEditing | null }>({ editing: { chord, tuning } });
  mount(() =>
    h(ChordDialog, {
      ...props,
      onSave: (saved: ChordSymbolJSON) => told.push(["save", saved]),
      onRemove: () => told.push(["remove"]),
      onClose: () => told.push(["close"]),
    }),
  );
  await nextTick();
  const all = <E extends HTMLElement = HTMLElement>(selector: string) => [...document.querySelectorAll<E>(`dialog ${selector}`)];
  const one = <E extends HTMLElement = HTMLElement>(selector: string) => all<E>(selector)[0]!;
  const name = async (typed: string) => {
    const field = one<HTMLInputElement>("[name=chord]");
    field.value = typed;
    field.dispatchEvent(new Event("input"));
    await nextTick();
  };
  const click = async (selector: string) => {
    one(selector).click();
    await nextTick();
  };
  const save = async () => {
    one("form").dispatchEvent(new Event("submit", { cancelable: true }));
    await nextTick();
  };
  /** The frets of the diagram being drawn, in words. */
  const drawing = () => one(".chord-dialog__picture svg").getAttribute("aria-label");
  return { told, props, all, one, name, click, save, drawing };
}
const wordsOf = (name: string, tuning: readonly number[] = STANDARD_GUITAR) => diagramInWords(usualShape(name, tuning)!);
const NONE = "指法：不彈、不彈、不彈、不彈、不彈、不彈";

describe("the chord dialog", () => {
  test("offers the usual shape of a name as it is typed, and saves the name as it is written", async () => {
    const { told, name, drawing, save } = await dialog();
    expect(drawing()).toBe(NONE);
    await name(" am7");
    expect(drawing()).toBe(wordsOf("Am7"));
    await save();
    expect(told).toEqual([["save", { name: "Am7", diagram: usualShape("Am7", STANDARD_GUITAR) }]]);
    expect(chordSymbolSchema.safeParse(told[0]![1]).success).toBe(true);
  });

  test("opens with the whole name selected, so that typing replaces it; back in the field later, the member's own place in it stays", async () => {
    const { one, props } = await dialog({ name: "Am" });
    const field = one<HTMLInputElement>("[name=chord]");
    const selected = () => field.value.slice(field.selectionStart!, field.selectionEnd!);
    field.focus();
    expect(selected()).toBe("Am");
    one("[data-shape]").focus();
    field.setSelectionRange(1, 1);
    field.focus();
    expect(selected()).toBe("");
    props.editing = { chord: { name: "Dm" }, tuning: STANDARD_GUITAR };
    await nextTick();
    one("[data-shape]").focus();
    field.focus();
    expect(selected()).toBe("Dm");
  });

  test("a shape pressed is taken, and is the one marked", async () => {
    const { told, all, save } = await dialog({ name: "Am" });
    const shapes = all("[data-shape]");
    expect(shapes.length).toBeGreaterThan(3);
    expect(shapes.map((shape) => shape.getAttribute("aria-pressed")).indexOf("true")).toBe(0);
    shapes[1]!.click();
    await nextTick();
    expect(shapes.map((shape) => shape.getAttribute("aria-pressed")).indexOf("true")).toBe(1);
    await save();
    expect(told).toEqual([["save", { name: "Am", diagram: diagram("577555", { firstFret: 5, barres: [5] }) }]]);
  });

  test("a chord keeps its own diagram, and one drawn by hand stays with another name", async () => {
    const own = diagram("x02010", { firstFret: 1 });
    const { told, name, click, save } = await dialog({ name: "Am", diagram: own });
    await click('[data-fret="0:3"]');
    await name("C6");
    await save();
    expect(told).toEqual([["save", { name: "C6", diagram: diagram("x02013") }]]);
  });

  test("the usual shape goes on to the next name", async () => {
    const { name, drawing } = await dialog({ name: "C", diagram: usualShape("C", STANDARD_GUITAR)! });
    await name("Cm");
    expect(drawing()).toBe(wordsOf("Cm"));
  });

  test("a press beside it closes it, unless a diagram drawn by hand would go with it", async () => {
    const { told, props, one, all, name, click } = await dialog({ name: "Am" });
    /** Outside the box, which jsdom has at one point. */
    const beside = async () => {
      const modal = one("form").closest("dialog")!;
      for (const type of ["pointerdown", "click"]) modal.dispatchEvent(new MouseEvent(type, { clientX: 5, clientY: 5, bubbles: true }));
      await nextTick();
      return told.splice(0);
    };
    expect(await beside()).toEqual([["close"]]);
    await name("C");
    all("[data-shape]")[1]!.click();
    expect(await beside()).toEqual([["close"]]);
    await click('[data-fret="0:3"]');
    expect(await beside()).toEqual([]);
    // Its buttons and Esc still do.
    one(".dialog-close").click();
    expect(told.splice(0)).toEqual([["close"]]);
    // A shape taken in its place is a press away.
    all("[data-shape]")[0]!.click();
    await nextTick();
    expect(await beside()).toEqual([["close"]]);
    await click('[data-fret="0:3"]');
    props.editing = null;
    await nextTick();
    props.editing = { chord: { name: "Dm" }, tuning: STANDARD_GUITAR };
    await nextTick();
    await nextTick();
    expect(await beside()).toEqual([["close"]]);
  });

  test("without its diagram a chord is a name alone, whatever name is typed after", async () => {
    const { told, one, name, click, drawing, save } = await dialog({ name: "Am" });
    await click("[data-clear-diagram]");
    expect(drawing()).toBe(NONE);
    expect(one<HTMLButtonElement>("[data-clear-diagram]").disabled).toBe(true);
    expect(document.activeElement).toBe(one("[data-fret]"));
    await name("F");
    await save();
    expect(told).toEqual([["save", { name: "F" }]]);
  });

  test("a name that is not understood is said so, and saved as typed", async () => {
    const { told, one, all, name, save } = await dialog({ name: "Am" });
    expect(one("[data-no-shapes]").textContent).toBe("");
    await name("N.C.");
    expect(one("[data-no-shapes]").textContent).toBe(text.notUnderstood);
    expect(all("[data-shape]")).toEqual([]);
    await save();
    expect(told).toEqual([["save", { name: "N.C." }]]);
  });

  test("a chord this tuning has no shape for is told apart from a name not understood", async () => {
    const { one } = await dialog({ name: "C13b9" }, BASS);
    expect(one("[data-no-shapes]").textContent).toBe(text.noShapes);
  });

  test("no name, or one too long, is not saved, and is said beside the field until it is right", async () => {
    const { told, all, name, save } = await dialog();
    const error = () => all(".field-error").map((each) => each.textContent);
    await name("  ");
    await save();
    expect(error()).toEqual([text.nameMissing]);
    await name("x".repeat(MAX_CHORD_NAME + 1));
    expect(error()).toEqual([text.nameTooLong(MAX_CHORD_NAME + 1)]);
    await save();
    expect(told).toEqual([]);
    await name("C");
    expect(error()).toEqual([]);
  });

  test("the first fret moves the shape along the neck; a number that is no first fret is put back", async () => {
    const { told, one, click, save } = await dialog({ name: "G", diagram: diagram("133211", { barres: [1] }) });
    const field = one<HTMLInputElement>("[name=firstFret]");
    await click(".stepper button:last-child");
    await click(".stepper button:last-child");
    expect(field.value).toBe("3");
    field.value = "99";
    field.dispatchEvent(new Event("input"));
    field.dispatchEvent(new Event("change"));
    await nextTick();
    expect(field.value).toBe("3");
    await save();
    expect(told).toEqual([["save", { name: "G", diagram: diagram("355433", { firstFret: 3, barres: [3] }) }]]);
  });

  test("a barre is offered where two strings are held at a fret, and told to the page", async () => {
    const { told, all, one, click, save } = await dialog({ name: "F", diagram: diagram("133211") });
    expect(all("[data-barre-at]").map((each) => each.dataset.barreAt)).toEqual(["1", "3"]);
    await click('[data-barre-at="1"]');
    expect(one<HTMLInputElement>('[data-barre-at="1"]').checked).toBe(true);
    await save();
    expect(told).toEqual([["save", { name: "F", diagram: diagram("133211", { barres: [1] }) }]]);
  });

  test("every string and fret says what it is, on a neck of as many strings as the tuning has", async () => {
    const { all, one } = await dialog({ name: "E" }, BASS);
    expect(all("[data-fret]")).toHaveLength(4 * 6);
    expect(one('[data-fret="3:0"]').getAttribute("aria-label")).toBe("第 4 弦：空弦");
    expect(one('[data-fret="0:2"]').getAttribute("aria-label")).toBe("第 1 弦第 2 格");
  });

  test("the shapes, and the frets, are each one stop of the Tab key", async () => {
    const { all } = await dialog({ name: "Am" });
    for (const set of ["[data-shape]", "[data-fret]"]) expect(all(set).filter((each) => each.tabIndex === 0)).toHaveLength(1);
  });

  test("a diagram for another number of strings gives way to one for these", async () => {
    const { drawing } = await dialog({ name: "Am", diagram: diagram("x02210") }, BASS);
    expect(drawing()).toBe(wordsOf("Am", BASS));
  });

  test("only a chord that is there can be taken away", async () => {
    const { told, click } = await dialog({ name: "Am" });
    await click("[data-remove-chord]");
    expect(told).toEqual([["remove"]]);
    for (const each of unmount.splice(0)) each();
    expect((await dialog()).all("[data-remove-chord]")).toEqual([]);
  });

  test("opened on another chord it starts afresh", async () => {
    const { props, one, name, save, drawing } = await dialog();
    await save();
    await name("F");
    props.editing = null;
    await nextTick();
    props.editing = { chord: { name: "Dm" }, tuning: STANDARD_GUITAR };
    await nextTick();
    expect(one<HTMLInputElement>("[name=chord]").value).toBe("Dm");
    expect(drawing()).toBe(wordsOf("Dm"));
  });
});
