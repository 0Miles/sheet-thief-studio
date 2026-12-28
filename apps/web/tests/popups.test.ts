// The keyboard around dialogs and open lists (src/popups.ts), and the library's own words.
import { AppModal } from "@karyl-chan/ui";
import { afterEach, expect, test, vi } from "vitest";
import { createApp, h, nextTick } from "vue";

import { translateLibrary } from "../src/libraryTexts";
import { afterPopup, fromOpenList } from "../src/popups";
import { strings } from "../src/strings";
import { stubPopups } from "./popups";

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

test("with nothing open it is done at once; with a dialog open, once it has closed; with one over another, once both have", () => {
  const then = vi.fn();
  afterPopup(then);
  expect(then).toHaveBeenCalledTimes(1);

  document.body.innerHTML = "<dialog id='under' open></dialog><dialog id='over' open></dialog>";
  const [under, over] = [...document.querySelectorAll("dialog")];
  const close = (dialog: HTMLDialogElement) => {
    dialog.removeAttribute("open");
    dialog.dispatchEvent(new Event("close"));
  };
  afterPopup(then);
  close(over!);
  expect(then).toHaveBeenCalledTimes(1);
  close(under!);
  expect(then).toHaveBeenCalledTimes(2);

  // A toast says something and holds nothing back.
  document.body.innerHTML = "<dialog class='toast' open></dialog>";
  afterPopup(then);
  expect(then).toHaveBeenCalledTimes(3);
});

test("while the focus is in the list of a select it waits for the list to close, and a key pressed there is the list's", () => {
  vi.useFakeTimers();
  document.body.innerHTML = "<select><option tabindex='0'>1</option></select><input>";
  const [option, input] = [document.querySelector("option")!, document.querySelector("input")!];
  const from: boolean[] = [];
  document.body.addEventListener("keydown", (event) => from.push(fromOpenList(event)));
  for (const element of [option, input]) element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(from).toEqual([true, false]);

  const then = vi.fn();
  vi.spyOn(document, "activeElement", "get").mockReturnValue(option);
  afterPopup(then);
  expect(then).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(then).toHaveBeenCalledTimes(1);
  vi.restoreAllMocks();
});

test("the close button of a sheet no prop names is in the page's language", async () => {
  stubPopups();
  translateLibrary();
  const host = document.body.appendChild(document.createElement("div"));
  const app = createApp({ render: () => h(AppModal, { visible: true, title: "標題" }) });
  app.mount(host);
  await nextTick();
  expect(document.querySelector(".dialog-close")?.getAttribute("aria-label")).toBe(strings.close);
  app.unmount();
});
