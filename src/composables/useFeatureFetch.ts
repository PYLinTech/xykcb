import { onBeforeUnmount, ref } from 'vue';
import { ApiError, type SchoolCapability } from '@/api/types';
import { useToast } from '@/composables/useToast';
import { useAuthStore } from '@/stores/auth';
import { formatApiError } from '@/utils/errorMessage';

export function useFeatureFetch(capability: SchoolCapability) {
  const toast = useToast();
  const authStore = useAuthStore();

  const loading = ref(false);
  const loaded = ref(false);
  const unsupported = ref(false);
  const errorText = ref('');

  let reqSeq = 0;
  let unmounted = false;

  async function run(
    fetcher: (isStale: () => boolean) => Promise<void>,
    opts?: { onRollback?: () => void }
  ): Promise<boolean> {
    if (!authStore.hasCapability(capability)) {
      reqSeq += 1;
      loading.value = false;
      errorText.value = '';
      unsupported.value = true;
      return false;
    }
    const seq = ++reqSeq;
    const isStale = () => unmounted || seq !== reqSeq;

    loading.value = true;
    unsupported.value = false;
    errorText.value = '';
    try {
      await fetcher(isStale);
      if (isStale()) return false;
      loaded.value = true;
      return true;
    } catch (err) {
      if (isStale()) return false;
      if (err instanceof ApiError && err.code === 'UNSUPPORTED_CAPABILITY') {
        unsupported.value = true;
      } else {
        const msg = formatApiError(err);
        if (loaded.value) {
          opts?.onRollback?.();
          toast.error(msg);
        } else {
          errorText.value = msg;
        }
      }
      return false;
    } finally {
      if (!unmounted && seq === reqSeq) {
        loading.value = false;
      }
    }
  }

  onBeforeUnmount(() => {
    unmounted = true;
    reqSeq += 1;
  });

  return {
    loading,
    loaded,
    unsupported,
    errorText,
    run,
  };
}
