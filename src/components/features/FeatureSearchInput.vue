<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    placeholder?: string;
  }>(),
  {
    placeholder: '',
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const { t } = useI18n();
const inputRef = ref<HTMLInputElement | null>(null);

function onInput(event: Event): void {
  const target = event.target as HTMLInputElement;
  emit('update:modelValue', target.value);
}

function handleClear(): void {
  emit('update:modelValue', '');
  inputRef.value?.focus();
}

function handleEsc(event: KeyboardEvent): void {
  if (!props.modelValue) return;
  event.stopPropagation();
  handleClear();
}
</script>

<template>
  <div class="feat-search-box" :class="{ 'has-value': Boolean(modelValue) }">
    <i class="ri-search-line feat-search-ico" aria-hidden="true"></i>
    <input
      ref="inputRef"
      :value="modelValue"
      type="text"
      class="feat-search-input"
      :placeholder="placeholder"
      :aria-label="placeholder"
      autocomplete="off"
      spellcheck="false"
      @input="onInput"
      @keydown.enter.prevent
      @keydown.esc="handleEsc"
    />
    <button
      v-if="modelValue"
      type="button"
      class="feat-search-clear"
      :aria-label="t('app.clear')"
      :title="t('app.clear')"
      @click="handleClear"
    >
      <i class="ri-close-circle-fill"></i>
    </button>
  </div>
</template>

<style scoped>
.feat-search-box {
  height: 30px;
  padding: 0 7px 0 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease,
    background-color 0.15s ease;
}

.feat-search-box:hover {
  background: var(--input-bg-hover);
  border-color: var(--border-strong);
}

.feat-search-box:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 2px var(--brand-soft);
  background: var(--input-bg-focus);
}

.feat-search-ico {
  font-size: 14px;
  color: var(--text-3);
  flex-shrink: 0;
  transition: color 0.15s ease;
}

.feat-search-box:focus-within .feat-search-ico,
.feat-search-box.has-value .feat-search-ico {
  color: var(--brand-ink);
}

.feat-search-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 12.5px;
  line-height: 1.3;
  color: var(--text-1);
}

.feat-search-input::placeholder {
  color: var(--text-3);
}

.feat-search-clear {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
  text-align: center;
  font-size: 14px;
  color: var(--text-3);
  flex-shrink: 0;
  transition:
    color 0.14s ease,
    background-color 0.14s ease;
}

.feat-search-clear:hover {
  color: var(--text-1);
  background: var(--surface-hover);
}
</style>
