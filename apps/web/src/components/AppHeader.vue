<script setup lang="ts">
// The bar at the top of every page: the app's name, the pages one goes between, and the account's
// menu. On a phone, where the bar has no room for the pages, they are in the menu too.
import ChevronDownIcon from "@master/icons-vue/native/16/soft/chevron-down";
import { AppMenu, useBreakpoint } from "@karyl-chan/ui";
import { ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import { strings } from "../strings";
import { useSessionStore } from "../stores/session";

const session = useSessionStore();
const router = useRouter();
const { isMobile } = useBreakpoint();
const leaving = ref(false);
const text = strings.header;

async function logout(): Promise<void> {
  if (leaving.value) return;
  leaving.value = true;
  try {
    await session.logout();
    await router.push({ name: "login" });
  } finally {
    leaving.value = false;
  }
}
</script>

<template>
  <header class="navbar navbar-pane app-header">
    <RouterLink class="navbar-brand" to="/">{{ strings.app.name }}</RouterLink>
    <!-- Nobody's pages on one open without logging in (a guest's); none to go to while the password must be changed first. -->
    <nav v-if="session.me && !session.me.mustChangePassword" class="navbar-nav" :aria-label="text.pages">
      <RouterLink class="navbar-link" :to="{ name: 'home' }">{{ strings.home.title }}</RouterLink>
      <RouterLink class="navbar-link" :to="{ name: 'phrases' }">{{ strings.home.phrases }}</RouterLink>
      <RouterLink v-if="session.me.isAdmin" class="navbar-link" :to="{ name: 'admin' }">{{ text.admin }}</RouterLink>
    </nav>
    <div v-if="session.me" class="navbar-end">
      <AppMenu :drawer-title="session.me.displayName" data-account-menu>
        <template #trigger>
          <button type="button" class="btn btn-quiet btn-sm" data-account :aria-busy="leaving || undefined">
            <span class="app-header__account">{{ session.me.displayName }}</span>
            <ChevronDownIcon class="icon" aria-hidden="true" />
          </button>
        </template>
        <template v-if="!session.me.mustChangePassword">
          <template v-if="isMobile">
            <RouterLink class="menu-item" role="menuitem" :to="{ name: 'home' }">{{ strings.home.title }}</RouterLink>
            <RouterLink class="menu-item" role="menuitem" :to="{ name: 'phrases' }">{{ strings.home.phrases }}</RouterLink>
            <RouterLink v-if="session.me.isAdmin" class="menu-item" role="menuitem" :to="{ name: 'admin' }">{{ text.admin }}</RouterLink>
            <hr class="menu-separator" />
          </template>
          <RouterLink class="menu-item" role="menuitem" :to="{ name: 'account' }">{{ text.account }}</RouterLink>
        </template>
        <button type="button" class="menu-item" role="menuitem" @click="logout">{{ text.logout }}</button>
      </AppMenu>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  --navbar-height: var(--studio-header);
}
/* A long name is cut off, not the bar's other end, however narrow the screen. */
.app-header .navbar-end {
  flex: 0 1 auto;
  min-width: 0;
}
.app-header [data-account] {
  flex-shrink: 1;
  min-width: 0;
}
.app-header__account {
  max-width: 12rem;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
