<script setup lang="ts">
// The phrase library (docs/spec/phrases.md, section 4): my phrases in one flat list, most recently
// updated first, filtered by kind and searched by name. Making a blank phrase, renaming, copying
// and deleting are for devices that can be typed on only (`canType`); a phone or a tablet lists,
// filters and searches. Every device recognizes images: they are uploaded, and the review page
// opens; the recognitions not yet saved nor discarded are listed above the phrases (待審核).
import PlusIcon from "@master/icons-vue/native/16/soft/plus";
import ScanIcon from "@master/icons-vue/native/16/soft/scan";
import { AppConfirmDialog, AppModal, AppSelectField, AppTextField, Stack } from "@karyl-chan/ui";
import {
  createdPhrase,
  createdRecognition,
  duplicatedPhrase,
  type PartKind,
  partKindSchema,
  phraseLimits,
  phraseList,
  phraseRevision,
  type PhraseSummary,
  recognitionLimits,
  type RecognitionList,
  recognitionList,
} from "@studio/contracts";
import { blankFragment, PART_PRESET_IDS, PART_PRESETS, type PartPresetId } from "@studio/score-model";
import { onMounted, ref, watch } from "vue";
import { RouterLink, useRouter } from "vue-router";

import { ApiError, del, get, patchFor, postFor } from "../api";
import AppHeader from "../components/AppHeader.vue";
import { choices } from "../choices";
import { canType } from "../device";
import { uploadForm, uploadRefusal } from "../recognition";
import { errorText, strings } from "../strings";

const text = strings.phrases;
const editable = canType();
const KIND_CHOICES = [{ value: "" as const, label: text.allKinds }, ...choices(partKindSchema.options, (kind) => text.kinds[kind])];
const PRESET_CHOICES = choices(PART_PRESET_IDS, (id) => strings.presets[id]);
/** How long the search waits after the last key before asking. */
const SEARCH_DELAY_MS = 200;

const phrases = ref<PhraseSummary[] | null>(null);
const kind = ref<PartKind | "">("");
const search = ref("");
/** What to say when the list could not be asked for; null while all is well. */
const loadError = ref<string | null>(null);

/** Only the answer to the latest request is shown: an older one may come back after it. */
let asked = 0;

async function load(): Promise<void> {
  const query = new URLSearchParams();
  if (kind.value !== "") query.set("kind", kind.value);
  if (search.value.trim() !== "") query.set("q", search.value.trim());
  const request = ++asked;
  try {
    const list = (await get(`/api/phrases${query.size > 0 ? `?${query}` : ""}`, phraseList)).phrases;
    if (request !== asked) return;
    phrases.value = list;
    loadError.value = null;
  } catch (failure) {
    if (request !== asked) return;
    loadError.value = failure instanceof ApiError ? errorText(failure.code) : strings.unknownError;
    // Still an error of the page: it reaches the console, and the e2e tests' pageerror check.
    throw failure;
  }
}

onMounted(load);
onMounted(loadRecognitions);

// Recognizing images ----------------------------------------------------------------------------

const router = useRouter();
/** My recognitions not yet saved nor discarded; null until asked. */
const recognitions = ref<RecognitionList["recognitions"] | null>(null);
const picker = ref<HTMLInputElement>();
const uploading = ref(false);
/** What to say of an upload that did not go; empty while all is well. */
const uploadError = ref("");

async function loadRecognitions(): Promise<void> {
  recognitions.value = (await get("/api/recognitions", recognitionList)).recognitions;
}

/** When a recognition was started, as the list says it. */
function startedAt(createdAt: string): string {
  return new Date(createdAt).toLocaleString("zh-TW", { dateStyle: "short", timeStyle: "short" });
}

/** The images chosen, in their order, sent to be recognized; the review page then follows how it goes. */
async function recognize(): Promise<void> {
  const input = picker.value;
  const files = input?.files ? [...input.files] : [];
  // The same files chosen again are a change too.
  if (input) input.value = "";
  if (files.length === 0) return;
  uploadError.value = "";
  if (files.length > recognitionLimits.images.max) {
    uploadError.value = text.tooManyImages;
    return;
  }
  uploading.value = true;
  try {
    const { id } = await postFor("/api/recognitions", uploadForm(files), createdRecognition);
    await router.push({ name: "recognition", params: { id } });
  } catch (failure) {
    uploadError.value = uploadRefusal(failure);
  } finally {
    uploading.value = false;
  }
}
let searching: ReturnType<typeof setTimeout> | undefined;
// A new kind asks at once, for the search as typed so far too: the search's pending ask is not needed.
watch(kind, () => {
  clearTimeout(searching);
  return load();
});
// Only a change of what is searched for: spaces around it are not sent.
watch(
  () => search.value.trim(),
  () => {
    clearTimeout(searching);
    searching = setTimeout(load, SEARCH_DELAY_MS);
  },
);

// Every dialog of the page: which one is open, on which phrase, and what it is sending.
type Dialog = "create" | "rename" | "delete";
const dialog = ref<Dialog | null>(null);
const target = ref<PhraseSummary | null>(null);
const name = ref("");
const preset = ref<PartPresetId>("guitar6");
const error = ref("");
const sending = ref(false);

function open(which: Dialog, phrase: PhraseSummary | null = null): void {
  dialog.value = which;
  target.value = phrase;
  name.value = which === "create" ? strings.newPhrase.defaultName : (phrase?.name ?? "");
  preset.value = "guitar6";
  error.value = "";
}

function close(): void {
  if (!sending.value) dialog.value = null;
}

/** Do what a dialog or a button asks, then show the list as it now is; a refusal is said in the open dialog, or above the list. */
async function send(action: () => Promise<unknown>): Promise<void> {
  error.value = "";
  sending.value = true;
  try {
    await action();
    dialog.value = null;
  } catch (failure) {
    error.value = failure instanceof ApiError ? errorText(failure.code) : strings.unknownError;
    if (dialog.value === null) throw failure;
  } finally {
    sending.value = false;
  }
  await load();
}

function create(): Promise<void> {
  // A blank phrase: one empty bar of 4/4 for the preset chosen (docs/spec/phrases.md, section 3).
  return send(() => postFor("/api/phrases", { name: name.value, fragment: blankFragment(PART_PRESETS[preset.value]) }, createdPhrase));
}

function rename(): Promise<void> {
  // The revision the list shows now: after a refusal the list is asked again, and the next try is made from the latest.
  const phrase = phrases.value?.find((item) => item.id === target.value!.id) ?? target.value!;
  return send(() => patchFor(`/api/phrases/${phrase.id}`, { name: name.value, baseRevision: phrase.revision }, phraseRevision));
}

function duplicate(phrase: PhraseSummary): Promise<void> {
  return send(() => postFor(`/api/phrases/${phrase.id}/duplicate`, undefined, duplicatedPhrase));
}

function remove(): Promise<void> {
  const phrase = target.value!;
  return send(() => del(`/api/phrases/${phrase.id}`));
}
</script>

<template>
  <AppHeader />
  <main class="studio-page" :data-can-type="editable">
    <Stack gap="lg">
      <div class="page-head">
        <h1 class="heading heading-lg page-head__title">{{ text.title }}</h1>
        <button type="button" class="btn" :title="text.recognizeHelp" data-recognize :aria-busy="uploading || undefined" :disabled="uploading" @click="picker?.click()">
          <span v-if="uploading" class="spinner spinner-inline" aria-hidden="true"></span>
          <ScanIcon v-else class="icon" aria-hidden="true" />
          {{ text.recognize }}
        </button>
        <!-- No capture: a phone offers its camera and its photos alike (docs/spec/phrases.md, section 4). -->
        <input ref="picker" class="phrases__picker" type="file" accept="image/*" multiple tabindex="-1" aria-hidden="true" data-recognize-input @change="recognize" />
        <button v-if="editable" type="button" class="btn btn-primary" @click="open('create')"><PlusIcon class="icon" aria-hidden="true" />{{ text.newPhrase }}</button>
      </div>
      <div v-if="uploadError" class="alert alert-danger" role="alert" data-upload-error><div class="alert-body"><p class="alert-description">{{ uploadError }}</p></div></div>
      <section v-if="recognitions && recognitions.length > 0" class="card" data-pending>
        <header class="card-header"><h2 class="card-title">{{ text.pending }}</h2></header>
        <ul class="list">
          <li v-for="item in recognitions" :key="item.id" class="list-row" :data-recognition="item.id">
            <div class="list-body">
              <p class="list-title"><RouterLink class="link" :to="{ name: 'recognition', params: { id: item.id } }">{{ text.pendingStatus[item.status] }}</RouterLink></p>
              <p class="list-description">{{ text.pendingItem(item.pages, startedAt(item.createdAt)) }}</p>
            </div>
          </li>
        </ul>
      </section>
      <div class="field-row">
        <div class="phrases__kind"><AppSelectField v-model="kind" :label="text.kind" :options="KIND_CHOICES" /></div>
        <AppTextField v-model="search" class="phrases__search" :label="text.search" name="q" type="search" :maxlength="phraseLimits.name.max" />
      </div>
      <!-- A refusal of a button that opens no dialog (copying). -->
      <div v-if="error && dialog === null" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
      <div v-if="loadError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ loadError }}</p></div></div>
      <p v-else-if="phrases === null" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ strings.loading }}</p>
      <div v-else-if="phrases.length === 0" class="card">
        <div class="empty"><p class="empty-description">{{ kind === "" && search.trim() === "" ? text.empty : text.noMatch }}</p></div>
      </div>
      <div v-else class="card card-list">
        <ul class="list list-wrap phrases__list">
          <li v-for="phrase in phrases" :key="phrase.id" class="list-row" :data-phrase="phrase.id">
            <div class="list-body">
              <p class="list-title"><RouterLink class="list-link" :to="{ name: 'phrase', params: { id: phrase.id } }">{{ phrase.name }}</RouterLink></p>
              <p class="list-description">{{ text.details(phrase) }}</p>
            </div>
            <div v-if="editable" class="list-end phrases__actions">
              <button type="button" class="btn btn-quiet btn-sm" @click="open('rename', phrase)">{{ text.rename }}</button>
              <button type="button" class="btn btn-quiet btn-sm" :disabled="sending" @click="duplicate(phrase)">{{ text.duplicate }}</button>
              <button type="button" class="btn btn-quiet btn-sm" @click="open('delete', phrase)">{{ text.delete }}</button>
            </div>
          </li>
        </ul>
      </div>
    </Stack>

    <template v-if="editable">
      <AppModal :visible="dialog === 'create'" :title="strings.newPhrase.title" :close-label="strings.newPhrase.close" @close="close">
        <form id="phrases-view-form" @submit.prevent="create">
          <Stack gap="md">
            <AppTextField v-model="name" :label="strings.newPhrase.name" name="name" :maxlength="phraseLimits.name.max" autofocus required />
            <AppSelectField v-model="preset" name="preset" :label="strings.newPhrase.preset" :options="PRESET_CHOICES" />
            <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
          </Stack>
        </form>
        <template #footer>
          <button type="button" class="btn" @click="close">{{ strings.newPhrase.cancel }}</button>
          <button type="submit" form="phrases-view-form" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ strings.newPhrase.create }}</button>
        </template>
      </AppModal>
      <AppModal :visible="dialog === 'rename'" :title="strings.renamePhrase.title" :close-label="strings.renamePhrase.close" @close="close">
        <form id="phrases-view-form-2" @submit.prevent="rename">
          <Stack gap="md">
            <AppTextField v-model="name" :label="strings.renamePhrase.name" name="name" :maxlength="phraseLimits.name.max" autofocus required />
            <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
          </Stack>
        </form>
        <template #footer>
          <button type="button" class="btn" @click="close">{{ strings.renamePhrase.cancel }}</button>
          <button type="submit" form="phrases-view-form-2" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ strings.renamePhrase.save }}</button>
        </template>
      </AppModal>
      <AppConfirmDialog
        :visible="dialog === 'delete'"
        :title="strings.deletePhrase.title"
        :message="strings.deletePhrase.message(target?.name ?? '')"
        :confirm-label="strings.deletePhrase.confirm"
        :cancel-label="strings.deletePhrase.cancel"
        :loading-label="strings.loading"
        confirm-variant="danger"
        :loading="sending"
        :error="error || undefined"
        @close="close"
        @confirm="remove"
      />
    </template>
  </main>
</template>

<style scoped>
.phrases__list {
  padding-block: var(--spacing-3xs);
}
.phrases__kind {
  width: 11rem;
}
.phrases__search {
  flex: 1;
  min-width: 12rem;
}
.phrases__actions {
  display: flex;
  gap: var(--spacing-3xs);
}
/* Opened by its button: the picker itself is never seen. */
.phrases__picker {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  opacity: 0;
}
@media (max-width: 767px) {
  .phrases__kind,
  .phrases__search {
    width: 100%;
  }
}
</style>
