<script setup lang="ts">
// Logging in. On its own, with a username and password; behind the karyl-chan bot, whose proxy
// drops the session cookie, by a link of its `/studio` command, and this page says why the last
// link logged nobody in (docs/spec/karyl-login.md, section 7).
import { AppTextField } from "@karyl-chan/ui";
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { ApiError } from "../api";
import { afterLogin } from "../router";
import { behindBot, type KarylFailure, takeKarylFailure } from "../served";
import { errorText, strings } from "../strings";
import { useSessionStore } from "../stores/session";

const session = useSessionStore();
const route = useRoute();
const router = useRouter();

const username = ref("");
const password = ref("");
const error = ref("");
const sending = ref(false);

const karyl = strings.login.karyl;
const viaBot = behindBot();

function failureText(failure: KarylFailure): string {
  switch (failure.kind) {
    case "unbound":
      return karyl.unbound(failure.discordId);
    case "disabled":
      return karyl.disabled;
    case "rate_limited":
      return karyl.rateLimited;
    case "invalid":
      return karyl.invalid;
  }
}

const linkFailure = takeKarylFailure();
const linkError = linkFailure === null ? "" : failureText(linkFailure);

async function submit(): Promise<void> {
  error.value = "";
  sending.value = true;
  try {
    await session.login({ username: username.value, password: password.value });
    await router.replace(afterLogin(route.query.redirect));
  } catch (failure) {
    error.value = failure instanceof ApiError ? errorText(failure.code) : strings.unknownError;
    password.value = "";
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <main class="login">
    <section v-if="viaBot" class="card login__form" data-karyl-login>
      <header class="card-header"><h1 class="card-title">{{ strings.app.name }}</h1></header>
      <p v-if="session.expired && !linkError" class="alert alert-info" role="status">{{ strings.login.expired }}</p>
      <div v-if="linkError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ linkError }}</p></div></div>
      <p>{{ karyl.instructions }}</p>
    </section>
    <form v-else class="card login__form" @submit.prevent="submit">
      <header class="card-header">
        <h1 class="card-title">{{ strings.app.name }}</h1>
      </header>
      <p v-if="session.expired" class="alert alert-info" role="status">{{ strings.login.expired }}</p>
      <AppTextField v-model="username" :label="strings.login.username" name="username" autocomplete="username" autofocus required />
      <AppTextField v-model="password" :label="strings.login.password" name="password" type="password" autocomplete="current-password" required />
      <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
      <button type="submit" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ strings.login.submit }}</button>
      <p class="quiet">{{ strings.login.help }}</p>
    </form>
  </main>
</template>

<style scoped>
.login {
  display: grid;
  place-items: center;
  min-height: 100vh;
  min-height: 100dvh;
  padding: var(--spacing-lg);
}
.login__form {
  --card-padding: var(--spacing-xl);
  --card-title-size: 1.25rem;
  width: min(24rem, 100%);
}
</style>
