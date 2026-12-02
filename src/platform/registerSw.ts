/**
 * Lazily register the production Service Worker after initial window load so
 * precaching never contends with first-screen API or asset requests.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  const scheduleRegister = () => {
    const start = () => {
      window.setTimeout(() => {
        void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
      }, 1200);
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
