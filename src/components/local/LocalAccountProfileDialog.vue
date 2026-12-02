<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import LocalAccountProfileForm from '@/components/local/LocalAccountProfileForm.vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';
import { useToast } from '@/composables/useToast';
import { isLocalAccount, useAuthStore } from '@/stores/auth';

const props = defineProps<{
  open: boolean;
  accountId: string;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();

const panelRef = ref<HTMLElement | null>(null);
const draftName = ref('');
const draftNote = ref('');

const targetAccount = computed(() =>
  authStore.accounts.find((acc) => acc.id === props.accountId && isLocalAccount(acc)) || null
);

const isDialogOpen = computed(() => props.open && Boolean(targetAccount.value));

useDialogFocus(() => isDialogOpen.value, panelRef);
useEscapeClose(() => isDialogOpen.value, 105, () => emit('close'));
useModalScrim(() => isDialogOpen.value, () => 105);

function syncProfileDraft(): void {
  const acc = targetAccount.value;
  if (!acc) return;
  draftName.value = acc.user?.name || '';
  draftNote.value = acc.user?.academy || '';
}

watch(
  () => [props.open, props.accountId] as const,
  ([isOpen]) => {
    if (!isOpen) return;
    syncProfileDraft();
  },
  { immediate: true }
);

watch(targetAccount, (acc) => {
  if (props.open && !acc) {
    emit('close');
  }
});

function handleSaveProfile(): void {
  const acc = targetAccount.value;
  if (!acc) return;
  const trimmedName = draftName.value.trim();
  if (!trimmedName) {
    toast.error(t('login.errorLocalNameRequired'));
    return;
  }
  if (
    authStore.updateLocalAccountProfile(acc.id, {
      name: trimmedName,
      note: draftNote.value.trim(),
    })
  ) {
    toast.success(t('mine.accounts.profileSaved'));
    emit('close');
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="profile-modal" :duration="{ enter: 240, leave: 180 }">
      <div v-if="isDialogOpen" class="profile-modal-root">
        <div class="profile-modal-scrim" @click="emit('close')"></div>
        <div
          ref="panelRef"
          class="profile-modal-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="t('mine.accounts.manageLocalTitle')"
          tabindex="-1"
        >
          <header class="profile-modal-header">
            <span class="profile-modal-title">{{ t('mine.accounts.manageLocalTitle') }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <form class="profile-modal-body" @submit.prevent="handleSaveProfile">
            <LocalAccountProfileForm v-model:name="draftName" v-model:note="draftNote" />

            <button type="submit" class="save-profile-full-btn">
              <i class="ri-check-line" aria-hidden="true"></i>
              <span>{{ t('mine.accounts.saveProfile') }}</span>
            </button>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.profile-modal-root {
  position: fixed;
  inset: 0;
  z-index: 105;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(20px + var(--safe-top)) calc(20px + var(--safe-right)) calc(20px + var(--safe-bottom) + var(--ime-height)) calc(20px + var(--safe-left));
}

.profile-modal-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.profile-modal-panel {
  position: relative;
  z-index: 1;
  width: min(380px, 100%);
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

.profile-modal-panel:focus {
  outline: none;
}

.profile-modal-header {
  padding: 12px 14px 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
}

.profile-modal-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.profile-modal-body {
  padding: 16px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.save-profile-full-btn {
  width: 100%;
  height: 42px;
  border-radius: 999px;
  background: var(--brand);
  color: var(--brand-on);
  font-size: 14px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  box-shadow: 0 8px 20px var(--brand-glow);
  transition: transform 0.14s ease, filter 0.15s ease;
}

.save-profile-full-btn:hover {
  filter: brightness(1.04);
}

.save-profile-full-btn:active {
  transform: scale(0.985);
}

.profile-modal-enter-active,
.profile-modal-leave-active {
  transition: opacity 0.2s var(--ease-out);
}

.profile-modal-enter-active .profile-modal-panel,
.profile-modal-leave-active .profile-modal-panel {
  will-change: transform, opacity;
  transition:
    transform 0.24s var(--ease-out),
    opacity 0.2s var(--ease-out);
}

.profile-modal-enter-from,
.profile-modal-leave-to {
  opacity: 0;
}

.profile-modal-enter-from .profile-modal-panel,
.profile-modal-leave-to .profile-modal-panel {
  opacity: 0;
  transform: translate3d(0, 0, 0) scale(0.94);
}
</style>
