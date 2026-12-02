<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import type { AcademicWarningItem } from '@/api/types';
import DropdownMenu, { type DropdownOption } from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useFeatureFetch } from '@/composables/useFeatureFetch';
import { useScheduleStore } from '@/stores/schedule';

const { t } = useI18n();
const scheduleStore = useScheduleStore();
const { loading, loaded, unsupported, errorText, run } = useFeatureFetch('academic_warnings');

const currentTermId = ref('');
const selectedTermId = ref('');
const termDropdownOpen = ref(false);
const termBtnRef = ref<HTMLElement | null>(null);
const items = ref<AcademicWarningItem[]>([]);

const termOptions = computed<DropdownOption[]>(() => {
  const effectiveCurrentTermId = (currentTermId.value || scheduleStore.currentTermId || '').trim();
  const options: DropdownOption[] = [
    { value: '', label: t('features.academicWarnings.allTerms') },
  ];
  const seen = new Set<string>();

  for (const term of scheduleStore.availableTerms) {
    const id = (term.termId || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    options.push({
      value: id,
      label: term.name || id,
      badge: id === effectiveCurrentTermId ? t('schedule.currentTermTag') : undefined,
    });
  }

  const extraIds = new Set<string>();
  const curId = currentTermId.value.trim();
  if (curId && !seen.has(curId)) {
    extraIds.add(curId);
  }
  for (const item of items.value) {
    const id = (item.termId || '').trim();
    if (id && !seen.has(id)) {
      extraIds.add(id);
    }
  }

  for (const termId of Array.from(extraIds).sort((a, b) => b.localeCompare(a))) {
    seen.add(termId);
    options.push({
      value: termId,
      label: termId,
      badge: termId === effectiveCurrentTermId ? t('schedule.currentTermTag') : undefined,
    });
  }

  return options;
});

const activeTermLabel = computed(
  () =>
    termOptions.value.find((o) => o.value === selectedTermId.value)?.label ||
    selectedTermId.value ||
    t('features.academicWarnings.allTerms')
);

const hasActiveFilter = computed(() => Boolean(selectedTermId.value.trim()));

const filteredItems = computed<AcademicWarningItem[]>(() => {
  const targetTermId = selectedTermId.value.trim();
  if (!targetTermId) return items.value;
  return items.value.filter((item) => (item.termId || '').trim() === targetTermId);
});

function resetFilters(): void {
  selectedTermId.value = '';
}

function formatMeta(item: AcademicWarningItem): string {
  return [item.termId, item.majorName]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' · ');
}

async function fetchData(forceRefresh = false): Promise<void> {
  await run(async (isStale) => {
    const res = await endpoints.getAcademicWarnings({ refresh: forceRefresh });
    if (isStale()) return;
    currentTermId.value = res.currentTermId || '';
    items.value = res.items || [];
    if (
      selectedTermId.value &&
      !termOptions.value.some((o) => o.value === selectedTermId.value)
    ) {
      selectedTermId.value = '';
    }
  });
}

onMounted(() => {
  void scheduleStore.ensureTermsLoaded();
  void fetchData(false);
});
</script>

<template>
  <div class="feat-module">
    <div class="warnings-toolbar">
      <button
        v-if="termOptions.length > 1"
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

    <StateBlock
      :loading="loading && !loaded"
      :unsupported="unsupported"
      :error="!loaded ? errorText : ''"
      :empty="loaded && !filteredItems.length"
      empty-icon="ri-shield-check-line"
      :empty-text="hasActiveFilter ? t('features.academicWarnings.emptyInTerm') : t('features.academicWarnings.clean')"
      :empty-action-text="hasActiveFilter ? t('app.reset') : ''"
      @retry="fetchData(false)"
      @empty-action="resetFilters"
    />

    <div v-if="filteredItems.length && !unsupported" class="warnings-list">
      <div class="warning-head">
        <div>{{ t('features.academicWarnings.colWarning') }}</div>
        <div class="r">{{ t('features.academicWarnings.result') }}</div>
      </div>

      <div v-for="(item, idx) in filteredItems" :key="item.id || idx" class="warning-row num">
        <div class="warning-main">
          <div class="warning-name">{{ item.warningName || '-' }}</div>
          <div v-if="formatMeta(item)" class="warning-sub">{{ formatMeta(item) }}</div>
        </div>

        <div class="warning-result-col">
          <span v-if="item.resultName" class="warning-result">{{ item.resultName }}</span>
          <span v-else class="warning-empty-val">-</span>
        </div>
      </div>
    </div>

    <DropdownMenu
      :open="termDropdownOpen"
      :anchor-el="termBtnRef"
      :model-value="selectedTermId"
      :options="termOptions"
      :aria-label="t('schedule.selectTerm')"
      @update:model-value="selectedTermId = $event"
      @close="termDropdownOpen = false"
    />
  </div>
</template>

<style scoped>
.warnings-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.warnings-list {
  display: flex;
  flex-direction: column;
}

.warning-head {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 140px;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
}

.warning-head .r {
  text-align: end;
}

.warning-row {
  padding: 14px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 140px;
  align-items: center;
  gap: 12px;
  transition: background-color 0.14s ease;
}

.warning-row:hover {
  background: var(--surface-hover);
}

.warning-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.warning-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.warning-sub {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-3);
}

.warning-result-col {
  display: flex;
  justify-content: flex-end;
}

.warning-result {
  font-size: 12px;
  font-weight: 600;
  color: var(--status-warning);
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--status-warning-soft);
  white-space: nowrap;
}

.warning-empty-val {
  font-size: 13px;
  color: var(--text-3);
}

@container app (max-width: 599px) {
  .warnings-toolbar {
    padding: 10px 16px;
  }

  .warning-head {
    display: none;
  }

  .warning-row {
    padding: 13px 16px;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 10px;
  }
}
</style>
