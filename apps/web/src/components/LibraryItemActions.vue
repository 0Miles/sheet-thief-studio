<script setup lang="ts">
// What can be done to a score or a folder of the library (docs/spec/library.md, section 2), as the
// items of its menu: what my role in the score does not let me do is not there.
import FolderIcon from "@master/icons-vue/native/16/soft/folder";
import LeaveIcon from "@master/icons-vue/native/16/soft/log-out";
import MoveIcon from "@master/icons-vue/native/16/soft/move";
import OpenIcon from "@master/icons-vue/native/16/soft/arrow-up-right";
import PencilIcon from "@master/icons-vue/native/16/soft/pencil";
import SettingsIcon from "@master/icons-vue/native/16/soft/settings";
import TrashIcon from "@master/icons-vue/native/16/soft/trash";
import { RouterLink } from "vue-router";

import { roleCanType } from "../access";
import type { LibraryItem } from "../library";
import { useLibraryFrame } from "../libraryFrame";
import { strings } from "../strings";

/** `opened`: the item is the page itself, which is not opened from there. */
defineProps<{ item: LibraryItem; opened?: boolean }>();
const text = strings.library.actions;
const { ask } = useLibraryFrame();
</script>

<template>
  <RouterLink v-if="!opened" class="menu-item" role="menuitem" :to="{ name: item.kind, params: { id: item.id } }"><component :is="item.kind === 'folder' ? FolderIcon : OpenIcon" class="icon" aria-hidden="true" />{{ text.open }}</RouterLink>
  <button v-if="item.kind === 'folder' || roleCanType(item.score.role)" type="button" class="menu-item" role="menuitem" @click="ask({ what: 'rename', item })"><PencilIcon class="icon" aria-hidden="true" />{{ text.rename }}</button>
  <button type="button" class="menu-item" role="menuitem" @click="ask({ what: 'move', item })"><MoveIcon class="icon" aria-hidden="true" />{{ text.move }}</button>
  <RouterLink v-if="item.kind === 'score'" class="menu-item" role="menuitem" :to="{ name: 'score-settings', params: { id: item.id } }"><SettingsIcon class="icon" aria-hidden="true" />{{ text.settings }}</RouterLink>
  <hr class="menu-separator" />
  <button v-if="item.kind === 'folder' || item.score.role === 'owner'" type="button" class="menu-item menu-item-danger" role="menuitem" @click="ask({ what: 'trash', item })"><TrashIcon class="icon" aria-hidden="true" />{{ text.trash }}</button>
  <button v-else type="button" class="menu-item menu-item-danger" role="menuitem" @click="ask({ what: 'leave', item })"><LeaveIcon class="icon" aria-hidden="true" />{{ text.leave }}</button>
</template>
