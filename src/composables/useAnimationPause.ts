import { computed, ref } from 'vue';

const tempPauseActive = ref(false);
let resumeTimer: ReturnType<typeof setTimeout> | null = null;
let resumeDeadline = 0;

export const isBackdropPaused = computed(() => tempPauseActive.value);

export function pauseBackdropTemporarily(durationMs = 420): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const target = now + Math.max(0, durationMs);
  tempPauseActive.value = true;
  if (target > resumeDeadline || resumeTimer === null) {
    resumeDeadline = target;
    if (resumeTimer !== null) {
      clearTimeout(resumeTimer);
    }
    resumeTimer = setTimeout(() => {
      resumeTimer = null;
      resumeDeadline = 0;
      tempPauseActive.value = false;
    }, Math.max(0, resumeDeadline - now));
  }
}

export function resetBackdropPauseForTest(): void {
  if (resumeTimer !== null) {
    clearTimeout(resumeTimer);
    resumeTimer = null;
  }
  resumeDeadline = 0;
  tempPauseActive.value = false;
}
