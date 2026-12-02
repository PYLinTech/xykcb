<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import type { SocialGradeItem } from '@/api/types';
import FeatureSearchInput from '@/components/features/FeatureSearchInput.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useFeatureFetch } from '@/composables/useFeatureFetch';

const { t } = useI18n();
const { loading, loaded, unsupported, errorText, run } = useFeatureFetch('social_grades');

const query = ref('');
const items = ref<SocialGradeItem[]>([]);

const filteredItems = computed<SocialGradeItem[]>(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return items.value;
  return items.value.filter((item) => {
    const haystack = [
      item.courseName,
      item.gradeName,
      item.examDate,
      item.overallScore,
      item.writtenScore,
      item.practiceScore,
      item.admissionTicket,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
});

function formatMeta(item: SocialGradeItem): string {
  const parts: string[] = [];
  if ((item.examDate || '').trim()) {
    parts.push(`${t('features.socialGrades.examDate')} ${item.examDate!.trim()}`);
  }
  if ((item.writtenScore || '').trim()) {
    parts.push(`${t('features.socialGrades.written')} ${item.writtenScore!.trim()}`);
  }
  if ((item.practiceScore || '').trim()) {
    parts.push(`${t('features.socialGrades.practice')} ${item.practiceScore!.trim()}`);
  }
  if ((item.admissionTicket || '').trim()) {
    parts.push(`${t('features.socialGrades.ticket')} ${item.admissionTicket!.trim()}`);
  }
  return parts.join(' · ');
}

async function fetchData(forceRefresh = false): Promise<void> {
  await run(async (isStale) => {
    const res = await endpoints.getSocialGrades({ refresh: forceRefresh });
    if (isStale()) return;
    items.value = res.items || [];
  });
}

function resetSearch(): void {
  query.value = '';
}

onMounted(() => {
  void fetchData(false);
});
</script>

<template>
  <div class="feat-module">
    <div class="social-toolbar">
      <div class="social-toolbar-row">
        <FeatureSearchInput
          v-model="query"
          class="toolbar-search"
          :placeholder="t('features.socialGrades.searchPlaceholder')"
        />
        <RefreshButton :loading="loading" @refresh="fetchData(true)" />
      </div>

      <div v-if="loaded && !unsupported && filteredItems.length > 0" class="social-summary num">
        <span>{{ t('features.socialGrades.count', { n: filteredItems.length }) }}</span>
      </div>
    </div>

    <StateBlock
      :loading="loading && !loaded"
      :unsupported="unsupported"
      :error="!loaded ? errorText : ''"
      :empty="loaded && !filteredItems.length"
      :empty-text="query.trim() ? t('features.socialGrades.noMatch') : t('app.empty')"
      :empty-action-text="query.trim() ? t('app.reset') : ''"
      @retry="fetchData(false)"
      @empty-action="resetSearch"
    />

    <div v-if="filteredItems.length && !unsupported" class="social-list">
      <div class="social-head">
        <div>{{ t('features.socialGrades.colExam') }}</div>
        <div class="r">{{ t('features.socialGrades.overall') }}</div>
      </div>

      <div v-for="(item, idx) in filteredItems" :key="item.id || idx" class="social-row num">
        <div class="social-main">
          <div class="social-title-row">
            <span class="social-name">{{ item.courseName }}</span>
            <span
              v-if="item.gradeName && item.gradeName !== item.overallScore"
              class="social-grade-chip"
            >
              {{ item.gradeName }}
            </span>
          </div>
          <div v-if="formatMeta(item)" class="social-sub">
            {{ formatMeta(item) }}
          </div>
        </div>

        <div class="social-score-col">
          <span class="social-score-num">{{ item.overallScore || '-' }}</span>
          <span class="social-score-caption">{{ t('features.socialGrades.overall') }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.social-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.social-toolbar-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.toolbar-search {
  flex: 1;
  min-width: 0;
}

.social-summary {
  display: flex;
  justify-content: flex-end;
  font-size: 12px;
  line-height: 1.2;
  color: var(--text-3);
}

.social-list {
  display: flex;
  flex-direction: column;
}

.social-head {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 104px;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
}

.social-head .r {
  text-align: end;
}

.social-row {
  padding: 14px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1fr) 104px;
  align-items: center;
  gap: 12px;
  transition: background-color 0.14s ease;
}

.social-row:hover {
  background: var(--surface-hover);
}

.social-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.social-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.social-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.social-grade-chip {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-2);
  background: transparent;
}

.social-sub {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-3);
}

.social-score-col {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}

.social-score-num {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--text-1);
  white-space: nowrap;
}

.social-score-caption {
  display: none;
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}

@container app (max-width: 599px) {
  .social-toolbar {
    padding: 10px 16px;
    gap: 6px;
  }

  .social-head {
    display: none;
  }

  .social-row {
    padding: 13px 16px;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
  }

  .social-score-num {
    font-size: 20px;
  }

  .social-score-caption {
    display: block;
  }
}
</style>
