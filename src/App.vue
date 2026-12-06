<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import ModalScrimHost from '@/components/ui/ModalScrimHost.vue';
import ToastHost from '@/components/ui/ToastHost.vue';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import AppShell, { createShellViewResolver } from '@/layouts/AppShell.vue';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';

const FrostedBackdrop = defineAsyncComponent(
  () => import('@/components/ui/FrostedBackdrop.vue')
);
const ReauthDrawer = defineAsyncComponent(() => import('@/components/ReauthDrawer.vue'));
const ThemeTransitionOverlay = defineAsyncComponent(
  () => import('@/components/ui/ThemeTransitionOverlay.vue')
);
const GlobalScrollbarOverlay = defineAsyncComponent(
  () => import('@/components/ui/GlobalScrollbarOverlay.vue')
);

const route = useRoute();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();

const STANDALONE_ROUTE_NAMES = new Set(['login', 'onboarding']);
const standaloneComponentCache = new Map<string, Component>();
const resolveShellView = createShellViewResolver();

function resolveStandaloneComponent(
  comp: Component | undefined,
  viewRoute: { name?: unknown }
): Component | null {
  const key = typeof viewRoute.name === 'string' && STANDALONE_ROUTE_NAMES.has(viewRoute.name)
    ? viewRoute.name
    : '';
  if (!key) return null;
  if (comp) {
    standaloneComponentCache.set(key, comp);
  }
  return standaloneComponentCache.get(key) ?? null;
}

const isStandaloneRoute = computed(
  () => typeof route.name === 'string' && STANDALONE_ROUTE_NAMES.has(route.name)
);
const activeStandaloneKey = computed(() => (isStandaloneRoute.value ? String(route.name) : ''));
const ambientReady = ref(false);
let ambientRafId: number | null = null;
let ambientIdleId: number | null = null;
let ambientTimerId: number | null = null;

onMounted(() => {
  const enableAmbient = () => {
    ambientReady.value = true;
  };
  const scheduleAmbient = () => {
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      ambientIdleId = window.requestIdleCallback(enableAmbient, { timeout: 120 });
    } else if (typeof window !== 'undefined') {
      ambientTimerId = window.setTimeout(enableAmbient, 80);
    } else {
      enableAmbient();
    }
  };
  if (typeof requestAnimationFrame === 'function') {
    ambientRafId = requestAnimationFrame(() => {
      ambientRafId = null;
      scheduleAmbient();
    });
  } else {
    scheduleAmbient();
  }
});

onBeforeUnmount(() => {
  if (ambientRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(ambientRafId);
    ambientRafId = null;
  }
  if (
    ambientIdleId !== null &&
    typeof window !== 'undefined' &&
    typeof window.cancelIdleCallback === 'function'
  ) {
    window.cancelIdleCallback(ambientIdleId);
    ambientIdleId = null;
  }
  if (ambientTimerId !== null && typeof window !== 'undefined') {
    window.clearTimeout(ambientTimerId);
    ambientTimerId = null;
  }
});

const appStageDirection = ref<'next' | 'prev'>('next');
const hasRootSwitched = ref(false);
const lastLoginWasAddMode = ref(
  route.name === 'login' &&
    (route.query.mode === 'add' || route.query.local === '1' || route.query.ai === '1')
);
const lastOnboardingWasPreview = ref(
  route.name === 'onboarding' && route.query.preview === '1'
);
const appStageTransitionName = computed(() =>
  appStageDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);

watch(
  () =>
    [
      isStandaloneRoute.value,
      activeStandaloneKey.value,
      route.path,
      route.query.mode,
      route.query.local,
      route.query.ai,
      route.query.preview,
    ] as const,
  (
    [nextStandalone, nextKey, nextPath, nextMode, nextLocal, nextAi, nextPreview],
    [prevStandalone, prevKey]
  ) => {
    const nextIsAdd =
      nextKey === 'login' && (nextMode === 'add' || nextLocal === '1' || nextAi === '1');
    const nextIsPreview = nextKey === 'onboarding' && nextPreview === '1';

    if (nextStandalone !== prevStandalone || (nextStandalone && nextKey !== prevKey)) {
      hasRootSwitched.value = true;
      pauseBackdropTemporarily(420);
      if (nextStandalone) {
        if (nextKey === 'login') {
          appStageDirection.value = prevStandalone && prevKey === 'onboarding'
            ? 'next'
            : nextIsAdd
              ? 'next'
              : 'prev';
        } else {
          // Entering onboarding: slide forward when previewed from About, backward if forced back.
          appStageDirection.value = nextIsPreview ? 'next' : 'prev';
        }
      } else {
        if (prevKey === 'onboarding' && lastOnboardingWasPreview.value) {
          appStageDirection.value = 'prev';
        } else if (prevKey === 'login' && lastLoginWasAddMode.value && nextPath.startsWith('/mine')) {
          appStageDirection.value = 'prev';
        } else {
          appStageDirection.value = 'next';
        }
      }
    }

    if (nextKey === 'login') {
      lastLoginWasAddMode.value = nextIsAdd;
    } else if (nextKey === 'onboarding') {
      lastOnboardingWasPreview.value = nextIsPreview;
    }
  }
);

const MAX_WALLPAPER_BLUR_PX = 24;

const appRootStyle = computed(() =>
  settingsStore.isWallpaperActive
    ? {
        '--wallpaper-blur': `${Number(((settingsStore.wallpaperBlur / 100) * MAX_WALLPAPER_BLUR_PX).toFixed(2))}px`,
      }
    : undefined
);
</script>

<template>
  <div
    class="app-root"
    :class="{
      'has-wallpaper': settingsStore.isWallpaperActive,
      'has-root-switched': hasRootSwitched,
    }"
    :style="appRootStyle"
  >
    <FrostedBackdrop v-if="ambientReady && !settingsStore.isWallpaperActive" />
    <div
      v-else-if="settingsStore.isWallpaperActive"
      class="app-wallpaper-layer"
      :style="{
        backgroundImage: `url(${settingsStore.wallpaperUrl})`,
        opacity: (100 - settingsStore.wallpaperOpacity) / 100,
      }"
      aria-hidden="true"
    ></div>

    <div
      class="app-glass-canvas"
      :class="{ 'is-full': isStandaloneRoute }"
      aria-hidden="true"
    ></div>

    <RouterView v-slot="{ Component, route: viewRoute }">
      <Transition :name="appStageTransitionName" mode="out-in">
        <div v-if="isStandaloneRoute" :key="activeStandaloneKey" class="app-stage">
          <component
            :is="resolveStandaloneComponent(Component, viewRoute)"
            v-if="resolveStandaloneComponent(Component, viewRoute)"
          />
        </div>
        <div v-else key="shell" class="app-stage">
          <AppShell v-slot="{ tabTransitionName }">
            <Transition :name="tabTransitionName" mode="out-in">
              <component
                :is="resolveShellView(Component, viewRoute)?.component"
                v-if="resolveShellView(Component, viewRoute)"
                :key="resolveShellView(Component, viewRoute)!.tab"
              />
            </Transition>
          </AppShell>
        </div>
      </Transition>
    </RouterView>
  </div>
  <ModalScrimHost />
  <ReauthDrawer v-if="authStore.reauthPrompt.open" />
  <GlobalScrollbarOverlay v-if="ambientReady" />
  <ToastHost />
  <ThemeTransitionOverlay v-if="settingsStore.themeTransition.active" />
</template>
