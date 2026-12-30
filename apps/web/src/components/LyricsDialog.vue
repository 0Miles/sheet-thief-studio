<script setup lang="ts">
// The dialog that puts the words of a song under its notes (docs/spec/commands.md, 5.5): typed,
// pasted or read from a file, into one verse. A line under them says how many syllables they are,
// for how many notes, before anything is written.
import FileTextIcon from "@master/icons-vue/native/16/soft/file-text";
import { AppModal, AppSelectField, AppTextArea, Stack } from "@karyl-chan/ui";
import { LYRIC_FIELDS, type LyricField, lyricsFromFile, splitLyrics } from "@studio/score-model";
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";

import { choices } from "../choices";
import { LYRICS_TYPES, readLyricsFile } from "../lyricsFile";
import { strings } from "../strings";
import type { LyricsPlacing } from "../wordDialogs";

/** The notes there are to sing, as they were when asked for; null while the dialog is closed. */
const props = defineProps<{ placing: LyricsPlacing | null }>();
/** The words as typed. The page keeps them while the dialog is closed: a press beside it loses none. */
const words = defineModel<string>("words", { required: true });
/** The verse they are for, kept with them. */
const field = defineModel<LyricField>("verse", { required: true });
/** The words to spread (`splitLyrics`) and their verse, or closed with nothing changed. */
const emit = defineEmits<{ spread: [given: { text: string; field: LyricField }]; close: [] }>();
const text = strings.lyricsDialog;
const VERSES = choices(LYRIC_FIELDS, text.verseOf);

const notes = ref(0);
const about = ref<string>(text.help);
const problem = ref("");
const form = useTemplateRef<HTMLFormElement>("form");
const picker = ref<HTMLInputElement>();
/** Which file is being read: another one chosen, or the dialog opened anew, leaves it. */
let reads = 0;

watch(
  () => props.placing,
  (placing) => {
    reads += 1;
    if (placing === null) return;
    notes.value = placing.notes;
    about.value = `${placing.start ? text.start(placing.start) : ""}${text.help}`;
    problem.value = placing.gone ? text.gone : "";
    // The button pressed goes quiet: the keyboard is given to the words.
    if (placing.gone) void nextTick(() => form.value?.querySelector("textarea")?.focus());
  },
  { immediate: true },
);

/** Without the times of an LRC file, which are pasted from a page as well as read from a file. */
const given = computed(() => lyricsFromFile(words.value));
const syllables = computed(() => splitLyrics(given.value));
/** How the words and the notes compare, or why nothing can be written. */
const told = computed(() => {
  const count = syllables.value.length;
  if (notes.value === 0) return text.noNotes;
  if (count === 0) return text.waiting(notes.value);
  if (count === notes.value) return text.fits(count);
  return count < notes.value ? text.fewer(count, notes.value) : text.more(count, notes.value, syllables.value[notes.value]!);
});

function type(typed: string): void {
  words.value = typed;
  problem.value = "";
}

/** The file just chosen; the picker is emptied, so that choosing the same file again reads it anew. */
async function chosen(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file === undefined) return;
  const which = ++reads;
  const read = await readLyricsFile(file);
  if (which !== reads) return;
  if ("text" in read) type(read.text);
  else problem.value = text.failures[read.failure];
}

function spread(): void {
  if (syllables.value.length > 0 && notes.value > 0) emit("spread", { text: given.value, field: field.value });
}
</script>

<template>
  <AppModal :visible="placing !== null" :title="text.title" :description="about" :close-label="text.close" @close="emit('close')">
    <form id="lyrics-dialog-form" ref="form" @submit.prevent="spread">
      <Stack gap="md">
        <AppSelectField v-model="field" :label="text.verse" :drawer-title="text.verse" :options="VERSES" data-lyrics-verse />
        <AppTextArea :model-value="words" :label="text.text" name="lyrics" :rows="6" :max-rows="12" :hint="told" autofocus @update:model-value="type" />
        <div>
          <button type="button" class="btn btn-sm" data-lyrics-from-file @click="picker?.click()"><FileTextIcon class="icon" aria-hidden="true" />{{ text.fromFile }}</button>
          <input ref="picker" type="file" :accept="LYRICS_TYPES" :aria-label="text.fromFile" hidden data-lyrics-file @change="chosen" />
        </div>
        <div v-if="problem" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ problem }}</p></div></div>
      </Stack>
    </form>
    <template #footer>
      <button type="button" class="btn" @click="emit('close')">{{ text.cancel }}</button>
      <button type="submit" form="lyrics-dialog-form" class="btn btn-primary" :disabled="syllables.length === 0 || notes === 0">{{ text.spread }}</button>
    </template>
  </AppModal>
</template>
