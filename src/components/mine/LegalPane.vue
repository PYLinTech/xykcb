<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue';
import { toBcp47Locale } from '@/i18n';
import {
  getCachedLegalDocs,
  loadLegalDocs,
  type LegalDocKey,
  type LegalDocSet,
} from '@/legal';
import { clearFontCache } from '@/platform/fontLoader';
import { isMiniProgramEnv } from '@/platform/miniappBridge';
import { useSettingsStore } from '@/stores/settings';
import { getAppBridge } from '@/utils/appBridge';

const props = defineProps<{
  docKey: LegalDocKey;
}>();

const { t } = useI18n();
const settingsStore = useSettingsStore();

const docsRef = ref<LegalDocSet | null>(getCachedLegalDocs(settingsStore.language));
let loadSeq = 0;

watch(
  () => settingsStore.language,
  async (lang) => {
    const seq = ++loadSeq;
    const cached = getCachedLegalDocs(lang);
    if (cached) {
      docsRef.value = cached;
      return;
    }
    try {
      const loaded = await loadLegalDocs(lang);
      if (seq !== loadSeq) return;
      docsRef.value = loaded;
    } catch {
      if (seq !== loadSeq) return;
      const fallback = await loadLegalDocs('zh-cn').catch(() => null);
      if (seq === loadSeq && fallback) {
        docsRef.value = fallback;
      }
    }
  },
  { immediate: true }
);

const activeDoc = computed(() => docsRef.value?.[props.docKey] ?? null);
const articleLang = computed(() => toBcp47Locale(settingsStore.language));
const isNonZhCn = computed(() => settingsStore.language !== 'zh-cn');

const revokeConfirmOpen = ref(false);
const revoking = ref(false);

async function handleConfirmRevoke(): Promise<void> {
  if (revoking.value) return;
  revoking.value = true;
  revokeConfirmOpen.value = false;

  await clearFontCache().catch(() => undefined);
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys().catch(() => [] as string[]);
    await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
  }
  try {
    window.localStorage.clear();
  } catch {
    // ignore storage errors
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // ignore storage errors
  }

  if (getAppBridge() || isMiniProgramEnv()) {
    window.location.replace('/onboarding');
  } else {
    window.location.href = 'https://www.pylin.cn/xykcb/';
  }
}
</script>

<template>
  <div class="legal-pane">
    <div v-if="isNonZhCn" class="legal-notice" role="status">
      <i class="ri-information-line" aria-hidden="true"></i>
      <span>{{ t('mine.legal.translationNotice') }}</span>
    </div>

    <article v-if="activeDoc" class="legal-article" :lang="articleLang">
      <header class="legal-header">
        <div class="legal-title-row">
          <h2 class="legal-title">{{ activeDoc.title }}</h2>
          <button
            type="button"
            class="pill-btn danger legal-revoke-btn"
            :disabled="revoking"
            @click="revokeConfirmOpen = true"
          >
            <i class="ri-close-circle-line" aria-hidden="true"></i>
            <span>{{ t('mine.legal.revokeAction') }}</span>
          </button>
        </div>
        <div class="legal-meta-grid">
          <div class="legal-meta-cell">
            <span class="legal-meta-k">{{ t('mine.legal.updatedAt') }}</span>
            <span class="legal-meta-v num">{{ activeDoc.updatedAt }}</span>
          </div>
          <div class="legal-meta-cell">
            <span class="legal-meta-k">{{ t('mine.legal.effectiveAt') }}</span>
            <span class="legal-meta-v num">{{ activeDoc.effectiveAt }}</span>
          </div>
          <div class="legal-meta-cell legal-meta-cell-full">
            <span class="legal-meta-k">{{ t('mine.legal.entity') }}</span>
            <span class="legal-meta-v">{{ activeDoc.entity }}</span>
          </div>
        </div>
        <p class="legal-summary">{{ activeDoc.summary }}</p>
      </header>

      <div class="legal-sections">
        <section
          v-for="section in activeDoc.sections"
          :key="section.heading"
          class="legal-section"
        >
          <h3 class="legal-section-heading">{{ section.heading }}</h3>
          <p
            v-for="(para, idx) in section.paragraphs || []"
            :key="`p-${idx}`"
            class="legal-paragraph"
          >
            {{ para }}
          </p>
          <ul v-if="section.bullets && section.bullets.length > 0" class="legal-bullets">
            <li v-for="(item, idx) in section.bullets" :key="`b-${idx}`" class="legal-bullet">
              <strong v-if="item.lead" class="legal-bullet-lead">{{ item.lead }}</strong>
              <span v-if="item.text">{{ item.text }}</span>
              <ul v-if="item.items && item.items.length > 0" class="legal-subitems">
                <li
                  v-for="(sub, subIdx) in item.items"
                  :key="`s-${subIdx}`"
                  class="legal-subitem"
                >
                  {{ sub }}
                </li>
              </ul>
              <p v-if="item.note" class="legal-bullet-note">{{ item.note }}</p>
            </li>
          </ul>
        </section>
      </div>

      <footer class="legal-footer">{{ activeDoc.footer }}</footer>
    </article>

    <ConfirmDialog
      :open="revokeConfirmOpen"
      :title="t('mine.legal.revokeConfirmTitle')"
      :message="t('mine.legal.revokeConfirmMessage')"
      :confirm-text="t('mine.legal.revokeConfirmAction')"
      :cancel-text="t('app.cancel')"
      danger
      @confirm="handleConfirmRevoke"
      @cancel="revokeConfirmOpen = false"
    />
  </div>
</template>

<style scoped>
.legal-pane {
  display: flex;
  flex-direction: column;
  padding-bottom: 28px;
}

.legal-notice {
  padding: 10px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--brand-softer);
  color: var(--text-1);
  font-size: 12.5px;
  line-height: 1.5;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  text-align: start;
}

.legal-notice i {
  font-size: 15px;
  line-height: 1.4;
  color: var(--brand);
  flex-shrink: 0;
}

.legal-article {
  display: flex;
  flex-direction: column;
}

.legal-header {
  border-bottom: 1px solid var(--border);
}

.legal-title-row {
  padding: 18px 20px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.legal-title {
  margin: 0;
  padding: 0;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--text-1);
  text-align: start;
}

.legal-revoke-btn {
  flex-shrink: 0;
}

.legal-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.legal-meta-cell {
  padding: 10px 20px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: start;
  border-inline-end: 1px solid var(--border);
  min-width: 0;
}

.legal-meta-cell:nth-child(2),
.legal-meta-cell-full {
  border-inline-end: none;
}

.legal-meta-cell-full {
  grid-column: 1 / -1;
  border-top: 1px solid var(--border);
}

.legal-meta-k {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-3);
}

.legal-meta-v {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  overflow-wrap: anywhere;
}

.legal-summary {
  margin: 0;
  padding: 16px 20px;
  font-size: 13.5px;
  line-height: 1.72;
  color: var(--text-2);
  text-align: start;
}

.legal-sections {
  display: flex;
  flex-direction: column;
}

.legal-section {
  padding: 18px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
  text-align: start;
}

.legal-section-heading {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text-1);
}

.legal-paragraph {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.72;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.legal-bullets {
  margin: 2px 0 0;
  padding-inline-start: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.legal-bullet {
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.legal-bullet-lead {
  font-weight: 600;
  color: var(--text-1);
}

.legal-subitems {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.legal-subitem {
  font-size: 13px;
  line-height: 1.68;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.legal-bullet-note {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.68;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.legal-footer {
  padding: 16px 20px 4px;
  font-size: 12px;
  color: var(--text-3);
  text-align: start;
}
</style>
