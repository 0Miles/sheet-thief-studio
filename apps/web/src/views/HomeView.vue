<script setup lang="ts">
// My scores (docs/spec/routes.md, section 1): the scores I am a member of, most recently updated
// first, creating a new one in its dialog or importing a file as one (docs/spec/import-export.md,
// section 2); below them the scores I own and deleted in the
// last 30 days, to restore (docs/spec/accounts.md, section 8), a block nobody else sees.
import MusicSheetIcon from "@master/icons-vue/native/20/soft/music";
import PlusIcon from "@master/icons-vue/native/16/soft/plus";
import UploadIcon from "@master/icons-vue/native/16/soft/upload";
import { Stack } from "@karyl-chan/ui";
import { DELETED_SCORE_DAYS, type DeletedScore, deletedScoreList, type ScoreSummary, scoreList } from "@studio/contracts";
import { onMounted, ref } from "vue";
import { RouterLink } from "vue-router";

import { get, post, refusal } from "../api";
import AppHeader from "../components/AppHeader.vue";
import ImportScoreDialog from "../components/ImportScoreDialog.vue";
import NewScoreDialog from "../components/NewScoreDialog.vue";
import { strings } from "../strings";

const text = strings.home;

const scores = ref<ScoreSummary[] | null>(null);
/** The scores I own and deleted, the last deleted first: empty for anyone who has none. */
const deleted = ref<DeletedScore[]>([]);
/** A restoration is being sent: one at a time. */
const restoring = ref(false);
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

/** What to say when the list could not be asked for; null while all is well. */
const loadError = ref<string | null>(null);

/** What to say when a score could not be restored; null while all is well. */
const restoreError = ref<string | null>(null);


/** Both lists as the server has them now. */
async function load(): Promise<void> {
  const [mine, gone] = await Promise.all([get("/api/scores", scoreList), get("/api/scores/deleted", deletedScoreList)]);
  scores.value = mine.scores;
  deleted.value = gone.scores;
}

onMounted(async () => {
  try {
    await load();
  } catch (failure) {
    loadError.value = refusal(failure);
    // Still an error of the page: it reaches the console, and the e2e tests' pageerror check.
    throw failure;
  }
});

/** The day the score is deleted for good, as the reader's own calendar says it. */
function lastDay(score: DeletedScore): string {
  const day = new Date(score.deletedAt);
  day.setDate(day.getDate() + DELETED_SCORE_DAYS);
  return day.toLocaleDateString("zh-TW");
}

/** Back among my scores; the lists are asked again after a refusal too, which may mean the one shown was no longer the server's. */
async function restore(score: DeletedScore): Promise<void> {
  restoreError.value = null;
  restoring.value = true;
  try {
    await post(`/api/scores/${score.id}/restore`);
  } catch (failure) {
    restoreError.value = refusal(failure);
  }
  try {
    await load();
  } catch (failure) {
    restoreError.value = refusal(failure);
  } finally {
    restoring.value = false;
  }
}
</script>

<template>
  <AppHeader />
  <main class="studio-page">
    <Stack gap="lg">
      <div class="page-head">
        <h1 class="heading heading-lg page-head__title">{{ text.title }}</h1>
        <button type="button" class="btn" @click="picker?.click()"><UploadIcon class="icon" aria-hidden="true" />{{ text.importScore }}</button>
        <input ref="picker" type="file" :accept="IMPORT_TYPES" :aria-label="text.importFile" hidden @change="chosen" />
        <button type="button" class="btn btn-primary" @click="creating = true"><PlusIcon class="icon" aria-hidden="true" />{{ text.newScore }}</button>
      </div>
      <div v-if="loadError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ loadError }}</p></div></div>
      <p v-else-if="scores === null" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ strings.loading }}</p>
      <div v-else-if="scores.length === 0" class="card">
        <div class="empty">
          <span class="icon-frame empty-media" aria-hidden="true"><MusicSheetIcon class="icon" /></span>
          <p class="empty-description">{{ text.empty }}</p>
        </div>
      </div>
      <div v-else class="card card-list">
        <ul class="list list-interactive list-wrap home__scores">
          <li v-for="score in scores" :key="score.id">
            <RouterLink :to="{ name: 'score', params: { id: score.id } }" class="list-row">
              <span class="list-body">
                <span class="list-title">{{ score.title }}</span>
                <span v-if="score.artist" class="list-description">{{ score.artist }}</span>
              </span>
              <span class="list-end"><span class="badge">{{ text.roles[score.role] }}</span></span>
            </RouterLink>
          </li>
        </ul>
      </div>
      <div v-if="restoreError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ restoreError }}</p></div></div>
      <section v-if="deleted.length > 0" class="card" :aria-label="text.deleted.title">
        <header class="card-header">
          <h2 class="card-title">{{ text.deleted.title }}</h2>
          <p class="card-description">{{ text.deleted.help }}</p>
        </header>
        <ul class="list list-wrap">
          <li v-for="score in deleted" :key="score.id" class="list-row" :data-deleted="score.id">
            <div class="list-body">
              <p class="list-title">{{ score.title }}</p>
              <p class="list-description"><template v-if="score.artist">{{ score.artist }} · </template>{{ text.deleted.until(lastDay(score)) }}</p>
            </div>
            <button type="button" class="btn btn-sm list-end" :disabled="restoring" :aria-label="text.deleted.restoreOf(score.title)" @click="restore(score)">{{ text.deleted.restore }}</button>
          </li>
        </ul>
      </section>
    </Stack>
    <NewScoreDialog :visible="creating" @close="creating = false" />
    <ImportScoreDialog :file="importing" @close="importing = null" />
  </main>
</template>

<style scoped>
.home__scores {
  padding: var(--spacing-2xs);
  --list-inset: calc(1.25rem - var(--spacing-2xs));
}
</style>
