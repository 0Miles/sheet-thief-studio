// The boxes typed in over the score (docs/spec/keymap.md, section 6): what closes them, and what the
// box of lyrics tells of a text pasted in it.
import { afterEach, expect, test, vi } from "vitest";
import { type Component, createApp, h } from "vue";

import ChordEntry from "../src/components/ChordEntry.vue";
import InlineTextEntry from "../src/components/InlineTextEntry.vue";
import LyricEntry from "../src/components/LyricEntry.vue";

const unmount: (() => void)[] = [];
afterEach(() => {
  for (const each of unmount.splice(0)) each();
});

/** One of the boxes, open and with the keyboard, and what it told the page. */
function open(box: Component, props: object = {}) {
  const [close, paste] = [vi.fn(), vi.fn()];
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h(box, { rect: { x: 0, y: 0, width: 160, height: 28 }, initial: "", turn: 0, maxLength: 32, label: "", onClose: close, onPaste: paste, ...props }) });
  app.mount(host);
  unmount.push(() => {
    app.unmount();
    host.remove();
  });
  const field = host.querySelector("input")!;
  expect(document.activeElement).toBe(field);
  return { field, close, paste };
}

test.each([
  ["a chord", ChordEntry, [false], [true]],
  ["the lyrics", LyricEntry, [false], [true]],
  ["a beat's text", InlineTextEntry, [null, false], [null, true]],
])("the box of %s closes when another field has the keyboard, or nothing; not when another window has it, where the words may be copied from", (_, box, left, leftForAnother) => {
  const first = open(box);
  // The window is left: its focus stays where it is, and comes back with the member.
  first.field.dispatchEvent(new FocusEvent("blur"));
  expect(first.close).not.toHaveBeenCalled();
  first.field.blur();
  expect(first.close.mock.calls).toEqual([left]);
  const second = open(box);
  const other = document.body.appendChild(document.createElement("button"));
  other.focus();
  other.remove();
  expect(second.close.mock.calls).toEqual([leftForAnother]);
});

test("the box of lyrics tells what is typed on both sides of a text pasted, without what it replaces", () => {
  const { field, paste } = open(LyricEntry, { initial: "hel-ld" });
  const pasted = () => {
    const event = new Event("paste");
    field.dispatchEvent(event);
    return paste.mock.calls.at(-1)!;
  };
  // Opened, all of it is selected.
  expect(pasted()[1]).toEqual({ before: "", after: "" });
  field.setSelectionRange(3, 4);
  expect(pasted()[1]).toEqual({ before: "hel", after: "ld" });
});
