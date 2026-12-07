<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import LiquidGlassSlider, { type SliderStop } from '@/components/liquid-glass/LiquidGlassSlider.vue';
import { useEscapeClose } from '@/composables/useEscapeClose';
import {
  getVisibleWeekdays,
  placeWeekGridBlocks,
  type DisplayCourse,
  type PlacedWeekBlock,
} from '@/domain/scheduleEngine';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';

const ScheduleWatermark = defineAsyncComponent(() => import('./ScheduleWatermark.vue'));

const props = defineProps<{
  selectedId: string;
  placedBlocks?: PlacedWeekBlock[];
}>();

const emit = defineEmits<{
  selectCourse: [course: DisplayCourse, blockKey?: string];
  clearSelection: [];
  addAtSlot: [payload: { weekday: number; sections: number[] }];
}>();

const { t, tm, locale } = useI18n();
const scheduleStore = useScheduleStore();
const settingsStore = useSettingsStore();

const gridCellsRef = ref<HTMLElement | null>(null);
const armedSlotKey = ref<string | null>(null);

const weekdays = computed(() => tm('schedule.weekdays') as string[]);
const visibleWeekdays = computed(() =>
  getVisibleWeekdays(settingsStore.showWeekend, scheduleStore.isSundayFirst)
);
const visibleDayCount = computed(() => visibleWeekdays.value.length);

const useLargeSection = computed(
  () => settingsStore.largeSection && scheduleStore.largeSectionInfo.groups.length > 0
);

interface RowItem {
  rowNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  sections: number[];
}

const rows = computed<RowItem[]>(() => {
  if (useLargeSection.value) {
    return scheduleStore.largeSectionInfo.groups.map((g, idx) => ({
      rowNumber: idx + 1,
      label: g.name,
      startTime: g.startTime,
      endTime: g.endTime,
      sections: g.sections,
    }));
  }
  return scheduleStore.timeSlots.map((slot, idx) => ({
    rowNumber: idx + 1,
    label: String(slot.section),
    startTime: slot.start,
    endTime: slot.end,
    sections: [slot.section],
  }));
});

const dayColumns = computed(() => {
  const dates = scheduleStore.weekDates;
  return visibleWeekdays.value.map((weekday) => {
    const dateEntry = dates?.[weekday];
    const isToday = Boolean(dateEntry && dateEntry.dateStr === scheduleStore.todayStr);
    return {
      weekday,
      name: weekdays.value[weekday - 1] || String(weekday),
      dateLabel: dateEntry?.label || '',
      isToday,
    };
  });
});

const gutterHeaderLabel = computed(() => t('schedule.sectionGutter'));

const weekSliderStops = computed<SliderStop[]>(() =>
  Array.from({ length: scheduleStore.totalWeeks }, (_, idx) => {
    const wk = idx + 1;
    return {
      key: String(wk),
      label: t('schedule.weekN', { n: wk }),
    };
  })
);

const weekSliderModel = computed<string>({
  get: () => {
    if (typeof scheduleStore.selectedWeek !== 'number') return '';
    const clamped = Math.max(1, Math.min(scheduleStore.totalWeeks, scheduleStore.selectedWeek));
    return String(clamped);
  },
  set: (val) => {
    const wk = Number(val);
    if (Number.isFinite(wk) && wk >= 1 && wk <= scheduleStore.totalWeeks) {
      scheduleStore.setWeek(wk);
    }
  },
});

const placedBlocks = computed<PlacedWeekBlock[]>(
  () =>
    props.placedBlocks ??
    placeWeekGridBlocks({
      courses: scheduleStore.weekCourses,
      visibleDayCount: visibleDayCount.value,
      sundayFirst: scheduleStore.isSundayFirst,
      useLargeSection: useLargeSection.value,
      largeSectionInfo: scheduleStore.largeSectionInfo,
      timeSlots: scheduleStore.timeSlots,
      partnerVirtualMode: scheduleStore.isCrossSchoolCouple,
      partnerTimeSlots: scheduleStore.partnerTimeSlots,
    })
);

const gridBlocks = computed<PlacedWeekBlock[]>(() =>
  placedBlocks.value.filter((b) => !b.virtualLayout)
);

const virtualBlocksByDay = computed<PlacedWeekBlock[][]>(() => {
  const cols: PlacedWeekBlock[][] = Array.from({ length: visibleDayCount.value }, () => []);
  for (const blk of placedBlocks.value) {
    if (!blk.virtualLayout) continue;
    const dayIdx = blk.gridColumn - 2;
    if (dayIdx >= 0 && dayIdx < cols.length) {
      cols[dayIdx].push(blk);
    }
  }
  return cols;
});

const hasVirtualPartnerBlocks = computed(() =>
  virtualBlocksByDay.value.some((list) => list.length > 0)
);

function blockStyle(b: PlacedWeekBlock): Record<string, string> {
  return {
    gridColumn: String(b.gridColumn),
    gridRow: `${b.rowStart} / span ${b.rowSpan}`,
  };
}

function isRatioOnGridBoundary(ratio: number): boolean {
  const count = rows.value.length;
  if (count <= 0) return false;
  const scaled = ratio * count;
  return Math.abs(scaled - Math.round(scaled)) < 0.005;
}

function virtualBlockStyle(b: PlacedWeekBlock): Record<string, string> {
  const vl = b.virtualLayout!;
  const heightPct = Math.max(0.5, (vl.visibleBottomRatio - vl.visibleTopRatio) * 100);
  return {
    top: `${vl.visibleTopRatio * 100}%`,
    height: `${heightPct}%`,
  };
}

const gridColsCss = computed(() => ({
  '--day-cols': String(visibleDayCount.value),
  '--row-count': String(rows.value.length),
}));

interface BgCell {
  key: string;
  row: number;
  col: number;
  weekday: number;
  sections: number[];
}

const bgCells = computed<BgCell[]>(() => {
  const cells: BgCell[] = [];
  for (let r = 0; r < rows.value.length; r++) {
    for (let c = 0; c < visibleDayCount.value; c++) {
      const row = r + 1;
      const col = c + 1;
      const weekday = visibleWeekdays.value[c] ?? col;
      cells.push({
        key: `${row}-${col}`,
        row,
        col,
        weekday,
        sections: rows.value[r].sections,
      });
    }
  }
  return cells;
});

function handleBgCellClick(cell: BgCell): void {
  if (props.selectedId) {
    emit('clearSelection');
    return;
  }
  if (armedSlotKey.value === cell.key) {
    armedSlotKey.value = null;
    emit('addAtSlot', { weekday: cell.weekday, sections: cell.sections });
  } else {
    armedSlotKey.value = cell.key;
  }
}

function handleCourseClick(blk: PlacedWeekBlock): void {
  armedSlotKey.value = null;
  emit('selectCourse', blk.course, blk.key);
}

function onOutsidePointerDown(e: PointerEvent): void {
  if (!armedSlotKey.value) return;
  const target = e.target as Node | null;
  if (target && !gridCellsRef.value?.contains(target)) {
    armedSlotKey.value = null;
  }
}

useEscapeClose(
  () => Boolean(armedSlotKey.value),
  50,
  () => {
    armedSlotKey.value = null;
  }
);

watch(
  () => [
    scheduleStore.effectiveTermId,
    scheduleStore.selectedWeek,
    settingsStore.largeSection,
    settingsStore.showWeekend,
  ],
  () => {
    armedSlotKey.value = null;
  }
);

onMounted(() => {
  document.addEventListener('pointerdown', onOutsidePointerDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutsidePointerDown);
});
</script>

<template>
  <div
    class="schedule-grid-wrap ui-fade-in"
    :class="{ 'hide-lines': !settingsStore.showGridLines }"
    :style="gridColsCss"
  >
    <div class="day-header-row">
      <div class="day-gutter-head">{{ gutterHeaderLabel }}</div>
      <div
        v-for="col in dayColumns"
        :key="col.weekday"
        class="day-col-head"
        :class="{ today: col.isToday }"
      >
        <span class="day-name">{{ col.name }}</span>
        <span v-if="col.dateLabel" class="day-date num">{{ col.dateLabel }}</span>
      </div>
    </div>

    <div class="timetable-body">
      <ScheduleWatermark v-if="settingsStore.watermarkEnabled" />

      <div
        ref="gridCellsRef"
        class="grid-bg-cells"
        :class="{ 'hide-lines': !settingsStore.showGridLines }"
      >
        <div
          v-for="cell in bgCells"
          :key="cell.key"
          class="grid-bg-cell"
          :class="{
            'col-last': cell.col === visibleDayCount,
            'row-last': cell.row === rows.length,
          }"
          @click="handleBgCellClick(cell)"
        >
          <Transition name="slot-pop">
            <span v-if="armedSlotKey === cell.key" class="slot-add-indicator" aria-hidden="true">
              <i class="ri-add-line"></i>
            </span>
          </Transition>
        </div>
      </div>

      <div
        v-for="row in rows"
        :key="row.rowNumber"
        class="slot-cell num"
        :class="{ 'row-last': row.rowNumber === rows.length }"
        :style="{ gridRow: String(row.rowNumber) }"
      >
        <span class="slot-num">{{ row.label }}</span>
        <span v-if="settingsStore.showSectionTime && row.startTime" class="slot-time">
          {{ row.startTime }}
        </span>
        <span v-if="settingsStore.showSectionTime && row.endTime" class="slot-time">
          {{ row.endTime }}
        </span>
      </div>

      <div v-if="hasVirtualPartnerBlocks" class="partner-virtual-layer">
        <div
          v-for="(colBlocks, dayIdx) in virtualBlocksByDay"
          :key="dayIdx"
          class="partner-virtual-col"
        >
          <button
            v-for="blk in colBlocks"
            :key="blk.key"
            type="button"
            class="course-block is-virtual-partner"
            :class="[
              `tone-${blk.course.tone}`,
              {
                selected: blk.courses.some((c) => c.id === selectedId),
                'with-lines': settingsStore.showGridLines,
                'edge-top-float': !isRatioOnGridBoundary(blk.virtualLayout!.visibleTopRatio),
                'edge-bottom-float': !isRatioOnGridBoundary(blk.virtualLayout!.visibleBottomRatio),
                'edge-bottom-end': blk.virtualLayout!.visibleBottomRatio >= 0.995,
              },
            ]"
            :style="virtualBlockStyle(blk)"
            :aria-label="
              blk.overlapCount > 1
                ? `${blk.course.name}${locale === 'zh-cn' ? '，' : locale === 'ar' ? '، ' : ', '}${t('schedule.overlapCountTitle', { n: blk.overlapCount })}`
                : undefined
            "
            @click="handleCourseClick(blk)"
          >
            <span
              v-if="blk.overlapCount > 1"
              class="course-overlap-badge has-partner num"
              :class="{ 'is-two-digit': blk.overlapCount >= 10 }"
              :title="t('schedule.overlapCountTitle', { n: blk.overlapCount })"
              aria-hidden="true"
            >
              <span class="course-overlap-num">{{ blk.overlapCount }}</span>
            </span>
            <span
              v-else
              class="course-partner-corner"
              :title="blk.course.ownerName || undefined"
              aria-hidden="true"
            >
              <i class="ri-heart-3-fill"></i>
            </span>
            <span class="course-name">{{ blk.course.name }}</span>
            <span v-if="blk.course.location" class="course-room num">{{ blk.course.location }}</span>
            <span v-if="settingsStore.showTeacher && blk.course.teacher" class="course-teacher">
              {{ blk.course.teacher }}
            </span>
          </button>
        </div>
      </div>

      <button
        v-for="blk in gridBlocks"
        :key="blk.key"
        type="button"
        class="course-block"
        :class="[
          `tone-${blk.course.tone}`,
          {
            selected: blk.courses.some((c) => c.id === selectedId),
            'with-lines': settingsStore.showGridLines,
          },
        ]"
        :style="blockStyle(blk)"
        :aria-label="
          blk.overlapCount > 1
            ? `${blk.course.name}${locale === 'zh-cn' ? '，' : locale === 'ar' ? '، ' : ', '}${t('schedule.overlapCountTitle', { n: blk.overlapCount })}`
            : undefined
        "
        @click="handleCourseClick(blk)"
      >
        <span
          v-if="blk.overlapCount > 1"
          class="course-overlap-badge num"
          :class="{
            'is-two-digit': blk.overlapCount >= 10,
            'has-partner':
              blk.course.ownerRole !== 'secondary' &&
              blk.courses.some((c) => c.ownerRole === 'secondary' || c.isSharedWithPartner),
          }"
          :title="t('schedule.overlapCountTitle', { n: blk.overlapCount })"
          aria-hidden="true"
        >
          <span class="course-overlap-num">{{ blk.overlapCount }}</span>
        </span>
        <span
          v-if="(blk.course.ownerRole === 'secondary' || blk.course.isSharedWithPartner) && blk.overlapCount <= 1"
          class="course-partner-corner"
          :class="{ 'is-shared': blk.course.isSharedWithPartner }"
          :title="blk.course.isSharedWithPartner ? t('schedule.ownerSharedTag') : blk.course.ownerName || undefined"
          aria-hidden="true"
        >
          <i :class="blk.course.isSharedWithPartner ? 'ri-hearts-fill' : 'ri-heart-3-fill'"></i>
        </span>
        <span class="course-name">{{ blk.course.name }}</span>
        <span v-if="blk.course.location" class="course-room num">{{ blk.course.location }}</span>
        <span v-if="settingsStore.showTeacher && blk.course.teacher" class="course-teacher">
          {{ blk.course.teacher }}
        </span>
      </button>
    </div>

    <div class="divider-h"></div>
    <div
      class="week-bottom-bar ui-fade-in"
      :class="{ 'is-all-weeks': scheduleStore.selectedWeek === 'all' }"
    >
      <span class="week-bound-label num">
        {{ t('schedule.weekN', { n: 1 }) }}
      </span>

      <div class="week-slider-box">
        <LiquidGlassSlider
          v-model="weekSliderModel"
          class="ui-fade-in"
          :stops="weekSliderStops"
          :show-stops="false"
          :show-drag-indicator="true"
          :aria-label="t('schedule.selectWeek')"
        />
      </div>

      <span class="week-bound-label num">
        {{ t('schedule.weekN', { n: scheduleStore.totalWeeks }) }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.schedule-grid-wrap {
  flex: 1 0 auto;
  min-height: 455px;
  display: flex;
  flex-direction: column;
}

.week-bottom-bar {
  position: relative;
  z-index: 6;
  height: 48px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.week-slider-box {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  transition: opacity 0.16s ease;
}

.week-bottom-bar.is-all-weeks .week-slider-box {
  opacity: 0.72;
}

.week-bottom-bar.is-all-weeks:hover .week-slider-box,
.week-bottom-bar.is-all-weeks:focus-within .week-slider-box {
  opacity: 1;
}

.week-bound-label {
  flex-shrink: 0;
  padding: 0 2px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-3);
  white-space: nowrap;
  user-select: none;
}

.day-header-row {
  height: 46px;
  display: grid;
  grid-template-columns: 44px repeat(var(--day-cols, 7), minmax(0, 1fr));
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.day-gutter-head {
  display: grid;
  place-items: center;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
  border-inline-end: 1px solid var(--grid-line);
}

.day-col-head {
  height: 100%;
  padding: 0 2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  border-inline-end: 1px solid var(--grid-line);
}

.day-col-head:last-child {
  border-inline-end: 0;
}

.day-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-1);
  line-height: 1.15;
}

.day-date {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-3);
  line-height: 1.15;
}

.day-col-head.today {
  background: var(--brand);
  border-inline-end-color: transparent;
}

.day-col-head.today .day-name {
  color: var(--brand-on);
  font-weight: 600;
}

.day-col-head.today .day-date {
  color: color-mix(in srgb, var(--brand-on) 88%, transparent);
  font-weight: 500;
}

.timetable-body {
  position: relative;
  flex: 1;
  min-height: 360px;
  display: grid;
  grid-template-columns: 44px repeat(var(--day-cols, 7), minmax(0, 1fr));
  grid-template-rows: repeat(var(--row-count, 10), minmax(42px, 1fr));
}

.slot-cell {
  grid-column: 1;
  border-inline-end: 1px solid var(--grid-line);
  border-bottom: 1px solid var(--grid-line);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 2px;
  min-height: 0;
  overflow: hidden;
  white-space: nowrap;
  z-index: 1;
}

.slot-cell.row-last {
  border-bottom: 0;
}

.slot-num {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-2);
  line-height: 1.1;
}

.slot-time {
  font-size: 9px;
  color: var(--text-3);
  line-height: 1.05;
  direction: ltr;
  unicode-bidi: isolate;
}

.slot-num + .slot-time {
  margin-top: 3px;
}

.grid-bg-cells {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 44px;
  inset-inline-end: 0;
  display: grid;
  grid-template-columns: repeat(var(--day-cols, 7), minmax(0, 1fr));
  grid-template-rows: repeat(var(--row-count, 10), minmax(42px, 1fr));
  z-index: 0;
}

.grid-bg-cell {
  position: relative;
  border-inline-end: 1px solid var(--grid-line);
  border-bottom: 1px solid var(--grid-line);
  cursor: pointer;
}

.grid-bg-cell:hover {
  background: color-mix(in srgb, var(--brand) 3.5%, transparent);
}

.slot-add-indicator {
  position: absolute;
  inset: 4px;
  border-radius: 8px;
  border: 1px dashed var(--brand-border);
  background: var(--brand-softer);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 18px;
  pointer-events: none;
}

.slot-pop-enter-active {
  transition: opacity 0.15s cubic-bezier(0.22, 1, 0.36, 1), transform 0.15s cubic-bezier(0.22, 1, 0.36, 1);
}

.slot-pop-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.slot-pop-enter-from,
.slot-pop-leave-to {
  opacity: 0;
  transform: scale(0.84);
}

.schedule-grid-wrap.hide-lines .day-header-row {
  border-bottom-color: transparent;
}

.schedule-grid-wrap.hide-lines .day-gutter-head,
.schedule-grid-wrap.hide-lines .day-col-head {
  border-inline-end-color: transparent;
}

.schedule-grid-wrap.hide-lines .slot-cell {
  border-inline-end-color: transparent;
  border-bottom-color: transparent;
}

.grid-bg-cells.hide-lines .grid-bg-cell {
  border-inline-end-color: transparent;
  border-bottom-color: transparent;
}

.grid-bg-cell.col-last {
  border-inline-end: 0;
}

.grid-bg-cell.row-last {
  border-bottom: 0;
}

.partner-virtual-layer {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 44px;
  inset-inline-end: 0;
  display: grid;
  grid-template-columns: repeat(var(--day-cols, 7), minmax(0, 1fr));
  pointer-events: none;
  z-index: 2;
}

.partner-virtual-col {
  position: relative;
  height: 100%;
  min-width: 0;
  pointer-events: none;
}

.course-block {
  position: relative;
  z-index: 3;
  width: 100%;
  height: 100%;
  margin: 0;
  padding-block: 7px 6px;
  padding-inline: 9px 6px;
  border-radius: 0;
  border: 0;
  border-inline-start: 3px solid var(--c-accent);
  background: var(--c-bg);
  color: var(--c-ink);
  --course-name-gap: 6px;
  --course-meta-gap: 4px;
  --course-room-min-h: 12.6px;
  container-type: size;
  container-name: course-card;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  align-items: flex-start;
  gap: 0;
  text-align: start;
  overflow: hidden;
  transition: background-color 0.14s ease, box-shadow 0.14s ease;
}

.course-block.with-lines {
  box-shadow: inset 0 -1px 0 var(--grid-line), inset -1px 0 0 var(--grid-line);
}

[dir="rtl"] .course-block.with-lines {
  box-shadow: inset 0 -1px 0 var(--grid-line), inset 1px 0 0 var(--grid-line);
}

.course-block.is-virtual-partner {
  position: absolute;
  left: 0;
  right: 0;
  width: 100%;
  height: auto;
  z-index: 2;
  pointer-events: auto;
  padding-block: 4px;
  padding-inline: 8px 5px;
  --vp-top-shadow: 0 0 0 0 transparent;
  --vp-bottom-shadow: 0 0 0 0 transparent;
  --vp-right-shadow: 0 0 0 0 transparent;
  box-shadow: var(--vp-top-shadow), var(--vp-bottom-shadow), var(--vp-right-shadow);
}

.course-block.is-virtual-partner.edge-top-float {
  --vp-top-shadow: inset 0 1px 0 var(--c-border);
}

.course-block.is-virtual-partner.edge-bottom-float {
  --vp-bottom-shadow: inset 0 -1px 0 var(--c-border);
}

.course-block.is-virtual-partner.with-lines {
  --vp-right-shadow: inset -1px 0 0 var(--grid-line);
}

[dir="rtl"] .course-block.is-virtual-partner.with-lines {
  --vp-right-shadow: inset 1px 0 0 var(--grid-line);
}

.course-block.is-virtual-partner.with-lines:not(.edge-bottom-float):not(.edge-bottom-end) {
  --vp-bottom-shadow: inset 0 -1px 0 var(--grid-line);
}

.course-block.is-virtual-partner.selected {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-accent) 55%, transparent);
}

.course-block:hover {
  background: var(--c-bg-hover);
}

.course-block.selected {
  background: var(--c-bg-active);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-accent) 55%, transparent);
}

.course-name {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.28;
  color: var(--c-ink);
  flex-shrink: 0;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.course-partner-corner {
  position: absolute;
  top: 5px;
  inset-inline-end: 5px;
  font-size: 11px;
  line-height: 1;
  color: var(--c-accent);
  opacity: 0.85;
  pointer-events: none;
  z-index: 2;
}

.course-partner-corner.is-shared {
  color: #ec4899;
  opacity: 0.92;
}

[data-theme="dark"] .course-partner-corner.is-shared {
  color: #f472b6;
}

.course-overlap-badge {
  position: absolute;
  top: 0;
  inset-inline-end: 0;
  width: 26px;
  height: 26px;
  pointer-events: none;
  z-index: 2;
}

.course-overlap-badge::before {
  content: '';
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--c-accent) 32%, var(--c-ink));
  clip-path: polygon(0 0, 100% 0, 100% 100%);
}

[dir="rtl"] .course-overlap-badge::before {
  clip-path: polygon(0 0, 100% 0, 0 100%);
}

.course-overlap-badge.has-partner::before {
  background: #ec4899;
}

.course-overlap-num {
  position: absolute;
  top: 2px;
  inset-inline-end: 3.5px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.16);
  letter-spacing: -0.02em;
}

.course-overlap-badge.is-two-digit {
  width: 28px;
  height: 28px;
}

.course-overlap-badge.is-two-digit .course-overlap-num {
  top: 2px;
  inset-inline-end: 2px;
  font-size: 9px;
}

[data-theme="dark"] .course-overlap-badge::before {
  background: var(--c-accent);
}

[data-theme="dark"] .course-overlap-badge.has-partner::before {
  background: #f472b6;
}

[data-theme="dark"] .course-overlap-num {
  color: #0f172a;
  text-shadow: none;
}

.course-room {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--c-ink);
  opacity: 0.78;
  line-height: 1.2;
  flex-shrink: 0;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.course-name + .course-room,
.course-name + .course-teacher {
  margin-top: var(--course-name-gap);
}

.course-room + .course-teacher {
  margin-top: var(--course-meta-gap);
}

.course-teacher {
  font-size: 10px;
  color: var(--c-ink);
  opacity: 0.72;
  line-height: 1.15;
  flex-shrink: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

@container course-card (min-height: 68px) {
  .course-name {
    min-height: calc(2 * 1.28em);
    -webkit-line-clamp: 2;
  }

  .course-room {
    min-height: var(--course-room-min-h);
  }

  .course-name + .course-teacher {
    margin-top: calc(var(--course-name-gap) + var(--course-room-min-h) + var(--course-meta-gap));
  }
}

@container course-card (min-height: 96px) {
  .course-name {
    min-height: calc(3 * 1.28em);
    -webkit-line-clamp: 3;
  }

  .course-room {
    -webkit-line-clamp: 2;
  }
}

@container app (max-width: 599px) {
  .schedule-grid-wrap {
    min-height: 453px;
  }

  .week-bottom-bar {
    height: 46px;
    padding: 0 12px;
    gap: 6px;
  }

  .week-bound-label {
    font-size: 11px;
  }

  .day-header-row,
  .timetable-body {
    grid-template-columns: 36px repeat(var(--day-cols, 7), minmax(0, 1fr));
  }

  .grid-bg-cells,
  .partner-virtual-layer {
    inset-inline-start: 36px;
  }

  .course-block.is-virtual-partner {
    padding-block: 3px;
    padding-inline: 6px 4px;
  }

  .day-name {
    font-size: 11px;
  }

  .day-date {
    font-size: 10px;
  }

  .slot-cell {
    padding: 2px 1px;
  }

  .slot-time {
    font-size: 8.5px;
  }

  .course-block {
    border-inline-start-width: 2.5px;
    padding-block: 5px;
    padding-inline: 6px 4px;
    --course-name-gap: 4px;
    --course-meta-gap: 3px;
    --course-room-min-h: 11.4px;
  }

  .course-partner-corner {
    top: 3.5px;
    inset-inline-end: 3.5px;
    font-size: 9.5px;
  }

  .course-overlap-badge {
    width: 21px;
    height: 21px;
  }

  .course-overlap-num {
    top: 1.5px;
    inset-inline-end: 2.5px;
    font-size: 9px;
  }

  .course-overlap-badge.is-two-digit {
    width: 24px;
    height: 24px;
  }

  .course-overlap-badge.is-two-digit .course-overlap-num {
    top: 1.5px;
    inset-inline-end: 1.5px;
    font-size: 8px;
  }

  .course-name {
    font-size: 10.5px;
  }

  .course-room,
  .course-teacher {
    font-size: 9.5px;
  }

  @container course-card (min-height: 82px) {
    .course-name {
      min-height: calc(3 * 1.28em);
      -webkit-line-clamp: 3;
    }

    .course-room {
      -webkit-line-clamp: 2;
    }
  }
}
</style>
