<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import DropdownMenu, { type DropdownOption } from '@/components/ui/DropdownMenu.vue';
import { useToast } from '@/composables/useToast';
import {
  getTermWeekInfo,
  type DisplayCourse,
} from '@/domain/scheduleEngine';
import { resolveSchoolName } from '@/domain/schoolDefaults';
import { switchActiveAccount } from '@/stores/accountSession';
import { isLocalAccount, useAuthStore, type StoredAccount } from '@/stores/auth';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';
import { getAccountAvatarInitial, getAccountDisplayName } from '@/utils/accountDisplay';

const { t } = useI18n();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const coupleStore = useCoupleSpaceStore();
const scheduleStore = useScheduleStore();
const settingsStore = useSettingsStore();

const draftPrimaryId = ref('');
const draftSecondaryId = ref('');
const activeMenu = ref<'primary' | 'secondary' | null>(null);
const primarySelectBtnRef = ref<HTMLElement | null>(null);
const secondarySelectBtnRef = ref<HTMLElement | null>(null);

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

function accountById(id: string): StoredAccount | null {
  return authStore.accounts.find((a) => a.id === id) ?? null;
}

function syncDraftBindingIds(preferActive = false): void {
  const list = authStore.accounts;
  if (list.length < 2) {
    draftPrimaryId.value = list[0]?.id || '';
    draftSecondaryId.value = '';
    activeMenu.value = null;
    return;
  }
  const prevPrimary = draftPrimaryId.value;
  const activeInList = list.find((a) => a.id === authStore.activeAccountId)?.id || '';
  const hasPrevPrimary = Boolean(prevPrimary && list.some((a) => a.id === prevPrimary));

  let nextPrimary: string;
  if (preferActive && activeInList) {
    nextPrimary = activeInList;
    activeMenu.value = null;
  } else {
    nextPrimary = hasPrevPrimary ? prevPrimary : activeInList || list[0].id;
  }

  let nextSecondary: string;
  if (draftSecondaryId.value === nextPrimary) {
    nextSecondary =
      prevPrimary && prevPrimary !== nextPrimary && hasPrevPrimary
        ? prevPrimary
        : list.find((a) => a.id !== nextPrimary)?.id || '';
  } else if (
    draftSecondaryId.value &&
    list.some((a) => a.id === draftSecondaryId.value)
  ) {
    nextSecondary = draftSecondaryId.value;
  } else {
    nextSecondary = list.find((a) => a.id !== nextPrimary)?.id || '';
  }

  draftPrimaryId.value = nextPrimary;
  draftSecondaryId.value = nextSecondary;
}

watch(
  () => [authStore.accounts.map((a) => a.id).join(','), authStore.activeAccountId] as const,
  ([, nextActive], prev) => {
    const activeChanged = !prev || prev[1] !== nextActive;
    syncDraftBindingIds(activeChanged);
  },
  { immediate: true }
);

const accountSelectOptions = computed<DropdownOption[]>(() =>
  authStore.accounts.map((acc) => ({
    value: acc.id,
    label: accountDisplayName(acc),
    badge: isLocalAccount(acc)
      ? t('mine.accounts.localTag')
      : acc.user?.studentId || acc.account,
  }))
);

const draftPrimaryModel = computed<string>({
  get: () => draftPrimaryId.value,
  set: (val) => {
    if (!val) return;
    if (val === draftSecondaryId.value) {
      draftSecondaryId.value = draftPrimaryId.value;
    }
    draftPrimaryId.value = val;
  },
});

const draftSecondaryModel = computed<string>({
  get: () => draftSecondaryId.value,
  set: (val) => {
    if (!val) return;
    if (val === draftPrimaryId.value) {
      draftPrimaryId.value = draftSecondaryId.value;
    }
    draftSecondaryId.value = val;
  },
});

const draftPrimaryAccount = computed(() => accountById(draftPrimaryId.value));
const draftSecondaryAccount = computed(() => accountById(draftSecondaryId.value));

const singleAccount = computed(
  () => accountById(authStore.activeAccountId) ?? authStore.accounts[0] ?? null
);

function toggleMenu(which: 'primary' | 'secondary'): void {
  activeMenu.value = activeMenu.value === which ? null : which;
}

function handleAddAccount(): void {
  void router.push({ path: '/login', query: { mode: 'add' } });
}

function handleBindCouple(): void {
  if (coupleStore.bind(draftPrimaryId.value, draftSecondaryId.value)) {
    activeMenu.value = null;
    toast.success(t('mine.accounts.coupleSpace.boundToast'));
  }
}

function handleUnbindCouple(): void {
  coupleStore.unbind();
  syncDraftBindingIds(true);
  toast.success(t('mine.accounts.coupleSpace.unboundToast'));
}

function handleSwitchToPrimary(): void {
  const primary = coupleStore.primaryAccount;
  if (!primary) return;
  if (!isLocalAccount(primary) && !primary.sessionToken) {
    toast.error(t('login.reloginRequired'));
    void router.push({
      path: '/login',
      query: {
        mode: 'add',
        school: primary.school,
        account: primary.account,
      },
    });
    return;
  }
  if (switchActiveAccount(primary.id)) {
    toast.success(t('mine.accounts.switched', { name: accountDisplayName(primary) }));
  }
}

const todayPrimaryInfo = computed(() =>
  getTermWeekInfo(
    scheduleStore.activeTermConfig,
    scheduleStore.todayStr,
    scheduleStore.isSundayFirst
  )
);

const todayPartnerInfo = computed(() => {
  if (scheduleStore.partnerTermConfig?.startDate) {
    return getTermWeekInfo(
      scheduleStore.partnerTermConfig,
      scheduleStore.todayStr,
      scheduleStore.partnerIsSundayFirst
    );
  }
  return todayPrimaryInfo.value;
});

const primaryTodayCourses = computed<DisplayCourse[]>(() => {
  const info = todayPrimaryInfo.value;
  if (!info || info.outOfRange) return [];
  return scheduleStore.mergedCourses.filter(
    (c) =>
      c.ownerRole !== 'secondary' &&
      c.weekday === info.dayOfWeek &&
      c.weeks.includes(info.week)
  );
});

const partnerExclusiveTodayCourses = computed<DisplayCourse[]>(() => {
  const info = todayPartnerInfo.value;
  if (!info || info.outOfRange) return [];
  return scheduleStore.mergedCourses.filter(
    (c) =>
      c.ownerRole === 'secondary' &&
      c.weekday === info.dayOfWeek &&
      c.weeks.includes(info.week)
  );
});

const hasPartnerLoaded = computed(() => Boolean(scheduleStore.partnerScheduleData));

const sharedTodayCount = computed<number>(
  () => primaryTodayCourses.value.filter((c) => c.isSharedWithPartner).length
);

const partnerTotalTodayCount = computed<number>(
  () => partnerExclusiveTodayCourses.value.length + sharedTodayCount.value
);
</script>

<template>
  <div class="couple-panel">
    <!-- Unbound Showcase (Full-canvas centered) -->
    <section
      v-if="!coupleStore.isBound"
      class="couple-canvas"
      :aria-label="t('mine.accounts.coupleSpace.title')"
    >
      <!-- Pairing Orbs -->
      <div class="couple-pairing-stage">
        <!-- Primary / Me -->
        <template v-if="authStore.accounts.length < 2">
          <div class="couple-person is-primary">
            <div class="couple-orb-wrap">
              <div class="couple-orb is-primary">
                <span>{{ singleAccount ? accountAvatarChar(singleAccount) : '?' }}</span>
              </div>
              <span class="couple-role-pill is-primary">
                {{ t('mine.accounts.coupleSpace.primaryRole') }}
              </span>
            </div>
            <div class="couple-person-name-row">
              <span class="couple-person-name">
                {{ singleAccount ? accountDisplayName(singleAccount) : '-' }}
              </span>
            </div>
            <span v-if="singleAccount" class="couple-person-sub num">
              {{ accountSubtitle(singleAccount) }}
            </span>
          </div>
        </template>

        <template v-else>
          <button
            ref="primarySelectBtnRef"
            type="button"
            class="couple-person is-selectable is-primary"
            aria-haspopup="listbox"
            :aria-expanded="activeMenu === 'primary'"
            :aria-label="t('mine.accounts.coupleSpace.selectPrimary')"
            @click="toggleMenu('primary')"
          >
            <div class="couple-orb-wrap">
              <div class="couple-orb is-primary">
                <span>{{ draftPrimaryAccount ? accountAvatarChar(draftPrimaryAccount) : '?' }}</span>
              </div>
              <span class="couple-role-pill is-primary">
                {{ t('mine.accounts.coupleSpace.primaryRole') }}
              </span>
            </div>
            <div class="couple-person-name-row">
              <span class="couple-person-name">
                {{ draftPrimaryAccount ? accountDisplayName(draftPrimaryAccount) : '-' }}
              </span>
              <i class="ri-arrow-down-s-line couple-person-caret" aria-hidden="true"></i>
            </div>
            <span v-if="draftPrimaryAccount" class="couple-person-sub num">
              {{ accountSubtitle(draftPrimaryAccount) }}
            </span>
          </button>
        </template>

        <!-- Heart Connector -->
        <div class="couple-heart-bridge" aria-hidden="true">
          <span class="couple-bridge-whisker is-left"></span>
          <span class="couple-heart-medallion">
            <i class="ri-heart-3-line"></i>
          </span>
          <span class="couple-bridge-whisker is-right"></span>
        </div>

        <!-- Secondary / Partner -->
        <template v-if="authStore.accounts.length < 2">
          <button
            type="button"
            class="couple-person is-selectable is-placeholder"
            @click="handleAddAccount"
          >
            <div class="couple-orb-wrap">
              <div class="couple-orb is-add">
                <i class="ri-user-add-line" aria-hidden="true"></i>
              </div>
              <span class="couple-role-pill is-secondary">
                {{ t('mine.accounts.coupleSpace.secondaryRole') }}
              </span>
            </div>
            <div class="couple-person-name-row">
              <span class="couple-person-name is-muted">
                {{ t('mine.accounts.coupleSpace.goAddAccount') }}
              </span>
            </div>
          </button>
        </template>

        <template v-else>
          <button
            ref="secondarySelectBtnRef"
            type="button"
            class="couple-person is-selectable is-secondary"
            aria-haspopup="listbox"
            :aria-expanded="activeMenu === 'secondary'"
            :aria-label="t('mine.accounts.coupleSpace.selectSecondary')"
            @click="toggleMenu('secondary')"
          >
            <div class="couple-orb-wrap">
              <div class="couple-orb is-secondary">
                <span>{{ draftSecondaryAccount ? accountAvatarChar(draftSecondaryAccount) : '?' }}</span>
              </div>
              <span class="couple-role-pill is-secondary">
                {{ t('mine.accounts.coupleSpace.secondaryRole') }}
              </span>
            </div>
            <div class="couple-person-name-row">
              <span class="couple-person-name">
                {{ draftSecondaryAccount ? accountDisplayName(draftSecondaryAccount) : '-' }}
              </span>
              <i class="ri-arrow-down-s-line couple-person-caret" aria-hidden="true"></i>
            </div>
            <span v-if="draftSecondaryAccount" class="couple-person-sub num">
              {{ accountSubtitle(draftSecondaryAccount) }}
            </span>
          </button>
        </template>
      </div>

      <!-- Description + Primary Dimensional CTA -->
      <div class="couple-onboarding-foot">
        <p class="couple-onboarding-desc">{{ t('features.couple.subtitle') }}</p>
        <p v-if="authStore.accounts.length < 2" class="couple-onboarding-hint">
          {{ t('features.couple.needSecondAccountHint') }}
        </p>

        <button
          v-if="authStore.accounts.length < 2"
          type="button"
          class="couple-primary-cta"
          @click="handleAddAccount"
        >
          <i class="ri-user-add-line" aria-hidden="true"></i>
          <span>{{ t('mine.accounts.coupleSpace.goAddAccount') }}</span>
        </button>

        <button
          v-else
          type="button"
          class="couple-primary-cta"
          @click="handleBindCouple"
        >
          <i class="ri-links-line" aria-hidden="true"></i>
          <span>{{ t('mine.accounts.coupleSpace.bindAction') }}</span>
        </button>
      </div>
    </section>

    <!-- Bound Space (Full-canvas centered showcase) -->
    <section
      v-else-if="coupleStore.primaryAccount && coupleStore.secondaryAccount"
      class="couple-canvas is-bound"
      :aria-label="t('mine.accounts.coupleSpace.title')"
    >
      <div class="couple-pairing-stage">
        <div class="couple-person is-primary">
          <div class="couple-orb-wrap">
            <div class="couple-orb is-primary">
              <span>{{ accountAvatarChar(coupleStore.primaryAccount) }}</span>
            </div>
            <span class="couple-role-pill is-primary">
              {{ t('mine.accounts.coupleSpace.primaryRole') }}
            </span>
          </div>
          <div class="couple-person-name-row">
            <span class="couple-person-name">
              {{ accountDisplayName(coupleStore.primaryAccount) }}
            </span>
          </div>
          <span class="couple-person-sub num">
            {{ accountSubtitle(coupleStore.primaryAccount) }}
          </span>
        </div>

        <div class="couple-bound-bridge">
          <div class="couple-heart-bridge is-bound" aria-hidden="true">
            <span class="couple-bridge-whisker is-left"></span>
            <span class="couple-heart-medallion is-bound">
              <i class="ri-heart-3-fill"></i>
            </span>
            <span class="couple-bridge-whisker is-right"></span>
          </div>
          <span class="couple-days-pill num">
            {{ t('mine.accounts.coupleSpace.boundStatus') }}
          </span>
        </div>

        <div class="couple-person is-secondary">
          <div class="couple-orb-wrap">
            <div class="couple-orb is-secondary">
              <span>{{ accountAvatarChar(coupleStore.secondaryAccount) }}</span>
            </div>
            <span class="couple-role-pill is-secondary">
              {{ t('mine.accounts.coupleSpace.secondaryRole') }}
            </span>
          </div>
          <div class="couple-person-name-row">
            <span class="couple-person-name">
              {{ accountDisplayName(coupleStore.secondaryAccount) }}
            </span>
          </div>
          <span class="couple-person-sub num">
            {{ accountSubtitle(coupleStore.secondaryAccount) }}
          </span>
        </div>
      </div>

      <!-- Today Summary Capsule (active primary) -->
      <div v-if="coupleStore.isActivePrimary" class="couple-today-capsule">
        <div class="couple-today-cell">
          <div class="couple-today-value num">{{ primaryTodayCourses.length }}</div>
          <div class="couple-today-label">{{ t('features.couple.kpiPrimaryToday') }}</div>
        </div>
        <span class="couple-today-divider" aria-hidden="true"></span>
        <div class="couple-today-cell">
          <div class="couple-today-value num is-couple">
            {{ hasPartnerLoaded ? partnerTotalTodayCount : '—' }}
          </div>
          <div class="couple-today-label">{{ t('features.couple.kpiPartnerToday') }}</div>
        </div>
      </div>

      <!-- Action Hierarchy -->
      <div class="couple-actions-stack">
        <button
          v-if="!coupleStore.isActivePrimary"
          type="button"
          class="couple-primary-cta is-brand"
          @click="handleSwitchToPrimary"
        >
          <i class="ri-arrow-left-right-line" aria-hidden="true"></i>
          <span>{{ t('mine.accounts.coupleSpace.switchToPrimary') }}</span>
        </button>

        <button type="button" class="couple-action-btn is-danger" @click="handleUnbindCouple">
          <i class="ri-link-unlink" aria-hidden="true"></i>
          <span>{{ t('mine.accounts.coupleSpace.unbindAction') }}</span>
        </button>
      </div>
    </section>

    <DropdownMenu
      :open="activeMenu === 'primary'"
      :anchor-el="primarySelectBtnRef"
      v-model="draftPrimaryModel"
      :options="accountSelectOptions"
      :min-width="200"
      :aria-label="t('mine.accounts.coupleSpace.selectPrimary')"
      @close="activeMenu = null"
    />

    <DropdownMenu
      :open="activeMenu === 'secondary'"
      :anchor-el="secondarySelectBtnRef"
      v-model="draftSecondaryModel"
      :options="accountSelectOptions"
      :min-width="200"
      :aria-label="t('mine.accounts.coupleSpace.selectSecondary')"
      @close="activeMenu = null"
    />
  </div>
</template>

<style scoped>
.couple-panel {
  --rose: #ec4899;
  --rose-deep: #db2777;
  --rose-light: #f472b6;
  --rose-soft: rgba(236, 72, 153, 0.1);
  --rose-border: rgba(236, 72, 153, 0.28);
  --rose-ink: #be185d;

  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
}

[data-theme='dark'] .couple-panel {
  --rose: #f472b6;
  --rose-deep: #ec4899;
  --rose-light: #f9a8d4;
  --rose-soft: rgba(244, 114, 182, 0.16);
  --rose-border: rgba(244, 114, 182, 0.34);
  --rose-ink: #f9a8d4;
}

/* =========================================================
   Unified Full-Canvas Centered Layout (Unbound & Bound)
   ========================================================= */
.couple-canvas {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px 24px 56px;
  gap: 28px;
}

.couple-pairing-stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: flex-start;
  width: 100%;
  max-width: 480px;
  gap: 12px;
}

.couple-person {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 7px;
  min-width: 0;
  padding: 10px 8px;
  border: 0;
  border-radius: 16px;
  background: transparent;
  cursor: default;
  transition: background-color 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.couple-person.is-selectable {
  cursor: pointer;
}

.couple-person.is-selectable:hover {
  background: rgba(255, 255, 255, 0.42);
  transform: translateY(-2px);
}

[data-theme='dark'] .couple-person.is-selectable:hover {
  background: rgba(255, 255, 255, 0.05);
}

.couple-person.is-selectable:active {
  transform: translateY(0);
}

.couple-orb-wrap {
  position: relative;
  display: inline-flex;
  margin-bottom: 4px;
}

/* 3D Dimensional Avatar Orbs (matching DutyHelperPane aesthetic) */
.couple-orb {
  --orb-color: var(--brand);
  --orb-on: var(--brand-on);

  width: 84px;
  height: 84px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30px;
  font-weight: 800;
  line-height: 1;
  user-select: none;
  color: var(--orb-on);
  border: 1px solid color-mix(in srgb, var(--orb-color) 76%, rgba(255, 255, 255, 0.48));
  background:
    radial-gradient(circle at 30% 22%, rgba(255, 255, 255, 0.3) 0%, rgba(255, 255, 255, 0) 54%),
    linear-gradient(
      155deg,
      color-mix(in srgb, var(--orb-color) 82%, #ffffff) 0%,
      var(--orb-color) 56%,
      color-mix(in srgb, var(--orb-color) 84%, #0f172a) 100%
    );
  box-shadow:
    0 0 20px 2px color-mix(in srgb, var(--orb-color) 26%, transparent),
    0 14px 30px -10px color-mix(in srgb, var(--orb-color) 48%, rgba(15, 23, 42, 0.16)),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.56),
    inset 0 -3px 6px rgba(15, 23, 42, 0.14);
  transition: box-shadow 0.22s ease;
}

.couple-orb.is-secondary {
  --orb-color: #ec4899;
  --orb-on: #ffffff;
}

[data-theme='dark'] .couple-orb {
  border-color: color-mix(in srgb, var(--orb-color) 72%, rgba(255, 255, 255, 0.34));
  box-shadow:
    0 0 24px 2px color-mix(in srgb, var(--orb-color) 32%, transparent),
    0 16px 34px -10px color-mix(in srgb, var(--orb-color) 52%, rgba(0, 0, 0, 0.5)),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.44),
    inset 0 -3px 8px rgba(0, 0, 0, 0.28);
}

.couple-person.is-selectable:hover .couple-orb:not(.is-add) {
  box-shadow:
    0 0 26px 4px color-mix(in srgb, var(--orb-color) 36%, transparent),
    0 18px 36px -10px color-mix(in srgb, var(--orb-color) 58%, rgba(15, 23, 42, 0.2)),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.64),
    inset 0 -3px 6px rgba(15, 23, 42, 0.14);
}

.couple-orb.is-add {
  border: 1.5px dashed rgba(236, 72, 153, 0.42);
  background: rgba(255, 255, 255, 0.56);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: var(--rose-ink);
  font-size: 26px;
  font-weight: 500;
  box-shadow:
    0 8px 22px -8px rgba(236, 72, 153, 0.24),
    inset 0 1px 0 rgba(255, 255, 255, 0.8);
}

[data-theme='dark'] .couple-orb.is-add {
  border-color: rgba(244, 114, 182, 0.46);
  background: rgba(255, 255, 255, 0.06);
  box-shadow:
    0 10px 24px -8px rgba(0, 0, 0, 0.44),
    inset 0 1px 0 rgba(255, 255, 255, 0.14);
}

.couple-person.is-selectable:hover .couple-orb.is-add {
  border-color: var(--rose);
  background: var(--rose-soft);
}

.couple-role-pill {
  position: absolute;
  inset-inline-end: -5px;
  bottom: -2px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  border: 2px solid var(--surface-main);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.14);
}

.couple-role-pill.is-primary {
  background: var(--brand);
  color: var(--brand-on);
}

.couple-role-pill.is-secondary {
  background: #ec4899;
  color: #ffffff;
}

.couple-person-name-row {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  max-width: 100%;
  margin-top: 2px;
}

.couple-person-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.couple-person-name.is-muted {
  color: var(--rose-ink);
  font-weight: 600;
}

.couple-person-caret {
  font-size: 15px;
  color: var(--text-3);
  flex-shrink: 0;
}

.couple-person-sub {
  font-size: 11.5px;
  color: var(--text-3);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Heart Bridge */
.couple-heart-bridge {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-top: 34px;
}

.couple-heart-bridge.is-bound {
  padding-top: 0;
}

.couple-bound-bridge {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding-top: 26px;
}

.couple-bridge-whisker {
  width: 24px;
  height: 1px;
  border-radius: 1px;
}

.couple-bridge-whisker.is-left {
  background: linear-gradient(90deg, transparent, var(--rose-border));
}

.couple-bridge-whisker.is-right {
  background: linear-gradient(270deg, transparent, var(--rose-border));
}

.couple-heart-medallion {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid var(--rose-border);
  color: var(--rose);
  font-size: 16px;
  box-shadow:
    0 4px 14px -2px rgba(236, 72, 153, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.85);
}

[data-theme='dark'] .couple-heart-medallion {
  background: rgba(255, 255, 255, 0.08);
  box-shadow:
    0 4px 16px -2px rgba(244, 114, 182, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.16);
}

.couple-heart-medallion.is-bound {
  border-color: rgba(255, 255, 255, 0.45);
  background: linear-gradient(155deg, #f472b6 0%, #ec4899 58%, #db2777 100%);
  color: #ffffff;
  box-shadow:
    0 0 18px 2px rgba(236, 72, 153, 0.34),
    0 6px 16px -4px rgba(236, 72, 153, 0.48),
    inset 0 1px 1px rgba(255, 255, 255, 0.55);
}

.couple-days-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--rose-soft);
  border: 1px solid var(--rose-border);
  color: var(--rose-ink);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

/* Onboarding Footer + Dimensional Rose CTA */
.couple-onboarding-foot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 360px;
  text-align: center;
}

.couple-onboarding-desc {
  margin: 0;
  font-size: 13.5px;
  color: var(--text-2);
  line-height: 1.65;
}

.couple-onboarding-hint {
  margin: -4px 0 2px;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}

.couple-primary-cta {
  margin-top: 6px;
  min-width: 210px;
  height: 46px;
  padding: 0 28px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.4);
  background:
    radial-gradient(circle at 28% 20%, rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0) 56%),
    linear-gradient(155deg, #f472b6 0%, #ec4899 54%, #be185d 100%);
  color: #ffffff;
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  box-shadow:
    0 0 22px 2px rgba(236, 72, 153, 0.28),
    0 14px 32px -10px rgba(236, 72, 153, 0.56),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.52),
    inset 0 -3px 6px rgba(131, 24, 67, 0.22);
  transition:
    transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 0.22s ease;
}

.couple-primary-cta:hover {
  transform: translateY(-2px);
  box-shadow:
    0 0 28px 4px rgba(236, 72, 153, 0.36),
    0 18px 36px -10px rgba(236, 72, 153, 0.64),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.6),
    inset 0 -3px 6px rgba(131, 24, 67, 0.2);
}

.couple-primary-cta:active {
  transform: translateY(0);
}

.couple-primary-cta i {
  font-size: 16px;
}

.couple-primary-cta.is-brand {
  margin-top: 0;
  border-color: color-mix(in srgb, var(--brand) 76%, rgba(255, 255, 255, 0.44));
  background:
    radial-gradient(circle at 28% 20%, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0) 56%),
    linear-gradient(
      155deg,
      color-mix(in srgb, var(--brand) 84%, #ffffff) 0%,
      var(--brand) 56%,
      color-mix(in srgb, var(--brand) 84%, #0f172a) 100%
    );
  color: var(--brand-on);
  box-shadow:
    0 0 22px 2px color-mix(in srgb, var(--brand) 28%, transparent),
    0 14px 32px -10px color-mix(in srgb, var(--brand) 56%, rgba(15, 23, 42, 0.18)),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.52),
    inset 0 -3px 6px rgba(15, 23, 42, 0.16);
}

.couple-primary-cta.is-brand:hover {
  box-shadow:
    0 0 28px 4px color-mix(in srgb, var(--brand) 36%, transparent),
    0 18px 36px -10px color-mix(in srgb, var(--brand) 64%, rgba(15, 23, 42, 0.22)),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.6),
    inset 0 -3px 6px rgba(15, 23, 42, 0.14);
}

/* =========================================================
   Bound Summary Capsule & Action Stack
   ========================================================= */
.couple-today-capsule {
  width: 100%;
  max-width: 320px;
  padding: 14px 8px;
  border-radius: 18px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.56);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
  align-items: center;
  box-shadow:
    0 8px 24px -10px rgba(236, 72, 153, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 0.78);
}

[data-theme='dark'] .couple-today-capsule {
  background: rgba(255, 255, 255, 0.06);
  box-shadow:
    0 10px 26px -10px rgba(0, 0, 0, 0.45),
    inset 0 1px 0 rgba(255, 255, 255, 0.14);
}

.couple-today-cell {
  padding: 0 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}

.couple-today-divider {
  width: 1px;
  height: 30px;
  background: var(--border);
}

.couple-today-value {
  font-size: 22px;
  font-weight: 800;
  color: var(--text-1);
  line-height: 1.15;
}

.couple-today-value.is-couple {
  color: var(--rose-ink);
}

.couple-today-label {
  font-size: 11px;
  color: var(--text-3);
  font-weight: 600;
  text-align: center;
}

.couple-actions-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.couple-action-btn {
  height: 36px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: rgba(255, 255, 255, 0.62);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  color: var(--text-1);
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease,
    transform 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 0.18s ease;
}

[data-theme='dark'] .couple-action-btn {
  background: rgba(255, 255, 255, 0.07);
}

.couple-action-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  background: rgba(255, 255, 255, 0.85);
}

[data-theme='dark'] .couple-action-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.12);
}

.couple-action-btn:active:not(:disabled) {
  transform: translateY(0);
}

.couple-action-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.couple-action-btn.is-danger {
  border-color: rgba(239, 68, 68, 0.26);
  color: #dc2626;
}

.couple-action-btn.is-danger:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.42);
}

[data-theme='dark'] .couple-action-btn.is-danger {
  color: #f87171;
  border-color: rgba(248, 113, 113, 0.3);
}

.couple-action-btn i {
  font-size: 14px;
}

/* =========================================================
   Responsive Narrow Screen
   ========================================================= */
@container app (max-width: 599px) {
  .couple-canvas {
    padding: 20px 16px 48px;
    gap: 24px;
  }

  .couple-pairing-stage {
    gap: 6px;
  }

  .couple-orb {
    width: 72px;
    height: 72px;
    font-size: 26px;
  }

  .couple-heart-bridge {
    padding-top: 28px;
  }

  .couple-bound-bridge {
    padding-top: 24px;
  }

  .couple-bridge-whisker {
    width: 14px;
  }
}
</style>
