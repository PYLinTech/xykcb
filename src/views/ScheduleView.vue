<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { CustomCoursePrefill } from '@/components/schedule/CustomCourseDrawer.vue';
import ScheduleSkeleton from '@/components/schedule/ScheduleSkeleton.vue';
import WeekGridView from '@/components/schedule/WeekGridView.vue';
import DropdownMenu, { type DropdownOption } from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import SlideDrawer from '@/components/ui/SlideDrawer.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useToast } from '@/composables/useToast';
import { useViewport } from '@/composables/useViewport';
import {
  groupSemesterCourses,
  placeWeekGridBlocks,
  type DisplayCourse,
  type SemesterCourseGroup,
} from '@/domain/scheduleEngine';
import { useAuthStore } from '@/stores/auth';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { useCustomCoursesStore } from '@/stores/customCourses';
import {
  useScheduleStore,
  type ScheduleViewType,
  type WeekSelection,
} from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';
import { formatApiError } from '@/utils/errorMessage';

type DropdownKey = 'term' | 'view' | 'week';

const { t } = useI18n();
const DayListView = defineAsyncComponent(
  () => import('@/components/schedule/DayListView.vue')
);
const SemesterListView = defineAsyncComponent(
  () => import('@/components/schedule/SemesterListView.vue')
);
const CourseDetailBody = defineAsyncComponent(
  () => import('@/components/schedule/CourseDetailBody.vue')
);
const UnscheduledSection = defineAsyncComponent(
  () => import('@/components/schedule/UnscheduledSection.vue')
);
const CustomCourseDrawer = defineAsyncComponent(
  () => import('@/components/schedule/CustomCourseDrawer.vue')
);
const LocalTermsDialog = defineAsyncComponent(
  () => import('@/components/local/LocalTermsDialog.vue')
);
const toast = useToast();
const { tier } = useViewport();
const authStore = useAuthStore();
const coupleStore = useCoupleSpaceStore();
const scheduleStore = useScheduleStore();
const customStore = useCustomCoursesStore();
const settingsStore = useSettingsStore();

const activeDropdown = ref<DropdownKey | null>(null);
const termBtnRef = ref<HTMLElement | null>(null);
const viewBtnRef = ref<HTMLElement | null>(null);
const weekBtnRef = ref<HTMLElement | null>(null);
const detailDrawerOpen = ref(false);
const customDrawerOpen = ref(false);
const localTermsDrawerOpen = ref(false);
const customPrefill = ref<CustomCoursePrefill | null>(null);
const selectedBlockKey = ref<string>('');

function toggleDropdown(which: DropdownKey): void {
  if (which === 'term' && termOptions.value.length === 0) return;
  activeDropdown.value = activeDropdown.value === which ? null : which;
}

const selectedTermModel = computed<string>({
  get: () => scheduleStore.effectiveTermId,
  set: (termId) => {
    void scheduleStore.switchTerm(termId).catch((err) => {
      toast.error(formatApiError(err));
    });
  },
});

const selectedViewModel = computed<string>({
  get: () => scheduleStore.viewType,
  set: (v) => {
    scheduleStore.setView(v as ScheduleViewType);
  },
});

const VIEW_TYPE_ORDER: Record<ScheduleViewType, number> = {
  weekView: 0,
  dayView: 1,
  semesterView: 2,
};

const viewTypeDirection = ref<'next' | 'prev'>('next');
const hasSwitchedViewType = ref(false);
const viewTypeTransitionName = computed(() =>
  viewTypeDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);

watch(
  () => scheduleStore.viewType,
  (next, prev) => {
    if (next === prev) return;
    hasSwitchedViewType.value = true;
    pauseBackdropTemporarily(420);
    viewTypeDirection.value = VIEW_TYPE_ORDER[next] >= VIEW_TYPE_ORDER[prev] ? 'next' : 'prev';
  }
);

const selectedWeekModel = computed<string>({
  get: () => String(scheduleStore.selectedWeek),
  set: (val) => {
    scheduleStore.setWeek(val === 'all' ? 'all' : Number(val));
  },
});

const termOptions = computed<DropdownOption[]>(() =>
  scheduleStore.availableTerms.map((term) => ({
    value: term.termId,
    label: term.name || term.termId,
    badge:
      term.termId === scheduleStore.currentTermAndWeek.termId
        ? t('schedule.currentTermTag')
        : undefined,
  }))
);

const viewOptions = computed<DropdownOption[]>(() => [
  { value: 'weekView', label: t('schedule.viewWeek') },
  { value: 'dayView', label: t('schedule.viewDay') },
  { value: 'semesterView', label: t('schedule.viewSemester') },
]);

const weekOptions = computed<DropdownOption[]>(() => {
  const curWeek = scheduleStore.currentTermAndWeek.week;
  const isCurTerm = scheduleStore.effectiveTermId === scheduleStore.currentTermAndWeek.termId;
  const list: DropdownOption[] = [{ value: 'all', label: t('schedule.allWeeks') }];
  for (let w = 1; w <= scheduleStore.totalWeeks; w++) {
    list.push({
      value: String(w),
      label: t('schedule.weekN', { n: w }),
      badge: isCurTerm && w === curWeek ? t('schedule.currentWeekTag') : undefined,
    });
  }
  return list;
});

const termLabel = computed(
  () =>
    termOptions.value.find((o) => o.value === scheduleStore.effectiveTermId)?.label ||
    scheduleStore.effectiveTermId ||
    t('schedule.selectTerm')
);
const viewLabel = computed(() => {
  if (scheduleStore.viewType === 'dayView') return t('schedule.viewDay');
  if (scheduleStore.viewType === 'semesterView') return t('schedule.viewSemester');
  return t('schedule.viewWeek');
});
const weekLabel = computed(() => {
  const w: WeekSelection = scheduleStore.selectedWeek;
  return w === 'all' ? t('schedule.allWeeks') : t('schedule.weekN', { n: w });
});

async function handleRefresh(): Promise<void> {
  if (!authStore.hasCapability('schedule')) return;
  try {
    await scheduleStore.refresh({ scope: 'all', force: true });
    toast.success(t('schedule.refreshSuccess'));
  } catch (err) {
    toast.error(formatApiError(err));
  }
}

const weekPlacedBlocks = computed(() => {
  if (scheduleStore.viewType !== 'weekView') {
    return [] as ReturnType<typeof placeWeekGridBlocks>;
  }
  const visibleDayCount = settingsStore.showWeekend ? 7 : 5;
  const useLargeSection =
    settingsStore.largeSection && scheduleStore.largeSectionInfo.groups.length > 0;
  return placeWeekGridBlocks({
    courses: scheduleStore.weekCourses,
    visibleDayCount,
    sundayFirst: scheduleStore.isSundayFirst,
    useLargeSection,
    largeSectionInfo: scheduleStore.largeSectionInfo,
    timeSlots: scheduleStore.timeSlots,
    partnerVirtualMode: scheduleStore.isCrossSchoolCouple,
    partnerTimeSlots: scheduleStore.partnerTimeSlots,
  });
});

const semesterGroups = computed(() =>
  scheduleStore.viewType === 'semesterView'
    ? groupSemesterCourses(scheduleStore.mergedCourses)
    : []
);

const activeWeekBlock = computed(() => {
  const selectedId = scheduleStore.selectedCourse?.id;
  if (!selectedId || scheduleStore.viewType !== 'weekView') return null;
  const byKey = selectedBlockKey.value
    ? weekPlacedBlocks.value.find(
        (b) => b.key === selectedBlockKey.value && b.courses.some((c) => c.id === selectedId)
      )
    : undefined;
  return (
    byKey ||
    weekPlacedBlocks.value.find(
      (b) => (b.overlapCount > 1 || b.courses.length > 1) && b.courses.some((c) => c.id === selectedId)
    ) ||
    null
  );
});

const selectedOverlapGroups = computed<SemesterCourseGroup[]>(() => {
  if (
    scheduleStore.viewType === 'weekView' &&
    activeWeekBlock.value &&
    activeWeekBlock.value.courseGroups.length > 1
  ) {
    return activeWeekBlock.value.courseGroups;
  }
  return [];
});

const selectedSessionCourses = computed<DisplayCourse[]>(() => {
  const selectedId = scheduleStore.selectedCourse?.id;
  if (!selectedId) return [];
  if (scheduleStore.viewType === 'semesterView') {
    const byKey = selectedBlockKey.value
      ? semesterGroups.value.find(
          (g) => g.key === selectedBlockKey.value && g.courses.some((c) => c.id === selectedId)
        )
      : undefined;
    const group =
      byKey || semesterGroups.value.find((g) => g.courses.some((c) => c.id === selectedId));
    return group && group.courses.length > 1 ? group.courses : [];
  }
  if (scheduleStore.viewType === 'weekView' && activeWeekBlock.value) {
    const group = activeWeekBlock.value.courseGroups.find((g) =>
      g.courses.some((c) => c.id === selectedId)
    );
    return group && group.courses.length > 1 ? group.courses : [];
  }
  return [];
});

function clearSelectedCourse(): void {
  scheduleStore.selectedCourseId = '';
  selectedBlockKey.value = '';
}

function handleSelectCourse(course: DisplayCourse, blockKey?: string): void {
  const sameActiveOverlapBlock = Boolean(
    blockKey &&
      blockKey === (selectedBlockKey.value || activeWeekBlock.value?.key) &&
      (selectedSessionCourses.value.some((c) => c.id === scheduleStore.selectedCourseId) ||
        selectedOverlapGroups.value.some((g) =>
          g.courses.some((c) => c.id === scheduleStore.selectedCourseId)
        ) ||
        activeWeekBlock.value?.courses.some((c) => c.id === scheduleStore.selectedCourseId))
  );
  if (
    tier.value === 'wide' &&
    (scheduleStore.selectedCourseId === course.id || sameActiveOverlapBlock)
  ) {
    clearSelectedCourse();
    return;
  }
  scheduleStore.selectedCourseId = course.id;
  selectedBlockKey.value = blockKey || '';
  if (tier.value !== 'wide') {
    detailDrawerOpen.value = true;
  }
}

function handleSwitchConflictCourse(course: DisplayCourse): void {
  scheduleStore.selectedCourseId = course.id;
}

function openAddCourse(prefill?: { weekday: number; sections: number[] }): void {
  detailDrawerOpen.value = false;
  customPrefill.value = {
    mode: 'add',
    course: null,
    weekday: prefill?.weekday,
    sections: prefill?.sections,
  };
  customDrawerOpen.value = true;
}

function openEditCourse(course: DisplayCourse): void {
  const targetAccountId = course.ownerAccountId || authStore.activeAccountId;
  if (!coupleStore.canModifyAccountCourses(targetAccountId)) return;
  detailDrawerOpen.value = false;
  customPrefill.value = {
    mode: 'edit',
    course,
  };
  customDrawerOpen.value = true;
}

function handleDeleteCustom(customId: string, accountId?: string): void {
  const targetAccountId = accountId || authStore.activeAccountId;
  if (!coupleStore.canModifyAccountCourses(targetAccountId)) return;
  const item = customStore.findById(targetAccountId, customId);
  customStore.remove(targetAccountId, customId);
  detailDrawerOpen.value = false;
  clearSelectedCourse();
  toast.success(
    item?.type === 'override' ? t('schedule.overrideRestored') : t('schedule.customDeleted')
  );
}

function handleScheduleMainClick(e: MouseEvent): void {
  if (!scheduleStore.selectedCourseId) return;
  const target = e.target as Element | null;
  if (
    target?.closest(
      '.course-block, .day-course-row, .day-nav-bar, .semester-row, .schedule-toolbar, .week-bottom-bar'
    )
  ) {
    return;
  }
  clearSelectedCourse();
}

useEscapeClose(
  () =>
    Boolean(scheduleStore.selectedCourseId) &&
    !activeDropdown.value &&
    !detailDrawerOpen.value &&
    !customDrawerOpen.value &&
    !localTermsDrawerOpen.value,
  40,
  clearSelectedCourse
);

watch(
  [
    () => scheduleStore.effectiveTermId,
    () => scheduleStore.selectedWeek,
    () => scheduleStore.viewType,
  ],
  () => {
    clearSelectedCourse();
  }
);

watch(tier, (next) => {
  if (next === 'wide') {
    detailDrawerOpen.value = false;
  }
});

const SLOW_NETWORK_THRESHOLD_MS = 3500;
const isSyncing = computed(
  () => (scheduleStore.loading || scheduleStore.partnerLoading) && !authStore.reauthPrompt.open
);
const isSlowLoading = ref(false);
let slowTimer: ReturnType<typeof setTimeout> | null = null;

function clearSlowTimer(): void {
  if (slowTimer !== null) {
    clearTimeout(slowTimer);
    slowTimer = null;
  }
}

watch(
  isSyncing,
  (syncing) => {
    clearSlowTimer();
    if (!syncing) {
      isSlowLoading.value = false;
      return;
    }
    slowTimer = setTimeout(() => {
      slowTimer = null;
      if (isSyncing.value) {
        isSlowLoading.value = true;
      }
    }, SLOW_NETWORK_THRESHOLD_MS);
  },
  { immediate: true }
);

const autoBootstrapPending = ref(
  authStore.hasCapability('schedule') &&
    !scheduleStore.scheduleData &&
    !scheduleStore.error
);

const showScheduleSkeleton = computed(
  () =>
    scheduleStore.isActiveTermLoading ||
    (autoBootstrapPending.value && !scheduleStore.scheduleData && !scheduleStore.error)
);

const loadingStatusText = computed(() => {
  if (isSlowLoading.value) return t('schedule.loadingSlow');
  if (scheduleStore.switchingTermId) return t('schedule.switchingTerm');
  return t('schedule.loadingSchedule');
});

const showCachedSlowHint = computed(
  () =>
    !showScheduleSkeleton.value &&
    isSyncing.value &&
    isSlowLoading.value &&
    Boolean(scheduleStore.scheduleData)
);

onMounted(() => {
  if (
    authStore.hasCapability('schedule') &&
    !scheduleStore.scheduleData &&
    !scheduleStore.loading &&
    !scheduleStore.error
  ) {
    void scheduleStore.refresh({ scope: 'all', force: false }).catch((err) => {
      toast.error(formatApiError(err));
    });
  }
  autoBootstrapPending.value = false;
});

onBeforeUnmount(() => {
  clearSlowTimer();
});
</script>

<template>
  <section class="view-panel" id="view-schedule">
    <div
      class="surface-main schedule-main"
      :class="{
        'has-unscheduled': scheduleStore.unscheduledCourses.length > 0,
        'is-week-view': scheduleStore.viewType === 'weekView',
      }"
      @click="handleScheduleMainClick"
    >
      <header class="schedule-toolbar ui-fade-in">
        <button
          ref="termBtnRef"
          type="button"
          class="pill-btn schedule-select-btn num"
          :class="{ 'is-open': activeDropdown === 'term' }"
          :disabled="termOptions.length === 0"
          aria-haspopup="listbox"
          :aria-expanded="activeDropdown === 'term'"
          @click="toggleDropdown('term')"
        >
          <span class="schedule-select-label">{{ termLabel }}</span>
          <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
        </button>

        <button
          ref="viewBtnRef"
          type="button"
          class="pill-btn schedule-select-btn"
          :class="{ 'is-open': activeDropdown === 'view' }"
          aria-haspopup="listbox"
          :aria-expanded="activeDropdown === 'view'"
          @click="toggleDropdown('view')"
        >
          <span class="schedule-select-label">{{ viewLabel }}</span>
          <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
        </button>

        <button
          v-if="scheduleStore.viewType === 'weekView'"
          ref="weekBtnRef"
          type="button"
          class="pill-btn schedule-select-btn num"
          :class="{ 'is-open': activeDropdown === 'week' }"
          :disabled="showScheduleSkeleton"
          aria-haspopup="listbox"
          :aria-expanded="activeDropdown === 'week'"
          @click="toggleDropdown('week')"
        >
          <span class="schedule-select-label">{{ weekLabel }}</span>
          <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
        </button>

        <div class="schedule-toolbar-actions ui-fade-in">
          <button
            v-if="authStore.isLocalActive"
            type="button"
            class="pill-btn schedule-terms-btn"
            :title="t('schedule.localTerms.manageBtn')"
            :aria-label="t('schedule.localTerms.manageBtn')"
            @click="localTermsDrawerOpen = true"
          >
            <i class="ri-calendar-2-line" aria-hidden="true"></i>
            <span class="schedule-add-label">{{ t('schedule.localTerms.manageBtn') }}</span>
          </button>

          <button
            type="button"
            class="pill-btn schedule-add-btn"
            :disabled="showScheduleSkeleton"
            :title="t('schedule.addCourse')"
            :aria-label="t('schedule.addCourse')"
            @click="openAddCourse()"
          >
            <i class="ri-add-line" aria-hidden="true"></i>
            <span class="schedule-add-label">{{ t('schedule.addCourse') }}</span>
          </button>

          <RefreshButton
            v-if="authStore.hasCapability('schedule')"
            :loading="scheduleStore.loading"
            @refresh="handleRefresh"
          />
        </div>
      </header>
      <div class="schedule-divider-wrap">
        <div class="divider-h"></div>
        <Transition name="sync-bar-fade">
          <div v-if="isSyncing" class="schedule-sync-bar" aria-hidden="true"></div>
        </Transition>
      </div>

      <div class="schedule-body-host">
        <Transition name="sync-hint-fade">
          <div
            v-if="showCachedSlowHint"
            class="schedule-sync-hint"
            role="status"
            aria-live="polite"
          >
            <i class="ri-loader-4-line spinning" aria-hidden="true"></i>
            <span>{{ t('schedule.syncingSlowCached') }}</span>
          </div>
        </Transition>

        <div class="schedule-scroll-body">
          <div class="schedule-fold" :class="{ 'has-view-switched': hasSwitchedViewType }">
            <StateBlock
              v-if="!authStore.hasCapability('schedule') && !authStore.isLocalActive && !scheduleStore.scheduleData"
              unsupported
            />
            <ScheduleSkeleton
              v-else-if="showScheduleSkeleton"
              :view-type="scheduleStore.viewType"
              :status-text="loadingStatusText"
              :slow="isSlowLoading"
            />
            <StateBlock
              v-else-if="scheduleStore.error && !scheduleStore.scheduleData"
              :error="scheduleStore.error"
              @retry="handleRefresh"
            />
            <Transition
              v-else-if="scheduleStore.scheduleData || scheduleStore.mergedCourses.length > 0"
              :name="viewTypeTransitionName"
              mode="out-in"
            >
              <WeekGridView
                v-if="scheduleStore.viewType === 'weekView'"
                key="weekView"
                :selected-id="scheduleStore.selectedCourse?.id || ''"
                :placed-blocks="weekPlacedBlocks"
                @select-course="handleSelectCourse"
                @clear-selection="clearSelectedCourse"
                @add-at-slot="openAddCourse"
              />
              <DayListView
                v-else-if="scheduleStore.viewType === 'dayView'"
                key="dayView"
                :selected-id="scheduleStore.selectedCourse?.id || ''"
                @select-course="handleSelectCourse"
              />
              <SemesterListView
                v-else
                key="semesterView"
                :groups="semesterGroups"
                :selected-id="scheduleStore.selectedCourse?.id || ''"
                @select-course="handleSelectCourse"
              />
            </Transition>
            <StateBlock v-else empty :empty-text="t('schedule.noData')" />
          </div>

          <!-- Narrow & medium unscheduled courses placed below the first-screen fold -->
          <UnscheduledSection
            v-if="scheduleStore.unscheduledCourses.length > 0"
            :items="scheduleStore.unscheduledCourses"
          />
        </div>
      </div>
    </div>

    <!-- Wide Inspector (Layer 3: surface-side) -->
    <aside class="surface-side schedule-inspector ui-fade-in" :aria-label="t('schedule.courseDetail')">
      <div class="side-header">
        <span class="side-title">{{ t('schedule.courseDetail') }}</span>
      </div>

      <div class="inspector-body" :class="{ 'is-empty': !scheduleStore.selectedCourse }">
        <CourseDetailBody
          v-if="scheduleStore.selectedCourse"
          :course="scheduleStore.selectedCourse"
          :overlap-groups="selectedOverlapGroups"
          :session-courses="selectedSessionCourses"
          @select-course="handleSwitchConflictCourse"
          @edit="openEditCourse"
          @delete-custom="handleDeleteCustom"
          @add-at-slot="openAddCourse"
        />
        <div v-else class="inspector-empty">
          <div class="inspector-empty-icon" aria-hidden="true">
            <i class="ri-calendar-event-line"></i>
          </div>
          <p class="inspector-empty-text">{{ t('schedule.selectCourseHint') }}</p>
        </div>
      </div>

      <UnscheduledSection
        v-if="scheduleStore.unscheduledCourses.length > 0"
        :items="scheduleStore.unscheduledCourses"
      />
    </aside>

    <DropdownMenu
      :open="activeDropdown === 'term'"
      :anchor-el="termBtnRef"
      v-model="selectedTermModel"
      :options="termOptions"
      :min-width="208"
      :aria-label="t('schedule.selectTerm')"
      @close="activeDropdown = null"
    />

    <DropdownMenu
      :open="activeDropdown === 'view'"
      :anchor-el="viewBtnRef"
      v-model="selectedViewModel"
      :options="viewOptions"
      :min-width="132"
      :aria-label="t('schedule.selectView')"
      @close="activeDropdown = null"
    />

    <DropdownMenu
      :open="activeDropdown === 'week' && scheduleStore.viewType === 'weekView' && !showScheduleSkeleton"
      :anchor-el="weekBtnRef"
      v-model="selectedWeekModel"
      :options="weekOptions"
      :min-width="152"
      :aria-label="t('schedule.selectWeek')"
      @close="activeDropdown = null"
    />

    <SlideDrawer
      :open="detailDrawerOpen && Boolean(scheduleStore.selectedCourse)"
      :title="t('schedule.courseDetail')"
      @close="
        detailDrawerOpen = false;
        clearSelectedCourse();
      "
    >
      <CourseDetailBody
        v-if="scheduleStore.selectedCourse"
        :course="scheduleStore.selectedCourse"
        :overlap-groups="selectedOverlapGroups"
        :session-courses="selectedSessionCourses"
        @select-course="handleSwitchConflictCourse"
        @edit="openEditCourse"
        @delete-custom="handleDeleteCustom"
        @add-at-slot="openAddCourse"
      />
    </SlideDrawer>

    <CustomCourseDrawer
      v-if="customDrawerOpen"
      :open="customDrawerOpen"
      :prefill="customPrefill"
      @close="customDrawerOpen = false"
      @saved="toast.success(t('schedule.customSaved'))"
    />

    <LocalTermsDialog
      v-if="localTermsDrawerOpen && authStore.isLocalActive"
      :open="localTermsDrawerOpen && authStore.isLocalActive"
      @close="localTermsDrawerOpen = false"
    />
  </section>
</template>

<style scoped>
.schedule-main {
  padding-bottom: 0;
  overflow: hidden;
}

.schedule-toolbar {
  height: calc(48px + var(--safe-top));
  padding: var(--safe-top) calc(16px + var(--safe-right)) 0 calc(16px + var(--safe-left));
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.schedule-divider-wrap {
  position: relative;
  height: 1px;
  flex-shrink: 0;
}

.schedule-sync-bar {
  position: absolute;
  inset: -1px 0 auto 0;
  height: 2px;
  overflow: hidden;
  pointer-events: none;
  z-index: 4;
}

.schedule-sync-bar::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 42%;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--brand) 38%,
    var(--brand) 62%,
    transparent 100%
  );
  animation: schedule-sync-slide 1.25s ease-in-out infinite;
}

@keyframes schedule-sync-slide {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(350%);
  }
}

.sync-bar-fade-enter-active,
.sync-bar-fade-leave-active {
  transition: opacity 0.2s ease;
}

.sync-bar-fade-enter-from,
.sync-bar-fade-leave-to {
  opacity: 0;
}

.schedule-body-host {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.schedule-sync-hint {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 12;
  pointer-events: none;
  max-width: calc(100% - 24px);
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--surface-popover);
  border: 1px solid var(--border);
  box-shadow: var(--surface-popover-shadow);
  backdrop-filter: blur(16px) saturate(145%);
  -webkit-backdrop-filter: blur(16px) saturate(145%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
}

.schedule-sync-hint i {
  font-size: 14px;
  color: var(--brand-ink);
  flex-shrink: 0;
}

.schedule-sync-hint span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.sync-hint-fade-enter-active,
.sync-hint-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.sync-hint-fade-enter-from,
.sync-hint-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -6px);
}

.schedule-scroll-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overflow-x: hidden;
}

@media (prefers-reduced-transparency: reduce) {
  .schedule-sync-hint {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: var(--bar-bg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .schedule-sync-bar::before {
    animation: none !important;
    width: 100%;
    background: var(--brand);
    opacity: 0.65;
  }
}

.schedule-select-btn {
  min-width: 0;
  max-width: 100%;
  border-radius: 8px;
  padding-inline: 9px 6px;
  gap: 3px;
  font-size: 12px;
}

.schedule-select-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schedule-toolbar-actions {
  margin-inline-start: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.schedule-terms-btn,
.schedule-add-btn {
  flex-shrink: 0;
  border-radius: 8px;
  padding-inline: 9px 10px;
  gap: 4px;
  font-size: 12px;
}

.schedule-terms-btn i,
.schedule-add-btn i {
  font-size: 15px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.schedule-fold {
  flex: 0 0 100%;
  min-height: min-content;
  display: flex;
  flex-direction: column;
}

.schedule-inspector {
  width: 312px;
  border-left: 1px solid var(--border);
  display: none;
}

.inspector-body {
  padding: 18px 20px;
}

.inspector-body.is-empty {
  display: flex;
  align-items: center;
  justify-content: center;
}

.inspector-empty {
  width: 100%;
  min-height: 140px;
  padding: 28px 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
}

.inspector-empty-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--brand-softer);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 20px;
}

.inspector-empty-text {
  font-size: 13px;
  color: var(--text-2);
  line-height: 1.55;
  max-width: 210px;
}

@container app (max-width: 599px) {
  .schedule-main:not(.has-unscheduled):not(.is-week-view) .schedule-scroll-body {
    padding-bottom: calc(74px + var(--safe-bottom));
  }

  .schedule-toolbar {
    height: calc(46px + var(--safe-top));
    padding: var(--safe-top) calc(10px + var(--safe-right)) 0 calc(10px + var(--safe-left));
    gap: 5px;
  }

  .schedule-select-btn {
    padding-inline: 7px 4px;
    gap: 2px;
  }

  .schedule-select-btn .dropdown-caret {
    font-size: 13px;
  }

  .schedule-toolbar-actions {
    gap: 5px;
  }

  .schedule-terms-btn,
  .schedule-add-btn {
    width: 30px;
    height: 30px;
    padding: 0;
    padding-inline: 0;
    border-radius: 999px;
  }

  .schedule-add-label {
    display: none;
  }

  .schedule-main :deep(.unscheduled-section) {
    padding-bottom: calc(74px + var(--safe-bottom));
  }
}

@container app (min-width: 1024px) {
  .schedule-main :deep(.unscheduled-section) {
    display: none;
  }

  .schedule-inspector {
    display: flex;
  }
}
</style>
