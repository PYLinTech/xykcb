<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import LocalTermsManager from '@/components/local/LocalTermsManager.vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { t } = useI18n();
const panelRef = ref<HTMLElement | null>(null);

useDialogFocus(() => props.open, panelRef);
useEscapeClose(() => props.open, 95, () => emit('close'));
useModalScrim(() => props.open, () => 95);
</script>

<template>
  <Teleport to="body">
    <Transition name="custom-modal" :duration="{ enter: 220, leave: 180 }">
      <div v-if="open" class="local-terms-modal-root">
        <div class="local-terms-modal-scrim" @click="emit('close')"></div>
        <div
          ref="panelRef"
          class="local-terms-modal-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="t('schedule.localTerms.drawerTitle')"
          tabindex="-1"
        >
          <header class="local-terms-modal-header">
            <span class="local-terms-modal-title">{{ t('schedule.localTerms.drawerTitle') }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <div class="local-terms-modal-body">
            <LocalTermsManager />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.local-terms-modal-root {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
}

.local-terms-modal-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.local-terms-modal-panel {
  position: relative;
  z-index: 1;
  width: min(460px, calc(100vw - 28px));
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

.local-terms-modal-panel:focus {
  outline: none;
}

.local-terms-modal-header {
  flex-shrink: 0;
  padding: 12px 14px 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
}

.local-terms-modal-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.local-terms-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 16px;
}

.custom-modal-enter-active .local-terms-modal-panel {
  will-change: transform, opacity;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.custom-modal-leave-active {
  pointer-events: none;
}

.custom-modal-leave-active .local-terms-modal-panel {
  will-change: transform, opacity;
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.custom-modal-enter-from .local-terms-modal-panel,
.custom-modal-leave-to .local-terms-modal-panel {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.95);
}
</style>
