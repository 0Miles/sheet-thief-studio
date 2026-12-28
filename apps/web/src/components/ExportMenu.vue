<script setup lang="ts">
// The export menu of a score (docs/spec/import-export.md, section 3): a member downloads it as a
// Guitar Pro 7 or a MIDI file, in any view. A guest has none, which is only the interface: the
// score is in their browser anyway. In the toolbar it opens under its name; in the narrow Read
// view's drawer, which scrolls, the formats are laid out in it instead.
import ChevronDownIcon from "@master/icons-vue/native/16/soft/chevron-down";
import { AppMenu } from "@karyl-chan/ui";

import { EXPORT_FORMATS, type ExportFormat } from "../exportFile";
import { strings } from "../strings";

defineProps<{ inline?: boolean }>();
const emit = defineEmits<{ export: [format: ExportFormat] }>();
const text = strings.score.export;
</script>

<template>
  <div v-if="inline" class="export" data-export-menu role="group" :aria-label="text.open">
    <span class="quiet">{{ text.open }}</span>
    <button v-for="format in EXPORT_FORMATS" :key="format" type="button" class="btn btn-sm" :data-export="format" @click="emit('export', format)">{{ text.formats[format] }}</button>
  </div>
  <AppMenu v-else placement="bottom-start" :drawer-title="text.open" :aria-label="text.open">
    <template #trigger>
      <button type="button" class="btn btn-quiet btn-sm" data-export-menu>{{ text.open }}<ChevronDownIcon class="icon" aria-hidden="true" /></button>
    </template>
    <button v-for="format in EXPORT_FORMATS" :key="format" type="button" class="menu-item" role="menuitem" :data-export="format" @click="emit('export', format)">{{ text.formats[format] }}</button>
  </AppMenu>
</template>

<style scoped>
.export {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-xs);
}
</style>
