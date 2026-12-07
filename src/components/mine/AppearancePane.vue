<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import LiquidGlassSlider, { type SliderStop } from '@/components/liquid-glass/LiquidGlassSlider.vue';
import LiquidGlassSwitch from '@/components/liquid-glass/LiquidGlassSwitch.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import { useToast } from '@/composables/useToast';
import { pauseBackdropTemporarily } from '@/composables/useAnimationPause';
import { FONT_OPTIONS, type FontKey } from '@/platform/fontLoader';
import { hostBridge, isMiniProgramEnv } from '@/platform/host';
import { useSettingsStore } from '@/stores/settings';
import {
  BRAND_COLOR_GRADIENT,
  BRAND_COLOR_OPTIONS,
  type BrandColorKey,
  type ThemeMode,
} from '@/styles/themes';

const { t } = useI18n();
const toast = useToast();
const settingsStore = useSettingsStore();

const WALLPAPER_PERCENT_STOPS: SliderStop[] = Array.from({ length: 101 }, (_, pct) => ({
  key: String(pct),
  label: `${pct}%`,
}));
const WALLPAPER_PERCENT_QUICK_POINTS = [0, 25, 50, 75, 100];

const wallpaperInputRef = ref<HTMLInputElement | null>(null);
const isDragOver = ref(false);
const pickingWallpaper = ref(false);

onMounted(() => {
  settingsStore.ensureWallpaperHydrated();
  if (!isMiniProgramEnv()) {
    void import('@/components/ui/ThemeTransitionOverlay.vue').catch(() => undefined);
  }
});

const themeModel = computed<string>({
  get: () => settingsStore.theme,
  set: (v) => settingsStore.setTheme(v as ThemeMode),
});

const themeOptions = computed(() => [
  { value: 'system', label: t('mine.appearance.themeSystem') },
  { value: 'light', label: t('mine.appearance.themeLight') },
  { value: 'dark', label: t('mine.appearance.themeDark') },
]);

const colorModel = computed<string>({
  get: () => settingsStore.color,
  set: (v) => settingsStore.setColor(v as BrandColorKey),
});

const colorStops = computed<SliderStop[]>(() =>
  BRAND_COLOR_OPTIONS.map((c) => ({
    key: c.key,
    label: t(`mine.appearance.colors.${c.key}`),
    dotColor: c.hex,
  }))
);

const fontModel = computed<string>({
  get: () => settingsStore.font,
  set: (v) => {
    void settingsStore.setFont(v as FontKey);
  },
});

const fontStops = computed<SliderStop[]>(() =>
  FONT_OPTIONS.map((f) => ({
    key: f.key,
    label: t(`mine.appearance.fonts.${f.key}`),
  }))
);

const wallpaperEnabledModel = computed<boolean>({
  get: () => settingsStore.wallpaperEnabled,
  set: (v) => settingsStore.setWallpaperEnabled(v),
});

const wallpaperOpacityModel = computed<string>({
  get: () => String(settingsStore.wallpaperOpacity),
  set: (v) => settingsStore.setWallpaperOpacity(Number(v)),
});

const wallpaperBlurModel = computed<string>({
  get: () => String(settingsStore.wallpaperBlur),
  set: (v) => settingsStore.setWallpaperBlur(Number(v)),
});

function triggerWallpaperPick(): void {
  if (hostBridge.capabilities.nativePickImage) {
    if (pickingWallpaper.value) return;
    pickingWallpaper.value = true;
    void (async () => {
      try {
        const res = await hostBridge.pickImage();
        if (res.status === 'ok') {
          await applyWallpaperFile(res.file);
        } else if (res.status === 'error') {
          toast.error(
            res.message === 'FILE_TOO_LARGE'
              ? t('mine.appearance.wallpaperTooLarge')
              : t('mine.appearance.wallpaperSaveFailed')
          );
        }
      } finally {
        pickingWallpaper.value = false;
      }
    })();
    return;
  }
  pauseBackdropTemporarily(450);
  wallpaperInputRef.value?.click();
}

async function applyWallpaperFile(file: File): Promise<void> {
  const res = await settingsStore.setWallpaperFile(file);
  if (res.ok) {
    toast.success(t('mine.appearance.wallpaperSaved'));
    return;
  }
  if (res.reason === 'INVALID_TYPE') {
    toast.error(t('mine.appearance.wallpaperInvalidFile'));
  } else if (res.reason === 'FILE_TOO_LARGE') {
    toast.error(t('mine.appearance.wallpaperTooLarge'));
  } else {
    toast.error(t('mine.appearance.wallpaperSaveFailed'));
  }
}

function handleWallpaperChange(e: Event): void {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) {
    void applyWallpaperFile(file);
  }
}

function handleDragOver(): void {
  if (!isDragOver.value) {
    isDragOver.value = true;
  }
}

function handleDragLeave(e: DragEvent): void {
  const current = e.currentTarget as HTMLElement | null;
  const related = e.relatedTarget as Node | null;
  if (current && related && current.contains(related)) {
    return;
  }
  isDragOver.value = false;
}

function handleDrop(e: DragEvent): void {
  isDragOver.value = false;
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    void applyWallpaperFile(file);
  }
}

async function handleClearWallpaper(): Promise<void> {
  await settingsStore.clearWallpaper();
  toast.success(t('mine.appearance.wallpaperCleared'));
}
</script>

<template>
  <div class="appearance-pane">
    <div class="setting-section">
      <span class="setting-section-title">{{ t('mine.appearance.theme') }}</span>
      <SegmentedControl
        v-model="themeModel"
        :options="themeOptions"
        :aria-label="t('mine.appearance.theme')"
      />
    </div>

    <div class="setting-section setting-section-stack">
      <div class="setting-section-head">
        <span class="setting-section-title">{{ t('mine.appearance.color') }}</span>
        <span class="color-current-indicator">
          <span
            class="swatch-circle"
            :style="{ background: settingsStore.brandHex }"
          ></span>
          <span>{{ t(`mine.appearance.colors.${settingsStore.color}`) }}</span>
        </span>
      </div>
      <LiquidGlassSlider
        v-model="colorModel"
        :stops="colorStops"
        :track-gradient="BRAND_COLOR_GRADIENT"
        :aria-label="t('mine.appearance.color')"
      />
    </div>

    <div class="setting-section setting-section-stack">
      <div class="setting-section-head">
        <span class="setting-section-title">{{ t('mine.appearance.font') }}</span>
        <span class="setting-value">
          <template v-if="settingsStore.fontLoading">
            {{ t('mine.appearance.fontLoading') }}
          </template>
          <template v-else-if="settingsStore.fontLoadFailed">
            {{ t('mine.appearance.fontLoadFailed') }}
          </template>
          <template v-else>
            {{ t(`mine.appearance.fonts.${settingsStore.font}`) }}
          </template>
        </span>
      </div>
      <LiquidGlassSlider
        v-model="fontModel"
        :stops="fontStops"
        :aria-label="t('mine.appearance.font')"
      />
    </div>

    <div class="setting-section setting-section-stack">
      <div class="setting-section-head">
        <span class="setting-section-title">{{ t('mine.appearance.wallpaper') }}</span>
        <LiquidGlassSwitch
          v-model="wallpaperEnabledModel"
          :active-color-hex="settingsStore.brandHex"
          :aria-label="t('mine.appearance.wallpaperToggleAria')"
        />
      </div>

      <div v-if="wallpaperEnabledModel" class="wallpaper-controls">
        <input
          ref="wallpaperInputRef"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif"
          class="sr-only-input"
          @change="handleWallpaperChange"
        />

        <button
          v-if="!settingsStore.hasWallpaper"
          type="button"
          class="wallpaper-dropzone"
          :class="{ 'is-dragover': isDragOver }"
          :disabled="settingsStore.wallpaperLoading"
          @click="triggerWallpaperPick"
          @dragover.prevent="handleDragOver"
          @dragleave="handleDragLeave"
          @drop.prevent="handleDrop"
        >
          <i class="ri-image-add-line wallpaper-empty-ico" aria-hidden="true"></i>
          <span class="wallpaper-empty-title">{{ t('mine.appearance.wallpaperEmptyHint') }}</span>
        </button>

        <template v-else>
          <div class="wallpaper-actions">
            <button
              type="button"
              class="wallpaper-action-btn"
              :class="{ 'is-dragover': isDragOver }"
              :disabled="settingsStore.wallpaperLoading"
              @click="triggerWallpaperPick"
              @dragover.prevent="handleDragOver"
              @dragleave="handleDragLeave"
              @drop.prevent="handleDrop"
            >
              <i class="ri-image-edit-line"></i>
              <span>{{ t('mine.appearance.wallpaperReplace') }}</span>
            </button>

            <button
              type="button"
              class="wallpaper-action-btn is-danger"
              :disabled="settingsStore.wallpaperLoading"
              @click="handleClearWallpaper"
            >
              <i class="ri-delete-bin-line"></i>
              <span>{{ t('mine.appearance.wallpaperClear') }}</span>
            </button>
          </div>

          <div class="wallpaper-sliders">
            <div class="wallpaper-control-block">
              <div class="wallpaper-subhead">
                <span class="wallpaper-sublabel">{{ t('mine.appearance.wallpaperOpacity') }}</span>
                <span class="wallpaper-subvalue num">{{ settingsStore.wallpaperOpacity }}%</span>
              </div>
              <LiquidGlassSlider
                v-model="wallpaperOpacityModel"
                :stops="WALLPAPER_PERCENT_STOPS"
                :show-stops="false"
                :aria-label="t('mine.appearance.wallpaperOpacity')"
              />
              <div class="wallpaper-scale-row num">
                <button
                  v-for="pct in WALLPAPER_PERCENT_QUICK_POINTS"
                  :key="pct"
                  type="button"
                  class="wallpaper-scale-btn"
                  :class="{ active: settingsStore.wallpaperOpacity === pct }"
                  :style="{ insetInlineStart: `${pct}%` }"
                  @click="settingsStore.setWallpaperOpacity(pct)"
                >
                  <span class="wallpaper-scale-tick"></span>
                  <span class="wallpaper-scale-label">{{ pct }}%</span>
                </button>
              </div>
            </div>

            <div class="wallpaper-control-block">
              <div class="wallpaper-subhead">
                <span class="wallpaper-sublabel">{{ t('mine.appearance.wallpaperBlur') }}</span>
                <span class="wallpaper-subvalue num">{{ settingsStore.wallpaperBlur }}%</span>
              </div>
              <LiquidGlassSlider
                v-model="wallpaperBlurModel"
                :stops="WALLPAPER_PERCENT_STOPS"
                :show-stops="false"
                :aria-label="t('mine.appearance.wallpaperBlur')"
              />
              <div class="wallpaper-scale-row num">
                <button
                  v-for="pct in WALLPAPER_PERCENT_QUICK_POINTS"
                  :key="pct"
                  type="button"
                  class="wallpaper-scale-btn"
                  :class="{ active: settingsStore.wallpaperBlur === pct }"
                  :style="{ insetInlineStart: `${pct}%` }"
                  @click="settingsStore.setWallpaperBlur(pct)"
                >
                  <span class="wallpaper-scale-tick"></span>
                  <span class="wallpaper-scale-label">{{ pct }}%</span>
                </button>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.appearance-pane {
  display: flex;
  flex-direction: column;
}

.setting-section {
  padding: 20px 26px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.setting-section-stack {
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
}

.setting-section-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.setting-section-title {
  font-size: 14.5px;
  font-weight: 500;
  color: var(--text-1);
}

.setting-value {
  font-size: 13px;
  color: var(--text-2);
}

.color-current-indicator {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
}

.swatch-circle {
  width: 12px;
  height: 12px;
  border-radius: 999px;
  flex-shrink: 0;
}

.sr-only-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  pointer-events: none;
}

.wallpaper-controls {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wallpaper-dropzone {
  position: relative;
  width: 100%;
  min-height: 112px;
  padding: 18px 16px;
  border-radius: 12px;
  border: 1px dashed var(--border-strong);
  background: color-mix(in srgb, var(--surface-elevated) 38%, transparent);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  text-align: center;
  overflow: hidden;
  cursor: pointer;
  transition:
    border-color 0.16s ease,
    background-color 0.16s ease,
    box-shadow 0.16s ease;
}

.wallpaper-dropzone:hover,
.wallpaper-dropzone.is-dragover {
  border-color: var(--brand);
  background: var(--brand-softer);
}

.wallpaper-dropzone.is-dragover {
  box-shadow: 0 0 0 2px var(--brand-soft);
}

.wallpaper-empty-ico {
  font-size: 22px;
  color: var(--brand-ink);
  margin-bottom: 2px;
}

.wallpaper-empty-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
}

.wallpaper-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.wallpaper-action-btn {
  width: 100%;
  height: 38px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-1);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  cursor: pointer;
  transition:
    border-color 0.16s ease,
    background-color 0.16s ease,
    box-shadow 0.16s ease,
    color 0.16s ease,
    transform 0.12s ease;
}

.wallpaper-action-btn:hover,
.wallpaper-action-btn.is-dragover {
  border-color: var(--brand);
  background: var(--brand-softer);
}

.wallpaper-action-btn.is-dragover {
  box-shadow: 0 0 0 2px var(--brand-soft);
}

.wallpaper-action-btn:active {
  transform: scale(0.99);
}

.wallpaper-action-btn i {
  font-size: 15px;
  color: var(--brand-ink);
}

.wallpaper-action-btn.is-danger i {
  color: var(--status-danger);
}

.wallpaper-action-btn.is-danger:hover {
  border-color: var(--status-danger-border);
  background: var(--status-danger-soft);
  color: var(--status-danger);
}

.wallpaper-sliders {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 2px;
}

.wallpaper-control-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wallpaper-subhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.wallpaper-sublabel {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
}

.wallpaper-subvalue {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand-ink);
}

.wallpaper-scale-row {
  position: relative;
  height: 26px;
  margin: 0 27px;
}

.wallpaper-scale-btn {
  position: absolute;
  top: 0;
  min-width: 36px;
  height: 26px;
  transform: translateX(-50%);
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 4px;
  padding: 2px 4px;
  cursor: pointer;
}

[dir="rtl"] .wallpaper-scale-btn {
  transform: translateX(50%);
}

.wallpaper-scale-tick {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--border-strong);
  transition: transform 0.14s ease, background-color 0.14s ease;
}

.wallpaper-scale-label {
  font-size: 10.5px;
  line-height: 1.1;
  white-space: nowrap;
  color: var(--text-3);
  transition: color 0.14s ease;
}

.wallpaper-scale-btn:hover .wallpaper-scale-tick {
  background: var(--text-3);
}

.wallpaper-scale-btn:hover .wallpaper-scale-label {
  color: var(--text-2);
}

.wallpaper-scale-btn.active .wallpaper-scale-tick {
  background: var(--brand);
  transform: scale(1.4);
}

.wallpaper-scale-btn.active .wallpaper-scale-label {
  color: var(--text-1);
  font-weight: 600;
}

@container app (max-width: 599px) {
  .setting-section {
    padding: 16px 18px;
    gap: 12px;
  }
}
</style>
