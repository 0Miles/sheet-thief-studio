<script setup lang="ts">
// Importing a file as a new score (docs/spec/import-export.md, section 2). The file is read here,
// in the browser, by score-render (alphaTab, loaded only once a file is chosen); what it could not
// convert is listed in the import report before anything is made. Once confirmed, the server
// makes the score from the `ScoreJSON` read, and it opens.
import { AppModal, Stack } from "@karyl-chan/ui";
import { createdScore } from "@studio/contracts";
import { MAX_IMPORT_FILE_BYTES, type ScoreJSON } from "@studio/score-model";
import type { ImportReportItem } from "@studio/score-render";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { postFor } from "../api";
import { libraryRefusal } from "../libraryFrame";
import { strings } from "../strings";

/** The file chosen; the dialog is open while there is one. `folderId`: the folder of mine the score is made in; null at the top. */
const props = defineProps<{ file: File | null; folderId: string | null }>();
const emit = defineEmits<{ close: [] }>();

const text = strings.importScore;
const route = useRoute();
const router = useRouter();

/** Where reading the file is: under way, failed (with what to say), or read into a score and its report. */
type Reading = { state: "reading" } | { state: "failed"; message: string } | { state: "read"; score: ScoreJSON; report: ImportReportItem[] };

const reading = ref<Reading>({ state: "reading" });
const error = ref("");
const sending = ref(false);
/** Which file is being read: a file chosen while another is still read replaces it. */
let reads = 0;

/** A file as a score: its size checked before it is read (20 MB), then alphaTab reads it. */
async function read(file: File): Promise<Reading> {
  if (file.size > MAX_IMPORT_FILE_BYTES) return { state: "failed", message: text.failures.fileTooLarge };
  const [{ importScore }, bytes] = await Promise.all([import("@studio/score-render"), file.arrayBuffer()]);
  // A name of white space only gives no title: the score is untitled, as one read with none is shown.
  const result = importScore(new Uint8Array(bytes), file.name.trim() === "" ? strings.score.untitled : file.name);
  return result.ok ? { state: "read", score: result.score, report: result.report } : { state: "failed", message: text.failures[result.failure] };
}

watch(
  () => props.file,
  async (file) => {
    error.value = "";
    sending.value = false;
    if (file === null) return;
    const which = ++reads;
    reading.value = { state: "reading" };
    let result: Reading;
    try {
      result = await read(file);
    } catch {
      // The reader could not be loaded (the connection, say): no fault of the file.
      result = { state: "failed", message: strings.unknownError };
    }
    if (which === reads) reading.value = result;
  },
  { immediate: true },
);

// It goes with the page it was opened on, unless a request is under way, which it is to say the refusal of.
watch(
  () => route.fullPath,
  () => {
    if (!sending.value) emit("close");
  },
);

const ready = computed(() => (reading.value.state === "read" ? reading.value : null));

async function create(): Promise<void> {
  if (ready.value === null) return;
  error.value = "";
  sending.value = true;
  try {
    const { id } = await postFor("/api/scores/import", { score: ready.value.score, folderId: props.folderId ?? undefined }, createdScore);
    await router.push({ name: "score", params: { id } });
  } catch (failure) {
    error.value = libraryRefusal(failure);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <AppModal :visible="file !== null" :title="text.title" :close-label="text.close" @close="emit('close')">
    <Stack gap="md">
      <p v-if="reading.state === 'reading'" class="waiting" role="status"><span class="spinner" aria-hidden="true"></span>{{ text.reading(file?.name ?? "") }}</p>
      <div v-else-if="reading.state === 'failed'" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ reading.message }}</p></div></div>
      <template v-else-if="ready">
        <div>
          <p class="import-score__title">{{ ready.score.title }}</p>
          <p v-if="ready.score.artist" class="quiet">{{ ready.score.artist }}</p>
          <p class="quiet" data-import-summary>{{ text.summary(ready.score.parts.length, ready.score.bars.length) }}</p>
        </div>
        <section :aria-label="text.reportTitle">
          <h3 class="heading heading-xs">{{ text.reportTitle }}</h3>
          <p v-if="ready.report.length === 0" class="quiet">{{ text.nothingLost }}</p>
          <template v-else>
            <p class="quiet">{{ text.reportHelp }}</p>
            <ul class="well import-score__report" data-import-report>
              <li v-for="item in ready.report" :key="item.loss" :data-loss="item.loss">
                <span>{{ text.losses[item.loss] }}</span>
                <span class="quiet">{{ text.times(item.count, item.bars) }}</span>
              </li>
            </ul>
          </template>
        </section>
      </template>
      <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
    </Stack>
    <template #footer>
      <button type="button" class="btn" @click="emit('close')">{{ reading.state === "failed" ? text.close : text.cancel }}</button>
      <button type="button" class="btn btn-primary" v-if="reading.state !== 'failed'" @click="create" :aria-busy="sending || undefined" :disabled="sending || (ready === null)"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.create }}</button>
    </template>
  </AppModal>
</template>

<style scoped>
.import-score__title {
  color: var(--color-text-strong);
  font-size: var(--font-size-title);
  overflow-wrap: anywhere;
}
.import-score__report {
  display: grid;
  gap: var(--spacing-2xs);
  margin-top: var(--spacing-xs);
  padding: var(--spacing-sm);
}
.import-score__report li {
  overflow-wrap: anywhere;
}
.import-score__report li span + span {
  margin-inline-start: var(--spacing-xs);
}
</style>
