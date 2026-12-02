<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import type { TeachingProgressItem } from '@/api/types';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useFeatureFetch } from '@/composables/useFeatureFetch';
import { useTermSelector } from '@/composables/useTermSelector';

const { t } = useI18n();
const { loading, loaded, unsupported, errorText, run } =
  useFeatureFetch('teaching_progress');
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

const items = ref<TeachingProgressItem[]>([]);
let lastLoadedTermId = '';

const currentIndex = computed(() => items.value.findIndex((item) => item.isCurrent));

function formatWeekLabel(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '-';
  if (/^\d+$/.test(trimmed)) {
    return `${t('features.teachingProgress.weekPrefix')}${trimmed}${t('features.teachingProgress.weekSuffix')}`;
  }
  return trimmed;
}

async function fetchData(forceRefresh = false): Promise<void> {
  await run(
    async (isStale) => {
      if (!selectedTermId.value) {
        await ensureDefaultTerm(isStale);
        if (isStale()) return;
      }
      const reqTermId = selectedTermId.value;
      const res = await endpoints.getTeachingProgress({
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
    <div class="progress-toolbar">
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

      <RefreshButton class="toolbar-refresh" :loading="loading" @refresh="fetchData(true)" />
    </div>

    <StateBlock
      :loading="loading && !loaded"
      :unsupported="unsupported"
      :error="!loaded ? errorText : ''"
      :empty="loaded && !items.length"
      @retry="fetchData(false)"
    />

    <div v-if="items.length && !unsupported" class="weeks-list">
      <div class="weeks-head">
        <div>{{ t('features.teachingProgress.colWeek') }}</div>
        <div>{{ t('features.teachingProgress.colArrangement') }}</div>
        <div></div>
      </div>

      <div
        v-for="(item, idx) in items"
        :key="`${item.week}-${idx}`"
        class="week-row num"
        :class="{
          'is-current': item.isCurrent,
          'is-past': currentIndex >= 0 && idx < currentIndex,
        }"
      >
        <div class="week-col">{{ formatWeekLabel(item.week) }}</div>

        <div class="progress-col">
          <span class="progress-name">{{ item.progressName || '-' }}</span>
        </div>

        <div class="week-badge-col">
          <span v-if="item.isCurrent" class="current-tag">
            {{ t('features.teachingProgress.current') }}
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
.progress-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.weeks-list {
  display: flex;
  flex-direction: column;
}

.weeks-head {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
}

.week-row {
  padding: 13px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  transition: background-color 0.16s ease;
}

.week-row:hover {
  background: var(--surface-hover);
}

.week-row.is-past {
  opacity: 0.6;
}

.week-row.is-current {
  opacity: 1;
  background: var(--brand-softer);
  box-shadow: inset 3px 0 0 var(--brand);
}

.week-col {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  white-space: nowrap;
}

.week-row.is-current .week-col {
  color: var(--brand-ink);
}

.progress-col {
  min-width: 0;
  display: flex;
  align-items: center;
}

.progress-name {
  font-size: 13.5px;
  color: var(--text-2);
  line-height: 1.4;
}

.week-row.is-current .progress-name {
  color: var(--text-1);
  font-weight: 600;
}

.week-badge-col {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.current-tag {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand);
  color: var(--brand-on);
  white-space: nowrap;
}

@container app (max-width: 599px) {
  .progress-toolbar {
    padding: 10px 16px;
  }

  .weeks-head {
    display: none;
  }

  .week-row {
    padding: 12px 16px;
    grid-template-columns: 72px minmax(0, 1fr) auto;
    gap: 10px;
  }
}
</style>
