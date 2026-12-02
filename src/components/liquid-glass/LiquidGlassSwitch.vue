<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { isRtlLocale } from '@/i18n';
import LiquidGlassFilter from './LiquidGlassFilter.vue';
import {
  rubberBand,
  supportsSvgBackdropFilter,
  type OpticalFilterConfig,
} from './opticalEngine';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    activeColorHex?: string;
    ariaLabel?: string;
  }>(),
  {
    activeColorHex: '#34c759',
    ariaLabel: '',
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const THUMB_REST_SCALE = 0.65;
const THUMB_ACTIVE_SCALE = 0.9;

const geom = computed(() => {
  const base = {
    sliderW: 48,
    sliderH: 22,
    thumbW: 42,
    thumbH: 28,
    bezelWidth: 6,
    glassThickness: 8,
  };
  const restOffset = ((1 - THUMB_REST_SCALE) * base.thumbW) / 2;
  const travel = base.sliderW - base.sliderH - (base.thumbW - base.thumbH) * THUMB_REST_SCALE;
  const marginLeft = -restOffset + (base.sliderH - base.thumbH * THUMB_REST_SCALE) / 2;
  return { ...base, restOffset, travel, marginLeft };
});

const switchFilterConfig = computed<OpticalFilterConfig>(() => ({
  width: geom.value.thumbW,
  height: geom.value.thumbH,
  radius: geom.value.thumbH / 2,
  bezelWidth: geom.value.bezelWidth,
  glassThickness: geom.value.glassThickness,
  refractiveIndex: 1.5,
  bezelType: 'lip',
  blur: 0.5,
  specularOpacity: 0.6,
  specularSaturation: 6,
}));

const filterRef = ref<InstanceType<typeof LiquidGlassFilter> | null>(null);
const pointerDown = ref(false);
const xDragRatio = ref(props.modelValue ? 1 : 0);
let initialPointerX = 0;

watch(
  () => props.modelValue,
  (val) => {
    if (!pointerDown.value) {
      xDragRatio.value = val ? 1 : 0;
    }
  }
);

function hexToRgb(hex: string): [number, number, number] {
  const clean = String(hex).replace('#', '');
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [52, 199, 89];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const useSvgBackdrop = supportsSvgBackdropFilter();
const scaleRatio = computed(() => (pointerDown.value ? 0.9 : 0.4));
const { locale } = useI18n();
const isRtl = computed(() => isRtlLocale(locale.value));

const trackStyle = computed(() => {
  const clamped = Math.min(1, Math.max(0, xDragRatio.value));
  const [onR, onG, onB] = hexToRgb(props.activeColorHex);
  const r = Math.round(148 + (onR - 148) * clamped);
  const g = Math.round(148 + (onG - 148) * clamped);
  const b = Math.round(159 + (onB - 159) * clamped);
  const a = (119 + (238 - 119) * clamped) / 255;
  const { sliderW, sliderH } = geom.value;
  return {
    width: `${sliderW}px`,
    height: `${sliderH}px`,
    borderRadius: `${sliderH / 2}px`,
    backgroundColor: `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`,
  };
});

const thumbStyle = computed(() => {
  const active = pointerDown.value;
  const scale = THUMB_REST_SCALE + (THUMB_ACTIVE_SCALE - THUMB_REST_SCALE) * (active ? 1 : 0);
  const bgOpacity = active ? 0.42 : 1;
  const { sliderH, thumbW, thumbH, travel, marginLeft } = geom.value;
  const thumbX = isRtl.value ? (1 - xDragRatio.value) * travel : xDragRatio.value * travel;
  const fid = filterRef.value?.filterId;
  const backdrop =
    useSvgBackdrop && fid
      ? `url(#${fid})`
      : 'blur(6px) saturate(180%) brightness(1.04)';

  return {
    top: `${sliderH / 2}px`,
    width: `${thumbW}px`,
    height: `${thumbH}px`,
    borderRadius: `${thumbH / 2}px`,
    marginLeft: `${marginLeft}px`,
    transform: `translateX(${thumbX}px) translateY(-50%) scale(${scale})`,
    backgroundColor: `rgba(255, 255, 255, ${bgOpacity})`,
    boxShadow: active
      ? '0 4px 18px rgba(0,0,0,0.14), inset 0 1px 2px rgba(255,255,255,0.68), inset 2px 6px 18px rgba(0,0,0,0.06), inset -2px -6px 18px rgba(255,255,255,0.34)'
      : '0 2px 6px rgba(0,0,0,0.18), 0 0.5px 1.5px rgba(0,0,0,0.10)',
    backdropFilter: backdrop,
    WebkitBackdropFilter: backdrop,
  };
});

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
  window.removeEventListener('blur', onBlur);
}

function onMove(e: MouseEvent | TouchEvent): void {
  if (!pointerDown.value) return;
  const clientX = extractX(e);
  if (typeof clientX !== 'number') return;

  const baseRatio = props.modelValue ? 1 : 0;
  const delta = isRtl.value ? initialPointerX - clientX : clientX - initialPointerX;
  const ratio = baseRatio + delta / geom.value.travel;
  const overflow = ratio < 0 ? -ratio : ratio > 1 ? ratio - 1 : 0;
  const sign = ratio < 0 ? -1 : 1;
  xDragRatio.value = Math.min(1, Math.max(0, ratio)) + sign * rubberBand(overflow, 0.08, 1.8);
}

function finish(clientX?: number): void {
  if (!pointerDown.value) return;
  pointerDown.value = false;
  removeWindowListeners();

  let next = props.modelValue;
  if (typeof clientX === 'number') {
    const dist = Math.abs(clientX - initialPointerX);
    next = dist > 4 ? xDragRatio.value > 0.5 : !props.modelValue;
  } else {
    next = xDragRatio.value > 0.5;
  }
  xDragRatio.value = next ? 1 : 0;
  if (next !== props.modelValue) {
    emit('update:modelValue', next);
  }
}

function onUp(e: MouseEvent | TouchEvent): void {
  finish(extractX(e));
}

function onBlur(): void {
  finish(undefined);
}

let lastTouchTs = 0;

function onDown(e: MouseEvent | TouchEvent): void {
  if (e.type === 'mousedown') {
    if (Date.now() - lastTouchTs < 500) return;
    e.preventDefault();
  } else if (e.type === 'touchstart') {
    lastTouchTs = Date.now();
    if (e.cancelable) e.preventDefault();
  }
  const clientX = extractX(e);
  if (typeof clientX !== 'number') return;

  pointerDown.value = true;
  initialPointerX = clientX;
  window.addEventListener('mousemove', onMove);
  window.addEventListener('touchmove', onMove, { passive: true });
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchend', onUp);
  window.addEventListener('touchcancel', onUp);
  window.addEventListener('blur', onBlur);
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    const next = !props.modelValue;
    xDragRatio.value = next ? 1 : 0;
    emit('update:modelValue', next);
  }
}

onBeforeUnmount(() => {
  removeWindowListeners();
});
</script>

<template>
  <div
    class="vlg-switch-wrap"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="ariaLabel"
    tabindex="0"
    @mousedown="onDown"
    @touchstart="onDown"
    @keydown="onKeydown"
  >
    <LiquidGlassFilter
      ref="filterRef"
      :config="switchFilterConfig"
      :scale-ratio="scaleRatio"
    />
    <div class="vlg-switch-track" :style="trackStyle">
      <div
        class="vlg-switch-thumb"
        :class="{ 'is-dragging': pointerDown }"
        :style="thumbStyle"
      ></div>
    </div>
  </div>
</template>

<style scoped>
.vlg-switch-wrap {
  display: inline-block;
  user-select: none;
  touch-action: none;
  outline: none;
  flex-shrink: 0;
}

.vlg-switch-wrap:focus-visible .vlg-switch-track {
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.vlg-switch-track {
  position: relative;
  cursor: pointer;
  box-shadow: var(--vlg-switch-track-shadow);
  transition: background-color 0.15s ease;
}

.vlg-switch-thumb {
  position: absolute;
  left: 0;
  cursor: pointer;
  transition: transform 0.1s ease-out, background-color 0.12s ease, box-shadow 0.12s ease;
}

.vlg-switch-thumb.is-dragging {
  transition: background-color 0.12s ease, box-shadow 0.12s ease;
}

@media (prefers-reduced-transparency: reduce) {
  .vlg-switch-thumb {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background-color: #ffffff !important;
  }
}
</style>
