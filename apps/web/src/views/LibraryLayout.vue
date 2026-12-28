<script setup lang="ts">
// The frame of the library (docs/spec/library.md, section 1), which stays while one goes from page
// to page in it: the bar with the search, the pages at the side, or in a drawer where there is no
// room for them, and the dialogs the pages open. It asks for the lists the pages show.
import MenuIcon from "@master/icons-vue/native/16/soft/menu";
import SearchIcon from "@master/icons-vue/native/16/soft/search";
import XIcon from "@master/icons-vue/native/16/soft/x";
import { AppToast } from "@karyl-chan/ui";
import { MAX_TITLE } from "@studio/score-model";
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { RouterView, useRoute, useRouter } from "vue-router";

import AppHeader from "../components/AppHeader.vue";
import ImportScoreDialog from "../components/ImportScoreDialog.vue";
import LibraryDialogs from "../components/LibraryDialogs.vue";
import LibraryNav from "../components/LibraryNav.vue";
import LibraryNewMenu from "../components/LibraryNewMenu.vue";
import NewScoreDialog from "../components/NewScoreDialog.vue";
import { type Asking, keepFocusOnPage, libraryFrameKey, useOpenFolder } from "../libraryFrame";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";

const text = strings.library;
const route = useRoute();
const router = useRouter();
const library = useLibraryStore();
const main = ref<HTMLElement>();

// The page --------------------------------------------------------------------------------------

/** The folder in the address; none on a page that shows none. */
const addressed = computed(() => (route.name === "folder" ? String(route.params.id) : undefined));
const { name: folderName, notFound } = useOpenFolder(() => addressed.value);

// Before the page is drawn, which then waits for the answer.
watch(
  () => route.fullPath,
  () => (route.meta.lists === undefined ? undefined : library[route.meta.lists].load()),
  { immediate: true },
);
watch(() => route.fullPath, keepFocusOnPage, { flush: "post" });
watch(
  () => (addressed.value === undefined ? route.meta.title : folderName.value),
  (title) => {
    if (title !== undefined) document.title = strings.app.pageTitle(title);
  },
  { immediate: true },
);
onUnmounted(() => {
  document.title = strings.app.name;
});

/** Back from another tab, where a score may have been changed, or from another day. */
function seenAgain(): void {
  if (document.visibilityState === "visible") void library.reload();
}
onMounted(() => document.addEventListener("visibilitychange", seenAgain));
onBeforeUnmount(() => document.removeEventListener("visibilitychange", seenAgain));

// The search ------------------------------------------------------------------------------------

/** What is searched for on /search; nothing on any other page. */
const searched = computed(() => (route.name === "search" && typeof route.query.q === "string" ? route.query.q : ""));
const query = ref(searched.value);
watch(searched, (words) => {
  query.value = words;
});

function search(): void {
  const q = query.value.trim();
  if (q !== "") void router.push({ name: "search", query: { q } });
}

// The drawer: the browser's own dialog, which keeps the keyboard in it and closes on Escape --------

const drawer = ref<HTMLDialogElement>();
const drawerButton = ref<HTMLButtonElement>();
const drawerOpen = ref(false);
/** The pages in it are made once it is opened, and stay as it slides away. */
const drawerUsed = ref(false);

async function openDrawer(): Promise<void> {
  drawerUsed.value = true;
  await nextTick();
  drawer.value?.showModal();
  drawerOpen.value = true;
}

const closeDrawer = () => drawer.value?.close();

function drawerClosed(): void {
  drawerOpen.value = false;
  // Safari gives a button pressed by the pointer no focus, so has none to give back.
  drawerButton.value?.focus();
}

/** A press beside the drawer lands on the dialog itself, outside its box; one on a page goes there, or is there already. */
function drawerPressed(event: MouseEvent): void {
  const on = event.target as Element;
  const box = drawer.value!.getBoundingClientRect();
  const beside = on === drawer.value && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
  if (beside || on.closest("a") !== null) closeDrawer();
}
// By the browser's own back and forward too.
watch(() => route.fullPath, closeDrawer);

// What the pages ask of the frame ---------------------------------------------------------------

/** Where what is made or imported goes: the folder one was in when asking for it; null at the top. */
const goesInto = ref<string | null>(null);
/** The folder in the address even before the lists have it: the server knows whether it is mine. */
function noteFolder(): void {
  goesInto.value = notFound.value ? null : (addressed.value ?? null);
}
const asking = ref<Asking | null>(null);
const creating = ref(false);
/** The file chosen to import; the import dialog is open while there is one. */
const importing = ref<File | null>(null);
const picker = ref<HTMLInputElement | null>(null);

/** The formats alphaTab reads (docs/spec/import-export.md, section 2): Guitar Pro 3 to 8, and MusicXML, compressed too. */
const IMPORT_TYPES = ".gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.xml,.mxl";

/** The file just chosen, to import; the picker is emptied, so that choosing the same file again chooses it anew. */
function chosen(): void {
  const input = picker.value;
  if (input === null) return;
  importing.value = input.files?.[0] ?? null;
  input.value = "";
}

/** Once the menu that asked has closed, and the keyboard is back on its button: that is where the dialog gives it back to. */
const afterMenu = (then: () => void) => void setTimeout(then);

provide(libraryFrameKey, {
  ask(what) {
    noteFolder();
    afterMenu(() => {
      asking.value = what;
    });
  },
  newScore() {
    noteFolder();
    afterMenu(() => {
      creating.value = true;
    });
  },
  importFile() {
    noteFolder();
    picker.value?.click();
  },
});
</script>

<template>
  <!-- By the script: the page's <base> would take the address of a fragment elsewhere. -->
  <a class="skip" href="#main" @click.prevent="main?.focus()">{{ text.skip }}</a>
  <div class="shell library-frame">
    <AppHeader framed class="shell-header">
      <template #start>
        <button ref="drawerButton" type="button" class="btn btn-quiet btn-square shell-toggle" :aria-label="text.openNav" :title="text.openNav" aria-haspopup="dialog" :aria-expanded="drawerOpen" data-open-nav @click="openDrawer"><MenuIcon class="icon" aria-hidden="true" /></button>
      </template>
      <form class="library-frame__search" role="search" @submit.prevent="search">
        <div class="input-group">
          <button type="submit" class="btn btn-quiet btn-square btn-sm" :aria-label="text.submitSearch" :title="text.submitSearch"><SearchIcon class="icon" aria-hidden="true" /></button>
          <input v-model="query" type="search" class="input-group-field" name="library-search" :aria-label="text.search" :placeholder="text.search" :maxlength="MAX_TITLE" autocomplete="off" enterkeyhint="search" />
        </div>
      </form>
    </AppHeader>
    <div class="shell-sidebar library-frame__side">
      <LibraryNewMenu />
      <LibraryNav />
    </div>
    <main id="main" ref="main" class="shell-main library-frame__main" tabindex="-1"><RouterView /></main>
  </div>

  <!-- AppModal is no drawer: at a phone's width it is a sheet from the bottom (docs/agents/ui.md). -->
  <dialog ref="drawer" class="dialog dialog-drawer dialog-drawer-start" :aria-label="text.nav" data-nav-drawer @close="drawerClosed" @click="drawerPressed">
    <template v-if="drawerUsed">
      <header class="dialog-header"><p class="dialog-title">{{ strings.app.name }}</p></header>
      <div class="dialog-body"><LibraryNav /></div>
      <button type="button" class="btn btn-quiet btn-square btn-sm dialog-close" :aria-label="text.close" @click="closeDrawer"><XIcon class="icon" aria-hidden="true" /></button>
    </template>
  </dialog>

  <input ref="picker" type="file" :accept="IMPORT_TYPES" :aria-label="strings.home.importFile" hidden @change="chosen" />
  <NewScoreDialog :visible="creating" :folder-id="goesInto" @close="creating = false" />
  <ImportScoreDialog :file="importing" :folder-id="goesInto" @close="importing = null" />
  <LibraryDialogs :asking="asking" :folder-id="goesInto" @close="asking = null" />
  <AppToast :label="text.notices" :close-label="text.dismiss" />
</template>

<style scoped>
.library-frame {
  --shell-header: var(--studio-header);
}
.library-frame__search {
  flex: 1 1 6rem;
  min-width: 0;
  max-width: 40rem;
}
.library-frame__search .input-group-field {
  text-overflow: ellipsis;
}
.library-frame__side {
  gap: var(--spacing-md);
  padding: var(--spacing-md) var(--spacing-sm);
}
/* Given the focus by the script only, after what had it is gone. */
.library-frame__main:focus,
.library-frame__main :deep(h1:focus) {
  outline: none;
}
</style>
