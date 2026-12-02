import { onBeforeUnmount, watch } from 'vue';
import { registerBackHandler, registerEscapeHandler } from '@/utils/escapeStack';

function useStackWatch(
  isOpen: () => boolean,
  register: () => () => void
): void {
  let unregister: (() => void) | null = null;

  function clear(): void {
    if (unregister) {
      unregister();
      unregister = null;
    }
  }

  watch(
    isOpen,
    (open) => {
      clear();
      if (open) {
        unregister = register();
      }
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    clear();
  });
}

export function useEscapeClose(
  isOpen: () => boolean,
  priority: number,
  onClose: () => void
): void {
  useStackWatch(isOpen, () => registerEscapeHandler(priority, onClose));
}

export function useBackClose(
  isOpen: () => boolean,
  priority: number,
  onBack: () => void
): void {
  useStackWatch(isOpen, () => registerBackHandler(priority, onBack));
}
