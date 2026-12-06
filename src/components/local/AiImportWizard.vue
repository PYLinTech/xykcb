<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBackClose } from '@/composables/useEscapeClose';
import { useToast } from '@/composables/useToast';
import {
  buildAiImportPrompt,
  parseAiImportJson,
  type NormalizedAiImportAccount,
} from '@/domain/aiImportCodec';
import { hostBridge } from '@/platform/host';
import { copyText } from '@/utils/clipboard';

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
  }>(),
  {
    disabled: false,
  }
);

const emit = defineEmits<{
  complete: [payload: NormalizedAiImportAccount];
  cancel: [];
}>();

const { t, locale } = useI18n();
const toast = useToast();

const step = ref<1 | 2 | 3>(1);
const stepDirection = ref<'next' | 'prev'>('next');
const stepTransitionName = computed(() =>
  stepDirection.value === 'next' ? 'tab-switch-next' : 'tab-switch-prev'
);

const promptText = computed(() => buildAiImportPrompt(locale.value));
const promptCopied = ref(false);
const feedbackCopied = ref(false);
let promptCopyTimer: number | null = null;
let feedbackCopyTimer: number | null = null;

const rawJson = ref('');
const selectedFileName = ref('');
const selectedFileSize = ref(0);
const pickingFile = ref(false);
const isDragOver = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);
const validationErrors = ref<string[]>([]);
const aiFeedbackPrompt = ref('');

const steps = computed(() => [
  { num: 1 as const, label: t('login.aiStepLogin') },
  { num: 2 as const, label: t('login.aiStepPrompt') },
  { num: 3 as const, label: t('login.aiStepImport') },
]);

const selectedFileSizeLabel = computed(() => {
  if (!selectedFileName.value) return '';
  const bytes = selectedFileSize.value;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
});

onBeforeUnmount(() => {
  if (promptCopyTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(promptCopyTimer);
    promptCopyTimer = null;
  }
  if (feedbackCopyTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(feedbackCopyTimer);
    feedbackCopyTimer = null;
  }
});

function jumpToStep(target: 1 | 2 | 3): void {
  if (props.disabled || pickingFile.value) return;
  if (target < step.value) {
    stepDirection.value = 'prev';
    step.value = target;
  }
}

function handleNext(): void {
  if (props.disabled || pickingFile.value) return;
  if (step.value === 1) {
    stepDirection.value = 'next';
    step.value = 2;
  } else if (step.value === 2) {
    stepDirection.value = 'next';
    step.value = 3;
  }
}

function handlePrev(): void {
  if (props.disabled || pickingFile.value) return;
  if (step.value === 3) {
    stepDirection.value = 'prev';
    step.value = 2;
  } else if (step.value === 2) {
    stepDirection.value = 'prev';
    step.value = 1;
  }
}

useBackClose(() => !props.disabled && !pickingFile.value && step.value > 1, 40, handlePrev);

async function handleCopyPrompt(): Promise<void> {
  if (props.disabled) return;
  const ok = await copyText(promptText.value);
  if (!ok) {
    toast.error(t('login.aiCopyFailed'));
    return;
  }
  promptCopied.value = true;
  toast.success(t('login.aiPromptCopied'));
  if (typeof window !== 'undefined') {
    if (promptCopyTimer !== null) window.clearTimeout(promptCopyTimer);
    promptCopyTimer = window.setTimeout(() => {
      promptCopied.value = false;
      promptCopyTimer = null;
    }, 2000);
  }
}

async function handleCopyFeedback(): Promise<void> {
  if (props.disabled || !aiFeedbackPrompt.value) return;
  const ok = await copyText(aiFeedbackPrompt.value);
  if (!ok) {
    toast.error(t('login.aiCopyFailed'));
    return;
  }
  feedbackCopied.value = true;
  toast.success(t('login.aiErrorFeedbackCopied'));
  if (typeof window !== 'undefined') {
    if (feedbackCopyTimer !== null) window.clearTimeout(feedbackCopyTimer);
    feedbackCopyTimer = window.setTimeout(() => {
      feedbackCopied.value = false;
      feedbackCopyTimer = null;
    }, 2000);
  }
}

async function triggerFilePick(): Promise<void> {
  if (props.disabled || pickingFile.value) return;
  if (!hostBridge.capabilities.nativePickFile) {
    fileInputRef.value?.click();
    return;
  }
  pickingFile.value = true;
  try {
    const res = await hostBridge.pickFile({
      maxBytes: MAX_IMPORT_FILE_BYTES,
      extensions: ['json'],
    });
    if (res.status === 'ok') {
      await loadSelectedFile(res.file);
    } else if (res.status === 'unsupported') {
      fileInputRef.value?.click();
    } else if (res.status === 'error') {
      toast.error(t('login.aiFileReadError'));
    }
  } catch {
    toast.error(t('login.aiFileReadError'));
  } finally {
    pickingFile.value = false;
  }
}

function resetSelectedFile(): void {
  if (props.disabled || pickingFile.value) return;
  selectedFileName.value = '';
  selectedFileSize.value = 0;
  rawJson.value = '';
  validationErrors.value = [];
  aiFeedbackPrompt.value = '';
  feedbackCopied.value = false;
  if (feedbackCopyTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(feedbackCopyTimer);
    feedbackCopyTimer = null;
  }
  isDragOver.value = false;
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

async function loadSelectedFile(file: File): Promise<void> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    toast.error(t('login.aiFileReadError'));
    return;
  }
  try {
    const content = await file.text();
    rawJson.value = content;
    selectedFileName.value = file.name;
    selectedFileSize.value = file.size;
    validationErrors.value = [];
    aiFeedbackPrompt.value = '';
  } catch {
    toast.error(t('login.aiFileReadError'));
  }
}

async function handleFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement | null;
  const file = input?.files?.[0];
  if (!file) return;
  await loadSelectedFile(file);
  if (input) input.value = '';
}

function handleDragOver(event: DragEvent): void {
  if (props.disabled || pickingFile.value) return;
  event.preventDefault();
  isDragOver.value = true;
}

function handleDragLeave(event: DragEvent): void {
  if (
    typeof Node !== 'undefined' &&
    event.currentTarget instanceof Node &&
    event.relatedTarget instanceof Node &&
    event.currentTarget.contains(event.relatedTarget)
  ) {
    return;
  }
  isDragOver.value = false;
}

async function handleDrop(event: DragEvent): Promise<void> {
  if (props.disabled || pickingFile.value) return;
  event.preventDefault();
  isDragOver.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  await loadSelectedFile(file);
}

function handleSubmit(): void {
  if (props.disabled || pickingFile.value) return;
  if (step.value < 3) {
    handleNext();
    return;
  }
  if (!selectedFileName.value) {
    toast.error(t('login.aiFileRequired'));
    return;
  }
  const result = parseAiImportJson(rawJson.value, locale.value);
  if (!result.ok) {
    validationErrors.value = result.errors;
    aiFeedbackPrompt.value = result.aiFeedbackPrompt;
    return;
  }
  validationErrors.value = [];
  aiFeedbackPrompt.value = '';
  emit('complete', result.data);
}
</script>

<template>
  <form class="local-wizard" @submit.prevent="handleSubmit">
    <div class="wizard-stepper" role="tablist" :aria-label="t('login.aiImportTitle')">
      <button
        v-for="item in steps"
        :key="item.num"
        type="button"
        role="tab"
        :aria-selected="step === item.num"
        class="wizard-step-pill"
        :class="{
          active: step === item.num,
          done: step > item.num,
        }"
        :disabled="disabled || pickingFile || item.num > step"
        @click="jumpToStep(item.num)"
      >
        <span class="step-badge num">
          <i v-if="step > item.num" class="ri-check-line" aria-hidden="true"></i>
          <template v-else>{{ item.num }}</template>
        </span>
        <span class="step-label">{{ item.label }}</span>
      </button>
    </div>

    <Transition :name="stepTransitionName" mode="out-in">
      <!-- Step 1: Log in to academic system -->
      <div v-if="step === 1" key="ai-step-1" class="ai-step-panel">
        <div class="ai-info-card">
          <div class="ai-info-head">
            <span class="ai-info-ico" aria-hidden="true">
              <i class="ri-computer-line"></i>
            </span>
            <div class="ai-info-title">{{ t('login.aiStep1Title') }}</div>
          </div>
          <p class="ai-info-desc">{{ t('login.aiStep1Desc') }}</p>
        </div>
      </div>

      <!-- Step 2: Copy ultra-minimal prompt -->
      <div v-else-if="step === 2" key="ai-step-2" class="ai-step-panel">
        <div class="ai-info-card">
          <div class="ai-info-head">
            <span class="ai-info-ico" aria-hidden="true">
              <i class="ri-sparkling-line"></i>
            </span>
            <div class="ai-info-title">{{ t('login.aiStep2Title') }}</div>
          </div>
          <p class="ai-info-desc">{{ t('login.aiStep2Desc') }}</p>
        </div>

        <div class="ai-prompt-box" role="region" :aria-label="t('login.aiStep2Title')">
          <code class="ai-prompt-text">{{ promptText }}</code>
          <button
            type="button"
            class="ai-prompt-copy-btn"
            :disabled="disabled"
            :title="promptCopied ? t('login.aiPromptCopied') : t('login.aiCopyPrompt')"
            :aria-label="promptCopied ? t('login.aiPromptCopied') : t('login.aiCopyPrompt')"
            @click="handleCopyPrompt"
          >
            <i :class="promptCopied ? 'ri-check-line' : 'ri-file-copy-line'" aria-hidden="true"></i>
          </button>
        </div>

        <div class="ai-tip-box">
          <i class="ri-sparkling-line ai-tip-ico" aria-hidden="true"></i>
          <span>{{ t('login.aiStep2Tip') }}</span>
        </div>
      </div>

      <!-- Step 3: Select schedule file & direct import -->
      <div v-else key="ai-step-3" class="ai-step-panel">
        <div class="ai-info-card">
          <div class="ai-info-head">
            <span class="ai-info-ico" aria-hidden="true">
              <i class="ri-upload-2-line"></i>
            </span>
            <div class="ai-info-title">{{ t('login.aiStep3Title') }}</div>
          </div>
          <p class="ai-info-desc">{{ t('login.aiStep3Desc') }}</p>
        </div>

        <input
          ref="fileInputRef"
          type="file"
          accept=".json,application/json"
          class="sr-only-file"
          @change="handleFileChange"
        />

        <button
          v-if="!selectedFileName"
          type="button"
          class="ai-file-dropzone"
          :class="{ 'is-drag-over': isDragOver }"
          :disabled="disabled || pickingFile"
          @click="triggerFilePick"
          @dragover="handleDragOver"
          @dragleave="handleDragLeave($event)"
          @drop="handleDrop"
        >
          <span class="ai-drop-ico" aria-hidden="true">
            <i class="ri-upload-2-line"></i>
          </span>
          <span class="ai-drop-title">{{ t('login.aiPickFile') }}</span>
        </button>

        <div
          v-else
          class="ai-file-card"
          :class="{ 'is-drag-over': isDragOver }"
          @dragover="handleDragOver"
          @dragleave="handleDragLeave($event)"
          @drop="handleDrop"
        >
          <span class="ai-file-badge" aria-hidden="true">
            <i class="ri-file-list-3-line"></i>
          </span>
          <div class="ai-file-meta">
            <div class="ai-file-name">{{ selectedFileName }}</div>
            <div v-if="selectedFileSizeLabel" class="ai-file-size num">
              {{ selectedFileSizeLabel }}
            </div>
          </div>
          <button
            type="button"
            class="ai-rechoose-btn"
            :disabled="disabled || pickingFile"
            @click="resetSelectedFile"
          >
            {{ t('login.aiRechooseFile') }}
          </button>
        </div>

        <div v-if="validationErrors.length > 0" class="ai-error-panel" role="alert">
          <div class="ai-error-head">
            <i class="ri-error-warning-line" aria-hidden="true"></i>
            <span>{{ t('login.aiValidationFailedTitle', { count: validationErrors.length }) }}</span>
          </div>
          <ul class="ai-error-list">
            <li v-for="(err, idx) in validationErrors" :key="idx">{{ err }}</li>
          </ul>
          <button
            type="button"
            class="ai-feedback-copy-btn"
            :disabled="disabled"
            @click="handleCopyFeedback"
          >
            <i :class="feedbackCopied ? 'ri-check-line' : 'ri-file-copy-line'" aria-hidden="true"></i>
            <span>
              {{
                feedbackCopied ? t('login.aiErrorFeedbackCopied') : t('login.aiCopyErrorFeedback')
              }}
            </span>
          </button>
        </div>
      </div>
    </Transition>

    <div class="wizard-footer">
      <button
        v-if="step === 1"
        type="button"
        class="wizard-secondary-btn"
        :disabled="disabled"
        @click="emit('cancel')"
      >
        {{ t('login.backToLogin') }}
      </button>
      <button
        v-else
        type="button"
        class="wizard-secondary-btn"
        :disabled="disabled || pickingFile"
        @click="handlePrev"
      >
        {{ t('login.prevStep') }}
      </button>

      <button
        v-if="step < 3"
        type="button"
        class="wizard-primary-btn"
        :disabled="disabled"
        @click="handleNext"
      >
        <span>{{ t('login.nextStep') }}</span>
        <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
      </button>

      <button
        v-else
        type="submit"
        class="wizard-primary-btn"
        :disabled="disabled || pickingFile"
      >
        <i class="ri-check-line" aria-hidden="true"></i>
        <span>{{ t('login.aiImportSubmit') }}</span>
      </button>
    </div>
  </form>
</template>

<style scoped>
.local-wizard {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.wizard-stepper {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.wizard-step-pill {
  height: 32px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  color: var(--text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
  min-width: 0;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.wizard-step-pill.done {
  color: var(--brand-ink);
  border-color: var(--brand-border);
  background: var(--brand-soft);
  cursor: pointer;
}

.wizard-step-pill.active {
  color: var(--brand-ink);
  border-color: var(--brand);
  background: var(--brand-soft);
}

.wizard-step-pill:disabled:not(.active):not(.done) {
  cursor: default;
}

.step-badge {
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: var(--surface-hover);
  display: grid;
  place-items: center;
  font-size: 10.5px;
  flex-shrink: 0;
}

.wizard-step-pill.active .step-badge,
.wizard-step-pill.done .step-badge {
  background: var(--brand);
  color: var(--brand-on);
}

.step-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-step-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ai-info-card {
  padding: 14px;
  border-radius: 13px;
  background: var(--input-bg);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ai-info-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ai-info-ico {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 17px;
  flex-shrink: 0;
}

.ai-info-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}

.ai-info-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-2);
}

.ai-tip-box {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  font-size: 12px;
  line-height: 1.5;
}

.ai-tip-ico {
  font-size: 15px;
  margin-top: 1px;
  flex-shrink: 0;
}

.ai-prompt-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 10px 10px 13px;
  border-radius: 12px;
  background: var(--input-bg);
  border: 1px solid var(--border-strong);
  backdrop-filter: blur(14px) saturate(140%);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
}

.ai-prompt-text {
  flex: 1;
  min-width: 0;
  display: block;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text-1);
  word-break: break-all;
  user-select: all;
}

.ai-prompt-copy-btn {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid var(--brand-border);
  background: var(--brand-soft);
  color: var(--brand-ink);
  font-size: 15px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  transition: background-color 0.15s ease, transform 0.14s ease;
}

.ai-prompt-copy-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--brand) 18%, transparent);
}

.ai-prompt-copy-btn:active:not(:disabled) {
  transform: scale(0.95);
}

.sr-only-file {
  display: none;
}

.ai-file-dropzone {
  width: 100%;
  min-height: 124px;
  padding: 18px 16px;
  border-radius: 14px;
  border: 1.5px dashed var(--border-strong);
  background: var(--input-bg);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.14s ease;
}

.ai-file-dropzone:hover:not(:disabled),
.ai-file-dropzone.is-drag-over {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.ai-file-dropzone:active:not(:disabled) {
  transform: scale(0.99);
}

.ai-drop-ico {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 18px;
  margin-bottom: 2px;
}

.ai-drop-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
}

.ai-file-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 13px;
  border-radius: 13px;
  border: 1px solid var(--brand-border);
  background: var(--brand-soft);
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.ai-file-card.is-drag-over {
  border-color: var(--brand);
}

.ai-file-badge {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--input-bg);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 18px;
  flex-shrink: 0;
}

.ai-file-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ai-file-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-file-size {
  font-size: 11.5px;
  color: var(--text-3);
}

.ai-rechoose-btn {
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--input-bg);
  color: var(--text-1);
  font-size: 12px;
  font-weight: 500;
  flex-shrink: 0;
  transition: background-color 0.14s ease;
}

.ai-rechoose-btn:hover:not(:disabled) {
  background: var(--surface-hover);
}

.ai-error-panel {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--status-danger-soft);
  border: 1px solid var(--status-danger-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ai-error-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--status-danger);
}

.ai-error-list {
  margin: 0;
  padding-inline-start: 16px;
  max-height: 112px;
  overflow-y: auto;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-2);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ai-feedback-copy-btn {
  height: 34px;
  border-radius: 10px;
  border: 1px solid var(--status-danger-border);
  background: var(--input-bg);
  color: var(--text-1);
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: background-color 0.14s ease;
}

.ai-feedback-copy-btn:hover:not(:disabled) {
  background: var(--surface-hover);
}

.wizard-footer {
  margin-top: 4px;
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
}

.wizard-secondary-btn,
.wizard-primary-btn {
  height: 44px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: transform 0.14s ease, filter 0.15s ease, background-color 0.15s ease;
}

.wizard-secondary-btn {
  border: 1px solid var(--border-strong);
  background: var(--input-bg);
  color: var(--text-1);
}

.wizard-secondary-btn:hover:not(:disabled) {
  background: var(--surface-hover);
}

.wizard-primary-btn {
  background: var(--brand);
  color: var(--brand-on);
  box-shadow: 0 8px 22px var(--brand-glow);
}

.wizard-primary-btn:hover:not(:disabled) {
  filter: brightness(1.04);
}

.wizard-secondary-btn:active:not(:disabled),
.wizard-primary-btn:active:not(:disabled) {
  transform: scale(0.985);
}
</style>
