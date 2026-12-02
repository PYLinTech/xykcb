<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import OnboardingStage from '@/components/onboarding/OnboardingStage.vue';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { isRtlLocale, SUPPORTED_LOCALES, type AppLocale } from '@/i18n';
import type { LegalDocKey } from '@/legal';
import { markOnboardingCompleted } from '@/platform/onboardingState';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';

const LegalDocumentDialog = defineAsyncComponent(
  () => import('@/components/ui/LegalDocumentDialog.vue')
);

const TOTAL_SCENES = 6;
const SCENE_KEYS = ['s1', 's2', 's3', 's4', 's5', 's6'] as const;

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();

const isPreviewMode = computed(() => route.query.preview === '1');
const activeScene = ref(0);
const visualProgress = ref(0);
const agreed = ref(false);
const submitting = ref(false);

const langMenuOpen = ref(false);
const langWrapRef = ref<HTMLElement | null>(null);
const legalDialogOpen = ref(false);
const legalDialogKey = ref<LegalDocKey>('agreement');

let animRafId: number | null = null;
let dragPointerId: number | null = null;
let dragStartX = 0;
let dragStartY = 0;
let dragBaseProgress = 0;
let dragHorizontalLocked: boolean | null = null;

const isRtl = computed(() => isRtlLocale(settingsStore.language));
const isDark = computed(() => settingsStore.resolvedTheme === 'dark');
const currentSceneKey = computed(() => SCENE_KEYS[activeScene.value] ?? 's1');
const isLastScene = computed(() => activeScene.value === TOTAL_SCENES - 1);

const languageOptions = computed(() => {
  const keyMap: Record<AppLocale, string> = {
    'zh-cn': 'mine.language.zhCn',
    en: 'mine.language.en',
    fr: 'mine.language.fr',
    ru: 'mine.language.ru',
    es: 'mine.language.es',
    ar: 'mine.language.ar',
  };
  return SUPPORTED_LOCALES.map((code) => ({
    code,
    label: t(keyMap[code]),
  }));
});

function cancelAnimation(): void {
  if (animRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(animRafId);
    animRafId = null;
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function animateProgressTo(target: number, durationMs = 520): void {
  cancelAnimation();
  const clamped = Math.max(0, Math.min(TOTAL_SCENES - 1, target));
  const from = visualProgress.value;
  if (Math.abs(clamped - from) < 0.002 || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    visualProgress.value = clamped;
    return;
  }
  const distScale = Math.max(1, Math.min(1.6, Math.abs(clamped - from) * 0.55));
  const duration = Math.round(durationMs * distScale);
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const tick = (now: number) => {
    const elapsed = Math.max(0, now - start);
    const ratio = Math.min(1, elapsed / duration);
    const eased = 1 - Math.pow(1 - ratio, 4);
    visualProgress.value = from + (clamped - from) * eased;
    if (ratio < 1) {
      animRafId = requestAnimationFrame(tick);
    } else {
      visualProgress.value = clamped;
      animRafId = null;
    }
  };

  animRafId = requestAnimationFrame(tick);
}

function goToScene(index: number): void {
  const clamped = Math.max(0, Math.min(TOTAL_SCENES - 1, index));
  activeScene.value = clamped;
  animateProgressTo(clamped);
}

function goNext(): void {
  if (activeScene.value < TOTAL_SCENES - 1) {
    goToScene(activeScene.value + 1);
  }
}

function goPrev(): void {
  if (activeScene.value > 0) {
    goToScene(activeScene.value - 1);
  }
}

function skipToConsent(): void {
  goToScene(TOTAL_SCENES - 1);
}

function toggleThemeQuick(): void {
  settingsStore.setTheme(isDark.value ? 'light' : 'dark');
}

function selectLanguage(code: AppLocale): void {
  settingsStore.setLanguage(code);
  langMenuOpen.value = false;
}

function openLegalDoc(docKey: LegalDocKey): void {
  legalDialogKey.value = docKey;
  legalDialogOpen.value = true;
}

function resolvePostOnboardingTarget(): string {
  const rawRedirect =
    typeof route.query.redirect === 'string' ? route.query.redirect.trim() : '';
  const isSafeRedirect =
    rawRedirect.startsWith('/') &&
    !rawRedirect.startsWith('//') &&
    !rawRedirect.startsWith('/onboarding');
  if (authStore.isLoggedIn) {
    return isSafeRedirect ? rawRedirect : '/schedule';
  }
  if (isSafeRedirect && rawRedirect.startsWith('/login')) {
    return rawRedirect;
  }
  return '/login';
}

function handleStart(): void {
  if (!agreed.value || submitting.value) return;
  submitting.value = true;
  markOnboardingCompleted();
  void router.replace(resolvePostOnboardingTarget());
}

function exitPreview(): void {
  const backPath = typeof window !== 'undefined' ? window.history.state?.back : null;
  if (typeof backPath === 'string' && backPath.startsWith('/mine')) {
    router.back();
  } else {
    void router.replace('/mine/about');
  }
}

function onPointerDown(e: PointerEvent): void {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.target instanceof Element && e.target.closest('button, a, input, label, .ob-palette-bar')) {
    return;
  }
  dragPointerId = e.pointerId;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  dragBaseProgress = visualProgress.value;
  dragHorizontalLocked = null;
}

function onPointerMove(e: PointerEvent): void {
  if (dragPointerId !== e.pointerId) return;
  const dx = e.clientX - dragStartX;
  const dy = e.clientY - dragStartY;
  if (dragHorizontalLocked === null) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    dragHorizontalLocked = Math.abs(dx) > Math.abs(dy);
    if (!dragHorizontalLocked) {
      dragPointerId = null;
      return;
    }
    cancelAnimation();
  }
  const widthBasis = Math.max(240, Math.min(460, typeof window !== 'undefined' ? window.innerWidth * 0.72 : 340));
  const dirSign = isRtl.value ? 1 : -1;
  const delta = (dx / widthBasis) * dirSign;
  const nextProg = Math.max(0, Math.min(TOTAL_SCENES - 1, dragBaseProgress + delta));
  visualProgress.value = nextProg;
  activeScene.value = Math.round(nextProg);
}

function onPointerEnd(e: PointerEvent): void {
  if (dragPointerId !== e.pointerId) return;
  const locked = dragHorizontalLocked;
  dragPointerId = null;
  dragHorizontalLocked = null;
  if (!locked) return;
  const dx = e.clientX - dragStartX;
  const dirSign = isRtl.value ? 1 : -1;
  const swipeDelta = dx * dirSign;
  let target = Math.round(visualProgress.value);
  if (Math.abs(swipeDelta) > 36 && target === Math.round(dragBaseProgress)) {
    target = Math.max(
      0,
      Math.min(TOTAL_SCENES - 1, Math.round(dragBaseProgress) + (swipeDelta > 0 ? 1 : -1))
    );
  }
  goToScene(target);
}

function onKeyDown(e: KeyboardEvent): void {
  if (legalDialogOpen.value || langMenuOpen.value) return;
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    if (isRtl.value) goPrev();
    else goNext();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    if (isRtl.value) goNext();
    else goPrev();
  }
}

function onOutsidePointerDown(e: PointerEvent): void {
  if (langMenuOpen.value && !langWrapRef.value?.contains(e.target as Node)) {
    langMenuOpen.value = false;
  }
}

useEscapeClose(() => langMenuOpen.value, 60, () => {
  langMenuOpen.value = false;
});

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', onOutsidePointerDown);
  }
});

onBeforeUnmount(() => {
  cancelAnimation();
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeyDown);
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('pointerdown', onOutsidePointerDown);
  }
});
</script>

<template>
  <main
    class="ob-layout"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerEnd"
    @pointercancel="onPointerEnd"
  >
    <header class="ob-topbar">
      <div class="ob-topbar-actions">
        <button
          v-if="!isPreviewMode && !isLastScene"
          type="button"
          class="pill-btn ob-skip-btn"
          @click="skipToConsent"
        >
          <span>{{ t('onboarding.skip') }}</span>
        </button>

        <div ref="langWrapRef" class="ob-lang-wrap">
          <button
            type="button"
            class="pill-icon-btn ob-top-icon-btn"
            :aria-label="t('onboarding.languageAria')"
            :aria-expanded="langMenuOpen"
            @click="langMenuOpen = !langMenuOpen"
          >
            <i class="ri-translate" aria-hidden="true" />
          </button>
          <Transition name="dropdown">
            <div v-if="langMenuOpen" class="ob-lang-menu" role="menu">
              <button
                v-for="opt in languageOptions"
                :key="opt.code"
                type="button"
                class="ob-lang-item"
                :class="{ active: settingsStore.language === opt.code }"
                role="menuitemradio"
                :aria-checked="settingsStore.language === opt.code"
                @click="selectLanguage(opt.code)"
              >
                <span>{{ opt.label }}</span>
                <i
                  v-if="settingsStore.language === opt.code"
                  class="ri-check-line"
                  aria-hidden="true"
                />
              </button>
            </div>
          </Transition>
        </div>

        <button
          type="button"
          class="pill-icon-btn ob-top-icon-btn"
          :aria-label="t('onboarding.themeToggleAria')"
          @click="toggleThemeQuick"
        >
          <i :class="isDark ? 'ri-sun-line' : 'ri-moon-line'" aria-hidden="true" />
        </button>

        <button
          v-if="isPreviewMode"
          type="button"
          class="pill-icon-btn ob-top-icon-btn"
          :aria-label="t('app.close')"
          @click="exitPreview"
        >
          <i class="ri-close-line" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div class="ob-content">
      <section class="ob-stage-pane">
        <OnboardingStage :progress="visualProgress" :active-scene="activeScene" />
      </section>

      <section class="ob-copy-pane">
        <div class="ob-copy-box">
          <Transition name="ob-copy" mode="out-in">
            <div :key="currentSceneKey" class="ob-copy-inner">
              <h1 class="ob-title">{{ t(`onboarding.scenes.${currentSceneKey}.title`) }}</h1>
              <p class="ob-desc">{{ t(`onboarding.scenes.${currentSceneKey}.desc`) }}</p>
            </div>
          </Transition>
        </div>

        <div class="ob-dots" role="tablist" :aria-label="t('onboarding.dotsAria')">
          <button
            v-for="idx in TOTAL_SCENES"
            :key="idx"
            type="button"
            class="ob-dot"
            :class="{ active: activeScene === idx - 1 }"
            role="tab"
            :aria-selected="activeScene === idx - 1"
            :aria-label="`${idx} / ${TOTAL_SCENES}`"
            @click="goToScene(idx - 1)"
          />
        </div>

        <div class="ob-controls">
          <template v-if="!isLastScene">
            <div class="ob-nav-row">
              <button
                v-if="activeScene > 0"
                type="button"
                class="pill-icon-btn ob-nav-back-icon"
                :aria-label="t('onboarding.prev')"
                @click="goPrev"
              >
                <i class="ri-arrow-left-s-line ob-dir-ico" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="pill-btn solid ob-nav-primary"
                @click="goNext"
              >
                <span>{{ t('onboarding.next') }}</span>
                <i class="ri-arrow-right-s-line ob-dir-ico" aria-hidden="true" />
              </button>
            </div>
          </template>

          <template v-else-if="!isPreviewMode">
            <div class="ob-final-stack">
              <button
                type="button"
                class="ob-cta-btn"
                :disabled="!agreed || submitting"
                @click="handleStart"
              >
                <span>{{ t('onboarding.start') }}</span>
              </button>

              <div class="ob-consent-label">
                <label class="ob-consent-check" for="ob-consent-checkbox">
                  <input
                    id="ob-consent-checkbox"
                    v-model="agreed"
                    type="checkbox"
                    class="ob-consent-input"
                  />
                  <span class="ob-consent-box" :class="{ checked: agreed }" aria-hidden="true">
                    <i v-if="agreed" class="ri-check-line" />
                  </span>
                </label>
                <span class="ob-consent-text">
                  <label for="ob-consent-checkbox" class="ob-consent-text-toggle">
                    {{ t('onboarding.consent.prefix') }}
                  </label>
                  <button
                    type="button"
                    class="ob-consent-link"
                    @click="openLegalDoc('agreement')"
                  >
                    {{ t('onboarding.consent.agreement') }}
                  </button>
                  <label for="ob-consent-checkbox" class="ob-consent-text-toggle">
                    {{ t('onboarding.consent.and') }}
                  </label>
                  <button
                    type="button"
                    class="ob-consent-link"
                    @click="openLegalDoc('privacy')"
                  >
                    {{ t('onboarding.consent.privacy') }}
                  </button>
                </span>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="ob-final-stack">
              <button type="button" class="ob-cta-btn" @click="exitPreview">
                <span>{{ t('onboarding.finishPreview') }}</span>
              </button>
            </div>
          </template>
        </div>
      </section>
    </div>

    <LegalDocumentDialog
      v-if="legalDialogOpen"
      :open="legalDialogOpen"
      :doc-key="legalDialogKey"
      @close="legalDialogOpen = false"
    />
  </main>
</template>

<style scoped>
.ob-layout {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding:
    calc(12px + var(--safe-top))
    calc(20px + var(--safe-right))
    calc(22px + var(--safe-bottom))
    calc(20px + var(--safe-left));
  overflow-y: auto;
  overflow-x: hidden;
  touch-action: pan-y;
}

.ob-topbar {
  position: relative;
  z-index: 20;
  width: min(1040px, 100%);
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  flex-shrink: 0;
}

.ob-topbar-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.ob-top-icon-btn {
  width: 34px;
  height: 34px;
  background: var(--surface-card);
  border: 1px solid var(--border);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.ob-skip-btn {
  height: 34px;
  padding: 0 13px;
  font-size: 12.5px;
}

.ob-lang-wrap {
  position: relative;
}

.ob-lang-menu {
  position: absolute;
  top: calc(100% + 6px);
  inset-inline-end: 0;
  min-width: 148px;
  padding: 6px;
  border-radius: 14px;
  background: var(--surface-popover);
  border: 1px solid var(--border-strong);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow: var(--surface-popover-shadow);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 30;
}

.ob-lang-item {
  width: 100%;
  padding: 8px 10px;
  border-radius: 9px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
  color: var(--text-1);
  transition: background-color 0.14s ease;
}

.ob-lang-item:hover {
  background: var(--surface-hover);
}

.ob-lang-item.active {
  background: var(--brand-softer);
  color: var(--brand-ink);
  font-weight: 600;
}

.ob-content {
  width: min(1040px, 100%);
  flex: 1 0 auto;
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 8px 0 6px;
}

.ob-stage-pane {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ob-copy-pane {
  width: min(460px, 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 16px;
}

.ob-copy-box {
  width: 100%;
  min-height: 90px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ob-copy-inner {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.ob-title {
  margin: 0;
  font-size: clamp(21px, 4.6vw, 28px);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.02em;
  color: var(--text-1);
}

.ob-desc {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.65;
  color: var(--text-2);
  max-width: 42ch;
}

.ob-dots {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.ob-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--border-strong);
  transition: width 0.24s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease;
}

.ob-dot.active {
  width: 24px;
  background: var(--brand);
}

.ob-controls {
  width: min(380px, 100%);
  display: flex;
  flex-direction: column;
  align-items: stretch;
}

.ob-nav-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.ob-nav-back-icon {
  width: 46px;
  height: 46px;
  font-size: 20px;
  background: var(--surface-card);
  border: 1px solid var(--border);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  flex-shrink: 0;
}

.ob-nav-primary {
  height: 46px;
  padding: 0 22px;
  font-size: 15px;
  font-weight: 600;
  flex: 1 1 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  line-height: 1;
  gap: 4px;
}

.ob-nav-primary > span {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}

.ob-nav-primary .ob-dir-ico {
  font-size: 18px;
  line-height: 1;
  margin-inline-end: -4px;
}

.ob-final-stack {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
}

.ob-cta-btn {
  width: 100%;
  height: 46px;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  line-height: 1;
  background: var(--brand);
  color: var(--brand-on);
  border: 1px solid transparent;
  box-shadow: 0 12px 28px color-mix(in srgb, var(--brand) 30%, transparent);
  transition:
    background-color 0.2s ease,
    color 0.2s ease,
    border-color 0.2s ease,
    opacity 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.14s ease;
}

.ob-cta-btn:not(:disabled):hover {
  filter: brightness(1.04);
}

.ob-cta-btn:not(:disabled):active {
  transform: scale(0.985);
}

.ob-cta-btn:disabled {
  background: var(--surface-soft);
  color: var(--text-3);
  border-color: var(--border-strong);
  box-shadow: none;
  opacity: 0.65;
  cursor: not-allowed;
}

.ob-consent-label {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 9px;
  padding: 2px 4px;
  text-align: start;
}

.ob-consent-check {
  position: relative;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  flex-shrink: 0;
}

.ob-consent-text-toggle {
  cursor: pointer;
}

.ob-consent-input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  pointer-events: none;
}

.ob-consent-box {
  width: 18px;
  height: 18px;
  margin-top: 2px;
  border-radius: 6px;
  border: 1.5px solid var(--border-strong);
  background: var(--surface-card);
  color: var(--brand-on);
  display: grid;
  place-items: center;
  font-size: 13px;
  flex-shrink: 0;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.ob-consent-box.checked {
  background: var(--brand);
  border-color: var(--brand);
}

.ob-consent-input:focus-visible + .ob-consent-box {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}

.ob-consent-text {
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-2);
}

.ob-consent-link {
  display: inline;
  padding: 0 2px;
  color: var(--brand-ink);
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: opacity 0.15s ease;
}

.ob-consent-link:hover {
  opacity: 0.78;
}

.ob-copy-enter-active,
.ob-copy-leave-active {
  transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.ob-copy-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.ob-copy-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

@media (min-width: 900px) {
  .ob-content {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 44px;
    padding: 16px 12px;
  }

  .ob-stage-pane {
    flex: 1 1 54%;
  }

  .ob-copy-pane {
    flex: 0 0 42%;
    align-items: flex-start;
    text-align: start;
  }

  .ob-copy-inner {
    align-items: flex-start;
  }

  .ob-dots {
    justify-content: flex-start;
  }

  .ob-nav-row {
    justify-content: flex-start;
  }

  .ob-consent-label {
    justify-content: flex-start;
  }
}
</style>
