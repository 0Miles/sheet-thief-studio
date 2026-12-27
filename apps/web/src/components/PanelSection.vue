<script setup lang="ts">
// A part of the palette or of the properties panel under its name, folded away by a press on it:
// a native disclosure, which the browser's own search opens too. The pointer does not take the focus
// from the score: folded or opened, the keys go on typing.
import { Icon } from "../icons";

defineProps<{ title: string }>();
const open = defineModel<boolean>("open", { required: true });

/** Opened or closed, by the member, by the browser's search, or by the page. */
function onToggle(event: Event): void {
  open.value = (event.target as HTMLDetailsElement).open;
}
</script>

<template>
  <details class="panel-section" :open="open" @toggle="onToggle">
    <summary class="panel-section__title" @mousedown.prevent>
      <Icon class="panel-section__mark" icon="material-symbols:expand-more-rounded" aria-hidden="true" />
      {{ title }}
    </summary>
    <div class="panel-section__body"><slot /></div>
  </details>
</template>

<style scoped>
.panel-section {
  border-top: 1px solid var(--border);
}
.panel-section__title {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-height: 2rem;
  padding-inline: var(--space-2);
  color: var(--text-strong);
  font-size: 0.8125rem;
  font-weight: 600;
  list-style: none;
  cursor: pointer;
  user-select: none;
}
/* Safari draws its own triangle this way. */
.panel-section__title::-webkit-details-marker {
  display: none;
}
/* Inside its row: the panel around it cuts off what stands out. */
.panel-section__title:focus-visible {
  outline-offset: -2px;
}
.panel-section__mark {
  flex: none;
  color: var(--text-muted);
  font-size: 1.125rem;
  rotate: -90deg;
}
.panel-section[open] .panel-section__mark {
  rotate: 0deg;
}
.panel-section__body {
  padding: 0 var(--space-3) var(--space-3);
}
@media (hover: hover) {
  .panel-section__title:hover {
    background: var(--bg-surface-2);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .panel-section__mark {
    transition: rotate var(--transition-base);
  }
}
</style>
