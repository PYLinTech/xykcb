<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { UnscheduledCourse } from '@/api/types';

defineProps<{
  items: UnscheduledCourse[];
}>();

const { t } = useI18n();

function formatUnscheduledWeeks(raw?: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const stripped = trimmed.replace(/^第/, '').replace(/周$/, '').trim();
  if (stripped && /^[\d,\-、~～\s]+$/.test(stripped)) {
    return t('schedule.unscheduledWeeks', { range: stripped });
  }
  return trimmed;
}

function formatUnscheduledMeta(item: UnscheduledCourse): string {
  return (
    [item.teacher?.trim(), formatUnscheduledWeeks(item.weeksText)].filter(Boolean).join(' · ') ||
    '-'
  );
}
</script>

<template>
  <div v-if="items.length > 0" class="unscheduled-section ui-fade-in">
    <div class="section-bar">
      <span class="section-kicker num">
        {{ t('schedule.unscheduledCount', { n: items.length }) }}
      </span>
    </div>
    <div class="unscheduled-list">
      <div
        v-for="(item, idx) in items"
        :key="`${item.courseCode || item.name}-${idx}`"
        class="unscheduled-item"
      >
        <div>
          <div class="unscheduled-name">{{ item.name }}</div>
          <div class="unscheduled-meta num">{{ formatUnscheduledMeta(item) }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.unscheduled-section {
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}

.section-bar {
  padding: 12px 20px 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.section-kicker {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  letter-spacing: 0.01em;
}

.unscheduled-list {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--border);
}

.unscheduled-item {
  padding: 12px 20px;
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.unscheduled-name {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
}

.unscheduled-meta {
  font-size: 12px;
  color: var(--text-3);
  margin-top: 2px;
}

@container app (min-width: 600px) and (max-width: 1023px) {
  .unscheduled-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    border-top: 1px solid var(--border);
  }

  .unscheduled-item {
    border-top: 0;
    border-inline-end: 1px solid var(--border);
  }

  .unscheduled-item:nth-child(2n) {
    border-inline-end: 0;
  }

  .unscheduled-item:nth-child(n + 3) {
    border-top: 1px solid var(--border);
  }
}
</style>
