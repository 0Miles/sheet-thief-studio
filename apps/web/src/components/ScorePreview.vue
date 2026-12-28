<script setup lang="ts">
// The thumbnail of a score (docs/spec/library.md, 2.1): the top of its first page over the whole of
// this element, whose size and background are the card's. The slot shows until it is drawn, and when
// it cannot be. Drawn only near what is on the screen, and off the page again away from it: a long
// library would else hold the markup of every score.
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

import { previews, previewTheme, watchNear } from "../previews";

const props = defineProps<{ id: string; updatedAt: string }>();

const root = ref<HTMLElement>();
const paper = ref<HTMLElement>();
const drawn = ref(false);
/** The picture has just been drawn, not kept from before: it fades in. */
const fresh = ref(false);
const near = ref(false);
/** What the picture is in, out of reach of the page's CSS and of whoever looks for a text or an element on the page: the card has the title already. */
let inside: ShadowRoot | undefined;
let stopWatching: (() => void) | undefined;

function show(picture: string | null): void {
  if (inside) inside.innerHTML = picture ?? "";
  drawn.value = picture !== null;
}

onMounted(() => {
  inside = paper.value!.attachShadow({ mode: "closed" });
  stopWatching = watchNear(root.value!, (now) => {
    near.value = now;
  });
});
onBeforeUnmount(() => stopWatching?.());

// Another score has none of this one's picture; the same one changed, or another theme, keeps it meanwhile.
watch(() => props.id, () => show(null));
watch(
  () => near.value && { id: props.id, updatedAt: props.updatedAt, theme: previewTheme() },
  (asked, _, onCleanup) => {
    if (!asked) return show(null);
    let atOnce = true;
    onCleanup(
      previews.ask(asked, asked.theme, (picture) => {
        fresh.value = !atOnce && !drawn.value;
        show(picture);
      }),
    );
    atOnce = false;
  },
);
</script>

<template>
  <div ref="root" class="score-preview" :data-preview="drawn ? 'drawn' : undefined">
    <div class="fallback" :class="{ covered: drawn }"><slot /></div>
    <div ref="paper" class="paper" :class="{ fresh }" aria-hidden="true"></div>
  </div>
</template>

<style scoped>
.score-preview {
  position: relative;
  overflow: hidden;
}

/* The slot is laid out as if it were the element's own, and keeps its room under the picture. */
.fallback {
  display: contents;
}

.covered {
  visibility: hidden;
}

/* The card's width, cut at the bottom only: alphaTab's own mark is at the top (docs/adr/0003). */
.paper {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
}

@media (prefers-reduced-motion: no-preference) {
  .fresh {
    animation: preview-in 200ms ease-out;
  }
}

@keyframes preview-in {
  from {
    opacity: 0;
  }
}
</style>
