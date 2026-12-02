<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
  type ComponentPublicInstance,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue';
import { useToast } from '@/composables/useToast';
import { clearFontCache, getFontCacheBytes } from '@/platform/fontLoader';
import { measureAccountBuckets } from '@/platform/localDataStore';
import { purgeOrphanedAccountData } from '@/stores/accountSession';
import { useAuthStore } from '@/stores/auth';
import { useCustomCoursesStore } from '@/stores/customCourses';
import { useDutyHelperStore } from '@/stores/dutyHelper';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';
import { formatApiError } from '@/utils/errorMessage';

type BucketKey =
  | 'fonts'
  | 'wallpaper'
  | 'schedule'
  | 'customCourses'
  | 'dutyHelper'
  | 'system'
  | 'otherAccounts';

type BucketAction = 'clear' | 'manage';

interface BucketSpec {
  key: BucketKey;
  titleKey: string;
  action: BucketAction;
  dotVar: string;
  stopVars: [string, string, string, string, string];
  capVars: [string, string];
}

interface RenderSlice extends BucketSpec {
  yTop: number;
  yBottom: number;
  bodyPath: string;
  seamPath: string;
  topCapCenterY: number;
}

interface ConnectorGeometry {
  key: BucketKey;
  x1: number;
  y1: number;
  path: string;
  colorVar: string;
  width: number;
  height: number;
}

function makeBucketSpec(key: BucketKey, titleKey: string, action: BucketAction): BucketSpec {
  return {
    key,
    titleKey,
    action,
    dotVar: `var(--dot-${key})`,
    stopVars: [
      `var(--s-${key}-0)`,
      `var(--s-${key}-1)`,
      `var(--s-${key}-2)`,
      `var(--s-${key}-3)`,
      `var(--s-${key}-4)`,
    ],
    capVars: [`var(--s-${key}-cap-a)`, `var(--s-${key}-cap-b)`],
  };
}

const BUCKETS: readonly BucketSpec[] = [
  makeBucketSpec('fonts', 'mine.cache.fontsTitle', 'clear'),
  makeBucketSpec('wallpaper', 'mine.cache.wallpaperTitle', 'clear'),
  makeBucketSpec('schedule', 'mine.cache.scheduleTitle', 'clear'),
  makeBucketSpec('customCourses', 'mine.cache.customCoursesTitle', 'clear'),
  makeBucketSpec('dutyHelper', 'mine.cache.dutyHelperTitle', 'clear'),
  makeBucketSpec('system', 'mine.cache.systemTitle', 'clear'),
  makeBucketSpec('otherAccounts', 'mine.cache.otherAccountsTitle', 'manage'),
];

// SVG cylinder coordinate constants (viewBox="0 0 100 374")
const VB_W = 100;
const VB_H = 374;
const CX = 50;
const RX = 39;
const RY = 10.5;
const X_LEFT = CX - RX;
const X_RIGHT = CX + RX;
const CYL_TOP_Y = 22;
const CYL_BASE_Y = 348;
const CYL_TRACK_HEIGHT = CYL_BASE_Y - (CYL_TOP_Y + 34);
const MAX_FILL_RATIO = 0.84;
const MIN_SLICE_HEIGHT = 10;
const TWEEN_DURATION_MS = 420;

const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
const { t, locale } = useI18n();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const customCoursesStore = useCustomCoursesStore();
const scheduleStore = useScheduleStore();
const settingsStore = useSettingsStore();
const dutyHelperStore = useDutyHelperStore();

const loading = ref(true);
const clearingKey = ref<BucketKey | null>(null);
const confirmTarget = ref<'customCourses' | 'dutyHelper' | 'system' | null>(null);
const hoveredKey = ref<BucketKey | null>(null);
const baselineBytes = ref(0);
const layoutTick = ref(0);

const stageRef = ref<HTMLElement | null>(null);
const cylinderSvgRef = ref<SVGSVGElement | null>(null);
const dotRefs: Partial<Record<BucketKey, HTMLElement>> = {};

const sizes = ref<Record<BucketKey, number>>({
  fonts: 0,
  wallpaper: 0,
  schedule: 0,
  customCourses: 0,
  dutyHelper: 0,
  system: 0,
  otherAccounts: 0,
});

const displayHeights = ref<Record<BucketKey, number>>({
  fonts: 0,
  wallpaper: 0,
  schedule: 0,
  customCourses: 0,
  dutyHelper: 0,
  system: 0,
  otherAccounts: 0,
});

let tweenRafId: number | null = null;
let stageResizeObserver: ResizeObserver | null = null;
let refreshSeq = 0;
let unmounted = false;

function setDotRef(key: BucketKey, el: Element | ComponentPublicInstance | null): void {
  if (el instanceof HTMLElement) {
    dotRefs[key] = el;
  } else {
    delete dotRefs[key];
  }
}

function formatBytes(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe === 0) return '0 B';
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb >= 100 ? kb.toFixed(1) : kb.toFixed(2).replace(/\.00$/, '')} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2).replace(/\.00$/, '')} MB`;
}

function computeTargetHeights(
  current: Record<BucketKey, number>,
  baseline: number,
): Record<BucketKey, number> {
  const heights: Record<BucketKey, number> = {
    fonts: 0,
    wallpaper: 0,
    schedule: 0,
    customCourses: 0,
    dutyHelper: 0,
    system: 0,
    otherAccounts: 0,
  };
  const total =
    current.fonts +
    current.wallpaper +
    current.schedule +
    current.customCourses +
    current.dutyHelper +
    current.system +
    current.otherAccounts;
  if (total <= 0) return heights;

  const active = BUCKETS.filter((b) => current[b.key] > 0);
  if (active.length === 0) return heights;

  const maxStackHeight = CYL_TRACK_HEIGHT * MAX_FILL_RATIO;
  const fillFraction = Math.min(1, total / Math.max(baseline, total, 1));
  const targetStackHeight = Math.max(
    active.length * MIN_SLICE_HEIGHT,
    maxStackHeight * fillFraction,
  );
  const reservedPerSlice = Math.min(MIN_SLICE_HEIGHT, targetStackHeight / active.length);
  const remainingHeight = Math.max(0, targetStackHeight - reservedPerSlice * active.length);

  for (const spec of active) {
    heights[spec.key] = reservedPerSlice + remainingHeight * (current[spec.key] / total);
  }
  return heights;
}

function tweenDisplayHeights(target: Record<BucketKey, number>): void {
  if (tweenRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(tweenRafId);
    tweenRafId = null;
  }
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (prefersReduced || typeof requestAnimationFrame !== 'function') {
    displayHeights.value = { ...target };
    return;
  }

  const from = { ...displayHeights.value };
  const start = performance.now();

  const interp = (key: BucketKey, progress: number) => {
    const f = from[key];
    const t = target[key];
    if (t === 0 && f > 0) {
      const p = Math.min(1, progress * 2.4);
      const exitEase = 1 - Math.pow(1 - p, 3);
      return f * (1 - exitEase);
    }
    const ease = 1 - Math.pow(1 - progress, 3);
    return f + (t - f) * ease;
  };

  const step = (now: number) => {
    if (unmounted) {
      tweenRafId = null;
      return;
    }
    const progress = Math.max(0, Math.min(1, (now - start) / TWEEN_DURATION_MS));
    displayHeights.value = {
      fonts: interp('fonts', progress),
      wallpaper: interp('wallpaper', progress),
      schedule: interp('schedule', progress),
      customCourses: interp('customCourses', progress),
      dutyHelper: interp('dutyHelper', progress),
      system: interp('system', progress),
      otherAccounts: interp('otherAccounts', progress),
    };
    if (progress < 1) {
      tweenRafId = requestAnimationFrame(step);
    } else {
      displayHeights.value = { ...target };
      tweenRafId = null;
    }
  };

  tweenRafId = requestAnimationFrame(step);
}

async function refreshSizes(): Promise<void> {
  const seq = ++refreshSeq;
  purgeOrphanedAccountData();
  if (unmounted || seq !== refreshSeq) return;
  const fonts = await getFontCacheBytes().catch(() => 0);
  if (unmounted || seq !== refreshSeq) return;
  const accountBuckets = measureAccountBuckets(authStore.activeAccountId);
  const next: Record<BucketKey, number> = {
    fonts,
    wallpaper: accountBuckets.wallpaper,
    schedule: authStore.isLocalActive ? 0 : accountBuckets.schedule,
    customCourses: accountBuckets.customCourses,
    dutyHelper: accountBuckets.dutyHelper,
    system: accountBuckets.system,
    otherAccounts: accountBuckets.otherAccounts,
  };
  sizes.value = next;
  const nextTotal =
    next.fonts +
    next.wallpaper +
    next.schedule +
    next.customCourses +
    next.dutyHelper +
    next.system +
    next.otherAccounts;
  if (nextTotal === 0 || nextTotal > baselineBytes.value) {
    baselineBytes.value = nextTotal;
  }
  tweenDisplayHeights(computeTargetHeights(next, baselineBytes.value));
}

watch(
  [
    () => settingsStore.fontLoading,
    () => scheduleStore.loading,
    () => authStore.schoolsLoading,
    () => authStore.activeAccountId,
  ],
  (next, prev) => {
    const fontStarted = !prev[0] && next[0];
    const accountChanged = next[3] !== prev[3];
    const anyFinished = [0, 1, 2].some((i) => prev[i] && !next[i]);
    if (fontStarted || anyFinished || accountChanged) {
      if (accountChanged) {
        baselineBytes.value = 0;
      }
      void refreshSizes();
    }
  },
);

const categoryItems = computed(() =>
  BUCKETS.map((spec) => ({
    ...spec,
    title: t(spec.titleKey),
    bytes: sizes.value[spec.key],
    formattedSize: formatBytes(sizes.value[spec.key]),
  })),
);

/**
 * Compute stacked 3D cylindrical slices ordered bottom-to-top from tweened pixel heights.
 */
const renderedSlices = computed<RenderSlice[]>(() => {
  const heights = displayHeights.value;
  let cursorY = CYL_BASE_Y;
  const slices: RenderSlice[] = [];

  for (const spec of [...BUCKETS].reverse()) {
    const sliceHeight = heights[spec.key];
    if (sliceHeight <= 0.4) continue;

    const yBottom = cursorY;
    const yTop = cursorY - sliceHeight;
    cursorY = yTop;

    const bodyPath =
      `M ${X_LEFT} ${yTop.toFixed(2)} ` +
      `A ${RX} ${RY} 0 0 0 ${X_RIGHT} ${yTop.toFixed(2)} ` +
      `L ${X_RIGHT} ${yBottom.toFixed(2)} ` +
      `A ${RX} ${RY} 0 0 1 ${X_LEFT} ${yBottom.toFixed(2)} Z`;

    const seamPath =
      `M ${X_LEFT} ${yBottom.toFixed(2)} ` +
      `A ${RX} ${RY} 0 0 0 ${X_RIGHT} ${yBottom.toFixed(2)}`;

    slices.push({
      ...spec,
      yTop,
      yBottom,
      bodyPath,
      seamPath,
      topCapCenterY: yTop,
    });
  }

  return slices;
});

/**
 * Compute crisp rounded-elbow leader line linking hovered slice to its legend dot.
 */
const activeConnector = computed<ConnectorGeometry | null>(() => {
  void layoutTick.value;
  const key = hoveredKey.value;
  if (!key || !stageRef.value || !cylinderSvgRef.value) return null;

  const slice = renderedSlices.value.find((s) => s.key === key);
  const dotEl = dotRefs[key];
  if (!slice || !dotEl) return null;

  const stageRect = stageRef.value.getBoundingClientRect();
  const svgRect = cylinderSvgRef.value.getBoundingClientRect();
  const dotRect = dotEl.getBoundingClientRect();

  if (
    stageRect.width === 0 ||
    stageRect.height === 0 ||
    svgRect.width === 0 ||
    svgRect.height === 0
  ) {
    return null;
  }

  const scaleX = svgRect.width / VB_W;
  const scaleY = svgRect.height / VB_H;

  const isLegendLeft = dotRect.left + dotRect.width / 2 < svgRect.left + svgRect.width / 2;
  const x1 = isLegendLeft
    ? svgRect.left - stageRect.left + X_LEFT * scaleX - 1
    : svgRect.left - stageRect.left + X_RIGHT * scaleX + 1;
  const y1 = svgRect.top - stageRect.top + ((slice.yTop + slice.yBottom) / 2) * scaleY;
  const x2 = isLegendLeft
    ? dotRect.right - stageRect.left - 2
    : dotRect.left - stageRect.left + 2;
  const y2 = dotRect.top + dotRect.height / 2 - stageRect.top;

  const dx = x2 - x1;
  const sx = dx >= 0 ? 1 : -1;
  const mx = x1 + dx * 0.42;
  const dy = y2 - y1;
  const r = Math.min(8, Math.abs(dy) / 2, Math.abs(dx) / 3);

  let path: string;
  if (Math.abs(dy) < 1 || r < 0.5) {
    path = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  } else {
    const sy = dy > 0 ? 1 : -1;
    path =
      `M ${x1.toFixed(1)} ${y1.toFixed(1)} ` +
      `L ${(mx - sx * r).toFixed(1)} ${y1.toFixed(1)} ` +
      `Q ${mx.toFixed(1)} ${y1.toFixed(1)}, ${mx.toFixed(1)} ${(y1 + sy * r).toFixed(1)} ` +
      `L ${mx.toFixed(1)} ${(y2 - sy * r).toFixed(1)} ` +
      `Q ${mx.toFixed(1)} ${y2.toFixed(1)}, ${(mx + sx * r).toFixed(1)} ${y2.toFixed(1)} ` +
      `L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  return {
    key,
    x1,
    y1,
    path,
    colorVar: `var(--dot-${key})`,
    width: stageRect.width,
    height: stageRect.height,
  };
});

watch(locale, () => {
  void nextTick(() => {
    layoutTick.value++;
  });
});

const confirmDialogTitle = computed(() => {
  if (confirmTarget.value === 'system') return t('mine.cache.confirmSystemTitle');
  if (confirmTarget.value === 'dutyHelper') return t('mine.cache.confirmDutyTitle');
  return t('mine.cache.confirmCustomTitle');
});

const confirmDialogMessage = computed(() => {
  if (confirmTarget.value === 'system') return t('mine.cache.confirmSystemMessage');
  if (confirmTarget.value === 'dutyHelper') return t('mine.cache.confirmDutyMessage');
  return t('mine.cache.confirmCustomMessage');
});

function handleClearClick(key: BucketKey): void {
  if (clearingKey.value !== null || sizes.value[key] === 0) return;
  if (key === 'customCourses' || key === 'dutyHelper' || key === 'system') {
    confirmTarget.value = key;
    return;
  }
  void executeClear(key);
}

async function executeClear(key: BucketKey): Promise<void> {
  if (clearingKey.value !== null || sizes.value[key] === 0) return;
  const spec = BUCKETS.find((b) => b.key === key);
  if (!spec || spec.action !== 'clear') return;

  clearingKey.value = key;
  try {
    if (key === 'fonts') {
      await clearFontCache();
      if (settingsStore.font !== 'system') {
        await settingsStore.setFont('system');
      }
    } else if (key === 'wallpaper') {
      await settingsStore.clearWallpaper();
    } else if (key === 'schedule') {
      if (authStore.isLocalActive) return;
      scheduleStore.clearLocalSchedule();
    } else if (key === 'customCourses') {
      customCoursesStore.clearAccount(authStore.activeAccountId);
    } else if (key === 'dutyHelper') {
      dutyHelperStore.clearLocalData();
    } else if (key === 'system') {
      scheduleStore.resetView();
      await settingsStore.resetAll();
    }
    await refreshSizes();
    if (!unmounted) {
      toast.success(t('mine.cache.clearedItem', { name: t(spec.titleKey) }));
    }
  } catch (err) {
    if (!unmounted) {
      toast.error(formatApiError(err));
    }
  } finally {
    if (!unmounted) {
      clearingKey.value = null;
    }
  }
}

function confirmClearTarget(): void {
  const target = confirmTarget.value;
  confirmTarget.value = null;
  if (target) {
    void executeClear(target);
  }
}

function goToAccountManager(): void {
  void router.push('/mine/accounts');
}

function gradId(key: BucketKey): string {
  return `${uid}-slice-${key}`;
}

function capGradId(key: BucketKey): string {
  return `${uid}-cap-${key}`;
}

const cylinderShellPath =
  `M ${X_LEFT} ${CYL_TOP_Y} ` +
  `A ${RX} ${RY} 0 0 0 ${X_RIGHT} ${CYL_TOP_Y} ` +
  `L ${X_RIGHT} ${CYL_BASE_Y} ` +
  `A ${RX} ${RY} 0 0 1 ${X_LEFT} ${CYL_BASE_Y} Z`;

const cylinderClipPath =
  `M ${X_LEFT} ${CYL_TOP_Y} ` +
  `A ${RX} ${RY} 0 0 1 ${X_RIGHT} ${CYL_TOP_Y} ` +
  `L ${X_RIGHT} ${CYL_BASE_Y} ` +
  `A ${RX} ${RY} 0 0 1 ${X_LEFT} ${CYL_BASE_Y} Z`;

onMounted(async () => {
  if (typeof ResizeObserver !== 'undefined' && stageRef.value) {
    stageResizeObserver = new ResizeObserver(() => {
      layoutTick.value += 1;
    });
    stageResizeObserver.observe(stageRef.value);
  }

  try {
    await refreshSizes();
  } finally {
    loading.value = false;
  }
});

onBeforeUnmount(() => {
  unmounted = true;
  refreshSeq += 1;
  if (stageResizeObserver) {
    stageResizeObserver.disconnect();
    stageResizeObserver = null;
  }
  if (tweenRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(tweenRafId);
    tweenRafId = null;
  }
});
</script>

<template>
  <div class="cache-pane">
    <div ref="stageRef" class="cache-stage">
      <!-- Left Column: Refined 3D translucent glass storage cylinder -->
      <div class="cylinder-col" aria-hidden="true">
        <svg
          ref="cylinderSvgRef"
          class="cylinder-svg"
          :viewBox="`0 0 ${VB_W} ${VB_H}`"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <!-- Outer cylinder clip for internal glass reflection ribbons -->
            <clipPath :id="`${uid}-cyl-clip`">
              <path :d="cylinderClipPath" />
            </clipPath>

            <!-- Outer glass shell gradient -->
            <linearGradient
              :id="`${uid}-glass-body`"
              x1="11"
              y1="0"
              x2="89"
              y2="0"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stop-color="var(--cyl-glass-0)" />
              <stop offset="22%" stop-color="var(--cyl-glass-1)" />
              <stop offset="68%" stop-color="var(--cyl-glass-2)" />
              <stop offset="100%" stop-color="var(--cyl-glass-3)" />
            </linearGradient>

            <!-- Glossy cylindrical front reflection overlay -->
            <linearGradient
              :id="`${uid}-glass-sheen`"
              x1="11"
              y1="0"
              x2="89"
              y2="0"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stop-color="var(--cyl-sheen-edge)" />
              <stop offset="11%" stop-color="var(--cyl-sheen-peak)" />
              <stop offset="24%" stop-color="var(--cyl-sheen-soft)" />
              <stop offset="46%" stop-color="var(--cyl-sheen-zero)" />
              <stop offset="86%" stop-color="var(--cyl-sheen-zero)" />
              <stop offset="95%" stop-color="var(--cyl-sheen-rim)" />
              <stop offset="100%" stop-color="var(--cyl-sheen-zero)" />
            </linearGradient>

            <!-- Soft ground ambient shadow -->
            <radialGradient :id="`${uid}-base-shadow`" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="var(--cyl-shadow)" />
              <stop offset="65%" stop-color="var(--cyl-shadow-mid)" />
              <stop offset="100%" stop-color="transparent" />
            </radialGradient>

            <!-- Per-slice 5-stop 3D cylindrical body lighting -->
            <linearGradient
              v-for="spec in BUCKETS"
              :id="gradId(spec.key)"
              :key="spec.key"
              x1="11"
              y1="0"
              x2="89"
              y2="0"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" :stop-color="spec.stopVars[0]" />
              <stop offset="20%" :stop-color="spec.stopVars[1]" />
              <stop offset="50%" :stop-color="spec.stopVars[2]" />
              <stop offset="84%" :stop-color="spec.stopVars[3]" />
              <stop offset="100%" :stop-color="spec.stopVars[4]" />
            </linearGradient>

            <!-- Per-slice top elliptical plane lighting -->
            <linearGradient
              v-for="spec in BUCKETS"
              :id="capGradId(spec.key)"
              :key="`cap-${spec.key}`"
              x1="16"
              y1="0"
              x2="84"
              y2="24"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" :stop-color="spec.capVars[0]" />
              <stop offset="100%" :stop-color="spec.capVars[1]" />
            </linearGradient>
          </defs>

          <!-- Ambient base shadow -->
          <ellipse cx="50" cy="357" rx="43" ry="12" :fill="`url(#${uid}-base-shadow)`" />

          <!-- Empty translucent glass cylinder interior -->
          <path :d="cylinderShellPath" :fill="`url(#${uid}-glass-body)`" />

          <!-- Subtle inner base ellipse for hollow tube depth -->
          <ellipse
            :cx="CX"
            :cy="CYL_BASE_Y"
            :rx="RX - 2"
            :ry="RY - 0.8"
            stroke="var(--cyl-inner-ring)"
            stroke-width="0.75"
            fill="none"
          />

          <!-- Top glass double-ring lip -->
          <ellipse
            :cx="CX"
            :cy="CYL_TOP_Y"
            :rx="RX"
            :ry="RY"
            fill="var(--cyl-cap-fill)"
            stroke="var(--cyl-cap-stroke)"
            stroke-width="1"
          />
          <ellipse
            :cx="CX"
            :cy="CYL_TOP_Y"
            :rx="RX - 3.2"
            :ry="RY - 1.2"
            fill="var(--cyl-bore-fill)"
            stroke="var(--cyl-bore-stroke)"
            stroke-width="0.75"
          />

          <!-- Bottom-to-top 3D stacked storage discs -->
          <g
            v-for="(slice, idx) in renderedSlices"
            :key="slice.key"
            class="cylinder-slice"
            :class="{
              'is-hovered': hoveredKey === slice.key,
              'is-dimmed': hoveredKey !== null && hoveredKey !== slice.key,
            }"
            @pointerenter="hoveredKey = slice.key"
            @pointerleave="hoveredKey = null"
          >
            <path :d="slice.bodyPath" :fill="`url(#${gradId(slice.key)})`" />
            <ellipse
              :cx="CX"
              :cy="slice.topCapCenterY"
              :rx="RX"
              :ry="RY"
              :fill="`url(#${capGradId(slice.key)})`"
            />
            <path
              v-if="idx > 0"
              :d="slice.seamPath"
              stroke="var(--cyl-slice-sep)"
              stroke-width="0.7"
              fill="none"
            />
            <ellipse
              v-if="idx === renderedSlices.length - 1"
              :cx="CX"
              :cy="slice.topCapCenterY"
              :rx="RX - 0.4"
              :ry="RY - 0.2"
              stroke="var(--cyl-meniscus)"
              stroke-width="0.95"
              fill="none"
            />
          </g>

          <!-- Clipped glossy glass highlights over filled & empty wall -->
          <g :clip-path="`url(#${uid}-cyl-clip)`" pointer-events="none">
            <path :d="cylinderShellPath" :fill="`url(#${uid}-glass-sheen)`" />
            <rect
              x="16.5"
              :y="CYL_TOP_Y + 4"
              width="4.2"
              :height="CYL_BASE_Y - CYL_TOP_Y + 8"
              rx="2.1"
              fill="var(--cyl-ribbon-highlight)"
            />
          </g>

          <!-- Outer glass wall contour & front lip highlight -->
          <path
            :d="`M ${X_LEFT} ${CYL_TOP_Y} L ${X_LEFT} ${CYL_BASE_Y} A ${RX} ${RY} 0 0 0 ${X_RIGHT} ${CYL_BASE_Y} L ${X_RIGHT} ${CYL_TOP_Y}`"
            stroke="var(--cyl-rim-stroke)"
            stroke-width="0.9"
            fill="none"
            pointer-events="none"
          />
          <path
            :d="`M ${X_LEFT} ${CYL_TOP_Y} A ${RX} ${RY} 0 0 0 ${X_RIGHT} ${CYL_TOP_Y}`"
            stroke="var(--cyl-front-lip)"
            stroke-width="0.85"
            fill="none"
            pointer-events="none"
          />
        </svg>
      </div>

      <!-- Right Column: Category breakdown -->
      <div class="legend-col">
        <div
          v-for="item in categoryItems"
          :key="item.key"
          class="legend-row"
          :class="{ 'is-hovered': hoveredKey === item.key }"
          @pointerenter="hoveredKey = item.key"
          @pointerleave="hoveredKey = null"
        >
          <div class="legend-meta">
            <div class="legend-title-line">
              <span
                :ref="(el) => setDotRef(item.key, el)"
                class="legend-dot"
                :style="{ backgroundColor: item.dotVar }"
              />
              <span class="legend-label">{{ item.title }}</span>
            </div>
            <div class="legend-size">
              {{ loading ? '...' : item.formattedSize }}
            </div>
          </div>

          <button
            v-if="item.action === 'clear'"
            type="button"
            class="pill-btn"
            :disabled="loading || clearingKey !== null || item.bytes === 0"
            @click="handleClearClick(item.key)"
          >
            <span>{{ t('mine.cache.clearAction') }}</span>
          </button>
          <button
            v-else
            type="button"
            class="pill-btn"
            :disabled="loading || item.bytes === 0"
            @click="goToAccountManager"
          >
            <span>{{ t('mine.cache.manageAction') }}</span>
          </button>
        </div>
      </div>

      <!-- Crisp rounded-elbow hover connector overlay -->
      <Transition name="connector">
        <svg
          v-if="activeConnector"
          :key="activeConnector.key"
          class="connector-overlay"
          :viewBox="`0 0 ${activeConnector.width} ${activeConnector.height}`"
          aria-hidden="true"
        >
          <path
            class="connector-line"
            pathLength="1"
            :d="activeConnector.path"
            :stroke="activeConnector.colorVar"
            stroke-width="1.35"
            stroke-linecap="round"
            stroke-linejoin="round"
            fill="none"
          />
          <circle
            :cx="activeConnector.x1"
            :cy="activeConnector.y1"
            r="2.2"
            :fill="activeConnector.colorVar"
          />
        </svg>
      </Transition>
    </div>

    <ConfirmDialog
      :open="confirmTarget !== null"
      :title="confirmDialogTitle"
      :message="confirmDialogMessage"
      :confirm-text="t('mine.cache.confirmClear')"
      :cancel-text="t('app.cancel')"
      danger
      @confirm="confirmClearTarget"
      @cancel="confirmTarget = null"
    />
  </div>
</template>

<style scoped>
.cache-pane {
  /* Light mode glass cylinder tokens */
  --cyl-glass-0: rgba(255, 255, 255, 0.78);
  --cyl-glass-1: rgba(241, 246, 252, 0.52);
  --cyl-glass-2: rgba(227, 234, 244, 0.42);
  --cyl-glass-3: rgba(206, 216, 232, 0.58);
  --cyl-cap-fill: rgba(255, 255, 255, 0.76);
  --cyl-cap-stroke: rgba(255, 255, 255, 0.94);
  --cyl-bore-fill: rgba(236, 242, 249, 0.45);
  --cyl-bore-stroke: rgba(15, 23, 42, 0.08);
  --cyl-inner-ring: rgba(15, 23, 42, 0.09);
  --cyl-sheen-edge: rgba(255, 255, 255, 0.14);
  --cyl-sheen-peak: rgba(255, 255, 255, 0.44);
  --cyl-sheen-soft: rgba(255, 255, 255, 0.16);
  --cyl-sheen-zero: rgba(255, 255, 255, 0);
  --cyl-sheen-rim: rgba(255, 255, 255, 0.24);
  --cyl-ribbon-highlight: rgba(255, 255, 255, 0.22);
  --cyl-rim-stroke: rgba(15, 23, 42, 0.11);
  --cyl-front-lip: rgba(255, 255, 255, 0.75);
  --cyl-slice-sep: rgba(255, 255, 255, 0.36);
  --cyl-meniscus: rgba(255, 255, 255, 0.58);
  --cyl-shadow: rgba(15, 23, 42, 0.14);
  --cyl-shadow-mid: rgba(15, 23, 42, 0.06);

  /* Light mode 3D slice palettes (5 body stops + 2 cap stops + dot) */
  --dot-fonts: #f5c318;
  --s-fonts-0: #ebba12;
  --s-fonts-1: #ffd854;
  --s-fonts-2: #f6c416;
  --s-fonts-3: #d8a105;
  --s-fonts-4: #eab71c;
  --s-fonts-cap-a: #ffea88;
  --s-fonts-cap-b: #f7cd35;

  --dot-wallpaper: #ff8533;
  --s-wallpaper-0: #e96f1d;
  --s-wallpaper-1: #ffa96c;
  --s-wallpaper-2: #ff822d;
  --s-wallpaper-3: #d95d10;
  --s-wallpaper-4: #ef7726;
  --s-wallpaper-cap-a: #ffc396;
  --s-wallpaper-cap-b: #ff9247;

  --dot-schedule: #2ca7f5;
  --s-schedule-0: #1f90dc;
  --s-schedule-1: #6cc5ff;
  --s-schedule-2: #28a1ee;
  --s-schedule-3: #117ac0;
  --s-schedule-4: #2a9be4;
  --s-schedule-cap-a: #98d8ff;
  --s-schedule-cap-b: #49b6fb;

  --dot-customCourses: #9666f7;
  --s-customCourses-0: #7f51df;
  --s-customCourses-1: #b692ff;
  --s-customCourses-2: #9260f5;
  --s-customCourses-3: #6c3cce;
  --s-customCourses-4: #8758e6;
  --s-customCourses-cap-a: #d2bbff;
  --s-customCourses-cap-b: #a57cff;

  --dot-dutyHelper: #f06292;
  --s-dutyHelper-0: #d84b7b;
  --s-dutyHelper-1: #ff94b8;
  --s-dutyHelper-2: #ec5b8c;
  --s-dutyHelper-3: #c23868;
  --s-dutyHelper-4: #df5282;
  --s-dutyHelper-cap-a: #ffc0d5;
  --s-dutyHelper-cap-b: #f476a1;

  --dot-system: #aab4c7;
  --s-system-0: #939eb3;
  --s-system-1: #cdd6e6;
  --s-system-2: #b0bacd;
  --s-system-3: #8691a6;
  --s-system-4: #a2adbf;
  --s-system-cap-a: #e2e8f4;
  --s-system-cap-b: #bfc9da;

  --dot-otherAccounts: #26c281;
  --s-otherAccounts-0: #1aa86d;
  --s-otherAccounts-1: #62dfa9;
  --s-otherAccounts-2: #24bd7d;
  --s-otherAccounts-3: #118c58;
  --s-otherAccounts-4: #20ae73;
  --s-otherAccounts-cap-a: #90efc5;
  --s-otherAccounts-cap-b: #44ce94;

  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: clamp(44px, 8vh, 72px) 22px 32px;
}

[data-theme='dark'] .cache-pane {
  /* Dark mode smoked borosilicate crystal cylinder tokens */
  --cyl-glass-0: rgba(255, 255, 255, 0.14);
  --cyl-glass-1: rgba(255, 255, 255, 0.06);
  --cyl-glass-2: rgba(18, 24, 34, 0.28);
  --cyl-glass-3: rgba(255, 255, 255, 0.11);
  --cyl-cap-fill: rgba(255, 255, 255, 0.12);
  --cyl-cap-stroke: rgba(255, 255, 255, 0.26);
  --cyl-bore-fill: rgba(12, 16, 24, 0.34);
  --cyl-bore-stroke: rgba(255, 255, 255, 0.16);
  --cyl-inner-ring: rgba(255, 255, 255, 0.16);
  --cyl-sheen-edge: rgba(255, 255, 255, 0.05);
  --cyl-sheen-peak: rgba(255, 255, 255, 0.22);
  --cyl-sheen-soft: rgba(255, 255, 255, 0.08);
  --cyl-sheen-zero: rgba(255, 255, 255, 0);
  --cyl-sheen-rim: rgba(255, 255, 255, 0.14);
  --cyl-ribbon-highlight: rgba(255, 255, 255, 0.12);
  --cyl-rim-stroke: rgba(255, 255, 255, 0.18);
  --cyl-front-lip: rgba(255, 255, 255, 0.32);
  --cyl-slice-sep: rgba(255, 255, 255, 0.2);
  --cyl-meniscus: rgba(255, 255, 255, 0.42);
  --cyl-shadow: rgba(0, 0, 0, 0.48);
  --cyl-shadow-mid: rgba(0, 0, 0, 0.2);

  /* Dark mode jewel-toned luminous 3D slices */
  --dot-fonts: #fbcf48;
  --s-fonts-0: #b8880c;
  --s-fonts-1: #ffd866;
  --s-fonts-2: #e3af1d;
  --s-fonts-3: #996d04;
  --s-fonts-4: #c8981a;
  --s-fonts-cap-a: #ffe68e;
  --s-fonts-cap-b: #f1bf30;

  --dot-wallpaper: #ff8e47;
  --s-wallpaper-0: #bc4f10;
  --s-wallpaper-1: #ffa66b;
  --s-wallpaper-2: #ea7128;
  --s-wallpaper-3: #9e3d08;
  --s-wallpaper-4: #cf5e1c;
  --s-wallpaper-cap-a: #ffc094;
  --s-wallpaper-cap-b: #f6853c;

  --dot-schedule: #4db8ff;
  --s-schedule-0: #166cb3;
  --s-schedule-1: #74caff;
  --s-schedule-2: #2d9ae6;
  --s-schedule-3: #0e5494;
  --s-schedule-4: #2482c9;
  --s-schedule-cap-a: #a3ddff;
  --s-schedule-cap-b: #4cb5f7;

  --dot-customCourses: #ac85ff;
  --s-customCourses-0: #6038b8;
  --s-customCourses-1: #bea0ff;
  --s-customCourses-2: #8557e6;
  --s-customCourses-3: #4b289c;
  --s-customCourses-4: #7246cf;
  --s-customCourses-cap-a: #d7c2ff;
  --s-customCourses-cap-b: #a278ff;

  --dot-dutyHelper: #ff7aa8;
  --s-dutyHelper-0: #b03662;
  --s-dutyHelper-1: #ff9ec0;
  --s-dutyHelper-2: #e05384;
  --s-dutyHelper-3: #8f264c;
  --s-dutyHelper-4: #c74270;
  --s-dutyHelper-cap-a: #ffc2d8;
  --s-dutyHelper-cap-b: #f26c9b;

  --dot-system: #8f9bb0;
  --s-system-0: #4c566b;
  --s-system-1: #9ba8bd;
  --s-system-2: #6d798f;
  --s-system-3: #3e4759;
  --s-system-4: #606b80;
  --s-system-cap-a: #b8c3d6;
  --s-system-cap-b: #828ea6;

  --dot-otherAccounts: #36d399;
  --s-otherAccounts-0: #158059;
  --s-otherAccounts-1: #6ee7b7;
  --s-otherAccounts-2: #26b07c;
  --s-otherAccounts-3: #0e6344;
  --s-otherAccounts-4: #1e9668;
  --s-otherAccounts-cap-a: #9ef2d0;
  --s-otherAccounts-cap-b: #45c795;
}

.cache-stage {
  position: relative;
  display: grid;
  grid-template-columns: 100px minmax(0, auto);
  justify-content: center;
  align-items: center;
  gap: 36px;
  width: 100%;
}

.cylinder-col {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 0;
}

.cylinder-svg {
  width: 96px;
  height: auto;
  max-height: 360px;
  display: block;
  overflow: visible;
}

.cylinder-slice {
  cursor: default;
  transition: opacity 0.18s ease, filter 0.18s ease;
}

.cylinder-slice.is-hovered {
  filter: brightness(1.09) saturate(1.06);
}

.cylinder-slice.is-dimmed {
  opacity: 0.56;
}

.legend-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 216px;
}

.legend-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 9px 10px;
  border-radius: 12px;
  transition: background-color 0.18s ease;
}

.legend-row.is-hovered {
  background: var(--surface-hover, rgba(127, 127, 127, 0.08));
}

.legend-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.legend-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
}

.legend-label {
  font-size: 13px;
  line-height: 1.3;
  color: var(--text-2);
}

.legend-size {
  padding-inline-start: 16px;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  color: var(--text-1);
}

.connector-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
  z-index: 3;
}

.connector-line {
  opacity: 0.85;
  stroke-dasharray: 1;
  stroke-dashoffset: 0;
}

.connector-enter-active {
  transition: opacity 0.18s ease;
}

.connector-leave-active {
  transition: opacity 0.12s ease;
}

.connector-enter-active .connector-line {
  transition: stroke-dashoffset 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}

.connector-enter-from,
.connector-leave-to {
  opacity: 0;
}

.connector-enter-from .connector-line {
  stroke-dashoffset: 1;
}

@media (prefers-reduced-motion: reduce) {
  .connector-enter-active .connector-line {
    transition: none;
  }
}

.cache-pane .pill-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
  pointer-events: none;
}

@container app (max-width: 599px) {
  .cache-pane {
    gap: 20px;
    padding: clamp(36px, 7vh, 56px) 14px 28px;
  }

  .cache-stage {
    grid-template-columns: 78px minmax(0, auto);
    gap: 20px;
  }

  .cylinder-svg {
    width: 76px;
    max-height: 300px;
  }

  .legend-col {
    min-width: 196px;
  }

  .legend-row {
    padding: 7px 6px;
    gap: 16px;
  }

  .legend-label {
    font-size: 12.5px;
  }

  .legend-size {
    font-size: 15.5px;
  }
}
</style>
