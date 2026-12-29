<script setup lang="ts">
// The bar at the top of every page: the app's name, the pages one goes between, and the account's
// menu. On a phone, where the bar has no room for the pages, they are in the menu too. The library
// and a score have the search in place of the pages: in the frame of the library these are at its
// side, on a score's pages in the menu, on a wide screen too.
import ChevronDownIcon from "@master/icons-vue/native/16/soft/chevron-down";
import HomeIcon from "@master/icons-vue/native/16/soft/home";
import { AppMenu, useBreakpoint } from "@karyl-chan/ui";
import { computed, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import { strings } from "../strings";
import { useSessionStore } from "../stores/session";
import LibrarySearch from "./LibrarySearch.vue";

/**
 * `framed`: in the frame of the library (views/LibraryLayout.vue), whose slot comes before the name.
 * `search`: on a page of a score, the search of the library in place of the pages.
 */
const { framed = false, search = false } = defineProps<{ framed?: boolean; search?: boolean }>();
defineSlots<{ start?(): unknown }>();

const session = useSessionStore();
const router = useRouter();
const { isMobile } = useBreakpoint();
const leaving = ref(false);
const text = strings.header;
/** Nobody's pages, nor a library to search, on one open without logging in (a guest's); none to go to while the password must be changed first. */
const member = computed(() => session.me !== null && !session.me.mustChangePassword);
const searching = computed(() => member.value && (framed || search));
/** Where the pages are in the menu: they are nowhere else then. */
const pagesInMenu = computed(() => !framed && (search || isMobile.value));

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
  <header class="navbar navbar-pane app-header" :class="{ 'app-header--search': searching, 'app-header--framed': framed }">
    <slot name="start" />
    <!-- On a phone the search has the name's place; what leads home there is the drawer in the library, this on a score. -->
    <RouterLink v-if="searching && !framed" class="btn btn-quiet btn-square app-header__home" to="/" :aria-label="strings.home.title" :title="strings.home.title"><HomeIcon class="icon" aria-hidden="true" /></RouterLink>
    <RouterLink class="navbar-brand" to="/">{{ strings.app.name }}</RouterLink>
    <LibrarySearch v-if="searching" />
    <nav v-else-if="member" class="navbar-nav" :aria-label="text.pages">
      <RouterLink class="navbar-link" :to="{ name: 'home' }">{{ strings.home.title }}</RouterLink>
      <RouterLink class="navbar-link" :to="{ name: 'phrases' }">{{ strings.home.phrases }}</RouterLink>
      <RouterLink v-if="session.me?.isAdmin" class="navbar-link" :to="{ name: 'admin' }">{{ text.admin }}</RouterLink>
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
          <template v-if="pagesInMenu">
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
/* The search takes the room there is; the drawer's button, or the one that leads home, has the name's place on a phone. */
.app-header--search .navbar-end {
  max-width: max(40%, 8rem);
  margin-inline-start: auto;
}
.app-header__home {
  display: none;
}
@container shell (inline-size < 48rem) {
  /* A second line where a large text leaves no room to type a search. */
  .app-header--framed {
    flex-wrap: wrap;
    gap: 0 var(--spacing-xs);
  }
  .app-header--framed .navbar-brand {
    display: none;
  }
}
/* On a score's page, which is no shell. Always one line: the score fills the window under it. */
@media (width < 48rem) {
  .app-header--search:not(.app-header--framed) {
    gap: var(--spacing-xs);
  }
  .app-header--search:not(.app-header--framed) .navbar-brand {
    display: none;
  }
  .app-header__home {
    display: inline-flex;
  }
  /* With a large text too there is room to type in, and the menu's arrow to press: the account's name is cut off first. */
  .app-header--search:not(.app-header--framed) .library-search {
    min-width: min(7rem, 45%);
  }
  .app-header--search:not(.app-header--framed) [data-account] {
    padding-inline: var(--spacing-xs);
  }
}
</style>
