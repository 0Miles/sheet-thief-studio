<script setup lang="ts">
// The admin's page (docs/spec/accounts.md, section 2): every account, making one, giving one a new
// temporary password, disabling and enabling, binding a Discord id for logging in from the
// karyl-chan bot (docs/spec/karyl-login.md, section 4); and beside a disabled account, the scores
// it owns, which can be handed to a member who can log in. The router lets only an admin here; the server
// answers anyone else as if there were no such thing.
import PlusIcon from "@master/icons-vue/native/16/soft/plus";
import { AppConfirmDialog, AppModal, AppSelectField, AppTextField, Stack } from "@karyl-chan/ui";
import {
  type AdminAccount,
  adminAccount,
  adminAccountList,
  accountLimits,
  createAccountRequest,
  discordId,
  type OrphanedScore,
  orphanedScoreList,
  password as passwordShape,
} from "@studio/contracts";
import { computed, onMounted, ref } from "vue";

import { del, get, post, postFor, refusal } from "../api";
import AppHeader from "../components/AppHeader.vue";
import { strings } from "../strings";
import { useSessionStore } from "../stores/session";

const text = strings.admin;
const session = useSessionStore();

const accounts = ref<AdminAccount[] | null>(null);
/** The scores whose Owner is disabled, listed beside their Owner. */
const orphaned = ref<OrphanedScore[]>([]);
/** What to say when the lists could not be asked for; null while all is well. */
const loadError = ref<string | null>(null);

/** A disabled Owner's scores, by the Owner's account id. */
const owned = computed(() => {
  const byOwner = new Map<string, OrphanedScore[]>();
  for (const score of orphaned.value) byOwner.set(score.owner.accountId, [...(byOwner.get(score.owner.accountId) ?? []), score]);
  return byOwner;
});

async function load(): Promise<void> {
  try {
    const [all, scores] = await Promise.all([get("/api/admin/accounts", adminAccountList), get("/api/admin/orphaned-scores", orphanedScoreList)]);
    accounts.value = all.accounts;
    orphaned.value = scores.scores;
    loadError.value = null;
  } catch (failure) {
    loadError.value = refusal(failure);
    // Still an error of the page: it reaches the console, and the e2e tests' pageerror check.
    throw failure;
  }
}

onMounted(load);

// Every dialog of the page: which one is open, on which account, and what it is sending.
type Dialog = "create" | "reset" | "disable" | "transfer" | "bind" | "unbind";
const dialog = ref<Dialog | null>(null);
const target = ref<AdminAccount | null>(null);
/** The score to hand over, and the member chosen to be its Owner. */
const score = ref<OrphanedScore | null>(null);
const recipient = ref("");
/** Who a score can go to: its members who can log in. */
const recipients = computed(() => (score.value?.members ?? []).map((member) => ({ value: member.accountId, label: text.transfer.option(member.displayName, member.username) })));
const username = ref("");
const displayName = ref("");
const password = ref("");
const subject = ref("");
const error = ref("");
const sending = ref(false);
/** What was just done, said above the list. */
const done = ref("");

function open(which: Dialog, account: AdminAccount | null = null): void {
  dialog.value = which;
  target.value = account;
  username.value = displayName.value = password.value = subject.value = error.value = "";
}

/** The account's Discord binding, if it has one. */
function discordOf(account: AdminAccount | null): { id: string; subject: string } | null {
  const identity = account?.identities.find(({ provider }) => provider === "karyl-chan");
  return identity?.subject === undefined ? null : { id: identity.id, subject: identity.subject };
}

function openTransfer(which: OrphanedScore): void {
  open("transfer");
  score.value = which;
  recipient.value = which.members[0]?.accountId ?? "";
}

function close(): void {
  if (!sending.value) dialog.value = null;
}

/** Do what a dialog or a button asks, then show the list as it now is; a refusal is said in the open dialog, or above the list. */
async function send(action: () => Promise<unknown>, said: string): Promise<void> {
  error.value = done.value = "";
  sending.value = true;
  try {
    await action();
    dialog.value = null;
    done.value = said;
  } catch (failure) {
    error.value = refusal(failure);
    if (dialog.value === null) throw failure;
  } finally {
    sending.value = false;
  }
  await load();
}

function create(): Promise<void> | void {
  // What the server would refuse anyway, said before asking it.
  const typed = createAccountRequest.safeParse({ username: username.value, displayName: displayName.value, password: password.value });
  if (!typed.success) {
    const field = typed.error.issues[0]?.path[0];
    error.value = field === "username" ? text.rules.username : field === "displayName" ? text.rules.displayName : text.rules.password;
    return;
  }
  return send(() => postFor("/api/admin/accounts", typed.data, adminAccount), text.created(typed.data.username));
}

function reset(): Promise<void> | void {
  if (!passwordShape.safeParse(password.value).success) {
    error.value = text.rules.password;
    return;
  }
  const account = target.value!;
  return send(() => post(`/api/admin/accounts/${account.accountId}/reset-password`, { password: password.value }), text.wasReset(account.username));
}

function disable(): Promise<void> {
  const account = target.value!;
  return send(() => post(`/api/admin/accounts/${account.accountId}/disable`), text.wasDisabled(account.username));
}

function transfer(): Promise<void> | void {
  const which = score.value!;
  const member = which.members.find(({ accountId }) => accountId === recipient.value);
  if (member === undefined) return;
  return send(() => post(`/api/admin/scores/${which.id}/transfer`, { accountId: member.accountId }), text.transferred(which.title, member.username));
}

function bind(): Promise<void> | void {
  const typed = discordId.safeParse(subject.value.trim());
  if (!typed.success) {
    error.value = text.discord.rule;
    return;
  }
  const account = target.value!;
  return send(() => postFor(`/api/admin/accounts/${account.accountId}/identities`, { provider: "karyl-chan", subject: typed.data }, adminAccount), text.discord.wasBound(account.username, typed.data));
}

function unbind(): Promise<void> | void {
  const account = target.value!;
  const binding = discordOf(account);
  if (binding === null) return;
  return send(() => del(`/api/admin/accounts/${account.accountId}/identities/${binding.id}`), text.discord.wasUnbound(account.username));
}

function enable(account: AdminAccount): Promise<void> {
  return send(() => post(`/api/admin/accounts/${account.accountId}/enable`), text.wasEnabled(account.username));
}
</script>

<template>
  <AppHeader />
  <main class="studio-page">
    <Stack gap="lg">
      <div class="page-head">
        <h1 class="heading heading-lg page-head__title">{{ text.title }}</h1>
        <button type="button" class="btn btn-primary" @click="open('create')"><PlusIcon class="icon" aria-hidden="true" />{{ text.newAccount }}</button>
      </div>
      <!-- A refusal of a button that opens no dialog (enabling). -->
      <div v-if="error && dialog === null" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
      <p v-else-if="done" class="alert alert-success" role="status">{{ done }}</p>
      <div v-if="loadError" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ loadError }}</p></div></div>
      <p v-else-if="accounts === null" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ strings.loading }}</p>
      <div v-else class="card card-list">
        <ul class="list list-wrap" :aria-label="text.accounts">
          <li v-for="account in accounts" :key="account.accountId" class="admin__account" :data-account="account.username" :data-disabled="account.disabled">
            <div class="list-row admin__row">
              <div class="list-body">
                <p class="list-title admin__name">
                  <span>{{ account.username }}</span>
                  <span v-if="account.isAdmin" class="badge">{{ text.isAdmin }}</span>
                  <span v-if="account.disabled" class="badge badge-danger">{{ text.disabled }}</span>
                </p>
                <p class="list-description admin__about">
                  <span>{{ account.displayName }}</span>
                  <span v-if="discordOf(account)" data-discord>{{ text.discord.bound(discordOf(account)!.subject) }}</span>
                </p>
              </div>
              <div class="list-end admin__actions">
                <!-- One's own too: behind the bot, an admin logs in by their Discord id like anyone. -->
                <button v-if="discordOf(account)" type="button" class="btn btn-quiet btn-sm" @click="open('unbind', account)">{{ text.discord.unbind }}</button>
                <button v-else type="button" class="btn btn-quiet btn-sm" @click="open('bind', account)">{{ text.discord.bind }}</button>
                <!-- One's own password is changed on /account, and nobody disables themselves. -->
                <template v-if="account.accountId !== session.me?.accountId">
                  <button type="button" class="btn btn-quiet btn-sm" @click="open('reset', account)">{{ text.reset }}</button>
                  <button v-if="account.disabled" type="button" class="btn btn-quiet btn-sm" :disabled="sending" @click="enable(account)">{{ text.enable }}</button>
                  <button v-else type="button" class="btn btn-quiet btn-sm" @click="open('disable', account)">{{ text.disable }}</button>
                </template>
              </div>
            </div>
            <!-- Its title and its members who can log in: never its content (docs/spec/accounts.md, section 2). -->
            <ul v-if="owned.get(account.accountId)" class="admin__scores" :aria-label="text.orphaned.label(account.username)">
              <li v-for="each in owned.get(account.accountId)" :key="each.id" class="well admin__score" :data-score="each.id">
                <span class="admin__title">{{ each.title }}</span>
                <ul v-if="each.members.length > 0" class="quiet" :aria-label="text.orphaned.members(each.title)">
                  <li v-for="member in each.members" :key="member.accountId" :data-member="member.username">{{ text.orphaned.member(member.displayName, member.username, strings.home.roles[member.role]) }}</li>
                </ul>
                <p v-else class="quiet">{{ text.orphaned.none }}</p>
                <button v-if="each.members.length > 0" type="button" class="btn btn-sm" @click="openTransfer(each)">{{ text.orphaned.transfer }}</button>
              </li>
            </ul>
          </li>
        </ul>
      </div>
    </Stack>

    <AppModal :visible="dialog === 'create'" :title="text.create.title" :close-label="text.close" @close="close">
      <form id="admin-view-form" novalidate @submit.prevent="create">
        <Stack gap="md">
          <AppTextField v-model="username" :label="text.create.username" name="username" :maxlength="accountLimits.username.max" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus required />
          <p class="quiet">{{ text.rules.username }}</p>
          <AppTextField v-model="displayName" :label="text.create.displayName" name="display-name" :maxlength="accountLimits.displayName.max" autocomplete="off" required />
          <!-- Shown as typed: the admin hands it over, and there is no second field to catch a slip. -->
          <AppTextField v-model="password" :label="text.create.password" name="initial-password" :maxlength="accountLimits.password.max" autocomplete="off" autocapitalize="none" spellcheck="false" required />
          <p class="quiet">{{ text.create.help }}</p>
          <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
        </Stack>
      </form>
      <template #footer>
        <button type="button" class="btn" @click="close">{{ text.cancel }}</button>
        <button type="submit" form="admin-view-form" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.create.submit }}</button>
      </template>
    </AppModal>
    <AppModal :visible="dialog === 'reset'" :title="text.resetPassword.title(target?.username ?? '')" :close-label="text.close" @close="close">
      <form id="admin-view-form-2" novalidate @submit.prevent="reset">
        <Stack gap="md">
          <p class="quiet">{{ text.resetPassword.help }}</p>
          <AppTextField v-model="password" :label="text.resetPassword.password" name="temporary-password" :maxlength="accountLimits.password.max" autocomplete="off" autocapitalize="none" spellcheck="false" autofocus required />
          <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
        </Stack>
      </form>
      <template #footer>
        <button type="button" class="btn" @click="close">{{ text.cancel }}</button>
        <button type="submit" form="admin-view-form-2" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.resetPassword.submit }}</button>
      </template>
    </AppModal>
    <AppModal :visible="dialog === 'transfer'" :title="text.transfer.title(score?.title ?? '')" :close-label="text.close" @close="close">
      <form id="admin-view-form-3" novalidate @submit.prevent="transfer">
        <Stack gap="md">
          <p class="quiet">{{ text.transfer.help(score?.owner.username ?? '') }}</p>
          <AppSelectField v-model="recipient" name="new-owner" :label="text.transfer.to" :options="recipients" autofocus />
          <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
        </Stack>
      </form>
      <template #footer>
        <button type="button" class="btn" @click="close">{{ text.cancel }}</button>
        <button type="submit" form="admin-view-form-3" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.transfer.submit }}</button>
      </template>
    </AppModal>
    <AppModal :visible="dialog === 'bind'" :title="text.discord.bindTitle(target?.username ?? '')" :close-label="text.close" @close="close">
      <form id="admin-view-form-4" novalidate @submit.prevent="bind">
        <Stack gap="md">
          <AppTextField v-model="subject" :label="text.discord.field" name="discord-id" inputmode="numeric" :maxlength="20" autocomplete="off" spellcheck="false" autofocus required />
          <p class="quiet">{{ text.discord.help }}</p>
          <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
        </Stack>
      </form>
      <template #footer>
        <button type="button" class="btn" @click="close">{{ text.cancel }}</button>
        <button type="submit" form="admin-view-form-4" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.discord.submit }}</button>
      </template>
    </AppModal>
    <AppConfirmDialog
      :visible="dialog === 'unbind'"
      :title="text.discord.unbindTitle"
      :message="text.discord.unbindMessage(target?.username ?? '', discordOf(target)?.subject ?? '')"
      :confirm-label="text.discord.unbind"
      :cancel-label="text.cancel"
      :loading-label="strings.loading"
      confirm-variant="danger"
      :loading="sending"
      :error="error || undefined"
      @close="close"
      @confirm="unbind"
    />
    <AppConfirmDialog
      :visible="dialog === 'disable'"
      :title="text.disableAccount.title"
      :message="text.disableAccount.message(target?.username ?? '')"
      :confirm-label="text.disableAccount.confirm"
      :cancel-label="text.cancel"
      :loading-label="strings.loading"
      confirm-variant="danger"
      :loading="sending"
      :error="error || undefined"
      @close="close"
      @confirm="disable"
    />
  </main>
</template>

<style scoped>
.admin__account + .admin__account {
  border-top: 1px solid var(--color-line-divider);
}
.admin__row {
  flex-wrap: wrap;
  padding-inline: 1.25rem;
}
.admin__name,
.admin__about,
.admin__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-3xs) var(--spacing-xs);
}
.admin__scores {
  display: grid;
  gap: var(--spacing-xs);
  padding: 0 1.25rem var(--spacing-sm);
}
.admin__score {
  display: grid;
  gap: var(--spacing-2xs);
  justify-items: start;
  padding: var(--spacing-sm);
  overflow-wrap: anywhere;
}
.admin__title {
  color: var(--color-text-strong);
}
</style>
