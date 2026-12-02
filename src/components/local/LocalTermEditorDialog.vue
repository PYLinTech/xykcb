<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { TermConfig } from '@/api/types';
import LiquidGlassSwitch from '@/components/liquid-glass/LiquidGlassSwitch.vue';
import LocalTermBasicForm from '@/components/local/LocalTermBasicForm.vue';
import LocalTimeSlotsForm from '@/components/local/LocalTimeSlotsForm.vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';
import { useToast } from '@/composables/useToast';
import { cloneTimeSlots, isValidTimeHHMM, parseLocalDate } from '@/domain/localTermPresets';
import { useSettingsStore } from '@/stores/settings';

const props = withDefaults(
  defineProps<{
    open: boolean;
    mode: 'create' | 'edit';
    initialTerm: TermConfig | null;
    showSetAsCurrent?: boolean;
    initialSetAsCurrent?: boolean;
  }>(),
  {
    showSetAsCurrent: false,
    initialSetAsCurrent: false,
  }
);

const emit = defineEmits<{
  close: [];
  save: [payload: { term: TermConfig; setAsCurrent: boolean }];
}>();

const { t } = useI18n();
const toast = useToast();
const settingsStore = useSettingsStore();

const panelRef = ref<HTMLElement | null>(null);
const draftTerm = ref<TermConfig | null>(null);
const editorStep = ref<1 | 2>(1);
const setDraftAsCurrent = ref(false);

const isDialogOpen = computed(() => props.open && Boolean(draftTerm.value));

useDialogFocus(() => isDialogOpen.value, panelRef);
useEscapeClose(() => isDialogOpen.value, 105, () => emit('close'));
useModalScrim(() => isDialogOpen.value, () => 105);

watch(
  () => [props.open, props.initialTerm] as const,
  ([isOpen, initial]) => {
    if (!isOpen || !initial) {
      draftTerm.value = null;
      return;
    }
    draftTerm.value = {
      ...initial,
      timeSlots: cloneTimeSlots(initial.timeSlots),
      mergeableSections: [...(initial.mergeableSections || [])],
    };
    editorStep.value = 1;
    setDraftAsCurrent.value = Boolean(props.initialSetAsCurrent);
  },
  { immediate: true }
);

function validateBasicStep(): boolean {
  if (!draftTerm.value) return false;
  if (!(draftTerm.value.name || '').trim() || !parseLocalDate(draftTerm.value.startDate)) {
    toast.error(t('login.errorTermInvalid'));
    return false;
  }
  return true;
}

function goEditorStep(nextStep: 1 | 2): void {
  if (nextStep === 2 && editorStep.value === 1 && !validateBasicStep()) {
    return;
  }
  editorStep.value = nextStep;
}

function handleSave(): void {
  if (!draftTerm.value || !validateBasicStep()) return;
  const term = draftTerm.value;
  const hasInvalidSlot =
    term.timeSlots.length === 0 ||
    term.timeSlots.some(
      (s) => !isValidTimeHHMM(s.start) || !isValidTimeHHMM(s.end) || s.end <= s.start
    );
  if (hasInvalidSlot) {
    toast.error(t('schedule.localTerms.invalidSlotTimes'));
    return;
  }
  emit('save', {
    term: {
      ...term,
      timeSlots: cloneTimeSlots(term.timeSlots),
      mergeableSections: [...(term.mergeableSections || [])],
    },
    setAsCurrent: setDraftAsCurrent.value,
  });
}
</script>

<template>
  <Teleport to="body">
    <Transition name="custom-modal" :duration="{ enter: 220, leave: 180 }">
      <div v-if="isDialogOpen && draftTerm" class="local-term-editor-root">
        <div class="local-term-editor-scrim" @click="emit('close')"></div>
        <div
          ref="panelRef"
          class="local-term-editor-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="
            mode === 'create'
              ? t('schedule.localTerms.addTerm')
              : t('schedule.localTerms.editTerm')
          "
          tabindex="-1"
        >
          <header class="local-term-editor-header">
            <span class="local-term-editor-title">
              {{
                mode === 'create'
                  ? t('schedule.localTerms.addTerm')
                  : t('schedule.localTerms.editTerm')
              }}
            </span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <div class="local-term-editor-body">
            <div class="term-step-pills">
              <button
                type="button"
                class="term-step-pill"
                :class="{ active: editorStep === 1 }"
                @click="goEditorStep(1)"
              >
                1 · {{ t('schedule.localTerms.termStepBasic') }}
              </button>
              <button
                type="button"
                class="term-step-pill"
                :class="{ active: editorStep === 2 }"
                @click="goEditorStep(2)"
              >
                2 · {{ t('schedule.localTerms.termStepSlots') }}
              </button>
            </div>

            <Transition :name="editorStep === 2 ? 'tab-switch-next' : 'tab-switch-prev'" mode="out-in">
              <div v-if="editorStep === 1" key="step-1" class="term-step-panel">
                <LocalTermBasicForm v-model="draftTerm" />
              </div>

              <div v-else key="step-2" class="term-step-panel">
                <LocalTimeSlotsForm v-model="draftTerm" max-height="240px" />
                <div v-if="showSetAsCurrent" class="set-cur-row">
                  <span class="set-cur-label">{{ t('schedule.localTerms.setAsCurrent') }}</span>
                  <LiquidGlassSwitch
                    v-model="setDraftAsCurrent"
                    :active-color-hex="settingsStore.brandHex"
                    :aria-label="t('schedule.localTerms.setAsCurrent')"
                  />
                </div>
              </div>
            </Transition>

            <div class="term-editor-actions">
              <button type="button" class="pill-btn" @click="emit('close')">
                {{ t('app.cancel') }}
              </button>
              <div class="term-editor-actions-right">
                <button
                  v-if="editorStep === 2"
                  type="button"
                  class="pill-btn"
                  @click="goEditorStep(1)"
                >
                  {{ t('login.prevStep') }}
                </button>
                <button
                  v-if="editorStep === 1"
                  type="button"
                  class="pill-btn primary-action-btn"
                  @click="goEditorStep(2)"
                >
                  {{ t('login.nextStep') }}
                </button>
                <button
                  v-else
                  type="button"
                  class="pill-btn primary-action-btn"
                  @click="handleSave"
                >
                  {{ t('schedule.localTerms.saveTerm') }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.local-term-editor-root {
  position: fixed;
  inset: 0;
  z-index: 105;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(14px + var(--safe-top)) calc(14px + var(--safe-right)) calc(14px + var(--safe-bottom) + var(--ime-height)) calc(14px + var(--safe-left));
}

.local-term-editor-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.local-term-editor-panel {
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

.local-term-editor-panel:focus {
  outline: none;
}

.local-term-editor-header {
  flex-shrink: 0;
  padding: 12px 14px 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border);
}

.local-term-editor-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.local-term-editor-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.term-step-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.term-step-pills {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.term-step-pill {
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.term-step-pill.active {
  background: var(--brand-soft);
  border-color: var(--brand-border);
  color: var(--brand-ink);
}

.set-cur-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--input-bg);
  border: 1px solid var(--border);
}

.set-cur-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
}

.term-editor-actions {
  margin-top: 2px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.term-editor-actions-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.primary-action-btn {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--brand-on);
}

.custom-modal-enter-active .local-term-editor-panel {
  will-change: transform, opacity;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.custom-modal-leave-active {
  pointer-events: none;
}

.custom-modal-leave-active .local-term-editor-panel {
  will-change: transform, opacity;
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.custom-modal-enter-from .local-term-editor-panel,
.custom-modal-leave-to .local-term-editor-panel {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.95);
}
</style>
