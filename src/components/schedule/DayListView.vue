<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import StateBlock from '@/components/ui/StateBlock.vue';
import {
  formatNumberRanges,
  getTermWeekInfo,
  normalizeSortedNumbers,
  type DisplayCourse,
} from '@/domain/scheduleEngine';
import { useScheduleStore } from '@/stores/schedule';

const props = defineProps<{
  selectedId?: string;
}>();

const emit = defineEmits<{
  selectCourse: [course: DisplayCourse];
}>();

const { t, tm } = useI18n();
const scheduleStore = useScheduleStore();
const weekdays = computed(() => tm('schedule.weekdays') as string[]);

const CalendarPopover = defineAsyncComponent(
  () => import('@/components/ui/CalendarPopover.vue')
);
const calendarOpen = ref(false);
const calendarMounted = ref(false);
watch(calendarOpen, (open) => {
  if (open) calendarMounted.value = true;
});
const dateTriggerRef = ref<HTMLElement | null>(null);

const hasTermCalendar = computed(() => Boolean(scheduleStore.activeTermConfig?.startDate));

function hasCourseOnDate(dateStr: string): boolean {
  return scheduleStore.hasCourseOnDate(dateStr);
}

function weekNumberForDate(dateStr: string): number | null {
  const info = getTermWeekInfo(
    scheduleStore.activeTermConfig,
    dateStr,
    scheduleStore.isSundayFirst
  );
  if (!info || info.outOfRange || info.week < 1) return null;
  return info.week;
}

const dateHeadline = computed(() => {
  const info = scheduleStore.dayWeekInfo;
  if (!info) return scheduleStore.selectedDate;
  const wd = weekdays.value[info.dayOfWeek - 1] || '';
  const wdPart = wd ? `\u00A0\u00A0${wd}` : '';
  const weekTag = info.outOfRange ? '' : ` · ${t('schedule.weekN', { n: info.week })}`;
  return `${scheduleStore.selectedDate}${wdPart}${weekTag}`;
});

function formatCourseTime(course: DisplayCourse): string {
  const secs = normalizeSortedNumbers(course.sections);
  const rangeStr = formatNumberRanges(secs);
  const clockRange = scheduleStore.getCourseTimeRange(course);
  const start = clockRange?.startTime || '';
  const end = clockRange?.endTime || '';
  const rangeLabel = t('schedule.sectionRange', { range: rangeStr });
  return start && end ? `${rangeLabel} (${start}-${end})` : rangeLabel;
}
</script>

<template>
  <div class="day-view-wrap ui-fade-in">
    <div class="day-nav-bar">
      <button
        type="button"
        class="pill-icon-btn"
        :aria-label="t('schedule.prevDay')"
        @click="scheduleStore.shiftDay(-1)"
      >
        <i class="ri-arrow-left-s-line" aria-hidden="true"></i>
      </button>

      <button
        ref="dateTriggerRef"
        type="button"
        class="day-nav-date-btn num"
        :class="{ 'is-open': calendarOpen }"
        aria-haspopup="dialog"
        :aria-expanded="calendarOpen"
        :aria-label="t('schedule.selectDate')"
        @click="calendarOpen = !calendarOpen"
      >
        <i class="ri-calendar-line day-nav-cal-ico" aria-hidden="true"></i>
        <span>{{ dateHeadline }}</span>
        <i class="ri-arrow-down-s-line day-nav-caret" aria-hidden="true"></i>
      </button>

      <button
        type="button"
        class="pill-icon-btn"
        :aria-label="t('schedule.nextDay')"
        @click="scheduleStore.shiftDay(1)"
      >
        <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
      </button>
    </div>

    <div v-if="scheduleStore.dayCourses.length > 0" class="day-course-list">
      <button
        v-for="course in scheduleStore.dayCourses"
        :key="course.id"
        type="button"
        class="day-course-row"
        :class="[`tone-${course.tone}`, { 'is-active': course.id === props.selectedId }]"
        @click="emit('selectCourse', course)"
      >
        <div class="day-course-main">
          <div class="day-course-title-row">
            <span class="day-course-title">{{ course.name }}</span>
            <i
              v-if="course.isSharedWithPartner"
              class="ri-hearts-fill day-shared-icon"
              :title="t('schedule.ownerSharedTag')"
              aria-hidden="true"
            ></i>
            <i
              v-else-if="course.ownerRole === 'secondary'"
              class="ri-heart-3-fill day-owner-icon"
              aria-hidden="true"
            ></i>
          </div>
          <span class="day-course-meta num">
            {{ formatCourseTime(course) }}
            <template v-if="course.location"> · {{ course.location }}</template>
            <template v-if="course.teacher"> · {{ course.teacher }}</template>
          </span>
        </div>
        <i class="ri-arrow-right-s-line day-course-arrow"></i>
      </button>
    </div>

    <StateBlock v-else empty :empty-text="t('schedule.noCourseToday')" />

    <CalendarPopover
      v-if="calendarOpen || calendarMounted"
      :open="calendarOpen"
      :anchor-el="dateTriggerRef"
      :model-value="scheduleStore.selectedDate"
      :has-course-on-date="hasCourseOnDate"
      :week-number-for-date="hasTermCalendar ? weekNumberForDate : undefined"
      :week-start-day="scheduleStore.weekStartDay"
      :aria-label="t('schedule.selectDate')"
      @update:model-value="scheduleStore.setDate($event)"
      @close="calendarOpen = false"
    />
  </div>
</template>

<style scoped>
.day-view-wrap {
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
}

.day-nav-bar {
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.day-nav-date-btn {
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  transition:
    background-color 0.14s ease,
    border-color 0.14s ease,
    color 0.14s ease;
}

.day-nav-date-btn:hover,
.day-nav-date-btn:focus-visible {
  background: var(--surface-hover);
  border-color: var(--border);
}

.day-nav-date-btn.is-open {
  background: var(--brand-softer);
  border-color: var(--brand-border);
  color: var(--brand-ink);
}

.day-nav-cal-ico {
  font-size: 14px;
  color: var(--text-2);
}

.day-nav-date-btn.is-open .day-nav-cal-ico {
  color: var(--brand-ink);
}

.day-nav-caret {
  font-size: 15px;
  color: var(--text-3);
  transition: transform 0.16s ease, color 0.14s ease;
}

.day-nav-date-btn.is-open .day-nav-caret {
  transform: rotate(180deg);
  color: var(--brand-ink);
}

.day-course-list {
  display: flex;
  flex-direction: column;
}

.day-course-row {
  width: 100%;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
  border-inline-start: 3px solid var(--c-accent);
  background: var(--c-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  transition: background-color 0.14s ease;
}

.day-course-row:hover {
  background: var(--c-bg-hover);
}

.day-course-row.is-active {
  background: var(--c-bg-active);
}

.day-course-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.day-course-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.day-course-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--c-ink);
}

.day-owner-icon {
  font-size: 12px;
  line-height: 1;
  color: var(--c-accent);
  flex-shrink: 0;
}

.day-shared-icon {
  font-size: 12.5px;
  line-height: 1;
  color: #db2777;
  flex-shrink: 0;
}

[data-theme="dark"] .day-shared-icon {
  color: #f472b6;
}

.day-course-meta {
  font-size: 12.5px;
  color: var(--text-2);
}

.day-course-arrow {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
}
</style>
