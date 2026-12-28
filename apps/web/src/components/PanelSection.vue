<script setup lang="ts">
// A part of the palette or of the properties panel under its name, folded away by a press on it:
// a native disclosure, which the browser's own search opens too. The pointer does not take the focus
// from the score: folded or opened, the keys go on typing.
import ChevronDownIcon from "@master/icons-vue/native/16/soft/chevron-down";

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
      {{ title }}
      <ChevronDownIcon class="icon panel-section__mark" aria-hidden="true" />
    </summary>
    <div class="panel-section__body"><slot /></div>
  </details>
</template>

<style scoped>
.panel-section {
  border-top: 1px solid var(--color-line-divider);
}
.panel-section__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 2.25rem;
  padding-inline: var(--spacing-md);
  color: var(--color-text-strong);
  font-size: var(--font-size-secondary);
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
  outline: 2px solid var(--color-focus);
  outline-offset: -2px;
}
.panel-section__mark {
  flex: none;
  color: var(--color-text-muted);
}
.panel-section[open] .panel-section__mark {
  rotate: 180deg;
}
.panel-section__body {
  padding: 0 var(--spacing-md) var(--spacing-md);
}
@media (hover: hover) {
  .panel-section__title:hover {
    background: var(--color-surface-inset);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .panel-section__mark {
    transition: rotate var(--duration-quick);
  }
}
</style>
