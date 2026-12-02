<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const SPRING_OMEGA = 8.5; // rad/s natural frequency (zeta = 1 critically damped)
const INITIAL_FLICK_VEL = 260; // deg/s immediate responsive impulse on click

const props = withDefaults(
  defineProps<{
    loading?: boolean;
    ariaLabel?: string;
  }>(),
  {
    loading: false,
    ariaLabel: '',
  }
);

const emit = defineEmits<{
  refresh: [];
}>();

const { t } = useI18n();
const iconRef = ref<HTMLElement | null>(null);

let active = false;
let angle = 0;
let vel = 0;
let targetAngle = 0;
let lastFrameTime = 0;
let rafId: number | null = null;

const resolvedAriaLabel = computed(() => props.ariaLabel || t('app.refresh'));

function now(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function stopLoop(): void {
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
  }
  rafId = null;
  active = false;
  angle = 0;
  vel = 0;
  targetAngle = 0;
  lastFrameTime = 0;
  if (iconRef.value) {
    iconRef.value.style.transform = '';
  }
}

function step(ts: number): void {
  if (!active) {
    rafId = null;
    return;
  }

  const dt = Math.min(Math.max((ts - lastFrameTime) / 1000, 0), 0.05);
  lastFrameTime = ts;

  if (props.loading && targetAngle - angle < 420) {
    targetAngle += 360;
  }

  const exp = Math.exp(-SPRING_OMEGA * dt);
  const diff = angle - targetAngle;
  const nextDiff = (diff + (vel + SPRING_OMEGA * diff) * dt) * exp;
  const nextVel = (vel - (vel + SPRING_OMEGA * diff) * SPRING_OMEGA * dt) * exp;

  angle = targetAngle + nextDiff;
  vel = nextVel;

  if (!props.loading && Math.abs(targetAngle - angle) < 0.8 && Math.abs(vel) < 8) {
    stopLoop();
    return;
  }

  if (iconRef.value) {
    iconRef.value.style.transform = `rotate(${angle.toFixed(2)}deg)`;
  }

  rafId = requestAnimationFrame(step);
}

function handleClick(): void {
  const locked = props.loading || active;

  if (!isReducedMotion() && typeof requestAnimationFrame === 'function') {
    const base = Math.floor(angle / 360) * 360;
    const rem = angle - base;
    targetAngle = base + (rem > 240 ? 1080 : 720);
    vel = Math.max(vel, INITIAL_FLICK_VEL);
    active = true;
    if (rafId === null) {
      lastFrameTime = now();
      rafId = requestAnimationFrame(step);
    }
  }

  if (!locked) {
    emit('refresh');
  }
}

onBeforeUnmount(() => {
  stopLoop();
});
</script>

<template>
  <button
    type="button"
    class="pill-btn refresh-btn"
    :aria-busy="loading"
    :aria-label="resolvedAriaLabel"
    :title="resolvedAriaLabel"
    @click="handleClick"
  >
    <i ref="iconRef" class="ri-refresh-line" aria-hidden="true"></i>
  </button>
</template>

<style scoped>
.refresh-btn {
  width: 30px;
  padding: 0;
  flex-shrink: 0;
}

.refresh-btn i {
  font-size: 15px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform-origin: center center;
  will-change: transform;
}
</style>
