<script setup lang="ts">
// A musical icon (src/musicIcons.ts) in the colour of the text around it, as big as that text
// unless the holder sets a `font-size` or a size. It says nothing to assistive technology: the
// button that holds it has the label.
import { computed } from "vue";

import { LINE_WIDTH, MUSIC_ICONS, type MusicIconName, type MusicIconShape } from "../musicIcons";

const props = defineProps<{ name: MusicIconName }>();

const shape = computed<MusicIconShape>(() => MUSIC_ICONS[props.name]);
</script>

<template>
  <svg class="music-icon" :viewBox="shape.viewBox" width="1em" height="1em" aria-hidden="true" focusable="false" :data-music-icon="name">
    <path v-for="(d, index) in shape.paths" :key="`path-${index}`" :d="d" fill="currentColor" />
    <path v-for="(d, index) in shape.lines" :key="`line-${index}`" :d="d" fill="none" stroke="currentColor" :stroke-width="LINE_WIDTH" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
</template>

<style scoped>
.music-icon {
  display: inline-block;
  flex: none;
  vertical-align: middle;
}
</style>
