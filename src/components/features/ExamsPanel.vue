<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import type { ExamItem } from '@/api/types';
import FeatureSearchInput from '@/components/features/FeatureSearchInput.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useFeatureFetch } from '@/composables/useFeatureFetch';
import { useTermSelector } from '@/composables/useTermSelector';

const { t } = useI18n();
const { loading, loaded, unsupported, errorText, run } = useFeatureFetch('exams');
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

const query = ref('');
const items = ref<ExamItem[]>([]);
let lastLoadedTermId = '';

const hasActiveFilter = computed(() => Boolean(query.value.trim()));

const displayItems = computed<ExamItem[]>(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return items.value;
  return items.value.filter((item) => {
    const haystack = [item.courseName, item.courseCode, item.location, item.time]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
});

function resetFilters(): void {
  query.value = '';
}

async function fetchData(forceRefresh = false): Promise<void> {
  await run(
    async (isStale) => {
      if (!selectedTermId.value) {
        await ensureDefaultTerm(isStale);
        if (isStale()) return;
      }
      const reqTermId = selectedTermId.value;
      const res = await endpoints.getExams({
        termId: reqTermId || undefined,
        refresh: forceRefresh,
      });
      if (isStale()) return;
      items.value = res.items || [];
      resolvedTermId.value = res.termId || reqTermId;
      lastLoadedTermId = reqTermId;
    },
    {
      onRollback: () => {
        if (selectedTermId.value !== lastLoadedTermId) {
          selectedTermId.value = lastLoadedTermId;
        }
      },
    }
  );
}

function onSelectTerm(val: string): void {
  if (val === activeTermId.value) return;
  selectedTermId.value = val;
  void fetchData(false);
}

onMounted(() => {
  void fetchData(false);
});
</script>

<template>
  <div class="feat-module">
    <div class="exams-toolbar">
      <div class="exams-toolbar-row">
        <button
          v-if="termOptions.length > 0"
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

        <FeatureSearchInput
          v-model="query"
          class="toolbar-search"
          :placeholder="t('features.exams.searchPlaceholder')"
        />

        <RefreshButton class="toolbar-refresh" :loading="loading" @refresh="fetchData(true)" />
      </div>

      <div v-if="loaded && !unsupported && displayItems.length > 0" class="exams-summary num">
        <span>{{ t('features.exams.count', { n: displayItems.length }) }}</span>
      </div>
    </div>

    <StateBlock
      :loading="loading && !loaded"
      :unsupported="unsupported"
      :error="!loaded ? errorText : ''"
      :empty="loaded && !displayItems.length"
      :empty-text="hasActiveFilter ? t('features.exams.noMatch') : t('features.exams.empty')"
      :empty-action-text="hasActiveFilter ? t('app.reset') : ''"
      @retry="fetchData(false)"
      @empty-action="resetFilters"
    />

    <div v-if="displayItems.length && !unsupported" class="exams-list">
      <div class="exam-head">
        <div>{{ t('features.exams.colCourse') }}</div>
        <div class="r">{{ t('features.exams.time') }}</div>
      </div>

      <div
        v-for="(item, idx) in displayItems"
        :key="`${item.courseCode}-${idx}`"
        class="exam-row num"
      >
        <div class="exam-main">
          <div class="exam-title-row">
            <span class="exam-name">{{ item.courseName }}</span>
            <span v-if="item.courseCode" class="exam-code-chip">{{ item.courseCode }}</span>
          </div>
          <div v-if="item.location" class="exam-location">
            <i class="ri-map-pin-line" aria-hidden="true"></i>
            <span>{{ item.location }}</span>
          </div>
        </div>

        <div class="exam-time-col">
          <span class="exam-time-text">
            <i class="ri-time-line exam-time-ico" aria-hidden="true"></i>
            <span>{{ item.time || '-' }}</span>
          </span>
        </div>
      </div>
    </div>

    <DropdownMenu
      :open="termDropdownOpen"
      :anchor-el="termBtnRef"
      :model-value="activeTermId"
      :options="termOptions"
      :aria-label="t('schedule.selectTerm')"
      @update:model-value="onSelectTerm"
      @close="termDropdownOpen = false"
    />
  </div>
</template>

<style scoped>
.exams-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.exams-toolbar-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.toolbar-search {
  flex: 1;
  min-width: 140px;
}

.exams-summary {
  display: flex;
  justify-content: flex-end;
  font-size: 12px;
  line-height: 1.2;
  color: var(--text-3);
}

.exams-list {
  display: flex;
  flex-direction: column;
}

.exam-head {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
}

.exam-head .r {
  text-align: end;
}

.exam-row {
  padding: 14px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 220px;
  align-items: center;
  gap: 12px;
  transition: background-color 0.14s ease;
}

.exam-row:hover {
  background: var(--surface-hover);
}

.exam-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.exam-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.exam-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.exam-code-chip {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-2);
  background: transparent;
}

.exam-location {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-2);
}

.exam-location i {
  font-size: 13px;
  color: var(--text-3);
  flex-shrink: 0;
}

.exam-time-col {
  display: flex;
  justify-content: flex-end;
}

.exam-time-text {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  text-align: end;
}

.exam-time-ico {
  display: none;
  font-size: 13px;
  color: var(--text-3);
  flex-shrink: 0;
}

@container app (max-width: 599px) {
  .exams-toolbar {
    padding: 10px 16px;
    gap: 6px;
  }

  .exam-head {
    display: none;
  }

  .exam-row {
    padding: 13px 16px;
    grid-template-columns: minmax(0, 1fr);
    gap: 5px;
  }

  .exam-time-col {
    justify-content: flex-start;
  }

  .exam-time-text {
    font-size: 12.5px;
    font-weight: 400;
    color: var(--text-2);
    text-align: start;
  }

  .exam-time-ico {
    display: inline-flex;
  }
}
</style>
