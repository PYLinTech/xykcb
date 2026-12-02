import { ref } from 'vue';

type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

const toasts = ref<ToastItem[]>([]);
let nextId = 1;
let dismissTimer: number | null = null;
let lastDuration = 2600;

function clearDismissTimer(): void {
  if (dismissTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(dismissTimer);
    dismissTimer = null;
  }
}

function scheduleDismiss(duration = lastDuration): void {
  clearDismissTimer();
  if (typeof window === 'undefined') return;
  dismissTimer = window.setTimeout(() => {
    dismissTimer = null;
    if (toasts.value.length > 0) {
      toasts.value = [];
    }
  }, duration);
}

export function useToast() {
  function show(message: string, tone: ToastTone = 'info', duration = 2600): void {
    const text = message.trim();
    if (!text) return;
    const id = nextId++;
    lastDuration = duration;
    toasts.value = [{ id, message: text, tone }];
    scheduleDismiss(duration);
  }

  function pauseDismiss(): void {
    clearDismissTimer();
  }

  function resumeDismiss(): void {
    if (toasts.value.length > 0) {
      scheduleDismiss(lastDuration);
    }
  }

  return {
    toasts,
    show,
    pauseDismiss,
    resumeDismiss,
    success: (msg: string, ms?: number) => show(msg, 'success', ms),
    error: (msg: string, ms?: number) => show(msg, 'error', ms),
  };
}
