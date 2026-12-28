<script setup lang="ts">
// A score's settings (`/scores/:id/settings`, docs/spec/routes.md, section 1). Its members, whom
// every member sees and only the Owner changes: adding by username, roles, removing, and handing
// the score over; an Editor or a Viewer leaves here (docs/spec/accounts.md, sections 3 to 6). Its
// read-only link, which only the Owner sees and manages (section 7), and deleting the score, the
// Owner's too, asked about first (section 8).
// Anyone who is not a member sees the 404 page.
import ArrowLeftIcon from "@master/icons-vue/native/16/soft/arrow-left";
import CheckIcon from "@master/icons-vue/native/16/soft/check";
import CopyIcon from "@master/icons-vue/native/16/soft/copy";
import { AppConfirmDialog, AppSelectField, AppTextField, Stack } from "@karyl-chan/ui";
import { type MemberRole, memberRole, type ScoreDetails, scoreDetails, scoreLink, type ScoreMember, scoreMember, scoreMemberList } from "@studio/contracts";
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";

import { ApiError, del, get, patchFor, post, postFor, refusal } from "../api";
import { choices } from "../choices";
import AppHeader from "../components/AppHeader.vue";
import { appUrl } from "../served";
import { strings } from "../strings";
import NotFoundView from "./NotFoundView.vue";

const props = defineProps<{ id: string }>();
const text = strings.settings;

const details = ref<ScoreDetails | null>(null);
const notFound = ref(false);
/** What to say when something could not be done; null while all is well. */
const error = ref<string | null>(null);
/** The Owner's link token: undefined until known (and for anyone else), null when the score has none. */
const token = ref<string | null | undefined>(undefined);
const sending = ref(false);
const copied = ref(false);

const router = useRouter();
const scorePath = `/api/scores/${props.id}`;
const linkPath = `${scorePath}/link`;
const membersPath = `${scorePath}/members`;
const ROLES = choices(memberRole.options, (option) => strings.home.roles[option]);

const isOwner = computed(() => details.value?.role === "owner");
/** The members, the Owner first; null until known. */
const members = ref<ScoreMember[] | null>(null);
// The form that adds a member.
const username = ref("");
const role = ref<MemberRole>("editor");
/** A change of members is being sent: one at a time. */
const changing = ref(false);
/** How many changes of members were sent. */
const changes = ref(0);
// The dialog that asks before a transfer, before leaving or before deleting the score, the member it is about, and what it could not do.
const dialog = ref<"transfer" | "leave" | "delete" | null>(null);
const target = ref<ScoreMember | null>(null);
const dialogError = ref("");
/** The whole address a guest opens. */
const address = computed(() => (token.value ? appUrl(`/s/${token.value}`) : ""));

function failed(failure: unknown): void {
  error.value = refusal(failure);
}

/** The score as the server has it now: my role in it, its members, and for its Owner its link. */
async function load(): Promise<void> {
  details.value = await get(scorePath, scoreDetails);
  members.value = (await get(membersPath, scoreMemberList)).members;
  token.value = details.value.role === "owner" ? (await get(linkPath, scoreLink)).token : undefined;
}

onMounted(async () => {
  try {
    await load();
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 404) {
      notFound.value = true;
      return;
    }
    failed(failure);
    // Still an error of the page: it reaches the console, and the e2e tests' pageerror check.
    throw failure;
  }
});

/** Ask the server for a link change; the token it leaves the score with. */
async function changeLink(change: () => Promise<string | null>): Promise<void> {
  error.value = null;
  sending.value = true;
  try {
    token.value = await change();
    copied.value = false;
  } catch (failure) {
    failed(failure);
  } finally {
    sending.value = false;
  }
}

/** Make the link, or make it anew: the old one stops opening the score at once. */
const makeLink = () => changeLink(async () => (await postFor(linkPath, undefined, scoreLink)).token);

const revoke = () =>
  changeLink(async () => {
    await del(linkPath);
    return null;
  });

/**
 * Send a change of members, then show them as they now are: after a refusal too, which may mean
 * the list shown was no longer the server's. A refusal is said in the open dialog, or above the
 * page. Whether the change was made.
 */
async function change(action: () => Promise<unknown>): Promise<boolean> {
  error.value = null;
  dialogError.value = "";
  changing.value = true;
  let done = false;
  try {
    await action();
    done = true;
    dialog.value = null;
  } catch (failure) {
    if (dialog.value === null) failed(failure);
    else dialogError.value = refusal(failure);
  }
  try {
    await load();
  } catch (failure) {
    // No member any more (removed meanwhile): nothing of the score is left to show.
    if (failure instanceof ApiError && failure.status === 404) notFound.value = true;
    else failed(failure);
  } finally {
    changing.value = false;
    changes.value++;
  }
  return done;
}

async function add(): Promise<void> {
  if (await change(() => postFor(membersPath, { username: username.value, role: role.value }, scoreMember))) username.value = "";
}

function setRole(member: ScoreMember, chosen: MemberRole): Promise<boolean> {
  return change(() => patchFor(`${membersPath}/${member.accountId}`, { role: chosen }, scoreMember));
}

const remove = (member: ScoreMember) => change(() => del(`${membersPath}/${member.accountId}`));

function ask(which: "transfer" | "leave" | "delete", member: ScoreMember | null = null): void {
  dialog.value = which;
  target.value = member;
  dialogError.value = "";
}

function closeDialog(): void {
  if (!changing.value) dialog.value = null;
}

const transfer = () => change(() => post(`${scorePath}/transfer`, { accountId: target.value!.accountId }));

/** Send what ends my access to the score, then go back to my scores, where it no longer is. */
async function away(action: () => Promise<void>): Promise<void> {
  dialogError.value = "";
  changing.value = true;
  try {
    await action();
    await router.push({ name: "home" });
  } catch (failure) {
    dialogError.value = refusal(failure);
  } finally {
    changing.value = false;
  }
}

const leave = () => away(() => post(`${scorePath}/leave`));

/** Deleted softly: its Owner finds it among the deleted scores of `/`. */
const deleteScore = () => away(() => del(scorePath));

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(address.value);
    copied.value = true;
  } catch (failure) {
    failed(failure);
  }
}
</script>

<template>
  <NotFoundView v-if="notFound" />
  <template v-else>
    <AppHeader />
    <main class="studio-page studio-page--narrow">
      <Stack gap="lg">
        <Stack gap="2xs">
          <RouterLink :to="{ name: 'score', params: { id } }" class="btn btn-quiet btn-sm btn-hang-start settings__back"><ArrowLeftIcon class="icon" aria-hidden="true" />{{ text.back }}</RouterLink>
          <h1 class="heading heading-lg">{{ text.title }}<span v-if="details" class="page-head__of">{{ details.title }}</span></h1>
        </Stack>
        <div v-if="error" class="alert alert-danger" role="alert"><div class="alert-body"><p class="alert-description">{{ error }}</p></div></div>
        <p v-if="details === null && error === null" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ strings.loading }}</p>
        <section v-if="details && members" class="card" :aria-label="text.members.title">
          <header class="card-header"><h2 class="card-title">{{ text.members.title }}</h2></header>
          <ul class="list list-wrap">
            <li v-for="member in members" :key="member.accountId" class="list-row settings__member" :data-member="member.username" :data-role="member.role">
              <div class="list-body">
                <p class="list-title">{{ member.displayName }} <span v-if="member.disabled" class="badge badge-danger">{{ text.members.disabled }}</span></p>
                <p class="list-description">{{ member.username }}</p>
              </div>
              <div v-if="isOwner && member.role !== 'owner'" class="list-end settings__actions">
                <!-- Made anew after each change: a refused one leaves the role it had. -->
                <AppSelectField :key="`${member.role}:${changes}`" class="select-sm" :model-value="member.role" :aria-label="text.members.roleOf(member.username)" :disabled="changing" :options="ROLES" @update:model-value="setRole(member, $event)" />
                <!-- Only to someone who can log in (docs/spec/accounts.md, section 5). -->
                <button v-if="!member.disabled" type="button" class="btn btn-quiet btn-sm" :disabled="changing" @click="ask('transfer', member)">{{ text.members.transfer.action }}</button>
                <button type="button" class="btn btn-quiet btn-sm" :disabled="changing" @click="remove(member)">{{ text.members.remove }}</button>
              </div>
              <span v-else class="list-end"><span class="badge">{{ strings.home.roles[member.role] }}</span></span>
            </li>
          </ul>
          <form v-if="isOwner" novalidate @submit.prevent="add">
            <Stack gap="xs">
              <p class="quiet">{{ text.members.add.help }}</p>
              <div class="field-row">
                <AppTextField v-model="username" class="settings__username" :label="text.members.add.username" name="member-username" :maxlength="64" autocomplete="off" autocapitalize="none" spellcheck="false" required />
                <AppSelectField v-model="role" name="member-role" :label="text.members.add.role" :options="ROLES" />
                <button type="submit" class="btn btn-primary" :aria-busy="(changing && dialog === null) || undefined" :disabled="changing || username.trim() === ''"><span v-if="changing && dialog === null" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.members.add.submit }}</button>
              </div>
            </Stack>
          </form>
          <footer v-else class="card-footer">
            <button type="button" class="btn" @click="ask('leave')">{{ text.members.leave.action }}</button>
          </footer>
        </section>
        <section v-if="token !== undefined" class="card" :aria-label="text.link.title">
          <header class="card-header">
            <h2 class="card-title">{{ text.link.title }}</h2>
            <p class="card-description">{{ text.link.help }}</p>
          </header>
          <AppTextField v-if="token" :model-value="address" :label="text.link.address" readonly>
            <template #append>
              <button type="button" class="btn" @click="copy"><CheckIcon v-if="copied" class="icon" aria-hidden="true" /><CopyIcon v-else class="icon" aria-hidden="true" />{{ copied ? text.link.copied : text.link.copy }}</button>
            </template>
          </AppTextField>
          <p v-else class="quiet">{{ text.link.none }}</p>
          <footer class="card-footer">
            <template v-if="token">
              <button type="button" class="btn btn-danger" :disabled="sending" @click="revoke">{{ text.link.revoke }}</button>
              <button type="button" class="btn" :disabled="sending" @click="makeLink">{{ text.link.remake }}</button>
            </template>
            <button v-else type="button" class="btn btn-primary" :aria-busy="sending || undefined" :disabled="sending" @click="makeLink"><span v-if="sending" class="spinner spinner-inline" aria-hidden="true"></span>{{ text.link.make }}</button>
          </footer>
        </section>
        <section v-if="details && isOwner" class="card" :aria-label="text.delete.title">
          <header class="card-header">
            <h2 class="card-title">{{ text.delete.title }}</h2>
            <p class="card-description">{{ text.delete.help }}</p>
          </header>
          <footer class="card-footer">
            <button type="button" class="btn btn-danger" :disabled="changing" @click="ask('delete')">{{ text.delete.action }}</button>
          </footer>
        </section>
      </Stack>
      <AppConfirmDialog
        :visible="dialog === 'delete'"
        :title="text.delete.title"
        :message="text.delete.message(details?.title ?? '')"
        :confirm-label="text.delete.confirm"
        :cancel-label="text.delete.cancel"
        :loading-label="strings.loading"
        confirm-variant="danger"
        :loading="changing"
        :error="dialogError || undefined"
        @close="closeDialog"
        @confirm="deleteScore"
      />
      <AppConfirmDialog
        :visible="dialog === 'transfer'"
        :title="text.members.transfer.title"
        :message="text.members.transfer.message(target?.displayName ?? '')"
        :confirm-label="text.members.transfer.confirm"
        :cancel-label="text.members.cancel"
        :loading-label="strings.loading"
        confirm-variant="danger"
        :loading="changing"
        :error="dialogError || undefined"
        @close="closeDialog"
        @confirm="transfer"
      />
      <AppConfirmDialog
        :visible="dialog === 'leave'"
        :title="text.members.leave.title"
        :message="text.members.leave.message(details?.title ?? '')"
        :confirm-label="text.members.leave.confirm"
        :cancel-label="text.members.cancel"
        :loading-label="strings.loading"
        confirm-variant="danger"
        :loading="changing"
        :error="dialogError || undefined"
        @close="closeDialog"
        @confirm="leave"
      />
    </main>
  </template>
</template>

<style scoped>
.settings__back {
  align-self: flex-start;
}
.settings__member {
  flex-wrap: wrap;
}
.settings__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-3xs);
}
.settings__username {
  flex: 1;
  min-width: 12rem;
}
</style>
