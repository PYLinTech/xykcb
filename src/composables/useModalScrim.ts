import { nextTick, onBeforeUnmount, readonly, ref, watch } from 'vue';

const activeEntries = new Map<number, number>();
const scrimVisible = ref(false);
const scrimZIndex = ref(94);
const activeCount = ref(0);

let nextScrimId = 1;
let hideToken = 0;

function syncScrimState(): void {
  activeCount.value = activeEntries.size;
  if (activeEntries.size > 0) {
    hideToken += 1;
    let maxZ = -Infinity;
    for (const z of activeEntries.values()) {
      if (z > maxZ) {
        maxZ = z;
      }
    }
    scrimZIndex.value = Math.max(1, maxZ - 1);
    scrimVisible.value = true;
    return;
  }

  const token = ++hideToken;
  // Defer hiding across the current flush so synchronous overlay handoffs keep the scrim continuous.
  void nextTick(() => {
    if (token === hideToken && activeEntries.size === 0) {
      scrimVisible.value = false;
    }
  });
}

export function useModalScrim(
  isOpen: () => boolean,
  zIndex: () => number = () => 95
): void {
  const id = nextScrimId++;

  watch(
    [isOpen, zIndex],
    ([open, z]) => {
      if (open) {
        activeEntries.set(id, z);
      } else {
        activeEntries.delete(id);
      }
      syncScrimState();
    },
    { immediate: true, flush: 'sync' }
  );

  onBeforeUnmount(() => {
    if (activeEntries.delete(id)) {
      syncScrimState();
    }
  });
}

export function useModalScrimState() {
  return {
    visible: readonly(scrimVisible),
    zIndex: readonly(scrimZIndex),
    activeCount: readonly(activeCount),
  };
}
