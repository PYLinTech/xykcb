<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { isRtlLocale } from '@/i18n';
import LiquidGlassFilter from './LiquidGlassFilter.vue';
import { supportsSvgBackdropFilter, type OpticalFilterConfig } from './opticalEngine';

export interface SliderStop {
  key: string;
  label: string;
  dotColor?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    stops: SliderStop[];
    trackGradient?: string;
    ariaLabel?: string;
    showStops?: boolean;
    showDragIndicator?: boolean;
  }>(),
  {
    trackGradient: '',
    ariaLabel: '',
    showStops: true,
    showDragIndicator: false,
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

// small preset geometry
const THUMB_W = 54;
const THUMB_H = 36;
const RADIUS = 18;
const BEZEL_W = 16; // strictly < radius (18)
const SCALE_REST = 0.6;
const SCALE_DRAG = 1;
const TRACK_INSET = (THUMB_W * (1 - SCALE_REST)) / 2; // 10.8

const sliderFilterConfig: OpticalFilterConfig = {
  width: THUMB_W,
  height: THUMB_H,
  radius: RADIUS,
  bezelWidth: BEZEL_W,
  glassThickness: 30,
  refractiveIndex: 1.45,
  bezelType: 'convex_squircle',
  blur: 0,
  specularOpacity: 0.4,
  specularSaturation: 7,
};

const INDICATOR_PILL_H = 28;
const INDICATOR_TAIL_H = 6;
const INDICATOR_TOTAL_H = INDICATOR_PILL_H + INDICATOR_TAIL_H;
const INDICATOR_MIN_W = 58;

const wrapRef = ref<HTMLElement | null>(null);
const filterRef = ref<InstanceType<typeof LiquidGlassFilter> | null>(null);
const indicatorElRef = ref<HTMLElement | null>(null);

const sliderWidth = ref(0);
const thumbX = ref(0);
const indicatorWidth = ref(INDICATOR_MIN_W);
const isDragging = ref(false);
const isSnapping = ref(false);
const isKeyStepping = ref(false);

let startX = 0;
let startThumbX = 0;
let resizeObserver: ResizeObserver | null = null;
let keyIndicatorTimer: ReturnType<typeof setTimeout> | null = null;

const maxIdx = computed(() => Math.max(1, props.stops.length - 1));
const currentIdx = computed(() => {
  const idx = props.stops.findIndex((s) => s.key === props.modelValue);
  return idx >= 0 ? idx : 0;
});
const currentStop = computed(() => props.stops[currentIdx.value] || props.stops[0]);
const indicatorVisible = computed(
  () => props.showDragIndicator && (isDragging.value || isKeyStepping.value)
);
const indicatorStop = computed(() => {
  if (isDragging.value && range.value > 0 && props.stops.length > 0) {
    const idx = Math.max(
      0,
      Math.min(props.stops.length - 1, Math.round((thumbX.value / range.value) * maxIdx.value))
    );
    return props.stops[idx] || currentStop.value;
  }
  return currentStop.value;
});

function buildIndicatorPath(width: number, inset: number): string {
  const l = inset;
  const r = width - inset;
  const t = inset;
  const b = INDICATOR_PILL_H - inset;
  const rad = (b - t) / 2;
  const cx = width / 2;
  const tipY = INDICATOR_TOTAL_H - inset;
  const hw = Math.min(9.5, Math.max(5, (r - l) / 2 - rad - 1));
  const c1 = hw * 0.52;
  const c2 = hw * 0.18;
  const f = (n: number) => Number(n.toFixed(2));
  return [
    `M ${f(l + rad)} ${f(t)}`,
    `L ${f(r - rad)} ${f(t)}`,
    `A ${f(rad)} ${f(rad)} 0 0 1 ${f(r - rad)} ${f(b)}`,
    `L ${f(cx + hw)} ${f(b)}`,
    `C ${f(cx + c1)} ${f(b)} ${f(cx + c2)} ${f(tipY)} ${f(cx)} ${f(tipY)}`,
    `C ${f(cx - c2)} ${f(tipY)} ${f(cx - c1)} ${f(b)} ${f(cx - hw)} ${f(b)}`,
    `L ${f(l + rad)} ${f(b)}`,
    `A ${f(rad)} ${f(rad)} 0 0 1 ${f(l + rad)} ${f(t)}`,
    'Z',
  ].join(' ');
}

const indicatorClipPath = computed(() => `path('${buildIndicatorPath(indicatorWidth.value, 0)}')`);
const indicatorStrokePath = computed(() => buildIndicatorPath(indicatorWidth.value, 0.5));

function syncIndicatorWidth(el?: Element | null): void {
  const target = (el as HTMLElement | null) || indicatorElRef.value;
  if (target && target.offsetWidth > 0) {
    indicatorWidth.value = Math.max(INDICATOR_MIN_W, target.offsetWidth);
  }
}
const range = computed(() => Math.max(0, sliderWidth.value - THUMB_W));
const useSvgBackdrop = supportsSvgBackdropFilter();
const { locale } = useI18n();
const isRtl = computed(() => isRtlLocale(locale.value));

const logicalThumbCenter = computed(() => {
  const clamped = Math.max(0, Math.min(range.value, thumbX.value));
  return clamped + THUMB_W / 2;
});

const thumbLeft = computed(() =>
  isRtl.value ? sliderWidth.value - logicalThumbCenter.value : logicalThumbCenter.value
);

const fillWidth = computed(() => {
  if (sliderWidth.value <= 0) return 0;
  return Math.max(0, logicalThumbCenter.value - TRACK_INSET);
});

const resolvedTrackGradient = computed(() => {
  if (!props.trackGradient) return '';
  if (!isRtl.value) return props.trackGradient;
  return props.trackGradient.replace(/\b90deg\b/g, '270deg').replace(/\bto right\b/g, 'to left');
});

const thumbStyle = computed(() => {
  const scale = isDragging.value ? SCALE_DRAG : SCALE_REST;
  const bgOpacity = isDragging.value ? 0.1 : 1;
  const fid = filterRef.value?.filterId;
  const backdrop =
    useSvgBackdrop && fid
      ? `url(#${fid})`
      : 'blur(8px) saturate(190%) brightness(1.05)';
  return {
    left: `${thumbLeft.value}px`,
    transform: `translate(-50%, -50%) scale(${scale})`,
    backgroundColor: `rgba(255, 255, 255, ${bgOpacity})`,
    boxShadow: isDragging.value
      ? '0 4px 18px rgba(0,0,0,0.16), inset 2px 6px 18px rgba(0,0,0,0.10), inset -2px -6px 18px rgba(255,255,255,0.28)'
      : '0 2px 8px rgba(0,0,0,0.18), 0 0.5px 1.5px rgba(0,0,0,0.10)',
    backdropFilter: backdrop,
    WebkitBackdropFilter: backdrop,
  };
});

function layout(animate = false): void {
  const w = wrapRef.value?.clientWidth || 0;
  if (w > 0) {
    sliderWidth.value = w;
    const r = Math.max(0, w - THUMB_W);
    if (!isDragging.value) {
      isSnapping.value = animate;
      thumbX.value = (currentIdx.value / maxIdx.value) * r;
    } else {
      thumbX.value = Math.max(0, Math.min(r, thumbX.value));
    }
  }
}

function emitClosestStop(): void {
  if (range.value <= 0 || props.stops.length === 0) return;
  const idx = Math.max(
    0,
    Math.min(props.stops.length - 1, Math.round((thumbX.value / range.value) * maxIdx.value))
  );
  const stop = props.stops[idx];
  if (stop && stop.key !== props.modelValue) {
    emit('update:modelValue', stop.key);
  }
}

function extractX(e: MouseEvent | TouchEvent): number | undefined {
  if ('touches' in e && e.touches.length > 0) return e.touches[0].clientX;
  if ('changedTouches' in e && e.changedTouches.length > 0) return e.changedTouches[0].clientX;
  if ('clientX' in e && typeof e.clientX === 'number') return e.clientX;
  return undefined;
}

function removeWindowListeners(): void {
  window.removeEventListener('mousemove', onMove);
  window.removeEventListener('touchmove', onMove);
  window.removeEventListener('mouseup', onUp);
  window.removeEventListener('touchend', onUp);
  window.removeEventListener('touchcancel', onUp);
  window.removeEventListener('blur', onUp);
}

function onMove(e: MouseEvent | TouchEvent): void {
  if (!isDragging.value) return;
  const clientX = extractX(e);
  if (typeof clientX !== 'number') return;

  const delta = isRtl.value ? startX - clientX : clientX - startX;
  thumbX.value = Math.max(0, Math.min(range.value, startThumbX + delta));
  emitClosestStop();
}

function onUp(): void {
  if (!isDragging.value) return;
  isDragging.value = false;
  removeWindowListeners();
  isSnapping.value = sliderWidth.value > 0;
  thumbX.value = (currentIdx.value / maxIdx.value) * range.value;
}

function clearKeyIndicatorTimer(): void {
  if (keyIndicatorTimer) {
    clearTimeout(keyIndicatorTimer);
    keyIndicatorTimer = null;
  }
}

function beginDrag(clientX: number | undefined, fromTrack: boolean): void {
  if (typeof clientX !== 'number') return;
  clearKeyIndicatorTimer();
  isKeyStepping.value = false;
  const liveW = wrapRef.value?.clientWidth || 0;
  if (liveW > 0) sliderWidth.value = liveW;
  if (fromTrack && wrapRef.value) {
    const rect = wrapRef.value.getBoundingClientRect();
    const offsetFromStart = isRtl.value ? rect.right - clientX : clientX - rect.left;
    thumbX.value = Math.max(0, Math.min(range.value, offsetFromStart - THUMB_W / 2));
    emitClosestStop();
  }
  isSnapping.value = false;
  isDragging.value = true;
  startX = clientX;
  startThumbX = thumbX.value;

  window.addEventListener('mousemove', onMove);
  window.addEventListener('touchmove', onMove, { passive: true });
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchend', onUp);
  window.addEventListener('touchcancel', onUp);
  window.addEventListener('blur', onUp);
}

function onStopClick(stop: SliderStop): void {
  if (stop.key === props.modelValue) return;
  isSnapping.value = true;
  emit('update:modelValue', stop.key);
}

function onKeydown(e: KeyboardEvent): void {
  let nextIdx = currentIdx.value;
  if (e.key === 'ArrowLeft') {
    nextIdx = isRtl.value
      ? Math.min(props.stops.length - 1, currentIdx.value + 1)
      : Math.max(0, currentIdx.value - 1);
  } else if (e.key === 'ArrowRight') {
    nextIdx = isRtl.value
      ? Math.max(0, currentIdx.value - 1)
      : Math.min(props.stops.length - 1, currentIdx.value + 1);
  } else if (e.key === 'ArrowDown') {
    nextIdx = Math.max(0, currentIdx.value - 1);
  } else if (e.key === 'ArrowUp') {
    nextIdx = Math.min(props.stops.length - 1, currentIdx.value + 1);
  } else if (e.key === 'Home') {
    nextIdx = 0;
  } else if (e.key === 'End') {
    nextIdx = props.stops.length - 1;
  } else {
    return;
  }
  e.preventDefault();
  if (props.showDragIndicator) {
    clearKeyIndicatorTimer();
    isKeyStepping.value = true;
    keyIndicatorTimer = setTimeout(() => {
      isKeyStepping.value = false;
      keyIndicatorTimer = null;
    }, 650);
  }
  const stop = props.stops[nextIdx];
  if (stop && stop.key !== props.modelValue) {
    isSnapping.value = true;
    emit('update:modelValue', stop.key);
  }
}

watch(
  () => [props.modelValue, props.stops.length],
  () => {
    if (!isDragging.value) {
      layout(true);
    }
  }
);

watch(isRtl, () => {
  layout(false);
});

watch(
  () => indicatorStop.value?.label,
  () => {
    if (indicatorVisible.value) {
      nextTick(() => syncIndicatorWidth());
    }
  }
);

onMounted(() => {
  layout(false);
  nextTick(() => layout(false));
  if (typeof ResizeObserver !== 'undefined' && wrapRef.value) {
    resizeObserver = new ResizeObserver(() => layout(false));
    resizeObserver.observe(wrapRef.value);
  }
});

onBeforeUnmount(() => {
  clearKeyIndicatorTimer();
  removeWindowListeners();
  resizeObserver?.disconnect();
});
</script>

<template>
  <div class="brand-slider-wrap">
    <LiquidGlassFilter
      ref="filterRef"
      :config="sliderFilterConfig"
      :scale-ratio="isDragging ? 0.9 : 0.4"
    />
    <div
      ref="wrapRef"
      class="vlg-slider"
      role="slider"
      tabindex="0"
      :aria-label="ariaLabel"
      aria-valuemin="0"
      :aria-valuemax="Math.max(0, stops.length - 1)"
      :aria-valuenow="currentIdx"
      :aria-valuetext="currentStop?.label"
      @keydown="onKeydown"
    >
      <div
        class="vlg-slider-track"
        :class="{ 'vlg-slider-track-neutral': !trackGradient }"
        @mousedown.prevent="beginDrag(extractX($event), true)"
        @touchstart.prevent="beginDrag(extractX($event), true)"
      >
        <div
          v-if="trackGradient"
          class="vlg-slider-track-bg"
          :style="{ background: resolvedTrackGradient }"
        ></div>
        <div
          v-else
          class="vlg-slider-fill"
          :class="{ 'is-snapping': isSnapping && !isDragging }"
          :style="{ width: `${fillWidth}px` }"
        ></div>
      </div>

      <div
        class="vlg-slider-thumb"
        :class="{
          'is-snapping': isSnapping && !isDragging,
          'is-dragging': isDragging,
        }"
        :style="thumbStyle"
        @mousedown.prevent.stop="beginDrag(extractX($event), false)"
        @touchstart.prevent.stop="beginDrag(extractX($event), false)"
      ></div>

      <div
        v-if="showDragIndicator"
        class="vlg-slider-indicator-pos"
        :class="{ 'is-snapping': isSnapping && !isDragging }"
        :style="{ left: `${thumbLeft}px` }"
        aria-hidden="true"
      >
        <Transition
          name="vlg-indicator-pop"
          @before-enter="syncIndicatorWidth"
          @enter="syncIndicatorWidth"
        >
          <div
            v-if="indicatorVisible && indicatorStop"
            ref="indicatorElRef"
            class="vlg-slider-indicator"
          >
            <div
              class="vlg-indicator-glass"
              :style="{ clipPath: indicatorClipPath, WebkitClipPath: indicatorClipPath }"
            ></div>
            <svg
              class="vlg-indicator-svg"
              :viewBox="`0 0 ${indicatorWidth} ${INDICATOR_TOTAL_H}`"
              preserveAspectRatio="none"
            >
              <path class="vlg-indicator-path" :d="indicatorStrokePath" />
            </svg>
            <span class="vlg-indicator-label num">{{ indicatorStop.label }}</span>
          </div>
        </Transition>
      </div>
    </div>

    <div v-if="showStops" class="brand-slider-stops">
      <button
        v-for="stop in stops"
        :key="stop.key"
        type="button"
        class="brand-stop-btn"
        :class="{ active: stop.key === modelValue }"
        @click="onStopClick(stop)"
      >
        <span
          v-if="stop.dotColor"
          class="brand-stop-dot"
          :style="{ background: stop.dotColor }"
        ></span>
        <span v-else class="slider-stop-tick"></span>
        <span class="brand-stop-name">{{ stop.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.brand-slider-wrap {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.vlg-slider {
  position: relative;
  width: 100%;
  height: 36px;
  user-select: none;
  touch-action: none;
  outline: none;
}

.vlg-slider:focus-visible .vlg-slider-track {
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.vlg-slider-track {
  position: absolute;
  top: 13px;
  left: 10.8px;
  right: 10.8px;
  height: 10px;
  border-radius: 5px;
  cursor: pointer;
  overflow: hidden;
  box-shadow:
    inset 0 1px 2px rgba(15, 23, 42, 0.14),
    inset 0 0 0 0.75px rgba(15, 23, 42, 0.08);
}

[data-theme="dark"] .vlg-slider-track {
  box-shadow:
    inset 0 1px 2px rgba(0, 0, 0, 0.34),
    inset 0 0 0 0.75px rgba(255, 255, 255, 0.14);
}

.vlg-slider-track-bg {
  width: 100%;
  height: 100%;
  border-radius: inherit;
}

.vlg-slider-track-neutral {
  background: rgba(137, 137, 143, 0.24);
}

[data-theme="dark"] .vlg-slider-track-neutral {
  background: rgba(255, 255, 255, 0.16);
}

.vlg-slider-fill {
  position: absolute;
  top: 0;
  inset-inline-start: 0;
  height: 100%;
  border-radius: inherit;
  background: var(--brand);
}

.vlg-slider-fill.is-snapping {
  transition: width 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.vlg-slider-thumb {
  position: absolute;
  top: 50%;
  width: 54px;
  height: 36px;
  border-radius: 18px;
  cursor: grab;
  transform-origin: center center;
  transition:
    transform 0.15s ease-out,
    background-color 0.12s ease,
    box-shadow 0.12s ease;
}

.vlg-slider-thumb.is-snapping {
  transition:
    left 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.15s ease-out,
    background-color 0.12s ease,
    box-shadow 0.12s ease;
}

.vlg-slider-thumb.is-dragging {
  cursor: grabbing;
}

.vlg-slider-indicator-pos {
  position: absolute;
  bottom: calc(100% + 5px);
  transform: translateX(-50%);
  pointer-events: none;
  z-index: 12;
}

.vlg-slider-indicator-pos.is-snapping {
  transition: left 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.vlg-slider-indicator {
  position: relative;
  min-width: 58px;
  height: 34px;
  padding-bottom: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform-origin: center bottom;
}

.vlg-indicator-glass {
  position: absolute;
  inset: 0;
  backdrop-filter: blur(18px) saturate(165%);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  pointer-events: none;
  z-index: 0;
}

.vlg-indicator-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  z-index: 1;
  filter:
    drop-shadow(0 6px 16px rgba(15, 23, 42, 0.14))
    drop-shadow(0 1.5px 3px rgba(15, 23, 42, 0.08));
}

[data-theme="dark"] .vlg-indicator-svg {
  filter:
    drop-shadow(0 8px 20px rgba(0, 0, 0, 0.48))
    drop-shadow(0 2px 5px rgba(0, 0, 0, 0.30));
}

.vlg-indicator-path {
  fill: color-mix(in srgb, var(--brand) 6%, var(--surface-elevated));
  stroke: var(--brand-border);
  stroke-width: 1;
}

.vlg-indicator-label {
  position: relative;
  z-index: 2;
  height: 28px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--brand-ink);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}

.vlg-indicator-pop-enter-active {
  transition:
    opacity 0.14s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
}

.vlg-indicator-pop-leave-active {
  transition: opacity 0.14s ease, transform 0.14s ease;
}

.vlg-indicator-pop-enter-from,
.vlg-indicator-pop-leave-to {
  opacity: 0;
  transform: translateY(5px) scale(0.9);
}

.brand-slider-stops {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 0 27px;
}

.brand-stop-btn {
  width: 0;
  overflow: visible;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 2px 0;
  color: var(--text-3);
  transition: color 0.14s ease;
}

.brand-stop-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  opacity: 0.75;
  transition: transform 0.14s ease, opacity 0.14s ease;
}

.slider-stop-tick {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--border-strong);
  transition: transform 0.14s ease, background-color 0.14s ease;
}

.brand-stop-name {
  font-size: 10.5px;
  line-height: 1.1;
  white-space: nowrap;
}

.brand-stop-btn:hover .brand-stop-dot {
  opacity: 1;
}

.brand-stop-btn.active .brand-stop-dot {
  transform: scale(1.35);
  opacity: 1;
}

.brand-stop-btn:hover .slider-stop-tick {
  background: var(--text-3);
}

.brand-stop-btn.active .slider-stop-tick {
  background: var(--brand);
  transform: scale(1.4);
}

.brand-stop-btn.active .brand-stop-name {
  color: var(--text-1);
  font-weight: 600;
}

@container app (max-width: 599px) {
  .brand-stop-name {
    font-size: 9.5px;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .vlg-slider-thumb,
  .vlg-indicator-glass {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }

  .vlg-indicator-path {
    fill: var(--bar-bg);
  }
}
</style>
