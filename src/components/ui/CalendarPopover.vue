<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { formatDateOnly, parseDateOnly } from '@/domain/scheduleEngine';
import { isRtlLocale, toBcp47Locale } from '@/i18n';

interface DayCell {
  key: string;
  dateStr: string;
  dayNum: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
  isToday: boolean;
  isSelected: boolean;
  hasCourse: boolean;
  disabled: boolean;
}

interface CalendarWeekRow {
  key: string;
  weekNum: number | null;
  hasSelected: boolean;
  selectableDateStr: string | null;
  days: DayCell[];
}

const props = withDefaults(
  defineProps<{
    open: boolean;
    anchorEl: HTMLElement | null;
    modelValue: string;
    hasCourseOnDate?: (dateStr: string) => boolean;
    weekNumberForDate?: (dateStr: string) => number | null;
    weekStartDay?: 1 | 7;
    minDate?: string;
    maxDate?: string;
    ariaLabel?: string;
    zIndex?: number;
  }>(),
  {
    hasCourseOnDate: undefined,
    weekNumberForDate: undefined,
    weekStartDay: 1,
    minDate: '',
    maxDate: '',
    ariaLabel: '',
    zIndex: 90,
  }
);

function isDateDisabled(dateStr: string): boolean {
  if (props.minDate && dateStr < props.minDate) return true;
  if (props.maxDate && dateStr > props.maxDate) return true;
  return false;
}

const emit = defineEmits<{
  'update:modelValue': [value: string];
  close: [];
}>();

const WHEEL_COOLDOWN_MS = 300;
const SWIPE_THRESHOLD_PX = 42;

const { t, tm, locale } = useI18n();
const isRtl = computed(() => isRtlLocale(locale.value));
const panelRef = ref<HTMLElement | null>(null);
const panelStyle = ref<Record<string, string>>({});

const viewMode = ref<'days' | 'months'>('days');
const initialDate = parseDateOnly(props.modelValue) ?? new Date();
const displayYear = ref(initialDate.getFullYear());
const displayMonth = ref(initialDate.getMonth());
const todayStr = ref(formatDateOnly(new Date()));
const slideTransitionName = ref<'cal-slide-next' | 'cal-slide-prev'>('cal-slide-next');

let lastWheelAt = 0;
let touchStartX = 0;
let touchStartY = 0;

const monthFormatter = computed(
  () =>
    new Intl.DateTimeFormat(toBcp47Locale(locale.value), {
      month: 'short',
    })
);
const isSundayFirst = computed(() => props.weekStartDay === 7);
const weekdaysShort = computed(() => {
  const raw = tm('schedule.weekdaysShort') as string[];
  if (!isSundayFirst.value || raw.length !== 7) return raw;
  return [raw[6]!, ...raw.slice(0, 6)];
});
const showWeekColumn = computed(() => Boolean(props.weekNumberForDate));
const gridKey = computed(() => `${displayYear.value}-${displayMonth.value}`);

const headerLabel = computed(() => {
  if (viewMode.value === 'months') {
    return t('schedule.calendarYear', { year: displayYear.value });
  }
  const monthLabel =
    locale.value === 'zh-cn'
      ? String(displayMonth.value + 1)
      : monthFormatter.value.format(new Date(displayYear.value, displayMonth.value, 1));
  return t('schedule.calendarYearMonth', {
    year: displayYear.value,
    month: monthLabel,
  });
});

const monthOptions = computed(() => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, idx) => ({
    month: idx,
    label: monthFormatter.value.format(new Date(displayYear.value, idx, 1)),
    isCurrent: now.getFullYear() === displayYear.value && now.getMonth() === idx,
  }));
});

const calendarRows = computed<CalendarWeekRow[]>(() => {
  const firstOfMonth = new Date(displayYear.value, displayMonth.value, 1);
  const sundayFirst = isSundayFirst.value;
  const firstDayOffset = sundayFirst ? firstOfMonth.getDay() : (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(displayYear.value, displayMonth.value, 1 - firstDayOffset);

  const rows: CalendarWeekRow[] = [];
  for (let w = 0; w < 6; w++) {
    const days: DayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + w * 7 + d
      );
      const dateStr = formatDateOnly(dt);
      days.push({
        key: dateStr,
        dateStr,
        dayNum: dt.getDate(),
        inCurrentMonth:
          dt.getFullYear() === displayYear.value && dt.getMonth() === displayMonth.value,
        isWeekend: sundayFirst ? d === 0 || d === 6 : d >= 5,
        isToday: dateStr === todayStr.value,
        isSelected: dateStr === props.modelValue,
        hasCourse: props.hasCourseOnDate ? props.hasCourseOnDate(dateStr) : false,
        disabled: isDateDisabled(dateStr),
      });
    }
    const weekNum = props.weekNumberForDate
      ? props.weekNumberForDate(days[0].dateStr)
      : null;
    const selectableDateStr = days.find((day) => !day.disabled)?.dateStr ?? null;
    rows.push({
      key: `${displayYear.value}-${displayMonth.value}-row-${w}`,
      weekNum,
      hasSelected: days.some((day) => day.isSelected),
      selectableDateStr,
      days,
    });
  }
  return rows;
});

function updatePosition(): void {
  const anchor = props.anchorEl;
  if (!anchor || typeof window === 'undefined') return;
  const rect = anchor.getBoundingClientRect();
  const fallbackWidth = showWeekColumn.value ? 322 : 286;
  const panelW = panelRef.value?.offsetWidth || fallbackWidth;
  const panelH = panelRef.value?.offsetHeight || 356;

  const rawLeft = rect.left + rect.width / 2 - panelW / 2;
  const maxLeft = Math.max(10, window.innerWidth - panelW - 10);
  const left = Math.min(Math.max(10, rawLeft), maxLeft);

  const fitsBelow = rect.bottom + 8 + panelH <= window.innerHeight - 12;
  const top = fitsBelow ? rect.bottom + 8 : Math.max(12, rect.top - panelH - 8);

  panelStyle.value = {
    top: `${top}px`,
    left: `${left}px`,
    transformOrigin: fitsBelow ? 'top center' : 'bottom center',
  };
}

function handleClose(): void {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  const shouldRestoreFocus = Boolean(active && panelRef.value?.contains(active));
  emit('close');
  if (shouldRestoreFocus) {
    void nextTick(() => {
      props.anchorEl?.focus();
    });
  }
}

useEscapeClose(() => props.open, props.zIndex, handleClose);

let listenersAttached = false;

function attachListeners(): void {
  if (listenersAttached || typeof document === 'undefined') return;
  listenersAttached = true;
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', onScroll, true);
}

function detachListeners(): void {
  if (!listenersAttached || typeof document === 'undefined') return;
  listenersAttached = false;
  document.removeEventListener('pointerdown', onPointerDown);
  document.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('scroll', onScroll, true);
}

watch(
  () => props.open,
  (isOpen, wasOpen) => {
    if (isOpen !== wasOpen) {
      pauseBackdropTemporarily(240);
    }
  }
);

watch(
  () => [props.open, props.anchorEl] as const,
  async ([isOpen]) => {
    if (!isOpen) {
      detachListeners();
      return;
    }
    attachListeners();
    todayStr.value = formatDateOnly(new Date());
    const parsed = parseDateOnly(props.modelValue) ?? new Date();
    displayYear.value = parsed.getFullYear();
    displayMonth.value = parsed.getMonth();
    viewMode.value = 'days';

    updatePosition();
    await nextTick();
    updatePosition();
  },
  { immediate: true }
);

watch(viewMode, async () => {
  if (!props.open) return;
  await nextTick();
  updatePosition();
});

function shiftYear(delta: number): void {
  slideTransitionName.value = delta >= 0 ? 'cal-slide-next' : 'cal-slide-prev';
  displayYear.value += delta;
}

function shiftMonth(delta: number): void {
  slideTransitionName.value = delta >= 0 ? 'cal-slide-next' : 'cal-slide-prev';
  if (viewMode.value === 'months') {
    displayYear.value += delta;
    return;
  }
  const dt = new Date(displayYear.value, displayMonth.value + delta, 1);
  displayYear.value = dt.getFullYear();
  displayMonth.value = dt.getMonth();
}

function selectMonth(monthIdx: number): void {
  slideTransitionName.value = monthIdx >= displayMonth.value ? 'cal-slide-next' : 'cal-slide-prev';
  displayMonth.value = monthIdx;
  viewMode.value = 'days';
}

function selectDate(dateStr: string): void {
  if (isDateDisabled(dateStr)) return;
  emit('update:modelValue', dateStr);
  handleClose();
}

function moveSelectedDay(deltaDays: number): void {
  const base = parseDateOnly(props.modelValue) ?? new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
  const nextStr = formatDateOnly(next);
  if (isDateDisabled(nextStr)) return;
  const prevYM = displayYear.value * 12 + displayMonth.value;
  const nextYM = next.getFullYear() * 12 + next.getMonth();
  if (nextYM !== prevYM) {
    slideTransitionName.value = nextYM > prevYM ? 'cal-slide-next' : 'cal-slide-prev';
    displayYear.value = next.getFullYear();
    displayMonth.value = next.getMonth();
  }
  emit('update:modelValue', nextStr);
}

function selectToday(): void {
  selectDate(formatDateOnly(new Date()));
}

function onGridWheel(e: WheelEvent): void {
  const now = Date.now();
  const isHorizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
  const rawDelta = isHorizontal ? e.deltaX : e.deltaY;
  if (Math.abs(rawDelta) < 16 || now - lastWheelAt < WHEEL_COOLDOWN_MS) return;
  lastWheelAt = now;
  const delta = isHorizontal && isRtl.value ? -rawDelta : rawDelta;
  shiftMonth(delta > 0 ? 1 : -1);
}

function onGridTouchStart(e: TouchEvent): void {
  const touch = e.touches[0];
  if (!touch) return;
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
}

function onGridTouchEnd(e: TouchEvent): void {
  const touch = e.changedTouches[0];
  if (!touch) return;
  const dx = touch.clientX - touchStartX;
  const dy = touch.clientY - touchStartY;
  if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
    const dirSign = isRtl.value ? -1 : 1;
    shiftMonth(dx * dirSign < 0 ? 1 : -1);
  }
}

function onPointerDown(e: PointerEvent): void {
  if (!props.open) return;
  const target = e.target as Node | null;
  if (!target) return;
  if (target instanceof Element && target.closest('.custom-scrollbar-layer')) return;
  if (panelRef.value?.contains(target) || props.anchorEl?.contains(target)) return;
  emit('close');
}

function onKeyDown(e: KeyboardEvent): void {
  if (!props.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'PageUp' || e.key === '[') {
    e.preventDefault();
    shiftMonth(-1);
    return;
  }
  if (e.key === 'PageDown' || e.key === ']') {
    e.preventDefault();
    shiftMonth(1);
    return;
  }
  const hDir = isRtl.value ? -1 : 1;
  if (viewMode.value === 'months') {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      shiftYear(-hDir);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      shiftYear(hDir);
    }
    return;
  }
  if (e.key === 'Enter' && e.target === props.anchorEl) {
    e.preventDefault();
    handleClose();
    return;
  }
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    moveSelectedDay(-hDir);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    moveSelectedDay(hDir);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    moveSelectedDay(-7);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    moveSelectedDay(7);
  }
}

function onResize(): void {
  if (props.open) {
    updatePosition();
  }
}

function onScroll(e: Event): void {
  if (!props.open) return;
  const target = e.target as Node | null;
  if (target && (target === panelRef.value || panelRef.value?.contains(target))) return;
  emit('close');
}

onBeforeUnmount(() => {
  detachListeners();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="calendar-pop">
      <div
        v-if="open"
        ref="panelRef"
        class="calendar-popover"
        :class="{ 'has-week-col': showWeekColumn }"
        role="dialog"
        :aria-label="ariaLabel || t('schedule.selectDate')"
        :style="[panelStyle, { zIndex: String(zIndex) }]"
      >
        <div class="cal-header">
          <div class="cal-nav-group">
            <button
              v-if="viewMode === 'days'"
              type="button"
              class="cal-nav-btn"
              :aria-label="t('schedule.prevYear')"
              :title="t('schedule.prevYear')"
              @click="shiftYear(-1)"
            >
              <i class="ri-arrow-left-double-line"></i>
            </button>
            <button
              type="button"
              class="cal-nav-btn"
              :aria-label="viewMode === 'months' ? t('schedule.prevYear') : t('schedule.prevMonth')"
              :title="viewMode === 'months' ? t('schedule.prevYear') : t('schedule.prevMonth')"
              @click="shiftMonth(-1)"
            >
              <i class="ri-arrow-left-s-line"></i>
            </button>
          </div>

          <button
            type="button"
            class="cal-title-btn num"
            :aria-expanded="viewMode === 'months'"
            @click="viewMode = viewMode === 'days' ? 'months' : 'days'"
          >
            <span>{{ headerLabel }}</span>
            <i
              class="ri-arrow-down-s-line cal-title-caret"
              :class="{ 'is-months': viewMode === 'months' }"
            ></i>
          </button>

          <div class="cal-nav-group">
            <button
              type="button"
              class="cal-nav-btn"
              :aria-label="viewMode === 'months' ? t('schedule.nextYear') : t('schedule.nextMonth')"
              :title="viewMode === 'months' ? t('schedule.nextYear') : t('schedule.nextMonth')"
              @click="shiftMonth(1)"
            >
              <i class="ri-arrow-right-s-line"></i>
            </button>
            <button
              v-if="viewMode === 'days'"
              type="button"
              class="cal-nav-btn"
              :aria-label="t('schedule.nextYear')"
              :title="t('schedule.nextYear')"
              @click="shiftYear(1)"
            >
              <i class="ri-arrow-right-double-line"></i>
            </button>
          </div>
        </div>

        <div v-if="viewMode === 'months'" class="cal-months-viewport">
          <Transition :name="slideTransitionName" mode="out-in">
            <div :key="displayYear" class="cal-months-grid">
              <button
                v-for="m in monthOptions"
                :key="m.month"
                type="button"
                class="cal-month-btn num"
                :class="{
                  active: displayMonth === m.month,
                  'is-current': m.isCurrent,
                }"
                @click="selectMonth(m.month)"
              >
                {{ m.label }}
              </button>
            </div>
          </Transition>
        </div>

        <div
          v-else
          class="cal-days-section"
          @wheel.prevent="onGridWheel"
          @touchstart.passive="onGridTouchStart"
          @touchend.passive="onGridTouchEnd"
        >
          <div class="cal-weekdays" :class="{ 'with-week': showWeekColumn }">
            <span v-if="showWeekColumn" class="cal-week-head">{{ t('schedule.weekShort') }}</span>
            <span
              v-for="(wd, idx) in weekdaysShort"
              :key="wd"
              class="cal-weekday"
              :class="{ 'is-weekend': idx >= 5 }"
            >
              {{ wd }}
            </span>
          </div>

          <div class="cal-grid-viewport">
            <Transition :name="slideTransitionName" mode="out-in">
              <div :key="gridKey" class="cal-days-body">
                <div
                  v-for="row in calendarRows"
                  :key="row.key"
                  class="cal-week-row"
                  :class="{ 'with-week': showWeekColumn }"
                >
                  <div v-if="showWeekColumn" class="cal-week-cell">
                    <button
                      v-if="row.weekNum"
                      type="button"
                      class="cal-week-pill num"
                      :class="{ 'is-active': row.hasSelected }"
                      :disabled="!row.selectableDateStr"
                      @click="row.selectableDateStr && selectDate(row.selectableDateStr)"
                    >
                      {{ t('schedule.calendarWeekBadge', { n: row.weekNum }) }}
                    </button>
                    <span v-else class="cal-week-empty num">·</span>
                  </div>

                  <button
                    v-for="cell in row.days"
                    :key="cell.key"
                    type="button"
                    class="cal-day-btn num"
                    :class="{
                      'is-outside': !cell.inCurrentMonth,
                      'is-weekend': cell.isWeekend,
                      'is-today': cell.isToday,
                      'is-selected': cell.isSelected,
                      'has-course': cell.hasCourse,
                      'is-disabled': cell.disabled,
                    }"
                    :disabled="cell.disabled"
                    @click="selectDate(cell.dateStr)"
                  >
                    <span class="cal-day-num">{{ cell.dayNum }}</span>
                    <span v-if="cell.hasCourse" class="cal-course-dot" aria-hidden="true"></span>
                  </button>
                </div>
              </div>
            </Transition>
          </div>
        </div>

        <div class="cal-footer">
          <span v-if="props.hasCourseOnDate && viewMode === 'days'" class="cal-legend">
            <span class="cal-legend-dot" aria-hidden="true"></span>
            <span>{{ t('schedule.hasCourseLegend') }}</span>
          </span>
          <button
            type="button"
            class="cal-today-btn"
            :disabled="isDateDisabled(todayStr)"
            @click="selectToday"
          >
            {{ t('app.today') }}
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.calendar-popover {
  position: fixed;
  z-index: 90;
  width: min(286px, calc(100vw - 20px));
  max-height: calc(100dvh - 24px);
  overflow-y: auto;
  padding: 12px 12px 10px;
  border-radius: 16px;
  contain: layout style;
  border: 1px solid var(--border-strong);
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  box-shadow: var(--surface-popover-shadow);
  display: flex;
  flex-direction: column;
  gap: 8px;
  user-select: none;
}

.calendar-popover.has-week-col {
  width: min(322px, calc(100vw - 20px));
}

.cal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.cal-nav-group {
  display: flex;
  align-items: center;
  gap: 2px;
}

.cal-nav-btn {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  color: var(--text-2);
  font-size: 15px;
  transition: background-color 0.14s ease, color 0.14s ease, transform 0.1s ease;
}

.cal-nav-btn:hover {
  background: var(--surface-hover);
  color: var(--text-1);
}

.cal-nav-btn:active {
  transform: scale(0.92);
}

.cal-title-btn {
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  transition: background-color 0.14s ease, color 0.14s ease;
}

.cal-title-btn:hover {
  background: var(--surface-hover);
}

.cal-title-caret {
  font-size: 14px;
  color: var(--text-3);
  transition: transform 0.18s ease;
}

.cal-title-caret.is-months {
  transform: rotate(180deg);
}

.cal-months-viewport {
  overflow: hidden;
}

.cal-months-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 12px 4px 8px;
  border-top: 1px solid var(--border);
}

.cal-month-btn {
  width: 100%;
  height: 40px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  transition: background-color 0.14s ease, color 0.14s ease, transform 0.1s ease;
}

.cal-month-btn:hover {
  background: var(--surface-hover);
}

.cal-month-btn:active {
  transform: scale(0.95);
}

.cal-month-btn.is-current:not(.active) {
  background: var(--brand-softer);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  font-weight: 600;
}

.cal-month-btn.active {
  background: var(--brand);
  color: var(--brand-on);
  font-weight: 600;
  box-shadow: 0 3px 10px color-mix(in srgb, var(--brand) 32%, transparent);
}

.cal-days-section {
  display: flex;
  flex-direction: column;
}

.cal-weekdays,
.cal-week-row {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  align-items: center;
}

.cal-weekdays.with-week,
.cal-week-row.with-week {
  grid-template-columns: 38px repeat(7, minmax(0, 1fr));
}

.cal-weekdays {
  border-bottom: 1px solid var(--border);
}

.cal-week-head {
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-inline-end: 4px;
  padding-inline-end: 4px;
  border-inline-end: 1px solid var(--border);
  font-size: 11px;
  font-weight: 500;
  color: var(--text-3);
}

.cal-weekday {
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-2);
}

.cal-weekday.is-weekend {
  color: var(--text-3);
  opacity: 0.85;
}

.cal-grid-viewport {
  overflow: hidden;
}

.cal-days-body {
  display: flex;
  flex-direction: column;
}

.cal-week-row {
  height: 38px;
}

.cal-week-cell {
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-inline-end: 4px;
  padding-inline-end: 4px;
  border-inline-end: 1px solid var(--border);
}

.cal-week-pill {
  min-width: 22px;
  height: 22px;
  padding: 0 4px;
  white-space: nowrap;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-3);
  transition: background-color 0.14s ease, color 0.14s ease;
}

.cal-week-pill:hover {
  background: var(--surface-hover);
  color: var(--text-1);
}

.cal-week-pill.is-active {
  background: var(--brand-softer);
  color: var(--brand-ink);
  font-weight: 600;
}

.cal-week-pill:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.cal-week-pill:disabled:hover {
  background: transparent;
  color: var(--text-3);
}

.cal-week-empty {
  font-size: 11px;
  color: var(--text-3);
  opacity: 0.55;
}

.cal-day-btn {
  position: relative;
  width: 34px;
  height: 34px;
  margin: 0 auto;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  transition:
    background-color 0.14s ease,
    color 0.14s ease,
    border-color 0.14s ease,
    transform 0.1s ease;
}

.cal-day-btn:hover {
  background: var(--surface-hover);
}

.cal-day-btn:active {
  transform: scale(0.93);
}

.cal-day-btn.is-weekend:not(.is-selected):not(.is-today):not(.is-outside) {
  color: var(--text-2);
}

.cal-day-btn.is-outside {
  color: var(--text-3);
  opacity: 0.52;
}

.cal-day-btn.is-today:not(.is-selected) {
  background: var(--brand-softer);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  font-weight: 600;
}

.cal-day-btn.is-today:not(.is-selected):hover {
  background: var(--brand-soft);
}

.cal-day-btn.is-selected {
  background: var(--brand);
  color: var(--brand-on);
  font-weight: 600;
  box-shadow: 0 3px 10px color-mix(in srgb, var(--brand) 34%, transparent);
}

.cal-day-btn.is-selected.is-outside {
  opacity: 1;
}

.cal-day-btn.is-disabled {
  opacity: 0.28;
  cursor: not-allowed;
}

.cal-day-btn.is-disabled:hover {
  background: transparent;
}

.cal-day-btn.is-disabled:active {
  transform: none;
}

.cal-day-num {
  line-height: 1;
  transition: transform 0.12s ease;
}

.cal-day-btn.has-course .cal-day-num {
  transform: translateY(-2px);
}

.cal-course-dot {
  position: absolute;
  bottom: 4px;
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: var(--brand);
}

.cal-day-btn.is-selected .cal-course-dot {
  background: var(--brand-on);
}

.cal-footer {
  padding-top: 8px;
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cal-legend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--text-3);
  padding-inline-start: 4px;
}

.cal-legend-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--brand);
}

.cal-today-btn {
  margin-inline-start: auto;
  height: 26px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--brand-softer);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  font-size: 12px;
  font-weight: 600;
  transition: background-color 0.14s ease, transform 0.1s ease;
}

.cal-today-btn:hover {
  background: var(--brand-soft);
}

.cal-today-btn:active {
  transform: scale(0.95);
}

.cal-today-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.cal-today-btn:disabled:hover {
  background: var(--brand-softer);
}

.cal-today-btn:disabled:active {
  transform: none;
}

.calendar-pop-enter-active {
  will-change: transform, opacity;
  transition:
    opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
}

.calendar-pop-leave-active {
  will-change: transform, opacity;
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.calendar-pop-enter-from,
.calendar-pop-leave-to {
  opacity: 0;
  transform: translate3d(0, -4px, 0) scale(0.985);
}

.cal-slide-next-enter-active,
.cal-slide-next-leave-active,
.cal-slide-prev-enter-active,
.cal-slide-prev-leave-active {
  will-change: transform, opacity;
  transition:
    opacity 150ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
}

.cal-slide-next-enter-from {
  opacity: 0;
  transform: translate3d(14px, 0, 0);
}

.cal-slide-next-leave-to {
  opacity: 0;
  transform: translate3d(-14px, 0, 0);
}

.cal-slide-prev-enter-from {
  opacity: 0;
  transform: translate3d(-14px, 0, 0);
}

.cal-slide-prev-leave-to {
  opacity: 0;
  transform: translate3d(14px, 0, 0);
}

[dir="rtl"] .cal-slide-next-enter-from,
[dir="rtl"] .cal-slide-prev-leave-to {
  transform: translate3d(-14px, 0, 0);
}

[dir="rtl"] .cal-slide-next-leave-to,
[dir="rtl"] .cal-slide-prev-enter-from {
  transform: translate3d(14px, 0, 0);
}
</style>
