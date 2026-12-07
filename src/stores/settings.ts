import { defineStore } from 'pinia';
import { computed, onScopeDispose, ref } from 'vue';
import { useToast } from '@/composables/useToast';
import {
  ensureLocaleLoaded,
  getLocaleDir,
  i18n,
  isLocaleLoaded,
  normalizeLocale,
  toBcp47Locale,
  type AppLocale,
} from '@/i18n';
import {
  DEFAULT_FONT_KEY,
  loadAndApplyFont,
  normalizeFontKey,
  type FontKey,
} from '@/platform/fontLoader';
import { hostBridge, isMiniProgramEnv } from '@/platform/host';
import { useAuthStore } from '@/stores/auth';
import {
  DEFAULT_BRAND_COLOR,
  DEFAULT_THEME_MODE,
  getBrandHex,
  normalizeBrandColor,
  normalizeThemeMode,
  type BrandColorKey,
  type ThemeMode,
} from '@/styles/themes';
import {
  clearWallpaperDataUrl,
  compressWallpaperFile,
  loadWallpaperDataUrlSync,
  saveWallpaperDataUrl,
  type WallpaperErrorCode,
} from '@/utils/wallpaperStore';
import {
  normalizeAccountScope,
  readAccountSection,
  removeAccountSection,
  writeAccountSection,
} from '@/platform/localDataStore';

interface SettingsSnapshot {
  theme: ThemeMode;
  color: BrandColorKey;
  font: FontKey;
  language: AppLocale;
  autoUpdate: boolean;
  showWeekend: boolean;
  showTeacher: boolean;
  showGridLines: boolean;
  showSectionTime: boolean;
  largeSection: boolean;
  watermarkEnabled: boolean;
  watermark: string;
  watermarkOpacity: number;
  wallpaperEnabled: boolean;
  wallpaperOpacity: number;
  wallpaperBlur: number;
}

const DEFAULT_SNAPSHOT: SettingsSnapshot = {
  theme: DEFAULT_THEME_MODE,
  color: DEFAULT_BRAND_COLOR,
  font: DEFAULT_FONT_KEY,
  language: 'zh-cn',
  autoUpdate: false,
  showWeekend: true,
  showTeacher: true,
  showGridLines: true,
  showSectionTime: true,
  largeSection: true,
  watermarkEnabled: true,
  watermark: '',
  watermarkOpacity: 15,
  wallpaperEnabled: false,
  wallpaperOpacity: 25,
  wallpaperBlur: 25,
};

function clampInt(raw: unknown, defaultVal: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return defaultVal;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function readSnapshot(scope: string): SettingsSnapshot {
  try {
    const parsed = readAccountSection<Partial<SettingsSnapshot> | null>(scope, 'settings', null);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SNAPSHOT };
    return {
      theme: normalizeThemeMode(typeof parsed.theme === 'string' ? parsed.theme : DEFAULT_THEME_MODE),
      color: normalizeBrandColor(
        typeof parsed.color === 'string' ? parsed.color : DEFAULT_BRAND_COLOR
      ),
      font: normalizeFontKey(typeof parsed.font === 'string' ? parsed.font : DEFAULT_FONT_KEY),
      language: normalizeLocale(typeof parsed.language === 'string' ? parsed.language : 'zh-cn'),
      autoUpdate: Boolean(parsed.autoUpdate ?? DEFAULT_SNAPSHOT.autoUpdate),
      showWeekend: Boolean(parsed.showWeekend ?? DEFAULT_SNAPSHOT.showWeekend),
      showTeacher: Boolean(parsed.showTeacher ?? DEFAULT_SNAPSHOT.showTeacher),
      showGridLines: Boolean(parsed.showGridLines ?? DEFAULT_SNAPSHOT.showGridLines),
      showSectionTime: Boolean(parsed.showSectionTime ?? DEFAULT_SNAPSHOT.showSectionTime),
      largeSection: Boolean(parsed.largeSection ?? DEFAULT_SNAPSHOT.largeSection),
      watermarkEnabled: Boolean(parsed.watermarkEnabled ?? DEFAULT_SNAPSHOT.watermarkEnabled),
      watermark: typeof parsed.watermark === 'string' ? parsed.watermark : '',
      watermarkOpacity: clampInt(parsed.watermarkOpacity, DEFAULT_SNAPSHOT.watermarkOpacity, 1, 30),
      wallpaperEnabled: Boolean(parsed.wallpaperEnabled ?? DEFAULT_SNAPSHOT.wallpaperEnabled),
      wallpaperOpacity: clampInt(
        parsed.wallpaperOpacity,
        DEFAULT_SNAPSHOT.wallpaperOpacity,
        0,
        100
      ),
      wallpaperBlur: clampInt(parsed.wallpaperBlur, DEFAULT_SNAPSHOT.wallpaperBlur, 0, 100),
    };
  } catch {
    return { ...DEFAULT_SNAPSHOT };
  }
}

function writeSnapshot(scope: string, snapshot: SettingsSnapshot): void {
  writeAccountSection(scope, 'settings', snapshot);
}

const THEME_OVERLAY_COVER_MS = 180;
const THEME_OVERLAY_MIN_MS = 1000;
const THEME_OVERLAY_EXIT_MS = 240;
const THEME_SWITCH_TIMEOUT_MS = 10_000;

type ThemeSwitchTask = (nextResolved: 'light' | 'dark') => void | Promise<void>;

interface ThemeTransitionState {
  active: boolean;
  closing: boolean;
  seq: number;
  to: 'light' | 'dark';
}

let cancelGlobalThemeTransition: (() => void) | null = null;

export const useSettingsStore = defineStore('settings', () => {
  cancelGlobalThemeTransition?.();
  cancelGlobalThemeTransition = null;

  const authStore = useAuthStore();
  const activeScope = ref<string>(normalizeAccountScope(authStore.activeAccountId));
  const initialSnapshot = readSnapshot(activeScope.value);

  const theme = ref<ThemeMode>(initialSnapshot.theme);
  const systemIsDark = ref<boolean>(
    typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
      : false
  );
  const color = ref<BrandColorKey>(initialSnapshot.color);
  const font = ref<FontKey>(initialSnapshot.font);
  const language = ref<AppLocale>(initialSnapshot.language);

  const autoUpdate = ref<boolean>(initialSnapshot.autoUpdate);
  const showWeekend = ref<boolean>(initialSnapshot.showWeekend);
  const showTeacher = ref<boolean>(initialSnapshot.showTeacher);
  const showGridLines = ref<boolean>(initialSnapshot.showGridLines);
  const showSectionTime = ref<boolean>(initialSnapshot.showSectionTime);
  const largeSection = ref<boolean>(initialSnapshot.largeSection);
  const watermarkEnabled = ref<boolean>(initialSnapshot.watermarkEnabled);
  const watermark = ref<string>(initialSnapshot.watermark);
  const watermarkOpacity = ref<number>(initialSnapshot.watermarkOpacity);

  const fontLoading = ref<boolean>(false);
  const fontLoadFailed = ref<boolean>(false);

  let wallpaperHydratedScope = initialSnapshot.wallpaperEnabled ? activeScope.value : '';
  const wallpaperEnabled = ref<boolean>(initialSnapshot.wallpaperEnabled);
  const wallpaperUrl = ref<string>(
    initialSnapshot.wallpaperEnabled ? loadWallpaperDataUrlSync(activeScope.value) : ''
  );
  const wallpaperLoading = ref<boolean>(false);
  const wallpaperOpacity = ref<number>(initialSnapshot.wallpaperOpacity);
  const wallpaperBlur = ref<number>(initialSnapshot.wallpaperBlur);
  const hasWallpaper = computed<boolean>(() => Boolean(wallpaperUrl.value));
  const isWallpaperActive = computed<boolean>(
    () => wallpaperEnabled.value && Boolean(wallpaperUrl.value)
  );
  let wallpaperSeq = 0;
  let fontSeq = 0;

  const resolvedTheme = computed<'light' | 'dark'>(() => {
    if (theme.value === 'dark') return 'dark';
    if (theme.value === 'light') return 'light';
    return systemIsDark.value ? 'dark' : 'light';
  });

  const brandHex = computed<string>(() => getBrandHex(color.value));

  let mediaQueryBound = false;
  let coverTimer: number | null = null;
  let minDurationTimer: number | null = null;
  let switchTimeoutTimer: number | null = null;
  let exitTimer: number | null = null;
  let paintRafIds: number[] = [];
  const themeSwitchTasks = new Set<ThemeSwitchTask>();

  const appliedTheme = ref<'light' | 'dark'>(resolvedTheme.value);

  const themeTransition = ref<ThemeTransitionState>({
    active: false,
    closing: false,
    seq: 0,
    to: resolvedTheme.value,
  });

  function persistCurrent(): void {
    writeSnapshot(activeScope.value, {
      theme: theme.value,
      color: color.value,
      font: font.value,
      language: language.value,
      autoUpdate: autoUpdate.value,
      showWeekend: showWeekend.value,
      showTeacher: showTeacher.value,
      showGridLines: showGridLines.value,
      showSectionTime: showSectionTime.value,
      largeSection: largeSection.value,
      watermarkEnabled: watermarkEnabled.value,
      watermark: watermark.value,
      watermarkOpacity: watermarkOpacity.value,
      wallpaperEnabled: wallpaperEnabled.value,
      wallpaperOpacity: wallpaperOpacity.value,
      wallpaperBlur: wallpaperBlur.value,
    });
  }

  function applySnapshotRefs(snapshot: SettingsSnapshot): void {
    theme.value = snapshot.theme;
    color.value = snapshot.color;
    font.value = snapshot.font;
    language.value = snapshot.language;
    autoUpdate.value = snapshot.autoUpdate;
    showWeekend.value = snapshot.showWeekend;
    showTeacher.value = snapshot.showTeacher;
    showGridLines.value = snapshot.showGridLines;
    showSectionTime.value = snapshot.showSectionTime;
    largeSection.value = snapshot.largeSection;
    watermarkEnabled.value = snapshot.watermarkEnabled;
    watermark.value = snapshot.watermark;
    watermarkOpacity.value = snapshot.watermarkOpacity;
    wallpaperEnabled.value = snapshot.wallpaperEnabled;
    wallpaperOpacity.value = snapshot.wallpaperOpacity;
    wallpaperBlur.value = snapshot.wallpaperBlur;
  }

  function clearPaintFrames(): void {
    if (typeof cancelAnimationFrame === 'function') {
      for (const id of paintRafIds) {
        cancelAnimationFrame(id);
      }
    }
    paintRafIds = [];
  }

  function clearTransitionTimers(): void {
    clearPaintFrames();
    if (typeof window === 'undefined') return;
    if (coverTimer !== null) {
      window.clearTimeout(coverTimer);
      coverTimer = null;
    }
    if (minDurationTimer !== null) {
      window.clearTimeout(minDurationTimer);
      minDurationTimer = null;
    }
    if (switchTimeoutTimer !== null) {
      window.clearTimeout(switchTimeoutTimer);
      switchTimeoutTimer = null;
    }
    if (exitTimer !== null) {
      window.clearTimeout(exitTimer);
      exitTimer = null;
    }
  }

  let currentCancelToken: (() => void) | null = null;

  function cancelActiveTransition(resetToTheme = resolvedTheme.value): void {
    clearTransitionTimers();
    if (currentCancelToken && cancelGlobalThemeTransition === currentCancelToken) {
      cancelGlobalThemeTransition = null;
    }
    currentCancelToken = null;
    themeTransition.value = {
      active: false,
      closing: false,
      seq: themeTransition.value.seq + 1,
      to: resetToTheme,
    };
  }

  function waitPaintFrames(frames = 2): Promise<void> {
    if (typeof requestAnimationFrame !== 'function' || frames <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let remaining = frames;
      const step = () => {
        remaining -= 1;
        if (remaining <= 0) {
          resolve();
          return;
        }
        const id = requestAnimationFrame(step);
        paintRafIds.push(id);
      };
      const firstId = requestAnimationFrame(step);
      paintRafIds.push(firstId);
    });
  }

  function registerThemeSwitchTask(task: ThemeSwitchTask): () => void {
    themeSwitchTasks.add(task);
    return () => {
      themeSwitchTasks.delete(task);
    };
  }

  function syncThemeColorMeta(resolved: 'light' | 'dark'): void {
    if (typeof document === 'undefined') return;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', resolved === 'dark' ? '#000000' : '#ffffff');
    }
  }

  function pushAppearanceToHost(animated = false): void {
    hostBridge.syncAppearance({
      language: language.value,
      themeMode: theme.value,
      effectiveDark: resolvedTheme.value === 'dark',
      brandHex: brandHex.value,
      title: i18n.global.t('app.title'),
      animated,
    });
  }

  function applyDomTheme(animated = false): void {
    appliedTheme.value = resolvedTheme.value;
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = resolvedTheme.value;
      document.documentElement.dataset.themeMode = theme.value;
    }
    syncThemeColorMeta(resolvedTheme.value);
    pushAppearanceToHost(animated);
  }

  function applyDomThemeAnimated(
    prevTheme: ThemeMode,
    prevResolved: 'light' | 'dark',
    nextMode: ThemeMode,
    nextResolved: 'light' | 'dark'
  ): void {
    cancelGlobalThemeTransition?.();
    cancelActiveTransition(prevResolved);
    if (
      typeof document === 'undefined' ||
      typeof window === 'undefined' ||
      prevResolved === nextResolved ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      isMiniProgramEnv()
    ) {
      themeTransition.value = {
        active: false,
        closing: false,
        seq: themeTransition.value.seq + 1,
        to: nextResolved,
      };
      applyDomTheme(prevResolved !== nextResolved && isMiniProgramEnv());
      return;
    }

    const nextSeq = themeTransition.value.seq + 1;
    const cancelToken = () => {
      if (themeTransition.value.active && themeTransition.value.seq === nextSeq) {
        cancelActiveTransition();
      }
    };
    currentCancelToken = cancelToken;
    cancelGlobalThemeTransition = cancelToken;

    themeTransition.value = {
      active: true,
      closing: false,
      seq: nextSeq,
      to: nextResolved,
    };

    let minDurationReached = false;
    let outcome: 'pending' | 'success' | 'failed' = 'pending';

    const isCurrent = () =>
      themeTransition.value.active &&
      themeTransition.value.seq === nextSeq &&
      !themeTransition.value.closing;

    const rollbackTheme = () => {
      theme.value = prevTheme;
      persistCurrent();
      applyDomTheme(false);
    };

    const showFailureToast = () => {
      const msg = i18n.global.t('mine.appearance.themeSwitchFailed');
      useToast().error(msg);
    };

    const beginClose = () => {
      if (!isCurrent()) return;
      if (!minDurationReached || outcome === 'pending') return;

      const didFail = outcome === 'failed';
      clearTransitionTimers();
      themeTransition.value = {
        ...themeTransition.value,
        closing: true,
      };

      exitTimer = window.setTimeout(() => {
        exitTimer = null;
        if (cancelGlobalThemeTransition === cancelToken) {
          cancelGlobalThemeTransition = null;
        }
        if (currentCancelToken === cancelToken) {
          currentCancelToken = null;
        }
        if (!themeTransition.value.active || themeTransition.value.seq !== nextSeq) return;
        themeTransition.value = {
          ...themeTransition.value,
          active: false,
          closing: false,
        };
        if (didFail) {
          showFailureToast();
        }
      }, THEME_OVERLAY_EXIT_MS);
    };

    minDurationTimer = window.setTimeout(() => {
      minDurationTimer = null;
      if (!isCurrent()) return;
      minDurationReached = true;
      beginClose();
    }, THEME_OVERLAY_MIN_MS);

    switchTimeoutTimer = window.setTimeout(() => {
      switchTimeoutTimer = null;
      if (!isCurrent() || outcome !== 'pending') return;
      outcome = 'failed';
      minDurationReached = true;
      rollbackTheme();
      beginClose();
    }, THEME_SWITCH_TIMEOUT_MS);

    coverTimer = window.setTimeout(() => {
      coverTimer = null;
      if (!isCurrent()) return;
      void (async () => {
        try {
          appliedTheme.value = nextResolved;
          document.documentElement.dataset.theme = nextResolved;
          document.documentElement.dataset.themeMode = nextMode;
          syncThemeColorMeta(nextResolved);
          pushAppearanceToHost(true);

          if (document.documentElement.dataset.theme !== nextResolved) {
            throw new Error('Theme DOM attribute mismatch');
          }

          if (themeSwitchTasks.size > 0) {
            await Promise.all(
              Array.from(themeSwitchTasks).map((task) => Promise.resolve(task(nextResolved)))
            );
          }

          await waitPaintFrames(2);

          if (!isCurrent()) return;
          if (document.documentElement.dataset.theme !== nextResolved) {
            throw new Error('Theme DOM state reverted unexpectedly');
          }
          outcome = 'success';
          beginClose();
        } catch {
          if (!isCurrent() || outcome === 'failed') return;
          outcome = 'failed';
          rollbackTheme();
          beginClose();
        }
      })();
    }, THEME_OVERLAY_COVER_MS);
  }

  function applyDomColor(): void {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.dataset.brand = color.value;
      root.style.setProperty('--brand', brandHex.value);
    }
    pushAppearanceToHost(false);
  }

  function applyDomLanguage(): void {
    const target = language.value;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = toBcp47Locale(target);
      document.documentElement.dir = getLocaleDir(target);
    }
    if (isLocaleLoaded(target)) {
      i18n.global.locale.value = target;
      if (typeof document !== 'undefined') {
        document.title = i18n.global.t('app.title');
      }
      pushAppearanceToHost(false);
      return;
    }
    void ensureLocaleLoaded(target).then(() => {
      if (language.value === target) {
        i18n.global.locale.value = target;
        if (typeof document !== 'undefined') {
          document.title = i18n.global.t('app.title');
        }
        pushAppearanceToHost(false);
      }
    });
  }

  let removeMediaQueryListener: (() => void) | null = null;

  function bindSystemThemeWatcher(): void {
    if (mediaQueryBound || typeof window === 'undefined' || !window.matchMedia) return;
    mediaQueryBound = true;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      const prev = resolvedTheme.value;
      systemIsDark.value = e.matches;
      const next = resolvedTheme.value;
      if (prev !== next) {
        cancelActiveTransition(next);
        applyDomTheme();
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      removeMediaQueryListener = () => mq.removeEventListener('change', onChange);
    }
  }

  onScopeDispose(() => {
    cancelActiveTransition();
    themeSwitchTasks.clear();
    removeMediaQueryListener?.();
    removeMediaQueryListener = null;
    mediaQueryBound = false;
  });

  function ensureWallpaperHydrated(): void {
    const scope = activeScope.value;
    if (wallpaperHydratedScope === scope) return;
    wallpaperHydratedScope = scope;
    wallpaperUrl.value = loadWallpaperDataUrlSync(scope);
  }

  function init(): void {
    bindSystemThemeWatcher();
    applyDomTheme();
    applyDomColor();
    applyDomLanguage();
    void applyFontKey(font.value, { deferNetworkMs: 400 });
  }

  async function applyFontKey(next: FontKey, opts?: { deferNetworkMs?: number }): Promise<void> {
    const seq = ++fontSeq;
    fontLoading.value = next !== 'system';
    fontLoadFailed.value = false;
    const ok = await loadAndApplyFont(next, opts);
    if (seq === fontSeq) {
      fontLoading.value = false;
      fontLoadFailed.value = !ok;
    }
  }

  function loadForAccount(accountId: string): void {
    const nextScope = normalizeAccountScope(accountId);
    activeScope.value = nextScope;
    applySnapshotRefs(readSnapshot(nextScope));

    wallpaperSeq += 1;
    wallpaperLoading.value = false;
    if (wallpaperEnabled.value) {
      wallpaperHydratedScope = nextScope;
      wallpaperUrl.value = loadWallpaperDataUrlSync(nextScope);
    } else {
      wallpaperHydratedScope = '';
      wallpaperUrl.value = '';
    }

    cancelActiveTransition();
    applyDomTheme();
    applyDomColor();
    applyDomLanguage();
    void applyFontKey(font.value);
  }

  function setTheme(next: ThemeMode): void {
    if (themeTransition.value.active) return;
    const prevTheme = theme.value;
    const prevResolved = resolvedTheme.value;
    const normalized = normalizeThemeMode(next);
    theme.value = normalized;
    persistCurrent();
    const nextResolved = resolvedTheme.value;
    applyDomThemeAnimated(prevTheme, prevResolved, normalized, nextResolved);
  }

  function setColor(next: BrandColorKey): void {
    const normalized = normalizeBrandColor(next);
    color.value = normalized;
    persistCurrent();
    applyDomColor();
  }

  async function setFont(next: FontKey): Promise<void> {
    const normalized = normalizeFontKey(next);
    font.value = normalized;
    persistCurrent();
    await applyFontKey(normalized);
  }

  function setLanguage(next: AppLocale): void {
    const normalized = normalizeLocale(next);
    language.value = normalized;
    persistCurrent();
    applyDomLanguage();
  }

  function setAutoUpdate(val: boolean): void {
    autoUpdate.value = val;
    persistCurrent();
  }

  function setShowWeekend(val: boolean): void {
    showWeekend.value = val;
    persistCurrent();
  }

  function setShowTeacher(val: boolean): void {
    showTeacher.value = val;
    persistCurrent();
  }

  function setShowGridLines(val: boolean): void {
    showGridLines.value = val;
    persistCurrent();
  }

  function setShowSectionTime(val: boolean): void {
    showSectionTime.value = val;
    persistCurrent();
  }

  function setLargeSection(val: boolean): void {
    largeSection.value = val;
    persistCurrent();
  }

  function setWatermarkEnabled(val: boolean): void {
    watermarkEnabled.value = val;
    persistCurrent();
  }

  function setWatermark(val: string): void {
    watermark.value = val;
    persistCurrent();
  }

  function setWatermarkOpacity(val: number): void {
    const clamped = Math.min(30, Math.max(1, Math.round(val)));
    watermarkOpacity.value = clamped;
    persistCurrent();
  }

  function setWallpaperEnabled(val: boolean): void {
    if (val) {
      ensureWallpaperHydrated();
    }
    wallpaperEnabled.value = val;
    persistCurrent();
  }

  async function setWallpaperFile(
    file: File
  ): Promise<{ ok: true } | { ok: false; reason: WallpaperErrorCode }> {
    wallpaperLoading.value = true;
    const seq = ++wallpaperSeq;
    const scope = activeScope.value;
    try {
      let dataUrl: string;
      try {
        dataUrl = await compressWallpaperFile(file);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        const reason: WallpaperErrorCode =
          msg === 'INVALID_TYPE' || msg === 'FILE_TOO_LARGE' ? msg : 'SAVE_FAILED';
        return { ok: false, reason };
      }

      if (seq !== wallpaperSeq || scope !== activeScope.value) {
        return { ok: false, reason: 'SAVE_FAILED' };
      }

      const saved = await saveWallpaperDataUrl(dataUrl, scope);
      if (!saved) {
        return { ok: false, reason: 'SAVE_FAILED' };
      }
      if (seq !== wallpaperSeq || scope !== activeScope.value) {
        return { ok: false, reason: 'SAVE_FAILED' };
      }
      wallpaperHydratedScope = scope;
      wallpaperUrl.value = dataUrl;
      wallpaperEnabled.value = true;
      persistCurrent();
      return { ok: true };
    } finally {
      if (seq === wallpaperSeq && scope === activeScope.value) {
        wallpaperLoading.value = false;
      }
    }
  }

  async function clearWallpaper(): Promise<void> {
    wallpaperSeq += 1;
    wallpaperLoading.value = false;
    const scope = activeScope.value;
    wallpaperHydratedScope = scope;
    wallpaperUrl.value = '';
    await clearWallpaperDataUrl(scope);
  }

  function setWallpaperOpacity(val: number): void {
    const clamped = Math.min(100, Math.max(0, Math.round(val)));
    wallpaperOpacity.value = clamped;
    persistCurrent();
  }

  function setWallpaperBlur(val: number): void {
    const clamped = Math.min(100, Math.max(0, Math.round(val)));
    wallpaperBlur.value = clamped;
    persistCurrent();
  }

  async function resetAll(): Promise<void> {
    const scope = activeScope.value;
    removeAccountSection(scope, 'settings');

    const prevTheme = theme.value;
    const prevResolved = resolvedTheme.value;
    applySnapshotRefs({ ...DEFAULT_SNAPSHOT });

    applyDomThemeAnimated(prevTheme, prevResolved, theme.value, resolvedTheme.value);
    applyDomColor();
    applyDomLanguage();
    await applyFontKey(DEFAULT_FONT_KEY);
  }

  return {
    theme,
    resolvedTheme,
    appliedTheme,
    color,
    font,
    language,
    autoUpdate,
    showWeekend,
    showTeacher,
    showGridLines,
    showSectionTime,
    largeSection,
    watermarkEnabled,
    watermark,
    watermarkOpacity,
    fontLoading,
    fontLoadFailed,
    wallpaperEnabled,
    wallpaperUrl,
    wallpaperLoading,
    wallpaperOpacity,
    wallpaperBlur,
    hasWallpaper,
    isWallpaperActive,
    brandHex,
    themeTransition,
    registerThemeSwitchTask,
    init,
    loadForAccount,
    ensureWallpaperHydrated,
    setTheme,
    setColor,
    setFont,
    setLanguage,
    setAutoUpdate,
    setShowWeekend,
    setShowTeacher,
    setShowGridLines,
    setShowSectionTime,
    setLargeSection,
    setWatermarkEnabled,
    setWatermark,
    setWatermarkOpacity,
    setWallpaperEnabled,
    setWallpaperFile,
    clearWallpaper,
    setWallpaperOpacity,
    setWallpaperBlur,
    resetAll,
  };
});
