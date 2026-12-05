<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import AppLogo from '@/components/ui/AppLogo.vue';
import { useToast } from '@/composables/useToast';
import { copyText as copyToClipboard } from '@/utils/clipboard';
import { getRuntimeEnvI18nKey, hostBridge, isMiniProgramEnv } from '@/platform/host';

const QQ_GROUP_NUMBER = '1047462477';
const QQ_GROUP_KEY = '5qSyFS9b8D1iglO-8U4LkXLX8DtMLVSj';
const QQ_GROUP_URL = `https://qm.qq.com/cgi-bin/qm/qr?k=${QQ_GROUP_KEY}`;

const { t } = useI18n();
const router = useRouter();
const toast = useToast();

function openOnboardingPreview(): void {
  void router.push({ path: '/onboarding', query: { preview: '1' } });
}
const appVersion = import.meta.env.VITE_APP_VERSION || '5.0.0';

const runtimeEnvLabel = computed(() => t(getRuntimeEnvI18nKey()));
const isMiniProgram = computed(() => isMiniProgramEnv());
const canShareTimeline = computed(() => hostBridge.capabilities.shareTimeline);

function openShareTimeline(): void {
  void hostBridge.openShareTimeline();
}

const filingLinks = computed(() => [
  {
    label: `${t('mine.about.filingPsb')}渝公网安备50010602504942号`,
    url: 'https://www.beian.gov.cn/portal/registerSystemInfo?recordcode=50010602504942',
  },
  {
    label: `${t('mine.about.filingWeb')}渝ICP备2025049527号-1`,
    url: 'https://beian.miit.gov.cn/',
  },
  {
    label: `${t('mine.about.filingApp')}渝ICP备2025049527号-2A`,
    url: 'https://beian.miit.gov.cn/',
  },
  {
    label: `${t('mine.about.filingMini')}渝ICP备2025049527号-3X`,
    url: 'https://beian.miit.gov.cn/',
  },
]);

async function copyText(text: string): Promise<void> {
  const ok = await copyToClipboard(text);
  if (ok) {
    toast.success(t('app.copied'));
  } else {
    toast.error(t('app.copyFailed'));
  }
}

function handleOpenSourceClick(event: MouseEvent, url: string): void {
  if (!isMiniProgram.value) return;
  event.preventDefault();
  void copyText(url);
}

function handleCommunityActionClick(
  event: MouseEvent,
  item: (typeof communityLinks.value)[number]
): void {
  if (item.id === 'qq' && hostBridge.joinQQGroup(QQ_GROUP_KEY, QQ_GROUP_NUMBER)) {
    event.preventDefault();
  }
}

const communityLinks = computed(() => [
  {
    id: 'official',
    icon: 'ri-global-line',
    label: t('mine.about.officialSite'),
    value: 'www.pylin.cn/xykcb',
    copyValue: 'https://www.pylin.cn/xykcb',
    url: 'https://www.pylin.cn/xykcb',
    actionLabel: t('mine.about.visitSite'),
  },
  {
    id: 'qq',
    icon: 'ri-qq-line',
    label: t('mine.about.qqGroup'),
    value: QQ_GROUP_NUMBER,
    copyValue: QQ_GROUP_NUMBER,
    url: QQ_GROUP_URL,
    actionLabel: t('mine.about.joinGroup'),
  },
  {
    id: 'company',
    icon: 'ri-building-2-line',
    label: t('mine.about.companySite'),
    value: 'www.pylin.cn',
    copyValue: 'https://www.pylin.cn',
    url: 'https://www.pylin.cn',
    actionLabel: t('mine.about.visitSite'),
  },
]);

const openSourceList = computed(() => [
  {
    name: 'Vue 3 Ecosystem',
    desc: t('mine.about.ossVueDesc'),
    license: 'MIT',
    url: 'https://vuejs.org',
  },
  {
    name: 'TypeScript',
    desc: t('mine.about.ossTsDesc'),
    license: 'Apache-2.0',
    url: 'https://www.typescriptlang.org',
  },
  {
    name: 'Vite',
    desc: t('mine.about.ossViteDesc'),
    license: 'MIT',
    url: 'https://vite.dev',
  },
  {
    name: 'RemixIcon',
    desc: t('mine.about.ossRemixDesc'),
    license: 'Apache-2.0',
    url: 'https://github.com/Remix-Design/RemixIcon',
  },
  {
    name: 'vue-web-liquid-glass',
    desc: t('mine.about.ossGlassDesc'),
    license: 'MIT',
    url: 'https://github.com/mkj0kjay/vue-web-liquid-glass',
  },
  {
    name: 'color4bg.js',
    desc: t('mine.about.ossColor4bgDesc'),
    license: 'MIT',
    url: 'https://github.com/winterx/color4bg.js',
  },
  {
    name: 'qrcode.vue',
    desc: t('mine.about.ossQrcodeDesc'),
    license: 'MIT',
    url: 'https://github.com/scopewu/qrcode.vue',
  },
  {
    name: 'vue-qrcode-reader',
    desc: t('mine.about.ossQrReaderDesc'),
    license: 'MIT',
    url: 'https://github.com/gruhn/vue-qrcode-reader',
  },
  {
    name: 'XiaoyuRepeater',
    desc: t('mine.about.ossRepeaterDesc'),
    license: 'MIT',
    url: 'https://gitee.com/PYLinTech/XiaoyuRepeater',
  },
]);
</script>

<template>
  <div class="about-pane">
    <!-- Brand Hero -->
    <section class="about-hero">
      <div class="about-emblem" aria-hidden="true">
        <AppLogo :width="46" :height="38" />
      </div>

      <h2 class="hero-title">{{ t('app.title') }}</h2>
    </section>

    <!-- Edge-to-Edge Metadata Spec Block -->
    <section class="spec-strip">
      <div class="spec-cell">
        <span class="spec-k">{{ t('mine.about.version') }}</span>
        <span class="spec-v num">v{{ appVersion }}</span>
      </div>

      <div class="spec-cell">
        <span class="spec-k">{{ t('mine.about.runtime') }}</span>
        <span class="spec-v" :title="runtimeEnvLabel">{{ runtimeEnvLabel }}</span>
      </div>

      <div class="spec-cell">
        <span class="spec-k">{{ t('mine.about.license') }}</span>
        <span class="spec-v">Apache 2.0</span>
      </div>

      <div class="spec-cell spec-cell-full">
        <span class="spec-k">{{ t('mine.about.copyright') }}</span>
        <span class="spec-v">{{ t('mine.about.copyrightValue') }}</span>
      </div>

      <div class="spec-cell spec-cell-full">
        <span class="spec-k">{{ t('mine.about.filing') }}</span>
        <div class="spec-filings">
          <a
            v-for="item in filingLinks"
            :key="item.label"
            class="spec-filing-link"
            :href="item.url"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ item.label }}
          </a>
        </div>
      </div>
    </section>

    <!-- Official Links & QQ Group Rows -->
    <section
      v-for="item in communityLinks"
      :key="item.id"
      class="community-strip"
    >
      <div class="community-left">
        <span class="community-badge" aria-hidden="true">
          <i :class="item.icon" />
        </span>
        <div class="community-info">
          <span class="community-k">{{ item.label }}</span>
          <span class="community-v num">{{ item.value }}</span>
        </div>
      </div>

      <div class="community-actions">
        <button
          type="button"
          class="pill-btn community-copy-btn"
          :aria-label="item.value"
          :title="item.copyValue"
          @click="copyText(item.copyValue)"
        >
          <i class="ri-file-copy-line" aria-hidden="true" />
        </button>
        <a
          v-if="!isMiniProgram"
          class="pill-btn tonal"
          :href="item.url"
          target="_blank"
          rel="noopener noreferrer"
          @click="handleCommunityActionClick($event, item)"
        >
          <i class="ri-external-link-line" aria-hidden="true" />
          <span>{{ item.actionLabel }}</span>
        </a>
      </div>
    </section>

    <!-- Onboarding Guide Replay Strip -->
    <section class="community-strip">
      <div class="community-left">
        <span class="community-badge" aria-hidden="true">
          <i class="ri-compass-3-line" />
        </span>
        <span class="community-v">{{ t('mine.about.onboardingGuide') }}</span>
      </div>

      <div class="community-actions">
        <button type="button" class="pill-btn tonal" @click="openOnboardingPreview">
          <i class="ri-play-circle-line" aria-hidden="true" />
          <span>{{ t('mine.about.onboardingGuideAction') }}</span>
        </button>
      </div>
    </section>

    <!-- MiniProgram Share to Moments Strip -->
    <section v-if="canShareTimeline" class="community-strip">
      <div class="community-left">
        <span class="community-badge" aria-hidden="true">
          <i class="ri-wechat-line" />
        </span>
        <span class="community-v">{{ t('mine.about.shareTimeline') }}</span>
      </div>

      <div class="community-actions">
        <button type="button" class="pill-btn tonal" @click="openShareTimeline">
          <i class="ri-share-forward-line" aria-hidden="true" />
          <span>{{ t('mine.about.shareTimelineAction') }}</span>
        </button>
      </div>
    </section>

    <!-- Open-Source Credits Matrix -->
    <section class="oss-section">
      <header class="oss-header">
        <span class="oss-title">{{ t('mine.about.openSourceTitle') }}</span>
      </header>

      <div class="oss-grid">
        <a
          v-for="item in openSourceList"
          :key="item.name"
          class="oss-cell"
          :href="isMiniProgram ? undefined : item.url"
          :target="isMiniProgram ? undefined : '_blank'"
          :rel="isMiniProgram ? undefined : 'noopener noreferrer'"
          :role="isMiniProgram ? 'button' : undefined"
          :tabindex="isMiniProgram ? 0 : undefined"
          @click="handleOpenSourceClick($event, item.url)"
          @keydown.enter="isMiniProgram && ($event.preventDefault(), copyText(item.url))"
          @keydown.space="isMiniProgram && ($event.preventDefault(), copyText(item.url))"
        >
          <div class="oss-main">
            <div class="oss-head">
              <span class="oss-name">{{ item.name }}</span>
              <span class="oss-license num">{{ item.license }}</span>
            </div>
            <p class="oss-desc">{{ item.desc }}</p>
          </div>
          <i class="ri-arrow-right-up-line oss-arrow" aria-hidden="true" />
        </a>
      </div>
    </section>
  </div>
</template>

<style scoped>
.about-pane {
  --emblem-border: rgba(0, 0, 0, 0.08);

  display: flex;
  flex-direction: column;
  padding-bottom: 24px;
}

[data-theme='dark'] .about-pane {
  --emblem-border: rgba(255, 255, 255, 0.22);
}

/* ==================== Hero ==================== */
.about-hero {
  padding: 36px 24px 30px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.about-emblem {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  width: 80px;
  height: 80px;
  border-radius: 22px;
  margin-bottom: 16px;
  background: #00c29c;
  border: 1px solid var(--emblem-border);
  color: #ffffff;
  display: grid;
  place-items: center;
}

.about-emblem::after {
  content: '';
  position: absolute;
  top: -30%;
  bottom: -30%;
  left: 0;
  width: 72%;
  pointer-events: none;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.12) 26%,
    rgba(255, 255, 255, 0.56) 46%,
    rgba(255, 255, 255, 0.62) 52%,
    rgba(255, 255, 255, 0.14) 64%,
    rgba(255, 255, 255, 0.28) 73%,
    rgba(255, 255, 255, 0.06) 84%,
    rgba(255, 255, 255, 0) 100%
  );
  transform: translate3d(-170%, 0, 0) skewX(-26deg);
  will-change: transform, opacity;
  animation: emblem-sheen 2.8s cubic-bezier(0.32, 0, 0.16, 1) infinite;
}

@keyframes emblem-sheen {
  0% {
    transform: translate3d(-170%, 0, 0) skewX(-26deg);
    opacity: 0.72;
  }
  18% {
    opacity: 1;
  }
  38%,
  100% {
    transform: translate3d(220%, 0, 0) skewX(-26deg);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .about-emblem::after {
    animation: none;
  }
}

.hero-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text-1);
}

/* ==================== Architectural Spec Block ==================== */
.spec-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.spec-cell {
  padding: 14px 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: start;
  border-inline-end: 1px solid var(--border);
  min-width: 0;
}

.spec-cell:nth-child(3),
.spec-cell-full {
  border-inline-end: 0;
}

.spec-cell-full {
  grid-column: 1 / -1;
  border-top: 1px solid var(--border);
}

.spec-k {
  font-size: 11.5px;
  color: var(--text-3);
}

.spec-v {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.spec-cell-full .spec-v {
  white-space: normal;
  line-height: 1.45;
}

.spec-filings {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 16px;
  margin-top: 2px;
}

.spec-filing-link {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-2);
  text-decoration: none;
  transition: color 0.15s ease;
}

.spec-filing-link:hover {
  color: var(--brand-ink);
  text-decoration: underline;
}

/* ==================== Open Source Matrix ==================== */
.oss-section {
  display: flex;
  flex-direction: column;
}

.oss-header {
  padding: 20px 22px 10px;
}

.oss-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-3);
}

.oss-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.oss-cell {
  padding: 11px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  text-decoration: none;
  border-inline-end: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  min-width: 0;
  cursor: pointer;
  transition: background-color 0.16s ease;
}

.oss-cell:nth-child(2n) {
  border-inline-end: 0;
}

.oss-cell:last-child,
.oss-cell:nth-child(odd):nth-last-child(2) {
  border-bottom: 0;
}

.oss-cell:hover {
  background: var(--surface-hover);
}

.oss-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.oss-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.oss-name {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text-1);
}

.oss-arrow {
  flex-shrink: 0;
  font-size: 15px;
  color: var(--text-3);
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s ease;
}

.oss-cell:hover .oss-arrow {
  transform: translate(2px, -2px);
  color: var(--brand-ink);
}

[dir="rtl"] .oss-cell:hover .oss-arrow {
  transform: translate(-2px, -2px);
}

.oss-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.35;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.oss-license {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.25;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-3);
}

/* ==================== QQ Group Strip ==================== */
.community-strip {
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.community-left {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.community-badge {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--brand-softer);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-size: 17px;
  flex-shrink: 0;
}

.community-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.community-k {
  font-size: 11.5px;
  color: var(--text-3);
}

.community-v {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
}

.community-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.community-actions a.pill-btn {
  text-decoration: none;
}

.community-copy-btn {
  width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 999px;
  flex-shrink: 0;
}

.community-copy-btn i {
  font-size: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

@container app (max-width: 599px) {
  .about-hero {
    padding: 28px 18px 24px;
  }

  .about-emblem {
    width: 72px;
    height: 72px;
    border-radius: 20px;
  }

  .hero-title {
    font-size: 20px;
  }

  .spec-cell {
    padding: 13px 16px;
  }

  .spec-v {
    font-size: 12.5px;
  }

  .spec-filings {
    grid-template-columns: 1fr;
    gap: 3px;
  }

  .community-strip {
    padding: 13px 16px;
  }

  .oss-header {
    padding: 16px 16px 8px;
  }

  .oss-grid {
    grid-template-columns: 1fr;
  }

  .oss-cell {
    padding: 10px 16px;
    border-inline-end: 0;
  }

  .oss-cell:nth-last-child(-n + 2) {
    border-bottom: 1px solid var(--border);
  }

  .oss-cell:last-child {
    border-bottom: 0;
  }
}
</style>
