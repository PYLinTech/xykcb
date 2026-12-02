import { onBeforeUnmount, onMounted, ref } from 'vue';

type ViewportTier = 'narrow' | 'medium' | 'wide';

function resolveTier(width: number): ViewportTier {
  if (width < 600) return 'narrow';
  if (width < 1024) return 'medium';
  return 'wide';
}

const currentTier = ref<ViewportTier>(
  typeof window !== 'undefined' ? resolveTier(window.innerWidth) : 'wide'
);

let listenersCount = 0;
let handleResize: (() => void) | null = null;

export function useViewport() {
  if (typeof window !== 'undefined') {
    currentTier.value = resolveTier(window.innerWidth);
  }

  onMounted(() => {
    listenersCount++;
    if (listenersCount === 1 && typeof window !== 'undefined') {
      const update = () => {
        currentTier.value = resolveTier(window.innerWidth);
      };
      update();
      handleResize = update;
      window.addEventListener('resize', update);
    }
  });

  onBeforeUnmount(() => {
    listenersCount = Math.max(0, listenersCount - 1);
    if (listenersCount === 0 && handleResize && typeof window !== 'undefined') {
      window.removeEventListener('resize', handleResize);
      handleResize = null;
    }
  });

  return {
    tier: currentTier,
  };
}
