<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { AppLocale } from '@/i18n';
import { useSettingsStore } from '@/stores/settings';

const { t } = useI18n();
const settingsStore = useSettingsStore();

const options: Array<{ key: AppLocale; labelKey: string }> = [
  { key: 'zh-cn', labelKey: 'mine.language.zhCn' },
  { key: 'en', labelKey: 'mine.language.en' },
  { key: 'fr', labelKey: 'mine.language.fr' },
  { key: 'ru', labelKey: 'mine.language.ru' },
  { key: 'es', labelKey: 'mine.language.es' },
  { key: 'ar', labelKey: 'mine.language.ar' },
];
</script>

<template>
  <div class="lang-option-list" role="radiogroup" :aria-label="t('mine.tabs.language')">
    <button
      v-for="opt in options"
      :key="opt.key"
      type="button"
      class="lang-option-row"
      :class="{ active: settingsStore.language === opt.key }"
      role="radio"
      :aria-checked="settingsStore.language === opt.key"
      @click="settingsStore.setLanguage(opt.key)"
    >
      <span class="lang-option-label">{{ t(opt.labelKey) }}</span>
      <i class="ri-check-line lang-option-check"></i>
    </button>
  </div>
</template>

<style scoped>
.lang-option-list {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.lang-option-row {
  width: 100%;
  height: 54px;
  padding: 0 26px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14.5px;
  color: var(--text-1);
  transition: background-color 0.14s ease;
}

.lang-option-row:hover {
  background: var(--surface-hover);
}

.lang-option-row.active .lang-option-label {
  color: var(--brand-ink);
  font-weight: 600;
}

.lang-option-check {
  font-size: 18px;
  color: var(--brand-ink);
  opacity: 0;
  transition: opacity 0.14s ease;
}

.lang-option-row.active .lang-option-check {
  opacity: 1;
}

@container app (max-width: 599px) {
  .lang-option-row {
    padding: 0 18px;
  }
}
</style>
