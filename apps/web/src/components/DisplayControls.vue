<script setup lang="ts">
// The member's own display options of a score (docs/spec/views.md, section 6): which parts are
// shown, and the zoom. The narrow Read view picks its one part elsewhere and shows the zoom only.
import ChevronDownIcon from "@master/icons-vue/native/16/soft/chevron-down";
import { AppPopover, AppSelectField } from "@karyl-chan/ui";
import { computed } from "vue";

import { choices } from "../choices";
import { SCALES, shownParts } from "../display";
import { strings } from "../strings";

const props = defineProps<{
  /** The parts to choose from, in the score's order; left out, there is no choice of parts. */
  parts?: { id: string; name: string }[];
  hidden: readonly string[];
  scale: number;
}>();
const emit = defineEmits<{ hide: [partId: string, hidden: boolean]; scale: [scale: number] }>();
const text = strings.score.display;
const ZOOMS = choices(SCALES, text.scale);

/** The one part still shown cannot be hidden: a score shows at least one. */
const lastShown = computed(() => {
  const shown = shownParts(props.parts?.map((part) => part.id) ?? [], props.hidden);
  return shown.length === 1 ? shown[0]! : null;
});
/** Where the keyboard is as the popover opens, which is drawn far from its button in the page's order. */
const first = computed(() => props.parts?.find((part) => part.id !== lastShown.value)?.id);
</script>

<template>
  <div class="display">
    <AppPopover v-if="parts" :drawer-title="text.parts">
      <template #trigger>
        <button type="button" class="btn btn-quiet btn-sm" data-display-parts>{{ text.parts }}<ChevronDownIcon class="icon" aria-hidden="true" /></button>
      </template>
      <fieldset class="fieldset" :aria-label="text.parts">
        <label v-for="part in parts" :key="part.id" class="check">
          <input
            type="checkbox"
            class="checkbox"
            :checked="!hidden.includes(part.id)"
            :disabled="part.id === lastShown"
            :autofocus="part.id === first"
            @change="emit('hide', part.id, !($event.target as HTMLInputElement).checked)"
          />
          {{ part.name }}
        </label>
      </fieldset>
    </AppPopover>
    <div class="inline-field">
      <span aria-hidden="true">{{ text.zoom }}</span>
      <AppSelectField class="select-sm" :aria-label="text.zoom" :drawer-title="text.zoom" :model-value="scale" :options="ZOOMS" @update:model-value="emit('scale', $event)" />
    </div>
  </div>
</template>

<style scoped>
.display {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
}
</style>
