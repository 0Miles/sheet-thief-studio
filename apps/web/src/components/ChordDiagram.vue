<script setup lang="ts">
// How a chord is held, as a picture (docs/spec/schema.md, 6.1), in the colour of the text around it:
// the strings from the lowest, "x" over one not played and "o" over an open one, the nut or the
// number of the first fret shown, and a line where one finger lies over several strings. As wide as
// `--chord-diagram-width` says, 4rem without it.
import { type ChordDiagramJSON, DIAGRAM_FRETS } from "@studio/score-model";
import { computed } from "vue";

import { barreAt, diagramInWords, PICTURE, PICTURE_HEIGHT, pictureWidth } from "../chordDiagram";

const props = defineProps<{ diagram: ChordDiagramJSON }>();

const lines = Array.from({ length: DIAGRAM_FRETS + 1 }, (_, line) => PICTURE.head + line * PICTURE.fret);
const count = computed(() => props.diagram.frets.length);
const atNut = computed(() => props.diagram.firstFret === 1);
const right = computed(() => pictureWidth(count.value) - PICTURE.gutter);
const label = computed(() => diagramInWords(props.diagram));

/** Where a string is, by its place in `frets`: the first, the highest, is at the right. */
const xOf = (string: number) => right.value - string * PICTURE.string;
/** The middle of a fret. */
const yOf = (fret: number) => PICTURE.head + (fret - props.diagram.firstFret + 0.5) * PICTURE.fret;

const held = computed(() => props.diagram.frets.flatMap((fret, string) => (fret > 0 ? [{ string, x: xOf(string), y: yOf(fret) }] : [])));
const heads = computed(() => props.diagram.frets.flatMap((fret, string) => (fret > 0 ? [] : [{ string, x: xOf(string), open: fret === 0 }])));
const fingers = computed(() =>
  (props.diagram.barres ?? []).flatMap((fret) => {
    const barre = barreAt(props.diagram.frets, fret);
    return barre === undefined ? [] : [{ fret, from: xOf(barre.to), to: xOf(barre.from), y: yOf(fret) }];
  }),
);
</script>

<template>
  <svg class="chord-diagram" :viewBox="`0 0 ${pictureWidth(count)} ${PICTURE_HEIGHT}`" fill="none" stroke="currentColor" role="img" :aria-label="label">
    <g class="chord-diagram__neck">
      <path v-for="(y, line) in lines" :key="`fret${line}`" :d="`M${PICTURE.gutter} ${y}H${right}`" />
      <path v-for="string in count" :key="`string${string}`" :d="`M${xOf(string - 1)} ${lines[0]}V${lines[DIAGRAM_FRETS]}`" />
    </g>
    <path v-if="atNut" data-nut stroke-width="2.4" stroke-linecap="square" :d="`M${PICTURE.gutter} ${PICTURE.head - 0.9}H${right}`" />
    <text v-else data-first-fret :x="PICTURE.gutter - 5.5" :y="PICTURE.head + PICTURE.fret / 2" text-anchor="end" dominant-baseline="central" fill="currentColor" stroke="none">{{ diagram.firstFret }}</text>
    <template v-for="{ string, x, open } in heads" :key="`head${string}`">
      <circle v-if="open" data-open :cx="x" :cy="PICTURE.head - 6" r="2.3" />
      <path v-else data-muted stroke-linecap="round" :d="`M${x - 2.2} ${PICTURE.head - 8.2}l4.4 4.4m0-4.4l-4.4 4.4`" />
    </template>
    <path v-for="{ fret, from, to, y } in fingers" :key="`barre${fret}`" data-barre stroke-width="5" stroke-linecap="round" :d="`M${from} ${y}H${to}`" />
    <circle v-for="{ string, x, y } in held" :key="`held${string}`" data-held :cx="x" :cy="y" r="3.9" fill="currentColor" stroke="none" />
  </svg>
</template>

<style scoped>
.chord-diagram {
  display: block;
  flex: none;
  width: var(--chord-diagram-width, 4rem);
  height: auto;
}
.chord-diagram__neck {
  stroke-width: 0.8;
  opacity: 0.55;
}
.chord-diagram text {
  font-size: 8.5px;
  font-variant-numeric: tabular-nums;
}
@media (forced-colors: active) {
  .chord-diagram__neck {
    opacity: 1;
  }
}
</style>
