<script setup lang="ts">
// "新增" of the library (docs/spec/library.md, section 1): a score, a file to import, a folder. In
// a folder what is made goes there, else at the top.
import FolderPlusIcon from "@master/icons-vue/native/16/soft/folder-plus";
import MusicIcon from "@master/icons-vue/native/16/soft/music";
import PlusIcon from "@master/icons-vue/native/16/soft/plus";
import UploadIcon from "@master/icons-vue/native/16/soft/upload";
import { AppMenu } from "@karyl-chan/ui";

import { useLibraryFrame } from "../libraryFrame";
import { strings } from "../strings";

const text = strings.library;
const frame = useLibraryFrame();
</script>

<template>
  <AppMenu placement="bottom-start" :drawer-title="text.new" :aria-label="text.new">
    <template #trigger>
      <button type="button" class="btn btn-primary" data-new><PlusIcon class="icon" aria-hidden="true" />{{ text.new }}</button>
    </template>
    <button type="button" class="menu-item" role="menuitem" @click="frame.newScore()"><MusicIcon class="icon" aria-hidden="true" />{{ strings.home.newScore }}</button>
    <button type="button" class="menu-item" role="menuitem" @click="frame.importFile()"><UploadIcon class="icon" aria-hidden="true" />{{ text.importFile }}</button>
    <button type="button" class="menu-item" role="menuitem" @click="frame.ask({ what: 'newFolder' })"><FolderPlusIcon class="icon" aria-hidden="true" />{{ text.newFolder }}</button>
  </AppMenu>
</template>
