<script setup lang="ts">
// One's own account (docs/spec/routes.md, section 1): the display name, the password, and
// logging out of every device.
import { AppTextField, Stack } from "@karyl-chan/ui";
import { accountLimits, displayName as displayNameShape } from "@studio/contracts";
import { ref } from "vue";
import { useRouter } from "vue-router";

import { refusal } from "../api";
import AppHeader from "../components/AppHeader.vue";
import PasswordForm from "../components/PasswordForm.vue";
import { strings } from "../strings";
import { useSessionStore } from "../stores/session";

const text = strings.account;
const session = useSessionStore();
const router = useRouter();

// The router lets nobody here who is not logged in.
const name = ref(session.me!.displayName);
const nameError = ref("");
const nameSaved = ref(false);
const savingName = ref(false);

const passwordChanged = ref(false);

const leaveError = ref("");
const leaving = ref(false);

async function saveName(): Promise<void> {
  nameError.value = "";
  nameSaved.value = false;
  const typed = displayNameShape.safeParse(name.value);
  if (!typed.success) {
    nameError.value = text.displayName.rule;
    return;
  }
  savingName.value = true;
  try {
    await session.rename(typed.data);
    name.value = session.me!.displayName;
    nameSaved.value = true;
  } catch (failure) {
    nameError.value = refusal(failure);
  } finally {
    savingName.value = false;
  }
}

async function logoutAll(): Promise<void> {
  leaveError.value = "";
  leaving.value = true;
  try {
    await session.logoutAll();
    await router.push({ name: "login" });
  } catch (failure) {
    leaveError.value = refusal(failure);
  } finally {
    leaving.value = false;
  }
}
</script>

<template>
  <AppHeader />
  <main v-if="session.me" class="studio-page studio-page--narrow">
    <Stack gap="lg">
      <Stack gap="2xs">
        <h1 class="heading heading-lg">{{ text.title }}</h1>
        <p class="quiet">{{ text.username(session.me.username) }}</p>
      </Stack>

      <form class="card" @submit.prevent="saveName">
        <header class="card-header"><h2 class="card-title">{{ text.displayName.title }}</h2></header>
        <AppTextField v-model="name" :label="text.displayName.label" name="display-name" :maxlength="accountLimits.displayName.max" autocomplete="nickname" required />
        <div v-if="nameError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ nameError }}</p></div></div>
        <p v-else-if="nameSaved" class="quiet" role="status">{{ text.displayName.saved }}</p>
        <footer class="card-footer">
          <button type="submit" class="btn btn-primary" :aria-busy="savingName || undefined" :disabled="savingName"><span v-if="savingName" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.displayName.save }}</button>
        </footer>
      </form>

      <section class="card">
        <header class="card-header"><h2 class="card-title">{{ text.password.title }}</h2></header>
        <p v-if="passwordChanged" class="alert alert-success" role="status">{{ text.password.changed }}</p>
        <PasswordForm ask-current :submit-label="text.password.submit" @changed="passwordChanged = true" />
      </section>

      <section class="card">
        <header class="card-header">
          <h2 class="card-title">{{ text.logoutAll.title }}</h2>
          <p class="card-description">{{ text.logoutAll.help }}</p>
        </header>
        <div v-if="leaveError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ leaveError }}</p></div></div>
        <footer class="card-footer">
          <button type="button" class="btn btn-danger" :aria-busy="leaving || undefined" :disabled="leaving" @click="logoutAll"><span v-if="leaving" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.logoutAll.submit }}</button>
        </footer>
      </section>
    </Stack>
  </main>
</template>
