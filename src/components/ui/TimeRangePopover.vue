<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { centerChildInScrollContainer } from '@/utils/scrollCenter';

const props = withDefaults(
  defineProps<{
    open: boolean;
    anchorEl: HTMLElement | null;
    start: string;
    end: string;
    title?: string;
    zIndex?: number;
  }>(),
  {
    title: '',
    zIndex: 120,
  }
);

const emit = defineEmits<{
  confirm: [payload: { start: string; end: string }];
  close: [];
}>();

const { t } = useI18n();
const panelRef = ref<HTMLElement | null>(null);
const hoursColRef = ref<HTMLElement | null>(null);
const minsColRef = ref<HTMLElement | null>(null);
const panelStyle = ref<Record<string, string>>({});

const activeField = ref<'start' | 'end'>('start');
const draftStart = ref('08:00');
const draftEnd = ref('08:45');

const HOURS = Array.from({ length: 24 }, (_, idx) => String(idx).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, idx) => String(idx).padStart(2, '0'));

function parseHHMM(val: string, fallback: string): [string, string] {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((val || '').trim());
  if (m) return [m[1]!, m[2]!];
  const fm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(fallback);
  return fm ? [fm[1]!, fm[2]!] : ['08', '00'];
}

function toMinutes(val: string): number {
  const [h, m] = parseHHMM(val, '08:00');
  return Number(h) * 60 + Number(m);
}

function minutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

const activeValue = computed(() => (activeField.value === 'start' ? draftStart.value : draftEnd.value));
const activeHour = computed(() => parseHHMM(activeValue.value, '08:00')[0]);
const activeMinute = computed(() => parseHHMM(activeValue.value, '08:00')[1]);

const durationMinutes = computed(() => toMinutes(draftEnd.value) - toMinutes(draftStart.value));
const isRangeValid = computed(() => durationMinutes.value > 0);

function scrollSelectedIntoView(): void {
  const scrollCol = (container: HTMLElement | null) => {
    if (!container) return;
    centerChildInScrollContainer(container, container.querySelector<HTMLElement>('.tp-cell.active'));
  };
  scrollCol(hoursColRef.value);
  scrollCol(minsColRef.value);
}

function setHour(hh: string): void {
  const [, mm] = parseHHMM(activeValue.value, '08:00');
  const nextVal = `${hh}:${mm}`;
  if (activeField.value === 'start') {
    const prevDiff = Math.max(15, toMinutes(draftEnd.value) - toMinutes(draftStart.value));
    draftStart.value = nextVal;
    if (toMinutes(draftEnd.value) <= toMinutes(nextVal)) {
      draftEnd.value = minutesToHHMM(toMinutes(nextVal) + prevDiff);
    }
  } else {
    draftEnd.value = nextVal;
  }
}

function setMinute(mm: string): void {
  const [hh] = parseHHMM(activeValue.value, '08:00');
  const nextVal = `${hh}:${mm}`;
  if (activeField.value === 'start') {
    const prevDiff = Math.max(15, toMinutes(draftEnd.value) - toMinutes(draftStart.value));
    draftStart.value = nextVal;
    if (toMinutes(draftEnd.value) <= toMinutes(nextVal)) {
      draftEnd.value = minutesToHHMM(toMinutes(nextVal) + prevDiff);
    }
  } else {
    draftEnd.value = nextVal;
  }
}

function updatePosition(): void {
  const anchor = props.anchorEl;
  if (!anchor || typeof window === 'undefined') return;
  const rect = anchor.getBoundingClientRect();
  const panelW = panelRef.value?.offsetWidth || 276;
  const panelH = panelRef.value?.offsetHeight || 310;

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

function restoreFocusIfInside(): void {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active && panelRef.value?.contains(active)) {
    void nextTick(() => {
      props.anchorEl?.focus();
    });
  }
}

function handleClose(): void {
  restoreFocusIfInside();
  emit('close');
}

function handleConfirm(): void {
  if (!isRangeValid.value) return;
  restoreFocusIfInside();
  emit('confirm', {
    start: draftStart.value,
    end: draftEnd.value,
  });
}

useEscapeClose(() => props.open, props.zIndex, handleClose);

let listenersAttached = false;

function onPointerDown(e: PointerEvent): void {
  if (!props.open) return;
  const target = e.target as Node | null;
  if (!target) return;
  if (target instanceof Element && target.closest('.custom-scrollbar-layer')) return;
  if (panelRef.value?.contains(target) || props.anchorEl?.contains(target)) return;
  emit('close');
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

function attachListeners(): void {
  if (listenersAttached || typeof document === 'undefined') return;
  listenersAttached = true;
  document.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', onScroll, true);
}

function detachListeners(): void {
  if (!listenersAttached || typeof document === 'undefined') return;
  listenersAttached = false;
  document.removeEventListener('pointerdown', onPointerDown);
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
    const [sh, sm] = parseHHMM(props.start, '08:00');
    const [eh, em] = parseHHMM(props.end, '08:45');
    draftStart.value = `${sh}:${sm}`;
    draftEnd.value = `${eh}:${em}`;
    activeField.value = 'start';
    attachListeners();

    updatePosition();
    await nextTick();
    updatePosition();
    scrollSelectedIntoView();
  },
  { immediate: true }
);

watch(activeField, async () => {
  if (!props.open) return;
  await nextTick();
  scrollSelectedIntoView();
});

onBeforeUnmount(() => {
  detachListeners();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="time-pop">
      <div
        v-if="open"
        ref="panelRef"
        class="time-range-popover"
        role="dialog"
        :aria-label="title || t('schedule.localTerms.timeStartLabel')"
        :style="[panelStyle, { zIndex: String(zIndex) }]"
      >
        <div class="tp-top-row">
          <span v-if="title" class="tp-title">{{ title }}</span>
          <span class="tp-duration-pill num" :class="{ invalid: !isRangeValid }">
            {{
              isRangeValid
                ? t('schedule.localTerms.durationMinutes', { n: durationMinutes })
                : t('schedule.localTerms.invalidSlotTimes')
            }}
          </span>
        </div>

        <div class="tp-field-tabs">
          <button
            type="button"
            class="tp-field-tab"
            :class="{ active: activeField === 'start' }"
            @click="activeField = 'start'"
          >
            <span class="tp-tab-label">{{ t('schedule.localTerms.timeStartLabel') }}</span>
            <span class="tp-tab-value num">{{ draftStart }}</span>
          </button>
          <span class="tp-tab-arrow">-</span>
          <button
            type="button"
            class="tp-field-tab"
            :class="{ active: activeField === 'end' }"
            @click="activeField = 'end'"
          >
            <span class="tp-tab-label">{{ t('schedule.localTerms.timeEndLabel') }}</span>
            <span class="tp-tab-value num" :class="{ invalid: !isRangeValid }">{{ draftEnd }}</span>
          </button>
        </div>

        <div class="tp-columns">
          <div class="tp-col-wrap">
            <div class="tp-col-head">{{ t('schedule.localTerms.hourUnit') }}</div>
            <div ref="hoursColRef" class="tp-col-scroll" data-no-scrollbar>
              <button
                v-for="hh in HOURS"
                :key="hh"
                type="button"
                class="tp-cell num"
                :class="{ active: hh === activeHour }"
                @click="setHour(hh)"
              >
                {{ hh }}
              </button>
            </div>
          </div>

          <div class="tp-col-divider" aria-hidden="true"></div>

          <div class="tp-col-wrap">
            <div class="tp-col-head">{{ t('schedule.localTerms.minuteUnit') }}</div>
            <div ref="minsColRef" class="tp-col-scroll" data-no-scrollbar>
              <button
                v-for="mm in MINUTES"
                :key="mm"
                type="button"
                class="tp-cell num"
                :class="{ active: mm === activeMinute }"
                @click="setMinute(mm)"
              >
                {{ mm }}
              </button>
            </div>
          </div>
        </div>

        <div class="tp-footer">
          <button type="button" class="pill-btn tp-footer-btn" @click="handleClose">
            {{ t('app.cancel') }}
          </button>
          <button
            type="button"
            class="pill-btn tp-footer-btn primary"
            :disabled="!isRangeValid"
            @click="handleConfirm"
          >
            {{ t('schedule.localTerms.confirmTimeBtn') }}
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.time-range-popover {
  position: fixed;
  width: min(276px, calc(100vw - 20px));
  max-height: calc(100dvh - 24px);
  padding: 12px;
  border-radius: 16px;
  contain: layout style;
  border: 1px solid var(--border-strong);
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  box-shadow: var(--surface-popover-shadow);
  display: flex;
  flex-direction: column;
  gap: 10px;
  user-select: none;
}

.tp-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tp-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-1);
}

.tp-duration-pill {
  margin-inline-start: auto;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  font-size: 11px;
  font-weight: 600;
}

.tp-duration-pill.invalid {
  background: var(--status-danger-soft);
  border-color: var(--status-danger);
  color: var(--status-danger);
}

.tp-field-tabs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 6px;
}

.tp-field-tab {
  padding: 6px 8px;
  border-radius: 11px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.tp-field-tab.active {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.tp-tab-label {
  font-size: 10.5px;
  color: var(--text-3);
}

.tp-field-tab.active .tp-tab-label {
  color: var(--brand-ink);
}

.tp-tab-value {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-1);
}

.tp-tab-value.invalid {
  color: var(--status-danger);
}

.tp-tab-arrow {
  color: var(--text-3);
  font-size: 12px;
}

.tp-columns {
  direction: ltr;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
  gap: 6px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  padding: 6px;
}

.tp-col-wrap {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  min-width: 0;
}

.tp-col-head {
  width: 100%;
  text-align: center;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--text-3);
}

.tp-col-divider {
  width: 1px;
  background: var(--border);
}

.tp-col-scroll {
  position: relative;
  width: 100%;
  height: 156px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 0;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.tp-col-scroll::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

.tp-cell {
  width: 100%;
  height: 28px;
  flex-shrink: 0;
  border-radius: 8px;
  font-size: 13px;
  color: var(--text-2);
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.tp-cell:hover {
  background: var(--surface-hover);
  color: var(--text-1);
}

.tp-cell.active {
  background: var(--brand);
  color: var(--brand-on);
  font-weight: 600;
}

.tp-footer {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.tp-footer-btn {
  width: 100%;
  justify-content: center;
}

.tp-footer-btn.primary {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--brand-on);
}

.tp-footer-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.time-pop-enter-active,
.time-pop-leave-active {
  will-change: transform, opacity;
  transition: opacity 0.16s ease, transform 0.18s var(--ease-out);
}

.time-pop-enter-from,
.time-pop-leave-to {
  opacity: 0;
  transform: translate3d(0, 0, 0) scale(0.95);
}
</style>
