import type { App } from 'vue';

const CHUNK_RELOAD_STORAGE_KEY = 'xykcb:chunk-reload:v1';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

interface ChunkRecoveryNavigator {
  assign: (url: string) => void;
  reload: () => void;
}

let pendingTargetFullPath = '';
let pendingAppUpdate = false;
let reloadTriggeredInSession = false;
let listenersInstalled = false;
let testNavigator: ChunkRecoveryNavigator | null = null;
let onPreloadErrorHandler: ((event: Event) => void) | null = null;
let onUnhandledRejectionHandler: ((event: PromiseRejectionEvent) => void) | null = null;

function extractErrorText(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return `${err.name} ${err.message}`;
  if (err && typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown };
    const name = typeof rec.name === 'string' ? rec.name : '';
    const message = typeof rec.message === 'string' ? rec.message : '';
    return `${name} ${message}`.trim();
  }
  return '';
}

export function isChunkLoadError(err: unknown): boolean {
  const msg = extractErrorText(err).toLowerCase();
  if (!msg) return false;
  if (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('unable to preload css') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror')
  ) {
    return true;
  }
  return (
    msg.includes('expected a javascript') &&
    (msg.includes('module script') || msg.includes('mime type of "text/html"'))
  );
}

export function setPendingChunkRecoveryTarget(fullPath: string): void {
  pendingTargetFullPath = typeof fullPath === 'string' ? fullPath.trim() : '';
}

export function getPendingChunkRecoveryTarget(): string {
  return pendingTargetFullPath;
}

export function markPendingAppUpdate(): void {
  pendingAppUpdate = true;
}

export function hasPendingAppUpdate(): boolean {
  return pendingAppUpdate;
}

export function consumePendingAppUpdateAndNavigate(targetFullPath: string): boolean {
  if (!pendingAppUpdate || typeof window === 'undefined' || reloadTriggeredInSession) {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  const safeTarget = resolveSafeRelativeTarget(targetFullPath);
  if (!safeTarget) {
    return false;
  }

  const now = Date.now();
  const lastAt = readLastReloadAt();
  if (lastAt > 0 && now - lastAt < CHUNK_RELOAD_COOLDOWN_MS) {
    pendingAppUpdate = false;
    return false;
  }

  pendingAppUpdate = false;
  reloadTriggeredInSession = true;
  writeLastReloadAt(now);

  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const nav = testNavigator ?? {
    assign: (url: string) => window.location.assign(url),
    reload: () => window.location.reload(),
  };

  if (safeTarget !== currentUrl) {
    nav.assign(safeTarget);
  } else {
    nav.reload();
  }
  return true;
}

function readLastReloadAt(): number {
  try {
    const raw = window.sessionStorage?.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeLastReloadAt(ts: number): void {
  try {
    window.sessionStorage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(ts));
  } catch {
    // ignore restricted WebView storage
  }
}

function resolveSafeRelativeTarget(raw?: string): string {
  const candidate = (raw || pendingTargetFullPath || '').trim();
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) {
    return '';
  }
  return candidate;
}

export function recoverFromChunkError(targetFullPath?: string): boolean {
  if (typeof window === 'undefined') return false;
  if (reloadTriggeredInSession) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const now = Date.now();
  const lastAt = readLastReloadAt();
  if (lastAt > 0 && now - lastAt < CHUNK_RELOAD_COOLDOWN_MS) {
    return false;
  }

  reloadTriggeredInSession = true;
  writeLastReloadAt(now);

  const safeTarget = resolveSafeRelativeTarget(targetFullPath);
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const nav = testNavigator ?? {
    assign: (url: string) => window.location.assign(url),
    reload: () => window.location.reload(),
  };

  if (safeTarget && safeTarget !== currentUrl) {
    nav.assign(safeTarget);
  } else {
    nav.reload();
  }
  return true;
}

export function installChunkErrorRecovery(app?: App): void {
  if (typeof window !== 'undefined' && !listenersInstalled) {
    listenersInstalled = true;

    onPreloadErrorHandler = (event: Event) => {
      if (recoverFromChunkError()) {
        event.preventDefault();
      }
    };

    onUnhandledRejectionHandler = (event: PromiseRejectionEvent) => {
      if (isChunkLoadError(event.reason) && recoverFromChunkError()) {
        event.preventDefault();
      }
    };

    window.addEventListener('vite:preloadError', onPreloadErrorHandler);
    window.addEventListener('unhandledrejection', onUnhandledRejectionHandler);
  }

  if (app) {
    const prevHandler = app.config.errorHandler;
    app.config.errorHandler = (err, instance, info) => {
      if (isChunkLoadError(err) && recoverFromChunkError()) {
        return;
      }
      if (typeof prevHandler === 'function') {
        prevHandler(err, instance, info);
        return;
      }
      console.error(err);
    };
  }
}

export function __setChunkRecoveryNavigatorForTest(nav: ChunkRecoveryNavigator | null): void {
  testNavigator = nav;
}

export function __resetChunkRecoveryForTest(): void {
  pendingTargetFullPath = '';
  pendingAppUpdate = false;
  reloadTriggeredInSession = false;
  testNavigator = null;
  if (typeof window !== 'undefined') {
    if (onPreloadErrorHandler) {
      window.removeEventListener('vite:preloadError', onPreloadErrorHandler);
      onPreloadErrorHandler = null;
    }
    if (onUnhandledRejectionHandler) {
      window.removeEventListener('unhandledrejection', onUnhandledRejectionHandler);
      onUnhandledRejectionHandler = null;
    }
  }
  listenersInstalled = false;
}
