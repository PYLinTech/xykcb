<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { TermConfig } from '@/api/types';
import LocalAccountProfileForm from '@/components/local/LocalAccountProfileForm.vue';
import LocalTermBasicForm from '@/components/local/LocalTermBasicForm.vue';
import LocalTimeSlotsForm from '@/components/local/LocalTimeSlotsForm.vue';
import { useBackClose } from '@/composables/useEscapeClose';
import { useToast } from '@/composables/useToast';
import {
  createDefaultLocalTerm,
  isValidTimeHHMM,
  parseLocalDate,
} from '@/domain/localTermPresets';

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
  }>(),
  {
    disabled: false,
  }
);

const emit = defineEmits<{
  complete: [payload: { name: string; note: string; term: TermConfig }];
  cancel: [];
}>();

const { t } = useI18n();
const toast = useToast();

const step = ref<1 | 2 | 3>(1);
const stepDirection = ref<'next' | 'prev'>('next');
const stepTransitionName = computed(() =>
  stepDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);
const name = ref('');
const note = ref('');
const termDraft = ref<TermConfig>(createDefaultLocalTerm());

const steps = computed(() => [
  { num: 1 as const, label: t('login.stepProfile') },
  { num: 2 as const, label: t('login.stepTerm') },
  { num: 3 as const, label: t('login.stepSlots') },
]);

function validateStep1(): boolean {
  if (!name.value.trim()) {
    toast.error(t('login.errorLocalNameRequired'));
    return false;
  }
  return true;
}

function validateStep2(): boolean {
  if (!(termDraft.value.name || '').trim() || !parseLocalDate(termDraft.value.startDate)) {
    toast.error(t('login.errorTermInvalid'));
    return false;
  }
  return true;
}

function validateStep3(): boolean {
  const slots = termDraft.value.timeSlots;
  const hasInvalid =
    slots.length === 0 ||
    slots.some((s) => !isValidTimeHHMM(s.start) || !isValidTimeHHMM(s.end) || s.end <= s.start);
  if (hasInvalid) {
    toast.error(t('schedule.localTerms.invalidSlotTimes'));
    return false;
  }
  return true;
}

function jumpToStep(target: 1 | 2 | 3): void {
  if (props.disabled) return;
  if (target < step.value) {
    stepDirection.value = 'prev';
    step.value = target;
  }
}

function handleNext(): void {
  if (props.disabled) return;
  if (step.value === 1) {
    if (!validateStep1()) return;
    stepDirection.value = 'next';
    step.value = 2;
    return;
  }
  if (step.value === 2) {
    if (!validateStep2()) return;
    stepDirection.value = 'next';
    step.value = 3;
  }
}

function handlePrev(): void {
  if (props.disabled) return;
  if (step.value === 3) {
    stepDirection.value = 'prev';
    step.value = 2;
  } else if (step.value === 2) {
    stepDirection.value = 'prev';
    step.value = 1;
  }
}

useBackClose(() => !props.disabled && step.value > 1, 40, handlePrev);

function handleSubmit(): void {
  if (props.disabled) return;
  if (!validateStep1() || !validateStep2() || !validateStep3()) return;
  emit('complete', {
    name: name.value.trim(),
    note: note.value.trim(),
    term: termDraft.value,
  });
}
</script>

<template>
  <form class="local-wizard" @submit.prevent="handleSubmit">
    <div class="wizard-stepper" role="tablist" :aria-label="t('login.localAccountTitle')">
      <button
        v-for="item in steps"
        :key="item.num"
        type="button"
        role="tab"
        :aria-selected="step === item.num"
        class="wizard-step-pill"
        :class="{
          active: step === item.num,
          done: step > item.num,
        }"
        :disabled="disabled || item.num > step"
        @click="jumpToStep(item.num)"
      >
        <span class="step-badge num">
          <i v-if="step > item.num" class="ri-check-line" aria-hidden="true"></i>
          <template v-else>{{ item.num }}</template>
        </span>
        <span class="step-label">{{ item.label }}</span>
      </button>
    </div>

    <Transition :name="stepTransitionName" mode="out-in">
      <LocalAccountProfileForm
        v-if="step === 1"
        key="step-1"
        v-model:name="name"
        v-model:note="note"
        :disabled="disabled"
      />

      <LocalTermBasicForm
        v-else-if="step === 2"
        key="step-2"
        v-model="termDraft"
        :disabled="disabled"
      />

      <LocalTimeSlotsForm
        v-else
        key="step-3"
        v-model="termDraft"
        :disabled="disabled"
        max-height="256px"
      />
    </Transition>

    <div class="wizard-footer">
      <button
        v-if="step === 1"
        type="button"
        class="wizard-secondary-btn"
        :disabled="disabled"
        @click="emit('cancel')"
      >
        {{ t('login.backToLogin') }}
      </button>
      <button
        v-else
        type="button"
        class="wizard-secondary-btn"
        :disabled="disabled"
        @click="handlePrev"
      >
        {{ t('login.prevStep') }}
      </button>

      <button
        v-if="step < 3"
        type="button"
        class="wizard-primary-btn"
        :disabled="disabled"
        @click="handleNext"
      >
        <span>{{ t('login.nextStep') }}</span>
        <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
      </button>

      <button
        v-else
        type="submit"
        class="wizard-primary-btn"
        :disabled="disabled"
      >
        <i class="ri-check-line" aria-hidden="true"></i>
        <span>{{ t('login.localSubmit') }}</span>
      </button>
    </div>
  </form>
</template>

<style scoped>
.local-wizard {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.wizard-stepper {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.wizard-step-pill {
  height: 32px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  color: var(--text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
  min-width: 0;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.wizard-step-pill.done {
  color: var(--brand-ink);
  border-color: var(--brand-border);
  background: var(--brand-soft);
  cursor: pointer;
}

.wizard-step-pill.active {
  color: var(--brand-ink);
  border-color: var(--brand);
  background: var(--brand-soft);
}

.wizard-step-pill:disabled:not(.active):not(.done) {
  cursor: default;
}

.step-badge {
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: var(--surface-hover);
  display: grid;
  place-items: center;
  font-size: 10.5px;
  flex-shrink: 0;
}

.wizard-step-pill.active .step-badge,
.wizard-step-pill.done .step-badge {
  background: var(--brand);
  color: var(--brand-on);
}

.step-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wizard-footer {
  margin-top: 4px;
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
}

.wizard-secondary-btn,
.wizard-primary-btn {
  height: 44px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: transform 0.14s ease, filter 0.15s ease, background-color 0.15s ease;
}

.wizard-secondary-btn {
  border: 1px solid var(--border-strong);
  background: var(--input-bg);
  color: var(--text-1);
}

.wizard-secondary-btn:hover:not(:disabled) {
  background: var(--surface-hover);
}

.wizard-primary-btn {
  background: var(--brand);
  color: var(--brand-on);
  box-shadow: 0 8px 22px var(--brand-glow);
}

.wizard-primary-btn:hover:not(:disabled) {
  filter: brightness(1.04);
}

.wizard-secondary-btn:active:not(:disabled),
.wizard-primary-btn:active:not(:disabled) {
  transform: scale(0.985);
}
</style>
