<script setup lang="ts">
// The menu of one item of the library, on its card or its row, or beside the name of its page: its
// button is named by the item.
// What is in it is made once it is asked for: a library has hundreds of these.
import MoreIcon from "@master/icons-vue/native/16/soft/more-vertical";
import { AppMenu } from "@karyl-chan/ui";
import { ref } from "vue";

import { strings } from "../strings";

defineProps<{ name: string }>();
const text = strings.library;
const used = ref(false);
</script>

<template>
  <AppMenu :drawer-title="text.menuOf(name)" :aria-label="text.menuOf(name)">
    <template #trigger>
      <button type="button" class="btn btn-quiet btn-square btn-sm" :aria-label="text.menuOf(name)" :title="text.columns.actions" @click="used = true"><MoreIcon class="icon" aria-hidden="true" /></button>
    </template>
    <slot v-if="used" />
  </AppMenu>
</template>
