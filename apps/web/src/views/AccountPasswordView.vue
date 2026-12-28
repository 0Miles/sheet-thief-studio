<script setup lang="ts">
// Where an account that logged in with a temporary password is held until it has chosen its own
// (docs/spec/routes.md, section 1): the router sends every other page here, and the header still logs out.
import { useRoute, useRouter } from "vue-router";


import AppHeader from "../components/AppHeader.vue";
import PasswordForm from "../components/PasswordForm.vue";
import { afterLogin } from "../router";
import { strings } from "../strings";

const text = strings.account.forced;
const route = useRoute();
const router = useRouter();

/** On to the page they were going to before logging in, or `/`. */
function proceed(): Promise<unknown> {
  return router.replace(afterLogin(route.query.redirect));
}
</script>

<template>
  <AppHeader />
  <main class="studio-page studio-page--narrow">
    <section class="card">
      <header class="card-header">
        <h1 class="card-title">{{ text.title }}</h1>
        <p class="card-description">{{ text.help }}</p>
      </header>
      <PasswordForm :ask-current="false" :submit-label="text.submit" @changed="proceed" />
    </section>
  </main>
</template>
