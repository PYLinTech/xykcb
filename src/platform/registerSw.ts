import { markPendingAppUpdate } from '@/platform/chunkRecovery';

const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;

let initialized = false;
let activeRegistration: ServiceWorkerRegistration | null = null;
let lastUpdateCheckAt = 0;
let controllerChangeHandler: (() => void) | null = null;
let visibilityChangeHandler: (() => void) | null = null;

/**
 * Lazily register the production Service Worker after initial window load so
 * precaching never contends with first-screen API or asset requests, and check
 * for updates cleanly when returning to the foreground.
 */
export function registerServiceWorker(options?: { force?: boolean; delayMs?: number }): void {
  if (
    (!options?.force && !import.meta.env.PROD) ||
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    initialized
  ) {
    return;
  }

  initialized = true;
  let hasKnownController = Boolean(navigator.serviceWorker.controller);

  controllerChangeHandler = () => {
    if (!hasKnownController) {
      hasKnownController = true;
      return;
    }
    markPendingAppUpdate();
  };
  navigator.serviceWorker.addEventListener('controllerchange', controllerChangeHandler);

  visibilityChangeHandler = () => {
    if (document.visibilityState !== 'visible' || !activeRegistration) return;
    const now = Date.now();
    if (now - lastUpdateCheckAt < UPDATE_CHECK_INTERVAL_MS) return;
    lastUpdateCheckAt = now;
    void activeRegistration.update().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', visibilityChangeHandler);

  const performRegister = () => {
    void navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        activeRegistration = reg;
        lastUpdateCheckAt = Date.now();
      })
      .catch(() => undefined);
  };

  if (options?.delayMs === 0) {
    performRegister();
    return;
  }

  const delay = options?.delayMs ?? 1200;
  const scheduleRegister = () => {
    const start = () => {
      window.setTimeout(performRegister, delay);
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => start(), { timeout: 2500 });
    } else {
      start();
    }
  };

  if (document.readyState === 'complete') {
    scheduleRegister();
  } else {
    window.addEventListener('load', scheduleRegister, { once: true });
  }
}

export function __resetRegisterSwForTest(): void {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && controllerChangeHandler) {
    navigator.serviceWorker.removeEventListener('controllerchange', controllerChangeHandler);
  }
  if (typeof document !== 'undefined' && visibilityChangeHandler) {
    document.removeEventListener('visibilitychange', visibilityChangeHandler);
  }
  initialized = false;
  activeRegistration = null;
  lastUpdateCheckAt = 0;
  controllerChangeHandler = null;
  visibilityChangeHandler = null;
}
