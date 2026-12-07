<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import * as endpoints from '@/api/endpoints';
import {
  ApiError,
  type ClassroomMetaResponse,
  type IdleClassroomItem,
  type TermConfig,
} from '@/api/types';
import FeatureSearchInput from '@/components/features/FeatureSearchInput.vue';
import DropdownMenu, { type DropdownOption } from '@/components/ui/DropdownMenu.vue';
import RefreshButton from '@/components/ui/RefreshButton.vue';
import StateBlock from '@/components/ui/StateBlock.vue';
import { useToast } from '@/composables/useToast';
import {
  formatDateOnly,
  getTermWeekInfo,
  mergeCoursesForTerm,
  parseDateOnly,
} from '@/domain/scheduleEngine';
import { useAuthStore } from '@/stores/auth';
import { useCustomCoursesStore } from '@/stores/customCourses';
import { useScheduleStore } from '@/stores/schedule';
import { formatApiError } from '@/utils/errorMessage';

type DropdownKey = 'term' | 'startNode' | 'endNode' | 'campus' | 'building';

const { t, tm } = useI18n();
const toast = useToast();
const authStore = useAuthStore();
const customStore = useCustomCoursesStore();
const scheduleStore = useScheduleStore();
const weekdays = computed(() => tm('schedule.weekdays') as string[]);

const selectedTermId = ref(scheduleStore.currentTermId || scheduleStore.effectiveTermId || '');
const resolvedTermId = ref('');
const dateStr = ref(formatDateOnly(new Date()));
const startNode = ref(1);
const endNode = ref(2);
const campusId = ref('');
const buildingId = ref('');

const roomSearch = ref('');

const meta = ref<ClassroomMetaResponse | null>(null);
const items = ref<IdleClassroomItem[]>([]);
const metaLoading = ref(false);
const querying = ref(false);
const isLoading = computed(() => metaLoading.value || querying.value);
const queriedOnce = ref(false);
const hasLoadedQuery = ref(false);
const unsupported = ref(false);
const errorText = ref('');
const CalendarPopover = defineAsyncComponent(
  () => import('@/components/ui/CalendarPopover.vue')
);
const calendarOpen = ref(false);
const calendarMounted = ref(false);
watch(calendarOpen, (open) => {
  if (open) calendarMounted.value = true;
});
const userPickedDate = ref(false);

const activeDropdown = ref<DropdownKey | null>(null);
const renderedDropdown = ref<DropdownKey | null>(null);
const dateBtnRef = ref<HTMLElement | null>(null);
const termBtnRef = ref<HTMLElement | null>(null);
const startNodeBtnRef = ref<HTMLElement | null>(null);
const endNodeBtnRef = ref<HTMLElement | null>(null);
const campusBtnRef = ref<HTMLElement | null>(null);
const buildingBtnRef = ref<HTMLElement | null>(null);

let metaSeq = 0;
let querySeq = 0;
let lastLoadedTermId = '';
let lastLoadedCampusId = '';
let lastQueriedParams: {
  termId: string;
  campusId: string;
  dateStr: string;
  startNode: number;
  endNode: number;
  buildingId: string;
} | null = null;
let unmounted = false;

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
    t('features.classrooms.term')
);

const calendarTermConfig = computed<TermConfig | null>(() => {
  const scheduleTerm = scheduleStore.scheduleData?.terms?.find(
    (term) => term.termId === activeTermId.value
  );
  if (scheduleTerm?.startDate) {
    return scheduleTerm;
  }
  const metaStart = meta.value?.startDate;
  if (metaStart) {
    const start = parseDateOnly(metaStart);
    const end = meta.value?.endDate ? parseDateOnly(meta.value.endDate) : null;
    const totalWeeks =
      start && end && end >= start
        ? Math.max(1, Math.floor((end.getTime() - start.getTime()) / (7 * 86400000)) + 1)
        : 20;
    return {
      termId: activeTermId.value,
      startDate: metaStart,
      totalWeeks,
      timeSlots: meta.value?.timeSlots || [],
      mergeableSections: [],
    };
  }
  return null;
});

const hasTermCalendar = computed(() => Boolean(calendarTermConfig.value?.startDate));

const termCourseSlotKeys = computed<Set<string>>(() => {
  const set = new Set<string>();
  const termId = activeTermId.value;
  if (!termId || !scheduleStore.scheduleData) return set;
  const customList = customStore.getForTerm(authStore.activeAccountId, termId);
  const courses = mergeCoursesForTerm(
    scheduleStore.scheduleData.courses || [],
    customList,
    termId
  );
  for (const course of courses) {
    if (course.weekday < 1 || course.weekday > 7) continue;
    for (const wk of course.weeks) {
      set.add(`${wk}-${course.weekday}`);
    }
  }
  return set;
});

const hasTermCourses = computed(() => termCourseSlotKeys.value.size > 0);

const weekStartDay = computed<1 | 7>(() => {
  const raw =
    meta.value?.weekStartDay ??
    calendarTermConfig.value?.weekStartDay ??
    authStore.currentSchool?.weekStartDay;
  return raw === 7 ? 7 : 1;
});
const isSundayFirstSchool = computed(() => weekStartDay.value === 7);

const minSelectableDate = computed<string>(() => {
  const start = meta.value?.startDate || '';
  if (!start || !isSundayFirstSchool.value) return start;
  const dt = parseDateOnly(start);
  if (!dt || dt.getDay() !== 1) return start;
  return formatDateOnly(new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - 1));
});

function hasCourseOnDate(date: string): boolean {
  const info = getTermWeekInfo(calendarTermConfig.value, date, isSundayFirstSchool.value);
  if (!info || info.outOfRange) return false;
  return termCourseSlotKeys.value.has(`${info.week}-${info.dayOfWeek}`);
}

function weekNumberForDate(date: string): number | null {
  const info = getTermWeekInfo(calendarTermConfig.value, date, isSundayFirstSchool.value);
  if (!info || info.outOfRange || info.week < 1) return null;
  return info.week;
}

const dateBtnLabel = computed<string>(() => {
  const info = getTermWeekInfo(calendarTermConfig.value, dateStr.value, isSundayFirstSchool.value);
  if (info) {
    const wd = weekdays.value[info.dayOfWeek - 1] || '';
    const wdPart = wd ? ` ${wd}` : '';
    const weekTag = info.outOfRange ? '' : ` · ${t('schedule.weekN', { n: info.week })}`;
    return `${dateStr.value}${wdPart}${weekTag}`;
  }
  const dt = parseDateOnly(dateStr.value);
  if (dt) {
    const rawDay = dt.getDay();
    const dayOfWeek = rawDay === 0 ? 7 : rawDay;
    const wd = weekdays.value[dayOfWeek - 1] || '';
    return wd ? `${dateStr.value} ${wd}` : dateStr.value;
  }
  return dateStr.value;
});

function resolveMaxNode(slots?: Array<{ section: number }>): number {
  if (!slots?.length) return 12;
  const maxSec = slots.reduce((acc, s) => Math.max(acc, s.section || 0), 0);
  return maxSec > 0 ? Math.min(12, maxSec) : 12;
}

const maxNode = computed(() => resolveMaxNode(meta.value?.timeSlots));

const nodeOptions = computed<DropdownOption[]>(() => {
  const slots = meta.value?.timeSlots || [];
  return Array.from({ length: maxNode.value }, (_, i) => {
    const n = i + 1;
    const slot = slots.find((s) => s.section === n);
    const clock = slot?.start && slot?.end ? `${slot.start}-${slot.end}` : undefined;
    return {
      value: String(n),
      label: t('features.classrooms.nodeLabel', { n }),
      badge: clock,
    };
  });
});

const campusOptions = computed<DropdownOption[]>(() => [
  { value: '', label: t('features.classrooms.allOption') },
  ...(meta.value?.campuses || []).map((c) => ({ value: c.id, label: c.name })),
]);

const buildingOptions = computed<DropdownOption[]>(() => [
  { value: '', label: t('features.classrooms.allOption') },
  ...(meta.value?.buildings || []).map((b) => ({ value: b.id, label: b.name })),
]);

const activeAnchorEl = computed<HTMLElement | null>(() => {
  switch (renderedDropdown.value) {
    case 'term':
      return termBtnRef.value;
    case 'startNode':
      return startNodeBtnRef.value;
    case 'endNode':
      return endNodeBtnRef.value;
    case 'campus':
      return campusBtnRef.value;
    case 'building':
      return buildingBtnRef.value;
    default:
      return null;
  }
});

const dropdownConfig = computed(() => {
  switch (renderedDropdown.value) {
    case 'term':
      return {
        ariaLabel: t('features.classrooms.term'),
        value: activeTermId.value,
        options: termOptions.value,
      };
    case 'startNode':
      return {
        ariaLabel: t('features.classrooms.startNode'),
        value: String(startNode.value),
        options: nodeOptions.value,
      };
    case 'endNode':
      return {
        ariaLabel: t('features.classrooms.endNode'),
        value: String(endNode.value),
        options: nodeOptions.value,
      };
    case 'campus':
      return {
        ariaLabel: t('features.classrooms.campus'),
        value: campusId.value,
        options: campusOptions.value,
      };
    case 'building':
      return {
        ariaLabel: t('features.classrooms.building'),
        value: buildingId.value,
        options: buildingOptions.value,
      };
    default:
      return { ariaLabel: '', value: '', options: [] };
  }
});

const hasLocationFilters = computed(
  () =>
    (meta.value?.campuses?.length || 0) > 0 || (meta.value?.buildings?.length || 0) > 0
);

const hasActiveFilter = computed(() =>
  Boolean(campusId.value || buildingId.value || roomSearch.value.trim())
);

const filteredRooms = computed(() => {
  const q = roomSearch.value.trim().toLowerCase();
  if (!q) return items.value;
  return items.value.filter((room) => {
    const haystack = [room.name, room.floor, room.seatCount]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
});

const classroomNameCollator = new Intl.Collator('zh-CN', { numeric: true });
const NORMAL_START_RE = /^[\p{L}\p{N}]/u;

function classroomNameRank(name: string): number {
  if (!name) return 2;
  return NORMAL_START_RE.test(name) ? 0 : 1;
}

function compareClassroomNames(a: string, b: string): number {
  const ta = a.trim();
  const tb = b.trim();
  const rankDiff = classroomNameRank(ta) - classroomNameRank(tb);
  if (rankDiff !== 0) return rankDiff;
  return classroomNameCollator.compare(ta, tb);
}

const displayRooms = computed<IdleClassroomItem[]>(() =>
  [...filteredRooms.value].sort((a, b) => compareClassroomNames(a.name || '', b.name || ''))
);

function formatFloor(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '0') return '';
  return /^-?\d+$/.test(trimmed) ? t('features.classrooms.floor', { n: trimmed }) : trimmed;
}

function formatSeatCount(raw: string): string {
  const trimmed = raw.trim();
  return /^-?\d+$/.test(trimmed) ? t('features.classrooms.seatCount', { n: trimmed }) : trimmed;
}

function formatRoomMeta(room: IdleClassroomItem): string {
  return [
    (room.floor || '').trim() ? formatFloor(room.floor!) : '',
    (room.seatCount || '').trim() ? formatSeatCount(room.seatCount!) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function optionLabel(options: DropdownOption[], value: string, prefix: string): string {
  const hit = options.find((o) => o.value === value);
  return hit && value ? hit.label : `${prefix}: ${t('features.classrooms.allOption')}`;
}

function toggleDropdown(key: DropdownKey): void {
  calendarOpen.value = false;
  if (activeDropdown.value === key) {
    activeDropdown.value = null;
  } else {
    renderedDropdown.value = key;
    activeDropdown.value = key;
  }
}

async function resetFilters(): Promise<void> {
  const hadServerFilter = Boolean(campusId.value || buildingId.value);
  const prevCampus = campusId.value;
  const prevBuilding = buildingId.value;
  roomSearch.value = '';
  if (!hadServerFilter) return;
  campusId.value = '';
  buildingId.value = '';
  if (prevCampus) {
    const status = await fetchMeta('');
    if (status === 'error' && meta.value && !unmounted) {
      campusId.value = prevCampus;
      buildingId.value = prevBuilding;
      return;
    }
    if (status !== 'ok' || unsupported.value) return;
  }
  void handleQuery(false);
}

function handleDateSelect(nextDate: string): void {
  userPickedDate.value = true;
  if (dateStr.value === nextDate) return;
  dateStr.value = nextDate;
  void handleQuery(false);
}

async function handleDropdownSelect(val: string): Promise<void> {
  const current = activeDropdown.value;
  if (!current) return;

  if (current === 'term') {
    if (activeTermId.value === val) return;
    const prevTermId = lastLoadedTermId;
    const prevUserPickedDate = userPickedDate.value;
    selectedTermId.value = val;
    userPickedDate.value = false;
    const status = await fetchMeta(campusId.value);
    if (status === 'ok' && !unsupported.value) {
      void handleQuery(false);
    } else if (status === 'error' && meta.value && !unmounted) {
      selectedTermId.value = prevTermId;
      userPickedDate.value = prevUserPickedDate;
    }
    return;
  }

  if (current === 'campus') {
    if (campusId.value === val) return;
    const prevCampusId = lastLoadedCampusId;
    campusId.value = val;
    const status = await fetchMeta(val);
    if (status === 'ok' && !unsupported.value) {
      void handleQuery(false);
    } else if (status === 'error' && meta.value && !unmounted) {
      campusId.value = prevCampusId;
    }
    return;
  }

  if (current === 'startNode') {
    const n = Number(val);
    if (startNode.value === n) return;
    startNode.value = n;
    if (endNode.value < n) endNode.value = n;
    void handleQuery(false);
    return;
  }

  if (current === 'endNode') {
    const n = Number(val);
    if (endNode.value === n) return;
    endNode.value = n;
    if (startNode.value > n) startNode.value = n;
    void handleQuery(false);
    return;
  }

  if (current === 'building') {
    if (buildingId.value === val) return;
    buildingId.value = val;
    void handleQuery(false);
  }
}

type MetaFetchStatus = 'ok' | 'superseded' | 'error';

async function fetchMeta(selectedCampus?: string, forceRefresh = false): Promise<MetaFetchStatus> {
  if (!authStore.hasCapability('classrooms')) {
    unsupported.value = true;
    return 'error';
  }
  const reqTermId = selectedTermId.value;
  const reqCampus = selectedCampus ?? '';
  const seq = ++metaSeq;
  querySeq += 1;
  querying.value = false;
  metaLoading.value = true;
  errorText.value = '';
  try {
    const res = await endpoints.getClassroomMeta({
      campusId: reqCampus || undefined,
      termId: reqTermId || undefined,
      refresh: forceRefresh,
    });
    if (unmounted || seq !== metaSeq) return 'superseded';
    meta.value = res;
    if (res.termId) {
      resolvedTermId.value = res.termId;
    }
    const effectiveCampus = res.campusId || reqCampus;
    if (res.campusId && !reqCampus) {
      campusId.value = res.campusId;
    }
    lastLoadedTermId = reqTermId;
    lastLoadedCampusId = effectiveCampus;

    const maxN = resolveMaxNode(res.timeSlots);
    if (startNode.value > maxN) startNode.value = maxN;
    if (endNode.value > maxN) endNode.value = maxN;
    if (endNode.value < startNode.value) endNode.value = startNode.value;

    if (!userPickedDate.value) {
      const today = formatDateOnly(new Date());
      let candidate = today;
      if (res.startDate && candidate < res.startDate) candidate = res.startDate;
      if (res.endDate && candidate > res.endDate) candidate = res.endDate;
      dateStr.value = candidate;
    }

    if (
      buildingId.value &&
      !(res.buildings || []).some((b) => b.id === buildingId.value)
    ) {
      buildingId.value = '';
    }
    if (
      !unsupported.value &&
      authStore.hasCapability('classrooms') &&
      dateStr.value &&
      startNode.value <= endNode.value
    ) {
      querying.value = true;
    }
    return 'ok';
  } catch (err) {
    if (unmounted || seq !== metaSeq) return 'superseded';
    if (err instanceof ApiError && err.code === 'UNSUPPORTED_CAPABILITY') {
      unsupported.value = true;
    } else {
      const msg = formatApiError(err);
      if (hasLoadedQuery.value) {
        toast.error(msg);
      } else {
        errorText.value = msg;
      }
    }
    return 'error';
  } finally {
    if (!unmounted && seq === metaSeq) {
      metaLoading.value = false;
    }
  }
}

async function handleQuery(forceRefresh = false): Promise<void> {
  if (!authStore.hasCapability('classrooms')) {
    querying.value = false;
    unsupported.value = true;
    return;
  }
  if (!dateStr.value) {
    querying.value = false;
    return;
  }
  if (startNode.value > endNode.value) {
    querying.value = false;
    errorText.value = t('features.classrooms.invalidNodes');
    queriedOnce.value = true;
    return;
  }
  const reqParams = {
    termId: activeTermId.value,
    campusId: campusId.value,
    dateStr: dateStr.value,
    startNode: startNode.value,
    endNode: endNode.value,
    buildingId: buildingId.value,
  };
  const seq = ++querySeq;
  querying.value = true;
  errorText.value = '';
  try {
    const res = await endpoints.getIdleClassrooms({
      date: reqParams.dateStr,
      startNode: reqParams.startNode,
      endNode: reqParams.endNode,
      termId: reqParams.termId || undefined,
      campusId: reqParams.campusId || undefined,
      buildingId: reqParams.buildingId || undefined,
      refresh: forceRefresh,
    });
    if (unmounted || seq !== querySeq) return;
    if (res.campusId && !campusId.value) {
      campusId.value = res.campusId;
    }
    items.value = res.items || [];
    lastQueriedParams = reqParams;
    queriedOnce.value = true;
    hasLoadedQuery.value = true;
  } catch (err) {
    if (unmounted || seq !== querySeq) return;
    if (err instanceof ApiError && err.code === 'UNSUPPORTED_CAPABILITY') {
      unsupported.value = true;
    } else {
      const msg = formatApiError(err);
      if (hasLoadedQuery.value && lastQueriedParams) {
        if (
          lastQueriedParams.termId === reqParams.termId &&
          lastQueriedParams.campusId === reqParams.campusId
        ) {
          dateStr.value = lastQueriedParams.dateStr;
          startNode.value = lastQueriedParams.startNode;
          endNode.value = lastQueriedParams.endNode;
          buildingId.value = lastQueriedParams.buildingId;
          toast.error(msg);
        } else {
          items.value = [];
          errorText.value = msg;
        }
      } else {
        errorText.value = msg;
      }
    }
  } finally {
    if (!unmounted && seq === querySeq) {
      querying.value = false;
    }
  }
}

async function handleToolbarRefresh(): Promise<void> {
  const status = await fetchMeta(campusId.value, true);
  if (status === 'ok' && !unsupported.value) {
    await handleQuery(true);
  }
}

async function initAndQuery(): Promise<void> {
  if (!scheduleStore.scheduleData) {
    scheduleStore.hydrateFromCache();
    if (!scheduleStore.scheduleData && authStore.hasCapability('schedule')) {
      void scheduleStore.refresh().catch(() => undefined);
    }
  }
  if (!selectedTermId.value) {
    await scheduleStore.ensureTermsLoaded();
    if (unmounted) return;
    const fallbackTermId = scheduleStore.currentTermId || scheduleStore.effectiveTermId;
    if (!selectedTermId.value && fallbackTermId) {
      selectedTermId.value = fallbackTermId;
    }
  }
  lastLoadedTermId = selectedTermId.value;
  lastLoadedCampusId = campusId.value;
  const status = await fetchMeta(campusId.value);
  if (status === 'ok' && !unsupported.value) {
    await handleQuery(false);
  }
}

function handleRetry(): void {
  if (!meta.value) {
    void initAndQuery();
  } else {
    void handleQuery(false);
  }
}

onMounted(() => {
  void initAndQuery();
});

onBeforeUnmount(() => {
  unmounted = true;
  metaSeq += 1;
  querySeq += 1;
});
</script>

<template>
  <div class="feat-module">
    <div class="classrooms-toolbar">
      <div class="classrooms-form">
        <div class="classrooms-toolbar-row">
          <button
            v-if="termOptions.length > 0"
            ref="termBtnRef"
            type="button"
            class="pill-btn num"
            :class="{ 'is-open': activeDropdown === 'term' }"
            aria-haspopup="listbox"
            :aria-expanded="activeDropdown === 'term'"
            @click="toggleDropdown('term')"
          >
            <span>{{ activeTermLabel }}</span>
            <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
          </button>

          <button
            ref="dateBtnRef"
            type="button"
            class="pill-btn num"
            :class="{ 'is-open': calendarOpen }"
            aria-haspopup="dialog"
            :aria-expanded="calendarOpen"
            :aria-label="t('features.classrooms.date')"
            @click="
              activeDropdown = null;
              calendarOpen = !calendarOpen;
            "
          >
            <i class="ri-calendar-line" aria-hidden="true"></i>
            <span>{{ dateBtnLabel }}</span>
            <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
          </button>

          <div class="node-pair">
            <button
              ref="startNodeBtnRef"
              type="button"
              class="pill-btn num"
              :class="{ 'is-open': activeDropdown === 'startNode' }"
              aria-haspopup="listbox"
              :aria-expanded="activeDropdown === 'startNode'"
              @click="toggleDropdown('startNode')"
            >
              <span>{{ t('features.classrooms.nodeLabel', { n: startNode }) }}</span>
              <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
            </button>

            <span class="node-sep">-</span>

            <button
              ref="endNodeBtnRef"
              type="button"
              class="pill-btn num"
              :class="{ 'is-open': activeDropdown === 'endNode' }"
              aria-haspopup="listbox"
              :aria-expanded="activeDropdown === 'endNode'"
              @click="toggleDropdown('endNode')"
            >
              <span>{{ t('features.classrooms.nodeLabel', { n: endNode }) }}</span>
              <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
            </button>
          </div>

          <FeatureSearchInput
            v-if="!hasLocationFilters"
            v-model="roomSearch"
            class="toolbar-search"
            :placeholder="t('features.classrooms.roomSearchPlaceholder')"
          />

          <RefreshButton
            class="toolbar-refresh"
            :loading="isLoading"
            :aria-label="t('features.classrooms.query')"
            @refresh="handleToolbarRefresh"
          />
        </div>

        <div v-if="hasLocationFilters" class="classrooms-filter-row">
          <button
            v-if="(meta?.campuses?.length || 0) > 0"
            ref="campusBtnRef"
            type="button"
            class="pill-btn"
            :class="{ 'is-open': activeDropdown === 'campus', tonal: Boolean(campusId) }"
            aria-haspopup="listbox"
            :aria-expanded="activeDropdown === 'campus'"
            @click="toggleDropdown('campus')"
          >
            <span>{{ optionLabel(campusOptions, campusId, t('features.classrooms.campus')) }}</span>
            <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
          </button>

          <button
            v-if="(meta?.buildings?.length || 0) > 0"
            ref="buildingBtnRef"
            type="button"
            class="pill-btn"
            :class="{ 'is-open': activeDropdown === 'building', tonal: Boolean(buildingId) }"
            aria-haspopup="listbox"
            :aria-expanded="activeDropdown === 'building'"
            @click="toggleDropdown('building')"
          >
            <span>{{
              optionLabel(buildingOptions, buildingId, t('features.classrooms.building'))
            }}</span>
            <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
          </button>

          <FeatureSearchInput
            v-model="roomSearch"
            class="toolbar-search"
            :placeholder="t('features.classrooms.roomSearchPlaceholder')"
          />
        </div>
      </div>

      <div
        v-if="queriedOnce && !isLoading && !errorText && !unsupported && displayRooms.length > 0"
        class="classrooms-sub-row num"
      >
        <div class="classrooms-summary">
          <span>
            {{ t('features.classrooms.resultCount', { n: displayRooms.length }) }}
          </span>
        </div>
      </div>
    </div>

    <StateBlock
      :loading="isLoading"
      :unsupported="unsupported"
      :error="errorText"
      :empty="queriedOnce && !isLoading && !errorText && !displayRooms.length"
      :empty-text="
        hasActiveFilter ? t('features.classrooms.noMatch') : t('features.classrooms.empty')
      "
      :empty-action-text="hasActiveFilter ? t('app.reset') : ''"
      @retry="handleRetry"
      @empty-action="resetFilters"
    />

    <div v-if="!isLoading && displayRooms.length && !unsupported && !errorText" class="rooms-matrix-wrap">
      <div
        class="rooms-matrix"
        :class="{
          'cols-1': displayRooms.length === 1,
          'cols-2': displayRooms.length === 2,
        }"
      >
        <div
          v-for="(room, idx) in displayRooms"
          :key="`${room.name}-${idx}`"
          class="room-cell num"
        >
          <span class="room-name">{{ room.name || '-' }}</span>
          <span v-if="formatRoomMeta(room)" class="room-meta">{{ formatRoomMeta(room) }}</span>
        </div>
      </div>
    </div>

    <CalendarPopover
      v-if="calendarOpen || calendarMounted"
      :open="calendarOpen"
      :anchor-el="dateBtnRef"
      :model-value="dateStr"
      :has-course-on-date="hasTermCourses ? hasCourseOnDate : undefined"
      :week-number-for-date="hasTermCalendar ? weekNumberForDate : undefined"
      :week-start-day="weekStartDay"
      :min-date="minSelectableDate"
      :max-date="meta?.endDate || ''"
      :aria-label="t('features.classrooms.date')"
      @update:model-value="handleDateSelect"
      @close="calendarOpen = false"
    />

    <DropdownMenu
      :open="activeDropdown !== null"
      :anchor-el="activeAnchorEl"
      :model-value="dropdownConfig.value"
      :options="dropdownConfig.options"
      :aria-label="dropdownConfig.ariaLabel"
      @update:model-value="handleDropdownSelect"
      @close="activeDropdown = null"
    />
  </div>
</template>

<style scoped>
.feat-module {
  flex: 1 0 auto;
}

.classrooms-toolbar {
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.classrooms-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.classrooms-toolbar-row,
.classrooms-filter-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.node-pair {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.node-sep {
  font-size: 12px;
  color: var(--text-3);
}

.toolbar-search {
  flex: 1;
  min-width: 150px;
}

.classrooms-sub-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}

.classrooms-summary {
  margin-inline-start: auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  font-size: 12px;
  line-height: 1.2;
  color: var(--text-3);
}

.rooms-matrix-wrap {
  flex-shrink: 0;
  overflow-x: clip;
}

.rooms-matrix {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-inline-end: -1px;
}

.rooms-matrix.cols-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.rooms-matrix.cols-1 {
  grid-template-columns: minmax(0, 1fr);
}

.room-cell {
  padding: 13px 22px;
  border-bottom: 1px solid var(--border);
  border-inline-end: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  transition: background-color 0.14s ease;
}

.room-cell:hover {
  background: var(--surface-hover);
}

.room-name {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--text-1);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-meta {
  font-size: 12px;
  line-height: 1.35;
  color: var(--text-3);
  white-space: nowrap;
  flex-shrink: 0;
}

@container app (max-width: 759px) {
  .rooms-matrix {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .rooms-matrix.cols-1 {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container app (max-width: 599px) {
  .classrooms-toolbar {
    padding: 10px 16px;
  }

  .room-cell {
    padding: 12px 16px;
  }
}

@container app (max-width: 499px) {
  .rooms-matrix,
  .rooms-matrix.cols-2 {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
