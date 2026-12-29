<script setup lang="ts">
// Which parts of a score are shown, chosen by the member for themselves (docs/spec/views.md,
// sections 6 and 7): any of them, at least one, or with one press a part alone.
import ChevronDownIcon from "@master/icons-vue/native/16/soft/chevron-down";
import { AppPopover } from "@karyl-chan/ui";
import { computed } from "vue";

import { strings } from "../strings";

const props = defineProps<{
  /** The parts to choose from, in the score's order. */
  parts: { id: string; name: string }[];
  /** Those shown, by id, in the score's order. */
  shown: readonly string[];
  /** Say on the button which parts are shown, where the page has no other sign of it (a phone). */
  named?: boolean;
}>();
const emit = defineEmits<{ show: [partIds: string[]] }>();
const text = strings.score.display;

/** The one part still shown cannot be hidden: a score shows at least one. */
const lastShown = computed(() => (props.shown.length === 1 ? props.shown[0] : undefined));
/** Where the keyboard is as the popover opens, which is drawn far from its button in the page's order. */
const first = computed(() => props.parts.find((part) => part.id !== lastShown.value)?.id);
const label = computed(() => {
  if (!props.named) return text.parts;
  const [part] = props.parts.filter(({ id }) => props.shown.includes(id));
  return text.shownParts(part?.name || strings.score.untitled, props.shown.length, props.parts.length);
});

function choose(partId: string, chosen: boolean): void {
  emit("show", props.parts.map(({ id }) => id).filter((id) => (id === partId ? chosen : props.shown.includes(id))));
}

function only(partId: string, close: () => void): void {
  emit("show", [partId]);
  close();
}
</script>

<template>
  <AppPopover :drawer-title="text.parts">
    <template #trigger>
      <button type="button" class="btn btn-quiet btn-sm part-chooser__button" data-display-parts :aria-label="named ? `${text.parts}：${label}` : undefined">
        <span class="part-chooser__label">{{ label }}</span><ChevronDownIcon class="icon" aria-hidden="true" />
      </button>
    </template>
    <template #default="{ close }">
      <fieldset class="fieldset" :aria-label="text.parts">
        <div v-for="part in parts" :key="part.id" class="part-chooser__part">
          <label class="check">
            <input
              type="checkbox"
              class="checkbox"
              :checked="shown.includes(part.id)"
              :disabled="part.id === lastShown"
              :autofocus="part.id === first"
              @change="choose(part.id, ($event.target as HTMLInputElement).checked)"
            />
            {{ part.name || strings.score.untitled }}
          </label>
          <button v-if="parts.length > 1" type="button" class="btn btn-quiet btn-xs" data-only-part :disabled="part.id === lastShown" :aria-label="text.onlyPart(part.name || strings.score.untitled)" @click="only(part.id, close)">{{ text.only }}</button>
        </div>
      </fieldset>
    </template>
  </AppPopover>
</template>

<style scoped>
.part-chooser__button {
  max-width: 100%;
}
.part-chooser__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.part-chooser__part {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
}
</style>
