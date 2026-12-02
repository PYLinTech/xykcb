<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { QrcodeSvg } from 'qrcode.vue';
import {
  QrcodeCapture,
  QrcodeDropZone,
  setZXingModuleOverrides,
  type DetectedBarcode,
} from 'vue-qrcode-reader';
import * as endpoints from '@/api/endpoints';
import type { ScheduleResponse, TermConfig } from '@/api/types';
import DropdownMenu, { type DropdownOption } from '@/components/ui/DropdownMenu.vue';
import SegmentedControl from '@/components/ui/SegmentedControl.vue';
import SlideDrawer from '@/components/ui/SlideDrawer.vue';
import DutyExportDialog from './DutyExportDialog.vue';
import DutyManualMemberDialog from './DutyManualMemberDialog.vue';
import { useBackClose } from '@/composables/useEscapeClose';
import { useToast } from '@/composables/useToast';
import {
  isMiniappBridgeConfigured,
  saveFileToMiniapp,
  scanQrFromMiniapp,
} from '@/platform/miniappBridge';
import {
  buildBusyRunsFromCourses,
  decodeDutyPayload,
  encodeDutyPayload,
} from '@/domain/dutyCodec';
import {
  buildDutyCellKey,
  buildDutySlots,
  computeMemberShiftCounts,
  computeTermDateDiffDays,
  getCellAvailability,
  isMemberCoveredForWeeks,
  resolveTargetWeeks,
  type DutyCellKey,
  type DutyGranularity,
  type DutyMember,
  type DutySlot,
} from '@/domain/dutyScheduler';
import { detectCurrentTermAndWeek, getTermWeekInfo, mergeCoursesForTerm } from '@/domain/scheduleEngine';
import { useAuthStore } from '@/stores/auth';
import { useCustomCoursesStore } from '@/stores/customCourses';
import {
  useDutyHelperStore,
  type DutyHistoryRecord,
  type DutyWizardStep,
} from '@/stores/dutyHelper';
import { useScheduleStore } from '@/stores/schedule';
import { getAppBridge } from '@/utils/appBridge';
import { formatApiError } from '@/utils/errorMessage';
import {
  exportDutyFreeTimeXlsx,
  exportDutyXlsx,
  formatWeekdayWithDate,
  type DutyExportContentMode,
} from '@/utils/exportDuty';

// Route ZXing WASM loading to locally bundled public/wasm/zxing_reader.wasm so decoding works offline.
setZXingModuleOverrides({
  locateFile: (path: string, prefix: string) =>
    path.endsWith('.wasm') ? `${import.meta.env.BASE_URL}wasm/${path}` : `${prefix}${path}`,
});

const { t, tm, locale } = useI18n();
const toast = useToast();
const authStore = useAuthStore();
const customStore = useCustomCoursesStore();
const scheduleStore = useScheduleStore();
const dutyStore = useDutyHelperStore();

const stepDirection = ref<'next' | 'prev'>('next');

const qrHostRef = ref<HTMLElement | null>(null);
const shareTermBtnRef = ref<HTMLElement | null>(null);
const shareWeekBtnRef = ref<HTMLElement | null>(null);
const activeShareDropdown = ref<'term' | 'week' | null>(null);
const renderedShareDropdown = ref<'term' | 'week' | null>(null);
const shareTermId = ref('');
const shareWeek = ref<number>(0);
const shareTermLoading = ref(false);
const extraTermSchedules = ref<Record<string, ScheduleResponse>>({});
let shareTermFetchSeq = 0;

const isDragOver = ref(false);
const loadingSchedule = ref(false);
const activeCellKey = ref<DutyCellKey | null>(null);
const editingMemberId = ref<string | null>(null);
const editingMemberName = ref('');
const renameInputRef = ref<HTMLInputElement | HTMLInputElement[] | null>(null);
const editingShareLabel = ref(false);
const editingShareLabelDraft = ref('');
const shareLabelInputRef = ref<HTMLInputElement | null>(null);
const manualDialogOpen = ref(false);
const exportDialogOpen = ref(false);
const exportTargetRecord = ref<DutyHistoryRecord | null>(null);

function closeTransientUi(): void {
  activeShareDropdown.value = null;
  activeScheduleWeekDropdown.value = null;
  matrixWeekDropdownOpen.value = false;
  activeCellKey.value = null;
  manualDialogOpen.value = false;
  exportDialogOpen.value = false;
  exportTargetRecord.value = null;
  editingMemberId.value = null;
  editingMemberName.value = '';
  editingShareLabel.value = false;
}

function goHome(): void {
  if (dutyStore.viewMode === 'home') return;
  stepDirection.value = 'prev';
  closeTransientUi();
  dutyStore.viewMode = 'home';
}

function openShare(): void {
  stepDirection.value = 'next';
  closeTransientUi();
  dutyStore.viewMode = 'share';
}

function openHistory(): void {
  stepDirection.value = dutyStore.viewMode === 'schedule' ? 'prev' : 'next';
  closeTransientUi();
  dutyStore.viewMode = 'history';
}

function startScheduling(): void {
  stepDirection.value = 'next';
  closeTransientUi();
  if (dutyStore.activeHistoryId) {
    dutyStore.resetDraft();
  } else {
    dutyStore.openedFromHistory = false;
    dutyStore.step = 1;
  }
  dutyStore.viewMode = 'schedule';
}

function goToStep(target: DutyWizardStep): void {
  if (dutyStore.viewMode === 'schedule' && target === dutyStore.step) return;
  stepDirection.value = target >= dutyStore.step ? 'next' : 'prev';
  closeTransientUi();
  dutyStore.viewMode = 'schedule';
  dutyStore.step = target;
}

useBackClose(
  () => dutyStore.viewMode !== 'home',
  20,
  () => {
    if (dutyStore.viewMode === 'schedule' && dutyStore.step > 1) {
      if (dutyStore.openedFromHistory && dutyStore.step === 4) {
        openHistory();
      } else {
        goToStep((dutyStore.step - 1) as DutyWizardStep);
      }
      return;
    }
    goHome();
  }
);

const granularityOptions = computed(() => [
  { value: 'large', label: t('mine.duty.granularityLarge') },
  { value: 'small', label: t('mine.duty.granularitySmall') },
]);

const weekdayModeOptions = computed(() => [
  { value: 'five', label: t('mine.duty.daysFive') },
  { value: 'seven', label: t('mine.duty.daysSeven') },
]);

const defaultWatermark = computed(() => {
  const classAndName = [authStore.user?.className, authStore.user?.name]
    .filter(Boolean)
    .join('')
    .replace(/\s+/g, '');
  if (classAndName) return classAndName;
  return (authStore.user?.studentId || authStore.account || t('app.title')).replace(/\s+/g, '');
});

const shareWatermarkModel = computed<string>(() =>
  (dutyStore.customShareLabel !== null ? dutyStore.customShareLabel : defaultWatermark.value).replace(
    /\s+/g,
    ''
  )
);

const ownCourses = computed(() =>
  scheduleStore.mergedCourses.filter((c) => c.ownerRole !== 'secondary')
);

const ownMaxSections = computed(() => {
  const slotMax = scheduleStore.timeSlots.reduce((acc, s) => Math.max(acc, s.section), 0);
  const courseMax = ownCourses.value.reduce(
    (acc, c) => c.sections.reduce((inner, s) => Math.max(inner, s), acc),
    0
  );
  return Math.max(10, slotMax, courseMax);
});

const ownTotalWeeks = computed(() =>
  Math.max(1, Math.min(32, scheduleStore.totalWeeks || 20))
);

const ownTermStartDate = computed(() => scheduleStore.activeTermConfig?.startDate || '');

const hasOwnScheduleLoaded = computed(
  () =>
    Boolean(scheduleStore.scheduleData) ||
    ownCourses.value.length > 0 ||
    scheduleStore.availableTerms.length > 0
);

const activeShareTermId = computed(
  () => shareTermId.value || scheduleStore.effectiveTermId || scheduleStore.currentTermId || ''
);

const shareTermOptions = computed<DropdownOption[]>(() =>
  scheduleStore.availableTerms.map((term) => ({
    value: term.termId,
    label: term.name || term.termId,
    badge:
      term.termId === scheduleStore.currentTermId ? t('schedule.currentTermTag') : undefined,
  }))
);

const shareTermLabel = computed(
  () =>
    shareTermOptions.value.find((o) => o.value === activeShareTermId.value)?.label ||
    activeShareTermId.value ||
    t('schedule.selectTerm')
);

const shareTermSourceData = computed<ScheduleResponse | null>(() => {
  const target = activeShareTermId.value;
  if (!target) return scheduleStore.scheduleData;
  if (scheduleStore.scheduleData?.terms?.some((t) => t.termId === target)) {
    return scheduleStore.scheduleData;
  }
  return extraTermSchedules.value[target] || scheduleStore.scheduleData;
});

const shareTermConfig = computed<TermConfig | null>(() => {
  const target = activeShareTermId.value;
  const fromMain = scheduleStore.scheduleData?.terms?.find((t) => t.termId === target);
  if (fromMain) return fromMain;
  const fromExtra = extraTermSchedules.value[target]?.terms?.find((t) => t.termId === target);
  if (fromExtra) return fromExtra;
  return scheduleStore.activeTermConfig;
});

const shareTotalWeeks = computed(() =>
  Math.max(1, Math.min(32, shareTermConfig.value?.totalWeeks || 20))
);

const shareTermStartDate = computed(() => shareTermConfig.value?.startDate || '');

const shareTermCurrentWeek = computed(() => {
  if (!shareTermConfig.value) return 0;
  const detected = detectCurrentTermAndWeek(
    [shareTermConfig.value],
    activeShareTermId.value,
    scheduleStore.todayStr
  );
  return detected.week;
});

const shareWeekOptions = computed<DropdownOption[]>(() => {
  const opts: DropdownOption[] = [{ value: '0', label: t('mine.duty.allWeeksOption') }];
  const curW =
    activeShareTermId.value === scheduleStore.currentTermId ? shareTermCurrentWeek.value : 0;
  for (let w = 1; w <= shareTotalWeeks.value; w++) {
    opts.push({
      value: String(w),
      label: t('schedule.weekN', { n: w }),
      badge: w === curW ? t('schedule.currentWeekTag') : undefined,
    });
  }
  return opts;
});

const shareWeekLabel = computed(() =>
  shareWeek.value === 0
    ? t('mine.duty.allWeeksOption')
    : t('schedule.weekN', { n: shareWeek.value })
);

const shareDropdownAnchor = computed(() =>
  renderedShareDropdown.value === 'term' ? shareTermBtnRef.value : shareWeekBtnRef.value
);

const shareDropdownConfig = computed(() => {
  if (renderedShareDropdown.value === 'term') {
    return {
      value: activeShareTermId.value,
      options: shareTermOptions.value,
      ariaLabel: t('schedule.selectTerm'),
      minWidth: 204,
    };
  }
  return {
    value: String(shareWeek.value),
    options: shareWeekOptions.value,
    ariaLabel: t('schedule.selectWeek'),
    minWidth: 152,
  };
});

function toggleShareDropdown(kind: 'term' | 'week'): void {
  if (activeShareDropdown.value === kind) {
    activeShareDropdown.value = null;
  } else {
    renderedShareDropdown.value = kind;
    activeShareDropdown.value = kind;
  }
}

async function selectShareTerm(nextTermId: string): Promise<void> {
  if (!nextTermId || nextTermId === activeShareTermId.value) return;
  shareTermId.value = nextTermId;
  const hasMain = scheduleStore.scheduleData?.terms?.some((t) => t.termId === nextTermId);
  const hasExtra = Boolean(extraTermSchedules.value[nextTermId]);
  if (hasMain || hasExtra || !authStore.isLoggedIn || !authStore.hasCapability('schedule')) {
    return;
  }
  const reqAccountId = authStore.activeAccountId;
  const seq = ++shareTermFetchSeq;
  shareTermLoading.value = true;
  try {
    const res = await endpoints.getSchedule({ termId: nextTermId, scope: 'term' });
    if (seq !== shareTermFetchSeq || authStore.activeAccountId !== reqAccountId) return;
    extraTermSchedules.value = {
      ...extraTermSchedules.value,
      [nextTermId]: res,
    };
  } catch (err) {
    if (seq === shareTermFetchSeq) {
      toast.error(formatApiError(err));
    }
  } finally {
    if (seq === shareTermFetchSeq) {
      shareTermLoading.value = false;
    }
  }
}

onBeforeUnmount(() => {
  shareTermFetchSeq += 1;
});

function handleShareDropdownSelect(val: string): void {
  if (renderedShareDropdown.value === 'term') {
    void selectShareTerm(val);
  } else {
    const parsed = Number(val);
    if (Number.isInteger(parsed) && parsed >= 0) {
      shareWeek.value = Math.min(shareTotalWeeks.value, parsed);
    }
  }
}

const shareCourses = computed(() => {
  const targetTerm = activeShareTermId.value;
  if (!targetTerm) return [];
  const remoteCourses = shareTermSourceData.value?.courses || [];
  const customList = customStore.getForTerm(authStore.activeAccountId, targetTerm);
  return mergeCoursesForTerm(remoteCourses, customList, targetTerm);
});

const shareMaxSections = computed(() => {
  const slots = shareTermConfig.value?.timeSlots || scheduleStore.timeSlots;
  const slotMax = slots.reduce((acc, s) => Math.max(acc, s.section), 0);
  const courseMax = shareCourses.value.reduce(
    (acc, c) => c.sections.reduce((inner, s) => Math.max(inner, s), acc),
    0
  );
  return Math.max(10, slotMax, courseMax);
});

const shareRuns = computed(() =>
  buildBusyRunsFromCourses(
    shareCourses.value,
    shareTotalWeeks.value,
    shareMaxSections.value,
    shareWeek.value
  )
);

const shareEncoded = computed(() =>
  encodeDutyPayload({
    termId: activeShareTermId.value,
    startDate: shareTermStartDate.value,
    totalWeeks: shareTotalWeeks.value,
    maxSections: shareMaxSections.value,
    scopeWeek: shareWeek.value,
    watermark: shareWatermarkModel.value || defaultWatermark.value,
    runs: shareRuns.value,
  })
);

async function startEditShareLabel(): Promise<void> {
  editingShareLabel.value = true;
  editingShareLabelDraft.value = shareWatermarkModel.value || defaultWatermark.value;
  await nextTick();
  shareLabelInputRef.value?.focus();
  shareLabelInputRef.value?.select();
}

function commitEditShareLabel(): void {
  if (!editingShareLabel.value) return;
  const normalized = editingShareLabelDraft.value.replace(/\s+/g, '');
  if (!normalized || normalized === defaultWatermark.value) {
    dutyStore.customShareLabel = null;
  } else {
    dutyStore.customShareLabel = normalized;
  }
  editingShareLabel.value = false;
  editingShareLabelDraft.value = '';
}

function cancelEditShareLabel(): void {
  editingShareLabel.value = false;
  editingShareLabelDraft.value = '';
}

watch(
  () => authStore.activeAccountId,
  () => {
    shareTermFetchSeq += 1;
    shareTermLoading.value = false;
    extraTermSchedules.value = {};
    shareTermId.value = scheduleStore.effectiveTermId || scheduleStore.currentTermId || '';
    shareWeek.value = 0;
    editingShareLabel.value = false;
    editingShareLabelDraft.value = '';
  },
  { immediate: true }
);

watch(
  () => scheduleStore.effectiveTermId,
  (nextId) => {
    if (!shareTermId.value && nextId) {
      shareTermId.value = nextId;
    }
  }
);

watch(shareTotalWeeks, (maxW) => {
  if (shareWeek.value > maxW) {
    shareWeek.value = 0;
  }
});

watch(
  () => [dutyStore.viewMode, dutyStore.step] as const,
  () => {
    closeTransientUi();
  }
);

onMounted(() => {
  void scheduleStore.ensureTermsLoaded();
});

async function handleLoadOwnSchedule(): Promise<void> {
  if (loadingSchedule.value) return;
  loadingSchedule.value = true;
  try {
    await scheduleStore.refresh({ scope: 'all', force: false });
  } catch (err) {
    toast.error(formatApiError(err));
  } finally {
    loadingSchedule.value = false;
  }
}

const APP_LOGO_SVG_PATH =
  'M758.5,661.6A6.8,6.8 0,0 1,765.7 654.5a129.6,129.6 0,0 0,-7.2 -259.1L694,395.4a6.8,6.8 0,0 1,-7.2 -7.2l-2.9,-22.9a170.2,170.2 0,0 0,-338.4 0l-2.9,21.5a6.8,6.8 0,0 1,-7.2 7.2l-21.5,1.4c-65.9,2.9 -117.6,61.5 -117.6,128.8A131.4,131.4 0,0 0,319.8 654.5a6.8,6.8 0,0 1,7.2 7.2v53a6.8,6.8 0,0 1,-7.2 7.2,197.4 197.4,0 0,1 -38.7,-389.4 238.6,238.6 0,0 1,464.5 -4.3h12.9a196.9,196.9 0,0 1,7.2 393.6,6.8 6.8,0 0,1 -7.2,-7.2v-53zM637.2,509.5a38,38 0,0 1,-76 0c0,-25.8 38.7,-64.4 38.7,-64.4s37.3,38.6 37.3,64.4zM496.7,615.5a55,55 0,0 1,-56 55.8,56.3 56.3,0 0,1 -57.3,-55.8c0,-38.6 57.3,-95.9 57.3,-95.9s55.9,57.2 55.9,95.9zM688.9,774.3a93.2,93.2 0,0 1,-186.4 0c0,-63 93.2,-147.4 93.2,-147.4s93.2,84.4 93.2,147.4z';

function saveShareQrImage(): void {
  const sourceSvg = qrHostRef.value?.querySelector('svg');
  const fgPathEl = sourceSvg?.querySelector('path');
  const fgPath = fgPathEl?.getAttribute('d');
  const numCells = sourceSvg?.viewBox?.baseVal?.width || 0;
  if (!fgPathEl || !fgPath || numCells <= 0) return;

  const label = (shareWatermarkModel.value || defaultWatermark.value).slice(0, 32);
  const metaLine = [shareTermLabel.value, shareWeekLabel.value].filter(Boolean).join(' · ');

  const exportScale = 3;
  const cardWidth = 600;
  const padX = 40;
  const headerHeight = 76;
  const qrTop = headerHeight + 28;
  const qrDrawSize = 460;
  const footerHeight = 112;
  const cardHeight = qrTop + qrDrawSize + footerHeight;

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = cardWidth * exportScale;
  exportCanvas.height = cardHeight * exportScale;
  const ctx = exportCanvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(exportScale, exportScale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cardWidth, cardHeight);

  const brandColor =
    getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#22c55e';
  const headerCenterY = headerHeight / 2;
  const logoW = 28;
  const logoH = 24;

  ctx.save();
  ctx.translate(padX, headerCenterY - logoH / 2);
  ctx.scale(logoW / 920, logoH / 800);
  ctx.translate(-88, -112);
  ctx.fillStyle = brandColor;
  ctx.fill(new Path2D(APP_LOGO_SVG_PATH));
  ctx.restore();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(t('mine.duty.qrHeaderTitle'), padX + logoW + 10, headerCenterY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = '500 15px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(t('mine.duty.qrHeaderTag'), cardWidth - padX, headerCenterY);

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(padX, headerHeight, cardWidth - padX * 2, 1);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = '600 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(label, cardWidth / 2, qrTop + qrDrawSize + 38, cardWidth - 64);

  if (metaLine) {
    ctx.fillStyle = '#475569';
    ctx.font = '400 15px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(metaLine, cardWidth / 2, qrTop + qrDrawSize + 72, cardWidth - 64);
  }

  ctx.restore();

  // Draw QR vector path in physical pixels with integer module sizing for razor-sharp edges.
  const targetQrPx = qrDrawSize * exportScale;
  const modulePx = Math.max(1, Math.floor(targetQrPx / numCells));
  const actualQrPx = modulePx * numCells;
  const qrOffsetX = Math.round((exportCanvas.width - actualQrPx) / 2);
  const qrOffsetY = Math.round(qrTop * exportScale + (targetQrPx - actualQrPx) / 2);

  ctx.save();
  ctx.translate(qrOffsetX, qrOffsetY);
  ctx.scale(modulePx, modulePx);
  ctx.fillStyle = fgPathEl.getAttribute('fill') || '#0f172a';
  ctx.fill(new Path2D(fgPath));
  ctx.restore();

  const safeName = label.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'schedule';
  const filename = `${t('mine.duty.qrFilenamePrefix')}_${safeName}.png`;
  if (isMiniappBridgeConfigured()) {
    exportCanvas.toBlob((blob) => {
      if (!blob) return;
      void saveFileToMiniapp(blob, filename, 'image').then((res) => {
        if (res.ok) {
          toast.success(t('mine.duty.qrSaved'));
        } else {
          toast.error(t('features.grades.exportFailed'));
        }
      });
    }, 'image/png');
    return;
  }
  const link = document.createElement('a');
  link.download = filename;
  link.href = exportCanvas.toDataURL('image/png');
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  toast.success(t('mine.duty.qrSaved'));
}

// --- Scheduling mode logic ---
const maxMemberWeeks = computed(() =>
  dutyStore.members.reduce((acc, m) => Math.max(acc, m.totalWeeks), ownTotalWeeks.value)
);

const detectedCurrentWeek = computed<number>(() => {
  if ((scheduleStore.scheduleData?.terms?.length || 0) > 0) {
    return scheduleStore.currentTermAndWeek.week;
  }
  const memberWithStart = dutyStore.members.find((m) => Boolean(m.startDate));
  if (memberWithStart?.startDate) {
    const info = getTermWeekInfo(
      {
        termId: memberWithStart.termId,
        name: memberWithStart.termId,
        startDate: memberWithStart.startDate,
        totalWeeks: memberWithStart.totalWeeks,
        timeSlots: [],
        mergeableSections: [],
      },
      scheduleStore.todayStr
    );
    if (info && !info.outOfRange) {
      return info.week;
    }
  }
  return scheduleStore.currentTermAndWeek.week;
});

watch(
  () => [detectedCurrentWeek.value, maxMemberWeeks.value] as const,
  ([curWeek, total]) => {
    dutyStore.syncDefaultWeek(curWeek, total);
  },
  { immediate: true }
);

const maxMemberSections = computed(() =>
  dutyStore.members.reduce(
    (acc, m) => Math.max(acc, m.maxSections),
    Math.max(ownMaxSections.value, dutyStore.loadedRecordMaxSections)
  )
);

const scheduleSlots = computed<DutySlot[]>(() =>
  buildDutySlots(
    dutyStore.config.granularity,
    maxMemberSections.value,
    scheduleStore.largeSectionInfo.groups,
    scheduleStore.timeSlots
  )
);

const activeWeekdays = computed<number[]>(() =>
  dutyStore.config.includeWeekend ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5]
);

const targetWeeks = computed<number[]>(() =>
  resolveTargetWeeks(dutyStore.config, maxMemberWeeks.value)
);

const activeWeekList = computed<number[]>(() => [dutyStore.activeWeek]);

watch(
  targetWeeks,
  (weeks) => {
    if (weeks.length > 0 && !weeks.includes(dutyStore.activeWeek)) {
      dutyStore.setActiveWeek(weeks[0]);
    }
  },
  { immediate: true }
);

const activeScopeDesc = computed(() =>
  targetWeeks.value.length <= 1
    ? t('mine.duty.weekSingleDesc', { week: targetWeeks.value[0] || 1 })
    : t('mine.duty.weekRangeDesc', {
        start: targetWeeks.value[0] || 1,
        end: targetWeeks.value[targetWeeks.value.length - 1] || 1,
      })
);

const weekdayShortNames = computed<string[]>(() => {
  const raw = tm('schedule.weekdays');
  return Array.isArray(raw) ? (raw as string[]) : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
});

const weekdayLabelMap = computed<Record<number, string>>(() => {
  const map: Record<number, string> = {};
  for (let i = 1; i <= 7; i++) {
    map[i] = weekdayShortNames.value[i - 1] || String(i);
  }
  return map;
});

const referenceStartDate = computed(() => {
  if (ownTermStartDate.value) return ownTermStartDate.value;
  return dutyStore.members.find((m) => Boolean(m.startDate))?.startDate || '';
});

function hasStartDateMismatch(member: DutyMember): boolean {
  if (!referenceStartDate.value || !member.startDate) return false;
  const diff = computeTermDateDiffDays(referenceStartDate.value, member.startDate);
  return diff !== null && Math.abs(diff) >= 7;
}

function hasWeekScopeMismatch(member: DutyMember): boolean {
  return !isMemberCoveredForWeeks(member, activeWeekList.value);
}

const memberMap = computed(() => {
  const map = new Map<string, DutyMember>();
  for (const m of dutyStore.members) {
    map.set(m.id, m);
  }
  return map;
});

const disabledSet = computed(() => new Set(dutyStore.disabledCells));

const memberShiftCounts = computed(() =>
  computeMemberShiftCounts(dutyStore.members, dutyStore.assignments, disabledSet.value)
);

const pinnedShiftCounts = computed(() =>
  computeMemberShiftCounts(dutyStore.members, dutyStore.pinnedAssignments, disabledSet.value)
);

const totalPinnedShifts = computed(() =>
  Object.values(pinnedShiftCounts.value).reduce((sum, n) => sum + n, 0)
);

const isPinStep = computed(() => dutyStore.viewMode === 'schedule' && dutyStore.step === 3);

interface CellViewData {
  key: DutyCellKey;
  weekday: number;
  slot: DutySlot;
  freeMembers: DutyMember[];
  busyMembers: DutyMember[];
  outOfScopeMembers: DutyMember[];
  pinnedMembers: DutyMember[];
  pinRemaining: number;
  assignedMembers: DutyMember[];
  disabled: boolean;
  shortage: number;
}

const cellDataMap = computed(() => {
  const map = new Map<DutyCellKey, CellViewData>();
  const targetPeople = Math.max(1, dutyStore.config.peoplePerSlot);
  for (const slot of scheduleSlots.value) {
    for (const weekday of activeWeekdays.value) {
      const key = buildDutyCellKey(weekday, slot.key);
      const disabled = disabledSet.value.has(key);
      const { free, busy, outOfScope } = getCellAvailability(
        dutyStore.members,
        activeWeekList.value,
        weekday,
        slot.sections
      );
      const pinnedIds = dutyStore.pinnedAssignments[key] || [];
      const pinnedMembers = pinnedIds
        .map((id) => memberMap.value.get(id))
        .filter((m): m is DutyMember => Boolean(m));
      const pinnedSet = new Set(pinnedMembers.map((m) => m.id));
      const remainingFreeCount = free.filter((m) => !pinnedSet.has(m.id)).length;
      const pinRemaining = Math.min(
        Math.max(0, targetPeople - pinnedMembers.length),
        remainingFreeCount
      );
      const assignedIds = dutyStore.assignments[key] || [];
      const assignedMembers = assignedIds
        .map((id) => memberMap.value.get(id))
        .filter((m): m is DutyMember => Boolean(m));
      const hasAssignment = Object.prototype.hasOwnProperty.call(dutyStore.assignments, key);
      const shortage =
        !disabled && hasAssignment ? Math.max(0, targetPeople - assignedMembers.length) : 0;

      map.set(key, {
        key,
        weekday,
        slot,
        freeMembers: free,
        busyMembers: busy,
        outOfScopeMembers: outOfScope,
        pinnedMembers,
        pinRemaining,
        assignedMembers,
        disabled,
        shortage,
      });
    }
  }
  return map;
});

const activeCell = computed<CellViewData | null>(() => {
  if (!activeCellKey.value) return null;
  return cellDataMap.value.get(activeCellKey.value) || null;
});

const granularityModel = computed<string>({
  get: () => dutyStore.config.granularity,
  set: (val) => {
    dutyStore.config.granularity = val as DutyGranularity;
    activeCellKey.value = null;
  },
});

const scheduleWeekStartBtnRef = ref<HTMLElement | null>(null);
const scheduleWeekEndBtnRef = ref<HTMLElement | null>(null);
const activeScheduleWeekDropdown = ref<'start' | 'end' | null>(null);
const renderedScheduleWeekDropdown = ref<'start' | 'end' | null>(null);
const matrixWeekBtnRef = ref<HTMLElement | null>(null);
const matrixWeekDropdownOpen = ref(false);

const matrixWeekOptions = computed<DropdownOption[]>(() => {
  const curW = detectedCurrentWeek.value;
  return targetWeeks.value.map((w) => ({
    value: String(w),
    label: t('schedule.weekN', { n: w }),
    badge: w === curW ? t('schedule.currentWeekTag') : undefined,
  }));
});

function toggleMatrixWeekDropdown(): void {
  if (targetWeeks.value.length <= 1) return;
  matrixWeekDropdownOpen.value = !matrixWeekDropdownOpen.value;
}

function handleMatrixWeekSelect(val: string): void {
  const w = Number(val);
  if (!Number.isInteger(w)) return;
  matrixWeekDropdownOpen.value = false;
  activeCellKey.value = null;
  dutyStore.setActiveWeek(w);
}

const scheduleWeekOptions = computed<DropdownOption[]>(() => {
  const curW = detectedCurrentWeek.value;
  const opts: DropdownOption[] = [];
  for (let w = 1; w <= maxMemberWeeks.value; w++) {
    opts.push({
      value: String(w),
      label: t('schedule.weekN', { n: w }),
      badge: w === curW ? t('schedule.currentWeekTag') : undefined,
    });
  }
  return opts;
});

const scheduleWeekDropdownAnchor = computed(() =>
  renderedScheduleWeekDropdown.value === 'start'
    ? scheduleWeekStartBtnRef.value
    : scheduleWeekEndBtnRef.value
);

const scheduleWeekDropdownValue = computed(() =>
  String(
    renderedScheduleWeekDropdown.value === 'start'
      ? dutyStore.config.rangeStart
      : dutyStore.config.rangeEnd
  )
);

function toggleScheduleWeekDropdown(kind: 'start' | 'end'): void {
  if (activeScheduleWeekDropdown.value === kind) {
    activeScheduleWeekDropdown.value = null;
  } else {
    renderedScheduleWeekDropdown.value = kind;
    activeScheduleWeekDropdown.value = kind;
  }
}

function handleScheduleWeekSelect(val: string): void {
  const w = Number(val);
  if (!Number.isInteger(w) || w < 1) return;
  const clamped = Math.min(maxMemberWeeks.value, w);
  let nextStart = dutyStore.config.rangeStart;
  let nextEnd = dutyStore.config.rangeEnd;
  if (renderedScheduleWeekDropdown.value === 'start') {
    nextStart = clamped;
    if (nextEnd < clamped) {
      nextEnd = clamped;
    }
  } else {
    nextEnd = clamped;
    if (nextStart > clamped) {
      nextStart = clamped;
    }
  }
  dutyStore.setTargetWeekRange(nextStart, nextEnd);
}

const weekdayModeModel = computed<string>({
  get: () => (dutyStore.config.includeWeekend ? 'seven' : 'five'),
  set: (val) => {
    dutyStore.config.includeWeekend = val === 'seven';
  },
});

function importRawTexts(rawValues: string[]): void {
  let added = 0;
  let updated = 0;
  let invalid = 0;

  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const res = decodeDutyPayload(trimmed);
    if (!res.ok) {
      invalid += 1;
      continue;
    }
    const fallbackName = t('mine.duty.defaultMemberName', { index: dutyStore.members.length + 1 });
    const imported = dutyStore.importDecodedPayload(res.data, 'qr', fallbackName);
    if (imported.status === 'added') added += 1;
    else updated += 1;
  }

  if (added > 0 || updated > 0) {
    toast.success(
      t('mine.duty.importSuccessSummary', {
        added,
        updated,
      })
    );
  } else if (invalid > 0) {
    toast.error(t('mine.duty.importInvalid'));
  } else {
    toast.error(t('mine.duty.noQrDetected'));
  }
}

function handleQrDetect(detectedCodes: DetectedBarcode[]): void {
  if (!detectedCodes || detectedCodes.length === 0) {
    toast.error(t('mine.duty.noQrDetected'));
    return;
  }
  importRawTexts(detectedCodes.map((c) => c.rawValue));
}

function handleCaptureChange(event: Event): void {
  const input = event.target as HTMLInputElement | null;
  if (!input) return;
  window.setTimeout(() => {
    input.value = '';
  }, 0);
}

function handleQrError(): void {
  toast.error(t('mine.duty.noQrDetected'));
}

const miniappBridgeActive = computed(() => isMiniappBridgeConfigured());

function handleQrTriggerClick(event: MouseEvent): void {
  if (!miniappBridgeActive.value) return;
  event.preventDefault();
  void (async () => {
    const res = await scanQrFromMiniapp();
    if (res.status === 'ok') {
      handleQrDetect([{ rawValue: res.rawValue } as DetectedBarcode]);
    } else if (res.status === 'error') {
      handleQrError();
    }
  })();
}

function handleImportSelf(): void {
  if (!hasOwnScheduleLoaded.value) {
    toast.show(t('mine.duty.needScheduleFirst'), 'info');
    return;
  }
  const ownTermId = scheduleStore.effectiveTermId || scheduleStore.currentTermId || '';
  const ownTotalW = ownTotalWeeks.value;
  const ownMaxSec = ownMaxSections.value;
  const ownRuns = buildBusyRunsFromCourses(ownCourses.value, ownTotalW, ownMaxSec, 0);
  const ownWatermark = shareWatermarkModel.value || defaultWatermark.value;
  const encoded = encodeDutyPayload({
    termId: ownTermId,
    startDate: ownTermStartDate.value,
    totalWeeks: ownTotalW,
    maxSections: ownMaxSec,
    scopeWeek: 0,
    watermark: ownWatermark,
    runs: ownRuns,
  });
  const decoded = decodeDutyPayload(encoded.text);
  if (!decoded.ok) return;
  const res = dutyStore.importDecodedPayload(decoded.data, 'self', ownWatermark);
  toast.success(
    res.status === 'added'
      ? t('mine.duty.selfAdded', { name: res.member.name })
      : t('mine.duty.selfUpdated', { name: res.member.name })
  );
}

async function startRenameMember(member: DutyMember): Promise<void> {
  editingMemberId.value = member.id;
  editingMemberName.value = member.name;
  await nextTick();
  const el = Array.isArray(renameInputRef.value) ? renameInputRef.value[0] : renameInputRef.value;
  el?.focus();
  el?.select();
}

function commitRenameMember(): void {
  if (editingMemberId.value) {
    dutyStore.renameMember(editingMemberId.value, editingMemberName.value);
    editingMemberId.value = null;
    editingMemberName.value = '';
  }
}

function cancelRenameMember(): void {
  editingMemberId.value = null;
  editingMemberName.value = '';
}

function syncIfResultStep(): void {
  if (dutyStore.viewMode === 'schedule' && dutyStore.step === 4 && dutyStore.activeHistoryId) {
    dutyStore.syncActiveHistoryRecord(maxMemberSections.value, referenceStartDate.value);
  }
}

function handleAutoSchedule(reshuffle = false): boolean {
  const weeksToRun = reshuffle ? [dutyStore.activeWeek] : targetWeeks.value;
  const shortagesByWeek = dutyStore.runAutoSchedule(
    scheduleSlots.value,
    activeWeekdays.value,
    weeksToRun,
    reshuffle
  );
  if (reshuffle) {
    syncIfResultStep();
  }
  const shortageCount = Object.values(shortagesByWeek).reduce(
    (sum, weekShortages) =>
      sum + Object.values(weekShortages).filter((n) => n > 0).length,
    0
  );
  if (shortageCount > 0) {
    toast.show(t('mine.duty.scheduledWithShortage', { count: shortageCount }), 'info');
  } else {
    toast.success(t('mine.duty.scheduledSuccess'));
  }
  return true;
}

function handleGenerateAndContinue(): void {
  if (handleAutoSchedule(false)) {
    dutyStore.saveCurrentAsHistoryRecord(
      activeScopeDesc.value,
      maxMemberSections.value,
      referenceStartDate.value
    );
    dutyStore.openedFromHistory = false;
    goToStep(4);
  }
}

function handleClearAssignments(): void {
  dutyStore.clearAssignments();
  syncIfResultStep();
}

function buildExportContext(
  granularity: DutyGranularity = dutyStore.config.granularity,
  scopeDesc: string = activeScopeDesc.value,
  filePrefix: string = t('mine.duty.rosterFilePrefix')
): { title: string; subtitle: string } {
  const granularityDesc =
    granularity === 'large'
      ? t('mine.duty.granularityLarge')
      : t('mine.duty.granularitySmall');
  return {
    title: `${filePrefix}_${scopeDesc}`,
    subtitle: `${filePrefix} · ${scopeDesc}（${granularityDesc}）· ${t('mine.duty.generatedBy')}`,
  };
}

const exportTargetWeeks = computed<number[]>(() => {
  const rec = exportTargetRecord.value;
  if (!rec) return targetWeeks.value;
  const maxW = Math.max(
    rec.config.rangeEnd || 1,
    rec.members.reduce((acc, m) => Math.max(acc, m.totalWeeks || 0), 0)
  );
  return resolveTargetWeeks(rec.config, maxW);
});

function handleExportXlsx(): void {
  exportTargetRecord.value = null;
  exportDialogOpen.value = true;
}

async function handleConfirmExport(payload: {
  modes: DutyExportContentMode[];
  splitByWeek: boolean;
}): Promise<void> {
  if (payload.modes.length === 0) return;
  const rec = exportTargetRecord.value;
  const granularity = rec ? rec.config.granularity : dutyStore.config.granularity;
  const slots = rec
    ? buildDutySlots(
        granularity,
        Math.max(10, rec.maxSections || 10),
        scheduleStore.largeSectionInfo.groups,
        scheduleStore.timeSlots
      )
    : scheduleSlots.value;
  const weekdays = rec
    ? rec.config.includeWeekend
      ? [1, 2, 3, 4, 5, 6, 7]
      : [1, 2, 3, 4, 5]
    : activeWeekdays.value;
  const members = rec ? rec.members : dutyStore.members;
  const weeks = exportTargetWeeks.value;
  const weekRosters = weeks.map((w) => {
    const wd = rec ? rec.weeks[w] : dutyStore.getWeekData(w);
    return {
      week: w,
      assignments: wd?.assignments || {},
      disabledCells: new Set(wd?.disabledCells || []),
    };
  });
  const scopeDesc = rec ? rec.title || activeScopeDesc.value : activeScopeDesc.value;
  const exportStartDate = rec
    ? rec.startDate ||
      rec.members.find((m) => Boolean(m.startDate))?.startDate ||
      referenceStartDate.value
    : referenceStartDate.value;

  exportDialogOpen.value = false;
  exportTargetRecord.value = null;

  const batches =
    payload.splitByWeek && weeks.length > 1
      ? weeks.map((w, idx) => ({
          desc: t('mine.duty.weekSingleDesc', { week: w }),
          targetWeeks: [w],
          roster: weekRosters[idx],
          batchRosters: weekRosters[idx] ? [weekRosters[idx]] : undefined,
        }))
      : [
          {
            desc: scopeDesc,
            targetWeeks: weeks,
            roster: weekRosters[0],
            batchRosters: weekRosters,
          },
        ];

  let allOk = true;
  let fileIdx = 0;
  const inNativeApp = Boolean(getAppBridge());
  const inMiniapp = isMiniappBridgeConfigured();
  for (const mode of payload.modes) {
    const isFreeTime = mode === 'freeTime';
    const prefix = isFreeTime ? t('mine.duty.freeTimeFilePrefix') : t('mine.duty.rosterFilePrefix');
    const exporter = isFreeTime ? exportDutyFreeTimeXlsx : exportDutyXlsx;

    for (const batch of batches) {
      const { title, subtitle } = buildExportContext(granularity, batch.desc, prefix);
      const ok = await exporter(
        {
          title,
          subtitle,
          slots,
          weekdays,
          weekdayLabels: weekdayLabelMap.value,
          members,
          assignments: batch.roster?.assignments || {},
          disabledCells: batch.roster?.disabledCells,
          targetWeeks: batch.targetWeeks,
          weekRosters: batch.batchRosters,
          startDate: exportStartDate,
          locale: locale.value,
        },
        inMiniapp ? 0 : fileIdx * 180
      );
      fileIdx += 1;
      if (!ok) allOk = false;
    }
  }

  if (allOk) {
    if (!inNativeApp && !inMiniapp) {
      toast.success(t('mine.duty.exportSuccess'));
    }
  } else if (!inNativeApp) {
    toast.error(t('features.grades.exportFailed'));
  }
}

function stepNumber(
  field: 'peoplePerSlot' | 'maxShiftsPerPerson',
  delta: number,
  min: number,
  max: number
): void {
  const next = Math.max(min, Math.min(max, (dutyStore.config[field] || 0) + delta));
  dutyStore.config[field] = next;
}

function isSelectedInActiveCell(memberId: string): boolean {
  if (!activeCell.value) return false;
  const list = isPinStep.value
    ? dutyStore.pinnedAssignments[activeCell.value.key]
    : dutyStore.assignments[activeCell.value.key];
  return (list || []).includes(memberId);
}

function toggleMemberInActiveCell(memberId: string): void {
  if (!activeCell.value) return;
  if (isPinStep.value) {
    dutyStore.togglePinnedMember(activeCell.value.key, memberId);
  } else {
    dutyStore.toggleCellMember(activeCell.value.key, memberId);
    syncIfResultStep();
  }
}

function handleToggleActiveCellDisabled(): void {
  if (!activeCell.value) return;
  dutyStore.toggleCellDisabled(activeCell.value.key);
  if (!isPinStep.value) {
    syncIfResultStep();
  }
}

const importedMembers = computed(() =>
  dutyStore.members.filter((m) => m.source !== 'manual')
);

const manualMembers = computed(() =>
  dutyStore.members.filter((m) => m.source === 'manual')
);

const workloadMembers = computed(() =>
  dutyStore.members.filter(
    (m) => m.source !== 'manual' || (memberShiftCounts.value[m.id] || 0) > 0
  )
);

const activeCellUnavailableSelected = computed<DutyMember[]>(() => {
  if (!activeCell.value) return [];
  const freeSet = new Set(activeCell.value.freeMembers.map((m) => m.id));
  const selected = isPinStep.value
    ? activeCell.value.pinnedMembers
    : activeCell.value.assignedMembers;
  return selected.filter((m) => m.source !== 'manual' && !freeSet.has(m.id));
});

const drawerShiftCounts = computed(() =>
  isPinStep.value ? pinnedShiftCounts.value : memberShiftCounts.value
);

const activeCellTitle = computed(() => {
  if (!activeCell.value) return '';
  const slotTitle =
    dutyStore.config.granularity === 'large'
      ? t('mine.duty.largeSlotTitle', { label: activeCell.value.slot.label })
      : t('mine.duty.smallSlotTitle', { label: activeCell.value.slot.label });
  return `${weekdayLabelMap.value[activeCell.value.weekday]} · ${slotTitle}`;
});

const activeCellSelectedIds = computed<string[]>(() => {
  if (!activeCell.value) return [];
  const key = activeCell.value.key;
  return isPinStep.value
    ? dutyStore.pinnedAssignments[key] || []
    : dutyStore.assignments[key] || [];
});

watch(
  () => [activeCellKey.value, activeCell.value?.disabled] as const,
  ([key, disabled]) => {
    if (!key || disabled) {
      manualDialogOpen.value = false;
    }
  }
);

function handleAddManualMember(name: string): void {
  if (!activeCell.value) return;
  dutyStore.addManualMemberForCell(
    activeCell.value.key,
    name,
    isPinStep.value ? 'pin' : 'assign'
  );
  if (!isPinStep.value) {
    syncIfResultStep();
  }
}

function handleRenameMemberFromDialog(id: string, name: string): void {
  dutyStore.renameMember(id, name);
  if (!isPinStep.value) {
    syncIfResultStep();
  }
}

function handleRemoveMemberFromDialog(id: string): void {
  dutyStore.removeMember(id);
  if (!isPinStep.value) {
    syncIfResultStep();
  }
}

const activeHistoryRecord = computed<DutyHistoryRecord | null>(() => {
  if (!dutyStore.activeHistoryId) return null;
  return dutyStore.historyRecords.find((r) => r.id === dutyStore.activeHistoryId) ?? null;
});

const activeWeekdayHeaderMap = computed<Record<number, string>>(() => {
  const startDate = activeHistoryRecord.value?.startDate || referenceStartDate.value;
  const map: Record<number, string> = {};
  for (let i = 1; i <= 7; i++) {
    map[i] = formatWeekdayWithDate(
      i,
      weekdayLabelMap.value[i] || String(i),
      dutyStore.activeWeek,
      startDate,
      locale.value
    );
  }
  return map;
});

function formatHistoryTime(ts: number): string {
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  const nowYear = new Date().getFullYear();
  const base = `${pad(dt.getMonth() + 1)}/${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  return dt.getFullYear() === nowYear ? base : `${dt.getFullYear()}/${base}`;
}

function countRecordShifts(record: DutyHistoryRecord): number {
  let total = 0;
  for (const wData of Object.values(record.weeks)) {
    const disabled = new Set(wData.disabledCells);
    for (const [key, list] of Object.entries(wData.assignments)) {
      if (!disabled.has(key) && Array.isArray(list)) {
        total += list.length;
      }
    }
  }
  return total;
}

function handleOpenHistoryRecord(record: DutyHistoryRecord): void {
  stepDirection.value = 'next';
  closeTransientUi();
  dutyStore.loadHistoryRecord(record.id);
}

function handleExportHistoryRecord(record: DutyHistoryRecord): void {
  exportTargetRecord.value = record;
  exportDialogOpen.value = true;
}
</script>

<template>
  <div class="duty-pane">
    <Transition
      :name="stepDirection === 'next' ? 'duty-step-next' : 'duty-step-prev'"
      mode="out-in"
    >
      <!-- Home Hub: One Large Circle + Two Small Circles -->
      <div v-if="dutyStore.viewMode === 'home'" key="home" class="duty-hub">
        <button
          type="button"
          class="duty-circle-btn is-primary"
          @click="startScheduling"
        >
          <i class="ri-calendar-check-line duty-circle-ico" aria-hidden="true"></i>
          <span class="duty-circle-label">{{ t('mine.duty.hubStartSchedule') }}</span>
        </button>

        <div class="duty-hub-secondary">
          <button
            type="button"
            class="duty-circle-btn is-secondary is-share"
            @click="openShare"
          >
            <i class="ri-qr-code-line duty-circle-ico" aria-hidden="true"></i>
            <span class="duty-circle-label">{{ t('mine.duty.hubShareSchedule') }}</span>
          </button>

          <button
            type="button"
            class="duty-circle-btn is-secondary is-history"
            @click="openHistory"
          >
            <span v-if="dutyStore.historyRecords.length > 0" class="duty-circle-badge num">
              {{ dutyStore.historyRecords.length > 99 ? '99+' : dutyStore.historyRecords.length }}
            </span>
            <i class="ri-history-line duty-circle-ico" aria-hidden="true"></i>
            <span class="duty-circle-label">{{ t('mine.duty.hubHistory') }}</span>
          </button>
        </div>
      </div>

      <!-- Share Schedule View -->
      <div v-else-if="dutyStore.viewMode === 'share'" key="share" class="duty-step-body">
        <header class="duty-step-hero">
          <div class="duty-step-hero-row">
            <div class="duty-step-hero-main">
              <h2 class="duty-step-title">{{ t('mine.duty.shareTitle') }}</h2>
            </div>
            <div class="duty-step-nav">
              <button type="button" class="pill-btn duty-nav-btn" @click="goHome">
                <i class="ri-home-4-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.backHomeBtn') }}</span>
              </button>
            </div>
          </div>
        </header>

        <div v-if="!hasOwnScheduleLoaded" class="duty-empty-flat">
          <i class="ri-calendar-2-line duty-empty-ico" aria-hidden="true"></i>
          <p class="duty-empty-text">{{ t('mine.duty.noOwnSchedule') }}</p>
          <button
            type="button"
            class="pill-btn solid"
            :disabled="loadingSchedule"
            @click="handleLoadOwnSchedule"
          >
            <i class="ri-refresh-line" :class="{ spinning: loadingSchedule }"></i>
            <span>{{ loadingSchedule ? t('app.loading') : t('mine.duty.loadScheduleBtn') }}</span>
          </button>
        </div>

        <template v-else>
          <div class="duty-flat-rows">
            <div class="duty-row">
              <span class="duty-row-label">{{ t('mine.duty.shareTermLabel') }}</span>
              <button
                ref="shareTermBtnRef"
                type="button"
                class="duty-select-pill num"
                :class="{ 'is-open': activeShareDropdown === 'term' }"
                :disabled="shareTermOptions.length === 0"
                aria-haspopup="listbox"
                :aria-expanded="activeShareDropdown === 'term'"
                @click="toggleShareDropdown('term')"
              >
                <span class="duty-select-label">{{ shareTermLabel }}</span>
                <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
              </button>
            </div>

            <div class="duty-row">
              <span class="duty-row-label">{{ t('mine.duty.shareWeekLabel') }}</span>
              <button
                ref="shareWeekBtnRef"
                type="button"
                class="duty-select-pill num"
                :class="{ 'is-open': activeShareDropdown === 'week' }"
                :disabled="shareTermLoading"
                aria-haspopup="listbox"
                :aria-expanded="activeShareDropdown === 'week'"
                @click="toggleShareDropdown('week')"
              >
                <span class="duty-select-label">{{ shareWeekLabel }}</span>
                <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
              </button>
            </div>

            <div class="duty-row duty-share-name-row">
              <template v-if="editingShareLabel">
                <div class="duty-inline-input-box duty-member-edit-box">
                  <input
                    ref="shareLabelInputRef"
                    v-model="editingShareLabelDraft"
                    type="text"
                    maxlength="40"
                    class="duty-inline-input duty-member-rename-input"
                    :placeholder="defaultWatermark"
                    @keyup.enter="commitEditShareLabel"
                    @keyup.esc="cancelEditShareLabel"
                    @blur="commitEditShareLabel"
                  />
                </div>
                <div class="duty-member-actions">
                  <button
                    type="button"
                    class="pill-btn solid duty-row-btn"
                    @mousedown.prevent="commitEditShareLabel"
                  >
                    <i class="ri-check-line" aria-hidden="true"></i>
                    <span>{{ t('mine.duty.saveMemberName') }}</span>
                  </button>
                </div>
              </template>
              <template v-else>
                <div class="duty-share-name-display">
                  <span class="duty-row-label">{{ t('mine.duty.memberLabelPrefix') }}</span>
                  <span class="duty-share-name-val">
                    {{ shareWatermarkModel.trim() || defaultWatermark }}
                  </span>
                </div>
                <div class="duty-member-actions">
                  <button
                    type="button"
                    class="pill-btn duty-row-btn"
                    @click="startEditShareLabel"
                  >
                    <i class="ri-edit-line" aria-hidden="true"></i>
                    <span>{{ t('mine.duty.editMemberName') }}</span>
                  </button>
                </div>
              </template>
            </div>
          </div>

          <div class="duty-qr-stage">
            <div ref="qrHostRef" class="duty-qr-frame">
              <div v-if="shareTermLoading" class="duty-qr-loading">
                <i class="ri-loader-4-line spinning" aria-hidden="true"></i>
              </div>
              <QrcodeSvg
                v-else
                :value="shareEncoded.text"
                :size="200"
                level="M"
                :margin="2"
                background="#ffffff"
                foreground="#0f172a"
              />
            </div>

            <div class="duty-qr-identity">
              <div class="duty-qr-caption">
                {{ shareWatermarkModel.trim() || defaultWatermark }}
              </div>
              <div class="duty-qr-scope num">
                {{ shareTermLabel }} · {{ shareWeekLabel }}
              </div>
              <div class="duty-qr-note">
                {{ t('mine.duty.qrPrivacyNote') }}
              </div>
            </div>

            <button
              type="button"
              class="pill-btn solid duty-save-qr-btn"
              :disabled="shareTermLoading"
              @click="saveShareQrImage"
            >
              <i class="ri-download-2-line" aria-hidden="true"></i>
              <span>{{ t('mine.duty.saveQrBtn') }}</span>
            </button>
          </div>
        </template>

      </div>

      <!-- History Records View -->
      <div v-else-if="dutyStore.viewMode === 'history'" key="history" class="duty-step-body">
        <header class="duty-step-hero">
          <div class="duty-step-hero-row">
            <div class="duty-step-hero-main">
              <div class="duty-section-title-wrap">
                <h2 class="duty-step-title">{{ t('mine.duty.historyTitle') }}</h2>
                <span v-if="dutyStore.historyRecords.length > 0" class="duty-count-badge num">
                  {{ t('mine.duty.historyCount', { count: dutyStore.historyRecords.length }) }}
                </span>
              </div>
            </div>
            <div class="duty-step-nav">
              <button type="button" class="pill-btn duty-nav-btn" @click="goHome">
                <i class="ri-home-4-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.backHomeBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn duty-nav-btn duty-danger-pill"
                :disabled="dutyStore.historyRecords.length === 0"
                @click="dutyStore.clearHistory()"
              >
                <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.historyClearAllBtn') }}</span>
              </button>
            </div>
          </div>
        </header>

        <div v-if="dutyStore.historyRecords.length === 0" class="duty-empty-flat">
          <i class="ri-history-line duty-empty-ico" aria-hidden="true"></i>
          <p class="duty-empty-title">{{ t('mine.duty.historyEmptyTitle') }}</p>
        </div>

        <div v-else class="duty-history-list">
          <div
            v-for="record in dutyStore.historyRecords"
            :key="record.id"
            class="duty-history-row"
          >
            <button
              type="button"
              class="duty-history-main"
              @click="handleOpenHistoryRecord(record)"
            >
              <div class="duty-history-title-line">
                <span class="duty-history-title">{{ record.title }}</span>
                <span class="duty-history-granularity">
                  {{
                    record.config.granularity === 'large'
                      ? t('mine.duty.granularityLarge')
                      : t('mine.duty.granularitySmall')
                  }}
                </span>
              </div>
              <div class="duty-history-meta num">
                <span>{{ formatHistoryTime(record.createdAt) }}</span>
                <span>·</span>
                <span>
                  {{
                    t('mine.duty.historySummary', {
                      members: record.members.length,
                      shifts: countRecordShifts(record),
                    })
                  }}
                </span>
              </div>
            </button>

            <div class="duty-member-actions">
              <button
                type="button"
                class="pill-btn duty-row-btn"
                @click="handleOpenHistoryRecord(record)"
              >
                <i class="ri-eye-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.historyViewBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn duty-row-btn"
                @click="handleExportHistoryRecord(record)"
              >
                <i class="ri-file-excel-2-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.exportXlsxBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn duty-row-btn duty-danger-pill"
                @click="dutyStore.deleteHistoryRecord(record.id)"
              >
                <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
                <span>{{ t('app.delete') }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Step 1: Import Members -->
      <div v-else-if="dutyStore.step === 1" key="step-1" class="duty-step-body">
        <header class="duty-step-hero">
          <div class="duty-step-hero-row">
            <div class="duty-step-hero-main">
              <div class="duty-step-eyebrow num">
                {{ t('mine.duty.stepCounter', { current: 1, total: 4 }) }}
              </div>
              <h2 class="duty-step-title">{{ t('mine.duty.step2Title') }}</h2>
            </div>
            <div class="duty-step-nav">
              <button type="button" class="pill-btn duty-nav-btn" @click="goHome">
                <i class="ri-home-4-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.backHomeBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn solid duty-nav-btn"
                @click="goToStep(2)"
              >
                <span>{{ t('mine.duty.nextStepBtn') }}</span>
                <i class="ri-arrow-right-line" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </header>

        <section class="duty-block">
          <QrcodeDropZone
            :formats="['qr_code']"
            class="duty-drop-zone"
            :class="{ 'is-dragover': isDragOver }"
            @detect="handleQrDetect"
            @dragover="isDragOver = $event"
            @error="handleQrError"
          >
            <label class="duty-drop-trigger" @click="handleQrTriggerClick">
              <i class="ri-qr-scan-2-line duty-drop-ico" aria-hidden="true"></i>
              <span class="duty-drop-hint">{{ t('mine.duty.dropHint') }}</span>
              <QrcodeCapture
                v-if="!miniappBridgeActive"
                class="sr-only-input"
                :capture="undefined"
                :formats="['qr_code']"
                @detect="handleQrDetect"
                @change="handleCaptureChange"
              />
            </label>
          </QrcodeDropZone>

          <div class="duty-section-head">
            <div class="duty-section-title-wrap">
              <span class="duty-section-title">{{ t('mine.duty.importTitle') }}</span>
              <span v-if="importedMembers.length > 0" class="duty-count-badge num">
                {{ t('mine.duty.memberCount', { count: importedMembers.length }) }}
              </span>
            </div>
            <div class="duty-section-actions">
              <button type="button" class="pill-btn" @click="handleImportSelf">
                <i class="ri-user-add-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.addSelfBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn duty-danger-pill"
                :disabled="importedMembers.length === 0"
                @click="dutyStore.clearMembers()"
              >
                <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.clearMembersBtn') }}</span>
              </button>
            </div>
          </div>
        </section>

        <div v-if="importedMembers.length > 0" class="duty-member-list">
          <div
            v-for="member in importedMembers"
            :key="member.id"
            class="duty-member-row"
          >
            <template v-if="editingMemberId === member.id">
              <div class="duty-inline-input-box duty-member-edit-box">
                <input
                  ref="renameInputRef"
                  v-model="editingMemberName"
                  type="text"
                  class="duty-inline-input duty-member-rename-input"
                  maxlength="24"
                  @keyup.enter="commitRenameMember"
                  @keyup.esc="cancelRenameMember"
                  @blur="commitRenameMember"
                />
              </div>
              <div class="duty-member-actions">
                <button
                  type="button"
                  class="pill-btn solid duty-row-btn"
                  @mousedown.prevent="commitRenameMember"
                >
                  <i class="ri-check-line" aria-hidden="true"></i>
                  <span>{{ t('mine.duty.saveMemberName') }}</span>
                </button>
              </div>
            </template>
            <template v-else>
              <div class="duty-member-main">
                <span class="duty-member-name">{{ member.name }}</span>
                <span v-if="member.scopeWeek > 0" class="duty-member-scope-tag num">
                  {{ t('mine.duty.singleWeekTag', { week: member.scopeWeek }) }}
                </span>
                <span
                  v-if="hasWeekScopeMismatch(member)"
                  class="duty-mismatch-dot"
                  :title="t('mine.duty.weekScopeMismatch', { week: member.scopeWeek })"
                >
                  <i class="ri-error-warning-fill" aria-hidden="true"></i>
                </span>
                <span
                  v-else-if="hasStartDateMismatch(member)"
                  class="duty-mismatch-dot"
                  :title="
                    t('mine.duty.startDateMismatch', {
                      date: member.startDate,
                      ref: referenceStartDate,
                    })
                  "
                >
                  <i class="ri-error-warning-fill" aria-hidden="true"></i>
                </span>
              </div>
              <div class="duty-member-actions">
                <button
                  type="button"
                  class="pill-btn duty-row-btn"
                  @click="startRenameMember(member)"
                >
                  <i class="ri-edit-line" aria-hidden="true"></i>
                  <span>{{ t('mine.duty.editMemberName') }}</span>
                </button>
                <button
                  type="button"
                  class="pill-btn duty-row-btn duty-danger-pill"
                  @click="dutyStore.removeMember(member.id)"
                >
                  <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
                  <span>{{ t('app.delete') }}</span>
                </button>
              </div>
            </template>
          </div>
        </div>

      </div>

      <!-- Step 2: Scheduling Rules -->
      <div v-else-if="dutyStore.step === 2" key="step-2" class="duty-step-body">
        <header class="duty-step-hero">
          <div class="duty-step-hero-row">
            <div class="duty-step-hero-main">
              <div class="duty-step-eyebrow num">
                {{ t('mine.duty.stepCounter', { current: 2, total: 4 }) }}
              </div>
              <h2 class="duty-step-title">{{ t('mine.duty.step3Title') }}</h2>
            </div>
            <div class="duty-step-nav">
              <button type="button" class="pill-btn duty-nav-btn" @click="goToStep(1)">
                <i class="ri-arrow-left-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.prevStepBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn solid duty-nav-btn"
                @click="goToStep(3)"
              >
                <span>{{ t('mine.duty.nextStepBtn') }}</span>
                <i class="ri-arrow-right-line" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </header>

        <section class="duty-config-grid">
          <div class="duty-row">
            <span class="duty-row-label">{{ t('mine.duty.weekendLabel') }}</span>
            <SegmentedControl
              v-model="weekdayModeModel"
              :options="weekdayModeOptions"
              :aria-label="t('mine.duty.weekendLabel')"
            />
          </div>

          <div class="duty-row">
            <span class="duty-row-label">{{ t('mine.duty.granularityLabel') }}</span>
            <SegmentedControl
              v-model="granularityModel"
              :options="granularityOptions"
              :aria-label="t('mine.duty.granularityLabel')"
            />
          </div>

          <div class="duty-row">
            <span class="duty-row-label">{{ t('mine.duty.targetWeekLabel') }}</span>
            <div class="duty-week-pair num">
              <button
                ref="scheduleWeekStartBtnRef"
                type="button"
                class="duty-select-pill"
                :class="{ 'is-open': activeScheduleWeekDropdown === 'start' }"
                aria-haspopup="listbox"
                :aria-expanded="activeScheduleWeekDropdown === 'start'"
                @click="toggleScheduleWeekDropdown('start')"
              >
                <span class="duty-select-label">
                  {{ t('schedule.weekN', { n: dutyStore.config.rangeStart }) }}
                </span>
                <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
              </button>
              <span class="duty-range-sep">–</span>
              <button
                ref="scheduleWeekEndBtnRef"
                type="button"
                class="duty-select-pill"
                :class="{ 'is-open': activeScheduleWeekDropdown === 'end' }"
                aria-haspopup="listbox"
                :aria-expanded="activeScheduleWeekDropdown === 'end'"
                @click="toggleScheduleWeekDropdown('end')"
              >
                <span class="duty-select-label">
                  {{ t('schedule.weekN', { n: dutyStore.config.rangeEnd }) }}
                </span>
                <i class="ri-arrow-down-s-line dropdown-caret" aria-hidden="true"></i>
              </button>
            </div>
          </div>

          <div class="duty-row">
            <span class="duty-row-label">{{ t('mine.duty.peoplePerSlotLabel') }}</span>
            <div class="duty-stepper">
              <button
                type="button"
                class="duty-step-btn"
                :aria-label="`${t('mine.duty.peoplePerSlotLabel')} -1`"
                :disabled="dutyStore.config.peoplePerSlot <= 1"
                @click="stepNumber('peoplePerSlot', -1, 1, 10)"
              >
                <i class="ri-subtract-line" aria-hidden="true"></i>
              </button>
              <span class="duty-step-val num">{{ dutyStore.config.peoplePerSlot }}</span>
              <button
                type="button"
                class="duty-step-btn"
                :aria-label="`${t('mine.duty.peoplePerSlotLabel')} +1`"
                :disabled="dutyStore.config.peoplePerSlot >= 10"
                @click="stepNumber('peoplePerSlot', 1, 1, 10)"
              >
                <i class="ri-add-line" aria-hidden="true"></i>
              </button>
            </div>
          </div>

          <div class="duty-row duty-row-full">
            <span class="duty-row-label">{{ t('mine.duty.maxShiftsLabel') }}</span>
            <div class="duty-stepper">
              <button
                type="button"
                class="duty-step-btn"
                :aria-label="`${t('mine.duty.maxShiftsLabel')} -1`"
                :disabled="dutyStore.config.maxShiftsPerPerson <= 0"
                @click="stepNumber('maxShiftsPerPerson', -1, 0, 20)"
              >
                <i class="ri-subtract-line" aria-hidden="true"></i>
              </button>
              <span class="duty-step-val num">
                {{
                  dutyStore.config.maxShiftsPerPerson === 0
                    ? t('mine.duty.unlimited')
                    : dutyStore.config.maxShiftsPerPerson
                }}
              </span>
              <button
                type="button"
                class="duty-step-btn"
                :aria-label="`${t('mine.duty.maxShiftsLabel')} +1`"
                :disabled="dutyStore.config.maxShiftsPerPerson >= 20"
                @click="stepNumber('maxShiftsPerPerson', 1, 0, 20)"
              >
                <i class="ri-add-line" aria-hidden="true"></i>
              </button>
            </div>
          </div>
        </section>

      </div>

      <!-- Step 3: Pre-assign Fixed Shifts -->
      <div v-else-if="dutyStore.step === 3" key="step-3" class="duty-step-body">
        <header class="duty-step-hero">
          <div class="duty-step-hero-row">
            <div class="duty-step-hero-main">
              <div class="duty-step-eyebrow num">
                {{ t('mine.duty.stepCounter', { current: 3, total: 4 }) }}
              </div>
              <h2 class="duty-step-title">{{ t('mine.duty.step4Title') }}</h2>
            </div>
            <div class="duty-step-nav">
              <button type="button" class="pill-btn duty-nav-btn" @click="goToStep(2)">
                <i class="ri-arrow-left-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.prevStepBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn solid duty-nav-btn"
                @click="handleGenerateAndContinue"
              >
                <i class="ri-sparkling-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.generateBtn') }}</span>
              </button>
            </div>
          </div>
          <p class="duty-step-desc">{{ t('mine.duty.step4Hint') }}</p>
        </header>

        <section class="duty-matrix-section">
          <div class="duty-section-head duty-padded-head">
            <div class="duty-section-title-wrap">
              <span class="duty-section-title">{{ t('mine.duty.pinMatrixTitle') }}</span>
              <button
                v-if="targetWeeks.length > 1"
                ref="matrixWeekBtnRef"
                type="button"
                class="duty-week-drop-btn num"
                :class="{ 'is-open': matrixWeekDropdownOpen }"
                aria-haspopup="listbox"
                :aria-expanded="matrixWeekDropdownOpen"
                @click="toggleMatrixWeekDropdown"
              >
                <span>{{ t('schedule.weekN', { n: dutyStore.activeWeek }) }}</span>
                <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
              </button>
              <span v-else class="duty-count-badge num">
                {{ t('schedule.weekN', { n: dutyStore.activeWeek }) }}
              </span>
            </div>
            <div class="duty-section-actions">
              <button
                type="button"
                class="pill-btn duty-export-btn"
                :disabled="totalPinnedShifts === 0 && dutyStore.disabledCells.length === 0"
                @click="dutyStore.clearPinned()"
              >
                <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.clearPinnedBtn') }}</span>
              </button>
            </div>
          </div>

          <div class="duty-matrix-scroll">
            <table class="duty-matrix-table">
              <thead>
                <tr>
                  <th class="duty-corner-th">{{ t('mine.duty.periodCol') }}</th>
                  <th v-for="w in activeWeekdays" :key="w" class="duty-day-th">
                    {{ activeWeekdayHeaderMap[w] }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="slot in scheduleSlots" :key="slot.key">
                  <th class="duty-slot-th">
                    <div class="duty-slot-title num">
                      {{
                        dutyStore.config.granularity === 'large'
                          ? t('mine.duty.largeSlotTitle', { label: slot.label })
                          : t('mine.duty.smallSlotTitle', { label: slot.label })
                      }}
                    </div>
                    <div v-if="slot.subLabel" class="duty-slot-sub num">{{ slot.subLabel }}</div>
                  </th>
                  <td v-for="w in activeWeekdays" :key="`${w}:${slot.key}`" class="duty-cell-td">
                    <button
                      v-if="cellDataMap.get(buildDutyCellKey(w, slot.key))"
                      type="button"
                      class="duty-cell-btn"
                      :class="{
                        'is-disabled': cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled,
                        'is-pinned':
                          !cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled &&
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinnedMembers.length ||
                            0) > 0,
                        'is-shortage':
                          !cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled &&
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinRemaining || 0) ===
                            0 &&
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinnedMembers.length ||
                            0) === 0,
                        'is-none-free':
                          !cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled &&
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.freeMembers.length ||
                            0) === 0 &&
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinnedMembers.length ||
                            0) === 0,
                      }"
                      @click="activeCellKey = buildDutyCellKey(w, slot.key)"
                    >
                      <div
                        v-if="
                          cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled ||
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinRemaining || 0) > 0 ||
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinnedMembers.length ||
                            0) === 0
                        "
                        class="duty-cell-top"
                      >
                        <span
                          class="duty-avail-tag num"
                          :class="{
                            'is-shortage':
                              !cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled &&
                              (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinRemaining ||
                                0) === 0 &&
                              (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinnedMembers
                                .length || 0) === 0,
                          }"
                        >
                          <template v-if="cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled">
                            {{ t('mine.duty.cellOff') }}
                          </template>
                          <template v-else>
                            {{
                              t('mine.duty.availableCount', {
                                count:
                                  cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinRemaining || 0,
                              })
                            }}
                          </template>
                        </span>
                      </div>

                      <div class="duty-cell-names">
                        <template
                          v-if="
                            (cellDataMap.get(buildDutyCellKey(w, slot.key))?.pinnedMembers
                              .length || 0) > 0
                          "
                        >
                          <span
                            v-for="m in cellDataMap.get(buildDutyCellKey(w, slot.key))
                              ?.pinnedMembers"
                            :key="m.id"
                            class="duty-name-text"
                          >{{ m.name }}</span>
                        </template>
                        <span
                          v-else-if="!cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled"
                          class="duty-cell-placeholder"
                        >
                          {{ t('mine.duty.tapToPin') }}
                        </span>
                      </div>
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <!-- Step 4: Duty Roster Result -->
      <div v-else key="step-4" class="duty-step-body">
        <header class="duty-step-hero">
          <div class="duty-step-hero-row">
            <div class="duty-step-hero-main">
              <div class="duty-step-eyebrow num">
                <template v-if="dutyStore.openedFromHistory && activeHistoryRecord">
                  {{ formatHistoryTime(activeHistoryRecord.createdAt) }}
                </template>
                <template v-else>
                  {{ t('mine.duty.stepCounter', { current: 4, total: 4 }) }}
                </template>
              </div>
              <h2 class="duty-step-title">{{ t('mine.duty.step5Title') }}</h2>
            </div>
            <div class="duty-step-nav">
              <template v-if="dutyStore.openedFromHistory">
                <button type="button" class="pill-btn duty-nav-btn" @click="openHistory">
                  <i class="ri-arrow-left-line" aria-hidden="true"></i>
                  <span>{{ t('mine.duty.backHistoryBtn') }}</span>
                </button>
                <button type="button" class="pill-btn duty-nav-btn" @click="goToStep(3)">
                  <i class="ri-edit-line" aria-hidden="true"></i>
                  <span>{{ t('mine.duty.historyEditPreassignBtn') }}</span>
                </button>
              </template>
              <template v-else>
                <button type="button" class="pill-btn duty-nav-btn" @click="goToStep(3)">
                  <i class="ri-arrow-left-line" aria-hidden="true"></i>
                  <span>{{ t('mine.duty.prevStepBtn') }}</span>
                </button>
                <button type="button" class="pill-btn duty-nav-btn" @click="goHome">
                  <i class="ri-home-4-line" aria-hidden="true"></i>
                  <span>{{ t('mine.duty.backHomeBtn') }}</span>
                </button>
              </template>
            </div>
          </div>
          <p class="duty-step-desc">{{ t('mine.duty.step5Hint') }}</p>
        </header>

        <section class="duty-matrix-section">
          <div class="duty-section-head duty-padded-head">
            <div class="duty-section-title-wrap">
              <span class="duty-section-title">{{ t('mine.duty.matrixTitle') }}</span>
              <button
                v-if="targetWeeks.length > 1"
                ref="matrixWeekBtnRef"
                type="button"
                class="duty-week-drop-btn num"
                :class="{ 'is-open': matrixWeekDropdownOpen }"
                aria-haspopup="listbox"
                :aria-expanded="matrixWeekDropdownOpen"
                @click="toggleMatrixWeekDropdown"
              >
                <span>{{ t('schedule.weekN', { n: dutyStore.activeWeek }) }}</span>
                <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
              </button>
              <span v-else class="duty-count-badge num">
                {{ t('schedule.weekN', { n: dutyStore.activeWeek }) }}
              </span>
            </div>
            <div class="duty-section-actions">
              <button type="button" class="pill-btn duty-export-btn" @click="handleAutoSchedule(true)">
                <i class="ri-shuffle-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.reshuffleBtn') }}</span>
              </button>
              <button
                type="button"
                class="pill-btn duty-export-btn"
                :disabled="Object.keys(dutyStore.assignments).length === 0"
                @click="handleClearAssignments"
              >
                <i class="ri-delete-bin-6-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.clearScheduleBtn') }}</span>
              </button>
              <button type="button" class="pill-btn duty-export-btn" @click="handleExportXlsx">
                <i class="ri-file-excel-2-line" aria-hidden="true"></i>
                <span>{{ t('mine.duty.exportXlsxBtn') }}</span>
              </button>
            </div>
          </div>

          <div class="duty-matrix-scroll">
            <table class="duty-matrix-table">
              <thead>
                <tr>
                  <th class="duty-corner-th">{{ t('mine.duty.periodCol') }}</th>
                  <th v-for="w in activeWeekdays" :key="w" class="duty-day-th">
                    {{ activeWeekdayHeaderMap[w] }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="slot in scheduleSlots" :key="slot.key">
                  <th class="duty-slot-th">
                    <div class="duty-slot-title num">
                      {{
                        dutyStore.config.granularity === 'large'
                          ? t('mine.duty.largeSlotTitle', { label: slot.label })
                          : t('mine.duty.smallSlotTitle', { label: slot.label })
                      }}
                    </div>
                    <div v-if="slot.subLabel" class="duty-slot-sub num">{{ slot.subLabel }}</div>
                  </th>
                  <td v-for="w in activeWeekdays" :key="`${w}:${slot.key}`" class="duty-cell-td">
                    <button
                      v-if="cellDataMap.get(buildDutyCellKey(w, slot.key))"
                      type="button"
                      class="duty-cell-btn"
                      :class="{
                        'is-disabled': cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled,
                        'is-shortage':
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.shortage || 0) > 0,
                        'is-none-free':
                          !cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled &&
                          (cellDataMap.get(buildDutyCellKey(w, slot.key))?.freeMembers.length ||
                            0) === 0,
                      }"
                      @click="activeCellKey = buildDutyCellKey(w, slot.key)"
                    >
                      <div class="duty-cell-top">
                        <span
                          class="duty-avail-tag num"
                          :class="{
                            'is-filled':
                              !cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled &&
                              (cellDataMap.get(buildDutyCellKey(w, slot.key))?.assignedMembers
                                .length || 0) >= Math.max(1, dutyStore.config.peoplePerSlot),
                            'is-shortage':
                              (cellDataMap.get(buildDutyCellKey(w, slot.key))?.shortage || 0) > 0,
                          }"
                        >
                          <template v-if="cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled">
                            {{ t('mine.duty.cellOff') }}
                          </template>
                          <template v-else>
                            {{
                              t('mine.duty.assignedRatio', {
                                assigned:
                                  cellDataMap.get(buildDutyCellKey(w, slot.key))?.assignedMembers
                                    .length || 0,
                                needed: Math.max(1, dutyStore.config.peoplePerSlot),
                              })
                            }}
                          </template>
                        </span>
                      </div>

                      <div class="duty-cell-names">
                        <template
                          v-if="
                            (cellDataMap.get(buildDutyCellKey(w, slot.key))?.assignedMembers
                              .length || 0) > 0
                          "
                        >
                          <span
                            v-for="m in cellDataMap.get(buildDutyCellKey(w, slot.key))
                              ?.assignedMembers"
                            :key="m.id"
                            class="duty-name-text"
                          >{{ m.name }}</span>
                        </template>
                        <span
                          v-else-if="!cellDataMap.get(buildDutyCellKey(w, slot.key))?.disabled"
                          class="duty-cell-placeholder"
                        >
                          {{ t('mine.duty.tapToAssign') }}
                        </span>
                      </div>
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="workloadMembers.length > 0" class="duty-workload-section">
          <div class="duty-section-head duty-padded-head">
            <span class="duty-section-title">{{ t('mine.duty.workloadTitle') }}</span>
          </div>
          <div class="duty-workload-list">
            <div v-for="m in workloadMembers" :key="m.id" class="duty-workload-row">
              <span class="duty-workload-name">{{ m.name }}</span>
              <span class="duty-workload-right">
                <span class="duty-workload-shifts num">
                  {{ t('mine.duty.shiftCountUnit', { count: memberShiftCounts[m.id] || 0 }) }}
                </span>
              </span>
            </div>
          </div>
        </section>
      </div>
    </Transition>

    <!-- Dropdowns & Cell Editor Drawer -->
    <DropdownMenu
      :open="dutyStore.viewMode === 'share' && activeShareDropdown !== null"
      :anchor-el="shareDropdownAnchor"
      :model-value="shareDropdownConfig.value"
      :options="shareDropdownConfig.options"
      :min-width="shareDropdownConfig.minWidth"
      :aria-label="shareDropdownConfig.ariaLabel"
      @update:model-value="handleShareDropdownSelect"
      @close="activeShareDropdown = null"
    />

    <DropdownMenu
      :open="dutyStore.viewMode === 'schedule' && dutyStore.step === 2 && activeScheduleWeekDropdown !== null"
      :anchor-el="scheduleWeekDropdownAnchor"
      :model-value="scheduleWeekDropdownValue"
      :options="scheduleWeekOptions"
      :min-width="148"
      :aria-label="t('schedule.selectWeek')"
      @update:model-value="handleScheduleWeekSelect"
      @close="activeScheduleWeekDropdown = null"
    />

    <DropdownMenu
      :open="
        dutyStore.viewMode === 'schedule' &&
        (dutyStore.step === 3 || dutyStore.step === 4) &&
        matrixWeekDropdownOpen
      "
      :anchor-el="matrixWeekBtnRef"
      :model-value="String(dutyStore.activeWeek)"
      :options="matrixWeekOptions"
      :min-width="136"
      :aria-label="t('schedule.selectWeek')"
      @update:model-value="handleMatrixWeekSelect"
      @close="matrixWeekDropdownOpen = false"
    />

    <SlideDrawer
      :open="Boolean(activeCell)"
      :title="activeCellTitle"
      @close="activeCellKey = null"
    >
      <div v-if="activeCell" class="duty-drawer-body">
        <div class="duty-drawer-actions">
          <button
            type="button"
            class="duty-drawer-off-btn"
            :class="{ active: activeCell.disabled }"
            @click="handleToggleActiveCellDisabled"
          >
            <i
              :class="activeCell.disabled ? 'ri-checkbox-blank-circle-line' : 'ri-forbid-2-line'"
              aria-hidden="true"
            ></i>
            <span>
              {{ activeCell.disabled ? t('mine.duty.enableCellBtn') : t('mine.duty.disableCellBtn') }}
            </span>
          </button>

          <button
            type="button"
            class="duty-drawer-off-btn"
            :class="{ active: manualDialogOpen }"
            :disabled="activeCell.disabled"
            @click="manualDialogOpen = true"
          >
            <i class="ri-user-add-line" aria-hidden="true"></i>
            <span>{{ t('mine.duty.addManualBtn') }}</span>
          </button>
        </div>

        <template v-if="!activeCell.disabled">
          <div v-if="manualMembers.length > 0" class="duty-drawer-group">
            <div class="duty-drawer-group-title">
              {{ t('mine.duty.manualMembersTitle', { count: manualMembers.length }) }}
            </div>
            <div class="duty-drawer-list">
              <button
                v-for="m in manualMembers"
                :key="m.id"
                type="button"
                class="duty-pick-row"
                :class="{ active: isSelectedInActiveCell(m.id) }"
                @click="toggleMemberInActiveCell(m.id)"
              >
                <span class="duty-pick-left">
                  <i
                    :class="
                      isSelectedInActiveCell(m.id)
                        ? 'ri-checkbox-circle-fill'
                        : 'ri-checkbox-blank-circle-line'
                    "
                    aria-hidden="true"
                  ></i>
                  <span>{{ m.name }}</span>
                </span>
                <span class="duty-pick-count num">
                  {{ t('mine.duty.shiftCountUnit', { count: drawerShiftCounts[m.id] || 0 }) }}
                </span>
              </button>
            </div>
          </div>

          <div v-if="activeCellUnavailableSelected.length > 0" class="duty-drawer-group">
            <div class="duty-drawer-group-title">
              {{
                t('mine.duty.pinnedConflictTitle', {
                  count: activeCellUnavailableSelected.length,
                })
              }}
            </div>
            <div class="duty-drawer-list">
              <button
                v-for="m in activeCellUnavailableSelected"
                :key="m.id"
                type="button"
                class="duty-pick-row active"
                @click="toggleMemberInActiveCell(m.id)"
              >
                <span class="duty-pick-left">
                  <i class="ri-checkbox-circle-fill" aria-hidden="true"></i>
                  <span>{{ m.name }}</span>
                </span>
                <span class="duty-pick-count num">
                  {{ t('mine.duty.shiftCountUnit', { count: drawerShiftCounts[m.id] || 0 }) }}
                </span>
              </button>
            </div>
          </div>

          <div class="duty-drawer-group">
            <div class="duty-drawer-group-title">
              {{ t('mine.duty.freeMembersTitle', { count: activeCell.freeMembers.length }) }}
            </div>
            <div v-if="activeCell.freeMembers.length === 0" class="duty-drawer-empty">
              {{ t('mine.duty.noFreeMembers') }}
            </div>
            <div v-else class="duty-drawer-list">
              <button
                v-for="m in activeCell.freeMembers"
                :key="m.id"
                type="button"
                class="duty-pick-row"
                :class="{ active: isSelectedInActiveCell(m.id) }"
                @click="toggleMemberInActiveCell(m.id)"
              >
                <span class="duty-pick-left">
                  <i
                    :class="
                      isSelectedInActiveCell(m.id)
                        ? 'ri-checkbox-circle-fill'
                        : 'ri-checkbox-blank-circle-line'
                    "
                    aria-hidden="true"
                  ></i>
                  <span>{{ m.name }}</span>
                </span>
                <span class="duty-pick-count num">
                  {{ t('mine.duty.shiftCountUnit', { count: drawerShiftCounts[m.id] || 0 }) }}
                </span>
              </button>
            </div>
          </div>

          <div v-if="activeCell.busyMembers.length > 0" class="duty-drawer-group">
            <div class="duty-drawer-group-title">
              {{ t('mine.duty.busyMembersTitle', { count: activeCell.busyMembers.length }) }}
            </div>
            <div class="duty-busy-chips">
              <span v-for="m in activeCell.busyMembers" :key="m.id" class="duty-busy-chip">
                {{ m.name }}
              </span>
            </div>
          </div>

          <div v-if="activeCell.outOfScopeMembers.length > 0" class="duty-drawer-group">
            <div class="duty-drawer-group-title">
              {{
                t('mine.duty.outOfScopeMembersTitle', {
                  count: activeCell.outOfScopeMembers.length,
                })
              }}
            </div>
            <div class="duty-busy-chips">
              <span v-for="m in activeCell.outOfScopeMembers" :key="m.id" class="duty-busy-chip">
                {{ m.name }}
                <template v-if="m.scopeWeek > 0">
                  ({{ t('mine.duty.singleWeekTag', { week: m.scopeWeek }) }})
                </template>
              </span>
            </div>
          </div>
        </template>
      </div>
    </SlideDrawer>

    <DutyManualMemberDialog
      :open="Boolean(activeCell && !activeCell.disabled && manualDialogOpen)"
      :members="manualMembers"
      :selected-ids="activeCellSelectedIds"
      :shift-counts="drawerShiftCounts"
      @close="manualDialogOpen = false"
      @add="handleAddManualMember"
      @toggle="toggleMemberInActiveCell"
      @rename="handleRenameMemberFromDialog"
      @remove="handleRemoveMemberFromDialog"
    />

    <DutyExportDialog
      :open="exportDialogOpen"
      :week-count="exportTargetWeeks.length"
      @close="
        exportDialogOpen = false;
        exportTargetRecord = null;
      "
      @confirm="handleConfirmExport"
    />
  </div>
</template>

<style scoped>
.duty-pane {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
}

/* --- Home Hub (One Large Circle + Two Small Circles) --- */
.duty-hub {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 36px;
  padding: 28px 24px 56px;
}

.duty-hub-secondary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 40px;
}

.duty-circle-btn {
  --orb-color: var(--brand);
  --orb-on: var(--brand-on);
  position: relative;
  border-radius: 999px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  cursor: pointer;
  user-select: none;
  isolation: isolate;
  border: 1px solid color-mix(in srgb, var(--orb-color) 78%, rgba(255, 255, 255, 0.42));
  background:
    radial-gradient(circle at 30% 22%, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0) 54%),
    linear-gradient(
      155deg,
      color-mix(in srgb, var(--orb-color) 84%, #ffffff) 0%,
      var(--orb-color) 56%,
      color-mix(in srgb, var(--orb-color) 84%, #0f172a) 100%
    );
  color: var(--orb-on);
  box-shadow:
    0 0 22px 2px color-mix(in srgb, var(--orb-color) 28%, transparent),
    0 18px 40px -12px color-mix(in srgb, var(--orb-color) 52%, rgba(15, 23, 42, 0.16)),
    0 4px 12px rgba(15, 23, 42, 0.08),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.56),
    inset 0 -3px 6px rgba(15, 23, 42, 0.16);
  transition:
    transform 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 0.24s ease;
}

.duty-circle-btn:hover {
  transform: translateY(-2px);
  box-shadow:
    0 0 28px 4px color-mix(in srgb, var(--orb-color) 36%, transparent),
    0 24px 46px -12px color-mix(in srgb, var(--orb-color) 60%, rgba(15, 23, 42, 0.2)),
    0 6px 16px rgba(15, 23, 42, 0.1),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.64),
    inset 0 -3px 6px rgba(15, 23, 42, 0.14);
}

[data-theme='dark'] .duty-circle-btn {
  border-color: color-mix(in srgb, var(--orb-color) 72%, rgba(255, 255, 255, 0.32));
  box-shadow:
    0 0 24px 2px color-mix(in srgb, var(--orb-color) 32%, transparent),
    0 18px 44px -10px color-mix(in srgb, var(--orb-color) 54%, rgba(0, 0, 0, 0.5)),
    0 4px 14px rgba(0, 0, 0, 0.36),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.44),
    inset 0 -3px 8px rgba(0, 0, 0, 0.28);
}

[data-theme='dark'] .duty-circle-btn:hover {
  box-shadow:
    0 0 30px 4px color-mix(in srgb, var(--orb-color) 42%, transparent),
    0 24px 48px -10px color-mix(in srgb, var(--orb-color) 62%, rgba(0, 0, 0, 0.56)),
    0 6px 16px rgba(0, 0, 0, 0.42),
    inset 0 1.5px 1px rgba(255, 255, 255, 0.5),
    inset 0 -3px 8px rgba(0, 0, 0, 0.24);
}

.duty-circle-ico {
  line-height: 1;
  filter: drop-shadow(0 1px 2px rgba(15, 23, 42, 0.12));
}

.duty-circle-label {
  line-height: 1.25;
  letter-spacing: 0.02em;
}

.duty-circle-btn.is-primary {
  width: 164px;
  height: 164px;
  gap: 10px;
}

.duty-circle-btn.is-primary .duty-circle-ico {
  font-size: 38px;
}

.duty-circle-btn.is-primary .duty-circle-label {
  font-size: 16.5px;
  font-weight: 600;
}

.duty-circle-btn.is-secondary {
  width: 114px;
  height: 114px;
  gap: 7px;
  padding: 10px;
}

.duty-circle-btn.is-share {
  --orb-color: #14b8a6;
  --orb-color: oklch(from var(--brand) 0.63 0.155 calc(h - 48));
  --orb-on: #ffffff;
}

.duty-circle-btn.is-history {
  --orb-color: #8b5cf6;
  --orb-color: oklch(from var(--brand) 0.61 0.155 calc(h + 48));
  --orb-on: #ffffff;
}

.duty-circle-btn.is-secondary .duty-circle-ico {
  font-size: 26px;
}

.duty-circle-btn.is-secondary .duty-circle-label {
  font-size: 13.5px;
  font-weight: 600;
}

.duty-circle-btn:active {
  transform: translateY(1px);
}

.duty-circle-btn:focus-visible {
  outline: 2px solid var(--orb-color);
  outline-offset: 4px;
}

.duty-circle-badge {
  position: absolute;
  top: 4px;
  inset-inline-end: 4px;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--surface-elevated);
  border: 1px solid color-mix(in srgb, var(--orb-color) 32%, transparent);
  color: color-mix(in srgb, var(--orb-color) 78%, #0f172a);
  font-size: 11px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.16);
}

[data-theme='dark'] .duty-circle-badge {
  color: color-mix(in srgb, var(--orb-color) 72%, #ffffff);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
}

@media (prefers-reduced-motion: reduce) {
  .duty-circle-btn {
    transition: none;
  }
}

/* --- History Records List --- */
.duty-empty-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}

.duty-history-list {
  display: flex;
  flex-direction: column;
}

.duty-history-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 26px;
  border-bottom: 1px solid var(--border);
  transition: background-color 0.15s ease;
}

.duty-history-row:hover {
  background: var(--surface-hover);
}

.duty-history-main {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  padding: 0;
  text-align: start;
  display: flex;
  flex-direction: column;
  gap: 4px;
  cursor: pointer;
}

.duty-history-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.duty-history-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.duty-history-granularity {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface-hover);
  color: var(--text-2);
  font-size: 11px;
  font-weight: 500;
  flex-shrink: 0;
}

.duty-history-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-3);
}

/* --- Step Body & Hero --- */
.duty-step-body {
  display: flex;
  flex-direction: column;
  padding-bottom: 16px;
}

.duty-step-hero {
  padding: 20px 26px 16px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.duty-step-hero-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.duty-step-hero-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.duty-step-eyebrow {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--brand-ink);
  letter-spacing: 0.03em;
}

.duty-step-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-1);
  line-height: 1.3;
}

.duty-step-desc {
  margin: 0;
  font-size: 13px;
  color: var(--text-2);
  line-height: 1.45;
}

.duty-step-nav {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.duty-nav-btn {
  height: 32px;
  padding: 0 12px;
  font-size: 12.5px;
  gap: 5px;
}

/* --- Step Transitions --- */
.duty-step-next-enter-active,
.duty-step-next-leave-active,
.duty-step-prev-enter-active,
.duty-step-prev-leave-active {
  will-change: transform, opacity;
  backface-visibility: hidden;
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.duty-step-next-enter-from,
.duty-step-prev-leave-to {
  opacity: 0;
  transform: translate3d(14px, 0, 0);
}

.duty-step-next-leave-to,
.duty-step-prev-enter-from {
  opacity: 0;
  transform: translate3d(-14px, 0, 0);
}

[dir="rtl"] .duty-step-next-enter-from,
[dir="rtl"] .duty-step-prev-leave-to {
  transform: translate3d(-14px, 0, 0);
}

[dir="rtl"] .duty-step-next-leave-to,
[dir="rtl"] .duty-step-prev-enter-from {
  transform: translate3d(14px, 0, 0);
}

/* --- Empty State --- */
.duty-empty-flat {
  padding: 44px 26px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
}

.duty-empty-ico {
  font-size: 28px;
  color: var(--text-3);
}

.duty-empty-text {
  margin: 0;
  font-size: 13.5px;
  color: var(--text-2);
}

/* --- Flat Hairline Rows --- */
.duty-flat-rows {
  display: flex;
  flex-direction: column;
}

.duty-row {
  min-height: 52px;
  padding: 9px 26px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.duty-share-name-row {
  height: 52px;
  min-height: 52px;
  padding-top: 0;
  padding-bottom: 0;
  flex-shrink: 0;
}

.duty-row-label {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  flex-shrink: 0;
}

.duty-share-name-display {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
}

.duty-share-name-val {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.duty-inline-input-box {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  display: flex;
  align-items: center;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease;
}

.duty-inline-input-box:hover {
  border-color: var(--border-strong);
  background: var(--input-bg-hover);
}

.duty-inline-input-box:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 2px var(--brand-soft);
  background: var(--input-bg-focus);
}

.duty-inline-input {
  width: 100%;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 13.5px;
  color: var(--text-1);
  text-align: start;
}

.duty-inline-input::placeholder {
  color: var(--text-3);
}

.duty-select-pill {
  height: 32px;
  max-width: 240px;
  padding: 0 10px 0 12px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--input-bg);
  color: var(--text-1);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.duty-select-pill:hover:not(:disabled),
.duty-select-pill.is-open {
  border-color: var(--brand-border);
  background: var(--brand-softer);
  color: var(--brand-ink);
}

.duty-select-pill:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.duty-select-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* --- QR Showcase --- */
.duty-qr-stage {
  padding: 24px 26px 26px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.duty-qr-frame {
  padding: 14px;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.14);
  display: inline-flex;
}

.duty-qr-frame :deep(svg) {
  display: block;
}

.duty-qr-loading {
  width: 200px;
  height: 200px;
  display: grid;
  place-items: center;
  color: #475569;
  font-size: 24px;
}

.duty-qr-identity {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  max-width: 100%;
}

.duty-qr-caption {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
  text-align: center;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.duty-qr-scope {
  font-size: 12.5px;
  color: var(--text-3);
  text-align: center;
}

.duty-qr-note {
  font-size: 11.5px;
  color: var(--text-3);
  text-align: center;
  line-height: 1.45;
}

.duty-save-qr-btn {
  width: 100%;
  max-width: 240px;
  height: 38px;
  justify-content: center;
  font-size: 13.5px;
}

/* --- Members Block --- */
.duty-block {
  padding: 18px 26px 14px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.duty-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 30px;
}

.duty-padded-head {
  padding: 16px 26px 12px;
}

.duty-section-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.duty-section-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}

.duty-count-badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-ink);
  font-size: 11.5px;
  font-weight: 600;
}

.duty-week-drop-btn {
  height: 26px;
  padding: 0 8px 0 10px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-border);
  color: var(--brand-ink);
  font-size: 11.5px;
  font-weight: 600;
  transition: background-color 0.14s ease;
}

.duty-week-drop-btn:hover,
.duty-week-drop-btn.is-open {
  background: color-mix(in srgb, var(--brand) 18%, transparent);
}

.duty-week-drop-btn i {
  font-size: 13px;
  transition: transform 0.16s ease;
}

.duty-week-drop-btn.is-open i {
  transform: rotate(180deg);
}

.duty-section-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.duty-danger-pill {
  color: var(--status-danger);
  border-color: color-mix(in srgb, var(--status-danger) 38%, transparent);
  background: var(--status-danger-soft);
}

.duty-danger-pill:hover:not(:disabled) {
  border-color: var(--status-danger);
  background: color-mix(in srgb, var(--status-danger) 16%, transparent);
  color: var(--status-danger);
}

.duty-danger-pill:disabled {
  color: var(--text-3);
  border-color: var(--border);
  background: transparent;
  opacity: 0.55;
  cursor: not-allowed;
}

.duty-drop-zone {
  width: 100%;
}

.duty-drop-trigger {
  position: relative;
  width: 100%;
  min-height: 112px;
  padding: 18px 16px;
  border-radius: 12px;
  border: 1px dashed var(--border-strong);
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  cursor: pointer;
  overflow: hidden;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}

.duty-drop-trigger:hover,
.duty-drop-zone.is-dragover .duty-drop-trigger {
  border-color: var(--brand);
  background: var(--brand-softer);
}

.duty-drop-zone.is-dragover .duty-drop-trigger {
  box-shadow: 0 0 0 2px var(--brand-soft);
}

.duty-drop-ico,
.duty-drop-hint {
  pointer-events: none;
}

.duty-drop-ico {
  font-size: 24px;
  color: var(--brand-ink);
}

.duty-drop-hint {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
}

.sr-only-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  pointer-events: none;
}

.duty-member-list {
  display: flex;
  flex-direction: column;
}

.duty-member-row {
  height: 48px;
  min-height: 48px;
  padding: 0 26px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  transition: background-color 0.15s ease;
}

.duty-member-row:hover {
  background: color-mix(in srgb, var(--surface-elevated) 28%, transparent);
}

.duty-member-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.duty-member-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  user-select: text;
}

.duty-member-edit-box {
  max-width: 260px;
  height: 30px;
}

.duty-member-rename-input {
  text-align: start;
}

.duty-member-scope-tag {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
  font-size: 11px;
  color: var(--text-2);
  flex-shrink: 0;
}

.duty-mismatch-dot {
  color: var(--status-warning);
  font-size: 14px;
  display: inline-flex;
  flex-shrink: 0;
}

.duty-member-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.duty-row-btn {
  height: 28px;
  padding: 0 10px;
  font-size: 12px;
  gap: 4px;
}

/* --- Config Grid --- */
.duty-config-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

@container app (min-width: 780px) {
  .duty-config-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .duty-config-grid > .duty-row-full {
    grid-column: 1 / -1;
    border-inline-end: 0;
  }

  .duty-config-grid > .duty-row:nth-child(1),
  .duty-config-grid > .duty-row:nth-child(3) {
    border-inline-end: 1px solid var(--border);
  }
}

.duty-week-pair {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.duty-range-sep {
  color: var(--text-3);
}

.duty-stepper {
  display: inline-flex;
  align-items: center;
  height: 30px;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  overflow: hidden;
  background: var(--input-bg);
}

.duty-step-btn {
  width: 28px;
  height: 100%;
  display: grid;
  place-items: center;
  color: var(--text-2);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.duty-step-btn:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--text-1);
}

.duty-step-btn:disabled {
  opacity: 0.32;
  cursor: not-allowed;
}

.duty-step-val {
  min-width: 46px;
  padding: 0 6px;
  text-align: center;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-1);
}

.duty-export-btn {
  height: 30px;
  padding: 0 11px;
  font-size: 12px;
}

/* --- Matrix --- */
.duty-matrix-section {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--border);
}

.duty-matrix-scroll {
  width: 100%;
  overflow-x: auto;
  border-top: 1px solid var(--border);
  scrollbar-width: none !important;
  -ms-overflow-style: none;
}

.duty-matrix-scroll::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

.duty-matrix-table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  table-layout: fixed;
}

.duty-corner-th,
.duty-day-th {
  padding: 10px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  border-bottom: 1px solid var(--border);
  border-inline-end: 1px solid var(--grid-line);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.duty-corner-th {
  width: 88px;
}

.duty-day-th:last-child {
  border-inline-end: 0;
}

.duty-slot-th {
  padding: 8px 6px;
  text-align: center;
  vertical-align: middle;
  border-bottom: 1px solid var(--grid-line);
  border-inline-end: 1px solid var(--grid-line);
  font-weight: 500;
}

.duty-matrix-table tbody tr:last-child .duty-slot-th,
.duty-matrix-table tbody tr:last-child .duty-cell-td {
  border-bottom: 0;
}

.duty-slot-title {
  font-size: 12px;
  color: var(--text-1);
}

.duty-slot-sub {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--text-3);
}

.duty-cell-td {
  padding: 0;
  height: 1px;
  border-bottom: 1px solid var(--grid-line);
  border-inline-end: 1px solid var(--grid-line);
  vertical-align: top;
}

.duty-cell-td:last-child {
  border-inline-end: 0;
}

.duty-cell-btn {
  width: 100%;
  height: 100%;
  min-height: 58px;
  padding: 8px 9px;
  border-radius: 0;
  border: 0;
  background: transparent;
  display: flex;
  flex-direction: column;
  gap: 5px;
  text-align: start;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.duty-cell-btn:hover {
  background: var(--brand-softer);
}

.duty-cell-btn.is-pinned {
  background: var(--brand-softer);
}

.duty-cell-btn.is-none-free:not(.is-shortage) {
  opacity: 0.58;
}

.duty-cell-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.duty-avail-tag {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
}

.duty-avail-tag.is-filled {
  color: var(--brand-ink);
  font-weight: 500;
}

.duty-avail-tag.is-shortage {
  color: var(--status-warning);
  font-weight: 500;
}

.duty-cell-btn.is-shortage .duty-cell-placeholder {
  color: var(--status-warning);
}

.duty-cell-names {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  min-width: 0;
}

.duty-name-text {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-word;
  overflow-wrap: anywhere;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--brand-ink);
}

.duty-cell-placeholder {
  font-size: 11.5px;
  color: var(--text-3);
}

/* --- Workload --- */
.duty-workload-section {
  display: flex;
  flex-direction: column;
}

.duty-workload-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  border-top: 1px solid var(--border);
}

.duty-workload-row {
  padding: 12px 26px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}

.duty-workload-name {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.duty-workload-right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.duty-workload-shifts {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-ink);
  font-size: 12px;
  font-weight: 600;
}

@container app (min-width: 720px) {
  .duty-workload-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .duty-workload-row:nth-child(odd) {
    border-inline-end: 1px solid var(--border);
  }
}

/* --- Drawer --- */
.duty-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.duty-drawer-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.duty-drawer-off-btn {
  width: 100%;
  height: 40px;
  padding: 0 10px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface-elevated) 44%, transparent);
  color: var(--text-1);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.duty-drawer-off-btn:hover:not(:disabled) {
  border-color: var(--brand-border);
  background: var(--brand-softer);
}

.duty-drawer-off-btn.active {
  border-color: var(--brand-border);
  background: var(--brand-soft);
  color: var(--brand-ink);
}

.duty-drawer-off-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.duty-drawer-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.duty-drawer-group-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-2);
}

.duty-drawer-empty {
  font-size: 12.5px;
  color: var(--text-3);
}

.duty-drawer-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.duty-pick-row {
  width: 100%;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-1);
  font-size: 13px;
  cursor: pointer;
}

.duty-pick-row.active {
  border-color: var(--brand-border);
  background: var(--brand-soft);
  color: var(--brand-ink);
}

.duty-pick-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 500;
}

.duty-pick-count {
  font-size: 12px;
  color: var(--text-3);
}

.duty-busy-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.duty-busy-chip {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-3);
}

@container app (max-width: 599px) {
  .duty-hub {
    gap: 30px;
    padding: 24px 18px 32px;
  }

  .duty-hub-secondary {
    gap: 32px;
  }

  .duty-circle-btn.is-primary {
    width: 148px;
    height: 148px;
  }

  .duty-circle-btn.is-primary .duty-circle-ico {
    font-size: 34px;
  }

  .duty-circle-btn.is-primary .duty-circle-label {
    font-size: 15.5px;
  }

  .duty-circle-btn.is-secondary {
    width: 102px;
    height: 102px;
    gap: 7px;
  }

  .duty-circle-btn.is-secondary .duty-circle-ico {
    font-size: 23px;
  }

  .duty-circle-btn.is-secondary .duty-circle-label {
    font-size: 12.5px;
  }

  .duty-history-row {
    padding: 11px 18px;
    flex-wrap: wrap;
  }

  .duty-step-body {
    padding-bottom: 0;
  }

  .duty-step-hero {
    padding: 16px 18px 14px;
  }

  .duty-row {
    padding: 9px 18px;
  }

  .duty-row.duty-share-name-row {
    padding: 0 18px;
  }

  .duty-qr-stage {
    padding: 20px 18px 22px;
  }

  .duty-block {
    padding: 16px 18px 12px;
  }

  .duty-member-row {
    padding: 0 18px;
  }

  .duty-padded-head {
    padding: 14px 18px 10px;
  }

  .duty-workload-row {
    padding: 11px 18px;
  }
}
</style>
