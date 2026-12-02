import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue';

export function useDialogFocus(
  open: () => boolean,
  panelRef: Ref<HTMLElement | null>
): void {
  let previousFocus: HTMLElement | null = null;

  function restoreFocus(): void {
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
    previousFocus = null;
  }

  watch(
    open,
    async (isOpen, wasOpen) => {
      if (typeof document === 'undefined') return;
      if (isOpen) {
        const active = document.activeElement;
        previousFocus = active instanceof HTMLElement ? active : null;
        await nextTick();
        if (open() && panelRef.value && !panelRef.value.contains(document.activeElement)) {
          panelRef.value.focus({ preventScroll: true });
        }
      } else if (wasOpen) {
        restoreFocus();
      }
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    if (open()) {
      restoreFocus();
    }
  });
}
