<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ScheduleViewType } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';

defineProps<{
  viewType: ScheduleViewType;
  statusText: string;
  slow?: boolean;
}>();

const { t, tm } = useI18n();
const settingsStore = useSettingsStore();

const weekdays = computed(() => tm('schedule.weekdays') as string[]);
const visibleDayCount = computed(() => (settingsStore.showWeekend ? 7 : 5));
const rowCount = computed(() => (settingsStore.largeSection ? 5 : 10));

const dayColumns = computed(() =>
  Array.from({ length: visibleDayCount.value }, (_, idx) => ({
    weekday: idx + 1,
    name: weekdays.value[idx] || String(idx + 1),
  }))
);

const gridStyle = computed(() => ({
  '--day-cols': String(visibleDayCount.value),
  '--row-count': String(rowCount.value),
}));

const bgCells = computed(() => {
  const cells: Array<{ key: string; col: number; row: number }> = [];
  for (let r = 1; r <= rowCount.value; r++) {
    for (let c = 1; c <= visibleDayCount.value; c++) {
      cells.push({ key: `${r}-${c}`, col: c, row: r });
    }
  }
  return cells;
});

const dayRowItems = [0, 1, 2, 3];
const semesterRowItems = [
  { idx: 0, lines: 2 },
  { idx: 1, lines: 1 },
  { idx: 2, lines: 2 },
  { idx: 3, lines: 1 },
  { idx: 4, lines: 2 },
];
</script>

<template>
  <div class="schedule-skeleton ui-fade-in">
    <div
      v-if="viewType === 'weekView'"
      class="sk-grid-wrap"
      :class="{ 'hide-lines': !settingsStore.showGridLines }"
      :style="gridStyle"
      aria-hidden="true"
    >
      <div class="sk-day-header">
        <div class="sk-day-gutter-head">{{ t('schedule.sectionGutter') }}</div>
        <div v-for="col in dayColumns" :key="col.weekday" class="sk-day-col-head">
          <span class="sk-day-name">{{ col.name }}</span>
          <span class="sk-shimmer sk-day-date-bar"></span>
        </div>
      </div>

      <div class="sk-timetable-body">
        <div class="sk-grid-bg" :class="{ 'hide-lines': !settingsStore.showGridLines }">
          <div
            v-for="cell in bgCells"
            :key="cell.key"
            class="sk-grid-bg-cell"
            :class="{
              'col-last': cell.col === visibleDayCount,
              'row-last': cell.row === rowCount,
            }"
          ></div>
        </div>

        <div
          v-for="row in rowCount"
          :key="row"
          class="sk-slot-cell num"
          :class="{ 'row-last': row === rowCount }"
          :style="{ gridRow: String(row) }"
        >
          <span class="sk-slot-num">{{ row }}</span>
          <span v-if="settingsStore.showSectionTime" class="sk-shimmer sk-slot-time-bar"></span>
          <span v-if="settingsStore.showSectionTime" class="sk-shimmer sk-slot-time-bar"></span>
        </div>
      </div>

      <div class="divider-h"></div>
      <div class="sk-week-bottom-bar">
        <span class="sk-shimmer sk-week-bound-bar"></span>
        <span class="sk-shimmer sk-week-track-bar"></span>
        <span class="sk-shimmer sk-week-bound-bar"></span>
      </div>
    </div>

    <div v-else-if="viewType === 'dayView'" class="sk-day-view" aria-hidden="true">
      <div class="sk-day-nav">
        <span class="sk-shimmer sk-nav-dot"></span>
        <span class="sk-shimmer sk-nav-pill"></span>
        <span class="sk-shimmer sk-nav-dot"></span>
      </div>
      <div v-for="idx in dayRowItems" :key="idx" class="sk-day-row">
        <span class="sk-shimmer sk-row-title" :style="{ '--sk-delay': `${idx * 70}ms` }"></span>
        <span class="sk-shimmer sk-row-meta" :style="{ '--sk-delay': `${idx * 70 + 40}ms` }"></span>
      </div>
    </div>

    <div v-else class="sk-semester-view" aria-hidden="true">
      <div v-for="row in semesterRowItems" :key="row.idx" class="sk-semester-row">
        <span class="sk-shimmer sk-row-title" :style="{ '--sk-delay': `${row.idx * 70}ms` }"></span>
        <div class="sk-semester-lines">
          <span
            v-for="line in row.lines"
            :key="line"
            class="sk-shimmer sk-row-meta"
            :style="{ '--sk-delay': `${row.idx * 70 + line * 40}ms` }"
          ></span>
        </div>
      </div>
    </div>

    <div class="schedule-skeleton-pill" :class="{ 'is-slow': slow }" role="status" aria-live="polite">
      <i class="ri-loader-4-line spinning sk-pill-ico" aria-hidden="true"></i>
      <span class="sk-pill-text">{{ statusText }}</span>
    </div>
  </div>
</template>

<style scoped>
.schedule-skeleton {
  flex: 1 0 auto;
  position: relative;
  display: flex;
  flex-direction: column;
}

.sk-shimmer {
  display: block;
  border-radius: 6px;
  background: linear-gradient(
    90deg,
    var(--surface-hover) 0%,
    var(--surface-active) 50%,
    var(--surface-hover) 100%
  );
  background-size: 200% 100%;
  animation: sk-shimmer 1.6s ease-in-out infinite;
  animation-delay: var(--sk-delay, 0ms);
}

@keyframes sk-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.sk-grid-wrap {
  flex: 1 0 auto;
  min-height: 455px;
  display: flex;
  flex-direction: column;
}

.sk-day-header {
  height: 46px;
  display: grid;
  grid-template-columns: 44px repeat(var(--day-cols, 7), minmax(0, 1fr));
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.sk-day-gutter-head {
  display: grid;
  place-items: center;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-3);
  border-inline-end: 1px solid var(--grid-line);
}

.sk-day-col-head {
  height: 100%;
  padding: 0 2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border-inline-end: 1px solid var(--grid-line);
}

.sk-day-col-head:last-child {
  border-inline-end: 0;
}

.sk-day-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  line-height: 1.15;
}

.sk-day-date-bar {
  width: 24px;
  height: 9px;
  border-radius: 999px;
}

.sk-timetable-body {
  position: relative;
  flex: 1;
  min-height: 360px;
  display: grid;
  grid-template-columns: 44px repeat(var(--day-cols, 7), minmax(0, 1fr));
  grid-template-rows: repeat(var(--row-count, 10), minmax(42px, 1fr));
}

.sk-slot-cell {
  grid-column: 1;
  border-inline-end: 1px solid var(--grid-line);
  border-bottom: 1px solid var(--grid-line);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 2px;
  min-height: 0;
  z-index: 1;
}

.sk-slot-cell.row-last {
  border-bottom: 0;
}

.sk-slot-num {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-3);
  line-height: 1.1;
}

.sk-slot-time-bar {
  width: 24px;
  height: 7px;
  border-radius: 4px;
}

.sk-grid-bg {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 44px;
  inset-inline-end: 0;
  display: grid;
  grid-template-columns: repeat(var(--day-cols, 7), minmax(0, 1fr));
  grid-template-rows: repeat(var(--row-count, 10), minmax(42px, 1fr));
  z-index: 0;
}

.sk-grid-bg-cell {
  border-inline-end: 1px solid var(--grid-line);
  border-bottom: 1px solid var(--grid-line);
}

.sk-grid-bg-cell.col-last {
  border-inline-end: 0;
}

.sk-grid-bg-cell.row-last {
  border-bottom: 0;
}

.sk-grid-wrap.hide-lines .sk-day-gutter-head,
.sk-grid-wrap.hide-lines .sk-day-col-head,
.sk-grid-wrap.hide-lines .sk-slot-cell {
  border-color: transparent;
}

.sk-grid-bg.hide-lines .sk-grid-bg-cell {
  border-color: transparent;
}

.sk-week-bottom-bar {
  height: 48px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.sk-week-bound-bar {
  width: 34px;
  height: 12px;
  border-radius: 999px;
  flex-shrink: 0;
}

.sk-week-track-bar {
  flex: 1;
  height: 14px;
  border-radius: 999px;
}

.sk-day-view,
.sk-semester-view {
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
}

.sk-day-nav {
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sk-nav-dot {
  width: 30px;
  height: 30px;
  border-radius: 999px;
}

.sk-nav-pill {
  width: 148px;
  height: 22px;
  border-radius: 999px;
}

.sk-day-row {
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
  border-inline-start: 3px solid var(--border-strong);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sk-semester-row {
  padding: 13px 20px;
  border-bottom: 1px solid var(--border);
  border-inline-start: 3px solid var(--border-strong);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sk-semester-lines {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.sk-row-title {
  width: min(176px, 56%);
  height: 15px;
}

.sk-row-meta {
  width: min(230px, 74%);
  height: 12px;
}

.schedule-skeleton-pill {
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translate(-50%, -50%);
  z-index: 4;
  pointer-events: none;
  max-width: calc(100% - 32px);
  padding: 8px 16px;
  border-radius: 999px;
  background: var(--surface-popover);
  border: 1px solid var(--border);
  box-shadow: var(--surface-popover-shadow);
  backdrop-filter: blur(18px) saturate(145%);
  -webkit-backdrop-filter: blur(18px) saturate(145%);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.schedule-skeleton-pill.is-slow {
  border-color: var(--brand-border);
}

.sk-pill-ico {
  font-size: 15px;
  color: var(--brand-ink);
  flex-shrink: 0;
}

.sk-pill-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (prefers-reduced-transparency: reduce) {
  .schedule-skeleton-pill {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: var(--bar-bg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sk-shimmer {
    animation: none !important;
    background: var(--surface-hover);
  }
}

@container app (max-width: 599px) {
  .sk-grid-wrap {
    min-height: 453px;
  }

  .sk-day-header,
  .sk-timetable-body {
    grid-template-columns: 36px repeat(var(--day-cols, 7), minmax(0, 1fr));
  }

  .sk-grid-bg {
    inset-inline-start: 36px;
  }

  .sk-day-name {
    font-size: 11px;
  }

  .sk-week-bottom-bar {
    height: 46px;
    padding: 0 12px;
    gap: 6px;
  }
}
</style>
