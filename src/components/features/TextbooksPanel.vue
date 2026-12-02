<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import type { TextbookItem } from '@/api/types';
import FeatureSearchInput from '@/components/features/FeatureSearchInput.vue';
import DropdownMenu from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useFeatureFetch } from '@/composables/useFeatureFetch';
import { useTermSelector } from '@/composables/useTermSelector';

const { t } = useI18n();
const { loading, loaded, unsupported, errorText, run } =
  useFeatureFetch('textbooks');
const {
  selectedTermId,
  resolvedTermId,
  termBtnRef,
  termDropdownOpen,
  termOptions,
  activeTermId,
  activeTermLabel,
  ensureDefaultTerm,
} = useTermSelector();

const query = ref('');
const items = ref<TextbookItem[]>([]);

let lastLoadedTermId = '';

function handleTermSelect(val: string): void {
  if (val === activeTermId.value) return;
  selectedTermId.value = val;
  void fetchData(false);
}

const hasActiveFilter = computed(() => Boolean(query.value.trim()));

const filteredItems = computed<TextbookItem[]>(() => {
  const q = query.value.trim().toLowerCase();

  return items.value.filter((item) => {
    if (q) {
      const haystack = [
        item.textbookName,
        item.courseName,
        item.courseNature,
        item.author,
        item.publisher,
        item.edition,
        item.isbn,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
});

function formatPrice(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return /^\d+(\.\d+)?$/.test(trimmed) ? `¥${trimmed}` : trimmed;
}

function formatBookMeta(item: TextbookItem): string {
  const isbn = (item.isbn || '').trim();
  return [item.author, item.publisher, item.edition, isbn ? `ISBN ${isbn}` : '']
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' · ');
}

function formatCourseMobile(item: TextbookItem): string {
  return [item.courseName, item.courseNature]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' · ');
}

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
      const res = await endpoints.getTextbooks({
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

onMounted(() => {
  void fetchData(false);
});
</script>

<template>
  <div class="feat-module">
    <div class="textbooks-toolbar">
      <div class="textbooks-toolbar-row">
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
          :placeholder="t('features.textbooks.searchPlaceholder')"
        />

        <RefreshButton class="toolbar-refresh" :loading="loading" @refresh="fetchData(true)" />
      </div>

      <div v-if="loaded && !unsupported && filteredItems.length > 0" class="textbooks-summary num">
        <span>{{ t('features.textbooks.count', { n: filteredItems.length }) }}</span>
      </div>
    </div>

    <StateBlock
      :loading="loading && !loaded"
      :unsupported="unsupported"
      :error="!loaded ? errorText : ''"
      :empty="loaded && !filteredItems.length"
      :empty-text="
        hasActiveFilter ? t('features.textbooks.noMatch') : t('features.textbooks.empty')
      "
      :empty-action-text="hasActiveFilter ? t('app.reset') : ''"
      @retry="fetchData(false)"
      @empty-action="resetFilters"
    />

    <div v-if="filteredItems.length && !unsupported" class="textbooks-list">
      <div class="textbook-head">
        <div>{{ t('features.textbooks.colTextbook') }}</div>
        <div>{{ t('features.textbooks.course') }}</div>
        <div class="r">{{ t('features.textbooks.price') }}</div>
      </div>

      <div
        v-for="(item, idx) in filteredItems"
        :key="`${item.isbn || item.textbookName}-${idx}`"
        class="textbook-row num"
      >
        <div class="book-main">
          <div class="book-name">{{ item.textbookName || '-' }}</div>
          <div v-if="formatCourseMobile(item)" class="book-mobile-course">
            {{ formatCourseMobile(item) }}
          </div>
          <div v-if="formatBookMeta(item)" class="book-sub">{{ formatBookMeta(item) }}</div>
        </div>

        <div class="book-course-col">
          <span v-if="item.courseName" class="book-course-name">{{ item.courseName }}</span>
          <span v-if="item.courseNature" class="book-course-nature">{{ item.courseNature }}</span>
          <span v-if="!item.courseName && !item.courseNature" class="book-empty-val">-</span>
        </div>

        <div class="book-price-col">
          <span v-if="formatPrice(item.unitPrice)" class="book-price">
            {{ formatPrice(item.unitPrice) }}
          </span>
          <span v-else class="book-empty-val">-</span>
        </div>
      </div>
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
.textbooks-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.textbooks-toolbar-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.toolbar-search {
  flex: 1;
  min-width: 160px;
}

.textbooks-summary {
  display: flex;
  justify-content: flex-end;
  font-size: 12px;
  line-height: 1.2;
  color: var(--text-3);
}

.textbooks-list {
  display: flex;
  flex-direction: column;
}

.textbook-head {
  padding: 10px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(120px, 0.75fr) 88px;
  align-items: center;
  gap: 14px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-3);
}

.textbook-head .r {
  text-align: end;
}

.textbook-row {
  padding: 14px 24px;
  border-bottom: 1px solid var(--border);
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(120px, 0.75fr) 88px;
  align-items: center;
  gap: 14px;
  transition: background-color 0.14s ease;
}

.textbook-row:hover {
  background: var(--surface-hover);
}

.book-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.book-name {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.38;
  color: var(--text-1);
}

.book-mobile-course {
  display: none;
}

.book-sub {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-3);
}

.book-course-col {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.book-course-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
  line-height: 1.38;
}

.book-course-nature {
  font-size: 11.5px;
  color: var(--text-3);
  line-height: 1.35;
}

.book-price-col {
  display: flex;
  justify-content: flex-end;
  align-items: center;
}

.book-price {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  white-space: nowrap;
}

.book-empty-val {
  font-size: 13px;
  color: var(--text-3);
}

@container app (max-width: 599px) {
  .textbooks-toolbar {
    padding: 10px 16px;
  }

  .textbook-head {
    display: none;
  }

  .textbook-row {
    padding: 13px 16px;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 10px;
  }

  .book-course-col {
    display: none;
  }

  .book-mobile-course {
    display: block;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-2);
    line-height: 1.4;
  }
}
</style>
