<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useBackClose, useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';
import { toBcp47Locale } from '@/i18n';
import {
  getCachedLegalDocs,
  loadLegalDocs,
  type LegalDocKey,
  type LegalDocSet,
} from '@/legal';
import { useSettingsStore } from '@/stores/settings';

const props = defineProps<{
  open: boolean;
  docKey: LegalDocKey;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { t } = useI18n();
const settingsStore = useSettingsStore();
const panelRef = ref<HTMLElement | null>(null);
const docsRef = ref<LegalDocSet | null>(getCachedLegalDocs(settingsStore.language));
let loadSeq = 0;

watch(
  () => [props.open, settingsStore.language] as const,
  async ([isOpen, lang]) => {
    if (!isOpen) return;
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
const dialogTitle = computed(() =>
  activeDoc.value?.title ||
  (props.docKey === 'privacy' ? t('mine.tabs.privacy') : t('mine.tabs.agreement'))
);

useDialogFocus(() => props.open, panelRef);
useEscapeClose(() => props.open, 105, () => emit('close'));
useBackClose(() => props.open, 105, () => emit('close'));
useModalScrim(() => props.open, () => 105);
</script>

<template>
  <Teleport to="body">
    <Transition name="custom-modal" :duration="{ enter: 220, leave: 180 }">
      <div v-if="open" class="legal-dialog-root">
        <div class="legal-dialog-scrim" @click="emit('close')"></div>
        <div
          ref="panelRef"
          class="legal-dialog-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="dialogTitle"
          tabindex="-1"
        >
          <header class="legal-dialog-header">
            <span class="legal-dialog-title">{{ dialogTitle }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <div class="legal-dialog-body">
            <div v-if="isNonZhCn" class="legal-dialog-notice" role="status">
              <i class="ri-information-line" aria-hidden="true"></i>
              <span>{{ t('mine.legal.translationNotice') }}</span>
            </div>

            <article v-if="activeDoc" class="legal-dialog-article" :lang="articleLang">
              <header class="legal-dialog-meta-wrap">
                <div class="legal-dialog-meta-grid">
                  <div class="legal-dialog-meta-cell">
                    <span class="legal-dialog-meta-k">{{ t('mine.legal.updatedAt') }}</span>
                    <span class="legal-dialog-meta-v num">{{ activeDoc.updatedAt }}</span>
                  </div>
                  <div class="legal-dialog-meta-cell">
                    <span class="legal-dialog-meta-k">{{ t('mine.legal.effectiveAt') }}</span>
                    <span class="legal-dialog-meta-v num">{{ activeDoc.effectiveAt }}</span>
                  </div>
                  <div class="legal-dialog-meta-cell legal-dialog-meta-full">
                    <span class="legal-dialog-meta-k">{{ t('mine.legal.entity') }}</span>
                    <span class="legal-dialog-meta-v">{{ activeDoc.entity }}</span>
                  </div>
                </div>
                <p class="legal-dialog-summary">{{ activeDoc.summary }}</p>
              </header>

              <div class="legal-dialog-sections">
                <section
                  v-for="section in activeDoc.sections"
                  :key="section.heading"
                  class="legal-dialog-section"
                >
                  <h3 class="legal-dialog-heading">{{ section.heading }}</h3>
                  <p
                    v-for="(para, idx) in section.paragraphs || []"
                    :key="`p-${idx}`"
                    class="legal-dialog-paragraph"
                  >
                    {{ para }}
                  </p>
                  <ul v-if="section.bullets && section.bullets.length > 0" class="legal-dialog-bullets">
                    <li
                      v-for="(item, idx) in section.bullets"
                      :key="`b-${idx}`"
                      class="legal-dialog-bullet"
                    >
                      <strong v-if="item.lead" class="legal-dialog-bullet-lead">{{ item.lead }}</strong>
                      <span v-if="item.text">{{ item.text }}</span>
                      <ul
                        v-if="item.items && item.items.length > 0"
                        class="legal-dialog-subitems"
                      >
                        <li
                          v-for="(sub, subIdx) in item.items"
                          :key="`s-${subIdx}`"
                          class="legal-dialog-subitem"
                        >
                          {{ sub }}
                        </li>
                      </ul>
                      <p v-if="item.note" class="legal-dialog-bullet-note">{{ item.note }}</p>
                    </li>
                  </ul>
                </section>
              </div>

              <footer class="legal-dialog-footer">{{ activeDoc.footer }}</footer>
            </article>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.legal-dialog-root {
  position: fixed;
  inset: 0;
  z-index: 105;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.legal-dialog-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.legal-dialog-panel {
  position: relative;
  z-index: 1;
  width: min(640px, calc(100vw - 28px));
  max-height: 86dvh;
  display: flex;
  flex-direction: column;
  background: var(--surface-popover);
  backdrop-filter: blur(18px) saturate(165%);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  border: 1px solid var(--border-strong);
  border-radius: 18px;
  overflow: hidden;
  contain: layout style;
  box-shadow: var(--surface-popover-shadow);
}

.legal-dialog-panel:focus {
  outline: none;
}

.legal-dialog-header {
  flex-shrink: 0;
  padding: 14px 16px 14px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.legal-dialog-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--text-1);
  text-align: start;
}

.legal-dialog-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.legal-dialog-notice {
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

.legal-dialog-notice i {
  font-size: 15px;
  line-height: 1.4;
  color: var(--brand);
  flex-shrink: 0;
}

.legal-dialog-article {
  display: flex;
  flex-direction: column;
  padding-bottom: 20px;
}

.legal-dialog-meta-wrap {
  border-bottom: 1px solid var(--border);
}

.legal-dialog-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-bottom: 1px solid var(--border);
}

.legal-dialog-meta-cell {
  padding: 10px 20px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: start;
  border-inline-end: 1px solid var(--border);
  min-width: 0;
}

.legal-dialog-meta-cell:nth-child(2),
.legal-dialog-meta-full {
  border-inline-end: none;
}

.legal-dialog-meta-full {
  grid-column: 1 / -1;
  border-top: 1px solid var(--border);
}

.legal-dialog-meta-k {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-3);
}

.legal-dialog-meta-v {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  overflow-wrap: anywhere;
}

.legal-dialog-summary {
  margin: 0;
  padding: 14px 20px;
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-2);
  text-align: start;
}

.legal-dialog-sections {
  display: flex;
  flex-direction: column;
}

.legal-dialog-section {
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: start;
}

.legal-dialog-heading {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text-1);
}

.legal-dialog-paragraph {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.legal-dialog-bullets {
  margin: 2px 0 0;
  padding-inline-start: 18px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.legal-dialog-bullet {
  font-size: 13.5px;
  line-height: 1.68;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.legal-dialog-bullet-lead {
  font-weight: 600;
  color: var(--text-1);
}

.legal-dialog-subitems {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.legal-dialog-subitem,
.legal-dialog-bullet-note {
  margin: 0;
  font-size: 13px;
  line-height: 1.66;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.legal-dialog-bullet-note {
  margin-top: 6px;
}

.legal-dialog-footer {
  padding: 14px 20px 2px;
  font-size: 12px;
  color: var(--text-3);
  text-align: start;
}

.custom-modal-enter-active,
.custom-modal-leave-active {
  transition: opacity 0.2s ease;
}

.custom-modal-enter-from,
.custom-modal-leave-to {
  opacity: 0;
}

.custom-modal-enter-active .legal-dialog-panel {
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.custom-modal-leave-active .legal-dialog-panel {
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.custom-modal-enter-from .legal-dialog-panel,
.custom-modal-leave-to .legal-dialog-panel {
  opacity: 0;
  transform: scale(0.96) translateY(8px);
}
</style>
