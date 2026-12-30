<script setup lang="ts">
// The member's own display options of a score (docs/spec/views.md, section 6): which parts are
// shown, and the zoom. The narrow Read view has its parts elsewhere (`PartChooser`), and the zoom only here.
import { AppSelectField } from "@karyl-chan/ui";

import { choices } from "../choices";
import { SCALES } from "../display";
import { strings } from "../strings";
import PartChooser from "./PartChooser.vue";

defineProps<{
  /** The parts to choose from, in the score's order; left out, there is no choice of parts. */
  parts?: { id: string; name: string }[];
  shown: readonly string[];
  scale: number;
}>();
const emit = defineEmits<{ show: [partIds: string[]]; scale: [scale: number] }>();
const text = strings.score.display;
const ZOOMS = choices(SCALES, text.scale);
</script>

<template>
  <div class="display">
    <PartChooser v-if="parts" :parts="parts" :shown="shown" @show="emit('show', $event)" />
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
