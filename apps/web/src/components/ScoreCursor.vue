<script setup lang="ts">
// One's own cursor over a score, inside the page's overlay, an `<svg>` over the drawing. In normal
// mode a box on the line it is on, pale while a mark is selected, which has boxes of its own; in input mode brackets at its sides and a bar as tall as the
// staff behind it, so that the mode is told by shape too; pale where nothing is typed. And the note a
// click would write, under the pointer. Strokes are drawn inside the boxes, which the page keeps out
// of the reserved areas.
import type { MarkKind } from "@studio/score-model";
import type { Rect } from "@studio/score-render";
import { computed } from "vue";

import { LEDGER_REACH, type NotePreview } from "../notePreview";
import { MARK_STROKE, type MarkBox, outlineOf } from "../overlay";

const props = defineProps<{
  /** Where the cursor is; null when it is not drawn. */
  rect: Rect | null;
  /** In input mode, the cursor as tall as its staff; null in normal mode. */
  staffRect: Rect | null;
  /** Where the mark selected is, and what kind it is; none without one. */
  marks?: readonly MarkBox[];
  kind?: MarkKind | undefined;
  /** The read-only edit view's: nothing is typed there (docs/spec/views.md, section 4). */
  readOnly?: boolean;
  preview?: NotePreview | null;
}>();

/** The width of the brackets' stroke. */
const FRAME = 1.5;
/** How far the brackets reach in along the top and the bottom: short of a fret number, as tall as the box. */
const BRACKET = 3;
/** How thick the lines of the note under the pointer are, in staff spaces. */
const LINE = 0.18;

const frame = computed(() => {
  if (props.rect === null || props.staffRect === null) return null;
  const { x, y, width, height } = props.rect;
  const [left, right, top, bottom] = [x + FRAME / 2, x + width - FRAME / 2, y + FRAME / 2, y + height - FRAME / 2];
  // Cut away nearly whole by a reserved area: too low for a stroke inside it.
  if (bottom < top) return null;
  return `M${x + BRACKET} ${top}H${left}V${bottom}H${x + BRACKET}M${x + width - BRACKET} ${top}H${right}V${bottom}H${x + width - BRACKET}`;
});
</script>

<template>
  <g>
    <rect v-if="staffRect" data-input-cursor class="score-cursor__staff" :x="staffRect.x" :y="staffRect.y" :width="staffRect.width" :height="staffRect.height" />
    <rect v-if="rect" data-cursor :class="['score-cursor', { 'score-cursor--read': readOnly || kind, 'score-cursor--framed': frame }]" :x="rect.x" :y="rect.y" :width="rect.width" :height="rect.height" rx="2" />
    <path v-for="(box, index) in marks" :key="index" :data-mark="kind" class="score-cursor__mark" :stroke-width="MARK_STROKE" :d="outlineOf(box)" />
    <path v-if="frame" class="score-cursor__frame" :stroke-width="FRAME" :d="frame" />
    <g v-if="preview" data-note-preview class="score-cursor__note" :data-head="preview.head" :transform="`translate(${preview.x} ${preview.y}) scale(${preview.space})`">
      <line v-for="ledger in preview.ledgers" :key="ledger" :stroke-width="LINE" :x1="-LEDGER_REACH" :x2="LEDGER_REACH" :y1="(ledger - preview.y) / preview.space" :y2="(ledger - preview.y) / preview.space" />
      <text v-if="preview.head === 'fret'" text-anchor="middle" dominant-baseline="central" font-size="1.1">{{ preview.text }}</text>
      <path v-else-if="preview.head === 'cross'" :stroke-width="LINE" d="M-.42-.42.42.42M-.42.42.42-.42" />
      <ellipse v-else-if="preview.head === 'black'" class="score-cursor__head" rx=".62" ry=".42" transform="rotate(-20)" />
      <ellipse v-else :stroke-width="LINE" :rx="preview.head === 'whole' ? 0.7 : 0.53" ry=".36" :transform="preview.head === 'whole' ? undefined : 'rotate(-25)'" />
    </g>
  </g>
</template>

<style scoped>
/* Filled only: a stroke would reach past the rectangle, into a reserved area. */
.score-cursor {
  fill: color-mix(in oklab, var(--color-brand) 40%, transparent);
}
.score-cursor--read {
  fill: color-mix(in oklab, var(--color-brand) 18%, transparent);
}
/* The brackets and the bar show it already: what was just typed stays easy to read. */
.score-cursor--framed {
  fill: none;
}
.score-cursor__mark {
  fill: var(--selected-wash);
  stroke: var(--selected);
  stroke-linejoin: round;
}
.score-cursor__staff {
  fill: color-mix(in oklab, var(--color-brand) 16%, transparent);
}
.score-cursor__frame {
  fill: none;
  stroke: var(--color-brand);
}
/* The pointer goes through it to the score, as through all of the overlay. */
.score-cursor__note {
  fill: none;
  stroke: var(--color-brand);
  stroke-linecap: round;
  opacity: 0.75;
  pointer-events: none;
}
.score-cursor__head,
.score-cursor__note text {
  fill: var(--color-brand);
  stroke: none;
}
@media (forced-colors: active) {
  .score-cursor__mark {
    stroke: Highlight;
  }
  .score-cursor__frame,
  .score-cursor__note {
    stroke: Highlight;
    opacity: 1;
  }
  .score-cursor__head,
  .score-cursor__note text {
    fill: Highlight;
  }
}
</style>
