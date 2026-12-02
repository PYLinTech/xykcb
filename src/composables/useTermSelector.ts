import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { DropdownOption } from '@/components/ui/DropdownMenu.vue';
import { useScheduleStore } from '@/stores/schedule';

export function useTermSelector() {
  const { t } = useI18n();
  const scheduleStore = useScheduleStore();

  const selectedTermId = ref(scheduleStore.currentTermId || scheduleStore.effectiveTermId || '');
  const resolvedTermId = ref('');
  const termDropdownOpen = ref(false);
  const termBtnRef = ref<HTMLElement | null>(null);

  const termOptions = computed<DropdownOption[]>(() =>
    scheduleStore.availableTerms.map((term) => ({
      value: term.termId,
      label: term.name || term.termId,
      badge:
        term.termId === scheduleStore.currentTermId ? t('schedule.currentTermTag') : undefined,
    }))
  );

  const activeTermId = computed(() => selectedTermId.value || resolvedTermId.value);
  const activeTermLabel = computed(
    () =>
      termOptions.value.find((o) => o.value === activeTermId.value)?.label ||
      activeTermId.value ||
      t('schedule.selectTerm')
  );

  async function ensureDefaultTerm(isStale?: () => boolean): Promise<string> {
    if (!selectedTermId.value) {
      await scheduleStore.ensureTermsLoaded();
      if (isStale?.()) return '';
      const fallbackTermId = scheduleStore.currentTermId || scheduleStore.effectiveTermId;
      if (!selectedTermId.value && fallbackTermId) {
        selectedTermId.value = fallbackTermId;
      }
    }
    return selectedTermId.value;
  }

  return {
    selectedTermId,
    resolvedTermId,
    termDropdownOpen,
    termBtnRef,
    termOptions,
    activeTermId,
    activeTermLabel,
    ensureDefaultTerm,
  };
}
