<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { TermConfig } from '@/api/types';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import {
  alignDateToWeekStart,
  cloneTimeSlots,
  formatLocalDate,
  parseLocalDate,
} from '@/domain/localTermPresets';
import { getTermWeekInfo } from '@/domain/scheduleEngine';

const props = withDefaults(
  defineProps<{
    modelValue: TermConfig;
    disabled?: boolean;
  }>(),
  {
    disabled: false,
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: TermConfig];
}>();

const { t } = useI18n();
const todayStr = formatLocalDate(new Date());
const CalendarPopover = defineAsyncComponent(
  () => import('@/components/ui/CalendarPopover.vue')
);
const dateTriggerRef = ref<HTMLElement | null>(null);
const datePopoverOpen = ref(false);
const calendarMounted = ref(false);
watch(datePopoverOpen, (open) => {
  if (open) calendarMounted.value = true;
});

const weekPreview = computed(() => {
  const startDate = props.modelValue.startDate;
  if (!startDate) return '';
  const info = getTermWeekInfo(props.modelValue, todayStr);
  if (!info) return '';
  const maxWeeks = Math.max(1, props.modelValue.totalWeeks || 20);
  if (info.week < 1) return t('schedule.localTerms.weekPreviewBefore');
  if (info.week > maxWeeks) return t('schedule.localTerms.weekPreviewAfter');
  return t('schedule.localTerms.weekPreviewCurrent', { week: info.week });
});

function updateTerm(patch: Partial<TermConfig>): void {
  emit('update:modelValue', {
    ...props.modelValue,
    ...patch,
    timeSlots: cloneTimeSlots(props.modelValue.timeSlots),
    mergeableSections: [...(props.modelValue.mergeableSections || [])],
  });
}

function handleNameInput(event: Event): void {
  updateTerm({ name: (event.target as HTMLInputElement).value });
}

function toggleDatePopover(): void {
  if (props.disabled) return;
  datePopoverOpen.value = !datePopoverOpen.value;
}

const weekStartDay = computed<1 | 7>(() => (props.modelValue.weekStartDay === 7 ? 7 : 1));
const weekStartOptions = computed(() => [
  { value: '1', label: t('schedule.localTerms.weekStartMonday') },
  { value: '7', label: t('schedule.localTerms.weekStartSunday') },
]);
const weekStartModel = computed<string>({
  get: () => String(weekStartDay.value),
  set: (val) => {
    if (props.disabled) return;
    const nextDay: 1 | 7 = val === '7' ? 7 : 1;
    if (nextDay === weekStartDay.value) return;
    const curDate = parseLocalDate(props.modelValue.startDate);
    let nextStartDate = props.modelValue.startDate;
    if (curDate) {
      if (nextDay === 1 && curDate.getDay() === 0) {
        nextStartDate = formatLocalDate(
          new Date(curDate.getFullYear(), curDate.getMonth(), curDate.getDate() + 1)
        );
      } else {
        nextStartDate = alignDateToWeekStart(props.modelValue.startDate || todayStr, nextDay);
      }
    }
    updateTerm({
      weekStartDay: nextDay === 7 ? 7 : undefined,
      startDate: nextStartDate,
    });
  },
});

function handleDateSelect(dateStr: string): void {
  updateTerm({ startDate: alignDateToWeekStart(dateStr, weekStartDay.value) });
  datePopoverOpen.value = false;
}

function stepTotalWeeks(delta: number): void {
  if (props.disabled) return;
  const cur = Number(props.modelValue.totalWeeks || 20);
  const next = Math.max(1, cur + delta);
  updateTerm({ totalWeeks: next });
}

function handleTotalWeeksInput(event: Event): void {
  const raw = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(raw)) return;
  const next = Math.max(1, Math.round(raw));
  updateTerm({ totalWeeks: next });
}
</script>

<template>
  <div class="local-term-basic-form">
    <label class="field-block">
      <span class="field-label">{{ t('schedule.localTerms.termNameLabel') }}</span>
      <div class="frosted-input-box">
        <i class="ri-bookmark-3-line field-ico" aria-hidden="true"></i>
        <input
          type="text"
          class="bare-input"
          :value="modelValue.name || ''"
          :disabled="disabled"
          :placeholder="t('schedule.localTerms.termNamePlaceholder')"
          @input="handleNameInput"
        />
      </div>
    </label>

    <div class="week-start-row" :class="{ 'is-disabled': disabled }">
      <span class="field-label">{{ t('schedule.localTerms.weekStartLabel') }}</span>
      <SegmentedControl
        v-model="weekStartModel"
        :options="weekStartOptions"
        :aria-label="t('schedule.localTerms.weekStartLabel')"
      />
    </div>

    <div class="editor-two-col">
      <div class="field-block">
        <span class="field-label">
          {{
            weekStartDay === 7
              ? t('schedule.localTerms.startDateSundayLabel')
              : t('schedule.localTerms.startDateLabel')
          }}
        </span>
        <button
          ref="dateTriggerRef"
          type="button"
          class="frosted-input-box date-trigger-btn"
          :class="{ 'is-open': datePopoverOpen }"
          :disabled="disabled"
          aria-haspopup="dialog"
          :aria-expanded="datePopoverOpen"
          @click="toggleDatePopover"
        >
          <i class="ri-calendar-line field-ico" aria-hidden="true"></i>
          <span class="date-trigger-text num">
            {{ modelValue.startDate || t('schedule.selectDate') }}
          </span>
          <i
            class="ri-arrow-down-s-line date-caret"
            :class="{ 'is-open': datePopoverOpen }"
            aria-hidden="true"
          ></i>
        </button>

        <CalendarPopover
          v-if="datePopoverOpen || calendarMounted"
          :open="datePopoverOpen"
          :anchor-el="dateTriggerRef"
          :model-value="modelValue.startDate || todayStr"
          :week-start-day="weekStartDay"
          :aria-label="
            weekStartDay === 7
              ? t('schedule.localTerms.startDateSundayLabel')
              : t('schedule.localTerms.startDateLabel')
          "
          :z-index="120"
          @update:model-value="handleDateSelect"
          @close="datePopoverOpen = false"
        />
      </div>

      <div class="field-block">
        <span class="field-label">{{ t('schedule.localTerms.totalWeeksLabel') }}</span>
        <div class="weeks-stepper">
          <button
            type="button"
            class="stepper-btn"
            :disabled="disabled || modelValue.totalWeeks <= 1"
            :aria-label="t('schedule.localTerms.decreaseWeeks')"
            @click="stepTotalWeeks(-1)"
          >
            <i class="ri-subtract-line"></i>
          </button>
          <input
            type="number"
            class="weeks-input num"
            min="1"
            :value="modelValue.totalWeeks"
            :disabled="disabled"
            @change="handleTotalWeeksInput"
          />
          <button
            type="button"
            class="stepper-btn"
            :disabled="disabled"
            :aria-label="t('schedule.localTerms.increaseWeeks')"
            @click="stepTotalWeeks(1)"
          >
            <i class="ri-add-line"></i>
          </button>
        </div>
      </div>
    </div>

    <div v-if="weekPreview" class="term-hint-row">
      <span class="term-week-preview num">{{ weekPreview }}</span>
    </div>
  </div>
</template>

<style scoped>
.local-term-basic-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.field-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
}

.frosted-input-box {
  width: 100%;
  height: 44px;
  border-radius: 12px;
  background: var(--input-bg);
  border: 1px solid var(--border-strong);
  backdrop-filter: blur(14px) saturate(140%);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 12px;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease;
}

.frosted-input-box:hover {
  background: var(--input-bg-hover);
}

.frosted-input-box:focus-within,
.date-trigger-btn.is-open {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-soft);
  background: var(--input-bg-focus);
}

.date-trigger-btn {
  text-align: start;
}

.date-trigger-text {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.date-caret {
  font-size: 16px;
  color: var(--text-3);
  transition: transform 0.18s var(--ease-out);
  flex-shrink: 0;
}

.date-caret.is-open {
  transform: rotate(180deg);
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
  border: none;
  background: transparent;
  color: var(--text-1);
  font-size: 13.5px;
  outline: none;
}

.bare-input::placeholder {
  color: var(--text-3);
}

.editor-two-col {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 10px;
}

.weeks-stepper {
  height: 44px;
  border-radius: 12px;
  background: var(--input-bg);
  border: 1px solid var(--border-strong);
  display: flex;
  align-items: center;
  padding: 0 4px;
}

.stepper-btn {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  color: var(--text-2);
  font-size: 15px;
  transition: background-color 0.16s ease, color 0.16s ease;
}

.stepper-btn:hover:not(:disabled) {
  background: var(--brand-soft);
  color: var(--brand-ink);
}

.stepper-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.weeks-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--text-1);
  font-size: 13.5px;
  font-weight: 600;
  text-align: center;
  outline: none;
  appearance: textfield;
  -moz-appearance: textfield;
}

.weeks-input::-webkit-inner-spin-button,
.weeks-input::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.term-hint-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.term-week-preview {
  font-size: 12px;
  color: var(--text-2);
}

.week-start-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.week-start-row.is-disabled {
  opacity: 0.55;
  pointer-events: none;
}

@media (max-width: 440px) {
  .editor-two-col {
    grid-template-columns: 1fr;
  }
}
</style>
