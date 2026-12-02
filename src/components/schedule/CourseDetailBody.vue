<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  formatNumberRanges,
  normalizeSortedNumbers,
  type DisplayCourse,
  type SemesterCourseGroup,
} from '@/domain/scheduleEngine';
import { useAuthStore } from '@/stores/auth';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { useScheduleStore } from '@/stores/schedule';

const props = defineProps<{
  course: DisplayCourse;
  overlapGroups?: SemesterCourseGroup[];
  sessionCourses?: DisplayCourse[];
}>();

const emit = defineEmits<{
  edit: [course: DisplayCourse];
  deleteCustom: [customId: string, accountId?: string];
  selectCourse: [course: DisplayCourse];
  addAtSlot: [prefill: { weekday: number; sections: number[] }];
}>();

const { t, tm, locale } = useI18n();
const authStore = useAuthStore();
const coupleStore = useCoupleSpaceStore();
const scheduleStore = useScheduleStore();

const weekdays = computed(() => tm('schedule.weekdays') as string[]);

const sessionTeachersDiffer = computed(() => {
  const list = props.sessionCourses || [];
  if (list.length <= 1) return false;
  const first = String(list[0].teacher || '').trim();
  return list.some((item) => String(item.teacher || '').trim() !== first);
});

function formatGroupWeeks(group: SemesterCourseGroup): string {
  const wkRange = formatNumberRanges(group.courses.flatMap((c) => c.weeks));
  return wkRange ? t('schedule.weekRange', { range: wkRange }) : '-';
}

function formatSessionLabel(item: DisplayCourse): string {
  const wd = weekdays.value[item.weekday - 1] || '';
  const secRange = formatNumberRanges(item.sections);
  const secStr = secRange ? t('schedule.sectionRange', { range: secRange }) : '';
  return [wd, secStr].filter(Boolean).join(' · ') || item.name;
}

function formatSessionMeta(item: DisplayCourse): string {
  const wkRange = formatNumberRanges(item.weeks);
  const wkStr = wkRange ? t('schedule.weekRange', { range: wkRange }) : '';
  const teacherStr = sessionTeachersDiffer.value && item.teacher ? item.teacher : '';
  return [wkStr, item.location, teacherStr].filter(Boolean).join(' · ') || '-';
}

const slotSummary = computed(() => {
  const secs = normalizeSortedNumbers(props.course.sections);
  const rangeStr = formatNumberRanges(secs);
  const clockRange = scheduleStore.getCourseTimeRange(props.course);
  const firstTime = clockRange?.startTime || '';
  const lastTime = clockRange?.endTime || '';
  const timePart = firstTime && lastTime ? ` (${firstTime}-${lastTime})` : '';
  const dayName = weekdays.value[props.course.weekday - 1] || '';
  const secPart = rangeStr ? t('schedule.sectionRange', { range: rangeStr }) : '';
  return `${dayName} ${secPart}${timePart}`.trim() || '-';
});

const weeksSummary = computed(() => {
  const range = formatNumberRanges(props.course.weeks);
  return range ? t('schedule.weekRange', { range }) : '-';
});

const sourceLabel = computed(() => {
  if (props.course.customType === 'add') return t('schedule.sourceCustomAdd');
  if (props.course.customType === 'override') return t('schedule.sourceCustomOverride');
  return t('schedule.sourceRemote');
});

const canModifyCourse = computed(() =>
  coupleStore.canModifyAccountCourses(props.course.ownerAccountId || authStore.activeAccountId)
);

const sharedOwnerLabel = computed(() => {
  const sep = locale.value === 'zh-cn' ? '、' : locale.value === 'ar' ? '، ' : ', ';
  return [props.course.ownerName, props.course.sharedPartnerName].filter(Boolean).join(sep);
});

function handleAddAtSlot(): void {
  emit('addAtSlot', {
    weekday: props.course.weekday,
    sections: normalizeSortedNumbers(props.course.sections),
  });
}
</script>

<template>
  <div class="detail-body">
    <div v-if="overlapGroups && overlapGroups.length > 1" class="overlap-switcher">
      <div class="overlap-switcher-head">
        <i class="ri-stack-line" aria-hidden="true"></i>
        <span>{{ t('schedule.overlapSwitcherTitle', { n: overlapGroups.length }) }}</span>
      </div>
      <div
        class="overlap-switcher-list"
        role="listbox"
        :aria-label="t('schedule.overlapSwitcherTitle', { n: overlapGroups.length })"
      >
        <button
          v-for="group in overlapGroups"
          :key="group.key"
          type="button"
          role="option"
          class="overlap-item"
          :class="[`tone-${group.tone}`, { active: group.courses.some((c) => c.id === course.id) }]"
          :aria-selected="group.courses.some((c) => c.id === course.id)"
          @click="emit('selectCourse', group.courses[0])"
        >
          <span class="overlap-item-bar" aria-hidden="true"></span>
          <span class="overlap-item-main">
            <span class="overlap-item-title-row">
              <span class="overlap-item-name">{{ group.name }}</span>
              <i
                v-if="group.isSharedWithPartner"
                class="ri-hearts-fill overlap-owner-icon"
                aria-hidden="true"
              ></i>
              <i
                v-else-if="group.ownerRole === 'secondary'"
                class="ri-heart-3-fill overlap-owner-icon"
                aria-hidden="true"
              ></i>
            </span>
            <span class="overlap-item-meta num">{{ formatGroupWeeks(group) }}</span>
          </span>
          <i
            v-if="group.courses.some((c) => c.id === course.id)"
            class="ri-check-line overlap-item-check"
            aria-hidden="true"
          ></i>
        </button>
      </div>
    </div>

    <div v-if="sessionCourses && sessionCourses.length > 1" class="overlap-switcher">
      <div class="overlap-switcher-head">
        <i class="ri-time-line" aria-hidden="true"></i>
        <span>{{ t('schedule.sessionSwitcherTitle', { n: sessionCourses.length }) }}</span>
      </div>
      <div
        class="overlap-switcher-list"
        role="listbox"
        :aria-label="t('schedule.sessionSwitcherTitle', { n: sessionCourses.length })"
      >
        <button
          v-for="item in sessionCourses"
          :key="item.id"
          type="button"
          role="option"
          class="overlap-item"
          :class="[`tone-${item.tone}`, { active: item.id === course.id }]"
          :aria-selected="item.id === course.id"
          @click="emit('selectCourse', item)"
        >
          <span class="overlap-item-bar" aria-hidden="true"></span>
          <span class="overlap-item-main">
            <span class="overlap-item-title-row">
              <span class="overlap-item-name">{{ formatSessionLabel(item) }}</span>
            </span>
            <span class="overlap-item-meta num">{{ formatSessionMeta(item) }}</span>
          </span>
          <i
            v-if="item.id === course.id"
            class="ri-check-line overlap-item-check"
            aria-hidden="true"
          ></i>
        </button>
      </div>
    </div>

    <div class="detail-title">{{ course.name }}</div>

    <div class="detail-rows">
      <div class="detail-row">
        <span class="detail-k">{{ t('schedule.room') }}</span>
        <span class="detail-v num">{{ course.location || '-' }}</span>
      </div>
      <div class="detail-row">
        <span class="detail-k">{{ t('schedule.teacher') }}</span>
        <span class="detail-v">{{ course.teacher || '-' }}</span>
      </div>
      <div class="detail-row">
        <span class="detail-k">{{ t('schedule.sections') }}</span>
        <span class="detail-v num">{{ slotSummary }}</span>
      </div>
      <div class="detail-row">
        <span class="detail-k">{{ t('schedule.weeks') }}</span>
        <span class="detail-v num">{{ weeksSummary }}</span>
      </div>
      <div v-if="course.courseCode" class="detail-row">
        <span class="detail-k">{{ t('schedule.courseCode') }}</span>
        <span class="detail-v num">{{ course.courseCode }}</span>
      </div>
      <div class="detail-row">
        <span class="detail-k">{{ t('schedule.source') }}</span>
        <span class="detail-v">{{ sourceLabel }}</span>
      </div>
      <div v-if="course.ownerRole" class="detail-row">
        <span class="detail-k">{{ t('schedule.owner') }}</span>
        <span class="detail-v detail-owner-v">
          <template v-if="course.isSharedWithPartner">
            <span v-if="sharedOwnerLabel">{{ sharedOwnerLabel }}</span>
            <span
              class="detail-owner-pill is-shared"
              :title="t('schedule.ownerSharedTag')"
              aria-hidden="true"
            >
              <i class="ri-hearts-fill"></i>
            </span>
          </template>
          <template v-else>
            <span v-if="course.ownerName">{{ course.ownerName }}</span>
            <span
              class="detail-owner-pill"
              :class="course.ownerRole === 'secondary' ? 'is-secondary' : 'is-primary'"
            >
              <i v-if="course.ownerRole === 'secondary'" class="ri-heart-3-fill" aria-hidden="true"></i>
              <span>
                {{
                  course.ownerRole === 'secondary'
                    ? t('schedule.ownerSecondaryTag')
                    : t('schedule.ownerPrimaryTag')
                }}
              </span>
            </span>
          </template>
        </span>
      </div>
    </div>

    <div class="detail-actions">
      <button type="button" class="pill-btn" @click="handleAddAtSlot">
        <i class="ri-add-line" aria-hidden="true"></i>
        <span>{{ t('schedule.addCourseAtSlot') }}</span>
      </button>
      <button v-if="canModifyCourse" type="button" class="pill-btn tonal" @click="emit('edit', course)">
        <i class="ri-edit-line"></i>
        <span>{{ t('schedule.editCourse') }}</span>
      </button>
      <button
        v-if="canModifyCourse && course.customType && course.customId"
        type="button"
        class="pill-btn danger"
        @click="emit('deleteCustom', course.customId, course.ownerAccountId)"
      >
        <i
          :class="course.customType === 'override' ? 'ri-arrow-go-back-line' : 'ri-delete-bin-line'"
        ></i>
        <span>
          {{
            course.customType === 'override'
              ? t('schedule.restoreOrigin')
              : t('schedule.deleteCustom')
          }}
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.detail-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.overlap-switcher {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}

.overlap-switcher-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}

.overlap-switcher-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.overlap-item {
  width: 100%;
  padding: 7px 10px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: transparent;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: start;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.overlap-item:hover {
  background: var(--surface-hover);
}

.overlap-item.active {
  background: var(--c-bg);
  border-color: color-mix(in srgb, var(--c-accent) 48%, transparent);
}

.overlap-item-bar {
  width: 3px;
  align-self: stretch;
  border-radius: 999px;
  background: var(--c-accent);
  flex-shrink: 0;
}

.overlap-item-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.overlap-item-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.overlap-item-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.overlap-owner-icon {
  font-size: 12px;
  line-height: 1;
  color: #db2777;
  flex-shrink: 0;
}

[data-theme="dark"] .overlap-owner-icon {
  color: #f472b6;
}

.detail-owner-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1.5px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.15;
  flex-shrink: 0;
}

.detail-owner-pill.is-primary {
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
}

.detail-owner-pill.is-secondary,
.detail-owner-pill.is-shared {
  background: rgba(236, 72, 153, 0.14);
  border: 1px solid rgba(236, 72, 153, 0.28);
  color: #be185d;
}

.detail-owner-pill.is-shared {
  padding: 2.5px 6px;
}

[data-theme="dark"] .detail-owner-pill.is-secondary,
[data-theme="dark"] .detail-owner-pill.is-shared {
  background: rgba(236, 72, 153, 0.22);
  border-color: rgba(244, 114, 182, 0.36);
  color: #fbcfe8;
}

.overlap-item.active .overlap-item-name {
  color: var(--c-ink);
}

.overlap-item-meta {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.overlap-item-check {
  font-size: 14px;
  color: var(--c-accent);
  flex-shrink: 0;
}

.detail-title {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.35;
}

.detail-rows {
  display: flex;
  flex-direction: column;
}

.detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}

.detail-row:last-child {
  border-bottom: 0;
}

.detail-k {
  color: var(--text-3);
  flex-shrink: 0;
}

.detail-v {
  color: var(--text-1);
  font-weight: 500;
  text-align: end;
  word-break: break-word;
}

.detail-owner-v {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
