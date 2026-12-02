<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import type { GradeItem, GradesResponse } from '@/api/types';
import FeatureSearchInput from '@/components/features/FeatureSearchInput.vue';
import DropdownMenu, { type DropdownOption } from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useFeatureFetch } from '@/composables/useFeatureFetch';
import { useToast } from '@/composables/useToast';
import { isMiniappBridgeConfigured } from '@/platform/miniappBridge';
import { useScheduleStore } from '@/stores/schedule';
import { getAppBridge } from '@/utils/appBridge';
import { exportGradesXlsx } from '@/utils/exportGrades';

const FAIL_STATUSES = new Set(['不及格', '不合格', '不通过', '否', '0']);
const EVALUATE_STATUS = '请评教';
const NORMAL_PASS_STATUSES = new Set(['及格', '合格', '通过', '是', '1']);
const FAIL_FILTER_KEY = '__fail__';

const { t, locale } = useI18n();
const toast = useToast();
const scheduleStore = useScheduleStore();
const { loading, unsupported, errorText, run } = useFeatureFetch('grades');

const mode = ref<'all' | 'best'>('best');
const selectedTermId = ref<string>('');
const activeDropdown = ref<'term' | 'filter' | null>(null);
const termBtnRef = ref<HTMLElement | null>(null);
const filterBtnRef = ref<HTMLElement | null>(null);
const searchQuery = ref('');
const selectedFilter = ref<string>('');

const data = ref<GradesResponse | null>(null);
const loadedTermId = ref<string>('');
const loadedMode = ref<'all' | 'best'>('best');

const modeOptions = computed(() => [
  { value: 'best', label: t('features.grades.modeBest') },
  { value: 'all', label: t('features.grades.modeAll') },
]);

const termOptions = computed<DropdownOption[]>(() => {
  const sourceTerms = data.value?.terms?.length
    ? data.value.terms
    : scheduleStore.availableTerms;
  return [
    { value: '', label: t('features.grades.allTerms') },
    ...sourceTerms.map((term) => ({
      value: term.termId,
      label: term.name || term.termId,
      badge:
        term.termId === scheduleStore.currentTermId ? t('schedule.currentTermTag') : undefined,
    })),
  ];
});

const selectedTermLabel = computed(
  () =>
    termOptions.value.find((o) => o.value === selectedTermId.value)?.label ||
    selectedTermId.value ||
    t('features.grades.allTerms')
);

const loadedTermLabel = computed(
  () =>
    termOptions.value.find((o) => o.value === loadedTermId.value)?.label ||
    loadedTermId.value ||
    t('features.grades.allTerms')
);

function isEvaluateItem(item: GradeItem): boolean {
  return (item.passStatus || '').trim() === EVALUATE_STATUS;
}

function isFailItem(item: GradeItem): boolean {
  return FAIL_STATUSES.has((item.passStatus || '').trim());
}

function formatScoreText(item: GradeItem): string {
  if (isEvaluateItem(item)) return '—';
  const score = (item.score || '').trim();
  const level = (item.gradeLevel || '').trim();
  if (score && level && score !== level) {
    return `${score} (${level})`;
  }
  return score || level || '-';
}

function formatCourseMeta(item: GradeItem): string {
  const rawStatus = (item.passStatus || '').trim();
  const extraStatus =
    rawStatus &&
    !NORMAL_PASS_STATUSES.has(rawStatus) &&
    !isFailItem(item) &&
    !isEvaluateItem(item)
      ? rawStatus
      : '';
  return [item.courseCode, item.termId, item.examMethod, item.examNature, extraStatus]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' · ');
}

const rawItems = computed(() => data.value?.items || []);
const hasTotalGradePoints = computed(() => Boolean((data.value?.totalGradePoints || '').trim()));
const hasStudentInfo = computed(() =>
  Boolean((data.value?.name || '').trim() || (data.value?.studentId || '').trim())
);
const avatarInitial = computed(() => {
  const name = (data.value?.name || '').trim();
  return name ? name.slice(0, 1) : '';
});

const sortedNatures = computed<Array<[string, number]>>(() => {
  const map = new Map<string, number>();
  for (const item of rawItems.value) {
    const nature = (item.courseNature || '').trim();
    if (nature) {
      map.set(nature, (map.get(nature) || 0) + 1);
    }
  }
  return Array.from(map.entries()).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')
  );
});

const totalFailCount = computed(() =>
  rawItems.value.reduce((acc, item) => acc + (isFailItem(item) ? 1 : 0), 0)
);

const filterOptions = computed<DropdownOption[]>(() => {
  const options: DropdownOption[] = [
    {
      value: '',
      label: t('features.grades.filterAll'),
      badge: String(rawItems.value.length),
    },
    ...sortedNatures.value.map(([label, count]) => ({
      value: label,
      label,
      badge: String(count),
    })),
  ];
  if (totalFailCount.value > 0) {
    options.push({
      value: FAIL_FILTER_KEY,
      label: t('features.grades.filterFail'),
      badge: String(totalFailCount.value),
    });
  }
  return options;
});

const selectedFilterLabel = computed(() => {
  if (!selectedFilter.value) {
    return `${t('features.grades.filterLabel')}: ${t('app.all')}`;
  }
  if (selectedFilter.value === FAIL_FILTER_KEY) {
    return t('features.grades.filterFail');
  }
  return selectedFilter.value;
});

const selectedFilterCount = computed(() => {
  if (!selectedFilter.value) return '';
  if (selectedFilter.value === FAIL_FILTER_KEY) {
    return String(totalFailCount.value);
  }
  const match = sortedNatures.value.find(([label]) => label === selectedFilter.value);
  return match ? String(match[1]) : '';
});

const filteredItems = computed(() => {
  const filter = selectedFilter.value;
  const q = searchQuery.value.trim().toLowerCase();
  return rawItems.value.filter((item) => {
    if (filter === FAIL_FILTER_KEY) {
      if (!isFailItem(item)) return false;
    } else if (filter && (item.courseNature || '').trim() !== filter) {
      return false;
    }
    if (q) {
      const hay = [
        item.courseName,
        item.courseCode,
        item.termId,
        item.courseNature,
        item.courseAttr,
      ]
        .map((s) => (s || '').toLowerCase())
        .join(' ');
      if (!hay.includes(q)) return false;
    }
    return true;
  });
});

const hasActiveLocalFilter = computed(() =>
  Boolean(searchQuery.value.trim() || selectedFilter.value)
);

const filteredCreditsText = computed(() => {
  let sum = 0;
  for (const item of filteredItems.value) {
    const n = Number((item.credit || '').trim());
    if (Number.isFinite(n)) sum += n;
  }
  return Number.isInteger(sum) ? String(sum) : sum.toFixed(1).replace(/\.0$/, '');
});

const summaryText = computed(() =>
  hasActiveLocalFilter.value
    ? t('features.grades.filteredCount', {
        shown: filteredItems.value.length,
        total: rawItems.value.length,
        credits: filteredCreditsText.value,
      })
    : t('features.grades.summaryCount', {
        n: rawItems.value.length,
        credits: filteredCreditsText.value,
      })
);

function resetLocalFilters(): void {
  searchQuery.value = '';
  selectedFilter.value = '';
}

async function handleExport(): Promise<void> {
  if (!data.value || !filteredItems.value.length) {
    toast.error(t('features.grades.exportEmpty'));
    return;
  }
  const ok = await exportGradesXlsx({
    data: data.value,
    items: filteredItems.value,
    termLabel: loadedTermLabel.value,
    locale: String(locale.value),
  });
  if (ok) {
    if (!getAppBridge() && !isMiniappBridgeConfigured()) {
      toast.success(t('features.grades.exportSuccess'));
    }
  } else if (!getAppBridge()) {
    toast.error(t('features.grades.exportFailed'));
  }
}

async function fetchGrades(forceRefresh = false): Promise<void> {
  const reqTermId = selectedTermId.value;
  const reqMode = mode.value;
  await run(
    async (isStale) => {
      const res = await endpoints.getGrades({
        termId: reqTermId || undefined,
        mode: reqMode,
        refresh: forceRefresh,
      });
      if (isStale()) return;
      data.value = res;
      loadedTermId.value = reqTermId;
      loadedMode.value = reqMode;
      if (
        selectedFilter.value &&
        !filterOptions.value.some((opt) => opt.value === selectedFilter.value)
      ) {
        selectedFilter.value = '';
      }
    },
    {
      onRollback: () => {
        if (selectedTermId.value !== loadedTermId.value) {
          selectedTermId.value = loadedTermId.value;
        }
        if (mode.value !== loadedMode.value) {
          mode.value = loadedMode.value;
        }
      },
    }
  );
}

function onSelectTerm(val: string): void {
  if (val === selectedTermId.value) return;
  selectedTermId.value = val;
  void fetchGrades(false);
}

function onSelectMode(val: string): void {
  const next = val === 'best' ? 'best' : 'all';
  if (next === mode.value) return;
  mode.value = next;
  void fetchGrades(false);
}

onMounted(() => {
  void scheduleStore.ensureTermsLoaded();
  void fetchGrades(false);
});
</script>

<template>
  <div class="feat-module">
    <div class="grades-toolbar">
      <button
        ref="termBtnRef"
        type="button"
        class="pill-btn num"
        :class="{ 'is-open': activeDropdown === 'term' }"
        aria-haspopup="listbox"
        :aria-expanded="activeDropdown === 'term'"
        @click="activeDropdown = activeDropdown === 'term' ? null : 'term'"
      >
        <span>{{ selectedTermLabel }}</span>
        <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
      </button>

      <SegmentedControl
        :model-value="mode"
        :options="modeOptions"
        :aria-label="t('features.items.grades')"
        @update:model-value="onSelectMode"
      />

      <div class="toolbar-actions">
        <button
          type="button"
          class="pill-btn export-btn"
          :disabled="unsupported || !filteredItems.length"
          :aria-label="t('features.grades.export')"
          :title="t('features.grades.export')"
          @click="handleExport"
        >
          <i class="ri-download-line" aria-hidden="true"></i>
          <span class="export-label">{{ t('features.grades.export') }}</span>
        </button>

        <RefreshButton :loading="loading" @refresh="fetchGrades(true)" />
      </div>
    </div>

    <StateBlock
      :loading="loading && !data"
      :unsupported="unsupported"
      :error="!data ? errorText : ''"
      :empty="Boolean(data && !rawItems.length)"
      @retry="fetchGrades(false)"
    />

    <template v-if="data && rawItems.length > 0 && !unsupported">
      <div v-if="hasStudentInfo" class="student-strip num">
        <div class="student-left">
          <div class="student-avatar" aria-hidden="true">
            <span v-if="avatarInitial">{{ avatarInitial }}</span>
            <i v-else class="ri-user-line"></i>
          </div>
          <div class="student-meta">
            <span v-if="data.name" class="student-name">{{ data.name }}</span>
            <span v-if="data.studentId" class="student-id">{{ data.studentId }}</span>
          </div>
        </div>
        <span class="student-summary">{{ summaryText }}</span>
      </div>

      <div class="kpi-strip num" :class="{ 'has-four': hasTotalGradePoints }">
        <div class="kpi-cell">
          <span class="kpi-label">{{ t('features.grades.avgGpa') }}</span>
          <span class="kpi-value accent">{{ data.avgGpa || '-' }}</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">{{ t('features.grades.totalCredits') }}</span>
          <span class="kpi-value">{{ data.totalCredits || '-' }}</span>
        </div>
        <div class="kpi-cell">
          <span class="kpi-label">{{ t('features.grades.avgScore') }}</span>
          <span class="kpi-value">{{ data.avgScore || '-' }}</span>
        </div>
        <div v-if="hasTotalGradePoints" class="kpi-cell">
          <span class="kpi-label">{{ t('features.grades.totalGradePoints') }}</span>
          <span class="kpi-value">{{ data.totalGradePoints }}</span>
        </div>
      </div>

      <div class="grades-filter-strip num">
        <button
          ref="filterBtnRef"
          type="button"
          class="pill-btn grades-filter-btn"
          :class="{
            'is-open': activeDropdown === 'filter',
            tonal: Boolean(selectedFilter) && selectedFilter !== FAIL_FILTER_KEY,
            'is-danger-active': selectedFilter === FAIL_FILTER_KEY,
          }"
          aria-haspopup="listbox"
          :aria-expanded="activeDropdown === 'filter'"
          @click="activeDropdown = activeDropdown === 'filter' ? null : 'filter'"
        >
          <span class="filter-btn-label">{{ selectedFilterLabel }}</span>
          <span v-if="selectedFilterCount" class="filter-pill-count num">
            {{ selectedFilterCount }}
          </span>
          <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
        </button>

        <FeatureSearchInput
          v-model="searchQuery"
          class="grades-filter-search"
          :placeholder="t('features.grades.searchPlaceholder')"
        />

        <span v-if="!hasStudentInfo" class="grades-count-label">{{ summaryText }}</span>
      </div>

      <StateBlock
        v-if="filteredItems.length === 0"
        empty
        :empty-text="t('features.grades.noMatch')"
        :empty-action-text="t('app.reset')"
        @empty-action="resetLocalFilters"
      />

      <div v-if="filteredItems.length > 0" class="grade-list">
        <div class="grade-head">
          <div>{{ t('features.grades.colCourse') }}</div>
          <div class="r">{{ t('features.grades.colCredit') }}</div>
          <div class="r">{{ t('features.grades.colGpa') }}</div>
          <div class="r">{{ t('features.grades.colScore') }}</div>
        </div>

        <div
          v-for="(item, idx) in filteredItems"
          :key="`${item.termId || ''}-${item.courseCode}-${idx}`"
          class="grade-row num"
        >
          <div class="grade-main">
            <div class="grade-course-top">
              <span class="grade-course-title">{{ item.courseName }}</span>
              <span v-if="item.courseNature" class="grade-chip">{{ item.courseNature }}</span>
              <span
                v-if="item.courseAttr && item.courseAttr !== item.courseNature"
                class="grade-chip"
              >
                {{ item.courseAttr }}
              </span>
              <span v-if="item.scoreFlag" class="grade-flag-chip">{{ item.scoreFlag }}</span>
              <span v-if="isEvaluateItem(item)" class="grade-flag-chip">
                {{ t('features.grades.evaluate') }}
              </span>
              <span v-else-if="isFailItem(item)" class="grade-fail-chip">
                {{ t('features.grades.fail') }}
              </span>
            </div>

            <div class="grade-bottom-meta">
              <span v-if="formatCourseMeta(item)" class="grade-course-sub">
                {{ formatCourseMeta(item) }}
              </span>
              <span class="mobile-sub-nums">
                {{ t('features.grades.colCredit') }} {{ item.credit || '-' }} ·
                {{ t('features.grades.colGpa') }} {{ item.gpa || '-' }}
              </span>
            </div>
          </div>

          <div class="grade-col-credit">{{ item.credit || '-' }}</div>
          <div class="grade-col-gpa">{{ item.gpa || '-' }}</div>
          <div class="grade-col-score">
            <span
              class="score-num"
              :class="{ 'is-evaluate': isEvaluateItem(item), 'is-fail': isFailItem(item) }"
            >
              {{ formatScoreText(item) }}
            </span>
          </div>
        </div>
      </div>
    </template>

    <DropdownMenu
      :open="activeDropdown === 'term'"
      :anchor-el="termBtnRef"
      :model-value="selectedTermId"
      :options="termOptions"
      :aria-label="t('schedule.selectTerm')"
      @update:model-value="onSelectTerm"
      @close="activeDropdown = null"
    />

    <DropdownMenu
      :open="activeDropdown === 'filter'"
      :anchor-el="filterBtnRef"
      :model-value="selectedFilter"
      :options="filterOptions"
      :min-width="180"
      :aria-label="t('features.grades.filterPlaceholder')"
      @update:model-value="selectedFilter = $event"
      @close="activeDropdown = null"
    />
  </div>
</template>

<style scoped>
.grades-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  container-type: inline-size;
  container-name: grades-toolbar;
}

.toolbar-actions {
  margin-inline-start: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

@container grades-toolbar (max-width: 540px) {
  .export-btn {
    width: 30px;
    padding: 0;
  }

  .export-btn i {
    font-size: 15px;
  }

  .export-label {
    display: none;
  }
}

.student-strip {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.student-left {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.student-avatar {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-ink);
  font-size: 14px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.student-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.student-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}

.student-id {
  font-size: 12px;
  color: var(--text-3);
}

.student-summary {
  font-size: 12px;
  color: var(--text-3);
  white-space: nowrap;
  flex-shrink: 0;
}

.kpi-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.kpi-strip.has-four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.kpi-cell {
  padding: 16px 24px;
  border-inline-end: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.kpi-cell:last-child {
  border-inline-end: 0;
}

.kpi-label {
  font-size: 12px;
  color: var(--text-3);
  white-space: nowrap;
}

.kpi-value {
  font-size: 25px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: var(--text-1);
}

.kpi-value.accent {
  color: var(--brand-ink);
}

.grades-filter-strip {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px;
}

.grades-filter-btn {
  flex-shrink: 0;
  max-width: 184px;
}

.grades-filter-btn.is-danger-active {
  background: var(--status-danger-soft);
  border-color: var(--status-danger-border);
  color: var(--status-danger);
  font-weight: 600;
}

.filter-btn-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-pill-count {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.78;
}

.grades-filter-search {
  flex: 1 1 0;
  min-width: 100px;
}

.grades-count-label {
  font-size: 12px;
  color: var(--text-3);
  margin-inline-start: auto;
  white-space: nowrap;
  flex-shrink: 0;
}

.grade-list {
  display: flex;
  flex-direction: column;
}

.grade-head {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 72px 72px 104px;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
}

.grade-head .r {
  text-align: end;
}

.grade-row {
  padding: 14px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 72px 72px 104px;
  align-items: center;
  gap: 12px;
  transition: background-color 0.14s ease;
}

.grade-row:hover {
  background: var(--surface-hover);
}

.grade-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.grade-course-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.grade-course-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.grade-chip {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-2);
  background: transparent;
}

.grade-flag-chip {
  font-size: 11px;
  font-weight: 500;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--status-warning-soft);
  color: var(--status-warning);
}

.grade-fail-chip {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--status-danger-soft);
  color: var(--status-danger);
}

.grade-bottom-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-width: 0;
}

.grade-course-sub {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.4;
}

.mobile-sub-nums {
  display: none;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
  flex-shrink: 0;
}

.grade-col-credit,
.grade-col-gpa {
  text-align: end;
  font-size: 13.5px;
  color: var(--text-2);
}

.grade-col-score {
  display: flex;
  justify-content: flex-end;
}

.score-num {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--text-1);
  white-space: nowrap;
}

.score-num.is-fail {
  color: var(--status-danger);
}

.score-num.is-evaluate {
  color: var(--status-warning);
}

@container app (max-width: 599px) {
  .grades-toolbar {
    padding: 10px 16px;
    gap: 8px;
  }

  .student-strip {
    padding: 11px 16px;
  }

  .kpi-cell {
    padding: 13px 12px;
  }

  .kpi-value {
    font-size: 21px;
  }

  .kpi-strip.has-four {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .kpi-strip.has-four .kpi-cell:nth-child(2n) {
    border-inline-end: 0;
  }

  .kpi-strip.has-four .kpi-cell:nth-child(-n + 2) {
    border-bottom: 1px solid var(--border);
  }

  .grades-filter-strip {
    padding: 8px 16px;
  }

  .grades-filter-btn {
    max-width: 148px;
  }

  .grades-filter-search {
    min-width: 0;
  }

  .grade-head,
  .grade-col-credit,
  .grade-col-gpa {
    display: none;
  }

  .grade-row {
    padding: 13px 16px;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 6px 12px;
  }

  .grade-main {
    display: contents;
  }

  .grade-course-top {
    grid-column: 1;
    grid-row: 1;
  }

  .grade-col-score {
    grid-column: 2;
    grid-row: 1;
  }

  .score-num {
    font-size: 20px;
  }

  .grade-bottom-meta {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .mobile-sub-nums {
    display: inline-block;
    margin-inline-start: auto;
  }
}
</style>
