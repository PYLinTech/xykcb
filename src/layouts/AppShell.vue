<script lang="ts">
import type { Component as ShellComponent } from 'vue';

export type PrimaryTab = 'schedule' | 'features' | 'mine';

const STANDALONE_ROUTE_NAMES = new Set(['login', 'onboarding']);

export function resolvePrimaryTab(path: string): PrimaryTab {
  if (path.startsWith('/features')) return 'features';
  if (path.startsWith('/mine')) return 'mine';
  return 'schedule';
}

export function createShellViewResolver() {
  let lastShellView: { component: ShellComponent; tab: PrimaryTab } | null = null;
  return (
    comp: ShellComponent | undefined,
    viewRoute: { name?: unknown; path: string }
  ): { component: ShellComponent; tab: PrimaryTab } | null => {
    if (comp && !STANDALONE_ROUTE_NAMES.has(String(viewRoute.name || ''))) {
      lastShellView = { component: comp, tab: resolvePrimaryTab(viewRoute.path) };
    }
    return lastShellView;
  };
}
</script>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterView, useRoute, useRouter } from 'vue-router';
import AppLogo from '@/components/ui/AppLogo.vue';
import type { NavBarItem } from '@/components/liquid-glass/LiquidGlassNavBar.vue';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useViewport } from '@/composables/useViewport';

const ROUTE_MASK_DELAY_MS = 160;

const CollapsibleBottomTabBar = defineAsyncComponent(
  () => import('@/components/liquid-glass/CollapsibleBottomTabBar.vue')
);
const LiquidGlassNavBar = defineAsyncComponent(
  () => import('@/components/liquid-glass/LiquidGlassNavBar.vue')
);

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { tier } = useViewport();
const tabbarCollapsed = ref(false);
const pendingTab = ref<string | null>(null);
const showRouteLoadingMask = ref(false);
let navSeq = 0;
let routeMaskTimer: ReturnType<typeof setTimeout> | null = null;

const lastTabPaths = {
  features: '/features',
  mine: '/mine',
};

const TAB_ORDER: Record<PrimaryTab, number> = {
  schedule: 0,
  features: 1,
  mine: 2,
};

const routeTab = ref<PrimaryTab>(
  !STANDALONE_ROUTE_NAMES.has(String(route.name || ''))
    ? resolvePrimaryTab(route.path)
    : 'schedule'
);
const tabDirection = ref<'next' | 'prev'>('next');
const hasSwitchedTab = ref(false);
const suppressTabLeave = ref(false);
const tabTransitionName = computed(() => {
  if (suppressTabLeave.value) {
    return tabDirection.value === 'next' ? 'tab-enter-next' : 'tab-enter-prev';
  }
  return tabDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev';
});

watch(
  () => [route.name, route.path] as const,
  ([name, path]) => {
    if (STANDALONE_ROUTE_NAMES.has(String(name || ''))) return;
    const next = resolvePrimaryTab(path);
    const prev = routeTab.value;
    if (next === prev) return;
    hasSwitchedTab.value = true;
    suppressTabLeave.value = showRouteLoadingMask.value;
    pauseBackdropTemporarily(420);
    tabDirection.value = TAB_ORDER[next] >= TAB_ORDER[prev] ? 'next' : 'prev';
    routeTab.value = next;
  }
);

const resolveShellView = createShellViewResolver();

watch(
  () => route.path,
  (path) => {
    if (path.startsWith('/features')) {
      lastTabPaths.features = path;
    } else if (path.startsWith('/mine')) {
      lastTabPaths.mine = path;
    }
  },
  { immediate: true }
);

watch(
  () => route.fullPath,
  () => {
    if (pendingTab.value && routeTab.value === pendingTab.value) {
      pendingTab.value = null;
    }
  }
);

const isTabSwitching = computed(
  () => Boolean(pendingTab.value && pendingTab.value !== routeTab.value)
);

function clearRouteMaskTimer(): void {
  if (routeMaskTimer !== null) {
    clearTimeout(routeMaskTimer);
    routeMaskTimer = null;
  }
}

watch(
  isTabSwitching,
  (switching) => {
    clearRouteMaskTimer();
    if (!switching) {
      showRouteLoadingMask.value = false;
      return;
    }
    routeMaskTimer = setTimeout(() => {
      routeMaskTimer = null;
      if (isTabSwitching.value) {
        showRouteLoadingMask.value = true;
      }
    }, ROUTE_MASK_DELAY_MS);
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  clearRouteMaskTimer();
});

const navItems = computed<NavBarItem[]>(() => [
  {
    id: 'schedule',
    label: t('nav.schedule'),
    iconLine: 'ri-calendar-line',
    iconFill: 'ri-calendar-fill',
  },
  {
    id: 'features',
    label: t('nav.features'),
    iconLine: 'ri-function-line',
    iconFill: 'ri-function-fill',
  },
  {
    id: 'mine',
    label: t('nav.mine'),
    iconLine: 'ri-user-line',
    iconFill: 'ri-user-fill',
  },
]);

const prefetchedTabs = new Set<PrimaryTab>();

function prefetchTab(tab: PrimaryTab): void {
  if (prefetchedTabs.has(tab)) return;
  prefetchedTabs.add(tab);
  if (tab === 'features') {
    void import('@/views/FeaturesView.vue').catch(() => undefined);
  } else if (tab === 'mine') {
    void import('@/views/MineView.vue').catch(() => undefined);
  }
}

function prefetchSecondaryTabs(): void {
  prefetchTab('features');
  prefetchTab('mine');
}

const activeTab = computed<string>({
  get() {
    return pendingTab.value ?? routeTab.value;
  },
  set(tab) {
    if (tab === activeTab.value) return;
    pendingTab.value = tab;
    const targetPath =
      tab === 'features'
        ? lastTabPaths.features
        : tab === 'mine'
          ? lastTabPaths.mine
          : '/schedule';
    const seq = ++navSeq;
    void router
      .replace(targetPath)
      .catch(() => undefined)
      .finally(() => {
        if (seq === navSeq) {
          pendingTab.value = null;
        }
      });
  },
});
</script>

<template>
  <div class="app-shell">
    <div v-if="tier !== 'narrow'" class="nav-rail-zone">
      <div class="brand-mark ui-fade-in" :title="t('app.title')">
        <AppLogo />
      </div>

      <div
        class="vlg-rail-shell-wrap"
        @pointerenter.passive="prefetchSecondaryTabs"
        @touchstart.passive="prefetchSecondaryTabs"
      >
        <LiquidGlassNavBar
          v-model="activeTab"
          class="ui-fade-in"
          :items="navItems"
          orientation="vertical"
          :aria-label="t('nav.mainNav')"
        />
      </div>
    </div>

    <main
      class="app-views"
      :class="{
        'has-tab-switched': hasSwitchedTab,
        'is-route-loading': showRouteLoadingMask,
      }"
    >
      <div class="app-views-content" :aria-hidden="showRouteLoadingMask ? 'true' : undefined">
        <slot :tab-transition-name="tabTransitionName">
          <RouterView v-slot="{ Component, route: viewRoute }">
            <Transition :name="tabTransitionName" mode="out-in">
              <component
                :is="resolveShellView(Component, viewRoute)?.component"
                v-if="resolveShellView(Component, viewRoute)"
                :key="resolveShellView(Component, viewRoute)!.tab"
              />
            </Transition>
          </RouterView>
        </slot>
      </div>

      <Transition name="route-mask-fade">
        <div
          v-if="showRouteLoadingMask"
          class="route-switch-mask surface-main"
          role="status"
          aria-live="polite"
        >
          <div class="route-switch-body">
            <i class="ri-loader-4-line spinning route-switch-ico" aria-hidden="true"></i>
            <span class="route-switch-text">{{ t('app.loading') }}</span>
          </div>
        </div>
      </Transition>
    </main>
  </div>

  <div
    v-if="tier === 'narrow'"
    class="floating-tabbar-wrap"
    :class="{ 'is-collapsed': tabbarCollapsed }"
    @pointerenter.passive="prefetchSecondaryTabs"
    @touchstart.passive="prefetchSecondaryTabs"
  >
    <CollapsibleBottomTabBar
      v-model="activeTab"
      v-model:collapsed="tabbarCollapsed"
      class="ui-fade-in"
      :items="navItems"
      :aria-label="t('nav.bottomNav')"
      :collapse-label="t('nav.collapseNav')"
      :expand-label="t('nav.expandNav')"
    />
  </div>
</template>

<style scoped>
.app-views-content {
  width: 100%;
  height: 100%;
  min-width: 0;
  transition: opacity 0.18s ease;
}

.app-views.is-route-loading .app-views-content {
  opacity: 0;
  pointer-events: none;
}

.route-switch-mask {
  position: absolute;
  inset: 0;
  z-index: 15;
  background: transparent;
}

.route-switch-body {
  flex: 1;
  min-height: 200px;
  padding: 36px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
}

.route-switch-ico {
  font-size: 28px;
  color: var(--brand-ink);
}

.route-switch-text {
  font-size: 13.5px;
  color: var(--text-2);
}

.route-mask-fade-enter-active,
.route-mask-fade-leave-active {
  transition: opacity 0.18s ease;
}

.route-mask-fade-enter-from,
.route-mask-fade-leave-to {
  opacity: 0;
}
</style>
