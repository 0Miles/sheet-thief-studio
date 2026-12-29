<script setup lang="ts">
// Playing together with the others on the score (docs/spec/playback.md, section 8), in the
// Read view: one button that joins, or starts it, and leaves; and how many play along.
import UsersIcon from "@master/icons-vue/native/16/soft/users";
import { computed } from "vue";

import { strings } from "../strings";

const props = defineProps<{
  /** From the press on, before the server has answered. */
  joined: boolean;
  /** How many tabs play together now, this one too when it does; 0 while nobody does. */
  listeners: number;
  /** Whether it can be joined or started now: not offline, nor by a guest while nobody plays together. */
  usable: boolean;
}>();
const emit = defineEmits<{ join: []; leave: [] }>();
const text = strings.score.together;
const title = computed(() => (props.joined ? text.leaveTitle : props.listeners > 0 ? text.joinTitle : text.startTitle));
</script>

<template>
  <button type="button" class="btn btn-quiet btn-sm" data-together :aria-pressed="joined" :title="title" :disabled="!joined && !usable" @click="joined ? emit('leave') : emit('join')">
    <UsersIcon class="icon" aria-hidden="true" />{{ joined && listeners > 0 ? text.playing(listeners) : text.name }}
  </button>
</template>
