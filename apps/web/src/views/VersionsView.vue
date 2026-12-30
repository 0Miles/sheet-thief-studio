<script setup lang="ts">
// A score's versions (`/scores/:id/versions`; docs/spec/collab.md, section 8; docs/spec/routes.md,
// 3.6): every member, a Viewer too, lists them and previews one, drawn and played read-only as the
// Read view draws a score; the preview never connects to /collab and changes nothing. An Owner or
// an Editor names a version (a named one is never deleted on its own), saves what the score is now
// as a named version, and restores one: a page of the score's (ScorePage), which holds the score
// open under it, the version is written in that document once the server made a version of what
// the score is now (restore.ts), and the member is back on the score, where Ctrl+Z undoes it
// (docs/spec/collab.md, 8.5). Anyone who is not a member sees the 404 page.
import ArrowLeftIcon from "@master/icons-vue/native/16/soft/arrow-left";
import { AppConfirmDialog, AppTextField, Cluster, Stack } from "@karyl-chan/ui";
import { createdVersion, type ScoreDetails, scoreDetails, scoreSchema, versionLimits, versionList, type VersionSummary, versionSummary } from "@studio/contracts";
import { keyNameOf } from "@studio/score-editor";
import type { ScoreJSON } from "@studio/score-model";
import { createAlphaTabEngine, type PlayerState, type ScoreEngine } from "@studio/score-render";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { RouterLink, useRouter } from "vue-router";

import { roleCanType } from "../access";
import { ApiError, get, patchFor, postFor, refusal } from "../api";
import { correctLatency } from "../calibration";
import AppHeader from "../components/AppHeader.vue";
import DrawFailed from "../components/DrawFailed.vue";
import PlayerControls from "../components/PlayerControls.vue";
import { keyPlatform } from "../device";
import { drawFailure } from "../drawFailure";
import { type RestoreTarget, restoreVersion } from "../restore";
import { followTheme, scoreFontOf } from "../scoreColors";
import { strings } from "../strings";
import { exposeForTests } from "../testHook";
import NotFoundView from "./NotFoundView.vue";
import { fontDirectory, soundFontUrl } from "../served";

/** The score open under this page, which a version is restored in. */
const props = defineProps<{ id: string; restoreTarget: RestoreTarget }>();
const router = useRouter();
const text = strings.versions;
const path = `/api/scores/${props.id}/versions`;
const MAX_NAME = versionLimits.name.max;
/** The key that undoes a restore, back on the score. */
const undoKey = keyNameOf({ effect: "undo" }, null, keyPlatform());

const details = ref<ScoreDetails | null>(null);
const notFound = ref(false);
/** What to say when something could not be done; null while all is well. */
const error = ref<string | null>(null);
/** The versions, the latest first; null until known. */
const versions = ref<VersionSummary[] | null>(null);
/** An Owner or an Editor: they name versions and save new ones (docs/spec/routes.md, 3.6). */
const canWrite = computed(() => details.value !== null && roleCanType(details.value.role));

const when = new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeStyle: "medium" });
const timeOf = (version: VersionSummary) => when.format(new Date(version.createdAt));

// The version being named, and the name typed for it.
const naming = ref<string | null>(null);
const nameDraft = ref("");
// The name of a version to save now.
const newName = ref("");
const sending = ref(false);

// The preview: the version chosen, its content once it came, and the score drawn of it.
const selected = ref<string | null>(null);
const previewed = shallowRef<ScoreJSON | null>(null);
const previewError = ref<string | null>(null);
/** The version chosen is drawn: e2e tests wait for `data-ready` (docs/spec/testing.md, section 2). */
const drawnVersion = ref<string | null>(null);
/** Whether the version could not be drawn (`drawFailure`). */
const { failed: drawFailed, watch: watchDrawing, retry: retryDrawing } = drawFailure();
const host = ref<HTMLElement>();
let engine: ScoreEngine | undefined;
/** Stop drawing the score in the theme's colours as it changes. */
let stopTheme: (() => void) | undefined;
/** The version last handed to the renderer: drawn once it reports so. */
let drawing: string | null = null;
const playerState = ref<PlayerState>("loading");
/** Nothing to stop: never started, or stopped. */
const stopped = ref(true);
const playingBar = ref<number | null>(null);
/** Counts the previews asked for: an answer that comes after a newer one was asked for is dropped. */
let previewing = 0;

/** The version the member asked to restore, while the question is asked. */
const restoring = ref<VersionSummary | null>(null);

const selectedVersion = computed(() => versions.value?.find((version) => version.id === selected.value) ?? null);

const hideFromTests = exposeForTests({
  scoreJson: () => previewed.value,
  cursor: () => null,
  flags: () => [],
  player: () => engine?.player.settings() ?? null,
});

async function loadList(): Promise<void> {
  versions.value = (await get(path, versionList)).versions;
}

onMounted(async () => {
  try {
    details.value = await get(`/api/scores/${props.id}`, scoreDetails);
    await loadList();
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 404) {
      notFound.value = true;
      return;
    }
    error.value = refusal(failure);
    // Still an error of the page: it reaches the console, and the e2e tests' pageerror check.
    throw failure;
  }
  await nextTick();
  if (host.value === undefined) return;
  // As the Read view draws a score: in a worker, a click sending playback there.
  engine = createAlphaTabEngine(host.value, { fontDirectory: fontDirectory(), soundFont: soundFontUrl(), useWorkers: true, seekOnClick: true, textFont: scoreFontOf(host.value) });
  stopTheme = followTheme(engine.renderer, host.value);
  engine.renderer.onRendered(() => {
    drawnVersion.value = drawing;
  });
  watchDrawing(engine.renderer);
  engine.player.setLatencyCorrection(correctLatency);
  engine.player.onState((state) => {
    playerState.value = state;
  });
  engine.player.onHeard((position) => {
    if (stopped.value || engine === undefined) return;
    const played = engine.player.barAt(position.tick);
    if (played !== null) playingBar.value = played.index + 1;
  });
  engine.player.onFinished(showStopped);
});

onBeforeUnmount(() => {
  hideFromTests();
  stopTheme?.();
  engine?.destroy();
});

/** Draw the version: its content as the server brings it to the current schema. */
async function preview(version: VersionSummary): Promise<void> {
  const asked = ++previewing;
  selected.value = version.id;
  previewError.value = null;
  stop();
  try {
    const score = await get(`${path}/${version.id}`, scoreSchema);
    if (asked !== previewing) return;
    previewed.value = score;
    drawnVersion.value = null;
    drawing = version.id;
    engine?.renderer.setScore(score);
  } catch (failure) {
    if (asked !== previewing) return;
    previewed.value = null;
    previewError.value = refusal(failure);
  }
}

function showStopped(): void {
  stopped.value = true;
  playingBar.value = null;
}

function stop(): void {
  if (engine === undefined || engine.player.state === "loading") return;
  showStopped();
  engine.player.stop();
}

function togglePlay(): void {
  const player = engine?.player;
  if (player === undefined) return;
  if (player.state === "playing") {
    player.pause();
  } else if (player.state === "paused") {
    stopped.value = false;
    player.play();
  }
}

function startNaming(version: VersionSummary): void {
  naming.value = version.id;
  nameDraft.value = version.name ?? "";
}

/** Do something the member asked for, `sending` meanwhile; a refusal is said above the list. */
async function send(action: () => Promise<void>): Promise<void> {
  error.value = null;
  sending.value = true;
  try {
    await action();
  } catch (failure) {
    error.value = refusal(failure);
  } finally {
    sending.value = false;
  }
}

/** Name the version, or take its name away when the field is left empty. */
function saveName(version: VersionSummary): Promise<void> {
  return send(async () => {
    const trimmed = nameDraft.value.trim();
    const named = await patchFor(`${path}/${version.id}`, { name: trimmed === "" ? null : trimmed }, versionSummary);
    versions.value = versions.value?.map((item) => (item.id === named.id ? named : item)) ?? null;
    naming.value = null;
  });
}

/**
 * Restore the version, the question answered: a version of what the score is now first, then the
 * version written over the score this tab has open, and the member back on it. Nothing is
 * restored when the server could not make that version first.
 */
async function restore(): Promise<void> {
  const version = restoring.value;
  restoring.value = null;
  if (version === null) return;
  await send(async () => {
    const result = await restoreVersion(props.id, version.id, props.restoreTarget);
    if (result === "restored") {
      await router.push({ name: "score", params: { id: props.id } });
      return;
    }
    // A score locked on its page says why there, rather than "still loading".
    error.value = typeof result === "string" ? text.restore[result] : strings.score.readOnly[result.locked];
    // The version made before, if any, is in the list now.
    if (result === "notWritten") await loadList();
  });
}

/** Save what the score is now on the server as a version with this name; it heads the list. */
function saveNow(): Promise<void> {
  return send(async () => {
    await postFor(path, { name: newName.value.trim() }, createdVersion);
    newName.value = "";
    await loadList();
  });
}
</script>

<template>
  <NotFoundView v-if="notFound" />
  <template v-else>
    <AppHeader search />
    <main class="studio-page studio-page--full">
      <Stack gap="lg">
        <Stack gap="2xs">
          <RouterLink :to="{ name: 'score', params: { id } }" class="btn btn-quiet btn-sm btn-hang-start versions__back"><ArrowLeftIcon class="icon" aria-hidden="true" />{{ text.back }}</RouterLink>
          <h1 class="heading heading-lg">{{ text.title }}<span v-if="details" class="page-head__of">{{ details.title || strings.score.untitled }}</span></h1>
          <p class="quiet">{{ text.help }}</p>
        </Stack>
        <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
        <p v-if="versions === null && error === null" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ strings.loading }}</p>
        <div v-if="versions || canWrite" class="versions__body">
          <div class="versions__side">
            <form v-if="canWrite" class="card" novalidate data-save-version @submit.prevent="saveNow">
              <header class="card-header">
                <h2 class="card-title">{{ text.save.title }}</h2>
                <p class="card-description">{{ text.save.help }}</p>
              </header>
              <AppTextField v-model="newName" :label="text.name" name="version-name" :maxlength="MAX_NAME" autocomplete="off" required>
                <template #append>
                  <button type="submit" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending || newName.trim() === ''"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.save.submit }}</button>
                </template>
              </AppTextField>
            </form>
            <section v-if="versions" class="card card-list" :aria-label="text.list">
              <div v-if="versions.length === 0" class="empty"><p class="empty-description">{{ text.empty }}</p></div>
              <ul v-else>
                <li
                  v-for="version in versions"
                  :key="version.id"
                  class="versions__item"
                  :aria-current="version.id === selected || undefined"
                  data-version
                  :data-version-id="version.id"
                  :data-reason="version.reason"
                  :data-named="version.name !== null"
                >
                  <div class="versions__line">
                    <time :datetime="version.createdAt" class="versions__time">{{ timeOf(version) }}</time>
                    <span class="quiet">{{ text.reasons[version.reason] }}</span>
                    <span class="quiet">{{ text.size(version.byteSize) }}</span>
                  </div>
                  <div v-if="version.name !== null" class="versions__name" data-version-name>
                    <span class="badge badge-sm">{{ text.named }}</span>
                    {{ version.name }}
                  </div>
                  <form v-if="naming === version.id" novalidate data-naming @submit.prevent="saveName(version)">
                    <Stack gap="xs">
                      <!-- A member's own version keeps a name (docs/spec/collab.md, 8.4). -->
                      <AppTextField v-model="nameDraft" :label="text.renameOf(timeOf(version))" :hint="version.reason === 'manual' ? text.nameRuleManual : text.nameRule" name="version-rename" :maxlength="MAX_NAME" autocomplete="off" />
                      <Cluster gap="xs">
                        <button type="submit" class="btn btn-primary btn-sm" :aria-busy="sending || undefined" :disabled="sending || (version.reason === 'manual' && nameDraft.trim() === '')"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.saveName }}</button>
                        <button type="button" class="btn btn-sm" @click="naming = null">{{ text.cancel }}</button>
                      </Cluster>
                    </Stack>
                  </form>
                  <div v-else class="versions__actions">
                    <button type="button" class="btn btn-quiet btn-sm btn-hang-start" data-preview @click="preview(version)">{{ text.preview }}</button>
                    <button v-if="canWrite" type="button" class="btn btn-quiet btn-sm" data-rename @click="startNaming(version)">{{ text.rename }}</button>
                    <button v-if="canWrite" type="button" class="btn btn-quiet btn-sm" data-restore :disabled="sending" @click="restoring = version">{{ text.restore.action }}</button>
                  </div>
                </li>
              </ul>
            </section>
          </div>
          <section v-if="versions" class="card versions__preview" :aria-label="text.preview" data-preview-pane :data-ready="selected !== null && drawnVersion === selected" :data-shown="drawnVersion ?? undefined">
            <header class="card-header">
              <h2 class="card-title">{{ selectedVersion ? text.previewOf(timeOf(selectedVersion)) : text.preview }}</h2>
              <p class="card-description">{{ selected === null ? text.choose : text.previewHelp }}</p>
            </header>
            <PlayerControls v-if="previewed" :state="playerState" :stopped="stopped" :bar="playingBar" @toggle="togglePlay" @stop="stop" />
            <div v-if="previewError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ previewError }}</p></div></div>
            <div class="versions__score-host">
              <DrawFailed v-if="drawFailed" @retry="retryDrawing" />
              <div ref="host" data-score-host></div>
            </div>
          </section>
        </div>
      </Stack>
      <AppConfirmDialog
        :visible="restoring !== null"
        :title="text.restore.title"
        :message="restoring ? text.restore.message(timeOf(restoring), undoKey) : ''"
        :confirm-label="text.restore.confirm"
        :cancel-label="text.cancel"
        :loading-label="strings.loading"
        confirm-variant="danger"
        data-confirm-restore
        @close="restoring = null"
        @confirm="restore"
      />
    </main>
  </template>
</template>

<style scoped>
.versions__back {
  align-self: flex-start;
}
.versions__body {
  display: grid;
  grid-template-columns: minmax(18rem, 26rem) minmax(0, 1fr);
  gap: var(--spacing-lg);
  align-items: start;
}
.versions__side {
  display: grid;
  gap: var(--spacing-md);
  min-width: 0;
}
@media (max-width: 767px) {
  .versions__body {
    grid-template-columns: minmax(0, 1fr);
  }
}
.versions__item {
  display: grid;
  gap: var(--spacing-3xs);
  padding: var(--spacing-sm) 1.25rem;
}
.versions__item + .versions__item {
  border-top: 1px solid var(--color-line-divider);
}
/* The one shown beside the list. */
.versions__item[aria-current="true"] {
  background: var(--color-surface-inset);
  box-shadow: inset 2px 0 0 var(--color-text-strong);
}
.versions__line,
.versions__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--spacing-3xs) var(--spacing-sm);
  font-variant-numeric: tabular-nums;
}
.versions__actions {
  gap: var(--spacing-3xs);
}
.versions__time {
  color: var(--color-text-strong);
}
.versions__name {
  overflow-wrap: anywhere;
}
.versions__preview {
  min-width: 0;
}
.versions__score-host {
  --draw-failed-inset: 0;
  min-height: 12rem;
  overflow: auto;
}
</style>
