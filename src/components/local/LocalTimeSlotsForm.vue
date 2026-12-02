<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { TermConfig, TimeSlot } from '@/api/types';
import TimeRangePopover from '@/components/ui/TimeRangePopover.vue';
import {
  buildDefaultMergeableSections,
  buildNextTimeSlot,
  cloneTimeSlots,
  isValidTimeHHMM,
} from '@/domain/localTermPresets';

const props = withDefaults(
  defineProps<{
    modelValue: TermConfig;
    disabled?: boolean;
    maxHeight?: string;
  }>(),
  {
    disabled: false,
    maxHeight: '260px',
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: TermConfig];
}>();

const { t } = useI18n();

const pickerIndex = ref<number | null>(null);
const pickerAnchorEl = ref<HTMLElement | null>(null);
const slotsListRef = ref<HTMLElement | null>(null);

const activeSlot = computed(() => {
  if (pickerIndex.value === null) return null;
  return props.modelValue.timeSlots[pickerIndex.value] ?? null;
});

function updateTerm(patch: Partial<TermConfig>): void {
  emit('update:modelValue', {
    ...props.modelValue,
    ...patch,
    timeSlots: patch.timeSlots
      ? cloneTimeSlots(patch.timeSlots)
      : cloneTimeSlots(props.modelValue.timeSlots),
    mergeableSections: patch.mergeableSections
      ? [...patch.mergeableSections]
      : [...(props.modelValue.mergeableSections || [])],
  });
}

function normalizeSections(slots: TimeSlot[]): {
  timeSlots: TimeSlot[];
  mergeableSections: string[];
} {
  const nextSlots = slots.map((slot, idx) => ({
    section: idx + 1,
    start: slot.start,
    end: slot.end,
    periodGroup: Math.ceil((idx + 1) / 2),
  }));
  return {
    timeSlots: nextSlots,
    mergeableSections: buildDefaultMergeableSections(nextSlots.length),
  };
}

function openSlotPicker(index: number, event: Event): void {
  if (props.disabled) return;
  if ((event.target as HTMLElement | null)?.closest('.slot-remove-btn')) return;
  const target = event.currentTarget as HTMLElement | null;
  if (pickerIndex.value === index) {
    closeSlotPicker();
    return;
  }
  pickerAnchorEl.value = target;
  pickerIndex.value = index;
}

function closeSlotPicker(): void {
  pickerIndex.value = null;
  pickerAnchorEl.value = null;
}

function handlePickerConfirm(payload: { start: string; end: string }): void {
  if (pickerIndex.value === null) return;
  const nextSlots = cloneTimeSlots(props.modelValue.timeSlots);
  const target = nextSlots[pickerIndex.value];
  if (target) {
    target.start = payload.start;
    target.end = payload.end;
    updateTerm({ timeSlots: nextSlots });
  }
  closeSlotPicker();
}

async function addSlot(): Promise<void> {
  if (props.disabled || props.modelValue.timeSlots.length >= 20) return;
  const nextSlots = cloneTimeSlots(props.modelValue.timeSlots);
  nextSlots.push(buildNextTimeSlot(nextSlots));
  updateTerm(normalizeSections(nextSlots));
  await nextTick();
  const listEl = slotsListRef.value;
  if (listEl) {
    if (typeof listEl.scrollTo === 'function') {
      listEl.scrollTo({ top: listEl.scrollHeight, behavior: 'smooth' });
    } else {
      listEl.scrollTop = listEl.scrollHeight;
    }
  }
}

function removeSlot(index: number): void {
  if (props.disabled || props.modelValue.timeSlots.length <= 1) return;
  if (pickerIndex.value === index) {
    closeSlotPicker();
  } else if (pickerIndex.value !== null && pickerIndex.value > index) {
    pickerIndex.value -= 1;
  }
  const nextSlots = cloneTimeSlots(props.modelValue.timeSlots);
  nextSlots.splice(index, 1);
  updateTerm(normalizeSections(nextSlots));
}

function isSlotInvalid(slot: TimeSlot): boolean {
  if (!isValidTimeHHMM(slot.start) || !isValidTimeHHMM(slot.end)) return true;
  return slot.end <= slot.start;
}
</script>

<template>
  <div class="local-timeslots-form">
    <div class="slots-head-row">
      <span class="field-label num">
        {{ t('schedule.localTerms.slotsCountHint', { n: modelValue.timeSlots.length }) }}
      </span>
    </div>

    <div ref="slotsListRef" class="slots-list" :style="{ maxHeight }">
      <div
        v-for="(slot, idx) in modelValue.timeSlots"
        :key="slot.section"
        class="slot-row"
        :class="{
          'is-invalid': isSlotInvalid(slot),
          'is-editing': pickerIndex === idx,
          'is-disabled': disabled,
        }"
        role="button"
        :tabindex="disabled ? -1 : 0"
        :aria-label="t('schedule.localTerms.editSlotAria', { n: slot.section })"
        :aria-expanded="pickerIndex === idx"
        @click="openSlotPicker(idx, $event)"
        @keydown.enter.prevent="openSlotPicker(idx, $event)"
        @keydown.space.prevent="openSlotPicker(idx, $event)"
      >
        <span class="slot-sec-label num">
          {{ t('schedule.localTerms.slotNumber', { n: slot.section }) }}
        </span>
        <span class="slot-range-text num">{{ slot.start }} - {{ slot.end }}</span>
        <button
          type="button"
          class="slot-remove-btn"
          :disabled="disabled || modelValue.timeSlots.length <= 1"
          :aria-label="t('schedule.localTerms.removeSlotAria', { n: slot.section })"
          @click.stop="removeSlot(idx)"
          @keydown.enter.stop
          @keydown.space.stop
        >
          <i class="ri-close-line"></i>
        </button>
      </div>
    </div>

    <button
      type="button"
      class="add-slot-btn"
      :disabled="disabled || modelValue.timeSlots.length >= 20"
      @click="addSlot"
    >
      <i class="ri-add-line" aria-hidden="true"></i>
      <span>{{ t('schedule.localTerms.addSlotBtn') }}</span>
    </button>

    <TimeRangePopover
      :open="pickerIndex !== null && Boolean(activeSlot)"
      :anchor-el="pickerAnchorEl"
      :start="activeSlot?.start || '08:00'"
      :end="activeSlot?.end || '08:45'"
      :title="
        activeSlot ? t('schedule.localTerms.slotNumber', { n: activeSlot.section }) : ''
      "
      :z-index="120"
      @confirm="handlePickerConfirm"
      @close="closeSlotPicker"
    />
  </div>
</template>

<style scoped>
.local-timeslots-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.slots-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.field-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
}

.slots-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
  padding-inline-end: 2px;
}

.slot-row {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr) 26px;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 10px;
  background: var(--input-bg);
  border: 1px solid var(--border);
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.slot-row.is-disabled {
  cursor: default;
}

.slot-row.is-editing {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.slot-row.is-invalid {
  border-color: var(--status-danger);
}

.slot-sec-label {
  font-size: 12px;
  color: var(--text-2);
  font-weight: 600;
}

.slot-range-text {
  min-height: 28px;
  display: flex;
  align-items: center;
  padding: 0 4px;
  color: var(--text-1);
  font-size: 12.5px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slot-remove-btn {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  color: var(--text-3);
}

.slot-remove-btn:hover:not(:disabled) {
  color: var(--status-danger);
  background: var(--status-danger-soft);
}

.slot-remove-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.add-slot-btn {
  height: 34px;
  border-radius: 10px;
  border: 1px dashed var(--border-strong);
  color: var(--brand-ink);
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.add-slot-btn:hover:not(:disabled) {
  background: var(--brand-soft);
  border-color: var(--brand-border);
}
</style>
