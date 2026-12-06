import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetChunkRecoveryForTest,
  __setChunkRecoveryNavigatorForTest,
  consumePendingAppUpdateAndNavigate,
  hasPendingAppUpdate,
  installChunkErrorRecovery,
  isChunkLoadError,
  markPendingAppUpdate,
  recoverFromChunkError,
  setPendingChunkRecoveryTarget,
} from '@/platform/chunkRecovery';
import { __resetRegisterSwForTest, registerServiceWorker } from '@/platform/registerSw';
import { serviceWorkerPlugin } from '../../build/serviceWorkerPlugin';

function ensureSessionStorageMock(): void {
  if (typeof window.sessionStorage?.getItem === 'function') return;
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'sessionStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

describe('chunkRecovery & serviceWorkerPlugin', () => {
  beforeEach(() => {
    ensureSessionStorageMock();
    window.sessionStorage.clear();
    __resetRegisterSwForTest();
    __resetChunkRecoveryForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    __resetRegisterSwForTest();
    __resetChunkRecoveryForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('identifies cross-browser dynamic chunk errors without catching normal errors', () => {
    expect(
      isChunkLoadError(
        new TypeError('Failed to fetch dynamically imported module: https://xykcb.pylin.cn/assets/MineView-abc.js')
      )
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/LoginView-abc.css'))).toBe(
      true
    );
    expect(
      isChunkLoadError(
        new Error(
          'Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".'
        )
      )
    ).toBe(true);
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 12 failed' })).toBe(
      true
    );

    expect(isChunkLoadError(new Error('Network request timeout'))).toBe(false);
    expect(isChunkLoadError(new TypeError('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError('')).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('navigates to pending target path on chunk error and enforces 15s reload cooldown', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T04:20:00Z'));

    const assign = vi.fn();
    const reload = vi.fn();
    __setChunkRecoveryNavigatorForTest({ assign, reload });

    setPendingChunkRecoveryTarget('/mine/accounts');
    expect(recoverFromChunkError()).toBe(true);
    expect(assign).toHaveBeenCalledWith('/mine/accounts');
    expect(reload).not.toHaveBeenCalled();

    // Immediate second call in same session is suppressed
    expect(recoverFromChunkError('/features/grades')).toBe(false);

    // Even after simulated page reload (new JS runtime state), 15s sessionStorage cooldown suppresses loops
    __resetChunkRecoveryForTest();
    __setChunkRecoveryNavigatorForTest({ assign, reload });
    vi.setSystemTime(new Date('2026-12-07T04:20:05Z'));
    expect(recoverFromChunkError('/features/grades')).toBe(false);

    // After cooldown expires, recovery works again and reloads when target equals current URL
    vi.setSystemTime(new Date('2026-12-07T04:20:16Z'));
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    expect(recoverFromChunkError(currentUrl)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('skips recovery when offline and rejects unsafe protocol-relative targets', () => {
    const assign = vi.fn();
    const reload = vi.fn();
    __setChunkRecoveryNavigatorForTest({ assign, reload });

    vi.stubGlobal('navigator', { ...window.navigator, onLine: false });
    expect(recoverFromChunkError('/mine')).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    vi.stubGlobal('navigator', { ...window.navigator, onLine: true });
    expect(recoverFromChunkError('//evil.example/phish')).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('installs listeners for vite:preloadError, unhandledrejection, and app.config.errorHandler', () => {
    const assign = vi.fn();
    const reload = vi.fn();
    __setChunkRecoveryNavigatorForTest({ assign, reload });

    const prevHandler = vi.fn();
    const app = createApp({ template: '<div />' });
    app.config.errorHandler = prevHandler;

    setPendingChunkRecoveryTarget('/features/duty');
    installChunkErrorRecovery(app);

    // 1. vite:preloadError triggers navigation and calls preventDefault()
    const preloadEv = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(preloadEv);
    expect(preloadEv.defaultPrevented).toBe(true);
    expect(assign).toHaveBeenCalledWith('/features/duty');

    // 2. Normal Vue errors still delegate to previous errorHandler
    app.config.errorHandler?.(new Error('ordinary runtime bug'), null, 'render');
    expect(prevHandler).toHaveBeenCalledTimes(1);

    // 3. After reset + cooldown expiry, unhandledrejection with chunk error triggers reload
    __resetChunkRecoveryForTest();
    window.sessionStorage.clear();
    __setChunkRecoveryNavigatorForTest({ assign, reload });
    installChunkErrorRecovery(app);
    const rejEv = new Event('unhandledrejection', { cancelable: true });
    Object.defineProperty(rejEv, 'reason', {
      value: new TypeError('Failed to fetch dynamically imported module: /assets/MineView-old.js'),
    });
    window.dispatchEvent(rejEv);
    expect(rejEv.defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('generates sw.js with dual shell/asset caches, 1200ms non-aborting race navigation, and strict asset guards', () => {
    const plugin = serviceWorkerPlugin();
    const emitted: Array<{ fileName: string; source: string }> = [];
    const hook = plugin.generateBundle as unknown as (
      this: { emitFile: (f: { type: string; fileName: string; source: string }) => void },
      options: Record<string, unknown>,
      bundle: Record<string, unknown>
    ) => void;

    hook.call(
      {
        emitFile: (file) => emitted.push({ fileName: file.fileName, source: file.source }),
      },
      {},
      {
        'index.html': { type: 'asset', source: '<html><script src="/assets/index-123.js"></script></html>' },
        'assets/index-123.js': {
          type: 'chunk',
          fileName: 'assets/index-123.js',
          isEntry: true,
          imports: [],
        },
      }
    );

    const sw = emitted.find((e) => e.fileName === 'sw.js');
    expect(sw).toBeTruthy();
    const code = sw!.source;

    // Dual-bucket caches & LRU/FIFO trim cap
    expect(code).toContain("const SHELL_CACHE_PREFIX = 'xykcb-shell-';");
    expect(code).toContain("const ASSET_CACHE = 'xykcb-assets-v1';");
    expect(code).toContain('const MAX_ASSET_ENTRIES = 120;');
    expect(code).toContain('trimAssetCache');

    // Navigation races fresh network against 1200ms cache fallback without AbortController
    expect(code).toContain("fetch('/index.html'");
    expect(code).toContain('const NAV_NETWORK_TIMEOUT_MS = 1200;');
    expect(code).toContain('event.waitUntil(networkPromise);');
    expect(code).toContain('Promise.race');
    expect(code).not.toContain('AbortController');
    expect(code).toContain('isHtmlResponse(res)');

    // Asset caching refuses EdgeOne text/html fallback and returns 404 instead
    expect(code).toContain('isValidAssetResponse(url.pathname, res)');
    expect(code).toContain("return new Response('Asset not found', { status: 404");
  });

  it('consumes pending app updates safely on route transitions with offline and cooldown guards', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T04:30:00Z'));

    const assign = vi.fn();
    const reload = vi.fn();
    __setChunkRecoveryNavigatorForTest({ assign, reload });

    // Without pending flag -> no navigation
    expect(hasPendingAppUpdate()).toBe(false);
    expect(consumePendingAppUpdateAndNavigate('/mine/accounts')).toBe(false);

    // Offline keeps pending flag intact
    markPendingAppUpdate();
    expect(hasPendingAppUpdate()).toBe(true);
    vi.stubGlobal('navigator', { ...window.navigator, onLine: false });
    expect(consumePendingAppUpdateAndNavigate('/mine/accounts')).toBe(false);
    expect(hasPendingAppUpdate()).toBe(true);

    // Protocol-relative target rejected
    vi.stubGlobal('navigator', { ...window.navigator, onLine: true });
    expect(consumePendingAppUpdateAndNavigate('//evil.example/phish')).toBe(false);
    expect(hasPendingAppUpdate()).toBe(true);

    // Online + safe relative path navigates and clears pending flag
    expect(consumePendingAppUpdateAndNavigate('/mine/accounts')).toBe(true);
    expect(hasPendingAppUpdate()).toBe(false);
    expect(assign).toHaveBeenCalledWith('/mine/accounts');
    expect(reload).not.toHaveBeenCalled();

    // Even after simulated JS reset within 15s cooldown, cooldown suppresses repeat reload
    __resetChunkRecoveryForTest();
    __setChunkRecoveryNavigatorForTest({ assign, reload });
    markPendingAppUpdate();
    vi.setSystemTime(new Date('2026-12-07T04:30:05Z'));
    expect(consumePendingAppUpdateAndNavigate('/features/grades')).toBe(false);
    expect(hasPendingAppUpdate()).toBe(false);
  });

  it('registers SW with 5-minute foreground polling and marks pending update only on controller upgrade', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T05:00:00Z'));

    const update = vi.fn().mockResolvedValue(undefined);
    const register = vi.fn().mockResolvedValue({ update });
    const target = new EventTarget();
    let currentController: Record<string, unknown> | null = null;

    const mockSw = {
      get controller() {
        return currentController;
      },
      register,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    };
    vi.stubGlobal('navigator', { ...window.navigator, serviceWorker: mockSw });

    // Case 1: Fresh install (controller === null) ignores first controllerchange, catches second
    registerServiceWorker({ force: true, delayMs: 0 });
    expect(register).toHaveBeenCalledWith('/sw.js');
    await Promise.resolve();

    currentController = { state: 'activated' };
    target.dispatchEvent(new Event('controllerchange'));
    expect(hasPendingAppUpdate()).toBe(false);

    target.dispatchEvent(new Event('controllerchange'));
    expect(hasPendingAppUpdate()).toBe(true);

    // Visibility update check is throttled for 5 minutes
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    vi.setSystemTime(new Date('2026-12-07T05:02:00Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).not.toHaveBeenCalled();

    vi.setSystemTime(new Date('2026-12-07T05:05:01Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);

    // Case 2: Subsequent session already has a controller -> first controllerchange marks pending update
    __resetRegisterSwForTest();
    __resetChunkRecoveryForTest();
    registerServiceWorker({ force: true, delayMs: 0 });
    await Promise.resolve();

    target.dispatchEvent(new Event('controllerchange'));
    expect(hasPendingAppUpdate()).toBe(true);
  });

  it('configures EdgeOne edgeone.json to prevent caching SPA routes while keeping immutable assets', () => {
    const raw = readFileSync(resolve(process.cwd(), 'edgeone.json'), 'utf8');
    const config = JSON.parse(raw) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };

    const catchAllRule = config.headers.find((r) => r.source === '/*');
    expect(catchAllRule).toBeTruthy();
    const catchAllCache = catchAllRule!.headers.find((h) => h.key.toLowerCase() === 'cache-control');
    expect(catchAllCache?.value).toContain('no-store');

    const assetsRule = config.headers.find((r) => r.source === '/assets/*');
    expect(assetsRule).toBeTruthy();
    const assetsCache = assetsRule!.headers.find((h) => h.key.toLowerCase() === 'cache-control');
    expect(assetsCache?.value).toContain('immutable');
  });
});
