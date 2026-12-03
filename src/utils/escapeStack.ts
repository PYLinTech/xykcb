type EscapeHandler = (e: KeyboardEvent) => boolean | void;

interface EscapeEntry {
  id: number;
  priority: number;
  order: number;
  handlesEscape: boolean;
  handler: EscapeHandler;
}

const stack: EscapeEntry[] = [];
let nextId = 1;
let nextOrder = 1;
let listenerAttached = false;

function attachListener(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('keydown', onGlobalKeydown, true);
  listenerAttached = true;
}

function detachListener(): void {
  if (!listenerAttached || typeof window === 'undefined') return;
  window.removeEventListener('keydown', onGlobalKeydown, true);
  listenerAttached = false;
}

function pickTopEntry(filter?: (entry: EscapeEntry) => boolean): EscapeEntry | null {
  let top: EscapeEntry | null = null;
  for (let i = 0; i < stack.length; i++) {
    const entry = stack[i];
    if (filter && !filter(entry)) continue;
    if (
      !top ||
      entry.priority > top.priority ||
      (entry.priority === top.priority && entry.order > top.order)
    ) {
      top = entry;
    }
  }
  return top;
}

function createSyntheticEscapeEvent(): KeyboardEvent {
  if (typeof KeyboardEvent === 'function') {
    return new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  }
  return {
    key: 'Escape',
    preventDefault() {},
    stopImmediatePropagation() {},
  } as KeyboardEvent;
}

function onGlobalKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return;
  const top = pickTopEntry((entry) => entry.handlesEscape);
  if (!top) return;
  const handled = top.handler(e);
  if (handled !== false) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

/**
 * Dismisses the highest-priority open overlay or in-page substate when the host
 * hardware back button is pressed, without touching browser history.
 */
export function handleHardwareBack(): boolean {
  const top = pickTopEntry();
  if (!top) return false;
  const handled = top.handler(createSyntheticEscapeEvent());
  return handled !== false;
}

export function bindHardwareBack(): void {
  if (typeof window !== 'undefined') {
    window.__xykcbHandleBack = handleHardwareBack;
  }
}

bindHardwareBack();

function registerEntry(
  priority: number,
  handler: EscapeHandler,
  handlesEscape: boolean
): () => void {
  const id = nextId++;
  stack.push({
    id,
    priority,
    order: nextOrder++,
    handlesEscape,
    handler,
  });
  if (handlesEscape) {
    attachListener();
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const idx = stack.findIndex((entry) => entry.id === id);
    if (idx !== -1) {
      stack.splice(idx, 1);
    }
    if (!stack.some((entry) => entry.handlesEscape)) {
      detachListener();
    }
  };
}

export function registerEscapeHandler(priority: number, handler: EscapeHandler): () => void {
  return registerEntry(priority, handler, true);
}

export function registerBackHandler(priority: number, handler: () => boolean | void): () => void {
  return registerEntry(priority, () => handler(), false);
}
