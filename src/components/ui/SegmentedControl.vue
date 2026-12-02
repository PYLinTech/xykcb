<script setup lang="ts">
export interface SegmentedOption {
  value: string;
  label: string;
}

defineProps<{
  modelValue: string;
  options: SegmentedOption[];
  ariaLabel?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();
</script>

<template>
  <div class="m3-seg" role="radiogroup" :aria-label="ariaLabel || undefined">
    <button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      class="m3-seg-item"
      :class="{ active: modelValue === opt.value }"
      role="radio"
      :aria-checked="modelValue === opt.value"
      @click="emit('update:modelValue', opt.value)"
    >
      <i class="ri-check-line m3-seg-check" aria-hidden="true"></i>
      <span>{{ opt.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.m3-seg {
  display: inline-flex;
  height: 30px;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  overflow: hidden;
  flex-shrink: 0;
}

.m3-seg-item {
  height: 100%;
  padding: 0 13px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-inline-end: 1px solid var(--border);
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.m3-seg-item:last-child {
  border-inline-end: 0;
}

.m3-seg-item:hover {
  background: var(--surface-hover);
  color: var(--text-1);
}

.m3-seg-item.active {
  background: var(--brand-soft);
  color: var(--brand-ink);
  font-weight: 600;
}

.m3-seg-check {
  display: none;
  font-size: 14px;
}

.m3-seg-item.active .m3-seg-check {
  display: inline-flex;
}
</style>
