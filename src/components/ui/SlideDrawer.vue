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
    zIndex?: number;
  }>(),
  {
    zIndex: 95,
  }
);

const emit = defineEmits<{
  close: [];
}>();

const { t } = useI18n();
const panelRef = ref<HTMLElement | null>(null);
useDialogFocus(() => props.open, panelRef);
useEscapeClose(() => props.open, props.zIndex, () => emit('close'));
useModalScrim(() => props.open, () => props.zIndex);
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer" :duration="{ enter: 280, leave: 220 }">
      <div v-if="open" class="drawer-root" :style="{ zIndex: props.zIndex }">
        <div class="drawer-scrim" @click="emit('close')"></div>
        <aside
          ref="panelRef"
          class="drawer-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="title"
          tabindex="-1"
        >
          <header class="drawer-header">
            <span class="drawer-title">{{ title }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>
          <div class="drawer-body">
            <slot></slot>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-root {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: flex;
  justify-content: flex-end;
}

.drawer-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.drawer-panel {
  position: relative;
  z-index: 1;
  width: min(400px, 100%);
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border-inline-start: 1px solid var(--border-strong);
  box-shadow: var(--surface-popover-shadow);
  contain: layout style;
  transform: translate3d(0, 0, 0);
}

.drawer-panel:focus {
  outline: none;
}

.drawer-header {
  padding-block: calc(14px + var(--safe-top)) 14px;
  padding-inline: 20px calc(16px + var(--safe-right));
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.drawer-title {
  font-size: 15.5px;
  font-weight: 600;
}

.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding-block: 18px calc(24px + var(--safe-bottom) + var(--ime-height));
  padding-inline: 20px calc(20px + var(--safe-right));
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.drawer-enter-active .drawer-panel {
  will-change: transform;
  transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

.drawer-leave-active {
  pointer-events: none;
}

.drawer-leave-active .drawer-panel {
  will-change: transform;
  transition: transform 0.2s cubic-bezier(0.4, 0, 1, 1);
}

.drawer-enter-from .drawer-panel,
.drawer-leave-to .drawer-panel {
  transform: translate3d(100%, 0, 0);
}

@media (min-width: 600px) {
  [dir="rtl"] .drawer-enter-from .drawer-panel,
  [dir="rtl"] .drawer-leave-to .drawer-panel {
    transform: translate3d(-100%, 0, 0);
  }
}

@media (max-width: 599px) {
  .drawer-root {
    align-items: flex-end;
    justify-content: center;
  }

  .drawer-panel {
    width: 100%;
    height: auto;
    max-height: 86dvh;
    border-inline-start: 0;
    border-top: 1px solid var(--border-strong);
    border-radius: 14px 14px 0 0;
  }

  .drawer-header {
    padding: 14px calc(16px + var(--safe-right)) 14px calc(20px + var(--safe-left));
  }

  .drawer-body {
    padding: 18px calc(20px + var(--safe-right)) calc(24px + var(--safe-bottom) + var(--ime-height)) calc(20px + var(--safe-left));
  }

  .drawer-enter-from .drawer-panel,
  .drawer-leave-to .drawer-panel {
    transform: translate3d(0, 100%, 0);
  }
}
</style>
