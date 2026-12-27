// The panels around a score that is typed on (docs/spec/views.md, 3.2), for the
// score's page and the phrase editor alike: the palette at the left, one panel at the right, the
// drum pads below. The properties panel is what stands at the right unless the member closed it;
// the others open in its place and give it back. What the member opens and closes is kept in this
// browser, one choice for every score and phrase; until then the width of the window decides.
import type { PartKind } from "@studio/score-model";
import { computed, nextTick, type Ref, ref, watch } from "vue";

import { readStored, writeStored } from "./storage";

/** Where the choices are stored. */
export const PANELS_KEY = "studio.panels";
/** From how wide a window on a panel is open before the member has chosen, in CSS pixels: the score keeps its room beside it. */
export const PROPERTIES_FROM = 1280;
export const PALETTE_FROM = 1440;

type Kept = "properties" | "palette" | "drumPads";
/** What the member opened (true) or closed; a panel they never touched is not in it. */
export type PanelChoices = Partial<Record<Kept, boolean>>;

export function loadPanels(): PanelChoices {
  const stored = readStored(PANELS_KEY) as Partial<Record<Kept, unknown>> | null;
  const chosen: PanelChoices = {};
  for (const panel of ["properties", "palette", "drumPads"] as const) {
    const open = stored?.[panel];
    if (typeof open === "boolean") chosen[panel] = open;
  }
  return chosen;
}

/** A panel that opens at the right in place of the properties, for as long as it is open. */
export type SidePanel = "parts" | "mixer" | "phrases";

/** As much of a panel as gives it the keyboard. */
export interface Focusable {
  focus(): void;
}

export interface EditorPanelsOptions {
  /** The view is one that is typed on: no other has the properties, the palette or the drum pads. */
  editable: () => boolean;
  /** The kind of the part the cursor is in: the drum pads are there on drums only. */
  kind: () => PartKind | null;
  /** The member is in input mode. */
  inputting: () => boolean;
  properties: Readonly<Ref<Focusable | null | undefined>>;
  palette: Readonly<Ref<Focusable | null | undefined>>;
  /** The keyboard back on the score. */
  focusScore: () => void;
  /** How wide what the page itself has beside the score is, in CSS pixels: panels open by themselves only where there is room besides. None when left out. */
  beside?: number;
}

export function useEditorPanels({ editable, kind, inputting, properties, palette, focusScore, beside = 0 }: EditorPanelsOptions) {
  const chosen = ref(loadPanels());
  const width = window.innerWidth - beside;
  /** The panel open at the right in place of the properties; null while none is. */
  const side = ref<SidePanel | null>(null);
  /** Input mode was started on drums: the pads are there from then on. */
  const drumming = ref(false);
  const onDrums = computed(() => editable() && kind() === "percussion");

  const propertiesWanted = computed(() => chosen.value.properties ?? width >= PROPERTIES_FROM);
  const propertiesOpen = computed(() => editable() && side.value === null && propertiesWanted.value);
  const paletteOpen = computed(() => editable() && (chosen.value.palette ?? width >= PALETTE_FROM));
  const drumPadsOpen = computed(() => onDrums.value && (chosen.value.drumPads ?? drumming.value));

  watch(
    () => onDrums.value && inputting(),
    (now) => {
      if (now) drumming.value = true;
    },
  );

  function choose(panel: Kept, open: boolean): void {
    chosen.value = { ...chosen.value, [panel]: open };
    writeStored(PANELS_KEY, chosen.value);
  }

  /** A panel the member asked for has the keyboard, once it is there. */
  const focusPanel = (panel: EditorPanelsOptions["palette"]) => void nextTick(() => panel.value?.focus());

  function closeProperties(): void {
    choose("properties", false);
    focusScore();
  }

  function toggleProperties(): void {
    if (!editable()) return;
    if (propertiesOpen.value) {
      closeProperties();
      return;
    }
    side.value = null;
    choose("properties", true);
    focusPanel(properties);
  }

  function closePalette(): void {
    choose("palette", false);
    focusScore();
  }

  function togglePalette(): void {
    if (!editable()) return;
    if (paletteOpen.value) {
      closePalette();
      return;
    }
    choose("palette", true);
    focusPanel(palette);
  }

  function closeDrumPads(): void {
    choose("drumPads", false);
    focusScore();
  }

  /** The score keeps the keyboard: the pads are played beside it. */
  function toggleDrumPads(): void {
    if (!onDrums.value) return;
    choose("drumPads", !drumPadsOpen.value);
    focusScore();
  }

  /** The properties come back in its place, when they are wanted; the score has the keyboard. */
  function closeSide(): void {
    side.value = null;
    focusScore();
  }

  /** Open in place of the properties, or closed; as it opens, the panel takes the keyboard itself, or the page gives it. */
  function toggleSide(panel: SidePanel): void {
    if (side.value === panel) {
      closeSide();
      return;
    }
    // While the properties are still there: a field typed in is applied as it is left.
    focusScore();
    side.value = panel;
  }

  return { side, propertiesOpen, paletteOpen, drumPadsOpen, onDrums, toggleProperties, closeProperties, togglePalette, closePalette, toggleDrumPads, closeDrumPads, toggleSide, closeSide };
}
