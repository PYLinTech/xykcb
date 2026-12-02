<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { TermConfig } from '@/api/types';
import LocalTermEditorDialog from '@/components/local/LocalTermEditorDialog.vue';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useSwipeReveal } from '@/composables/useSwipeReveal';
import { useToast } from '@/composables/useToast';
import { createDefaultLocalTerm } from '@/domain/localTermPresets';
import { useAuthStore } from '@/stores/auth';
import { useScheduleStore } from '@/stores/schedule';

const DELETE_REVEAL_PX = 80;

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();
const scheduleStore = useScheduleStore();

const targetAccountId = computed(() => authStore.activeAccountId);
const termsState = computed(() => scheduleStore.getLocalTermsState(targetAccountId.value));
const allTerms = computed(() => termsState.value.terms);
const currentTermId = computed(() => termsState.value.currentTermId);

const searchQuery = ref('');
const editorOpen = ref(false);
const editorMode = ref<'create' | 'edit'>('create');
const editorInitialTerm = ref<TermConfig | null>(null);
const editorInitialSetAsCurrent = ref(false);

let suppressNextClick = false;
let suppressTimer: number | null = null;

function scheduleSuppressNextClick(): void {
  suppressNextClick = true;
  if (typeof window === 'undefined') return;
  if (suppressTimer !== null) {
    window.clearTimeout(suppressTimer);
  }
  suppressTimer = window.setTimeout(() => {
    suppressNextClick = false;
    suppressTimer = null;
  }, 400);
}

function consumeSuppressedClick(): boolean {
  if (!suppressNextClick) return false;
  suppressNextClick = false;
  if (suppressTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(suppressTimer);
    suppressTimer = null;
  }
  return true;
}

const {
  swipedId,
  touchDraggingId,
  touchOffsetX,
  onCardTouchStart,
  onCardTouchMove,
  onCardTouchEnd,
  onCardTouchCancel,
} = useSwipeReveal({
  revealPx: DELETE_REVEAL_PX,
  ignoreSelector: '.row-action-btn',
  onSettledChange: scheduleSuppressNextClick,
});

useEscapeClose(() => Boolean(swipedId.value), 98, () => {
  swipedId.value = '';
});

const filteredTerms = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return allTerms.value;
  return allTerms.value.filter((term) => {
    const hay = `${term.name || ''} ${term.termId} ${term.startDate || ''}`.toLowerCase();
    return hay.includes(q);
  });
});

function closeEditor(): void {
  editorOpen.value = false;
  editorInitialTerm.value = null;
  editorInitialSetAsCurrent.value = false;
}

watch(targetAccountId, () => {
  searchQuery.value = '';
  swipedId.value = '';
  closeEditor();
});

watch(searchQuery, () => {
  swipedId.value = '';
});

watch(
  () => allTerms.value.length <= 1,
  (onlyOne) => {
    if (onlyOne && swipedId.value) {
      swipedId.value = '';
    }
  }
);

function startCreateTerm(): void {
  if (consumeSuppressedClick()) return;
  swipedId.value = '';
  const existingIds = allTerms.value.map((term) => term.termId);
  const templateSource =
    allTerms.value.find((term) => term.termId === currentTermId.value) || allTerms.value[0];
  editorInitialTerm.value = createDefaultLocalTerm(
    existingIds,
    'standard10',
    new Date(),
    templateSource
      ? {
          timeSlots: templateSource.timeSlots,
          mergeableSections: templateSource.mergeableSections,
        }
      : undefined
  );
  editorMode.value = 'create';
  editorInitialSetAsCurrent.value = true;
  editorOpen.value = true;
}

function startEditTerm(term: TermConfig): void {
  if (consumeSuppressedClick()) return;
  swipedId.value = '';
  editorInitialTerm.value = {
    ...term,
    timeSlots: term.timeSlots.map((slot) => ({ ...slot })),
    mergeableSections: [...(term.mergeableSections || [])],
  };
  editorMode.value = 'edit';
  editorInitialSetAsCurrent.value = term.termId === currentTermId.value;
  editorOpen.value = true;
}

function handleSaveTerm(payload: { term: TermConfig; setAsCurrent: boolean }): void {
  const ok = scheduleStore.upsertLocalTerm(payload.term, {
    setAsCurrent: payload.setAsCurrent,
    accountId: targetAccountId.value,
  });
  if (ok) {
    toast.success(t('schedule.localTerms.termSaved'));
    closeEditor();
  }
}

function handleSetCurrent(termId: string): void {
  if (consumeSuppressedClick()) return;
  swipedId.value = '';
  if (scheduleStore.setCurrentLocalTerm(termId, targetAccountId.value)) {
    toast.success(t('schedule.localTerms.termSwitched'));
  }
}

function handleRowClick(termId: string): void {
  if (consumeSuppressedClick()) return;
  if (swipedId.value === termId) {
    swipedId.value = '';
  }
}

function toggleDeleteReveal(termId: string): void {
  if (allTerms.value.length <= 1) {
    toast.error(t('schedule.localTerms.keepOneTerm'));
    return;
  }
  suppressNextClick = false;
  swipedId.value = swipedId.value === termId ? '' : termId;
}

function confirmDeleteTerm(termId: string): void {
  suppressNextClick = false;
  swipedId.value = '';
  if (allTerms.value.length <= 1) {
    toast.error(t('schedule.localTerms.keepOneTerm'));
    return;
  }
  if (scheduleStore.deleteLocalTerm(termId, targetAccountId.value)) {
    toast.success(t('schedule.localTerms.termDeleted'));
  }
}

function handleTermTouchStart(termId: string, e: TouchEvent): void {
  if (allTerms.value.length <= 1) return;
  onCardTouchStart(termId, e);
}

function handleTermTouchMove(termId: string, e: TouchEvent): void {
  if (allTerms.value.length <= 1) return;
  onCardTouchMove(termId, e);
}

function handleTermTouchEnd(termId: string): void {
  if (allTerms.value.length <= 1) return;
  onCardTouchEnd(termId);
}

function handleTermTouchCancel(termId: string): void {
  if (allTerms.value.length <= 1) return;
  onCardTouchCancel(termId);
}

function onDocumentPointerDown(e: PointerEvent): void {
  if (!swipedId.value) return;
  const target = e.target as HTMLElement | null;
  if (!target) return;
  if (
    target.closest('.term-confirm-delete') ||
    target.closest('.row-action-btn.danger') ||
    target.closest('.custom-scrollbar-layer')
  ) {
    return;
  }
  if (
    e.pointerType === 'touch' &&
    target.closest<HTMLElement>('.term-row-wrap')?.dataset.termId === swipedId.value
  ) {
    return;
  }
  swipedId.value = '';
  if (target.closest('.term-row-card') || target.closest('.add-term-btn')) {
    scheduleSuppressNextClick();
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  if (suppressTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(suppressTimer);
    suppressTimer = null;
  }
});
</script>

<template>
  <div class="local-terms-manager">
    <div class="terms-list-wrap">
      <div v-if="allTerms.length >= 3" class="term-search-box">
        <i class="ri-search-line term-search-ico" aria-hidden="true"></i>
        <input
          v-model="searchQuery"
          type="text"
          class="term-search-input"
          :placeholder="t('schedule.localTerms.searchPlaceholder')"
        />
        <button
          v-if="searchQuery"
          type="button"
          class="term-search-clear"
          :aria-label="t('app.clear')"
          @click="searchQuery = ''"
        >
          <i class="ri-close-circle-fill"></i>
        </button>
      </div>

      <div v-if="filteredTerms.length === 0" class="term-empty-hint">
        {{ t('schedule.localTerms.noMatchedTerm') }}
      </div>

      <TransitionGroup v-else tag="div" name="term-list" class="terms-list" role="list">
        <div
          v-for="term in filteredTerms"
          :key="term.termId"
          role="listitem"
          class="term-row-wrap"
          :data-term-id="term.termId"
          :class="{
            'is-swiped': swipedId === term.termId,
            'is-dragging': touchDraggingId === term.termId,
          }"
        >
          <button
            type="button"
            class="term-confirm-delete"
            :style="
              touchDraggingId === term.termId
                ? {
                    transform: `translateX(${DELETE_REVEAL_PX + touchOffsetX}px)`,
                    opacity: Math.min(1, Math.abs(touchOffsetX) / DELETE_REVEAL_PX),
                    visibility: Math.abs(touchOffsetX) > 2 ? 'visible' : 'hidden',
                    transition: 'none',
                  }
                : undefined
            "
            :aria-label="`${t('app.delete')} ${term.name || term.termId}`"
            @click="confirmDeleteTerm(term.termId)"
          >
            <i class="ri-delete-bin-fill" aria-hidden="true"></i>
            <span class="term-confirm-label">{{ t('app.delete') }}</span>
          </button>

          <div
            class="term-row-card"
            :class="{ 'is-current': term.termId === currentTermId }"
            :style="
              touchDraggingId === term.termId
                ? { transform: `translateX(${touchOffsetX}px)`, transition: 'none' }
                : undefined
            "
            @click="handleRowClick(term.termId)"
            @touchstart.passive="handleTermTouchStart(term.termId, $event)"
            @touchmove.passive="handleTermTouchMove(term.termId, $event)"
            @touchend="handleTermTouchEnd(term.termId)"
            @touchcancel="handleTermTouchCancel(term.termId)"
          >
            <div class="term-row-main">
              <div class="term-row-title-line">
                <span class="term-row-name">{{ term.name || term.termId }}</span>
                <span v-if="term.termId === currentTermId" class="term-current-badge">
                  {{ t('schedule.localTerms.currentBadge') }}
                </span>
              </div>
              <div class="term-row-meta num">
                {{
                  t('schedule.localTerms.termMetaSummary', {
                    date: term.startDate || '-',
                    weeks: term.totalWeeks,
                    slots: term.timeSlots.length,
                  })
                }}
              </div>
            </div>

            <div class="term-row-actions">
              <button
                v-if="term.termId !== currentTermId"
                type="button"
                class="row-action-btn"
                :title="t('schedule.localTerms.setAsCurrent')"
                @click.stop="handleSetCurrent(term.termId)"
              >
                <i class="ri-arrow-left-right-line" aria-hidden="true"></i>
              </button>
              <button
                type="button"
                class="row-action-btn"
                :title="t('app.edit')"
                @click.stop="startEditTerm(term)"
              >
                <i class="ri-edit-line" aria-hidden="true"></i>
              </button>
              <button
                type="button"
                class="row-action-btn danger"
                :disabled="allTerms.length <= 1"
                :aria-expanded="swipedId === term.termId"
                :title="
                  allTerms.length <= 1
                    ? t('schedule.localTerms.keepOneTerm')
                    : t('app.delete')
                "
                @click.stop="toggleDeleteReveal(term.termId)"
              >
                <i class="ri-delete-bin-line" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </div>
      </TransitionGroup>

      <button type="button" class="add-term-btn" @click="startCreateTerm">
        <i class="ri-add-line" aria-hidden="true"></i>
        <span>{{ t('schedule.localTerms.addTerm') }}</span>
      </button>
    </div>

    <LocalTermEditorDialog
      :open="editorOpen"
      :mode="editorMode"
      :initial-term="editorInitialTerm"
      :show-set-as-current="
        editorMode === 'edit' &&
        allTerms.length > 1 &&
        editorInitialTerm?.termId !== currentTermId
      "
      :initial-set-as-current="editorInitialSetAsCurrent"
      @close="closeEditor"
      @save="handleSaveTerm"
    />
  </div>
</template>

<style scoped>
.local-terms-manager {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.terms-list-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.term-search-box {
  height: 36px;
  padding: 0 10px;
  border-radius: 10px;
  background: var(--input-bg);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 7px;
}

.term-search-box:focus-within {
  border-color: var(--brand);
}

.term-search-ico {
  font-size: 14px;
  color: var(--text-3);
}

.term-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--text-1);
  font-size: 12.5px;
  outline: none;
}

.term-search-clear {
  color: var(--text-3);
  display: grid;
  place-items: center;
  font-size: 14px;
}

.term-empty-hint {
  padding: 18px 12px;
  text-align: center;
  font-size: 12.5px;
  color: var(--text-3);
}

.terms-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.term-list-enter-active,
.term-list-leave-active {
  transition:
    opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.term-list-enter-from,
.term-list-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}

.term-row-wrap {
  --delete-reveal: 80px;
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  background: transparent;
}

.term-confirm-delete {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 72px;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  background: var(--status-danger);
  color: #ffffff;
  font-size: 16px;
  border-radius: 12px;
  transform: translateX(80px);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition:
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.18s ease,
    visibility 0.18s ease,
    filter 0.14s ease;
}

.term-confirm-delete:hover {
  filter: brightness(0.94);
}

.term-row-wrap.is-swiped .term-confirm-delete:active {
  transform: translateX(0) scale(0.96);
}

.term-confirm-label {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.term-row-wrap.is-swiped .term-confirm-delete {
  transform: translateX(0);
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.term-row-card {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--surface-main);
  border: 1px solid var(--border);
  transition:
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    background-color 0.18s ease,
    border-color 0.18s ease;
  will-change: transform;
  touch-action: pan-y;
}

.term-row-card.is-current {
  border-color: var(--brand-border);
  background: color-mix(in srgb, var(--brand) 10%, var(--surface-main));
}

.term-row-wrap.is-swiped .term-row-card {
  transform: translateX(calc(-1 * var(--delete-reveal)));
}

.term-row-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.term-row-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.term-row-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.term-current-badge {
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  font-size: 11px;
  font-weight: 600;
}

.term-row-meta {
  font-size: 11.5px;
  color: var(--text-3);
}

.term-row-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.row-action-btn {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  color: var(--text-2);
  font-size: 15px;
  transition: background-color 0.16s ease, color 0.16s ease;
}

.row-action-btn:hover:not(:disabled) {
  background: var(--brand-soft);
  color: var(--brand-ink);
}

.row-action-btn.danger:hover:not(:disabled),
.term-row-wrap.is-swiped .row-action-btn.danger {
  background: var(--status-danger-soft);
  color: var(--status-danger);
}

.row-action-btn:disabled {
  opacity: 0.32;
  cursor: not-allowed;
}

.add-term-btn {
  height: 38px;
  border-radius: 12px;
  border: 1px dashed var(--border-strong);
  background: transparent;
  color: var(--brand-ink);
  font-size: 13.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.add-term-btn:hover {
  background: var(--brand-soft);
  border-color: var(--brand-border);
}
</style>
