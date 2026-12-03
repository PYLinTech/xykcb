<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch, type Component } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { resolveSchoolName } from '@/domain/schoolDefaults';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useViewport } from '@/composables/useViewport';
import { MINE_SECTIONS, type MineSectionKey } from '@/router';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { getAccountAvatarInitial, getAccountDisplayName } from '@/utils/accountDisplay';
import { hostBridge } from '@/platform/host';

const AboutPane = defineAsyncComponent(() => import('@/components/mine/AboutPane.vue'));
const AccountsPane = defineAsyncComponent(() => import('@/components/mine/AccountsPane.vue'));
const AppearancePane = defineAsyncComponent(() => import('@/components/mine/AppearancePane.vue'));
const CachePane = defineAsyncComponent(() => import('@/components/mine/CachePane.vue'));
const LanguagePane = defineAsyncComponent(() => import('@/components/mine/LanguagePane.vue'));
const LegalPane = defineAsyncComponent(() => import('@/components/mine/LegalPane.vue'));
const TimetableSettingsPane = defineAsyncComponent(
  () => import('@/components/mine/TimetableSettingsPane.vue')
);

const { t } = useI18n();
const { tier } = useViewport();
const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const canOpenAppSettings = computed(() => hostBridge.capabilities.openAppSettings);

interface MineCategory {
  key: MineSectionKey;
  icon: string;
  component: Component;
  props?: Record<string, unknown>;
}

const PREF_CATEGORIES: MineCategory[] = [
  { key: 'appearance', icon: 'ri-palette-line', component: AppearancePane },
  { key: 'schedule', icon: 'ri-calendar-event-line', component: TimetableSettingsPane },
  { key: 'language', icon: 'ri-translate', component: LanguagePane },
];

const SYSTEM_CATEGORIES: MineCategory[] = [
  { key: 'accounts', icon: 'ri-group-line', component: AccountsPane },
  { key: 'cache', icon: 'ri-delete-bin-line', component: CachePane },
  {
    key: 'agreement',
    icon: 'ri-file-text-line',
    component: LegalPane,
    props: { docKey: 'agreement' },
  },
  {
    key: 'privacy',
    icon: 'ri-shield-check-line',
    component: LegalPane,
    props: { docKey: 'privacy' },
  },
  { key: 'about', icon: 'ri-information-line', component: AboutPane },
];

const ALL_CATEGORIES = [...PREF_CATEGORIES, ...SYSTEM_CATEGORIES];

function readRouteSection(): MineSectionKey | null {
  const raw = route.params.section;
  if (typeof raw === 'string' && MINE_SECTIONS.includes(raw as MineSectionKey)) {
    return raw as MineSectionKey;
  }
  return null;
}

const routeSection = ref<MineSectionKey | null>(
  route.path.startsWith('/mine') ? readRouteSection() : null
);
const shellDirection = ref<'next' | 'prev'>('next');
const detailDirection = ref<'next' | 'prev'>('next');

const shellTransitionName = computed(() =>
  shellDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);
const detailTransitionName = computed(() =>
  detailDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);

const subpageOpen = computed(() => routeSection.value !== null);
const shellTransitionKey = computed(() => {
  if (tier.value === 'wide') return 'wide';
  return subpageOpen.value ? 'subpage' : 'home';
});

watch(
  () => [route.path, route.params.section] as const,
  ([path]) => {
    if (!path.startsWith('/mine')) return;
    const next = readRouteSection();
    const prev = routeSection.value;
    if (next === prev) return;
    pauseBackdropTemporarily(420);

    if (prev === null && next !== null) {
      shellDirection.value = 'next';
    } else if (prev !== null && next === null) {
      shellDirection.value = 'prev';
    }

    const prevKey: MineSectionKey = prev ?? 'appearance';
    const nextKey: MineSectionKey = next ?? 'appearance';
    if (prevKey !== nextKey) {
      const prevIdx = ALL_CATEGORIES.findIndex((c) => c.key === prevKey);
      const nextIdx = ALL_CATEGORIES.findIndex((c) => c.key === nextKey);
      detailDirection.value = nextIdx >= prevIdx ? 'next' : 'prev';
    }

    routeSection.value = next;
  }
);

const shouldRenderDetail = computed(() => tier.value === 'wide' || routeSection.value !== null);
const activeKey = computed<MineSectionKey>(() => routeSection.value ?? 'appearance');
const activeCategory = computed(
  () => ALL_CATEGORIES.find((c) => c.key === activeKey.value) || PREF_CATEGORIES[0]
);

const currentIdentity = computed(() => ({
  account: authStore.account,
  user: authStore.user,
}));
const displayName = computed(() => getAccountDisplayName(currentIdentity.value));
const avatarChar = computed(() => getAccountAvatarInitial(currentIdentity.value));

const schoolDisplayName = computed(() => {
  if (authStore.isLocalActive) {
    const note = authStore.user?.academy?.trim();
    return note
      ? `${t('mine.accounts.localAccountLabel')} · ${note}`
      : t('mine.accounts.localAccountLabel');
  }
  return resolveSchoolName(authStore.currentSchool, settingsStore.language, authStore.school);
});

function selectSection(key: MineSectionKey): void {
  if (subpageOpen.value) {
    void router.replace(`/mine/${key}`);
  } else {
    void router.push(`/mine/${key}`);
  }
}

function goBack(): void {
  const backPath = typeof window !== 'undefined' ? window.history.state?.back : null;
  if (typeof backPath === 'string' && (backPath === '/mine' || backPath.startsWith('/mine?'))) {
    router.back();
  } else {
    void router.replace('/mine');
  }
}

function switchAccount(): void {
  selectSection('accounts');
}

function openAppSettings(): void {
  hostBridge.openAppSettings();
}

onMounted(() => {
  if (authStore.isLoggedIn && authStore.hasCapability('profile') && !authStore.user?.major) {
    void authStore.fetchMe().catch(() => undefined);
  }
});
</script>

<template>
  <section class="view-panel" :class="{ 'subpage-open': subpageOpen }" id="view-mine">
    <Transition :name="shellTransitionName" mode="out-in">
      <div :key="shellTransitionKey" class="mine-shell" :class="{ 'is-subpage': subpageOpen }">
        <header v-if="tier === 'wide' || !subpageOpen" class="mine-hero">
        <div class="mine-hero-top">
          <div class="profile-identity">
            <div class="avatar-circle">{{ avatarChar }}</div>
            <div class="profile-text">
              <div class="profile-name">{{ displayName }}</div>
              <div class="profile-sub">{{ schoolDisplayName }}</div>
            </div>
          </div>
          <div class="mine-hero-actions">
            <button type="button" class="pill-btn" @click="switchAccount">
              <i class="ri-arrow-left-right-line"></i>
              <span>{{ t('mine.switchAccount') }}</span>
            </button>
          </div>
        </div>

        <div v-if="!authStore.isLocalActive" class="mine-meta-strip">
          <div class="mine-meta-cell">
            <span class="mine-meta-k">{{ t('mine.academy') }}</span>
            <span class="mine-meta-v">{{ authStore.user?.academy || '-' }}</span>
          </div>
          <div class="mine-meta-cell">
            <span class="mine-meta-k">{{ t('mine.major') }}</span>
            <span class="mine-meta-v">{{ authStore.user?.major || '-' }}</span>
          </div>
          <div class="mine-meta-cell">
            <span class="mine-meta-k">{{ t('mine.className') }}</span>
            <span class="mine-meta-v num">{{ authStore.user?.className || '-' }}</span>
          </div>
          <div class="mine-meta-cell">
            <span class="mine-meta-k">{{ t('mine.studentId') }}</span>
            <span class="mine-meta-v num">
              {{ authStore.user?.studentId || authStore.account || '-' }}
            </span>
          </div>
        </div>
      </header>

      <div class="mine-workspace">
        <aside v-if="tier === 'wide' || !subpageOpen" class="mine-nav-side" :aria-label="t('nav.mine')">
          <div class="entry-groups-container">
            <div class="entry-group">
              <div class="entry-group-label">{{ t('mine.groups.preferences') }}</div>
              <button
                v-for="cat in PREF_CATEGORIES"
                :key="cat.key"
                type="button"
                class="entry-row"
                :class="{ active: activeKey === cat.key }"
                :aria-current="activeKey === cat.key ? 'page' : undefined"
                @click="selectSection(cat.key)"
              >
                <span class="entry-row-left">
                  <i class="entry-row-ico" :class="cat.icon" aria-hidden="true"></i>
                  <span class="entry-row-title">{{ t(`mine.tabs.${cat.key}`) }}</span>
                </span>
                <i class="ri-arrow-right-s-line entry-row-chevron" aria-hidden="true"></i>
              </button>
            </div>

            <div class="entry-group">
              <div class="entry-group-label">{{ t('mine.groups.system') }}</div>
              <button
                v-if="canOpenAppSettings"
                type="button"
                class="entry-row"
                @click="openAppSettings"
              >
                <span class="entry-row-left">
                  <i class="entry-row-ico ri-smartphone-line" aria-hidden="true"></i>
                  <span class="entry-row-title">{{ t('mine.tabs.appSettings') }}</span>
                </span>
                <i class="ri-arrow-right-s-line entry-row-chevron" aria-hidden="true"></i>
              </button>
              <button
                v-for="cat in SYSTEM_CATEGORIES"
                :key="cat.key"
                type="button"
                class="entry-row"
                :class="{ active: activeKey === cat.key }"
                :aria-current="activeKey === cat.key ? 'page' : undefined"
                @click="selectSection(cat.key)"
              >
                <span class="entry-row-left">
                  <i class="entry-row-ico" :class="cat.icon" aria-hidden="true"></i>
                  <span class="entry-row-title">{{ t(`mine.tabs.${cat.key}`) }}</span>
                </span>
                <i class="ri-arrow-right-s-line entry-row-chevron" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </aside>

        <div v-if="shouldRenderDetail" class="surface-main mine-detail-main">
          <Transition :name="detailTransitionName" mode="out-in">
            <div :key="activeCategory.key" class="mine-detail-pane">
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
                  <h1 class="page-title">{{ t(`mine.tabs.${activeCategory.key}`) }}</h1>
                </div>
              </header>

              <div class="subpage-scroll-body">
                <component :is="activeCategory.component" v-bind="activeCategory.props" />
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </div>
    </Transition>
  </section>
</template>

<style scoped>
.mine-shell {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overflow-x: hidden;
  background: transparent;
  border-radius: 0;
}

.mine-hero {
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  background: linear-gradient(112deg, var(--brand-softer) 0%, transparent 56%);
}

.mine-hero-top {
  padding: calc(20px + var(--safe-top)) calc(24px + var(--safe-right)) 18px calc(24px + var(--safe-left));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.mine-hero-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.profile-identity {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.avatar-circle {
  width: 48px;
  height: 48px;
  border-radius: 999px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 18px;
  font-weight: 600;
  flex-shrink: 0;
}

.profile-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.profile-name {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.25;
}

.profile-sub {
  font-size: 12.5px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mine-meta-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: 1px solid var(--border);
}

.mine-meta-cell {
  padding: 12px 24px;
  border-inline-end: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.mine-meta-cell:last-child {
  border-inline-end: 0;
}

.mine-meta-k {
  font-size: 11.5px;
  color: var(--text-3);
}

.mine-meta-v {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mine-workspace {
  flex: 1 0 auto;
  display: flex;
}

.mine-nav-side {
  width: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.entry-groups-container {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.entry-group {
  display: flex;
  flex-direction: column;
}

.entry-group-label {
  padding: 16px 24px 8px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-3);
  letter-spacing: 0.04em;
}

.entry-row {
  width: 100%;
  height: 52px;
  padding: 0 24px;
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  transition: background-color 0.15s ease;
}

.entry-row:last-child {
  border-bottom: 1px solid var(--border);
}

.entry-row:hover {
  background: var(--surface-hover);
}

.entry-row-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.entry-row-ico {
  font-size: 18px;
  color: var(--text-2);
  flex-shrink: 0;
}

.entry-row-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1);
  line-height: 1.25;
}

.entry-row-chevron {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
}

.mine-detail-main {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  padding-bottom: 0;
}

.mine-detail-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

@container app (max-width: 599px) {
  .mine-hero-top {
    padding: calc(16px + var(--safe-top)) calc(18px + var(--safe-right)) 14px calc(18px + var(--safe-left));
    flex-wrap: wrap;
    row-gap: 10px;
  }

  .mine-hero-actions .pill-btn {
    padding: 0 10px;
    font-size: 12px;
    gap: 4px;
  }

  .mine-meta-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .mine-meta-cell {
    padding: 10px 18px;
  }

  .mine-meta-cell:nth-child(2n) {
    border-inline-end: 0;
  }

  .mine-meta-cell:nth-child(-n + 2) {
    border-bottom: 1px solid var(--border);
  }

  .mine-nav-side {
    padding-bottom: calc(76px + var(--safe-bottom));
  }

  .entry-group-label {
    padding: 14px 18px 6px;
  }

  .entry-row {
    padding: 0 18px;
  }
}

@container app (min-width: 600px) and (max-width: 1023px) {
  .entry-groups-container {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    border-bottom: 1px solid var(--border);
  }

  .entry-group {
    height: 100%;
  }

  .entry-group:first-child {
    border-inline-end: 1px solid var(--border);
  }

  .entry-row:last-child {
    border-bottom: 0;
  }
}

@container app (min-width: 600px) and (max-width: 767px) {
  .mine-hero-top {
    padding: calc(18px + var(--safe-top)) calc(18px + var(--safe-right)) 15px calc(18px + var(--safe-left));
    gap: 10px;
  }

  .mine-meta-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .mine-meta-cell {
    padding: 10px 18px;
  }

  .mine-meta-cell:nth-child(2n) {
    border-inline-end: 0;
  }

  .mine-meta-cell:nth-child(-n + 2) {
    border-bottom: 1px solid var(--border);
  }

  .entry-group-label {
    padding: 14px 16px 6px;
  }

  .entry-row {
    padding: 0 16px;
  }
}

@container app (max-width: 1023px) {
  .mine-shell.is-subpage {
    overflow: hidden;
  }

  .mine-shell.is-subpage .mine-workspace {
    height: 100%;
  }
}

@container app (min-width: 1024px) {
  .mine-shell {
    overflow: hidden;
  }

  .mine-hero {
    background:
      linear-gradient(112deg, var(--brand-softer) 0%, transparent 52%),
      var(--surface-side-tint);
  }

  .mine-workspace {
    flex: 1;
    min-height: 0;
  }

  .mine-nav-side {
    width: 248px;
    flex-shrink: 0;
    padding-bottom: 0;
    border-inline-end: 1px solid var(--border);
    background: var(--surface-side-tint);
    overflow-y: auto;
  }

  .mine-nav-side .entry-group-label {
    padding: 14px 20px 6px;
  }

  .mine-nav-side .entry-row {
    height: 46px;
    padding: 0 20px;
  }

  .mine-nav-side .entry-row.active {
    background: var(--brand-soft);
    box-shadow: inset 3px 0 0 var(--brand);
  }

  .mine-nav-side .entry-row.active .entry-row-ico {
    color: var(--brand-ink);
  }

  .mine-nav-side .entry-row.active .entry-row-title {
    color: var(--brand-ink);
    font-weight: 600;
  }

  .mine-detail-main {
    display: flex;
  }
}
</style>
