<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import LiquidGlassSlider, { type SliderStop } from '@/components/liquid-glass/LiquidGlassSlider.vue';
import LiquidGlassSwitch from '@/components/liquid-glass/LiquidGlassSwitch.vue';
import ScheduleWatermark from '@/components/schedule/ScheduleWatermark.vue';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';

const LocalTermsDialog = defineAsyncComponent(
  () => import('@/components/local/LocalTermsDialog.vue')
);

const { t, tm } = useI18n();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const localTermsDialogOpen = ref(false);

const WATERMARK_OPACITY_STOPS: SliderStop[] = Array.from({ length: 30 }, (_, idx) => {
  const pct = idx + 1;
  return { key: String(pct), label: `${pct}%` };
});

const WATERMARK_QUICK_POINTS = [1, 15, 30];
const PREVIEW_SECTION_ROWS = [
  { row: 1, label: '1-2', startTime: '08:00', endTime: '09:40' },
  { row: 2, label: '3-4', startTime: '10:00', endTime: '11:40' },
];
const PREVIEW_BG_CELLS = Array.from({ length: 8 }, (_, idx) => ({
  key: idx,
  colLast: idx % 4 === 3,
  rowLast: idx >= 4,
}));
const PREVIEW_COURSES = [
  { key: 'a', tone: 'emerald', col: 2, row: 1 },
  { key: 'b', tone: 'violet', col: 3, row: 2 },
  { key: 'c', tone: 'blue', col: 4, row: 1 },
];

const previewWeekdays = computed(() => (tm('schedule.weekdays') as string[]).slice(0, 4));

const autoUpdateModel = computed({
  get: () => settingsStore.autoUpdate,
  set: (v: boolean) => settingsStore.setAutoUpdate(v),
});

const showWeekendModel = computed({
  get: () => settingsStore.showWeekend,
  set: (v: boolean) => settingsStore.setShowWeekend(v),
});

const showTeacherModel = computed({
  get: () => settingsStore.showTeacher,
  set: (v: boolean) => settingsStore.setShowTeacher(v),
});

const showGridLinesModel = computed({
  get: () => settingsStore.showGridLines,
  set: (v: boolean) => settingsStore.setShowGridLines(v),
});

const showSectionTimeModel = computed({
  get: () => settingsStore.showSectionTime,
  set: (v: boolean) => settingsStore.setShowSectionTime(v),
});

const largeSectionModel = computed({
  get: () => settingsStore.largeSection,
  set: (v: boolean) => settingsStore.setLargeSection(v),
});

const watermarkEnabledModel = computed({
  get: () => settingsStore.watermarkEnabled,
  set: (v: boolean) => settingsStore.setWatermarkEnabled(v),
});

const watermarkTextModel = computed({
  get: () => settingsStore.watermark,
  set: (v: string) => settingsStore.setWatermark(v),
});

const watermarkOpacityModel = computed<string>({
  get: () => String(settingsStore.watermarkOpacity),
  set: (v: string) => settingsStore.setWatermarkOpacity(Number(v)),
});
</script>

<template>
  <div class="timetable-settings-pane">
    <div v-if="!authStore.isLocalActive" class="setting-section">
      <span class="setting-section-title">{{ t('mine.timetableSettings.autoUpdate') }}</span>
      <LiquidGlassSwitch
        v-model="autoUpdateModel"
        :active-color-hex="settingsStore.brandHex"
        :aria-label="t('mine.timetableSettings.autoUpdate')"
      />
    </div>

    <div v-if="authStore.isLocalActive" class="setting-section">
      <span class="setting-section-title">{{ t('schedule.localTerms.drawerTitle') }}</span>
      <button
        type="button"
        class="pill-btn local-terms-manage-btn"
        @click="localTermsDialogOpen = true"
      >
        <i class="ri-calendar-event-line" aria-hidden="true"></i>
        <span>{{ t('mine.timetableSettings.customize') }}</span>
      </button>
    </div>

    <div class="setting-section">
      <span class="setting-section-title">{{ t('mine.timetableSettings.showWeekend') }}</span>
      <LiquidGlassSwitch
        v-model="showWeekendModel"
        :active-color-hex="settingsStore.brandHex"
        :aria-label="t('mine.timetableSettings.showWeekend')"
      />
    </div>

    <div class="setting-section">
      <span class="setting-section-title">{{ t('mine.timetableSettings.showTeacher') }}</span>
      <LiquidGlassSwitch
        v-model="showTeacherModel"
        :active-color-hex="settingsStore.brandHex"
        :aria-label="t('mine.timetableSettings.showTeacher')"
      />
    </div>

    <div class="setting-section">
      <span class="setting-section-title">{{ t('mine.timetableSettings.showGridLines') }}</span>
      <LiquidGlassSwitch
        v-model="showGridLinesModel"
        :active-color-hex="settingsStore.brandHex"
        :aria-label="t('mine.timetableSettings.showGridLines')"
      />
    </div>

    <div class="setting-section">
      <span class="setting-section-title">{{ t('mine.timetableSettings.showSectionTime') }}</span>
      <LiquidGlassSwitch
        v-model="showSectionTimeModel"
        :active-color-hex="settingsStore.brandHex"
        :aria-label="t('mine.timetableSettings.showSectionTime')"
      />
    </div>

    <div class="setting-section">
      <span class="setting-section-title">{{ t('mine.timetableSettings.largeSection') }}</span>
      <LiquidGlassSwitch
        v-model="largeSectionModel"
        :active-color-hex="settingsStore.brandHex"
        :aria-label="t('mine.timetableSettings.largeSection')"
      />
    </div>

    <div class="setting-section setting-section-stack">
      <div class="setting-section-head">
        <span class="setting-section-title">{{ t('mine.timetableSettings.watermark') }}</span>
        <LiquidGlassSwitch
          v-model="watermarkEnabledModel"
          :active-color-hex="settingsStore.brandHex"
          :aria-label="t('mine.timetableSettings.watermarkToggleAria')"
        />
      </div>

      <div v-if="watermarkEnabledModel" class="watermark-controls">
        <div class="watermark-input-box">
          <i class="ri-quill-pen-line watermark-input-ico"></i>
          <input
            v-model="watermarkTextModel"
            type="text"
            class="watermark-bare-input"
            :placeholder="t('mine.timetableSettings.watermarkPlaceholder')"
          />
          <button
            v-if="watermarkTextModel"
            type="button"
            class="watermark-clear-btn"
            :aria-label="t('app.reset')"
            @click="watermarkTextModel = ''"
          >
            <i class="ri-close-circle-fill"></i>
          </button>
        </div>

        <div class="watermark-control-block">
          <div class="watermark-subhead">
            <span class="watermark-sublabel">{{ t('mine.timetableSettings.watermarkOpacity') }}</span>
            <span class="watermark-subvalue num">{{ settingsStore.watermarkOpacity }}%</span>
          </div>
          <LiquidGlassSlider
            v-model="watermarkOpacityModel"
            :stops="WATERMARK_OPACITY_STOPS"
            :show-stops="false"
            :aria-label="t('mine.timetableSettings.watermarkOpacity')"
          />
          <div class="watermark-scale-row num">
            <button
              v-for="pct in WATERMARK_QUICK_POINTS"
              :key="pct"
              type="button"
              class="watermark-scale-btn"
              :class="{ active: settingsStore.watermarkOpacity === pct }"
              :style="{ insetInlineStart: `${((pct - 1) / 29) * 100}%` }"
              @click="settingsStore.setWatermarkOpacity(pct)"
            >
              <span class="watermark-scale-tick"></span>
              <span class="watermark-scale-label">{{ pct }}%</span>
            </button>
          </div>
        </div>

        <div class="watermark-control-block">
          <div class="watermark-subhead">
            <span class="watermark-sublabel">{{ t('mine.timetableSettings.watermarkPreview') }}</span>
          </div>
          <div
            class="watermark-preview-card"
            :class="{ 'hide-lines': !settingsStore.showGridLines }"
            aria-hidden="true"
          >
            <div class="preview-day-header">
              <div class="preview-gutter-head">{{ t('schedule.sectionGutter') }}</div>
              <div
                v-for="(day, idx) in previewWeekdays"
                :key="day"
                class="preview-day-col"
                :class="{ 'is-today': idx === 2 }"
              >
                {{ day }}
              </div>
            </div>

            <div class="preview-timetable-body">
              <div
                class="preview-bg-cells"
                :class="{ 'hide-lines': !settingsStore.showGridLines }"
              >
                <div
                  v-for="cell in PREVIEW_BG_CELLS"
                  :key="cell.key"
                  class="preview-bg-cell"
                  :class="{ 'col-last': cell.colLast, 'row-last': cell.rowLast }"
                ></div>
              </div>

              <div
                v-for="sec in PREVIEW_SECTION_ROWS"
                :key="sec.row"
                class="preview-slot-cell num"
                :class="{ 'row-last': sec.row === PREVIEW_SECTION_ROWS.length }"
                :style="{ gridRow: String(sec.row) }"
              >
                <span class="preview-slot-num">{{ sec.label }}</span>
                <span v-if="settingsStore.showSectionTime" class="preview-slot-time">
                  {{ sec.startTime }}
                </span>
                <span v-if="settingsStore.showSectionTime" class="preview-slot-time">
                  {{ sec.endTime }}
                </span>
              </div>

              <div
                v-for="blk in PREVIEW_COURSES"
                :key="blk.key"
                class="preview-course-block"
                :class="[`tone-${blk.tone}`, { 'with-lines': settingsStore.showGridLines }]"
                :style="{ gridColumn: String(blk.col), gridRow: String(blk.row) }"
              >
                <span class="preview-course-name">
                  {{ t('mine.timetableSettings.watermarkPreviewCourse') }}
                </span>
                <span class="preview-course-room">
                  {{ t('mine.timetableSettings.watermarkPreviewLocation') }}
                </span>
                <span v-if="settingsStore.showTeacher" class="preview-course-teacher">
                  {{ t('mine.timetableSettings.watermarkPreviewTeacher') }}
                </span>
              </div>

              <ScheduleWatermark />
            </div>
          </div>
        </div>
      </div>
    </div>

    <LocalTermsDialog
      v-if="localTermsDialogOpen && authStore.isLocalActive"
      :open="localTermsDialogOpen && authStore.isLocalActive"
      @close="localTermsDialogOpen = false"
    />
  </div>
</template>

<style scoped>
.timetable-settings-pane {
  display: flex;
  flex-direction: column;
}

.setting-section {
  padding: 18px 26px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.setting-section-stack {
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
}

.setting-section-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.setting-section-title {
  font-size: 14.5px;
  font-weight: 500;
  color: var(--text-1);
}

.local-terms-manage-btn {
  flex-shrink: 0;
}

.watermark-controls {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.watermark-input-box {
  width: 100%;
  height: 34px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  backdrop-filter: blur(12px) saturate(135%);
  -webkit-backdrop-filter: blur(12px) saturate(135%);
  display: flex;
  align-items: center;
  gap: 8px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease;
}

.watermark-input-box:hover {
  border-color: var(--border-strong);
  background: var(--input-bg-hover);
}

.watermark-input-box:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 2px var(--brand-soft);
  background: var(--input-bg-focus);
}

.watermark-input-ico {
  font-size: 14px;
  color: var(--text-3);
  flex-shrink: 0;
}

.watermark-bare-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 13px;
  color: var(--text-1);
}

.watermark-bare-input::placeholder {
  color: var(--text-3);
}

.watermark-clear-btn {
  width: 22px;
  height: 22px;
  margin-inline-end: -3px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  color: var(--text-3);
  flex-shrink: 0;
  transition: color 0.14s ease;
}

.watermark-clear-btn:hover {
  color: var(--text-1);
}

.watermark-clear-btn i {
  font-size: 14px;
}

.watermark-control-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.watermark-subhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.watermark-sublabel {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
}

.watermark-subvalue {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand-ink);
}

.watermark-scale-row {
  position: relative;
  height: 26px;
  margin: 0 27px;
}

.watermark-scale-btn {
  position: absolute;
  top: 0;
  min-width: 36px;
  height: 26px;
  transform: translateX(-50%);
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 4px;
  padding: 2px 4px;
  cursor: pointer;
}

[dir="rtl"] .watermark-scale-btn {
  transform: translateX(50%);
}

.watermark-scale-tick {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--border-strong);
  transition: transform 0.14s ease, background-color 0.14s ease;
}

.watermark-scale-label {
  font-size: 10.5px;
  line-height: 1.1;
  white-space: nowrap;
  color: var(--text-3);
  transition: color 0.14s ease;
}

.watermark-scale-btn:hover .watermark-scale-tick {
  background: var(--text-3);
}

.watermark-scale-btn:hover .watermark-scale-label {
  color: var(--text-2);
}

.watermark-scale-btn.active .watermark-scale-tick {
  background: var(--brand);
  transform: scale(1.4);
}

.watermark-scale-btn.active .watermark-scale-label {
  color: var(--text-1);
  font-weight: 600;
}

.watermark-preview-card {
  width: 100%;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-main);
  overflow: hidden;
  user-select: none;
  display: flex;
  flex-direction: column;
}

.preview-day-header {
  height: 28px;
  display: grid;
  grid-template-columns: 34px repeat(4, minmax(0, 1fr));
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.preview-gutter-head {
  display: grid;
  place-items: center;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-2);
  border-inline-end: 1px solid var(--grid-line);
}

.preview-day-col {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-1);
  border-inline-end: 1px solid var(--grid-line);
}

.preview-day-col:last-child {
  border-inline-end: 0;
}

.preview-day-col.is-today {
  background: var(--brand);
  color: var(--brand-on);
  font-weight: 600;
  border-inline-end-color: transparent;
}

.preview-timetable-body {
  position: relative;
  display: grid;
  grid-template-columns: 34px repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(2, 62px);
}

.preview-bg-cells {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 34px;
  inset-inline-end: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(2, 62px);
  z-index: 0;
}

.preview-bg-cell {
  border-inline-end: 1px solid var(--grid-line);
  border-bottom: 1px solid var(--grid-line);
}

.watermark-preview-card.hide-lines .preview-day-header {
  border-bottom-color: transparent;
}

.watermark-preview-card.hide-lines .preview-gutter-head,
.watermark-preview-card.hide-lines .preview-day-col {
  border-inline-end-color: transparent;
}

.watermark-preview-card.hide-lines .preview-slot-cell {
  border-inline-end-color: transparent;
  border-bottom-color: transparent;
}

.preview-bg-cells.hide-lines .preview-bg-cell {
  border-inline-end-color: transparent;
  border-bottom-color: transparent;
}

.preview-bg-cell.col-last {
  border-inline-end: 0;
}

.preview-bg-cell.row-last {
  border-bottom: 0;
}

.preview-slot-cell {
  grid-column: 1;
  border-inline-end: 1px solid var(--grid-line);
  border-bottom: 1px solid var(--grid-line);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 2px 1px;
  z-index: 1;
}

.preview-slot-cell.row-last {
  border-bottom: 0;
}

.preview-slot-num {
  font-size: 10px;
  font-weight: 600;
  color: var(--text-2);
  line-height: 1.1;
}

.preview-slot-time {
  font-size: 8.5px;
  color: var(--text-3);
  line-height: 1.1;
  direction: ltr;
  unicode-bidi: isolate;
}

.preview-slot-num + .preview-slot-time {
  margin-top: 3px;
}

.preview-course-block {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  margin: 0;
  padding-block: 6px 5px;
  padding-inline: 8px 5px;
  border-radius: 0;
  border: 0;
  border-inline-start: 3px solid var(--c-accent);
  background: var(--c-bg);
  color: var(--c-ink);
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  align-items: flex-start;
  gap: 0;
  text-align: start;
  overflow: hidden;
}

.preview-course-block.with-lines {
  box-shadow: inset 0 -1px 0 var(--grid-line), inset -1px 0 0 var(--grid-line);
}

[dir="rtl"] .preview-course-block.with-lines {
  box-shadow: inset 0 -1px 0 var(--grid-line), inset 1px 0 0 var(--grid-line);
}

.preview-course-name {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.24;
  color: var(--c-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.preview-course-room {
  font-size: 10px;
  font-weight: 500;
  color: var(--c-ink);
  opacity: 0.78;
  line-height: 1.15;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.preview-course-teacher {
  font-size: 9.5px;
  color: var(--c-ink);
  opacity: 0.72;
  line-height: 1.15;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.preview-course-name + .preview-course-room {
  margin-top: 5px;
}

.preview-course-room + .preview-course-teacher {
  margin-top: 3px;
}

@container app (max-width: 599px) {
  .setting-section {
    padding: 15px 18px;
    gap: 12px;
  }
}
</style>
