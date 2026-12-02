<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    message: string;
    confirmText: string;
    cancelText: string;
    danger?: boolean;
  }>(),
  {
    danger: false,
  }
);

const emit = defineEmits<{
  confirm: [];
  cancel: [];
}>();

const { t } = useI18n();
const panelRef = ref<HTMLElement | null>(null);
useDialogFocus(() => props.open, panelRef);
useEscapeClose(() => props.open, 105, () => emit('cancel'));
useModalScrim(() => props.open, () => 105);
</script>

<template>
  <Teleport to="body">
    <Transition name="confirm" :duration="{ enter: 240, leave: 180 }">
      <div v-if="open" class="confirm-root">
        <div class="confirm-scrim" @click="emit('cancel')"></div>
        <div
          ref="panelRef"
          class="confirm-panel"
          role="alertdialog"
          aria-modal="true"
          :aria-label="title"
          tabindex="-1"
        >
          <header class="confirm-header">
            <span class="confirm-title">{{ title }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('cancel')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>
          <div class="confirm-body">
            <p class="confirm-message">{{ message }}</p>
          </div>
          <footer class="confirm-footer">
            <button type="button" class="pill-btn" @click="emit('cancel')">
              <span>{{ cancelText }}</span>
            </button>
            <button
              type="button"
              class="pill-btn"
              :class="{ danger }"
              @click="emit('confirm')"
            >
              <span>{{ confirmText }}</span>
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.confirm-root {
  position: fixed;
  inset: 0;
  z-index: 105;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.confirm-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.confirm-panel {
  position: relative;
  z-index: 1;
  width: min(360px, 100%);
  display: flex;
  flex-direction: column;
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  overflow: hidden;
  contain: layout style;
  box-shadow: var(--surface-popover-shadow);
  transform: translate3d(0, 0, 0);
}

.confirm-panel:focus {
  outline: none;
}

.confirm-header {
  padding: 12px 14px 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
}

.confirm-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.confirm-body {
  padding: 16px 18px 14px;
}

.confirm-message {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--text-2);
}

.confirm-footer {
  padding: 0 18px 16px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.confirm-enter-active .confirm-panel {
  will-change: transform, opacity;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.confirm-leave-active {
  pointer-events: none;
}

.confirm-leave-active .confirm-panel {
  will-change: transform, opacity;
  transition: transform 0.16s cubic-bezier(0.4, 0, 1, 1), opacity 0.16s ease;
}

.confirm-enter-from .confirm-panel,
.confirm-leave-to .confirm-panel {
  transform: translate3d(0, 0, 0) scale(0.96);
  opacity: 0;
}
</style>
