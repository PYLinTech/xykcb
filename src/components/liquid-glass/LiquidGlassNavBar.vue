<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { isRtlLocale } from '@/i18n';
import LiquidGlassFilter from './LiquidGlassFilter.vue';
import {
  lerp,
  rubberBand,
  supportsSvgBackdropFilter,
  type OpticalFilterConfig,
} from './opticalEngine';

export interface NavBarItem {
  id: string;
  label: string;
  iconLine: string;
  iconFill: string;
}

const props = defineProps<{
  modelValue: string;
  items: NavBarItem[];
  orientation: 'horizontal' | 'vertical';
  ariaLabel?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const isVert = computed(() => props.orientation === 'vertical');
const { locale } = useI18n();
const isRtlHorizontal = computed(() => !isVert.value && isRtlLocale(locale.value));
const toVisualIndex = (logicalIdx: number): number =>
  isRtlHorizontal.value ? Math.max(0, props.items.length - 1 - logicalIdx) : logicalIdx;
const toLogicalIndex = (visualIdx: number): number =>
  isRtlHorizontal.value ? Math.max(0, props.items.length - 1 - visualIdx) : visualIdx;

const metrics = computed(() =>
  isVert.value
    ? {
        itemSpan: 58,
        thumbWidth: 50,
        thumbHeight: 50,
        activePrimary: 1.12,
        activeCross: 1.08,
        maxOvershoot: 5,
        resistance: 38,
        shellNudgeMax: 2.5,
      }
    : {
        itemSpan: 68,
        thumbWidth: 60,
        thumbHeight: 38,
        activePrimary: 1.14,
        activeCross: 1.08,
        maxOvershoot: 4.5,
        resistance: 36,
        shellNudgeMax: 2,
      }
);

const centerOffset = computed(() => {
  const m = metrics.value;
  const thumbSpan = isVert.value ? m.thumbHeight : m.thumbWidth;
  return (m.itemSpan - thumbSpan) / 2;
});

const totalSpan = computed(() => metrics.value.itemSpan * props.items.length);

const bgFilterConfig = computed<OpticalFilterConfig>(() =>
  isVert.value
    ? {
        width: 58,
        height: 174,
        radius: 29,
        bezelWidth: 26,
        glassThickness: 190,
        refractiveIndex: 1.3,
        bezelType: 'convex_squircle',
        blur: 2,
        specularOpacity: 1,
        specularSaturation: 19,
      }
    : {
        width: 204,
        height: 46,
        radius: 23,
        bezelWidth: 20,
        glassThickness: 160,
        refractiveIndex: 1.3,
        bezelType: 'convex_squircle',
        blur: 2,
        specularOpacity: 1,
        specularSaturation: 19,
      }
);

const thumbFilterConfig = computed<OpticalFilterConfig>(() =>
  isVert.value
    ? {
        width: 50,
        height: 50,
        radius: 25,
        bezelWidth: 7,
        glassThickness: 110,
        refractiveIndex: 1.5,
        bezelType: 'convex_circle',
        blur: 0,
        specularOpacity: 0.4,
        specularSaturation: 10,
      }
    : {
        width: 60,
        height: 38,
        radius: 19,
        bezelWidth: 6,
        glassThickness: 100,
        refractiveIndex: 1.5,
        bezelType: 'convex_circle',
        blur: 0,
        specularOpacity: 0.4,
        specularSaturation: 10,
      }
);

const bgFilterRef = ref<InstanceType<typeof LiquidGlassFilter> | null>(null);
const thumbFilterRef = ref<InstanceType<typeof LiquidGlassFilter> | null>(null);

const selectedIndex = computed(() => {
  const idx = props.items.findIndex((i) => i.id === props.modelValue);
  return idx >= 0 ? idx : 0;
});

const pointerDown = ref(false);
const glassVisible = ref(false);
const hoveredId = ref<string | null>(null);
const previewIndex = ref(selectedIndex.value);
const currentThumb = ref(
  toVisualIndex(selectedIndex.value) * metrics.value.itemSpan + centerOffset.value
);
const shellNudge = ref(0);
const wobbleX = ref(1);
const wobbleY = ref(1);

let initialPointer = 0;
let initialThumb = 0;
let hideTimeout: number | undefined;
let rafId: number | undefined;

const isActiveGlass = computed(() => pointerDown.value || glassVisible.value);
const thumbScaleRatio = computed(() => (isActiveGlass.value ? 0.24 : 0.06));
const useSvgBackdrop = supportsSvgBackdropFilter();

const bgBackdropStyle = computed(() => {
  const fid = bgFilterRef.value?.filterId;
  const val =
    useSvgBackdrop && fid
      ? `url(#${fid})`
      : 'blur(20px) saturate(190%) brightness(1.03)';
  return {
    backdropFilter: val,
    WebkitBackdropFilter: val,
  };
});

const thumbBackdropStyle = computed(() => {
  const fid = thumbFilterRef.value?.filterId;
  const val =
    useSvgBackdrop && fid
      ? `url(#${fid})`
      : 'blur(18px) saturate(200%) brightness(1.06)';
  return {
    backdropFilter: val,
    WebkitBackdropFilter: val,
  };
});

const shellStyle = computed(() => {
  const scale = isActiveGlass.value ? 1.03 : 1;
  const nudge = shellNudge.value.toFixed(2);
  return {
    transform: isVert.value
      ? `translateY(${nudge}px) scale(${scale})`
      : `translateX(${nudge}px) scale(${scale})`,
  };
});

const thumbPosStyle = computed(() => ({
  transform: isVert.value
    ? `translateX(-50%) translateY(${currentThumb.value}px)`
    : `translateX(${currentThumb.value}px) translateY(-50%)`,
}));

const thumbScaleStyle = computed(() => {
  const m = metrics.value;
  const basePrimary = isActiveGlass.value ? m.activePrimary : 1;
  const baseCross = isActiveGlass.value ? m.activeCross : 1;
  const sx = (isVert.value ? baseCross : basePrimary) * wobbleX.value;
  const sy = (isVert.value ? basePrimary : baseCross) * wobbleY.value;
  return {
    transform: `scale(${sx}, ${sy})`,
  };
});

function stopAnim(): void {
  if (rafId !== undefined) {
    cancelAnimationFrame(rafId);
    rafId = undefined;
  }
}

function updatePhysics(): void {
  if (pointerDown.value) {
    wobbleX.value = lerp(wobbleX.value, 1, 0.2);
    wobbleY.value = lerp(wobbleY.value, 1, 0.2);
    return;
  }

  const m = metrics.value;
  const dest = toVisualIndex(Math.max(0, selectedIndex.value)) * m.itemSpan + centerOffset.value;
  const diff = dest - currentThumb.value;
  const vel = diff * 0.5;
  currentThumb.value += vel;

  const speed = Math.abs(vel);
  const stretchFactor = 1 + Math.min(speed * 0.012, 0.2);
  const squashFactor = 1 / stretchFactor;
  const targetX = isVert.value ? squashFactor : stretchFactor;
  const targetY = isVert.value ? stretchFactor : squashFactor;

  wobbleX.value = lerp(wobbleX.value, targetX, 0.2);
  wobbleY.value = lerp(wobbleY.value, targetY, 0.2);

  const settled =
    Math.abs(diff) < 0.1 &&
    Math.abs(wobbleX.value - 1) < 0.01 &&
    Math.abs(wobbleY.value - 1) < 0.01;
  if (settled) {
    currentThumb.value = dest;
    wobbleX.value = 1;
    wobbleY.value = 1;
    rafId = undefined;
    return;
  }

  rafId = requestAnimationFrame(updatePhysics);
}

function flashGlass(): void {
  window.clearTimeout(hideTimeout);
  glassVisible.value = true;
  hideTimeout = window.setTimeout(() => {
    glassVisible.value = false;
  }, 280);
}

function extractCoord(e: MouseEvent | TouchEvent): number | undefined {
  if ('touches' in e && e.touches.length > 0) {
    return isVert.value ? e.touches[0].clientY : e.touches[0].clientX;
  }
  if ('changedTouches' in e && e.changedTouches.length > 0) {
    return isVert.value ? e.changedTouches[0].clientY : e.changedTouches[0].clientX;
  }
  if ('clientX' in e && typeof e.clientX === 'number') {
    return isVert.value ? e.clientY : e.clientX;
  }
  return undefined;
}

function removeWindowListeners(): void {
  window.removeEventListener('mousemove', onMove);
  window.removeEventListener('touchmove', onMove);
  window.removeEventListener('mouseup', onUp);
  window.removeEventListener('touchend', onUp);
  window.removeEventListener('touchcancel', onUp);
  window.removeEventListener('blur', onWindowBlur);
}

function onMove(e: MouseEvent | TouchEvent): void {
  if (!pointerDown.value) return;
  const coord = extractCoord(e);
  if (typeof coord !== 'number') return;

  const m = metrics.value;
  const thumbSpan = isVert.value ? m.thumbHeight : m.thumbWidth;
  const delta = coord - initialPointer;
  let newPos = initialThumb + delta;

  const minPos = centerOffset.value;
  const maxPos = totalSpan.value - thumbSpan - centerOffset.value;

  if (newPos < minPos) {
    const overflow = minPos - newPos;
    newPos = minPos - rubberBand(overflow, m.maxOvershoot, m.resistance);
    shellNudge.value = -rubberBand(overflow, m.shellNudgeMax, 45);
  } else if (newPos > maxPos) {
    const overflow = newPos - maxPos;
    newPos = maxPos + rubberBand(overflow, m.maxOvershoot, m.resistance);
    shellNudge.value = rubberBand(overflow, m.shellNudgeMax, 45);
  } else {
    shellNudge.value = 0;
  }

  const dragVel = newPos - currentThumb.value;
  const speed = Math.abs(dragVel);
  const stretchFactor = 1 + Math.min(speed * 0.018, 0.18);
  const squashFactor = 1 / stretchFactor;
  wobbleX.value = lerp(wobbleX.value, isVert.value ? squashFactor : stretchFactor, 0.2);
  wobbleY.value = lerp(wobbleY.value, isVert.value ? stretchFactor : squashFactor, 0.2);
  currentThumb.value = newPos;

  const thumbCenter = newPos + thumbSpan / 2;
  const visualIdx = Math.max(
    0,
    Math.min(props.items.length - 1, Math.floor(thumbCenter / m.itemSpan))
  );
  previewIndex.value = toLogicalIndex(visualIdx);
}

function finishDrag(): void {
  if (!pointerDown.value) return;
  pointerDown.value = false;
  shellNudge.value = 0;
  removeWindowListeners();

  const m = metrics.value;
  const thumbSpan = isVert.value ? m.thumbHeight : m.thumbWidth;

  const thumbCenter = currentThumb.value + thumbSpan / 2;
  let visualIdx = Math.floor(thumbCenter / m.itemSpan);
  visualIdx = Math.max(0, Math.min(props.items.length - 1, visualIdx));
  const idx = toLogicalIndex(visualIdx);
  previewIndex.value = idx;

  const nextItem = props.items[idx];
  if (nextItem && nextItem.id !== props.modelValue) {
    emit('update:modelValue', nextItem.id);
  } else {
    stopAnim();
    rafId = requestAnimationFrame(updatePhysics);
  }

  window.clearTimeout(hideTimeout);
  hideTimeout = window.setTimeout(() => {
    glassVisible.value = false;
  }, 280);
}

function onUp(): void {
  finishDrag();
}

function onWindowBlur(): void {
  finishDrag();
}

let lastThumbTouchTs = 0;

function onThumbDown(e: MouseEvent | TouchEvent): void {
  if (e.type === 'mousedown') {
    if (Date.now() - lastThumbTouchTs < 500) return;
    e.preventDefault();
  } else if (e.type === 'touchstart') {
    lastThumbTouchTs = Date.now();
  }
  e.stopPropagation();
  const coord = extractCoord(e);
  if (typeof coord !== 'number') return;

  hoveredId.value = null;
  pointerDown.value = true;
  initialPointer = coord;
  initialThumb = currentThumb.value;
  previewIndex.value = selectedIndex.value;
  window.clearTimeout(hideTimeout);
  glassVisible.value = true;
  stopAnim();

  window.addEventListener('mousemove', onMove);
  window.addEventListener('touchmove', onMove, { passive: true });
  window.addEventListener('mouseup', onUp);
  window.addEventListener('touchend', onUp);
  window.addEventListener('touchcancel', onUp);
  window.addEventListener('blur', onWindowBlur);
}

let lastTouchActivateAt = 0;
let lastMouseActivateAt = 0;

function activateZone(id: string): void {
  if (id !== props.modelValue) {
    emit('update:modelValue', id);
    flashGlass();
  }
}

function onZoneTouchStart(id: string): void {
  lastTouchActivateAt = Date.now();
  activateZone(id);
}

function onZoneMouseDown(id: string): void {
  const now = Date.now();
  if (now - lastTouchActivateAt < 500) return;
  lastMouseActivateAt = now;
  activateZone(id);
}

function onZoneClick(id: string): void {
  const now = Date.now();
  if (now - lastTouchActivateAt < 500 || now - lastMouseActivateAt < 500) return;
  activateZone(id);
}

watch(
  selectedIndex,
  (idx) => {
    previewIndex.value = idx;
    if (!pointerDown.value) {
      stopAnim();
      rafId = requestAnimationFrame(updatePhysics);
    }
  },
  { flush: 'post' }
);

watch(isRtlHorizontal, () => {
  if (!pointerDown.value) {
    stopAnim();
    currentThumb.value =
      toVisualIndex(selectedIndex.value) * metrics.value.itemSpan + centerOffset.value;
    wobbleX.value = 1;
    wobbleY.value = 1;
  }
});

onBeforeUnmount(() => {
  removeWindowListeners();
  stopAnim();
  window.clearTimeout(hideTimeout);
});
</script>

<template>
  <div class="vlg-nav-shell" :class="{ 'is-dragging': pointerDown }" :style="shellStyle">
    <LiquidGlassFilter ref="bgFilterRef" :config="bgFilterConfig" :scale-ratio="0.4" />
    <LiquidGlassFilter
      ref="thumbFilterRef"
      :config="thumbFilterConfig"
      :scale-ratio="thumbScaleRatio"
    />

    <nav
      class="vlg-nav-track"
      :class="isVert ? 'vlg-rail-track' : 'vlg-tab-track'"
      :aria-label="ariaLabel"
    >
      <div class="vlg-nav-bg" :style="bgBackdropStyle"></div>

      <!-- Click / tap zones (z-30) -->
      <div class="vlg-nav-clicks" :class="isVert ? 'vlg-rail-clicks' : 'vlg-tab-clicks'">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          class="vlg-click-zone"
          :aria-label="item.label"
          :aria-current="modelValue === item.id ? 'page' : undefined"
          @mouseenter="pointerDown ? undefined : (hoveredId = item.id)"
          @mouseleave="hoveredId = null"
          @mousedown.prevent="onZoneMouseDown(item.id)"
          @touchstart.passive="onZoneTouchStart(item.id)"
          @click="onZoneClick(item.id)"
        ></button>
      </div>

      <!-- Draggable refraction thumb (z-40) -->
      <div
        class="vlg-thumb-pos"
        :class="isVert ? 'vlg-rail-thumb-pos' : 'vlg-tab-thumb-pos'"
        :style="thumbPosStyle"
        @mousedown="onThumbDown"
        @touchstart="onThumbDown"
      >
        <div class="vlg-thumb-scale" :style="thumbScaleStyle">
          <div
            class="vlg-thumb-body"
            :class="isActiveGlass ? 'is-active' : 'is-resting'"
            :style="thumbBackdropStyle"
          ></div>
        </div>
      </div>

      <!-- Icon & label layer (z-50 resting / z-20 during drag refraction) -->
      <div
        class="vlg-items-layer"
        :class="[
          isVert ? 'vlg-rail-items' : 'vlg-tab-items',
          isActiveGlass ? 'is-under' : 'is-above',
        ]"
      >
        <div
          v-for="(item, idx) in items"
          :key="item.id"
          class="vlg-item"
          :class="{
            active: (pointerDown ? previewIndex : selectedIndex) === idx,
            'is-hovered': hoveredId === item.id,
          }"
        >
          <i class="ico-outline" :class="item.iconLine"></i>
          <i class="ico-filled" :class="item.iconFill"></i>
          <span>{{ item.label }}</span>
        </div>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.vlg-nav-shell {
  display: inline-block;
  user-select: none;
  touch-action: none;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.vlg-nav-shell.is-dragging {
  transition: none;
}

.vlg-nav-track {
  position: relative;
  overflow: visible;
}

.vlg-tab-track {
  width: 204px;
  height: 46px;
  border-radius: 23px;
}

.vlg-rail-track {
  width: 58px;
  height: 174px;
  border-radius: 29px;
}

.vlg-nav-bg {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--vlg-glass-bg);
  box-shadow: var(--vlg-nav-shadow);
}

.vlg-nav-clicks {
  position: absolute;
  inset: 0;
  display: flex;
  z-index: 30;
}

.vlg-tab-clicks {
  flex-direction: row;
}

.vlg-tab-clicks .vlg-click-zone {
  width: 68px;
  height: 100%;
}

.vlg-rail-clicks {
  flex-direction: column;
}

.vlg-rail-clicks .vlg-click-zone {
  width: 100%;
  height: 58px;
}

.vlg-click-zone {
  cursor: pointer;
  background: transparent;
  border: 0;
}

.vlg-thumb-pos {
  position: absolute;
  z-index: 40;
  cursor: pointer;
  pointer-events: auto;
}

.vlg-tab-thumb-pos {
  top: 23px;
  left: 0;
  width: 60px;
  height: 38px;
}

.vlg-rail-thumb-pos {
  top: 0;
  left: 29px;
  width: 50px;
  height: 50px;
}

.vlg-thumb-scale {
  position: relative;
  width: 100%;
  height: 100%;
  transition: transform 0.1s ease-out;
}

.vlg-thumb-body {
  position: absolute;
  inset: 0;
  transition: background-color 0.1s ease, box-shadow 0.1s ease;
}

.vlg-tab-thumb-pos .vlg-thumb-body {
  border-radius: 19px;
}

.vlg-rail-thumb-pos .vlg-thumb-body {
  border-radius: 25px;
}

.vlg-thumb-body.is-resting {
  background: var(--vlg-thumb-rest-bg);
  box-shadow: var(--vlg-thumb-rest-shadow);
}

.vlg-thumb-body.is-active {
  background: var(--vlg-thumb-active-bg);
  box-shadow: var(--vlg-thumb-active-shadow);
}

.vlg-items-layer {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: none;
}

.vlg-tab-items {
  flex-direction: row;
}

.vlg-tab-items .vlg-item {
  width: 68px;
  height: 100%;
  gap: 1.5px;
}

.vlg-rail-items {
  flex-direction: column;
}

.vlg-rail-items .vlg-item {
  width: 100%;
  height: 58px;
}

.vlg-items-layer.is-above {
  z-index: 50;
}

.vlg-items-layer.is-under {
  z-index: 20;
}

.vlg-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  color: var(--text-2);
  opacity: 0.86;
  transition: opacity 0.14s ease, transform 0.14s ease, color 0.14s ease;
}

.vlg-item.is-hovered:not(.active) {
  color: var(--text-1);
  opacity: 1;
}

.vlg-item i {
  line-height: 1;
}

.vlg-tab-items .vlg-item i {
  font-size: 17px;
}

.vlg-rail-items .vlg-item i {
  font-size: 18px;
}

.vlg-item span {
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}

.vlg-tab-items .vlg-item span {
  font-size: 9.5px;
}

.vlg-rail-items .vlg-item span {
  font-size: 10px;
}

.vlg-item.active {
  opacity: 1;
  color: var(--brand-ink);
  transform: scale(1.02);
}

.vlg-item.active i {
  filter: drop-shadow(0 1px 3px color-mix(in srgb, var(--brand) 26%, transparent));
}

.vlg-item.active span {
  font-weight: 600;
}

.vlg-item .ico-filled {
  display: none;
}

.vlg-item.active .ico-outline {
  display: none;
}

.vlg-item.active .ico-filled {
  display: inline-flex;
}

@media (prefers-reduced-transparency: reduce) {
  .vlg-nav-bg {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: var(--bar-bg);
  }
  .vlg-thumb-body.is-resting,
  .vlg-thumb-body.is-active {
    background: var(--brand-soft);
    box-shadow: none;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
}
</style>
