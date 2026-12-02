<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import LocalAccountProfileDialog from '@/components/local/LocalAccountProfileDialog.vue';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useSwipeReveal } from '@/composables/useSwipeReveal';
import { useToast } from '@/composables/useToast';
import { resolveSchoolName } from '@/domain/schoolDefaults';
import { signOutAccount, switchActiveAccount } from '@/stores/accountSession';
import { isLocalAccount, useAuthStore, type StoredAccount } from '@/stores/auth';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { useSettingsStore } from '@/stores/settings';
import { getAccountAvatarInitial, getAccountDisplayName } from '@/utils/accountDisplay';

const DELETE_REVEAL_PX = 80;

const { t } = useI18n();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const coupleStore = useCoupleSpaceStore();
const settingsStore = useSettingsStore();

let suppressNextClick = false;
let suppressTimer: number | null = null;
const managingAccountId = ref('');

function openManageLocalAccount(id: string): void {
  if (consumeSuppressedClick()) return;
  swipedId.value = '';
  managingAccountId.value = id;
}

function scheduleSuppressNextClick(): void {
  suppressNextClick = true;
  if (typeof window === 'undefined') return;
  if (suppressTimer !== null) {
    window.clearTimeout(suppressTimer);
  }
  suppressTimer = window.setTimeout(() => {
    suppressNextClick = false;
    suppressTimer = null;
  }, 400);
}

const {
  swipedId,
  touchDraggingId,
  touchOffsetX,
  onCardTouchStart,
  onCardTouchMove,
  onCardTouchEnd,
  onCardTouchCancel,
} = useSwipeReveal({
  revealPx: DELETE_REVEAL_PX,
  ignoreSelector: '.account-action',
  onSettledChange: scheduleSuppressNextClick,
});

function accountDisplayName(acc: StoredAccount): string {
  return getAccountDisplayName(acc);
}

function accountAvatarChar(acc: StoredAccount): string {
  return getAccountAvatarInitial(acc);
}

function accountSchoolLabel(acc: StoredAccount): string {
  if (isLocalAccount(acc)) {
    return t('mine.accounts.localAccountLabel');
  }
  const schoolMeta = authStore.schools.find((s) => s.id === acc.school);
  return resolveSchoolName(schoolMeta, settingsStore.language, acc.school);
}

function accountSubtitle(acc: StoredAccount): string {
  if (isLocalAccount(acc)) {
    const note = acc.user?.academy?.trim();
    return note ? `${t('mine.accounts.localAccountLabel')} · ${note}` : t('mine.accounts.localAccountLabel');
  }
  const stuId = acc.user?.studentId || acc.account;
  return `${accountSchoolLabel(acc)} · ${stuId}`;
}

function redirectExpiredAccount(acc: StoredAccount): void {
  toast.error(t('login.reloginRequired'));
  void router.push({
    path: '/login',
    query: {
      mode: 'add',
      school: acc.school,
      account: acc.account,
    },
  });
}

function consumeSuppressedClick(): boolean {
  if (!suppressNextClick) return false;
  suppressNextClick = false;
  if (suppressTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(suppressTimer);
    suppressTimer = null;
  }
  return true;
}

function handleSwitch(acc: StoredAccount): void {
  if (consumeSuppressedClick()) return;
  if (swipedId.value) {
    swipedId.value = '';
    return;
  }
  if (acc.id === authStore.activeAccountId) return;
  if (!isLocalAccount(acc) && !acc.sessionToken) {
    redirectExpiredAccount(acc);
    return;
  }
  if (switchActiveAccount(acc.id)) {
    toast.success(t('mine.accounts.switched', { name: accountDisplayName(acc) }));
  }
}

function toggleDeleteReveal(id: string): void {
  suppressNextClick = false;
  swipedId.value = swipedId.value === id ? '' : id;
}

function confirmRemove(acc: StoredAccount): void {
  suppressNextClick = false;
  swipedId.value = '';
  const res = signOutAccount(acc.id);
  if (res.signedOutAll) {
    toast.success(t('mine.accounts.removed'));
    void router.replace('/login');
    return;
  }

  if (res.switchedTo) {
    toast.success(
      t('mine.accounts.removedSwitched', { name: accountDisplayName(res.switchedTo) })
    );
  } else {
    toast.success(t('mine.accounts.removed'));
  }
}

function handleAddAccount(): void {
  if (consumeSuppressedClick()) return;
  swipedId.value = '';
  void router.push({ path: '/login', query: { mode: 'add' } });
}

function onDocumentPointerDown(e: PointerEvent): void {
  if (!swipedId.value) return;
  const target = e.target as HTMLElement | null;
  if (!target) return;
  if (
    target.closest('.account-confirm-delete') ||
    target.closest('.account-action-delete') ||
    target.closest('.custom-scrollbar-layer')
  ) {
    return;
  }
  if (
    e.pointerType === 'touch' &&
    target.closest<HTMLElement>('.account-card-wrap')?.dataset.accountId === swipedId.value
  ) {
    return;
  }
  swipedId.value = '';
  if (target.closest('.account-card') || target.closest('.add-account-card')) {
    scheduleSuppressNextClick();
  }
}

useEscapeClose(
  () => Boolean(swipedId.value),
  50,
  () => {
    swipedId.value = '';
  }
);

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  if (suppressTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(suppressTimer);
    suppressTimer = null;
  }
});
</script>

<template>
  <div class="accounts-pane">
    <TransitionGroup tag="div" name="account-list" class="accounts-list" role="list">
      <div
        v-for="acc in authStore.accounts"
        :key="acc.id"
        role="listitem"
        class="account-card-wrap"
        :data-account-id="acc.id"
        :class="{
          'is-swiped': swipedId === acc.id,
          'is-dragging': touchDraggingId === acc.id,
        }"
      >
        <button
          type="button"
          class="account-confirm-delete"
          :style="
            touchDraggingId === acc.id
              ? {
                  transform: `translateX(${DELETE_REVEAL_PX + touchOffsetX}px)`,
                  opacity: Math.min(1, Math.abs(touchOffsetX) / DELETE_REVEAL_PX),
                  visibility: Math.abs(touchOffsetX) > 2 ? 'visible' : 'hidden',
                  transition: 'none',
                }
              : undefined
          "
          :aria-label="t('mine.accounts.removeAria', { name: accountDisplayName(acc) })"
          @click="confirmRemove(acc)"
        >
          <i class="ri-delete-bin-fill"></i>
          <span class="account-confirm-label">{{ t('mine.accounts.removeShort') }}</span>
        </button>

        <div
          class="account-card"
          :class="{ 'is-active': acc.id === authStore.activeAccountId }"
          :style="
            touchDraggingId === acc.id
              ? { transform: `translateX(${touchOffsetX}px)`, transition: 'none' }
              : undefined
          "
          @click="handleSwitch(acc)"
          @touchstart.passive="onCardTouchStart(acc.id, $event)"
          @touchmove.passive="onCardTouchMove(acc.id, $event)"
          @touchend="onCardTouchEnd(acc.id)"
          @touchcancel="onCardTouchCancel(acc.id)"
        >
          <button
            type="button"
            class="account-card-trigger"
            :aria-pressed="acc.id === authStore.activeAccountId"
            @click.stop="handleSwitch(acc)"
          >
            <div class="account-avatar-wrap">
              <div class="account-avatar">{{ accountAvatarChar(acc) }}</div>
              <span
                v-if="acc.id === authStore.activeAccountId"
                class="avatar-active-badge"
                aria-hidden="true"
              >
                <i class="ri-check-line"></i>
              </span>
            </div>

            <div class="account-card-main">
              <div class="account-card-title-row">
                <span class="account-card-name">{{ accountDisplayName(acc) }}</span>
                <span v-if="isLocalAccount(acc)" class="account-role-pill is-local">
                  {{ t('mine.accounts.localTag') }}
                </span>
                <span
                  v-if="coupleStore.getAccountRole(acc.id)"
                  class="account-role-pill"
                  :class="
                    coupleStore.getAccountRole(acc.id) === 'primary' ? 'is-primary' : 'is-secondary'
                  "
                >
                  <i
                    v-if="coupleStore.getAccountRole(acc.id) === 'secondary'"
                    class="ri-heart-3-fill"
                    aria-hidden="true"
                  ></i>
                  <span>
                    {{
                      coupleStore.getAccountRole(acc.id) === 'primary'
                        ? t('mine.accounts.coupleSpace.primaryRole')
                        : t('mine.accounts.coupleSpace.secondaryRole')
                    }}
                  </span>
                </span>
              </div>
              <div class="account-card-sub num">{{ accountSubtitle(acc) }}</div>
            </div>
          </button>

          <div class="account-card-actions">
            <button
              v-if="isLocalAccount(acc)"
              type="button"
              class="account-action"
              :title="t('mine.accounts.manageLocalTitle')"
              :aria-label="t('mine.accounts.editLocalAria', { name: accountDisplayName(acc) })"
              @click.stop="openManageLocalAccount(acc.id)"
            >
              <i class="ri-edit-line"></i>
            </button>
            <button
              type="button"
              class="account-action account-action-delete"
              :title="t('app.delete')"
              :aria-label="t('mine.accounts.removeAria', { name: accountDisplayName(acc) })"
              @click.stop="toggleDeleteReveal(acc.id)"
            >
              <i class="ri-delete-bin-line"></i>
            </button>
          </div>
        </div>
      </div>
    </TransitionGroup>

    <button type="button" class="add-account-card" @click="handleAddAccount">
      <span class="add-avatar-slot">
        <i class="ri-add-line"></i>
      </span>
      <span class="add-card-label">{{ t('mine.accounts.addAccount') }}</span>
      <i class="ri-arrow-right-s-line add-card-chevron"></i>
    </button>

    <LocalAccountProfileDialog
      :open="Boolean(managingAccountId)"
      :account-id="managingAccountId"
      @close="managingAccountId = ''"
    />
  </div>
</template>

<style scoped>
.accounts-pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 24px 28px;
}

.accounts-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.account-list-move,
.account-list-enter-active,
.account-list-leave-active {
  transition:
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.2s ease;
}

.account-list-enter-from,
.account-list-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}

.account-card-wrap {
  --delete-reveal: 80px;
  position: relative;
  overflow: hidden;
  border-radius: 14px;
  background: transparent;
}

.account-confirm-delete {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 72px;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  background: var(--status-danger);
  color: #ffffff;
  font-size: 17px;
  border-radius: 14px;
  transform: translateX(80px);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition:
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.18s ease,
    visibility 0.18s ease,
    filter 0.14s ease;
}

.account-confirm-delete:hover {
  filter: brightness(0.94);
}

.account-card-wrap.is-swiped .account-confirm-delete:active {
  transform: translateX(0) scale(0.96);
}

.account-confirm-label {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.account-card-wrap.is-swiped .account-confirm-delete {
  transform: translateX(0);
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.account-card {
  position: relative;
  z-index: 2;
  background: var(--input-bg);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 13px 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  cursor: pointer;
  transition:
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    background-color 0.18s ease,
    border-color 0.18s ease;
  will-change: transform;
  touch-action: pan-y;
}

.account-card:hover {
  background: var(--input-bg-hover);
  border-color: var(--border-strong);
}

.account-card-wrap:not(.is-swiped):not(.is-dragging) .account-card:active {
  transform: scale(0.992);
}

.account-card.is-active {
  background: color-mix(in srgb, var(--brand) 10%, var(--input-bg));
  border-color: var(--brand-border);
}

.account-card.is-active:hover {
  background: color-mix(in srgb, var(--brand) 13%, var(--input-bg));
  border-color: var(--brand-border);
}

.account-card-wrap.is-swiped .account-card {
  transform: translateX(calc(-1 * var(--delete-reveal)));
}

.account-card-trigger {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: start;
}

.account-avatar-wrap {
  position: relative;
  flex-shrink: 0;
}

.account-avatar {
  width: 42px;
  height: 42px;
  border-radius: 999px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
  color: var(--text-2);
  display: grid;
  place-items: center;
  font-size: 16px;
  font-weight: 600;
  transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}

.account-card.is-active .account-avatar {
  background: var(--brand-soft);
  border-color: var(--brand-border);
  color: var(--brand-ink);
}

.avatar-active-badge {
  position: absolute;
  inset-inline-end: -2px;
  bottom: -2px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: var(--brand);
  color: var(--brand-on);
  border: 1.5px solid var(--surface-main);
  display: grid;
  place-items: center;
  font-size: 10px;
  line-height: 1;
}

.account-card-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.account-card-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.account-card-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-role-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.1;
  flex-shrink: 0;
}

.account-role-pill.is-primary {
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
}

.account-role-pill.is-secondary {
  background: rgba(236, 72, 153, 0.14);
  border: 1px solid rgba(236, 72, 153, 0.3);
  color: #be185d;
}

.account-role-pill.is-local {
  background: var(--surface-hover);
  border: 1px solid var(--border-strong);
  color: var(--text-2);
}

[data-theme="dark"] .account-role-pill.is-secondary {
  background: rgba(236, 72, 153, 0.2);
  border-color: rgba(244, 114, 182, 0.36);
  color: #fbcfe8;
}

.account-card-sub {
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-card-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.account-action {
  width: 32px;
  height: 32px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  color: var(--text-3);
  transition: background-color 0.15s ease, color 0.15s ease;
}

.account-action-delete:hover,
.account-card-wrap.is-swiped .account-action-delete {
  background: var(--status-danger-soft);
  color: var(--status-danger);
}

.add-account-card {
  width: 100%;
  padding: 13px 14px;
  border-radius: 14px;
  border: 1px dashed var(--border-strong);
  background: transparent;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: start;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease,
    transform 0.14s ease;
}

.add-account-card:hover {
  background: var(--surface-hover);
  border-color: var(--brand-border);
}

.add-account-card:active {
  transform: scale(0.992);
}

.add-avatar-slot {
  width: 42px;
  height: 42px;
  border-radius: 999px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
  color: var(--text-2);
  display: grid;
  place-items: center;
  font-size: 19px;
  flex-shrink: 0;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.add-account-card:hover .add-avatar-slot {
  background: var(--brand-soft);
  border-color: var(--brand-border);
  color: var(--brand-ink);
}

.add-card-label {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1);
}

.add-card-chevron {
  font-size: 17px;
  color: var(--text-3);
  flex-shrink: 0;
  transition: transform 0.16s ease, color 0.16s ease;
}

.add-account-card:hover .add-card-chevron {
  color: var(--text-2);
  transform: translateX(2px);
}

@container app (max-width: 599px) {
  .accounts-pane {
    padding: 16px 18px 24px;
  }
}
</style>
