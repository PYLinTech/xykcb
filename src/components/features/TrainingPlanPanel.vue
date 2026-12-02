<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import type { HourBreakdownItem, TrainingPlanItem } from '@/api/types';
import FeatureSearchInput from '@/components/features/FeatureSearchInput.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useFeatureFetch } from '@/composables/useFeatureFetch';
import { useTermSelector } from '@/composables/useTermSelector';
import { useScheduleStore } from '@/stores/schedule';
import {
  compareSemesterKeys,
  displayStatusChip,
  formatSemesterLabel,
  normalizeSemesterKey,
  parseSemesterNums,
} from '@/utils/trainingPlanFormat';

type GroupMode = 'semester' | 'attr' | 'system';

const { t } = useI18n();
const scheduleStore = useScheduleStore();
const { loading, loaded, unsupported, errorText, run } =
  useFeatureFetch('training_plan');
const {
  selectedTermId,
  resolvedTermId,
  termDropdownOpen,
  termBtnRef,
  termOptions,
  activeTermId,
  activeTermLabel,
  ensureDefaultTerm,
} = useTermSelector();

const source = ref<'guidance' | 'execution'>('guidance');
const query = ref('');
const groupMode = ref<GroupMode>('semester');
const expandedGroups = ref<Record<string, boolean>>({});

const items = ref<TrainingPlanItem[]>([]);

let lastLoadedSource: 'guidance' | 'execution' = source.value;
let lastLoadedTermId = selectedTermId.value;

const sourceOptions = computed(() => [
  { value: 'guidance', label: t('features.trainingPlan.guidance') },
  { value: 'execution', label: t('features.trainingPlan.execution') },
]);

const hasFilters = computed(() => Boolean(query.value.trim()));

const filteredItems = computed<TrainingPlanItem[]>(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return items.value;

  return items.value.filter((item) => {
    const haystack = [
      item.courseName,
      item.courseCode,
      item.department,
      item.courseSystem,
      item.courseNature,
      item.courseAttr,
      item.openSemester,
      item.evalMethod,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
});

function parseNumber(raw?: string): number {
  const m = (raw || '').trim().match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

function formatTotalNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

const summaryStats = computed(() => {
  let credits = 0;
  let hours = 0;
  for (const item of filteredItems.value) {
    credits += parseNumber(item.credit);
    hours += parseNumber(item.totalHours);
  }
  return {
    courses: filteredItems.value.length,
    credits: formatTotalNum(credits),
    hours: formatTotalNum(hours),
  };
});

interface PlanGroup {
  key: string;
  label: string;
  credits: string;
  items: TrainingPlanItem[];
}

const availableGroupModes = computed<GroupMode[]>(() =>
  source.value === 'execution' ? ['attr', 'system'] : ['semester', 'attr']
);

const effectiveGroupMode = computed<GroupMode>(() => {
  const available = availableGroupModes.value;
  if (available.includes(groupMode.value)) return groupMode.value;
  return available[0];
});

function groupRawKey(item: TrainingPlanItem, mode: GroupMode): string {
  switch (mode) {
    case 'semester':
      return normalizeSemesterKey(item.openSemester);
    case 'attr':
      return (item.courseAttr || '').trim();
    case 'system':
      return (item.courseSystem || '').trim();
  }
}

function groupModeLabel(mode: GroupMode): string {
  switch (mode) {
    case 'semester':
      return t('features.trainingPlan.groupSemester');
    case 'attr':
      return t('features.trainingPlan.groupAttr');
    case 'system':
      return t('features.trainingPlan.groupSystem');
  }
}

const groupedItems = computed<PlanGroup[]>(() => {
  const activeMode = effectiveGroupMode.value;

  const map = new Map<string, TrainingPlanItem[]>();
  for (const item of filteredItems.value) {
    const rawKey = groupRawKey(item, activeMode);
    const bucket = map.get(rawKey) || [];
    bucket.push(item);
    map.set(rawKey, bucket);
  }

  const entries = Array.from(map.entries());
  if (activeMode === 'semester') {
    entries.sort(([a], [b]) => compareSemesterKeys(a, b));
  } else {
    entries.sort(([a], [b]) => {
      if (!a && !b) return 0;
      if (!a) return 1;
      if (!b) return -1;
      return a.localeCompare(b, 'zh-CN');
    });
  }

  return entries.map(([rawKey, list]) => {
    const sum = list.reduce((acc, item) => acc + parseNumber(item.credit), 0);
    const label = !rawKey
      ? t('features.trainingPlan.ungrouped')
      : activeMode === 'semester'
        ? formatSemesterLabel(rawKey, (range) =>
            t('features.trainingPlan.semesterOrdinal', { range })
          )
        : rawKey;
    return {
      key: `${activeMode}:${rawKey || '__ungrouped__'}`,
      label,
      credits: formatTotalNum(sum),
      items: list,
    };
  });
});

function formatCourseMeta(item: TrainingPlanItem): string {
  const parts: string[] = [];
  if ((item.courseCode || '').trim()) parts.push(item.courseCode!.trim());
  const semRaw = (item.openSemester || '').trim();
  if (semRaw) {
    if (parseSemesterNums(semRaw)) {
      parts.push(
        formatSemesterLabel(semRaw, (range) =>
          t('features.trainingPlan.semesterOrdinal', { range })
        )
      );
    } else {
      parts.push(`${t('features.trainingPlan.semester')} ${semRaw}`);
    }
  }
  if ((item.courseSystem || '').trim()) parts.push(item.courseSystem!.trim());
  if ((item.evalMethod || '').trim()) parts.push(item.evalMethod!.trim());
  if ((item.department || '').trim()) parts.push(item.department!.trim());
  return parts.join(' · ');
}

function formatHoursChip(hb: HourBreakdownItem): string {
  const trimmed = (hb.hours || '').trim();
  return /^\d+(\.\d+)?$/.test(trimmed) ? `${hb.name} ${trimmed}h` : `${hb.name} ${trimmed}`;
}

function formatHourBreakdown(list?: HourBreakdownItem[]): string {
  if (!list?.length) return '';
  return list
    .filter((hb) => (hb.name || '').trim() && (hb.hours || '').trim())
    .map(formatHoursChip)
    .join(' · ');
}

function isGroupExpanded(key: string): boolean {
  return expandedGroups.value[key] ?? Boolean(query.value.trim());
}

function toggleGroupExpand(key: string): void {
  expandedGroups.value = {
    ...expandedGroups.value,
    [key]: !isGroupExpanded(key),
  };
}

function handleTermSelect(val: string): void {
  if (val === activeTermId.value) return;
  selectedTermId.value = val;
  void fetchData(false);
}

function resetFilters(): void {
  query.value = '';
}

async function fetchData(forceRefresh = false): Promise<void> {
  const reqSource = source.value;
  await run(
    async (isStale) => {
      if (reqSource === 'execution' && !selectedTermId.value) {
        await ensureDefaultTerm(isStale);
        if (isStale() || source.value !== reqSource) return;
      }
      const reqTermId = reqSource === 'execution' ? selectedTermId.value : '';
      const res = await endpoints.getTrainingPlan({
        source: reqSource,
        termId: reqSource === 'execution' ? reqTermId || undefined : undefined,
        refresh: forceRefresh,
      });
      if (isStale()) return;
      if (
        reqSource !== lastLoadedSource ||
        (reqSource === 'execution' && reqTermId !== lastLoadedTermId)
      ) {
        expandedGroups.value = {};
        if (reqSource !== lastLoadedSource) {
          groupMode.value = reqSource === 'execution' ? 'attr' : 'semester';
        }
      }
      items.value = res.items || [];
      if (reqSource === 'execution') {
        resolvedTermId.value = res.termId || reqTermId;
        lastLoadedTermId = reqTermId;
      }
      lastLoadedSource = reqSource;
    },
    {
      onRollback: () => {
        if (source.value !== lastLoadedSource) {
          source.value = lastLoadedSource;
        }
        if (reqSource === 'execution' && selectedTermId.value !== lastLoadedTermId) {
          selectedTermId.value = lastLoadedTermId;
        }
      },
    }
  );
}

function onSelectSource(val: string): void {
  const next = val === 'execution' ? 'execution' : 'guidance';
  if (next === source.value) return;
  termDropdownOpen.value = false;
  source.value = next;
  void fetchData(false);
}

watch(availableGroupModes, (modes) => {
  if (modes.length > 0 && !modes.includes(groupMode.value)) {
    groupMode.value = modes[0];
  }
});

watch(effectiveGroupMode, () => {
  expandedGroups.value = {};
});

watch(
  () => Boolean(query.value.trim()),
  () => {
    expandedGroups.value = {};
  }
);

onMounted(() => {
  void scheduleStore.ensureTermsLoaded();
  void fetchData(false);
});
</script>

<template>
  <div class="feat-module">
    <div class="plan-toolbar">
      <div class="plan-toolbar-row">
        <SegmentedControl
          :model-value="source"
          :options="sourceOptions"
          :aria-label="t('features.items.training-plan')"
          @update:model-value="onSelectSource"
        />

        <button
          v-if="source === 'execution' && termOptions.length > 0"
          ref="termBtnRef"
          type="button"
          class="pill-btn num"
          :class="{ 'is-open': termDropdownOpen }"
          aria-haspopup="listbox"
          :aria-expanded="termDropdownOpen"
          @click="termDropdownOpen = !termDropdownOpen"
        >
          <span>{{ activeTermLabel }}</span>
          <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
        </button>

        <RefreshButton class="toolbar-refresh" :loading="loading" @refresh="fetchData(true)" />
      </div>

      <div class="plan-search-row">
        <FeatureSearchInput
          v-model="query"
          class="toolbar-search"
          :placeholder="t('features.trainingPlan.searchPlaceholder')"
        />
      </div>

      <div
        v-if="loaded && !unsupported && filteredItems.length > 0"
        class="plan-sub-row num"
      >
        <div v-if="availableGroupModes.length > 0" class="group-switcher">
          <button
            v-for="mode in availableGroupModes"
            :key="mode"
            type="button"
            class="group-chip"
            :class="{ active: effectiveGroupMode === mode }"
            :aria-pressed="effectiveGroupMode === mode"
            @click="groupMode = mode"
          >
            {{ groupModeLabel(mode) }}
          </button>
        </div>

        <div class="plan-summary">
          <span>{{ t('features.trainingPlan.summaryCourses', { n: summaryStats.courses }) }}</span>
          <span>·</span>
          <span>{{ t('features.trainingPlan.summaryCredits', { n: summaryStats.credits }) }}</span>
          <span>·</span>
          <span>{{ t('features.trainingPlan.summaryHours', { n: summaryStats.hours }) }}</span>
        </div>
      </div>
    </div>

    <StateBlock
      :loading="loading && !loaded"
      :unsupported="unsupported"
      :error="!loaded ? errorText : ''"
      :empty="loaded && !filteredItems.length"
      :empty-text="hasFilters ? t('features.trainingPlan.noMatch') : t('app.empty')"
      :empty-action-text="hasFilters ? t('app.reset') : ''"
      @retry="fetchData(false)"
      @empty-action="resetFilters"
    />

    <div v-if="filteredItems.length && !unsupported" class="plan-groups">
      <div class="plan-head">
        <div>{{ t('features.trainingPlan.colCourse') }}</div>
        <div class="r">{{ t('features.trainingPlan.credit') }}</div>
        <div class="r">{{ t('features.trainingPlan.hours') }}</div>
      </div>

      <section v-for="group in groupedItems" :key="group.key">
        <button
          type="button"
          class="plan-group-header num"
          :aria-expanded="isGroupExpanded(group.key)"
          @click="toggleGroupExpand(group.key)"
        >
          <span class="group-header-left">
            <i
              :class="
                isGroupExpanded(group.key) ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'
              "
            ></i>
            <span>{{ group.label }}</span>
          </span>
          <span class="group-header-meta">
            {{ t('features.trainingPlan.summaryCourses', { n: group.items.length }) }} ·
            {{ t('features.trainingPlan.summaryCredits', { n: group.credits }) }}
          </span>
        </button>

        <div v-if="isGroupExpanded(group.key)" class="plan-list">
          <div
            v-for="(item, idx) in group.items"
            :key="`${item.courseCode}-${idx}`"
            class="plan-row num"
          >
            <div class="plan-main">
              <div class="plan-title-row">
                <span class="plan-name">{{ item.courseName }}</span>
                <span v-if="item.courseNature" class="plan-chip">{{ item.courseNature }}</span>
                <span
                  v-if="item.courseAttr && item.courseAttr !== item.courseNature"
                  class="plan-chip"
                >
                  {{ item.courseAttr }}
                </span>
                <span v-if="displayStatusChip(item)" class="plan-chip">
                  {{ displayStatusChip(item) }}
                </span>
              </div>

              <div
                v-if="formatCourseMeta(item) || item.credit || item.totalHours"
                class="plan-bottom-meta"
              >
                <span v-if="formatCourseMeta(item)" class="plan-sub">
                  {{ formatCourseMeta(item) }}
                </span>
                <span class="mobile-sub-nums">
                  {{ t('features.trainingPlan.credit') }} {{ item.credit || '-' }} ·
                  {{ t('features.trainingPlan.hours') }} {{ item.totalHours || '-' }}
                </span>
              </div>

              <div v-if="formatHourBreakdown(item.hourBreakdown)" class="plan-breakdown">
                {{ formatHourBreakdown(item.hourBreakdown) }}
              </div>
            </div>

            <div class="plan-col-credit">{{ item.credit || '-' }}</div>
            <div class="plan-col-hours">{{ item.totalHours || '-' }}</div>
          </div>
        </div>
      </section>
    </div>

    <DropdownMenu
      :open="termDropdownOpen"
      :anchor-el="termBtnRef"
      :model-value="activeTermId"
      :options="termOptions"
      :aria-label="t('schedule.selectTerm')"
      @update:model-value="handleTermSelect"
      @close="termDropdownOpen = false"
    />
  </div>
</template>

<style scoped>
.plan-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.plan-toolbar-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.plan-search-row {
  display: flex;
  align-items: center;
  width: 100%;
}

.toolbar-search {
  width: 100%;
  flex: 1;
  min-width: 0;
}

.plan-sub-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.group-switcher {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.group-chip {
  height: 25px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  display: inline-flex;
  align-items: center;
  text-align: center;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.group-chip:hover {
  background: var(--surface-hover);
  color: var(--text-1);
}

.group-chip.active {
  background: var(--brand-soft);
  border-color: var(--brand-border);
  color: var(--brand-ink);
  font-weight: 600;
}

.plan-summary {
  margin-inline-start: auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  line-height: 1.2;
  color: var(--text-3);
}

.plan-groups {
  display: flex;
  flex-direction: column;
}

.plan-head {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 76px 76px;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
}

.plan-head .r {
  text-align: end;
}

.plan-group-header {
  width: 100%;
  padding: 9px 24px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-hover);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  text-align: start;
  transition: background-color 0.14s ease;
}

.plan-group-header:hover {
  background: var(--surface-active);
}

.group-header-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
}

.group-header-meta {
  font-size: 12px;
  color: var(--text-3);
}

.plan-list {
  display: flex;
  flex-direction: column;
}

.plan-row {
  padding: 14px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 76px 76px;
  align-items: center;
  gap: 12px;
  transition: background-color 0.14s ease;
}

.plan-row:hover {
  background: var(--surface-hover);
}

.plan-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.plan-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.plan-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.plan-chip {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-2);
  background: transparent;
}

.plan-bottom-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-3);
}

.plan-sub {
  min-width: 0;
}

.mobile-sub-nums {
  display: none;
  white-space: nowrap;
}

.plan-breakdown {
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--text-3);
}

.plan-col-credit {
  text-align: end;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  white-space: nowrap;
}

.plan-col-hours {
  text-align: end;
  font-size: 13px;
  color: var(--text-2);
  white-space: nowrap;
}

@container app (max-width: 599px) {
  .plan-toolbar {
    padding: 10px 16px;
    gap: 6px;
  }

  .plan-head,
  .plan-col-credit,
  .plan-col-hours {
    display: none;
  }

  .plan-group-header {
    padding: 9px 16px;
  }

  .plan-row {
    padding: 13px 16px;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }

  .mobile-sub-nums {
    display: inline-block;
    margin-inline-start: auto;
  }
}
</style>
