<script setup lang="ts">
import { computed } from 'vue';
import { useToast } from '@/composables/useToast';

const { toasts, pauseDismiss, resumeDismiss } = useToast();
const activeToast = computed(() => toasts.value[0] || null);

function onPointerEnter(e: PointerEvent): void {
  if (e.pointerType === 'mouse') {
    pauseDismiss();
  }
}

function onPointerLeave(e: PointerEvent): void {
  if (e.pointerType !== 'mouse') return;
  resumeDismiss();
}
</script>

<template>
  <Teleport to="body">
    <div class="toast-viewport" aria-live="polite">
      <Transition name="toast-stack" mode="out-in">
        <div
          v-if="activeToast"
          :key="activeToast.id"
          class="toast-pill"
          :class="`tone-${activeToast.tone}`"
          @pointerenter="onPointerEnter"
          @pointerleave="onPointerLeave"
        >
          <i
            :class="
              activeToast.tone === 'success'
                ? 'ri-checkbox-circle-line'
                : activeToast.tone === 'error'
                  ? 'ri-error-warning-line'
                  : 'ri-information-line'
            "
          ></i>
          <span class="toast-msg">{{ activeToast.message }}</span>
        </div>
      </Transition>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-viewport {
  position: fixed;
  top: calc(64px + var(--safe-top));
  left: 0;
  right: 0;
  z-index: 130;
  display: flex;
  justify-content: center;
  padding: 0 16px;
  pointer-events: none;
}

.toast-pill {
  max-width: min(380px, calc(100vw - 32px));
  padding: 8px 15px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--surface-popover);
  backdrop-filter: blur(24px) saturate(175%);
  -webkit-backdrop-filter: blur(24px) saturate(175%);
  box-shadow: var(--surface-popover-shadow);
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  pointer-events: auto;
  transform-origin: top center;
  transform: translate3d(0, 0, 0);
}

.toast-msg {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.toast-pill.tone-success i {
  color: var(--status-success);
  flex-shrink: 0;
}

.toast-pill.tone-error i {
  color: var(--status-danger);
  flex-shrink: 0;
}

.toast-pill.tone-info i {
  color: var(--brand-ink);
  flex-shrink: 0;
}

.toast-stack-enter-active {
  transition: opacity 0.22s cubic-bezier(0.22, 1, 0.36, 1), transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.toast-stack-leave-active {
  transition: opacity 0.2s ease, transform 0.2s cubic-bezier(0.4, 0, 1, 1);
}

.toast-stack-enter-from {
  opacity: 0;
  transform: translate3d(0, -10px, 0) scale(0.95);
}

.toast-stack-leave-to {
  opacity: 0;
  transform: translate3d(0, -14px, 0) scale(0.93);
}
</style>
