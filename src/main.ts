import { createPinia } from 'pinia';
import { createApp } from 'vue';
import '@/assets/remixicon/remixicon.subset.css';
import '@/styles/tokens.css';
import '@/styles/base.css';
import { installChunkErrorRecovery } from '@/platform/chunkRecovery';
import { initHostBridge } from '@/platform/host';
import { registerServiceWorker } from '@/platform/registerSw';
import { activateCurrentAccount } from '@/stores/accountSession';
import { useSettingsStore } from '@/stores/settings';
import App from './App.vue';
import { ensureLocaleLoaded, i18n, type AppLocale } from './i18n';
import router from './router';

const V4_STORAGE_PROBE_KEYS = [
  'login_user',
  'course_data',
  'schedule_custom_courses',
  'schedule_view',
  'localWelcomeVersion',
  'notice_latest',
  'setting_language',
  'setting_theme',
  'setting_font',
  'setting_color',
  'setting_showWeekend',
  'setting_showTeacher',
  'setting_showBorder',
  'setting_showLargeSection',
  'setting_autoUpdate',
  'setting_watermarkEnabled',
  'setting_watermark',
  'setting_app_type',
  'setting_app_version',
  'setting_app_platform',
  'setting_app_channel',
] as const;

function hasLegacyV4Storage(): boolean {
  try {
    const ls = typeof window !== 'undefined' ? window.localStorage : null;
    if (!ls) return false;
    return V4_STORAGE_PROBE_KEYS.some((key) => ls.getItem(key) !== null);
  } catch {
    return false;
  }
}

initHostBridge();

const app = createApp(App);
installChunkErrorRecovery(app);
const pinia = createPinia();

app.use(pinia);
app.use(i18n);

async function bootstrapApp(): Promise<void> {
  if (hasLegacyV4Storage()) {
    await import('@/platform/migrateV4Data')
      .then(({ migrateV4DataSilently }) => migrateV4DataSilently(pinia))
      .catch(() => undefined);
  }

  app.use(router);

  await Promise.all([
    router.isReady(),
    ensureLocaleLoaded(i18n.global.locale.value as AppLocale),
  ]);
  const bootRoot = document.getElementById('boot-shell-root');
  const hadBootShell = Boolean(bootRoot && bootRoot.firstChild);
  if (hadBootShell) {
    document.documentElement.classList.add('boot-handoff');
  }

  const settingsStore = useSettingsStore(pinia);
  settingsStore.init();
  activateCurrentAccount({
    syncSettings: false,
    skipRemoteSync: router.currentRoute.value.name === 'login',
  });

  app.mount('#app');

  if (hadBootShell && bootRoot) {
    let cleaned = false;
    let fallbackTimer: number | null = null;
    const finishBootHandoff = () => {
      if (cleaned) return;
      cleaned = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      bootRoot.remove();
      document.getElementById('boot-shell-style')?.remove();
      document.documentElement.classList.remove('boot-handoff');
    };

    const waitTwoFrames = () =>
      new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame !== 'function') {
          resolve();
          return;
        }
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });

    const fontReady =
      typeof document !== 'undefined' && document.fonts?.ready
        ? document.fonts.ready.catch(() => undefined)
        : Promise.resolve();

    void Promise.all([
      waitTwoFrames(),
      Promise.race([fontReady, new Promise<void>((resolve) => window.setTimeout(resolve, 80))]),
    ]).then(() => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        finishBootHandoff();
        return;
      }
      bootRoot.addEventListener('transitionend', finishBootHandoff, { once: true });
      bootRoot.classList.add('is-leaving');
      fallbackTimer = window.setTimeout(finishBootHandoff, 220);
    });
  } else {
    bootRoot?.remove();
    document.getElementById('boot-shell-style')?.remove();
  }

  registerServiceWorker();
}

void bootstrapApp();
