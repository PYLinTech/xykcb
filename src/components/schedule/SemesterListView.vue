<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import StateBlock from '@/components/ui/StateBlock.vue';
import {
  formatNumberRanges,
  groupSemesterCourses,
  type DisplayCourse,
  type SemesterCourseGroup,
} from '@/domain/scheduleEngine';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';

const props = defineProps<{
  groups?: SemesterCourseGroup[];
  selectedId?: string;
}>();

const emit = defineEmits<{
  selectCourse: [course: DisplayCourse, groupKey?: string];
}>();

const { t, tm } = useI18n();
const scheduleStore = useScheduleStore();
const settingsStore = useSettingsStore();
const weekdays = computed(() => tm('schedule.weekdays') as string[]);

const courseGroups = computed<SemesterCourseGroup[]>(
  () => props.groups ?? groupSemesterCourses(scheduleStore.mergedCourses)
);

function isGroupSelected(group: SemesterCourseGroup): boolean {
  if (!props.selectedId) return false;
  return group.courses.some((course) => course.id === props.selectedId);
}

function formatSlotTime(slot: DisplayCourse): string {
  const wd = weekdays.value[slot.weekday - 1] || '';
  const secRange = formatNumberRanges(slot.sections);
  const secStr = secRange ? t('schedule.sectionRange', { range: secRange }) : '';
  return [wd, secStr].filter(Boolean).join(' ') || '-';
}

function formatSlotDetail(slot: DisplayCourse, group: SemesterCourseGroup): string {
  const wkRange = formatNumberRanges(slot.weeks);
  const wkStr = wkRange ? t('schedule.weekRange', { range: wkRange }) : '';
  const teacherStr =
    settingsStore.showTeacher && !group.hasUniformTeacher && slot.teacher ? slot.teacher : '';
  return [wkStr, slot.location, teacherStr].filter(Boolean).join(' · ');
}
</script>

<template>
  <div class="semester-view-wrap ui-fade-in">
    <div v-if="courseGroups.length > 0" class="semester-list">
      <button
        v-for="group in courseGroups"
        :key="group.key"
        type="button"
        class="semester-row"
        :class="[
          `tone-${group.tone}`,
          { 'is-active': isGroupSelected(group) },
        ]"
        @click="emit('selectCourse', group.courses[0], group.key)"
      >
        <div class="semester-row-main">
          <div class="semester-row-title-row">
            <span class="semester-row-name">{{ group.name }}</span>
            <i
              v-if="group.isSharedWithPartner"
              class="ri-hearts-fill semester-shared-icon"
              :title="t('schedule.ownerSharedTag')"
              aria-hidden="true"
            ></i>
            <i
              v-else-if="group.ownerRole === 'secondary'"
              class="ri-heart-3-fill semester-owner-icon"
              aria-hidden="true"
            ></i>
            <span
              v-if="settingsStore.showTeacher && group.hasUniformTeacher"
              class="semester-row-teacher"
            >
              {{ group.teachers[0] }}
            </span>
          </div>

          <div class="semester-sessions">
            <div v-for="slot in group.courses" :key="slot.id" class="semester-session-line num">
              <span
                v-if="group.courses.length > 1"
                class="semester-session-dot"
                aria-hidden="true"
              ></span>
              <span class="semester-session-time">{{ formatSlotTime(slot) }}</span>
              <span v-if="formatSlotDetail(slot, group)" class="semester-session-detail">
                · {{ formatSlotDetail(slot, group) }}
              </span>
            </div>
          </div>
        </div>
        <i class="ri-arrow-right-s-line semester-row-arrow" aria-hidden="true"></i>
      </button>
    </div>

    <StateBlock v-else empty :empty-text="t('schedule.noCourseTerm')" />
  </div>
</template>

<style scoped>
.semester-view-wrap {
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
}

.semester-list {
  display: flex;
  flex-direction: column;
}

.semester-row {
  width: 100%;
  padding: 13px 20px;
  border-bottom: 1px solid var(--border);
  border-inline-start: 3px solid var(--c-accent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  text-align: start;
  transition: background-color 0.14s ease;
}

.semester-row:hover {
  background: var(--surface-hover);
}

.semester-row.is-active {
  background: var(--c-bg);
}

.semester-row.is-active:hover {
  background: var(--c-bg-hover);
}

.semester-row-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.semester-row-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.semester-row-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}

.semester-owner-icon {
  font-size: 12px;
  line-height: 1;
  color: var(--c-accent);
  flex-shrink: 0;
}

.semester-shared-icon {
  font-size: 12.5px;
  line-height: 1;
  color: #db2777;
  flex-shrink: 0;
}

[data-theme="dark"] .semester-shared-icon {
  color: #f472b6;
}

.semester-row-teacher {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
  margin-inline-start: 2px;
}

.semester-sessions {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.semester-session-line {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0 4px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-2);
}

.semester-session-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--c-accent);
  opacity: 0.72;
  align-self: center;
  margin-inline-end: 3px;
  flex-shrink: 0;
}

.semester-session-time {
  font-weight: 500;
  color: var(--text-1);
}

.semester-session-detail {
  color: var(--text-2);
}

.semester-row-arrow {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
}
</style>
