<script setup lang="ts">
import { BlurGradientBg } from 'color4bg';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { isBackdropPaused } from '@/composables/useAnimationPause';
import { useModalScrimState } from '@/composables/useModalScrim';
import { useSettingsStore } from '@/stores/settings';
import { getPastelGradientPalette } from '@/styles/themes';

const CONTAINER_ID = 'color4bg-frosted-backdrop';
const LIGHT_PHASE_STEP = 1 / 200;
const DARK_PHASE_STEP = 0.45 / 200;
const AMBIENT_FRAME_INTERVAL_MS = 50;

const settingsStore = useSettingsStore();
const modalScrim = useModalScrimState();
const containerRef = ref<HTMLElement | null>(null);
const canvasReady = ref(false);

const randomSeed = Math.floor(Math.random() * 100000) + 1;

let bgInstance: BlurGradientBg | null = null;
let animPhase = 0;
let unmounted = false;
let reducedMotion = false;
let motionQuery: MediaQueryList | null = null;
let resizeObserver: ResizeObserver | null = null;
let revealRaf1: number | null = null;
let revealRaf2: number | null = null;
let managedRafId: number | null = null;
let nativeRafExpected = false;
let forceRenderOnce = false;
let lastRenderAt = 0;
let pendingPhaseScale = 1;
let managedUpdateFn: ((timestamp?: number) => void) | null = null;
let lastPaletteKey = '';
let unregisterThemeTask: (() => void) | null = null;
let pendingThemeRenderWaiters: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];

function settleThemeRenderWaiters(err?: unknown): void {
  if (pendingThemeRenderWaiters.length === 0) return;
  const waiters = pendingThemeRenderWaiters;
  pendingThemeRenderWaiters = [];
  for (const waiter of waiters) {
    if (err !== undefined) {
      waiter.reject(err);
    } else {
      waiter.resolve();
    }
  }
}

interface RawColorBgInternals {
  _update?: () => void;
  isRenderTarget?: boolean;
  renderer?: { render?: (opts: unknown) => void };
  rttPlane?: unknown;
  rttCamera?: unknown;
  rtt?: unknown;
  gl?: { clearColor?: (r: number, g: number, b: number, a: number) => void; flush?: () => void };
}

function syncRttTarget(inst: BlurGradientBg): void {
  const raw = inst as unknown as RawColorBgInternals;
  if (!raw.isRenderTarget || typeof raw.renderer?.render !== 'function') return;
  if (!raw.rttPlane || !raw.rttCamera || !raw.rtt) return;
  raw.gl?.clearColor?.(0, 0, 0, 1);
  raw.renderer.render({
    scene: raw.rttPlane,
    camera: raw.rttCamera,
    target: raw.rtt,
  });
}

function cancelRevealFrames(): void {
  if (typeof cancelAnimationFrame !== 'function') return;
  if (revealRaf1 !== null) {
    cancelAnimationFrame(revealRaf1);
    revealRaf1 = null;
  }
  if (revealRaf2 !== null) {
    cancelAnimationFrame(revealRaf2);
    revealRaf2 = null;
  }
}

function scheduleCanvasReveal(): void {
  cancelRevealFrames();
  if (typeof requestAnimationFrame !== 'function') {
    canvasReady.value = true;
    return;
  }
  revealRaf1 = requestAnimationFrame(() => {
    revealRaf1 = null;
    if (unmounted || !bgInstance) return;
    revealRaf2 = requestAnimationFrame(() => {
      revealRaf2 = null;
      if (!unmounted && bgInstance) {
        canvasReady.value = true;
      }
    });
  });
}

function cancelManagedFrame(): void {
  if (managedRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(managedRafId);
  }
  managedRafId = null;
  nativeRafExpected = false;
  forceRenderOnce = false;
}

function shouldAnimate(): boolean {
  return (
    !unmounted &&
    !reducedMotion &&
    (typeof document === 'undefined' || !document.hidden) &&
    !settingsStore.themeTransition.active &&
    !modalScrim.visible.value &&
    !isBackdropPaused.value
  );
}

function kickRenderLoop(forceOneFrame = false): void {
  if (unmounted || !bgInstance || !managedUpdateFn) return;
  if (forceOneFrame) {
    forceRenderOnce = true;
  }
  if (!shouldAnimate() && !forceRenderOnce) return;
  if (managedRafId !== null || nativeRafExpected) return;
  if (typeof requestAnimationFrame === 'function') {
    managedRafId = requestAnimationFrame(managedUpdateFn);
  }
}

function syncLoop(): void {
  if (!bgInstance) return;
  const active = shouldAnimate();
  bgInstance.loop = active;
  if (active) {
    kickRenderLoop(false);
  }
}

function initBackdropIfReady(): void {
  if (unmounted || bgInstance || !containerRef.value) return;
  const rect = containerRef.value.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  try {
    const palette = [...getPastelGradientPalette(settingsStore.color, settingsStore.appliedTheme)];
    const inst = new BlurGradientBg({
      dom: CONTAINER_ID,
      colors: palette,
      seed: randomSeed,
      loop: shouldAnimate(),
    });
    inst.update('noise', 0);
    inst._animate = () => {
      const step = settingsStore.appliedTheme === 'dark' ? DARK_PHASE_STEP : LIGHT_PHASE_STEP;
      animPhase += step * pendingPhaseScale;
      if (inst.rttProgram?.uniforms?.u_time) {
        inst.rttProgram.uniforms.u_time.value = Math.sin(animPhase) * 10;
      }
    };

    const rawInst = inst as unknown as RawColorBgInternals;
    const origUpdate = rawInst._update;
    if (typeof origUpdate === 'function') {
      lastRenderAt = 0;
      pendingPhaseScale = 1;
      nativeRafExpected = true;

      const loopTick = (timestamp?: number) => {
        managedRafId = null;
        nativeRafExpected = false;
        if (unmounted || bgInstance !== inst) return;

        const animate = shouldAnimate();
        const drawOnce = forceRenderOnce;
        inst.loop = animate;

        if (!animate && !drawOnce) {
          return;
        }

        const now =
          typeof timestamp === 'number'
            ? timestamp
            : typeof performance !== 'undefined'
              ? performance.now()
              : Date.now();

        if (!drawOnce && lastRenderAt > 0 && now - lastRenderAt < AMBIENT_FRAME_INTERVAL_MS) {
          managedRafId = window.requestAnimationFrame(loopTick);
          return;
        }

        const elapsed = lastRenderAt > 0 ? Math.max(16.67, Math.min(100, now - lastRenderAt)) : 16.67;
        pendingPhaseScale = drawOnce ? 0 : elapsed / 16.67;
        forceRenderOnce = false;
        lastRenderAt = now;
        nativeRafExpected = true;
        try {
          // ColorBg._update() draws main screen BEFORE updating offscreen RTT, so flush RTT first on palette sync
          if (drawOnce) {
            syncRttTarget(inst);
          }
          origUpdate.call(inst);
          if (drawOnce) {
            rawInst.gl?.flush?.();
          }
          settleThemeRenderWaiters();
        } catch (err) {
          settleThemeRenderWaiters(err);
        }
      };

      managedUpdateFn = loopTick;
      rawInst._update = loopTick;
    }

    bgInstance = inst;
    lastPaletteKey = `${settingsStore.color}:${settingsStore.appliedTheme}`;
    scheduleCanvasReveal();
  } catch {
    bgInstance = null;
  }
}

function handleMotionChange(e: MediaQueryListEvent): void {
  reducedMotion = e.matches;
  syncLoop();
}

async function applyPaletteForThemeSwitch(nextTheme: 'light' | 'dark'): Promise<void> {
  if (unmounted || !bgInstance) return;
  const nextColor = settingsStore.color;
  const paletteKey = `${nextColor}:${nextTheme}`;
  bgInstance.colors([...getPastelGradientPalette(nextColor, nextTheme)]);
  lastPaletteKey = paletteKey;
  if (!managedUpdateFn || typeof requestAnimationFrame !== 'function') {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    pendingThemeRenderWaiters.push({ resolve, reject });
    kickRenderLoop(true);
  });
}

watch(
  () => [settingsStore.color, settingsStore.appliedTheme] as const,
  ([nextColor, nextTheme]) => {
    const paletteKey = `${nextColor}:${nextTheme}`;
    if (!bgInstance || paletteKey === lastPaletteKey) return;
    lastPaletteKey = paletteKey;
    try {
      bgInstance.colors([...getPastelGradientPalette(nextColor, nextTheme)]);
      kickRenderLoop(true);
    } catch {
      // Ignore WebGL color update failures
    }
  }
);

watch(
  [() => settingsStore.themeTransition.active, () => modalScrim.visible.value, isBackdropPaused],
  () => {
    syncLoop();
  },
  { flush: 'sync' }
);

onMounted(() => {
  if (typeof window.matchMedia === 'function') {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = motionQuery.matches;
    motionQuery.addEventListener?.('change', handleMotionChange);
  }
  document.addEventListener('visibilitychange', syncLoop);
  unregisterThemeTask = settingsStore.registerThemeSwitchTask(applyPaletteForThemeSwitch);

  if (typeof ResizeObserver !== 'undefined' && containerRef.value) {
    resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      if (!bgInstance) {
        initBackdropIfReady();
      } else {
        try {
          bgInstance.resize();
          kickRenderLoop(true);
        } catch {
          // Ignore WebGL resize failures
        }
      }
    });
    resizeObserver.observe(containerRef.value);
  }

  initBackdropIfReady();
});

onBeforeUnmount(() => {
  unmounted = true;
  unregisterThemeTask?.();
  unregisterThemeTask = null;
  settleThemeRenderWaiters();
  cancelRevealFrames();
  cancelManagedFrame();
  managedUpdateFn = null;
  canvasReady.value = false;
  document.removeEventListener('visibilitychange', syncLoop);
  motionQuery?.removeEventListener?.('change', handleMotionChange);
  motionQuery = null;
  resizeObserver?.disconnect();
  resizeObserver = null;

  if (bgInstance) {
    const inst = bgInstance;
    bgInstance = null;
    animPhase = 0;
    inst.loop = false;
    (inst as unknown as { _update: () => void })._update = () => {};
    inst.resize = () => {};
    try {
      inst.destroy();
    } catch {
      // Ignore cleanup errors
    }
    try {
      inst.gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore WebGL context release errors
    }
  }
});
</script>

<template>
  <div
    :id="CONTAINER_ID"
    ref="containerRef"
    class="frosted-backdrop"
    :class="{ 'is-ready': canvasReady }"
    aria-hidden="true"
  ></div>
</template>

<style scoped>
.frosted-backdrop {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  contain: strict;
  pointer-events: none;
  background: var(--mica-base);
}

.frosted-backdrop :deep(canvas) {
  position: absolute;
  inset: 0;
  width: 100% !important;
  height: 100% !important;
  display: block;
  pointer-events: none;
  opacity: 0;
  transition: opacity 1.2s var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
  will-change: opacity;
}

.frosted-backdrop.is-ready :deep(canvas) {
  opacity: 1;
}
</style>
