<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { useEscapeClose } from '@/composables/useEscapeClose';
import { useModalScrim } from '@/composables/useModalScrim';
import { useSwipeReveal } from '@/composables/useSwipeReveal';
import { useToast } from '@/composables/useToast';
import {
  formatNumberRanges,
  getVisibleWeekdays,
  normalizeSortedNumbers,
  type CustomCourseItem,
  type DisplayCourse,
} from '@/domain/scheduleEngine';
import { useAuthStore } from '@/stores/auth';
import { useCoupleSpaceStore } from '@/stores/coupleSpace';
import { createCustomCourseId, useCustomCoursesStore } from '@/stores/customCourses';
import { useScheduleStore } from '@/stores/schedule';
import { useSettingsStore } from '@/stores/settings';

export interface CustomCoursePrefill {
  mode: 'add' | 'edit';
  course?: DisplayCourse | null;
  weekday?: number;
  sections?: number[];
}

interface SectionOption {
  key: string;
  label: string;
  sections: number[];
}

type GridKind = 'weekday' | 'section' | 'week';

interface ManagedCustomEntry {
  key: string;
  accountId: string;
  isPartner: boolean;
  item: CustomCourseItem;
}

const props = defineProps<{
  open: boolean;
  prefill: CustomCoursePrefill | null;
}>();

const emit = defineEmits<{
  close: [];
  saved: [];
}>();

const { t, tm, locale } = useI18n();
const toast = useToast();
const panelRef = ref<HTMLElement | null>(null);
useDialogFocus(() => props.open, panelRef);
const authStore = useAuthStore();
const coupleStore = useCoupleSpaceStore();
const customStore = useCustomCoursesStore();
const scheduleStore = useScheduleStore();
const settingsStore = useSettingsStore();

const activeTab = ref<'add' | 'manage'>('add');
const mode = ref<'add' | 'edit'>('add');
const editingId = ref('');
const editingAccountId = ref('');
const editingTermId = ref('');
const sourceCourseHash = ref('');

const name = ref('');
const location = ref('');
const teacher = ref('');
const weekday = ref(0);
const selectedSections = ref<number[]>([]);
const selectedWeeks = ref<number[]>([]);

interface DragState {
  kind: GridKind;
  pointerId: number;
  gridEl: HTMLElement;
  targetState: boolean;
  lastVal: string;
}

const DELETE_REVEAL_PX = 80;

const {
  swipedId,
  touchDraggingId,
  touchOffsetX,
  closeSwipe,
  onCardTouchStart,
  onCardTouchMove,
  onCardTouchEnd,
  onCardTouchCancel,
} = useSwipeReveal({
  revealPx: DELETE_REVEAL_PX,
  ignoreSelector: '.manage-action',
});
let activeDrag: DragState | null = null;
let suppressClickUntil = 0;

const weekdays = computed(() => tm('schedule.weekdays') as string[]);
const weekdaysShort = computed(() => tm('schedule.weekdaysShort') as string[]);
const weekdayOptions = computed(() => {
  const isEditingPartner =
    mode.value === 'edit' &&
    Boolean(editingAccountId.value && editingAccountId.value !== authStore.activeAccountId);
  const sundayFirst = isEditingPartner
    ? scheduleStore.partnerIsSundayFirst
    : scheduleStore.isSundayFirst;
  return getVisibleWeekdays(true, sundayFirst).map((wd) => ({
    value: wd,
    label: weekdaysShort.value[wd - 1] || String(wd),
  }));
});
const isWideLabelLocale = computed(() => locale.value !== 'zh-cn');

const totalWeeks = computed(() => Math.max(1, scheduleStore.totalWeeks));
const weekOptions = computed(() => {
  const maxWeek = Math.max(totalWeeks.value, ...selectedWeeks.value);
  return Array.from({ length: maxWeek }, (_, i) => i + 1);
});

const sectionOptions = computed<SectionOption[]>(() => {
  if (settingsStore.largeSection && scheduleStore.largeSectionInfo.groups.length > 0) {
    return scheduleStore.largeSectionInfo.groups.map((g) => ({
      key: g.sections.join(','),
      label: g.name,
      sections: [...g.sections],
    }));
  }
  return scheduleStore.timeSlots.map((slot) => ({
    key: String(slot.section),
    label: String(slot.section),
    sections: [slot.section],
  }));
});

function getTodayWeekday(): number {
  const day = new Date().getDay();
  return day === 0 ? 7 : day;
}

function getDefaultWeeks(): number[] {
  if (typeof scheduleStore.selectedWeek === 'number' && scheduleStore.selectedWeek > 0) {
    return [scheduleStore.selectedWeek];
  }
  if (
    scheduleStore.effectiveTermId &&
    scheduleStore.effectiveTermId === scheduleStore.currentTermAndWeek.termId &&
    scheduleStore.currentTermAndWeek.week > 0
  ) {
    return [scheduleStore.currentTermAndWeek.week];
  }
  return [];
}

function resetToAddMode(prefillSlot?: CustomCoursePrefill | null): void {
  mode.value = 'add';
  editingId.value = '';
  editingAccountId.value = '';
  editingTermId.value = '';
  sourceCourseHash.value = '';
  name.value = '';
  location.value = '';
  teacher.value = '';
  weekday.value = prefillSlot?.weekday ?? getTodayWeekday();
  selectedSections.value = prefillSlot?.sections?.length
    ? normalizeSortedNumbers(prefillSlot.sections)
    : [];
  selectedWeeks.value = getDefaultWeeks();
}

function loadCourseForEdit(course: DisplayCourse): void {
  const targetAccountId = course.ownerAccountId || authStore.activeAccountId;
  if (!coupleStore.canModifyAccountCourses(targetAccountId)) {
    resetToAddMode();
    emit('close');
    return;
  }
  mode.value = 'edit';
  editingAccountId.value = targetAccountId;
  editingTermId.value = course.termId || scheduleStore.effectiveTermId;
  const realCourseId = course.rawId || course.id;
  if (course.customType === 'add') {
    editingId.value = course.customId || realCourseId;
    sourceCourseHash.value = '';
  } else if (course.customType === 'override') {
    editingId.value = course.customId || '';
    sourceCourseHash.value = course.targetHash || realCourseId;
  } else {
    editingId.value = '';
    sourceCourseHash.value = realCourseId;
  }
  name.value = course.name || '';
  location.value = course.location || '';
  teacher.value = course.teacher || '';
  weekday.value = course.weekday >= 1 && course.weekday <= 7 ? course.weekday : 0;
  selectedSections.value = normalizeSortedNumbers(course.sections);
  selectedWeeks.value = normalizeSortedNumbers(course.weeks);
}

function enterManageEditMode(entry: ManagedCustomEntry): void {
  if (!coupleStore.canModifyAccountCourses(entry.accountId)) return;
  const { item } = entry;
  swipedId.value = '';
  mode.value = 'edit';
  editingAccountId.value = entry.accountId;
  editingTermId.value = item.termId;
  editingId.value = item.id;
  sourceCourseHash.value = item.type === 'override' ? item.targetHash : '';
  name.value = item.name || '';
  location.value = item.location || '';
  teacher.value = item.teacher || '';
  weekday.value = item.weekday >= 1 && item.weekday <= 7 ? item.weekday : 0;
  selectedSections.value = normalizeSortedNumbers(item.sections);
  selectedWeeks.value = normalizeSortedNumbers(item.weeks);
  activeTab.value = 'add';
}

watch(
  () => [props.open, props.prefill] as const,
  ([isOpen, pf]) => {
    resetInteractionState();
    if (!isOpen) return;
    activeTab.value = 'add';
    if (pf?.mode === 'edit' && pf.course) {
      loadCourseForEdit(pf.course);
    } else {
      resetToAddMode(pf);
    }
  },
  { immediate: true }
);

function switchTab(nextTab: 'add' | 'manage'): void {
  const prev = activeTab.value;
  resetInteractionState();
  if (nextTab === 'manage') {
    resetToAddMode();
    activeTab.value = 'manage';
  } else {
    if (prev !== 'add') {
      resetToAddMode();
    }
    activeTab.value = 'add';
  }
}

// ---- Unified pointer drag-to-select for Weekday / Section / Week grids ----
function isSectionActive(opt: SectionOption): boolean {
  return opt.sections.length > 0 && opt.sections.every((s) => selectedSections.value.includes(s));
}

function isGridOptionActive(kind: GridKind, val: string): boolean {
  if (kind === 'weekday') {
    return weekday.value === Number(val);
  }
  if (kind === 'week') {
    return selectedWeeks.value.includes(Number(val));
  }
  const opt = sectionOptions.value.find((o) => o.key === val);
  return opt ? isSectionActive(opt) : false;
}

function setGridOptionActive(kind: GridKind, val: string, active: boolean): void {
  if (kind === 'weekday') {
    const num = Number(val);
    if (num >= 1 && num <= 7) {
      weekday.value = num;
    }
    return;
  }
  if (kind === 'week') {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return;
    if (active) {
      if (!selectedWeeks.value.includes(num)) {
        selectedWeeks.value = normalizeSortedNumbers([...selectedWeeks.value, num]);
      }
    } else {
      selectedWeeks.value = selectedWeeks.value.filter((w) => w !== num);
    }
    return;
  }
  const opt = sectionOptions.value.find((o) => o.key === val);
  if (!opt) return;
  if (active) {
    selectedSections.value = normalizeSortedNumbers([...selectedSections.value, ...opt.sections]);
  } else {
    const removeSet = new Set(opt.sections);
    selectedSections.value = selectedSections.value.filter((s) => !removeSet.has(s));
  }
}

function hitTestGridVal(gridEl: HTMLElement, x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y);
  const btn = el?.closest<HTMLElement>('[data-grid-val]');
  if (!btn || !gridEl.contains(btn)) return null;
  return btn.dataset.gridVal ?? null;
}

function onGridPointerDown(kind: GridKind, e: PointerEvent): void {
  if (e.button !== undefined && e.button !== 0) return;
  const gridEl = e.currentTarget as HTMLElement;
  const val = hitTestGridVal(gridEl, e.clientX, e.clientY);
  if (val === null) return;

  const currentActive = isGridOptionActive(kind, val);
  const targetState = !currentActive;
  activeDrag = {
    kind,
    pointerId: e.pointerId,
    gridEl,
    targetState,
    lastVal: val,
  };
  suppressClickUntil = Date.now() + 450;

  setGridOptionActive(kind, val, kind === 'weekday' ? true : targetState);
  try {
    gridEl.setPointerCapture(e.pointerId);
  } catch {
    // Ignore pointer capture errors
  }
  e.preventDefault();
}

function onGridPointerMove(e: PointerEvent): void {
  if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
  const val = hitTestGridVal(activeDrag.gridEl, e.clientX, e.clientY);
  if (val === null || val === activeDrag.lastVal) return;

  activeDrag.lastVal = val;
  suppressClickUntil = Date.now() + 450;
  if (activeDrag.kind === 'weekday') {
    setGridOptionActive('weekday', val, true);
  } else {
    setGridOptionActive(activeDrag.kind, val, activeDrag.targetState);
  }
  e.preventDefault();
}

function endGridPointer(e: PointerEvent): void {
  if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
  try {
    activeDrag.gridEl.releasePointerCapture(e.pointerId);
  } catch {
    // Ignore release errors
  }
  activeDrag = null;
  suppressClickUntil = Date.now() + 450;
}

function onGridLostPointerCapture(): void {
  activeDrag = null;
  suppressClickUntil = Date.now() + 450;
}

function handleKeyboardOptionClick(kind: GridKind, val: string, e: MouseEvent): void {
  if (Date.now() < suppressClickUntil) {
    e.preventDefault();
    return;
  }
  const active = isGridOptionActive(kind, val);
  setGridOptionActive(kind, val, kind === 'weekday' ? true : !active);
}

// ---- Save Custom Course ----
function handleSave(): void {
  const trimmedName = name.value.trim();
  if (!trimmedName) {
    toast.error(t('schedule.errNameRequired'));
    return;
  }
  if (weekday.value < 1 || weekday.value > 7) {
    toast.error(t('schedule.errWeekdayRequired'));
    return;
  }
  if (selectedSections.value.length === 0) {
    toast.error(t('schedule.errSectionsRequired'));
    return;
  }
  if (selectedWeeks.value.length === 0) {
    toast.error(t('schedule.errWeeksRequired'));
    return;
  }

  const termId =
    mode.value === 'edit' && editingTermId.value
      ? editingTermId.value
      : scheduleStore.effectiveTermId;
  const accountId =
    mode.value === 'edit' && editingAccountId.value
      ? editingAccountId.value
      : authStore.activeAccountId;
  if (!accountId || !termId || !coupleStore.canModifyAccountCourses(accountId)) {
    toast.error(t('schedule.errTermUnavailable'));
    return;
  }

  const basePayload = {
    name: trimmedName,
    location: location.value.trim(),
    teacher: teacher.value.trim(),
    weekday: weekday.value,
    sections: [...selectedSections.value],
    weeks: [...selectedWeeks.value],
  };

  let saved: CustomCourseItem | null = null;
  if (mode.value === 'edit' && editingId.value) {
    const existing = customStore.findById(accountId, editingId.value);
    saved = customStore.upsert(accountId, {
      ...basePayload,
      id: editingId.value,
      type: existing?.type ?? 'add',
      targetHash: existing?.targetHash ?? '',
      termId: existing?.termId || termId,
    });
  } else if (mode.value === 'edit' && sourceCourseHash.value) {
    const existingOverride = customStore
      .getForTerm(accountId, termId)
      .find((i) => i.type === 'override' && i.targetHash === sourceCourseHash.value);
    saved = customStore.upsert(accountId, {
      ...basePayload,
      id: existingOverride?.id || createCustomCourseId(),
      type: 'override',
      targetHash: sourceCourseHash.value,
      termId,
    });
  } else {
    saved = customStore.upsert(accountId, {
      ...basePayload,
      id: createCustomCourseId(),
      type: 'add',
      targetHash: '',
      termId,
    });
  }

  if (!saved) {
    toast.error(t('schedule.errTermUnavailable'));
    return;
  }

  resetToAddMode();
  activeTab.value = 'manage';
  emit('saved');
}

// ---- Manage List & Swipe-to-Delete ----
const manageItems = computed<ManagedCustomEntry[]>(() => {
  const entries: ManagedCustomEntry[] = [];
  const primaryAccountId = authStore.activeAccountId;
  const primaryTermId = scheduleStore.effectiveTermId;
  if (primaryAccountId && primaryTermId) {
    for (const item of customStore.getForTerm(primaryAccountId, primaryTermId)) {
      entries.push({
        key: `${primaryAccountId}:${item.id}`,
        accountId: primaryAccountId,
        isPartner: false,
        item,
      });
    }
  }
  const partner = coupleStore.activePartnerAccount;
  const partnerTermId = scheduleStore.partnerTermConfig?.termId;
  if (coupleStore.isActivePrimary && partner && partnerTermId) {
    for (const item of customStore.getForTerm(partner.id, partnerTermId)) {
      entries.push({
        key: `${partner.id}:${item.id}`,
        accountId: partner.id,
        isPartner: true,
        item,
      });
    }
  }
  return entries.sort((a, b) => (b.item.updatedAt || 0) - (a.item.updatedAt || 0));
});

const remoteCourseIds = computed(() => {
  const termId = scheduleStore.effectiveTermId;
  const set = new Set<string>();
  for (const c of scheduleStore.scheduleData?.courses || []) {
    if (!termId || c.termId === termId) {
      set.add(c.id);
    }
  }
  return set;
});

const partnerRemoteCourseIds = computed(() => {
  const termId = scheduleStore.partnerTermConfig?.termId;
  const set = new Set<string>();
  for (const c of scheduleStore.partnerScheduleData?.courses || []) {
    if (!termId || c.termId === termId) {
      set.add(c.id);
    }
  }
  return set;
});

function isItemInvalid(entry: ManagedCustomEntry): boolean {
  if (entry.item.type !== 'override') return false;
  const validSet = entry.isPartner ? partnerRemoteCourseIds.value : remoteCourseIds.value;
  return !validSet.has(entry.item.targetHash);
}

function formatManageMetaRow(item: CustomCourseItem): string {
  const wkStr = formatNumberRanges(item.weeks);
  const weekLabel = wkStr ? t('schedule.weekRange', { range: wkStr }) : '';
  const dayLabel = item.weekday >= 1 && item.weekday <= 7 ? weekdays.value[item.weekday - 1] || '' : '';
  const secStr = formatNumberRanges(item.sections);
  const sectionLabel = secStr ? t('schedule.sectionRange', { range: secStr }) : '';
  return [weekLabel, dayLabel, sectionLabel].filter(Boolean).join(' ');
}

function formatManageLocRow(item: CustomCourseItem): string {
  return [item.location, item.teacher].filter(Boolean).join(' / ');
}

function openDeleteConfirm(key: string): void {
  swipedId.value = swipedId.value === key ? '' : key;
}

function confirmDelete(entry: ManagedCustomEntry): void {
  if (!coupleStore.canModifyAccountCourses(entry.accountId)) return;
  customStore.remove(entry.accountId, entry.item.id);
  swipedId.value = '';
}

function resetInteractionState(): void {
  activeDrag = null;
  closeSwipe();
}

function handlePanelClick(e: MouseEvent): void {
  const target = e.target as HTMLElement | null;
  if (!target) return;
  if (
    swipedId.value &&
    !target.closest('.manage-confirm-delete') &&
    !target.closest('.manage-action-delete')
  ) {
    swipedId.value = '';
  }
}

useEscapeClose(() => props.open, 95, () => emit('close'));
useModalScrim(() => props.open, () => 95);

watch(
  () => [authStore.activeAccountId, coupleStore.activePartnerAccount?.id] as const,
  () => {
    if (
      mode.value === 'edit' &&
      editingAccountId.value &&
      !coupleStore.canModifyAccountCourses(editingAccountId.value)
    ) {
      resetToAddMode();
      if (props.open) {
        emit('close');
      }
    }
  }
);

onBeforeUnmount(() => {
  resetInteractionState();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="custom-modal" :duration="{ enter: 220, leave: 180 }">
      <div v-if="open" class="custom-dialog-root">
        <div class="custom-dialog-scrim" @click="emit('close')"></div>
        <div
          ref="panelRef"
          class="custom-dialog-panel"
          role="dialog"
          aria-modal="true"
          :aria-label="
            mode === 'edit' ? t('schedule.customFormTitleEdit') : t('schedule.customFormTitleAdd')
          "
          tabindex="-1"
          @click="handlePanelClick"
        >
          <div class="dialog-hd">
            <button
              type="button"
              class="dialog-tab"
              :data-active="activeTab === 'add'"
              @click="switchTab('add')"
            >
              <span class="dialog-tab-text">
                <span>
                  {{
                    mode === 'edit'
                      ? t('schedule.customFormTitleEdit')
                      : t('schedule.customFormTitleAdd')
                  }}
                </span>
                <span class="dialog-indicator"></span>
              </span>
            </button>

            <button
              type="button"
              class="dialog-tab"
              :data-active="activeTab === 'manage'"
              @click="switchTab('manage')"
            >
              <span class="dialog-tab-text">
                <span>{{ t('schedule.manageCustomCourse') }}</span>
                <span class="dialog-indicator"></span>
              </span>
            </button>

            <button
              type="button"
              class="pill-icon-btn dialog-close"
              :aria-label="t('app.close')"
              @click="emit('close')"
            >
              <i class="ri-close-line"></i>
            </button>
          </div>

          <div class="dialog-bd">
            <form
              class="dialog-tab-add"
              :class="{ 'is-hidden': activeTab === 'manage' }"
              @submit.prevent="handleSave"
            >
              <div class="dialog-cells">
                <label class="dialog-row">
                  <span class="row-label" :class="{ 'is-wide': isWideLabelLocale }">
                    {{ t('schedule.nameLabel') }}
                  </span>
                  <input
                    v-model="name"
                    type="text"
                    class="row-input"
                    :placeholder="t('schedule.namePlaceholder')"
                  />
                </label>

                <label class="dialog-row">
                  <span class="row-label" :class="{ 'is-wide': isWideLabelLocale }">
                    {{ t('schedule.locationLabel') }}
                  </span>
                  <input
                    v-model="location"
                    type="text"
                    class="row-input"
                    :placeholder="t('schedule.locationPlaceholder')"
                  />
                </label>

                <label class="dialog-row">
                  <span class="row-label" :class="{ 'is-wide': isWideLabelLocale }">
                    {{ t('schedule.teacherLabel') }}
                  </span>
                  <input
                    v-model="teacher"
                    type="text"
                    class="row-input"
                    :placeholder="t('schedule.teacherPlaceholder')"
                  />
                </label>

                <div class="dialog-row option-row">
                  <span class="row-label" :class="{ 'is-wide': isWideLabelLocale }">
                    {{ t('schedule.weekdayLabel') }}
                  </span>
                  <div
                    class="option-grid option-grid-weekday"
                    @pointerdown="onGridPointerDown('weekday', $event)"
                    @pointermove="onGridPointerMove"
                    @pointerup="endGridPointer"
                    @pointercancel="endGridPointer"
                    @lostpointercapture="onGridLostPointerCapture"
                  >
                    <button
                      v-for="opt in weekdayOptions"
                      :key="opt.value"
                      type="button"
                      class="opt-tile"
                      :data-grid-val="String(opt.value)"
                      :data-active="weekday === opt.value"
                      @click="handleKeyboardOptionClick('weekday', String(opt.value), $event)"
                    >
                      {{ opt.label }}
                    </button>
                  </div>
                </div>

                <div class="dialog-row option-row">
                  <span class="row-label" :class="{ 'is-wide': isWideLabelLocale }">
                    {{ t('schedule.sectionsLabel') }}
                  </span>
                  <div
                    class="option-grid option-grid-section num"
                    @pointerdown="onGridPointerDown('section', $event)"
                    @pointermove="onGridPointerMove"
                    @pointerup="endGridPointer"
                    @pointercancel="endGridPointer"
                    @lostpointercapture="onGridLostPointerCapture"
                  >
                    <button
                      v-for="opt in sectionOptions"
                      :key="opt.key"
                      type="button"
                      class="opt-tile"
                      :data-grid-val="opt.key"
                      :data-active="isSectionActive(opt)"
                      @click="handleKeyboardOptionClick('section', opt.key, $event)"
                    >
                      {{ opt.label }}
                    </button>
                  </div>
                </div>

                <div class="dialog-row option-row">
                  <span class="row-label" :class="{ 'is-wide': isWideLabelLocale }">
                    {{ t('schedule.weeksLabel') }}
                  </span>
                  <div
                    class="option-grid option-grid-week num"
                    @pointerdown="onGridPointerDown('week', $event)"
                    @pointermove="onGridPointerMove"
                    @pointerup="endGridPointer"
                    @pointercancel="endGridPointer"
                    @lostpointercapture="onGridLostPointerCapture"
                  >
                    <button
                      v-for="w in weekOptions"
                      :key="w"
                      type="button"
                      class="opt-tile opt-tile-week"
                      :data-grid-val="String(w)"
                      :data-active="selectedWeeks.includes(w)"
                      @click="handleKeyboardOptionClick('week', String(w), $event)"
                    >
                      {{ w }}
                    </button>
                  </div>
                </div>
              </div>

              <div class="dialog-submit-wrap">
                <button type="submit" class="pill-btn solid dialog-submit-btn">
                  {{ mode === 'edit' ? t('schedule.saveSubmit') : t('schedule.addSubmit') }}
                </button>
              </div>
            </form>

            <div v-show="activeTab === 'manage'" class="dialog-tab-manage">
              <div v-if="manageItems.length === 0" class="manage-empty">
                {{ t('schedule.noCustomCourse') }}
              </div>
              <div v-else class="manage-list">
                <div
                  v-for="entry in manageItems"
                  :key="entry.key"
                  class="manage-card-wrap"
                  :class="{ 'is-swiped': swipedId === entry.key }"
                >
                  <button
                    type="button"
                    class="manage-confirm-delete"
                    :style="
                      touchDraggingId === entry.key
                        ? {
                            transform: `translateX(${DELETE_REVEAL_PX + touchOffsetX}px)`,
                            opacity: Math.min(1, Math.abs(touchOffsetX) / DELETE_REVEAL_PX),
                            visibility: Math.abs(touchOffsetX) > 2 ? 'visible' : 'hidden',
                            transition: 'none',
                          }
                        : undefined
                    "
                    :aria-label="t('app.delete')"
                    @click="confirmDelete(entry)"
                  >
                    <i class="ri-delete-bin-fill"></i>
                    <span class="manage-confirm-label">{{ t('app.delete') }}</span>
                  </button>

                  <div
                    class="manage-card"
                    :class="{ 'is-invalid': isItemInvalid(entry) }"
                    :style="
                      touchDraggingId === entry.key
                        ? { transform: `translateX(${touchOffsetX}px)`, transition: 'none' }
                        : undefined
                    "
                    @touchstart.passive="onCardTouchStart(entry.key, $event)"
                    @touchmove.passive="onCardTouchMove(entry.key, $event)"
                    @touchend="onCardTouchEnd(entry.key)"
                    @touchcancel="onCardTouchCancel(entry.key)"
                  >
                    <div class="manage-card-main">
                      <div
                        class="manage-card-row manage-card-title-row"
                        :class="{ 'is-empty': !entry.item.name }"
                      >
                        <span class="manage-card-title">{{ entry.item.name || '\u00A0' }}</span>
                        <i
                          v-if="entry.isPartner"
                          class="ri-heart-3-fill manage-partner-icon"
                          aria-hidden="true"
                        ></i>
                      </div>
                      <div
                        class="manage-card-row is-meta num"
                        :class="{ 'is-empty': !formatManageMetaRow(entry.item) }"
                      >
                        {{ formatManageMetaRow(entry.item) || '\u00A0' }}
                      </div>
                      <div
                        class="manage-card-row is-meta"
                        :class="{ 'is-empty': !formatManageLocRow(entry.item) }"
                      >
                        {{ formatManageLocRow(entry.item) || '\u00A0' }}
                      </div>
                    </div>

                    <div class="manage-card-actions">
                      <button
                        type="button"
                        class="manage-action manage-action-edit"
                        :aria-label="t('app.edit')"
                        @click="enterManageEditMode(entry)"
                      >
                        <i class="ri-pencil-line"></i>
                      </button>
                      <button
                        type="button"
                        class="manage-action manage-action-delete"
                        :aria-label="t('app.delete')"
                        @click="openDeleteConfirm(entry.key)"
                      >
                        <i class="ri-delete-bin-line"></i>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.custom-dialog-root {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(14px + var(--safe-top)) calc(14px + var(--safe-right)) calc(14px + var(--safe-bottom) + var(--ime-height)) calc(14px + var(--safe-left));
}

.custom-dialog-scrim {
  position: absolute;
  inset: 0;
  background: transparent;
}

.custom-dialog-panel {
  position: relative;
  z-index: 1;
  width: min(460px, calc(100vw - 28px));
  max-height: 88dvh;
  background: var(--surface-popover);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  contain: layout style;
  box-shadow: var(--surface-popover-shadow);
  transform: translate3d(0, 0, 0);
}

.custom-dialog-panel:focus {
  outline: none;
}

.dialog-hd {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  padding: 8px 12px 10px 8px;
  border-bottom: 1px solid var(--border);
}

.dialog-tab {
  flex-shrink: 0;
  padding: 8px 14px 10px;
  font-size: 14.5px;
  font-weight: 500;
  color: var(--text-2);
  cursor: pointer;
  position: relative;
  transition: color 0.16s ease;
}

.dialog-tab:hover {
  color: var(--text-1);
}

.dialog-tab[data-active='true'] {
  color: var(--brand-ink);
  font-weight: 600;
}

.dialog-tab-text {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.dialog-indicator {
  position: absolute;
  left: 10%;
  right: 10%;
  bottom: -7px;
  height: 3px;
  border-radius: 999px;
  background: var(--brand);
  opacity: 0;
  transform: scaleX(0.6);
  transform-origin: center;
  transition: opacity 0.16s ease, transform 0.16s ease;
  pointer-events: none;
}

.dialog-tab[data-active='true'] .dialog-indicator {
  opacity: 1;
  transform: scaleX(1);
}

.dialog-close {
  margin-inline-start: auto;
  flex-shrink: 0;
}

.dialog-bd {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
}

.dialog-tab-add {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.dialog-tab-add.is-hidden {
  visibility: hidden;
  pointer-events: none;
}

.dialog-tab-manage {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  padding: 12px 16px;
}

.dialog-cells {
  padding: 4px 18px 0;
  display: flex;
  flex-direction: column;
}

.dialog-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}

.dialog-row.option-row {
  align-items: flex-start;
}

.dialog-row.option-row .row-label {
  padding-top: 5px;
}

.row-label {
  width: 44px;
  flex-shrink: 0;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-label.is-wide {
  width: 76px;
}

.row-input {
  flex: 1;
  min-width: 0;
  height: 28px;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 14px;
  color: var(--text-1);
}

.row-input::placeholder {
  color: var(--text-3);
}

.option-grid {
  flex: 1;
  min-width: 0;
  width: 100%;
  display: grid;
  gap: 3px;
}

.option-grid-weekday {
  grid-template-columns: repeat(7, minmax(0, 1fr));
}

.option-grid-section {
  grid-template-columns: repeat(auto-fit, minmax(46px, 1fr));
}

.option-grid-week {
  grid-template-columns: repeat(auto-fill, minmax(36px, 1fr));
}

.opt-tile {
  min-width: 0;
  height: 32px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface-main) 80%, transparent);
  color: var(--text-1);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  user-select: none;
  touch-action: none;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.opt-tile-week {
  height: 31px;
  border-radius: 8px;
  font-size: 12px;
}

.opt-tile:hover {
  background: var(--surface-hover);
}

.opt-tile[data-active='true'] {
  border-color: var(--brand);
  background: var(--brand);
  color: var(--brand-on);
  font-weight: 600;
}

.opt-tile[data-active='true']:hover {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--brand-on);
}

.dialog-submit-wrap {
  display: flex;
  justify-content: center;
  padding: 20px 18px 18px;
}

.dialog-submit-btn {
  width: min(280px, 100%);
  min-width: 200px;
  height: 40px;
  padding: 0 28px;
  font-size: 14px;
  font-weight: 600;
}

.manage-empty {
  text-align: center;
  color: var(--text-3);
  font-size: 13.5px;
  padding: 44px 0;
}

.manage-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.manage-card-wrap {
  --delete-reveal: 80px;
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  background: transparent;
}

.manage-confirm-delete {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 72px;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  background: var(--status-danger);
  color: #ffffff;
  font-size: 18px;
  border-radius: 12px;
  transform: translateX(80px);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition:
    transform 0.2s ease,
    opacity 0.16s ease,
    visibility 0.16s ease,
    filter 0.14s ease;
}

.manage-confirm-delete:hover {
  filter: brightness(0.94);
}

.manage-card-wrap.is-swiped .manage-confirm-delete:active {
  transform: translateX(0) scale(0.96);
}

.manage-confirm-label {
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.manage-card-wrap.is-swiped .manage-confirm-delete {
  transform: translateX(0);
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}

.manage-card {
  position: relative;
  z-index: 2;
  background: var(--input-bg);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px 14px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  transition: transform 0.2s ease, background-color 0.14s ease, border-color 0.14s ease;
  will-change: transform;
  touch-action: pan-y;
}

.manage-card:hover {
  background: var(--input-bg-hover);
  border-color: var(--border-strong);
}

.manage-card-wrap.is-swiped .manage-card {
  transform: translateX(calc(-1 * var(--delete-reveal)));
}

.manage-card-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.manage-card-row {
  font-size: 14px;
  color: var(--text-1);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-height: 1.4em;
}

.manage-card-title-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

.manage-card-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manage-partner-icon {
  font-size: 12px;
  line-height: 1;
  color: #db2777;
  flex-shrink: 0;
}

[data-theme="dark"] .manage-partner-icon {
  color: #f472b6;
}

.manage-card-row.is-meta {
  font-size: 12px;
  color: var(--text-2);
}

.manage-card-row.is-empty {
  color: transparent;
  user-select: none;
}

.manage-card.is-invalid .manage-card-row:not(.is-empty) {
  color: var(--status-danger);
  text-decoration: line-through;
}

.manage-card-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}

.manage-action {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 17px;
  transition: background-color 0.14s ease;
}

.manage-action:hover {
  background: var(--surface-hover);
}

.manage-action-edit {
  color: var(--brand-ink);
}

.manage-action-delete {
  color: var(--status-danger);
}

.custom-modal-enter-active .custom-dialog-panel {
  will-change: transform, opacity;
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.custom-modal-leave-active {
  pointer-events: none;
}

.custom-modal-leave-active .custom-dialog-panel {
  will-change: transform, opacity;
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.custom-modal-enter-from .custom-dialog-panel,
.custom-modal-leave-to .custom-dialog-panel {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.95);
}
</style>
