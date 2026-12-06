<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import * as endpoints from '@/api/endpoints';
import type { CaptchaChallenge, TermConfig } from '@/api/types';
import AiImportWizard from '@/components/local/AiImportWizard.vue';
import LocalAccountWizard from '@/components/local/LocalAccountWizard.vue';
import AppLogo from '@/components/ui/AppLogo.vue';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useBackClose, useEscapeClose } from '@/composables/useEscapeClose';
import { useToast } from '@/composables/useToast';
import type { NormalizedAiImportAccount } from '@/domain/aiImportCodec';
import { DEFAULT_SCHOOLS, resolveSchoolName } from '@/domain/schoolDefaults';
import {
  completeLoginSession,
  createImportedLocalAccountSession,
  createLocalAccountSession,
  switchActiveAccount,
} from '@/stores/accountSession';
import { isLocalAccount, useAuthStore, type StoredAccount } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { getAccountAvatarInitial, getAccountDisplayName } from '@/utils/accountDisplay';
import { prefetchAuthPublicKey } from '@/utils/credentialCrypto';
import { extractCaptchaFromError, formatApiError } from '@/utils/errorMessage';
import { centerChildInScrollContainer } from '@/utils/scrollCenter';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const toast = useToast();

const authStore = useAuthStore();
const settingsStore = useSettingsStore();

type LoginViewMode = 'login' | 'local' | 'ai-import';

const isAddMode = computed(() => route.query.mode === 'add');
const viewMode = ref<LoginViewMode>(
  route.query.local === '1' ? 'local' : route.query.ai === '1' ? 'ai-import' : 'login'
);
const localModeDirection = ref<'next' | 'prev'>('next');
const localModeTransitionName = computed(() =>
  localModeDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);
const loginHeadingKey = computed(() =>
  viewMode.value === 'local'
    ? 'local'
    : viewMode.value === 'ai-import'
      ? 'ai-import'
      : isAddMode.value
        ? 'add'
        : 'login'
);

const initialQuerySchool = typeof route.query.school === 'string' ? route.query.school.trim() : '';
const initialQueryAccount =
  typeof route.query.account === 'string' ? route.query.account.trim() : '';

const selectedSchoolId = ref(
  (initialQuerySchool && authStore.schools.some((s) => s.id === initialQuerySchool)
    ? initialQuerySchool
    : '') ||
    authStore.school ||
    authStore.schools[0]?.id ||
    DEFAULT_SCHOOLS[0]?.id ||
    'hnit'
);
const account = ref(initialQueryAccount);
const password = ref('');
const showPassword = ref(false);
const captcha = ref<CaptchaChallenge | null>(null);
const captchaCode = ref('');
const captchaLoading = ref(false);
const captchaFailed = ref(false);
const submitting = ref(false);
let captchaSeq = 0;
let unmounted = false;
let schoolTouched = false;
let accountTouched = false;
const schoolDropdownOpen = ref(false);
const schoolDropdownRef = ref<HTMLElement | null>(null);
const accountDropdownOpen = ref(false);
const accountDropdownRef = ref<HTMLElement | null>(null);

const showSavedDropdown = computed(
  () => !isAddMode.value && authStore.accounts.length > 0
);

const selectedSchool = computed(
  () =>
    authStore.schools.find((s) => s.id === selectedSchoolId.value) || authStore.schools[0]
);

const schoolName = computed(() =>
  resolveSchoolName(selectedSchool.value, settingsStore.language, selectedSchoolId.value)
);

const schoolOptions = computed(() =>
  authStore.schools.map((s) => ({
    value: s.id,
    label: resolveSchoolName(s, settingsStore.language, s.id),
  }))
);

function selectSchool(id: string): void {
  if (submitting.value) return;
  schoolTouched = true;
  const changed = selectedSchoolId.value !== id;
  selectedSchoolId.value = id;
  schoolDropdownOpen.value = false;
  accountDropdownOpen.value = false;
  if (changed) {
    void loadCaptchaForSchool(id);
  }
}

function toggleSchoolDropdown(): void {
  if (submitting.value || schoolOptions.value.length === 0) return;
  accountDropdownOpen.value = false;
  schoolDropdownOpen.value = !schoolDropdownOpen.value;
}

function toggleAccountDropdown(): void {
  if (submitting.value) return;
  schoolDropdownOpen.value = false;
  accountDropdownOpen.value = !accountDropdownOpen.value;
}

watch(schoolDropdownOpen, async (isOpen) => {
  if (!isOpen) return;
  await nextTick();
  if (!schoolDropdownOpen.value) return;
  const menuEl = schoolDropdownRef.value?.querySelector<HTMLElement>('.school-dropdown-menu');
  const activeEl = menuEl?.querySelector<HTMLElement>('.school-dropdown-item.active');
  centerChildInScrollContainer(menuEl, activeEl);
});

watch(accountDropdownOpen, async (isOpen) => {
  if (!isOpen) return;
  await nextTick();
  if (!accountDropdownOpen.value) return;
  const menuEl = accountDropdownRef.value?.querySelector<HTMLElement>('.school-dropdown-menu');
  const activeEl = menuEl?.querySelector<HTMLElement>('.school-dropdown-item.active');
  centerChildInScrollContainer(menuEl, activeEl);
});

function onOutsidePointerDown(e: PointerEvent): void {
  if (e.target instanceof Element && e.target.closest('.custom-scrollbar-layer')) return;
  if (schoolDropdownOpen.value && !schoolDropdownRef.value?.contains(e.target as Node)) {
    schoolDropdownOpen.value = false;
  }
  if (accountDropdownOpen.value && !accountDropdownRef.value?.contains(e.target as Node)) {
    accountDropdownOpen.value = false;
  }
}

useEscapeClose(
  () => schoolDropdownOpen.value || accountDropdownOpen.value,
  60,
  () => {
    schoolDropdownOpen.value = false;
    accountDropdownOpen.value = false;
  }
);

useBackClose(
  () =>
    !submitting.value &&
    viewMode.value !== 'login' &&
    ((route.query.local !== '1' && route.query.ai !== '1') ||
      authStore.isLoggedIn ||
      Boolean(window.history.state?.back)),
  30,
  goBack
);

async function loadCaptchaForSchool(schoolId: string): Promise<void> {
  const seq = ++captchaSeq;
  const target = authStore.schools.find((s) => s.id === schoolId);
  if (!target?.requiresCaptcha) {
    captcha.value = null;
    captchaCode.value = '';
    captchaFailed.value = false;
    captchaLoading.value = false;
    return;
  }
  captchaLoading.value = true;
  captchaFailed.value = false;
  try {
    const challenge = await endpoints.getCaptcha(schoolId);
    if (unmounted || seq !== captchaSeq) return;
    captcha.value = challenge;
    captchaCode.value = '';
  } catch (err) {
    if (unmounted || seq !== captchaSeq) return;
    captcha.value = null;
    captchaFailed.value = true;
    toast.error(formatApiError(err));
  } finally {
    if (!unmounted && seq === captchaSeq) {
      captchaLoading.value = false;
    }
  }
}

async function handleSubmit(): Promise<void> {
  if (submitting.value) return;
  const schoolId = selectedSchoolId.value.trim();
  const acc = account.value.trim();
  const pwd = password.value;

  if (!schoolId) {
    toast.error(t('login.errorSchoolRequired'));
    return;
  }
  if (!acc) {
    toast.error(t('login.errorAccountRequired'));
    return;
  }
  if (!pwd) {
    toast.error(t('login.errorPasswordRequired'));
    return;
  }
  const needsCaptcha = Boolean(selectedSchool.value?.requiresCaptcha || captcha.value);
  if (needsCaptcha && (!captcha.value || !captchaCode.value.trim())) {
    toast.error(t('login.errorCaptchaRequired'));
    if (!captcha.value && !captchaLoading.value) {
      void loadCaptchaForSchool(schoolId);
    }
    return;
  }

  submitting.value = true;
  try {
    await completeLoginSession({
      school: schoolId,
      account: acc,
      password: pwd,
      captcha: captcha.value
        ? {
            token: captcha.value.challengeToken,
            code: captchaCode.value.trim(),
          }
        : undefined,
    });
    if (unmounted) return;

    toast.success(t('login.loginSuccess'));
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/schedule';
    await router.replace(redirect.startsWith('/') ? redirect : '/schedule');
  } catch (err) {
    if (unmounted) return;
    const challenge = extractCaptchaFromError(err);
    if (challenge) {
      captcha.value = challenge;
      captchaCode.value = '';
      captchaFailed.value = false;
    } else if (selectedSchool.value?.requiresCaptcha || captcha.value) {
      void loadCaptchaForSchool(schoolId);
    } else {
      captcha.value = null;
      captchaCode.value = '';
    }
    toast.error(formatApiError(err));
  } finally {
    submitting.value = false;
  }
}

function savedAccountName(acc: StoredAccount): string {
  return getAccountDisplayName(acc);
}

function savedAccountAvatarChar(acc: StoredAccount): string {
  return getAccountAvatarInitial(acc);
}

function openLocalCreate(): void {
  if (submitting.value) return;
  schoolDropdownOpen.value = false;
  accountDropdownOpen.value = false;
  pauseBackdropTemporarily(420);
  localModeDirection.value = 'next';
  viewMode.value = 'local';
}

function openAiImport(): void {
  if (submitting.value) return;
  schoolDropdownOpen.value = false;
  accountDropdownOpen.value = false;
  pauseBackdropTemporarily(420);
  localModeDirection.value = 'next';
  viewMode.value = 'ai-import';
}

function handleLocalComplete(payload: { name: string; note: string; term: TermConfig }): void {
  if (submitting.value) return;
  createLocalAccountSession(payload);
  toast.success(t('login.localCreated'));
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/schedule';
  void router.replace(redirect.startsWith('/') ? redirect : '/schedule');
}

function handleAiImportComplete(payload: NormalizedAiImportAccount): void {
  if (submitting.value) return;
  const res = createImportedLocalAccountSession(payload);
  toast.success(
    t('login.aiImportSuccess', { terms: res.termCount, courses: res.courseCount })
  );
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/schedule';
  void router.replace(redirect.startsWith('/') ? redirect : '/schedule');
}

function savedAccountSub(acc: StoredAccount): string {
  if (isLocalAccount(acc)) {
    const note = acc.user?.academy?.trim();
    return note
      ? `${t('mine.accounts.localAccountLabel')} · ${note}`
      : t('mine.accounts.localAccountLabel');
  }
  const schoolMeta = authStore.schools.find((s) => s.id === acc.school);
  const sName = resolveSchoolName(schoolMeta, settingsStore.language, acc.school);
  return `${sName} · ${acc.account}`;
}

function handleQuickSwitchSaved(acc: StoredAccount): void {
  accountDropdownOpen.value = false;
  if (submitting.value) return;
  if (!isLocalAccount(acc) && !acc.sessionToken) {
    schoolTouched = true;
    accountTouched = true;
    const changedSchool = selectedSchoolId.value !== acc.school;
    selectedSchoolId.value = acc.school;
    account.value = acc.account;
    password.value = '';
    if (changedSchool) {
      void loadCaptchaForSchool(acc.school);
    }
    toast.show(t('login.reloginRequired'), 'info');
    return;
  }
  if (switchActiveAccount(acc.id)) {
    void router.replace('/schedule');
  }
}

function goBack(): void {
  if (submitting.value) return;
  if (
    (viewMode.value === 'local' && route.query.local !== '1') ||
    (viewMode.value === 'ai-import' && route.query.ai !== '1')
  ) {
    pauseBackdropTemporarily(420);
    localModeDirection.value = 'prev';
    viewMode.value = 'login';
    return;
  }
  if (window.history.state?.back) {
    router.back();
  } else {
    void router.replace('/schedule');
  }
}

onMounted(async () => {
  document.addEventListener('pointerdown', onOutsidePointerDown);
  void prefetchAuthPublicKey();
  await authStore.fetchSchools();
  if (unmounted) return;
  const querySchool = typeof route.query.school === 'string' ? route.query.school.trim() : '';
  const queryAccount = typeof route.query.account === 'string' ? route.query.account.trim() : '';
  if (!schoolTouched) {
    if (querySchool && authStore.schools.some((s) => s.id === querySchool)) {
      selectedSchoolId.value = querySchool;
    } else if (
      !authStore.schools.some((s) => s.id === selectedSchoolId.value) &&
      authStore.schools[0]
    ) {
      selectedSchoolId.value = authStore.schools[0].id;
    }
  }
  if (!accountTouched && queryAccount && !account.value) {
    account.value = queryAccount;
  }
  if (!schoolTouched || (!captcha.value && !captchaLoading.value)) {
    void loadCaptchaForSchool(selectedSchoolId.value);
  }
});

onBeforeUnmount(() => {
  unmounted = true;
  captchaSeq += 1;
  document.removeEventListener('pointerdown', onOutsidePointerDown);
});
</script>

<template>
  <div class="login-root login-surface">
    <Transition name="login-nav-fade">
      <div v-if="authStore.isLoggedIn || viewMode !== 'login'" class="login-top-nav">
        <button type="button" class="pill-btn" :disabled="submitting" @click="goBack">
          <i class="ri-arrow-left-s-line"></i>
          <span>{{ t('app.back') }}</span>
        </button>
      </div>
    </Transition>

    <div class="login-layout ui-fade-in">
      <div class="login-stage">
        <!-- Wide left showcase canvas on unified Mica backdrop -->
        <div class="login-showcase">
          <div class="showcase-halo">
            <div class="showcase-logo" aria-hidden="true">
              <AppLogo :width="62" :height="52" />
            </div>
            <div class="showcase-name">{{ t('app.title') }}</div>
          </div>
        </div>

        <!-- Seam-free sign-in form workspace -->
        <div class="login-pane">
          <div class="login-form-shell">
            <div class="login-header-row">
              <div class="login-compact-brand">
                <div class="compact-logo" aria-hidden="true">
                  <AppLogo :width="22" :height="18" />
                </div>
                <span class="compact-name">{{ t('app.title') }}</span>
              </div>
              <span class="login-header-sep" aria-hidden="true"></span>
              <Transition :name="localModeTransitionName" mode="out-in">
                <h1 :key="loginHeadingKey" class="login-heading">
                  {{
                    viewMode === 'local'
                      ? t('login.localTitle')
                      : viewMode === 'ai-import'
                        ? t('login.aiImportTitle')
                        : isAddMode
                          ? t('login.addAccountTitle')
                          : t('login.title')
                  }}
                </h1>
              </Transition>
            </div>

            <Transition :name="localModeTransitionName" mode="out-in">
              <form
                v-if="viewMode === 'login'"
                key="login-form"
                class="login-form"
                @submit.prevent="handleSubmit"
              >
              <div class="field-block">
                <label class="field-label" for="login-school-trigger">{{ t('login.school') }}</label>
                <div ref="schoolDropdownRef" class="school-dropdown">
                  <button
                    id="login-school-trigger"
                    type="button"
                    class="frosted-field school-trigger"
                    :class="{ 'is-open': schoolDropdownOpen }"
                    :disabled="submitting || schoolOptions.length === 0"
                    aria-haspopup="listbox"
                    :aria-expanded="schoolDropdownOpen"
                    @click="toggleSchoolDropdown"
                  >
                    <span class="field-inner-left">
                      <i class="ri-school-line field-ico"></i>
                      <span>{{ schoolName || t('login.selectSchool') }}</span>
                    </span>
                    <i
                      class="ri-arrow-down-s-line field-caret"
                      :class="{ 'is-open': schoolDropdownOpen }"
                    ></i>
                  </button>

                  <Transition name="dropdown">
                    <div
                      v-if="schoolDropdownOpen"
                      class="school-dropdown-menu"
                      role="listbox"
                      :aria-label="t('login.selectSchool')"
                    >
                      <button
                        v-for="opt in schoolOptions"
                        :key="opt.value"
                        type="button"
                        role="option"
                        class="school-dropdown-item"
                        :class="{ active: opt.value === selectedSchoolId }"
                        :aria-selected="opt.value === selectedSchoolId"
                        @click="selectSchool(opt.value)"
                      >
                        <span>{{ opt.label }}</span>
                        <i v-if="opt.value === selectedSchoolId" class="ri-check-line"></i>
                      </button>
                    </div>
                  </Transition>
                </div>
              </div>

              <div class="field-block">
                <label class="field-label" for="login-account-input">{{ t('login.account') }}</label>
                <div ref="accountDropdownRef" class="account-input-dropdown">
                  <div class="frosted-input-box">
                    <i class="ri-user-3-line field-ico" aria-hidden="true"></i>
                    <input
                      id="login-account-input"
                      v-model="account"
                      type="text"
                      class="bare-input"
                      autocomplete="username"
                      :disabled="submitting"
                      :placeholder="t('login.accountPlaceholder')"
                      @input="accountTouched = true"
                    />
                    <button
                      v-if="showSavedDropdown"
                      type="button"
                      class="pwd-eye-btn"
                      :disabled="submitting"
                      aria-haspopup="listbox"
                      :aria-label="t('login.savedAccounts')"
                      :aria-expanded="accountDropdownOpen"
                      @click="toggleAccountDropdown"
                    >
                      <i
                        class="ri-arrow-down-s-line field-caret"
                        :class="{ 'is-open': accountDropdownOpen }"
                        aria-hidden="true"
                      ></i>
                    </button>
                  </div>

                  <Transition name="dropdown">
                    <div
                      v-if="showSavedDropdown && accountDropdownOpen"
                      class="school-dropdown-menu"
                      role="listbox"
                      :aria-label="t('login.savedAccounts')"
                    >
                      <button
                        v-for="acc in authStore.sortedAccounts"
                        :key="acc.id"
                        type="button"
                        role="option"
                        class="school-dropdown-item account-dropdown-item"
                        :class="{ active: acc.id === authStore.activeAccountId }"
                        :aria-selected="acc.id === authStore.activeAccountId"
                        @click="handleQuickSwitchSaved(acc)"
                      >
                        <span class="account-drop-avatar">
                          {{ savedAccountAvatarChar(acc) }}
                        </span>
                        <span class="account-drop-meta">
                          <span class="account-drop-name">{{ savedAccountName(acc) }}</span>
                          <span class="account-drop-sub num">{{ savedAccountSub(acc) }}</span>
                        </span>
                        <i
                          v-if="acc.id === authStore.activeAccountId"
                          class="ri-check-line"
                        ></i>
                      </button>
                    </div>
                  </Transition>
                </div>
              </div>

              <label class="field-block">
                <span class="field-label">{{ t('login.password') }}</span>
                <div class="frosted-input-box">
                  <i class="ri-lock-2-line field-ico" aria-hidden="true"></i>
                  <input
                    v-model="password"
                    :type="showPassword ? 'text' : 'password'"
                    class="bare-input"
                    autocomplete="current-password"
                    :disabled="submitting"
                    :placeholder="t('login.passwordPlaceholder')"
                  />
                  <button
                    type="button"
                    class="pwd-eye-btn"
                    :aria-label="showPassword ? t('login.hidePassword') : t('login.showPassword')"
                    :title="showPassword ? t('login.hidePassword') : t('login.showPassword')"
                    :aria-pressed="showPassword"
                    @click="showPassword = !showPassword"
                  >
                    <i :class="showPassword ? 'ri-eye-line' : 'ri-eye-off-line'" aria-hidden="true"></i>
                  </button>
                </div>
              </label>

              <div
                v-if="captcha || captchaLoading || captchaFailed || selectedSchool?.requiresCaptcha"
                class="field-block"
              >
                <label class="field-label" for="login-captcha-input">{{ t('login.captcha') }}</label>
                <div class="captcha-row">
                  <div class="frosted-input-box captcha-input-box">
                    <i class="ri-shield-keyhole-line field-ico" aria-hidden="true"></i>
                    <input
                      id="login-captcha-input"
                      v-model="captchaCode"
                      type="text"
                      class="bare-input"
                      :disabled="submitting"
                      :placeholder="t('login.captchaPlaceholder')"
                    />
                  </div>
                  <button
                    type="button"
                    class="captcha-img-btn"
                    :title="captchaFailed ? t('login.captchaLoadFailed') : t('login.refreshCaptcha')"
                    :aria-label="captchaFailed ? t('login.captchaLoadFailed') : t('login.refreshCaptcha')"
                    :disabled="submitting || captchaLoading"
                    @click="loadCaptchaForSchool(selectedSchoolId)"
                  >
                    <i
                      v-if="captchaLoading"
                      class="ri-loader-4-line spinning captcha-status-ico"
                      aria-hidden="true"
                    ></i>
                    <img v-else-if="captcha" :src="captcha.imageDataUrl" :alt="t('login.captcha')" />
                    <i v-else class="ri-refresh-line captcha-status-ico" aria-hidden="true"></i>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                class="login-submit-btn"
                :disabled="submitting"
              >
                <i v-if="submitting" class="ri-loader-4-line spinning"></i>
                <span>{{ submitting ? t('login.submitting') : t('login.submit') }}</span>
              </button>

              <div class="local-entry-row">
                <button
                  type="button"
                  class="local-entry-btn"
                  :disabled="submitting"
                  @click="openLocalCreate"
                >
                  <i class="ri-user-add-line" aria-hidden="true"></i>
                  <span>{{ t('login.createLocalEntry') }}</span>
                </button>

                <button
                  type="button"
                  class="local-entry-btn"
                  :disabled="submitting"
                  @click="openAiImport"
                >
                  <i class="ri-sparkling-line" aria-hidden="true"></i>
                  <span>{{ t('login.aiImportEntry') }}</span>
                </button>
              </div>
            </form>

              <LocalAccountWizard
                v-else-if="viewMode === 'local'"
                key="local-wizard"
                :disabled="submitting"
                @complete="handleLocalComplete"
                @cancel="goBack"
              />

              <AiImportWizard
                v-else
                key="ai-import-wizard"
                :disabled="submitting"
                @complete="handleAiImportComplete"
                @cancel="goBack"
              />
            </Transition>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.login-root {
  --emblem-border: rgba(0, 0, 0, 0.08);

  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  display: flex;
}

[data-theme='dark'] .login-root {
  --emblem-border: rgba(255, 255, 255, 0.22);
}

.login-top-nav {
  position: absolute;
  top: calc(16px + var(--safe-top));
  inset-inline-start: calc(24px + var(--safe-left));
  z-index: 5;
}

:where([dir='rtl']) .login-top-nav {
  inset-inline-start: calc(24px + var(--safe-right));
}

.login-nav-fade-enter-active,
.login-nav-fade-leave-active {
  transition: opacity 0.18s ease;
}

.login-nav-fade-enter-from,
.login-nav-fade-leave-to {
  opacity: 0;
}

.login-layout {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  padding:
    calc(64px + var(--safe-top))
    calc(36px + var(--safe-right))
    calc(48px + var(--safe-bottom) + var(--ime-height))
    calc(36px + var(--safe-left));
  scroll-padding-top: calc(64px + var(--safe-top));
  scroll-padding-bottom: calc(32px + var(--safe-bottom) + var(--ime-height));
}

.login-stage {
  width: 100%;
  max-width: 880px;
  margin: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 64px;
}

.login-showcase {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.showcase-halo {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}

.showcase-logo {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  width: 108px;
  height: 108px;
  border-radius: 30px;
  background: #00c29c;
  border: 1px solid var(--emblem-border);
  color: #ffffff;
  display: grid;
  place-items: center;
}

.showcase-logo::after,
.compact-logo::after {
  content: '';
  position: absolute;
  top: -30%;
  bottom: -30%;
  left: 0;
  width: 72%;
  pointer-events: none;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.12) 26%,
    rgba(255, 255, 255, 0.56) 46%,
    rgba(255, 255, 255, 0.62) 52%,
    rgba(255, 255, 255, 0.14) 64%,
    rgba(255, 255, 255, 0.28) 73%,
    rgba(255, 255, 255, 0.06) 84%,
    rgba(255, 255, 255, 0) 100%
  );
  transform: translate3d(-170%, 0, 0) skewX(-26deg);
  will-change: transform, opacity;
  animation: login-emblem-sheen 2.8s cubic-bezier(0.32, 0, 0.16, 1) infinite;
}

@keyframes login-emblem-sheen {
  0% {
    transform: translate3d(-170%, 0, 0) skewX(-26deg);
    opacity: 0.72;
  }
  18% {
    opacity: 1;
  }
  38%,
  100% {
    transform: translate3d(220%, 0, 0) skewX(-26deg);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .showcase-logo::after,
  .compact-logo::after {
    animation: none;
  }
}

.showcase-name {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--text-1);
}

.login-pane {
  width: 380px;
  max-width: 100%;
  flex-shrink: 0;
  background: transparent;
  border: 0;
  padding: 0;
}

.login-form-shell {
  width: 100%;
  max-width: 360px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}

.login-header-row {
  margin-bottom: 24px;
}

.login-compact-brand {
  display: none;
  align-items: center;
  gap: 9px;
}

.compact-logo {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: #00c29c;
  border: 1px solid var(--emblem-border);
  color: #ffffff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.compact-name {
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--text-1);
}

.login-header-sep {
  display: none;
  width: 1px;
  height: 15px;
  background: var(--border-strong);
  flex-shrink: 0;
}

.login-heading {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--text-1);
}

.login-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.field-block {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.field-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
}

.school-dropdown {
  position: relative;
}

.frosted-field,
.frosted-input-box {
  width: 100%;
  height: 44px;
  padding: 0 13px;
  border-radius: 12px;
  border: 1px solid var(--border-strong);
  background: var(--input-bg);
  backdrop-filter: blur(14px) saturate(140%);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  display: flex;
  align-items: center;
  gap: 10px;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease;
}

.frosted-field:hover,
.frosted-input-box:hover {
  background: var(--input-bg-hover);
}

.frosted-field:focus-visible,
.frosted-input-box:focus-within,
.school-trigger.is-open {
  outline: none;
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-soft);
  background: var(--input-bg-focus);
}

.school-trigger {
  justify-content: space-between;
  font-size: 14px;
}

.field-inner-left {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.field-ico {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
}

.field-caret {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.field-caret.is-open {
  transform: rotate(180deg);
}

.school-dropdown-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 30;
  padding: 4px;
  max-height: 220px;
  overflow-y: auto;
  border-radius: 12px;
  border: 1px solid var(--border-strong);
  background: var(--surface-popover);
  backdrop-filter: blur(24px) saturate(175%);
  -webkit-backdrop-filter: blur(24px) saturate(175%);
  box-shadow: var(--surface-popover-shadow);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.school-dropdown-item {
  width: 100%;
  min-height: 36px;
  padding: 6px 10px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13.5px;
  color: var(--text-1);
  transition: background-color 0.12s ease, color 0.12s ease;
}

.school-dropdown-item:hover {
  background: var(--surface-hover);
}

.school-dropdown-item.active {
  background: var(--brand-softer);
  color: var(--brand-ink);
  font-weight: 600;
}

.school-dropdown-item i {
  font-size: 15px;
  color: var(--brand-ink);
  flex-shrink: 0;
}

.dropdown-enter-active {
  transition: opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1), transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
  transform-origin: top center;
}

.dropdown-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
  transform-origin: top center;
}

.dropdown-enter-from,
.dropdown-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.985);
}

.bare-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 14px;
  color: var(--text-1);
}

.bare-input::placeholder {
  color: var(--text-3);
}

.bare-input:-webkit-autofill,
.bare-input:-webkit-autofill:hover,
.bare-input:-webkit-autofill:focus {
  -webkit-text-fill-color: var(--text-1);
  transition: background-color 9999s ease-in-out 0s;
}

.pwd-eye-btn {
  width: 28px;
  height: 28px;
  margin-inline-end: -4px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  color: var(--text-3);
  flex-shrink: 0;
  transition: color 0.14s ease, background-color 0.14s ease;
}

.pwd-eye-btn:hover {
  color: var(--text-1);
  background: var(--surface-hover);
}

.captcha-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.captcha-input-box {
  flex: 1;
  min-width: 0;
}

.captcha-img-btn {
  width: 112px;
  height: 44px;
  padding: 4px 6px;
  border-radius: 12px;
  border: 1px solid var(--border-strong);
  background: #ffffff;
  color: var(--text-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
  overflow: hidden;
  flex-shrink: 0;
}

.captcha-img-btn:disabled {
  opacity: 1;
  cursor: wait;
}

.captcha-status-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  line-height: 1;
  color: #475569;
}

.captcha-img-btn img {
  width: 100%;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  object-position: center;
  display: block;
}

.login-submit-btn {
  margin-top: 4px;
  width: 100%;
  height: 44px;
  border-radius: 999px;
  background: var(--brand);
  color: var(--brand-on);
  font-size: 15px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  box-shadow: 0 8px 22px var(--brand-glow);
  transition: transform 0.14s ease, filter 0.15s ease, box-shadow 0.15s ease;
}

.login-submit-btn:hover:not(:disabled) {
  filter: brightness(1.04);
  box-shadow: 0 10px 26px var(--brand-glow);
}

.login-submit-btn:active:not(:disabled) {
  transform: scale(0.985);
}

.local-entry-row {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px 14px;
}

.local-entry-btn {
  height: 36px;
  padding: 0 8px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
  transition: color 0.15s ease;
}

.local-entry-btn:hover:not(:disabled) {
  color: var(--brand-ink);
}

.account-input-dropdown {
  position: relative;
}

.account-dropdown-item {
  min-height: 46px;
  padding: 6px 10px;
  justify-content: flex-start;
  gap: 10px;
}

.account-drop-avatar {
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
  color: var(--text-2);
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

.account-dropdown-item.active .account-drop-avatar {
  background: var(--brand-soft);
  border-color: var(--brand-border);
  color: var(--brand-ink);
}

.account-drop-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
}

.account-drop-name {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
  line-height: 1.2;
}

.account-dropdown-item.active .account-drop-name {
  color: var(--brand-ink);
  font-weight: 600;
}

.account-drop-sub {
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.2;
}

@container app (max-width: 899px) {
  .login-top-nav {
    top: calc(12px + var(--safe-top));
    inset-inline-start: calc(18px + var(--safe-left));
  }

  :where([dir='rtl']) .login-top-nav {
    inset-inline-start: calc(18px + var(--safe-right));
  }

  .login-layout {
    padding:
      calc(64px + var(--safe-top))
      calc(24px + var(--safe-right))
      calc(36px + var(--safe-bottom) + var(--ime-height))
      calc(24px + var(--safe-left));
  }

  .login-stage {
    justify-content: center;
    max-width: 360px;
  }

  .login-showcase {
    display: none;
  }

  .login-pane {
    width: 100%;
  }

  .login-header-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    row-gap: 6px;
    margin-bottom: 22px;
  }

  .login-compact-brand {
    display: inline-flex;
  }

  .login-header-sep {
    display: block;
  }

  .login-heading {
    font-size: 15px;
    font-weight: 500;
    color: var(--text-2);
  }
}
</style>