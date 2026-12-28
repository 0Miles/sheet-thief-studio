<script setup lang="ts">
import { RouterLink } from "vue-router";

import AppHeader from "../components/AppHeader.vue";
import { strings } from "../strings";

/** Why a page that was open is no longer there (a member removed from a score while it was open); none for an address that never was. */
defineProps<{ notice?: string }>();
</script>

<template>
  <AppHeader />
  <main class="studio-page studio-page--narrow">
    <div class="empty">
      <h1 class="empty-title">{{ strings.notFound.title }}</h1>
      <p v-if="notice" role="status" data-notice>{{ notice }}</p>
      <p class="empty-description">{{ strings.notFound.message }}</p>
      <div class="empty-actions"><RouterLink to="/" class="btn">{{ strings.notFound.home }}</RouterLink></div>
    </div>
  </main>
</template>
