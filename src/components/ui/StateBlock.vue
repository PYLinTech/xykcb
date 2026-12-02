<script setup lang="ts">
import { useI18n } from 'vue-i18n';

defineProps<{
  loading?: boolean;
  error?: string;
  empty?: boolean;
  unsupported?: boolean;
  emptyText?: string;
  emptyIcon?: string;
  emptyActionText?: string;
}>();

const emit = defineEmits<{
  retry: [];
  'empty-action': [];
}>();

const { t } = useI18n();
</script>

<template>
  <div v-if="loading" class="state-block ui-fade-in">
    <i class="ri-loader-4-line spinning state-ico"></i>
    <span class="state-text">{{ t('app.loading') }}</span>
  </div>
  <div v-else-if="unsupported" class="state-block ui-fade-in">
    <i class="ri-forbid-2-line state-ico"></i>
    <span class="state-text">{{ t('app.unsupported') }}</span>
  </div>
  <div v-else-if="error" class="state-block ui-fade-in">
    <i class="ri-error-warning-line state-ico error"></i>
    <span class="state-text">{{ error }}</span>
    <button type="button" class="pill-btn" @click="emit('retry')">{{ t('app.retry') }}</button>
  </div>
  <div v-else-if="empty" class="state-block ui-fade-in">
    <i :class="emptyIcon || 'ri-inbox-2-line'" class="state-ico"></i>
    <span class="state-text">{{ emptyText || t('app.empty') }}</span>
    <button
      v-if="emptyActionText"
      type="button"
      class="pill-btn tonal"
      @click="emit('empty-action')"
    >
      {{ emptyActionText }}
    </button>
  </div>
</template>

<style scoped>
.state-block {
  flex: 1;
  min-height: 220px;
  padding: 36px 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
}

.state-ico {
  font-size: 28px;
  color: var(--text-3);
}

.state-ico.error {
  color: var(--status-danger);
}

.state-text {
  font-size: 13.5px;
  color: var(--text-2);
  max-width: 320px;
  line-height: 1.45;
}
</style>
