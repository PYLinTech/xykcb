import { ref } from 'vue';

interface UseSwipeRevealOptions {
  revealPx?: number;
  ignoreSelector?: string;
  onSettledChange?: () => void;
}

export function useSwipeReveal(opts: UseSwipeRevealOptions = {}) {
  const revealPx = opts.revealPx ?? 80;
  const ignoreSelector = opts.ignoreSelector;

  const swipedId = ref('');
  const touchDraggingId = ref('');
  const touchOffsetX = ref(0);

  let touchStartX = 0;
  let touchStartY = 0;
  let touchCardWidth = 0;
  let touchBaseOffset = 0;
  let touchAxisLock: 'x' | 'y' | null = null;
  let touchMoved = false;

  function resetSwipeDragState(): void {
    touchDraggingId.value = '';
    touchOffsetX.value = 0;
    touchBaseOffset = 0;
    touchAxisLock = null;
    touchMoved = false;
  }

  function closeSwipe(): void {
    swipedId.value = '';
    resetSwipeDragState();
  }

  function onCardTouchStart(id: string, e: TouchEvent): void {
    if (ignoreSelector && (e.target as Element | null)?.closest(ignoreSelector)) {
      return;
    }
    if (swipedId.value && swipedId.value !== id) {
      swipedId.value = '';
    }
    const el = e.currentTarget as HTMLElement;
    touchStartX = e.touches[0]?.clientX ?? 0;
    touchStartY = e.touches[0]?.clientY ?? 0;
    touchCardWidth = el.offsetWidth || 300;
    touchBaseOffset = swipedId.value === id ? -revealPx : 0;
    touchAxisLock = null;
    touchMoved = false;
    touchDraggingId.value = id;
    touchOffsetX.value = touchBaseOffset;
  }

  function onCardTouchMove(id: string, e: TouchEvent): void {
    if (touchDraggingId.value !== id) return;
    const curX = e.touches[0]?.clientX ?? touchStartX;
    const curY = e.touches[0]?.clientY ?? touchStartY;
    const dx = curX - touchStartX;
    const dy = curY - touchStartY;

    if (touchAxisLock === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        touchAxisLock = 'y';
        resetSwipeDragState();
        return;
      }
      touchAxisLock = 'x';
    }

    touchMoved = true;
    touchOffsetX.value = Math.min(0, Math.max(-revealPx, touchBaseOffset + dx));
  }

  function onCardTouchEnd(id: string): void {
    if (touchDraggingId.value !== id) return;
    if (!touchMoved && touchBaseOffset < 0) {
      swipedId.value = '';
      opts.onSettledChange?.();
    } else if (touchMoved) {
      const threshold = Math.max(36, Math.min(48, touchCardWidth * 0.16));
      swipedId.value = Math.abs(touchOffsetX.value) >= threshold ? id : '';
      opts.onSettledChange?.();
    }
    resetSwipeDragState();
  }

  function onCardTouchCancel(id: string): void {
    if (touchDraggingId.value !== id) return;
    resetSwipeDragState();
  }

  return {
    swipedId,
    touchDraggingId,
    touchOffsetX,
    closeSwipe,
    onCardTouchStart,
    onCardTouchMove,
    onCardTouchEnd,
    onCardTouchCancel,
  };
}
