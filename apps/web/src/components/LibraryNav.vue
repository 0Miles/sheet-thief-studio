<script setup lang="ts">
// The pages one goes between, at the side of the library and in its drawer (docs/spec/library.md, section 1).
import BookIcon from "@master/icons-vue/native/16/soft/book";
import ClockIcon from "@master/icons-vue/native/16/soft/clock";
import HomeIcon from "@master/icons-vue/native/16/soft/home";
import MusicIcon from "@master/icons-vue/native/16/soft/music";
import ShieldIcon from "@master/icons-vue/native/16/soft/shield";
import TrashIcon from "@master/icons-vue/native/16/soft/trash";
import UsersIcon from "@master/icons-vue/native/16/soft/users";
import { computed } from "vue";
import { RouterLink, useRoute } from "vue-router";

import { useSessionStore } from "../stores/session";
import { strings } from "../strings";

const { pages, nav } = strings.library;
const session = useSessionStore();
const route = useRoute();

const LIBRARY = [
  { name: "home", label: strings.home.title, icon: HomeIcon },
  { name: "recent", label: pages.recent, icon: ClockIcon },
  { name: "my-scores", label: pages.mine, icon: MusicIcon },
  { name: "shared", label: pages.shared, icon: UsersIcon },
  { name: "trash", label: pages.trash, icon: TrashIcon },
];
const PHRASES = { name: "phrases", label: strings.home.phrases, icon: BookIcon };
const ADMIN = { name: "admin", label: strings.header.admin, icon: ShieldIcon };
const others = computed(() => (session.me?.isAdmin ? [PHRASES, ADMIN] : [PHRASES]));

/** A folder is in "my scores", however deep. */
const current = computed(() => (route.name === "folder" ? "my-scores" : route.name));
</script>

<template>
  <nav class="nav" :aria-label="nav">
    <RouterLink v-for="page in LIBRARY" :key="page.name" class="nav-item" :to="{ name: page.name }" :aria-current="current === page.name ? 'page' : undefined"><component :is="page.icon" class="icon" aria-hidden="true" />{{ page.label }}</RouterLink>
    <hr class="divider library-nav__divider" />
    <RouterLink v-for="page in others" :key="page.name" class="nav-item" :to="{ name: page.name }" :aria-current="current === page.name ? 'page' : undefined"><component :is="page.icon" class="icon" aria-hidden="true" />{{ page.label }}</RouterLink>
  </nav>
</template>

<style scoped>
.library-nav__divider {
  margin-block: var(--spacing-xs);
}
</style>
