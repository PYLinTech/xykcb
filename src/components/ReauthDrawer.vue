<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import * as endpoints from '@/api/endpoints';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';
import { useToast } from '@/composables/useToast';
import { switchActiveAccount } from '@/stores/accountSession';
import { isLocalAccount, useAuthStore } from '@/stores/auth';
import { extractCaptchaFromError, formatApiError } from '@/utils/errorMessage';

const { t } = useI18n();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();

const password = ref('');
const showPassword = ref(false);
const captchaCode = ref('');
const captchaLoading = ref(false);
const submitting = ref(false);
const errorText = ref('');
const panelRef = ref<HTMLElement | null>(null);
let captchaSeq = 0;
let unmounted = false;

useDialogFocus(() => authStore.reauthPrompt.open, panelRef);
useEscapeClose(() => authStore.reauthPrompt.open, 120, handleCancel);
useModalScrim(
  () => authStore.reauthPrompt.open,
  () => 120
);

watch(
  () => authStore.reauthPrompt.open,
  (open) => {
    if (open) {
      password.value = '';
      showPassword.value = false;
      captchaCode.value = '';
      errorText.value = authStore.reauthPrompt.error || '';
    } else {
      captchaSeq += 1;
      captchaLoading.value = false;
      showPassword.value = false;
    }
  },
  { immediate: true }
);

watch(
  () => authStore.reauthPrompt.error,
  (val) => {
    if (val) errorText.value = val;
  }
);

watch(
  () => authStore.reauthPrompt.captcha?.challengeToken ?? '',
  () => {
    captchaCode.value = '';
  }
);

async function refreshCaptcha(): Promise<void> {
  const schoolId = authStore.reauthPrompt.school;
  if (!schoolId) return;
  const seq = ++captchaSeq;
  captchaLoading.value = true;
  try {
    const ch = await endpoints.getCaptcha(schoolId);
    if (unmounted || seq !== captchaSeq || !authStore.reauthPrompt.open) return;
    authStore.reauthPrompt.captcha = ch;
    captchaCode.value = '';
  } catch (err) {
    if (unmounted || seq !== captchaSeq || !authStore.reauthPrompt.open) return;
    authStore.reauthPrompt.captcha = null;
    errorText.value = formatApiError(err);
  } finally {
    if (!unmounted && seq === captchaSeq) {
      captchaLoading.value = false;
    }
  }
}

async function handleSubmit(): Promise<void> {
  if (submitting.value) return;
  if (authStore.reauthPrompt.requiresPassword && !password.value) {
    errorText.value = t('login.errorPasswordRequired');
    return;
  }
  const needsCaptcha = Boolean(
    authStore.reauthPrompt.requiresCaptcha || authStore.reauthPrompt.captcha
  );
  if (needsCaptcha && (!authStore.reauthPrompt.captcha || !captchaCode.value.trim())) {
    errorText.value = t('login.errorCaptchaRequired');
    if (!authStore.reauthPrompt.captcha && !captchaLoading.value) {
      void refreshCaptcha();
    }
    return;
  }

  submitting.value = true;
  errorText.value = '';
  try {
    const committed = await authStore.submitInteractiveReauth({
      password: authStore.reauthPrompt.requiresPassword ? password.value : undefined,
      captcha: authStore.reauthPrompt.captcha
        ? {
            token: authStore.reauthPrompt.captcha.challengeToken,
            code: captchaCode.value.trim(),
          }
        : undefined,
    });
    if (committed && !unmounted) {
      toast.success(t('login.reauthSuccess'));
    }
  } catch (err) {
    if (unmounted) return;
    errorText.value = formatApiError(err);
    const shouldRefreshCaptcha = Boolean(
      authStore.reauthPrompt.captcha || authStore.reauthPrompt.requiresCaptcha
    );
    if (shouldRefreshCaptcha && !extractCaptchaFromError(err)) {
      void refreshCaptcha();
    }
  } finally {
    submitting.value = false;
  }
}

function handleCancel(): void {
  if (submitting.value) return;
  const expiredAccountId = authStore.reauthPrompt.accountId || authStore.activeAccountId;
  const nextValidAccount = [...authStore.accounts]
    .filter((a) => a.id !== expiredAccountId && (isLocalAccount(a) || Boolean(a.sessionToken)))
    .sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0))[0];

  authStore.cancelInteractiveReauth();
  if (nextValidAccount && switchActiveAccount(nextValidAccount.id)) {
    void router.push('/mine/accounts');
  } else {
    void router.push('/login');
  }
}

onBeforeUnmount(() => {
  unmounted = true;
  captchaSeq += 1;
});
</script>

<template>
  <Teleport to="body">
    <Transition name="custom-modal" appear :duration="{ enter: 220, leave: 180 }">
      <div v-if="authStore.reauthPrompt.open" class="reauth-modal-root">
        <div class="reauth-modal-scrim" @click="handleCancel"></div>
        <div
          ref="panelRef"
          class="reauth-modal-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="t('login.reauthTitle')"
          tabindex="-1"
        >
          <header class="reauth-modal-header">
            <span class="reauth-modal-title">{{ t('login.reauthTitle') }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="handleCancel"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <div class="reauth-modal-body">
            <form class="reauth-form" @submit.prevent="handleSubmit">
              <div v-if="authStore.reauthPrompt.requiresPassword" class="field-block">
                <span class="field-label">{{ t('login.account') }}</span>
                <div class="frosted-input-box is-readonly">
                  <i class="ri-user-3-line field-ico" aria-hidden="true"></i>
                  <input
                    :value="authStore.reauthPrompt.account"
                    type="text"
                    class="bare-input num"
                    readonly
                    tabindex="-1"
                    :aria-label="t('login.account')"
                  />
                </div>
              </div>

              <label v-if="authStore.reauthPrompt.requiresPassword" class="field-block">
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
                v-if="
                  authStore.reauthPrompt.captcha || authStore.reauthPrompt.requiresCaptcha || captchaLoading
                "
                class="field-block"
              >
                <label class="field-label" for="reauth-captcha-input">{{ t('login.captcha') }}</label>
                <div class="captcha-row">
                  <div class="frosted-input-box captcha-input-box">
                    <i class="ri-shield-keyhole-line field-ico" aria-hidden="true"></i>
                    <input
                      id="reauth-captcha-input"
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
                    :title="
                      authStore.reauthPrompt.captcha
                        ? t('login.refreshCaptcha')
                        : t('login.captchaLoadFailed')
                    "
                    :aria-label="
                      authStore.reauthPrompt.captcha
                        ? t('login.refreshCaptcha')
                        : t('login.captchaLoadFailed')
                    "
                    :disabled="submitting || captchaLoading"
                    @click="refreshCaptcha"
                  >
                    <i
                      v-if="captchaLoading"
                      class="ri-loader-4-line spinning captcha-status-ico"
                      aria-hidden="true"
                    ></i>
                    <img
                      v-else-if="authStore.reauthPrompt.captcha"
                      :src="authStore.reauthPrompt.captcha.imageDataUrl"
                      :alt="t('login.captcha')"
                    />
                    <i v-else class="ri-refresh-line captcha-status-ico" aria-hidden="true"></i>
                  </button>
                </div>
              </div>

              <div v-if="errorText" class="form-error">{{ errorText }}</div>

              <div class="reauth-actions">
                <button type="button" class="pill-btn" :disabled="submitting" @click="handleCancel">
                  {{ t('login.switchAccount') }}
                </button>
                <button type="submit" class="pill-btn primary-action-btn" :disabled="submitting">
                  {{ submitting ? t('login.submitting') : t('login.submit') }}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.reauth-modal-root {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(14px + var(--safe-top)) calc(14px + var(--safe-right)) calc(14px + var(--safe-bottom) + var(--ime-height)) calc(14px + var(--safe-left));
}

.reauth-modal-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.reauth-modal-panel {
  position: relative;
  z-index: 1;
  width: min(440px, calc(100vw - 28px));
  max-height: 86dvh;
  display: flex;
  flex-direction: column;
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  overflow: hidden;
  contain: layout style;
  box-shadow: var(--surface-popover-shadow);
  transform: translate3d(0, 0, 0);
}

.reauth-modal-panel:focus {
  outline: none;
}

.reauth-modal-header {
  flex-shrink: 0;
  padding: 12px 14px 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
}

.reauth-modal-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.reauth-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 16px 16px;
}

.reauth-form {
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

.frosted-input-box:hover {
  background: var(--input-bg-hover);
}

.frosted-input-box:focus-within {
  outline: none;
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-soft);
  background: var(--input-bg-focus);
}

.frosted-input-box.is-readonly {
  opacity: 0.82;
}

.frosted-input-box.is-readonly:hover {
  background: var(--input-bg);
}

.frosted-input-box.is-readonly:focus-within {
  border-color: var(--border-strong);
  box-shadow: none;
  background: var(--input-bg);
}

.field-ico {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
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

.form-error {
  padding: 9px 12px;
  border-radius: 8px;
  background: var(--status-danger-soft);
  border: 1px solid var(--status-danger-border);
  color: var(--status-danger);
  font-size: 13px;
}

.reauth-actions {
  margin-top: 2px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.primary-action-btn {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--brand-on);
}

.primary-action-btn:hover:not(:disabled) {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--brand-on);
  filter: brightness(0.95);
}

.primary-action-btn:disabled {
  opacity: 0.6;
  cursor: wait;
}

.custom-modal-enter-active .reauth-modal-panel {
  will-change: transform, opacity;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.custom-modal-leave-active {
  pointer-events: none;
}

.custom-modal-leave-active .reauth-modal-panel {
  will-change: transform, opacity;
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.custom-modal-enter-from .reauth-modal-panel,
.custom-modal-leave-to .reauth-modal-panel {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.95);
}
</style>
