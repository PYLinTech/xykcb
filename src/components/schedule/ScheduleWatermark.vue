<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { buildWatermarkPattern, type WatermarkPatternResult } from '@/utils/watermarkPattern';

const { t } = useI18n();
const settingsStore = useSettingsStore();
const authStore = useAuthStore();

const elRef = ref<HTMLElement | null>(null);
const pattern = ref<WatermarkPatternResult | null>(null);
let renderSeq = 0;
let unmounted = false;

const watermarkText = computed(() => {
  const custom = settingsStore.watermark.trim();
  if (custom) return custom;
  const classAndName = [authStore.user?.className, authStore.user?.name].filter(Boolean).join(' ');
  if (classAndName) return classAndName;
  return authStore.user?.studentId || authStore.account || t('app.title');
});

function refreshPattern(): void {
  if (!settingsStore.watermarkEnabled || !elRef.value || typeof window === 'undefined') {
    pattern.value = null;
    return;
  }
  const style = window.getComputedStyle(elRef.value);
  const color = style.color || '#0f172a';
  const fontFamily = style.fontFamily || 'sans-serif';
  pattern.value = buildWatermarkPattern({
    text: watermarkText.value,
    color,
    fontFamily,
    fontSize: 12,
    fontWeight: 500,
    angleDeg: -22,
  });
}

async function scheduleRefresh(): Promise<void> {
  const seq = ++renderSeq;
  await nextTick();
  if (unmounted || seq !== renderSeq) return;
  refreshPattern();
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
      if (!unmounted && seq === renderSeq) {
        refreshPattern();
      }
    } catch {
      // ignore font loading failures
    }
  }
}

watch(
  [
    () => settingsStore.watermarkEnabled,
    watermarkText,
    () => settingsStore.appliedTheme,
    () => settingsStore.font,
  ],
  () => {
    void scheduleRefresh();
  },
  { immediate: true, flush: 'post' }
);

onMounted(() => {
  void scheduleRefresh();
});

onBeforeUnmount(() => {
  unmounted = true;
  renderSeq += 1;
});

const watermarkStyle = computed(() => {
  const p = pattern.value;
  return {
    opacity: p ? settingsStore.watermarkOpacity / 100 : 0,
    ...(p
      ? {
          backgroundImage: `url("${p.url}")`,
          backgroundSize: `${p.width}px ${p.height}px`,
        }
      : {}),
  };
});
</script>

<template>
  <div
    v-if="settingsStore.watermarkEnabled"
    ref="elRef"
    class="schedule-watermark"
    :style="watermarkStyle"
    aria-hidden="true"
  ></div>
</template>

<style scoped>
.schedule-watermark {
  grid-column: 2 / -1;
  grid-row: 1 / -1;
  position: relative;
  z-index: 3;
  width: 100%;
  height: 100%;
  pointer-events: none;
  user-select: none;
  color: var(--text-1);
  background-repeat: repeat;
  background-position: 0 0;
  transition: opacity 0.45s var(--ease-out);
}
</style>
