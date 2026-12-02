<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';
import type { DutyMember } from '@/domain/dutyScheduler';

const props = defineProps<{
  open: boolean;
  members: DutyMember[];
  selectedIds: ReadonlyArray<string>;
  shiftCounts: Record<string, number>;
}>();

const emit = defineEmits<{
  close: [];
  add: [name: string];
  toggle: [memberId: string];
  rename: [memberId: string, name: string];
  remove: [memberId: string];
}>();

const { t } = useI18n();
const panelRef = ref<HTMLElement | null>(null);
const newName = ref('');
const editingId = ref<string | null>(null);
const editingDraft = ref('');
const addInputRef = ref<HTMLInputElement | null>(null);
const renameInputRef = ref<HTMLInputElement | HTMLInputElement[] | null>(null);

useDialogFocus(() => props.open, panelRef);
useEscapeClose(() => props.open, 105, () => {
  if (editingId.value) {
    editingId.value = null;
    editingDraft.value = '';
    return;
  }
  emit('close');
});
useModalScrim(() => props.open, () => 105);

const selectedSet = computed(() => new Set(props.selectedIds));

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      await nextTick();
      addInputRef.value?.focus();
    } else {
      newName.value = '';
      editingId.value = null;
      editingDraft.value = '';
    }
  }
);

function handleAdd(): void {
  const normalized = newName.value.replace(/\s+/g, '');
  if (!normalized) return;
  emit('add', normalized);
  newName.value = '';
  addInputRef.value?.focus();
}

async function startRename(member: DutyMember): Promise<void> {
  editingId.value = member.id;
  editingDraft.value = member.name;
  await nextTick();
  const el = Array.isArray(renameInputRef.value) ? renameInputRef.value[0] : renameInputRef.value;
  el?.focus();
  el?.select();
}

function commitRename(): void {
  if (!editingId.value) return;
  const normalized = editingDraft.value.replace(/\s+/g, '');
  if (normalized) {
    emit('rename', editingId.value, normalized);
  }
  editingId.value = null;
  editingDraft.value = '';
}
</script>

<template>
  <Teleport to="body">
    <Transition name="manual-dlg" :duration="{ enter: 240, leave: 180 }">
      <div v-if="open" class="manual-dlg-root">
        <div class="manual-dlg-scrim" @click="emit('close')"></div>
        <div
          ref="panelRef"
          class="manual-dlg-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="t('mine.duty.manualDialogTitle')"
          tabindex="-1"
        >
          <header class="manual-dlg-header">
            <span class="manual-dlg-title">{{ t('mine.duty.manualDialogTitle') }}</span>
            <button
              type="button"
              class="pill-icon-btn"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line" aria-hidden="true"></i>
            </button>
          </header>

          <div class="manual-dlg-body">
            <div class="manual-dlg-add-row">
              <div class="manual-dlg-input-box">
                <input
                  ref="addInputRef"
                  v-model="newName"
                  type="text"
                  maxlength="24"
                  class="manual-dlg-input"
                  :placeholder="t('mine.duty.manualMemberPlaceholder')"
                  @keyup.enter="handleAdd"
                />
              </div>
              <button
                type="button"
                class="pill-btn solid manual-dlg-add-btn"
                :disabled="!newName.trim()"
                @click="handleAdd"
              >
                <i class="ri-add-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.manualMemberConfirm') }}</span>
              </button>
            </div>

            <div v-if="members.length === 0" class="manual-dlg-empty">
              {{ t('mine.duty.manualEmptyHint') }}
            </div>
            <div v-else class="manual-dlg-list">
              <div
                v-for="m in members"
                :key="m.id"
                class="manual-dlg-item"
                :class="{ active: selectedSet.has(m.id) }"
              >
                <template v-if="editingId === m.id">
                  <div class="manual-dlg-input-box manual-dlg-edit-box">
                    <input
                      ref="renameInputRef"
                      v-model="editingDraft"
                      type="text"
                      maxlength="24"
                      class="manual-dlg-input"
                      @keyup.enter="commitRename"
                      @blur="commitRename"
                    />
                  </div>
                  <button
                    type="button"
                    class="pill-btn solid manual-dlg-row-btn"
                    @mousedown.prevent="commitRename"
                  >
                    <i class="ri-check-line" aria-hidden="true"></i>
                    <span>{{ t('mine.duty.saveMemberName') }}</span>
                  </button>
                </template>
                <template v-else>
                  <button
                    type="button"
                    class="manual-dlg-pick-btn"
                    @click="emit('toggle', m.id)"
                  >
                    <i
                      class="manual-dlg-check-ico"
                      :class="
                        selectedSet.has(m.id)
                          ? 'ri-checkbox-circle-fill'
                          : 'ri-checkbox-blank-circle-line'
                      "
                      aria-hidden="true"
                    ></i>
                    <span class="manual-dlg-name">{{ m.name }}</span>
                    <span class="manual-dlg-count num">
                      {{ t('mine.duty.shiftCountUnit', { count: shiftCounts[m.id] || 0 }) }}
                    </span>
                  </button>
                  <div class="manual-dlg-actions">
                    <button
                      type="button"
                      class="pill-icon-btn manual-dlg-ico-btn"
                      :title="t('mine.duty.editMemberName')"
                      :aria-label="t('mine.duty.editMemberName')"
                      @click="startRename(m)"
                    >
                      <i class="ri-edit-line" aria-hidden="true"></i>
                    </button>
                    <button
                      type="button"
                      class="pill-icon-btn manual-dlg-ico-btn danger"
                      :title="t('app.delete')"
                      :aria-label="t('app.delete')"
                      @click="emit('remove', m.id)"
                    >
                      <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
                    </button>
                  </div>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.manual-dlg-root {
  position: fixed;
  inset: 0;
  z-index: 105;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(20px + var(--safe-top)) calc(20px + var(--safe-right)) calc(20px + var(--safe-bottom) + var(--ime-height)) calc(20px + var(--safe-left));
}

.manual-dlg-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.manual-dlg-panel {
  position: relative;
  z-index: 1;
  width: min(420px, 100%);
  max-height: min(560px, 84vh);
  display: flex;
  flex-direction: column;
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  overflow: hidden;
  contain: layout style;
  box-shadow: var(--surface-popover-shadow);
  transform: translate3d(0, 0, 0);
}

.manual-dlg-panel:focus {
  outline: none;
}

.manual-dlg-header {
  padding: 12px 14px 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.manual-dlg-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-1);
}

.manual-dlg-body {
  padding: 14px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  flex: 1;
  overflow-y: auto;
}

.manual-dlg-add-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.manual-dlg-input-box {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  display: flex;
  align-items: center;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease;
}

.manual-dlg-input-box:hover {
  border-color: var(--border-strong);
  background: var(--input-bg-hover);
}

.manual-dlg-input-box:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 2px var(--brand-soft);
  background: var(--input-bg-focus);
}

.manual-dlg-input {
  width: 100%;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 13px;
  color: var(--text-1);
}

.manual-dlg-input::placeholder {
  color: var(--text-3);
}

.manual-dlg-add-btn {
  height: 34px;
  padding: 0 12px;
  gap: 4px;
  flex-shrink: 0;
}

.manual-dlg-empty {
  padding: 20px 8px;
  text-align: center;
  font-size: 12.5px;
  color: var(--text-3);
}

.manual-dlg-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.manual-dlg-item {
  min-height: 40px;
  padding: 4px 6px 4px 10px;
  border-radius: 10px;
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.manual-dlg-item.active {
  border-color: var(--brand-border);
  background: var(--brand-softer);
}

.manual-dlg-pick-btn {
  flex: 1;
  min-width: 0;
  height: 30px;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: start;
  cursor: pointer;
  color: var(--text-1);
}

.manual-dlg-check-ico {
  font-size: 15px;
  color: var(--text-3);
  flex-shrink: 0;
}

.manual-dlg-item.active .manual-dlg-check-ico {
  color: var(--brand-ink);
}

.manual-dlg-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-dlg-count {
  font-size: 11.5px;
  color: var(--text-3);
  flex-shrink: 0;
}

.manual-dlg-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.manual-dlg-ico-btn {
  width: 28px;
  height: 28px;
  font-size: 14px;
}

.manual-dlg-ico-btn.danger:hover {
  color: var(--status-danger);
  background: var(--status-danger-soft);
}

.manual-dlg-edit-box {
  height: 30px;
}

.manual-dlg-row-btn {
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
  gap: 4px;
  flex-shrink: 0;
}

.manual-dlg-enter-active .manual-dlg-panel {
  will-change: transform, opacity;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.manual-dlg-leave-active {
  pointer-events: none;
}

.manual-dlg-leave-active .manual-dlg-panel {
  will-change: transform, opacity;
  transition: transform 0.16s cubic-bezier(0.4, 0, 1, 1), opacity 0.16s ease;
}

.manual-dlg-enter-from .manual-dlg-panel,
.manual-dlg-leave-to .manual-dlg-panel {
  transform: translate3d(0, 0, 0) scale(0.96);
  opacity: 0;
}
</style>
