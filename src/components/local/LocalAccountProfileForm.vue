<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = withDefaults(
  defineProps<{
    name: string;
    note: string;
    disabled?: boolean;
  }>(),
  {
    disabled: false,
  }
);

const emit = defineEmits<{
  'update:name': [value: string];
  'update:note': [value: string];
}>();

const { t } = useI18n();

const previewTitle = computed(() => props.name.trim() || t('login.localPreviewNamePlaceholder'));
const previewAvatarChar = computed(() => {
  const ch = Array.from(props.name.trim())[0];
  return (
    ch ||
    Array.from(t('mine.accounts.localTag'))[0] ||
    Array.from(t('app.title'))[0] ||
    'X'
  );
});
const previewSubtitle = computed(() => {
  const note = props.note.trim();
  return note
    ? `${t('mine.accounts.localAccountLabel')} · ${note}`
    : t('mine.accounts.localAccountLabel');
});
</script>

<template>
  <div class="local-profile-form">
    <div class="profile-preview-card">
      <div class="profile-preview-avatar">{{ previewAvatarChar }}</div>
      <div class="profile-preview-meta">
        <div class="profile-preview-name">{{ previewTitle }}</div>
        <div class="profile-preview-sub">{{ previewSubtitle }}</div>
      </div>
      <span class="profile-preview-badge">{{ t('mine.accounts.localTag') }}</span>
    </div>

    <label class="field-block">
      <span class="field-label">{{ t('login.localName') }}</span>
      <div class="frosted-input-box">
        <i class="ri-user-smile-line field-ico" aria-hidden="true"></i>
        <input
          type="text"
          class="bare-input"
          :value="name"
          :disabled="disabled"
          :placeholder="t('login.localNamePlaceholder')"
          @input="emit('update:name', ($event.target as HTMLInputElement).value)"
        />
      </div>
    </label>

    <label class="field-block">
      <span class="field-label">{{ t('login.localNote') }}</span>
      <div class="frosted-input-box">
        <i class="ri-school-line field-ico" aria-hidden="true"></i>
        <input
          type="text"
          class="bare-input"
          :value="note"
          :disabled="disabled"
          :placeholder="t('login.localNotePlaceholder')"
          @input="emit('update:note', ($event.target as HTMLInputElement).value)"
        />
      </div>
    </label>
  </div>
</template>

<style scoped>
.local-profile-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.profile-preview-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 13px;
  background: var(--input-bg);
  border: 1px solid var(--border);
}

.profile-preview-avatar {
  width: 38px;
  height: 38px;
  border-radius: 999px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 15px;
  font-weight: 700;
  flex-shrink: 0;
}

.profile-preview-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.profile-preview-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-preview-sub {
  font-size: 12px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-preview-badge {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface-hover);
  border: 1px solid var(--border-strong);
  color: var(--text-2);
  font-size: 11px;
  font-weight: 600;
}

.field-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
}

.frosted-input-box {
  height: 44px;
  border-radius: 12px;
  background: var(--input-bg);
  border: 1px solid var(--border-strong);
  backdrop-filter: blur(14px) saturate(140%);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 12px;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease;
}

.frosted-input-box:hover {
  background: var(--input-bg-hover);
}

.frosted-input-box:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-soft);
  background: var(--input-bg-focus);
}

.field-ico {
  font-size: 16px;
  color: var(--text-3);
  flex-shrink: 0;
}

.bare-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  background: transparent;
  color: var(--text-1);
  font-size: 13.5px;
  outline: none;
}

.bare-input::placeholder {
  color: var(--text-3);
}
</style>
