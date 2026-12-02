<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch, type Component } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { FEATURE_KEYS, type FeatureKey } from '@/router';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useAuthStore } from '@/stores/auth';
import { useViewport } from '@/composables/useViewport';

const AcademicWarningsPanel = defineAsyncComponent(
  () => import('@/components/features/AcademicWarningsPanel.vue')
);
const CoupleSpacePanel = defineAsyncComponent(
  () => import('@/components/features/CoupleSpacePanel.vue')
);
const DutyHelperPane = defineAsyncComponent(
  () => import('@/components/features/DutyHelperPane.vue')
);
const ExamsPanel = defineAsyncComponent(() => import('@/components/features/ExamsPanel.vue'));
const GradesPanel = defineAsyncComponent(() => import('@/components/features/GradesPanel.vue'));
const IdleClassroomsPanel = defineAsyncComponent(
  () => import('@/components/features/IdleClassroomsPanel.vue')
);
const SocialGradesPanel = defineAsyncComponent(
  () => import('@/components/features/SocialGradesPanel.vue')
);
const TeachingProgressPanel = defineAsyncComponent(
  () => import('@/components/features/TeachingProgressPanel.vue')
);
const TextbooksPanel = defineAsyncComponent(
  () => import('@/components/features/TextbooksPanel.vue')
);
const TrainingPlanPanel = defineAsyncComponent(
  () => import('@/components/features/TrainingPlanPanel.vue')
);

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const { tier } = useViewport();

interface FeatureMeta {
  key: FeatureKey;
  icon: string;
  tone: string;
  component: Component;
}

type FeatureGroupKey = 'featured' | 'academic';

interface FeatureGroup {
  key: FeatureGroupKey;
  items: FeatureMeta[];
}

const FEATURE_GROUPS: FeatureGroup[] = [
  {
    key: 'featured',
    items: [
      { key: 'duty', icon: 'ri-calendar-check-line', tone: 'tone-indigo', component: DutyHelperPane },
      { key: 'couple', icon: 'ri-heart-3-line', tone: 'tone-couple', component: CoupleSpacePanel },
    ],
  },
  {
    key: 'academic',
    items: [
      { key: 'grades', icon: 'ri-line-chart-line', tone: 'tone-emerald', component: GradesPanel },
      {
        key: 'social-grades',
        icon: 'ri-award-line',
        tone: 'tone-amber',
        component: SocialGradesPanel,
      },
      { key: 'exams', icon: 'ri-file-list-3-line', tone: 'tone-rose', component: ExamsPanel },
      {
        key: 'training-plan',
        icon: 'ri-graduation-cap-line',
        tone: 'tone-blue',
        component: TrainingPlanPanel,
      },
      {
        key: 'teaching-progress',
        icon: 'ri-time-line',
        tone: 'tone-violet',
        component: TeachingProgressPanel,
      },
      {
        key: 'academic-warnings',
        icon: 'ri-alarm-warning-line',
        tone: 'tone-amber',
        component: AcademicWarningsPanel,
      },
      { key: 'textbooks', icon: 'ri-book-2-line', tone: 'tone-cyan', component: TextbooksPanel },
      {
        key: 'classrooms',
        icon: 'ri-building-2-line',
        tone: 'tone-emerald',
        component: IdleClassroomsPanel,
      },
    ],
  },
];

const ALL_FEATURES = FEATURE_GROUPS.flatMap((g) => g.items);

const visibleGroups = computed<FeatureGroup[]>(() =>
  authStore.isLocalActive
    ? FEATURE_GROUPS.filter((group) => group.key === 'featured')
    : FEATURE_GROUPS
);

const visibleFeatures = computed(() => visibleGroups.value.flatMap((g) => g.items));

function readRouteFeature(): FeatureKey | null {
  const raw = route.params.feature;
  if (typeof raw === 'string' && FEATURE_KEYS.includes(raw as FeatureKey)) {
    return raw as FeatureKey;
  }
  return null;
}

const routeFeature = ref<FeatureKey | null>(
  route.path.startsWith('/features') ? readRouteFeature() : null
);
const pageDirection = ref<'next' | 'prev'>('next');
const pageTransitionName = computed(() =>
  pageDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);

watch(
  () => [route.path, route.params.feature] as const,
  ([path]) => {
    if (!path.startsWith('/features')) return;
    const next = readRouteFeature();
    const prev = routeFeature.value;
    if (next === prev) return;
    pauseBackdropTemporarily(420);
    if (prev === null && next !== null) {
      pageDirection.value = 'next';
    } else if (prev !== null && next === null) {
      pageDirection.value = 'prev';
    } else if (prev !== null && next !== null) {
      const prevIdx = ALL_FEATURES.findIndex((f) => f.key === prev);
      const nextIdx = ALL_FEATURES.findIndex((f) => f.key === next);
      pageDirection.value = nextIdx >= prevIdx ? 'next' : 'prev';
    }
    routeFeature.value = next;
  }
);

const subpageOpen = computed(() => routeFeature.value !== null);
const isBlockedAcademicRoute = computed<boolean>(() =>
  Boolean(
    authStore.isLocalActive &&
      routeFeature.value &&
      !visibleFeatures.value.some((f) => f.key === routeFeature.value)
  )
);
const activeKey = computed<FeatureKey>(() => routeFeature.value ?? ALL_FEATURES[0].key);
const activeFeature = computed(
  () => ALL_FEATURES.find((f) => f.key === activeKey.value) || ALL_FEATURES[0]
);
const detailKey = computed(
  () => `${authStore.activeAccountId || '__guest__'}:${activeFeature.value.key}`
);

function selectFeature(key: FeatureKey): void {
  if (subpageOpen.value) {
    void router.replace(`/features/${key}`);
  } else {
    void router.push(`/features/${key}`);
  }
}

function goBack(): void {
  const backPath = typeof window !== 'undefined' ? window.history.state?.back : null;
  if (
    typeof backPath === 'string' &&
    (backPath === '/features' || backPath.startsWith('/features?'))
  ) {
    router.back();
  } else {
    void router.replace('/features');
  }
}

function goToAccounts(): void {
  void router.push('/mine/accounts');
}
</script>

<template>
  <section class="view-panel" :class="{ 'subpage-open': subpageOpen }" id="view-features">
    <!-- Wide Left Directory (surface-side) -->
    <aside
      v-if="tier === 'wide'"
      class="surface-side features-directory-side"
      :aria-label="t('features.directoryLabel')"
    >
      <div class="features-nav-list">
        <div v-for="group in visibleGroups" :key="group.key" class="feat-nav-group">
          <div class="feat-nav-group-label">{{ t(`features.groups.${group.key}`) }}</div>
          <button
            v-for="item in group.items"
            :key="item.key"
            type="button"
            class="feat-nav-item"
            :class="[item.tone, { active: activeKey === item.key }]"
            :aria-current="activeKey === item.key ? 'page' : undefined"
            @click="selectFeature(item.key)"
          >
            <span class="feat-nav-ico-wrap">
              <i :class="item.icon" aria-hidden="true"></i>
            </span>
            <span class="feat-nav-label">{{ t(`features.items.${item.key}`) }}</span>
          </button>
        </div>
      </div>
    </aside>

    <!-- Unified Main Stage (full width on narrow/medium, right pane on wide) -->
    <div class="surface-main features-stage">
      <Transition :name="pageTransitionName" mode="out-in">
        <!-- Narrow list / Medium 2x4 hairline hub -->
        <div
          v-if="tier !== 'wide' && !subpageOpen"
          key="home"
          class="features-responsive-wrap"
        >
          <div class="subpage-scroll-body">
            <div class="feature-groups-container">
              <div v-for="group in visibleGroups" :key="group.key" class="feature-group">
                <div class="feature-group-label">{{ t(`features.groups.${group.key}`) }}</div>
                <div class="features-grid-flat">
                  <button
                    v-for="item in group.items"
                    :key="item.key"
                    type="button"
                    class="feat-item-flat"
                    :class="item.tone"
                    @click="selectFeature(item.key)"
                  >
                    <span class="feat-item-badge">
                      <i class="feat-ico" :class="item.icon"></i>
                    </span>
                    <span class="feat-name">{{ t(`features.items.${item.key}`) }}</span>
                    <i class="ri-arrow-right-s-line feat-chevron"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Subpage / Wide Detail Panel -->
        <div v-else :key="detailKey" class="features-detail-pane">
          <header class="page-header">
            <div class="page-header-left">
              <button
                type="button"
                class="subpage-back-btn"
                :aria-label="t('app.back')"
                @click="goBack"
              >
                <i class="ri-arrow-left-s-line"></i>
              </button>
              <span class="detail-title-ico" :class="activeFeature.tone" aria-hidden="true">
                <i :class="activeFeature.icon"></i>
              </span>
              <h1 class="page-title">{{ t(`features.items.${activeFeature.key}`) }}</h1>
            </div>
          </header>

          <div class="subpage-scroll-body">
            <div v-if="isBlockedAcademicRoute" class="local-blocked-state">
              <div class="local-blocked-icon" aria-hidden="true">
                <i class="ri-shield-user-line"></i>
              </div>
              <h2 class="local-blocked-title">{{ t('features.localAcademicBlocked') }}</h2>
              <p class="local-blocked-desc">{{ t('features.localAccountNotice') }}</p>
              <button type="button" class="pill-btn local-hint-btn" @click="goToAccounts">
                {{ t('features.goAccountsBtn') }}
              </button>
            </div>
            <component v-else :is="activeFeature.component" />
          </div>
        </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.features-directory-side {
  width: 224px;
  border-inline-end: 1px solid var(--border);
  display: flex;
}

.features-stage {
  overflow: hidden;
  padding-bottom: 0;
}

.features-detail-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.detail-title-ico {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--c-bg);
  border: 1px solid var(--c-border);
  color: var(--c-accent);
  display: inline-grid;
  place-items: center;
  font-size: 16px;
  flex-shrink: 0;
}

.features-nav-list {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 10px 14px;
  gap: 8px;
}

.feat-nav-group {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.feat-nav-group-label {
  padding: 6px 10px 4px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-3);
  letter-spacing: 0.04em;
}

.feat-nav-item {
  width: 100%;
  height: 40px;
  padding: 0 10px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: start;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-2);
  transition: background-color 0.15s ease, color 0.15s ease;
}

.feat-nav-item:hover {
  background: var(--surface-hover);
  color: var(--text-1);
}

.feat-nav-item.active {
  background: var(--brand-soft);
  color: var(--brand-ink);
  font-weight: 600;
}

.feat-nav-ico-wrap {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: var(--c-bg);
  border: 1px solid var(--c-border);
  display: inline-grid;
  place-items: center;
  font-size: 15.5px;
  flex-shrink: 0;
  color: var(--c-accent);
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.feat-nav-item.active .feat-nav-ico-wrap {
  background: color-mix(in srgb, var(--brand) 16%, transparent);
  border-color: var(--brand-border);
  color: var(--brand-ink);
}

.feat-nav-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.features-responsive-wrap {
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-bottom: 0;
}

.feature-groups-container {
  display: flex;
  flex-direction: column;
  padding-top: var(--safe-top);
}

.feature-group {
  display: flex;
  flex-direction: column;
}

.feature-group-label {
  padding: 16px 24px 8px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-3);
  letter-spacing: 0.04em;
}

.features-grid-flat {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border);
}

.feat-item-flat {
  width: 100%;
  min-height: 58px;
  padding: 10px 18px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 14px;
  text-align: start;
  transition: background-color 0.15s ease;
}

.feat-item-flat:hover {
  background: var(--surface-hover);
}

.feat-item-flat:active {
  background: var(--surface-active);
}

.feat-item-badge {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--c-bg);
  border: 1px solid var(--c-border);
  color: var(--c-accent);
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
}

.feat-ico {
  font-size: 18px;
}

.feat-name {
  flex: 1;
  min-width: 0;
  font-size: 14.5px;
  font-weight: 500;
  color: var(--text-1);
}

.feat-chevron {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
}

@container app (max-width: 599px) {
  .feature-group-label {
    padding: 14px 18px 6px;
  }
}

@container app (min-width: 600px) and (max-width: 1023px) {
  .features-grid-flat {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .feat-item-flat {
    min-height: 74px;
    padding: 14px 22px;
    border-inline-end: 1px solid var(--border);
  }

  .feat-item-flat:nth-child(2n),
  .feat-item-flat:only-child {
    border-inline-end: 0;
  }

  .feat-item-flat:only-child {
    grid-column: 1 / -1;
  }
}

@container app (min-width: 600px) and (max-width: 767px) {
  .feature-group-label {
    padding: 14px 16px 6px;
  }

  .feat-item-flat {
    min-height: 66px;
    padding: 12px 16px;
  }
}

.local-hint-btn {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand-ink);
  border-color: var(--brand-border);
  background: var(--brand-soft);
}

.local-blocked-state {
  min-height: 320px;
  padding: 36px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
}

.local-blocked-icon {
  width: 48px;
  height: 48px;
  border-radius: 16px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 22px;
}

.local-blocked-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
}

.local-blocked-desc {
  max-width: 320px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-2);
}
</style>
