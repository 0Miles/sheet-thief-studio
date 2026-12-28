<script setup lang="ts">
// The dialogs of the library (docs/spec/library.md, sections 2, 4 and 5), one of each for all its
// pages: a new folder, another name, another place, and the questions asked before something goes.
// What was done is said once it is; a refusal is said in the dialog, which keeps what was typed.
import { AppConfirmDialog, AppModal, AppTextField, useToastStore } from "@karyl-chan/ui";
import { folderLimits } from "@studio/contracts";
import { MAX_TITLE } from "@studio/score-model";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { type LibraryItem, ownedInside, placeOf } from "../library";
import { type Asking, keepFocusOnPage, libraryRefusal } from "../libraryFrame";
import { movedText } from "../libraryShown";
import { useLibraryStore } from "../stores/library";
import { strings } from "../strings";
import LibraryMoveDialog from "./LibraryMoveDialog.vue";

/** What is asked; a dialog is open while there is something. `folderId`: where a new folder goes. */
const props = defineProps<{ asking: Asking | null; folderId: string | null }>();
const emit = defineEmits<{ close: [] }>();

const text = strings.library;
const library = useLibraryStore();
const toast = useToastStore();
const route = useRoute();
const router = useRouter();

/** What the dialog is about, kept while it closes. */
const about = ref<Asking | null>(null);
const name = ref("");
const error = ref("");
const sending = ref(false);

watch(
  () => props.asking,
  (asking) => {
    if (asking === null) return;
    about.value = asking;
    name.value = asking.what === "rename" ? asking.item.name : "";
    error.value = "";
  },
  { immediate: true },
);

function close(): void {
  if (sending.value) return;
  emit("close");
  // What opened the dialog may be gone from the page with what it was about.
  keepFocusOnPage();
}
// It goes with the page it was opened on, unless a request is under way, which it is to say the refusal of.
watch(
  () => route.fullPath,
  () => {
    if (!sending.value) emit("close");
  },
);

/** Do what the dialog asks, then say it. */
async function send(action: () => Promise<unknown>, said: string): Promise<void> {
  if (sending.value) return;
  error.value = "";
  sending.value = true;
  try {
    await action();
  } catch (failure) {
    error.value = libraryRefusal(failure);
    return;
  } finally {
    sending.value = false;
  }
  toast.show(said, "success");
  close();
}

// The two that ask for a name -------------------------------------------------------------------

const renamed = computed(() => (about.value?.what === "rename" ? about.value.item : null));
/** The field of a score's title, or of a folder's name. */
const field = computed(() =>
  renamed.value?.kind === "score" ? { label: text.scoreTitle, max: MAX_TITLE, rule: text.scoreTitleRule } : { label: text.folderName, max: folderLimits.name.max, rule: text.folderNameRule },
);

function submitName(): Promise<void> | void {
  const given = name.value.trim();
  if (given === "") {
    error.value = field.value.rule;
    return;
  }
  const item = renamed.value;
  if (item === null) return send(() => library.createFolder(given, props.folderId), text.done.folderMade(given));
  if (given === item.name) return close();
  return send(() => library.rename(item, given), text.done.renamed(given));
}

const moved = computed(() => (props.asking?.what === "move" ? props.asking.item : null));
function move(folderId: string | null): Promise<void> | void {
  const item = moved.value;
  if (item !== null) return send(() => library.move(item, folderId), movedText(item, folderId, library.live.value?.folders ?? []));
}

// The questions ---------------------------------------------------------------------------------

interface Question {
  title: string;
  message: string;
  confirm: string;
  action: () => Promise<unknown>;
  done: string;
}

/** From the page of the folder that is now in the trash to where it was; Back does not return to it. */
async function leavePageOf(item: LibraryItem, parent: string | null): Promise<void> {
  if (route.name !== "folder" || route.params.id !== item.id) return;
  await router.replace(parent === null ? { name: "my-scores" } : { name: "folder", params: { id: parent } });
}

/** What is asked before something goes, and what other members lose with it. */
const question = computed<Question | null>(() => {
  const asking = about.value;
  if (asking === null) return null;
  switch (asking.what) {
    case "trash": {
      const { item } = asking;
      const { folders, scores } = library.live.value ?? { folders: [], scores: [] };
      const message = item.kind === "score" ? text.trash.score(item.name) : text.trash.folder(item.name, ownedInside(item.id, folders, scores).length);
      return { title: text.actions.trash, message, confirm: text.trash.confirm, action: () => library.trash(item, () => leavePageOf(item, placeOf(item, folders))), done: text.done.trashed(item.name) };
    }
    case "leave": {
      const { item } = asking;
      const { leave } = strings.settings.members;
      return { title: leave.title, message: leave.message(item.name), confirm: leave.confirm, action: () => library.leave(item.id), done: text.done.left(item.name) };
    }
    case "deleteForGood": {
      const { item } = asking;
      const { title, confirm } = text.deleteForGood;
      return { title, message: text.deleteForGood[item.kind](item.name), confirm, action: () => library.deleteForGood(item), done: text.done.deletedForGood(item.name) };
    }
    case "emptyTrash":
      return { title: text.emptyTrash, message: text.deleteForGood.all, confirm: text.deleteForGood.confirm, action: () => library.emptyTrash(), done: text.done.trashEmptied };
    default:
      return null;
  }
});
const asksName = computed(() => props.asking?.what === "newFolder" || props.asking?.what === "rename");
const asksQuestion = computed(() => props.asking !== null && question.value !== null);

function confirm(): Promise<void> | void {
  const asked = question.value;
  if (asked !== null) return send(asked.action, asked.done);
}
</script>

<template>
  <AppModal :visible="asksName" :title="renamed === null ? text.newFolder : text.rename[renamed.kind]" :close-label="text.close" @close="close">
    <form id="library-name-form" @submit.prevent="submitName">
      <AppTextField v-model="name" :label="field.label" name="name" :maxlength="field.max" :error="error || undefined" autocomplete="off" autofocus required />
    </form>
    <template #footer>
      <button type="button" class="btn" @click="close">{{ text.cancel }}</button>
      <button type="submit" form="library-name-form" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ renamed === null ? text.create : text.rename.save }}</button>
    </template>
  </AppModal>
  <LibraryMoveDialog :item="moved" :sending="sending" :error="error" @close="close" @move="move" />
  <AppConfirmDialog
    :visible="asksQuestion"
    :title="question?.title ?? ''"
    :message="question?.message ?? ''"
    :confirm-label="question?.confirm ?? ''"
    :cancel-label="text.cancel"
    :loading-label="strings.loading"
    :close-label="text.close"
    confirm-variant="danger"
    :loading="sending"
    :error="error || undefined"
    @close="close"
    @confirm="confirm"
  />
</template>
