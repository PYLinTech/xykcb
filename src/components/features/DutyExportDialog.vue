<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import LiquidGlassSwitch from '@/components/liquid-glass/LiquidGlassSwitch.vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';
import { useSettingsStore } from '@/stores/settings';
import type { DutyExportContentMode } from '@/utils/exportDuty';

const MODE_ORDER: readonly DutyExportContentMode[] = ['roster', 'freeTime'];

const props = defineProps<{
  open: boolean;
  weekCount: number;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [payload: { modes: DutyExportContentMode[]; splitByWeek: boolean }];
}>();

const { t } = useI18n();
const settingsStore = useSettingsStore();

const panelRef = ref<HTMLElement | null>(null);
const selectedModes = ref<DutyExportContentMode[]>(['roster']);
const splitByWeek = ref(false);

useDialogFocus(() => props.open, panelRef);
useEscapeClose(() => props.open, 105, () => emit('close'));
useModalScrim(() => props.open, () => 105);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      selectedModes.value = ['roster'];
      splitByWeek.value = false;
    }
  }
);

const options = computed(() => [
  {
    value: 'roster' as const,
    icon: 'ri-calendar-check-line',
    title: t('mine.duty.exportOptionRoster'),
  },
  {
    value: 'freeTime' as const,
    icon: 'ri-time-line',
    title: t('mine.duty.exportOptionFreeTime'),
  },
]);

function toggleMode(mode: DutyExportContentMode): void {
  const exists = selectedModes.value.includes(mode);
  if (exists) {
    if (selectedModes.value.length <= 1) return;
    selectedModes.value = selectedModes.value.filter((item) => item !== mode);
  } else {
    const next = new Set([...selectedModes.value, mode]);
    selectedModes.value = MODE_ORDER.filter((item) => next.has(item));
  }
}

const exportFileCount = computed(
  () => selectedModes.value.length * (props.weekCount > 1 && splitByWeek.value ? props.weekCount : 1)
);

function handleConfirm(): void {
  if (selectedModes.value.length === 0) return;
  emit('confirm', {
    modes: [...selectedModes.value],
    splitByWeek: props.weekCount > 1 && splitByWeek.value,
  });
}
</script>

<template>
  <Teleport to="body">
    <Transition name="custom-modal" :duration="{ enter: 220, leave: 180 }">
      <div v-if="open" class="duty-export-root">
        <div class="duty-export-scrim" @click="emit('close')"></div>
        <div
          ref="panelRef"
          class="duty-export-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="t('mine.duty.exportDialogTitle')"
          tabindex="-1"
        >
          <header class="duty-export-header">
            <span class="duty-export-title">{{ t('mine.duty.exportDialogTitle') }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <div class="duty-export-body">
            <div
              class="duty-export-options"
              role="group"
              :aria-label="t('mine.duty.exportDialogTitle')"
            >
              <button
                v-for="opt in options"
                :key="opt.value"
                type="button"
                role="checkbox"
                class="duty-export-card"
                :class="{ active: selectedModes.includes(opt.value) }"
                :aria-checked="selectedModes.includes(opt.value)"
                @click="toggleMode(opt.value)"
              >
                <span class="duty-export-card-ico" aria-hidden="true">
                  <i :class="opt.icon"></i>
                </span>
                <span class="duty-export-card-title">{{ opt.title }}</span>
                <i
                  :class="
                    selectedModes.includes(opt.value)
                      ? 'ri-checkbox-circle-fill'
                      : 'ri-checkbox-blank-circle-line'
                  "
                  class="duty-export-card-check"
                  aria-hidden="true"
                ></i>
              </button>
            </div>

            <div v-if="weekCount > 1" class="duty-export-split-row">
              <span class="duty-export-split-title">{{ t('mine.duty.exportSplitByWeek') }}</span>
              <LiquidGlassSwitch
                v-model="splitByWeek"
                :active-color-hex="settingsStore.brandHex"
                :aria-label="t('mine.duty.exportSplitByWeek')"
              />
            </div>

            <button type="button" class="duty-export-confirm-btn" @click="handleConfirm">
              <i class="ri-file-excel-2-line" aria-hidden="true"></i>
              <span>{{ t('mine.duty.exportConfirmBtn', { count: exportFileCount }, exportFileCount) }}</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.duty-export-root {
  position: fixed;
  inset: 0;
  z-index: 105;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.duty-export-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.duty-export-panel {
  position: relative;
  z-index: 1;
  width: min(380px, calc(100vw - 32px));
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

.duty-export-panel:focus {
  outline: none;
}

.duty-export-header {
  padding: 12px 14px 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
}

.duty-export-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.duty-export-body {
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.duty-export-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.duty-export-card {
  width: 100%;
  padding: 11px 12px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: start;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.duty-export-card:hover {
  background: var(--input-bg-hover);
}

.duty-export-card.active {
  background: var(--brand-soft);
  border-color: var(--brand);
}

.duty-export-card-ico {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--surface-hover);
  color: var(--text-2);
  display: grid;
  place-items: center;
  font-size: 17px;
  flex-shrink: 0;
  transition: background-color 0.16s ease, color 0.16s ease;
}

.duty-export-card.active .duty-export-card-ico {
  background: color-mix(in srgb, var(--brand) 18%, transparent);
  color: var(--brand-ink);
}

.duty-export-card-title {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
}

.duty-export-card-check {
  font-size: 18px;
  color: var(--text-3);
  flex-shrink: 0;
}

.duty-export-card.active .duty-export-card-check {
  color: var(--brand-ink);
}

.duty-export-split-row {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--input-bg);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.duty-export-split-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
}

.duty-export-confirm-btn {
  margin-top: 2px;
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

.duty-export-confirm-btn:hover {
  filter: brightness(1.04);
}

.duty-export-confirm-btn:active {
  transform: scale(0.985);
}

.custom-modal-enter-active .duty-export-panel {
  will-change: transform, opacity;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.custom-modal-leave-active {
  pointer-events: none;
}

.custom-modal-leave-active .duty-export-panel {
  will-change: transform, opacity;
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.custom-modal-enter-from .duty-export-panel,
.custom-modal-leave-to .duty-export-panel {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.95);
}
</style>
