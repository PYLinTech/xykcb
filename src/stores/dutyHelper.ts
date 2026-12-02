import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { buildDutyFingerprint, type DutyPayloadData } from '@/domain/dutyCodec';
import {
  generateDutyAssignments,
  type DutyCellKey,
  type DutyMember,
  type DutyScheduleConfig,
  type DutySlot,
} from '@/domain/dutyScheduler';
import {
  GUEST_SCOPE,
  readAccountSection,
  removeAccountSection,
  writeAccountSection,
  type DutyHelperStoredSection,
} from '@/platform/localDataStore';
import { useAuthStore } from '@/stores/auth';

type DutyViewMode = 'home' | 'share' | 'schedule' | 'history';
export type DutyWizardStep = 1 | 2 | 3 | 4;

interface DutyWeekData {
  assignments: Record<DutyCellKey, string[]>;
  pinnedAssignments: Record<DutyCellKey, string[]>;
  lockedCells: DutyCellKey[];
  disabledCells: DutyCellKey[];
  shortages: Record<DutyCellKey, number>;
}

export interface DutyHistoryRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  title: string;
  maxSections: number;
  startDate?: string;
  config: DutyScheduleConfig;
  members: DutyMember[];
  weeks: Record<number, DutyWeekData>;
}

function createEmptyWeekData(): DutyWeekData {
  return {
    assignments: {},
    pinnedAssignments: {},
    lockedCells: [],
    disabledCells: [],
    shortages: {},
  };
}

const EMPTY_WEEK_DATA: DutyWeekData = createEmptyWeekData();

function readDutySection(scope: string): DutyHelperStoredSection {
  return readAccountSection<DutyHelperStoredSection>(scope, 'dutyHelper', {});
}

function writeDutySection(scope: string, next: DutyHelperStoredSection): void {
  const normalizedLabel = typeof next.shareLabel === 'string' ? next.shareLabel.trim() : '';
  const history = Array.isArray(next.history) ? next.history : [];
  if (!normalizedLabel && history.length === 0) {
    removeAccountSection(scope, 'dutyHelper');
    return;
  }
  writeAccountSection(scope, 'dutyHelper', {
    ...(normalizedLabel ? { shareLabel: normalizedLabel } : {}),
    ...(history.length > 0 ? { history } : {}),
  });
}

function clearAccountDutyHistory(accountId: string): void {
  const trimmed = typeof accountId === 'string' ? accountId.trim() : '';
  if (!trimmed) return;
  const current = readDutySection(trimmed);
  writeDutySection(trimmed, { ...current, history: [] });
}

let nextMemberSeq = 1;
let nextHistorySeq = 1;

function cloneDutyData<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function normalizeWeekData(raw: unknown): DutyWeekData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyWeekData();
  }
  const cand = raw as Partial<DutyWeekData>;
  return {
    assignments:
      cand.assignments && typeof cand.assignments === 'object' && !Array.isArray(cand.assignments)
        ? cloneDutyData(cand.assignments)
        : {},
    pinnedAssignments:
      cand.pinnedAssignments &&
      typeof cand.pinnedAssignments === 'object' &&
      !Array.isArray(cand.pinnedAssignments)
        ? cloneDutyData(cand.pinnedAssignments)
        : {},
    lockedCells: Array.isArray(cand.lockedCells) ? [...cand.lockedCells] : [],
    disabledCells: Array.isArray(cand.disabledCells) ? [...cand.disabledCells] : [],
    shortages:
      cand.shortages && typeof cand.shortages === 'object' && !Array.isArray(cand.shortages)
        ? { ...cand.shortages }
        : {},
  };
}

function readHistoryList(scope: string): DutyHistoryRecord[] {
  const parsed = readDutySection(scope).history;
  if (!Array.isArray(parsed)) return [];
  const valid: DutyHistoryRecord[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const cand = item as Partial<DutyHistoryRecord>;
    if (
      typeof cand.id !== 'string' ||
      !cand.id ||
      typeof cand.createdAt !== 'number' ||
      !cand.config ||
      typeof cand.config !== 'object' ||
      !Array.isArray(cand.members) ||
      !cand.weeks ||
      typeof cand.weeks !== 'object' ||
      Array.isArray(cand.weeks)
    ) {
      continue;
    }
    const normalizedWeeks: Record<number, DutyWeekData> = {};
    for (const [k, weekRaw] of Object.entries(cand.weeks)) {
      const w = Number(k);
      if (!Number.isInteger(w) || w < 1 || w > 32) continue;
      normalizedWeeks[w] = normalizeWeekData(weekRaw);
    }
    if (Object.keys(normalizedWeeks).length === 0) {
      const startW = Math.max(
        1,
        Math.min(cand.config.rangeStart || 1, cand.config.rangeEnd || 1)
      );
      normalizedWeeks[startW] = createEmptyWeekData();
    }
    valid.push({
      id: cand.id,
      createdAt: cand.createdAt,
      updatedAt: typeof cand.updatedAt === 'number' ? cand.updatedAt : cand.createdAt,
      title: typeof cand.title === 'string' ? cand.title : '',
      maxSections:
        typeof cand.maxSections === 'number' && Number.isFinite(cand.maxSections)
          ? cand.maxSections
          : 10,
      startDate: typeof cand.startDate === 'string' ? cand.startDate : '',
      config: cand.config,
      members: cand.members,
      weeks: normalizedWeeks,
    });
  }
  return valid;
}

function writeHistoryList(scope: string, list: DutyHistoryRecord[]): void {
  const current = readDutySection(scope);
  writeDutySection(scope, { ...current, history: list });
}

function normalizeDutyName(raw: string): string {
  return raw.replace(/\s+/g, '');
}

export const useDutyHelperStore = defineStore('dutyHelper', () => {
  const authStore = useAuthStore();
  const labelScope = computed(() => authStore.activeAccountId || GUEST_SCOPE);
  const viewMode = ref<DutyViewMode>('home');
  const step = ref<DutyWizardStep>(1);
  const activeHistoryId = ref<string | null>(null);
  const openedFromHistory = ref<boolean>(false);
  const loadedRecordMaxSections = ref<number>(0);
  const labelRevision = ref(0);
  const historyRevision = ref(0);
  const customShareLabel = computed<string | null>({
    get() {
      void labelRevision.value;
      const stored = readDutySection(labelScope.value).shareLabel;
      const normalized = typeof stored === 'string' ? normalizeDutyName(stored) : '';
      return normalized || null;
    },
    set(val: string | null) {
      const normalized = val ? normalizeDutyName(val) : '';
      const current = readDutySection(labelScope.value);
      writeDutySection(labelScope.value, {
        ...current,
        shareLabel: normalized || null,
      });
      labelRevision.value += 1;
    },
  });

  const historyRecords = computed<DutyHistoryRecord[]>(() => {
    void historyRevision.value;
    return readHistoryList(labelScope.value);
  });

  const members = ref<DutyMember[]>([]);

  const config = ref<DutyScheduleConfig>({
    granularity: 'large',
    rangeStart: 1,
    rangeEnd: 1,
    includeWeekend: false,
    peoplePerSlot: 1,
    maxShiftsPerPerson: 0,
  });

  const activeWeek = ref<number>(1);
  const weekDataMap = ref<Record<number, DutyWeekData>>({});
  const shuffleSeed = ref<number>(1);
  const weekUserTouched = ref<boolean>(false);
  let restoringRecord = false;

  const activeWeekData = computed<DutyWeekData>(
    () => weekDataMap.value[activeWeek.value] ?? EMPTY_WEEK_DATA
  );
  const assignments = computed<Record<DutyCellKey, string[]>>(
    () => activeWeekData.value.assignments
  );
  const pinnedAssignments = computed<Record<DutyCellKey, string[]>>(
    () => activeWeekData.value.pinnedAssignments
  );
  const disabledCells = computed<DutyCellKey[]>(() => activeWeekData.value.disabledCells);
  const shortages = computed<Record<DutyCellKey, number>>(() => activeWeekData.value.shortages);

  function getWeekData(week: number): DutyWeekData {
    return weekDataMap.value[week] ?? createEmptyWeekData();
  }

  function updateWeekData(week: number, updater: (cur: DutyWeekData) => DutyWeekData): void {
    const cur = getWeekData(week);
    weekDataMap.value = {
      ...weekDataMap.value,
      [week]: updater(cur),
    };
  }

  function clampActiveWeek(): void {
    const minW = Math.min(config.value.rangeStart, config.value.rangeEnd);
    const maxW = Math.max(config.value.rangeStart, config.value.rangeEnd);
    if (activeWeek.value < minW || activeWeek.value > maxW) {
      activeWeek.value = minW;
    }
  }

  function setActiveWeek(week: number): void {
    const minW = Math.min(config.value.rangeStart, config.value.rangeEnd);
    const maxW = Math.max(config.value.rangeStart, config.value.rangeEnd);
    const rounded = Math.round(week || minW);
    activeWeek.value = Math.max(minW, Math.min(maxW, rounded));
  }

  watch(
    () => config.value.granularity,
    () => {
      if (restoringRecord) return;
      weekDataMap.value = {};
    },
    { flush: 'sync' }
  );

  watch(labelScope, () => {
    members.value = [];
    weekDataMap.value = {};
    weekUserTouched.value = false;
    activeWeek.value = 1;
    shuffleSeed.value = 1;
    if (activeHistoryId.value) {
      activeHistoryId.value = null;
      openedFromHistory.value = false;
      loadedRecordMaxSections.value = 0;
      if (viewMode.value === 'schedule' && step.value === 4) {
        viewMode.value = 'home';
      }
    }
  });

  function syncDefaultWeek(currentWeek: number, totalWeeks: number): void {
    const safeTotal = Math.max(1, Math.min(32, Math.round(totalWeeks || 20)));
    if (!weekUserTouched.value) {
      const defWeek = Math.max(1, Math.min(safeTotal, Math.round(currentWeek || 1)));
      config.value.rangeStart = defWeek;
      config.value.rangeEnd = defWeek;
    } else {
      const a = Math.max(1, Math.min(safeTotal, config.value.rangeStart));
      const b = Math.max(1, Math.min(safeTotal, config.value.rangeEnd));
      config.value.rangeStart = Math.min(a, b);
      config.value.rangeEnd = Math.max(a, b);
    }
    clampActiveWeek();
  }

  function setTargetWeekRange(start: number, end: number): void {
    const a = Math.max(1, Math.min(32, Math.round(start)));
    const b = Math.max(1, Math.min(32, Math.round(end)));
    config.value.rangeStart = Math.min(a, b);
    config.value.rangeEnd = Math.max(a, b);
    weekUserTouched.value = true;
    clampActiveWeek();
  }

  function importDecodedPayload(
    data: DutyPayloadData,
    source: 'qr' | 'self',
    fallbackName = 'Member'
  ): { status: 'added' | 'updated'; member: DutyMember } {
    const fingerprint = buildDutyFingerprint(data);
    const displayName =
      normalizeDutyName(data.watermark) || normalizeDutyName(fallbackName) || 'Member';
    const existing = members.value.find((m) => m.fingerprint === fingerprint);

    if (existing) {
      existing.name = displayName;
      existing.runs = data.runs;
      existing.termId = data.termId;
      existing.startDate = data.startDate;
      existing.totalWeeks = data.totalWeeks;
      existing.maxSections = data.maxSections;
      existing.scopeWeek = data.scopeWeek;
      existing.importedAt = Date.now();
      return { status: 'updated', member: existing };
    }

    const member: DutyMember = {
      id: `dm_${Date.now()}_${nextMemberSeq++}`,
      fingerprint,
      name: displayName,
      version: data.version,
      termId: data.termId,
      startDate: data.startDate,
      totalWeeks: data.totalWeeks,
      maxSections: data.maxSections,
      scopeWeek: data.scopeWeek,
      runs: data.runs,
      source,
      importedAt: Date.now(),
    };
    members.value.push(member);
    if (members.value.length === 1 && data.scopeWeek > 0 && !weekUserTouched.value) {
      config.value.rangeStart = data.scopeWeek;
      config.value.rangeEnd = data.scopeWeek;
      weekUserTouched.value = true;
      clampActiveWeek();
    }
    return { status: 'added', member };
  }

  function removeMember(id: string): void {
    members.value = members.value.filter((m) => m.id !== id);
    const nextMap: Record<number, DutyWeekData> = {};
    for (const [weekKey, wData] of Object.entries(weekDataMap.value)) {
      const nextAssignments: Record<DutyCellKey, string[]> = {};
      for (const [key, list] of Object.entries(wData.assignments)) {
        const filtered = list.filter((memberId) => memberId !== id);
        if (filtered.length > 0) {
          nextAssignments[key] = filtered;
        }
      }
      const nextPinned: Record<DutyCellKey, string[]> = {};
      for (const [key, list] of Object.entries(wData.pinnedAssignments)) {
        const filtered = list.filter((memberId) => memberId !== id);
        if (filtered.length > 0) {
          nextPinned[key] = filtered;
        }
      }
      nextMap[Number(weekKey)] = {
        ...wData,
        assignments: nextAssignments,
        pinnedAssignments: nextPinned,
      };
    }
    weekDataMap.value = nextMap;
  }

  function renameMember(id: string, nextName: string): void {
    const normalized = normalizeDutyName(nextName);
    if (!normalized) return;
    const target = members.value.find((m) => m.id === id);
    if (target) {
      target.name = normalized;
    }
  }

  function clearMembers(): void {
    members.value = [];
    weekDataMap.value = {};
  }

  function toggleCellDisabled(cellKey: DutyCellKey, week = activeWeek.value): void {
    updateWeekData(week, (cur) => {
      const set = new Set(cur.disabledCells);
      const nextAssignments = { ...cur.assignments };
      const nextPinned = { ...cur.pinnedAssignments };
      let nextLocked = cur.lockedCells;
      let nextShortages = cur.shortages;
      if (set.has(cellKey)) {
        set.delete(cellKey);
      } else {
        set.add(cellKey);
        delete nextAssignments[cellKey];
        delete nextPinned[cellKey];
        nextLocked = cur.lockedCells.filter((k) => k !== cellKey);
        nextShortages = { ...cur.shortages };
        delete nextShortages[cellKey];
      }
      return {
        ...cur,
        disabledCells: Array.from(set),
        assignments: nextAssignments,
        pinnedAssignments: nextPinned,
        lockedCells: nextLocked,
        shortages: nextShortages,
      };
    });
  }

  function toggleCellMember(cellKey: DutyCellKey, memberId: string, week = activeWeek.value): void {
    updateWeekData(week, (cur) => {
      if (cur.disabledCells.includes(cellKey)) return cur;
      const current = [...(cur.assignments[cellKey] || [])];
      const idx = current.indexOf(memberId);
      if (idx !== -1) {
        current.splice(idx, 1);
      } else {
        current.push(memberId);
      }
      return {
        ...cur,
        assignments: {
          ...cur.assignments,
          [cellKey]: current,
        },
      };
    });
  }

  function togglePinnedMember(
    cellKey: DutyCellKey,
    memberId: string,
    week = activeWeek.value
  ): void {
    updateWeekData(week, (cur) => {
      if (cur.disabledCells.includes(cellKey)) return cur;
      const current = [...(cur.pinnedAssignments[cellKey] || [])];
      const idx = current.indexOf(memberId);
      if (idx !== -1) {
        current.splice(idx, 1);
      } else {
        current.push(memberId);
      }
      const nextPinned = { ...cur.pinnedAssignments };
      if (current.length === 0) {
        delete nextPinned[cellKey];
      } else {
        nextPinned[cellKey] = current;
      }
      return {
        ...cur,
        pinnedAssignments: nextPinned,
      };
    });
  }

  function clearPinned(week = activeWeek.value): void {
    updateWeekData(week, (cur) => ({
      ...cur,
      pinnedAssignments: {},
      disabledCells: [],
    }));
  }

  function clearAssignments(week = activeWeek.value): void {
    updateWeekData(week, (cur) => ({
      ...cur,
      assignments: {},
      lockedCells: [],
      shortages: {},
    }));
  }

  function addManualMemberForCell(
    cellKey: DutyCellKey,
    rawName: string,
    mode: 'pin' | 'assign',
    week = activeWeek.value
  ): DutyMember | null {
    const normalized = normalizeDutyName(rawName);
    const curWeekData = getWeekData(week);
    if (!normalized || curWeekData.disabledCells.includes(cellKey)) return null;

    let member = members.value.find((m) => m.source === 'manual' && m.name === normalized);
    if (!member) {
      member = {
        id: `dm_manual_${Date.now()}_${nextMemberSeq++}`,
        fingerprint: `manual:${normalized.toLowerCase()}`,
        name: normalized,
        version: 5,
        termId: '',
        startDate: '',
        totalWeeks: 0,
        maxSections: 0,
        scopeWeek: 0,
        runs: [],
        source: 'manual',
        importedAt: Date.now(),
      };
      members.value.push(member);
    }

    const memberId = member.id;
    updateWeekData(week, (cur) => {
      if (cur.disabledCells.includes(cellKey)) return cur;
      if (mode === 'pin') {
        const current = [...(cur.pinnedAssignments[cellKey] || [])];
        if (!current.includes(memberId)) {
          current.push(memberId);
          return {
            ...cur,
            pinnedAssignments: {
              ...cur.pinnedAssignments,
              [cellKey]: current,
            },
          };
        }
      } else {
        const current = [...(cur.assignments[cellKey] || [])];
        if (!current.includes(memberId)) {
          current.push(memberId);
          return {
            ...cur,
            assignments: {
              ...cur.assignments,
              [cellKey]: current,
            },
          };
        }
      }
      return cur;
    });

    return member;
  }

  function runAutoSchedule(
    slots: ReadonlyArray<DutySlot>,
    weekdays: ReadonlyArray<number>,
    targetWeeks: ReadonlyArray<number>,
    reshuffle = false
  ): Record<number, Record<DutyCellKey, number>> {
    if (reshuffle) {
      shuffleSeed.value += 1;
    }
    const nextMap: Record<number, DutyWeekData> = { ...weekDataMap.value };
    const shortagesByWeek: Record<number, Record<DutyCellKey, number>> = {};

    for (const w of targetWeeks) {
      const cur = nextMap[w] ?? createEmptyWeekData();
      const result = generateDutyAssignments({
        members: members.value,
        slots,
        weekdays,
        targetWeeks: [w],
        peoplePerSlot: config.value.peoplePerSlot,
        maxShiftsPerPerson: config.value.maxShiftsPerPerson,
        existingAssignments: cur.assignments,
        pinnedAssignments: cur.pinnedAssignments,
        lockedCells: new Set(cur.lockedCells),
        disabledCells: new Set(cur.disabledCells),
        shuffleSeed: shuffleSeed.value + w * 97,
      });
      nextMap[w] = {
        ...cur,
        assignments: result.assignments,
        shortages: result.shortages,
      };
      shortagesByWeek[w] = result.shortages;
    }

    weekDataMap.value = nextMap;
    return shortagesByWeek;
  }

  function buildWeeksSnapshot(): Record<number, DutyWeekData> {
    const startW = Math.min(config.value.rangeStart, config.value.rangeEnd);
    const endW = Math.max(config.value.rangeStart, config.value.rangeEnd);
    const snapshot: Record<number, DutyWeekData> = {};
    for (let w = startW; w <= endW; w++) {
      snapshot[w] = cloneDutyData(getWeekData(w));
    }
    return snapshot;
  }

  function saveCurrentAsHistoryRecord(
    title: string,
    maxSections: number,
    startDate = ''
  ): DutyHistoryRecord {
    const now = Date.now();
    const record: DutyHistoryRecord = {
      id: `dh_${now}_${nextHistorySeq++}`,
      createdAt: now,
      updatedAt: now,
      title,
      maxSections,
      startDate,
      config: cloneDutyData(config.value),
      members: cloneDutyData(members.value),
      weeks: buildWeeksSnapshot(),
    };
    const next = [record, ...readHistoryList(labelScope.value)];
    writeHistoryList(labelScope.value, next);
    historyRevision.value += 1;
    activeHistoryId.value = record.id;
    return record;
  }

  function syncActiveHistoryRecord(maxSections?: number, startDate?: string): void {
    const targetId = activeHistoryId.value;
    if (!targetId) return;
    const list = readHistoryList(labelScope.value);
    const idx = list.findIndex((r) => r.id === targetId);
    if (idx === -1) return;
    const existing = list[idx];
    const updated: DutyHistoryRecord = {
      ...existing,
      updatedAt: Date.now(),
      maxSections:
        typeof maxSections === 'number' && maxSections > 0 ? maxSections : existing.maxSections,
      startDate:
        typeof startDate === 'string' && startDate.trim()
          ? startDate.trim()
          : existing.startDate || '',
      config: cloneDutyData(config.value),
      members: cloneDutyData(members.value),
      weeks: buildWeeksSnapshot(),
    };
    const next = [...list];
    next[idx] = updated;
    writeHistoryList(labelScope.value, next);
    historyRevision.value += 1;
  }

  function loadHistoryRecord(id: string): DutyHistoryRecord | null {
    const record = readHistoryList(labelScope.value).find((r) => r.id === id);
    if (!record) return null;
    restoringRecord = true;
    try {
      members.value = cloneDutyData(record.members);
      config.value = cloneDutyData(record.config);
      weekDataMap.value = cloneDutyData(record.weeks);
      activeWeek.value = Math.min(record.config.rangeStart, record.config.rangeEnd);
      weekUserTouched.value = true;
      loadedRecordMaxSections.value = record.maxSections || 0;
      activeHistoryId.value = record.id;
      openedFromHistory.value = true;
      step.value = 4;
      viewMode.value = 'schedule';
    } finally {
      restoringRecord = false;
    }
    return record;
  }

  function deleteHistoryRecord(id: string): void {
    const next = readHistoryList(labelScope.value).filter((r) => r.id !== id);
    writeHistoryList(labelScope.value, next);
    historyRevision.value += 1;
    if (activeHistoryId.value === id) {
      activeHistoryId.value = null;
    }
  }

  function clearHistory(): void {
    clearAccountDutyHistory(labelScope.value);
    historyRevision.value += 1;
    activeHistoryId.value = null;
  }

  function resetDraft(): void {
    members.value = [];
    weekDataMap.value = {};
    activeWeek.value = 1;
    activeHistoryId.value = null;
    openedFromHistory.value = false;
    loadedRecordMaxSections.value = 0;
    weekUserTouched.value = false;
    step.value = 1;
  }

  function clearLocalData(): void {
    customShareLabel.value = null;
    clearHistory();
  }

  return {
    viewMode,
    step,
    activeHistoryId,
    openedFromHistory,
    loadedRecordMaxSections,
    customShareLabel,
    historyRecords,
    members,
    config,
    activeWeek,
    assignments,
    pinnedAssignments,
    disabledCells,
    shortages,
    getWeekData,
    setActiveWeek,
    syncDefaultWeek,
    setTargetWeekRange,
    importDecodedPayload,
    addManualMemberForCell,
    removeMember,
    renameMember,
    clearMembers,
    toggleCellDisabled,
    toggleCellMember,
    togglePinnedMember,
    clearPinned,
    clearAssignments,
    runAutoSchedule,
    saveCurrentAsHistoryRecord,
    syncActiveHistoryRecord,
    loadHistoryRecord,
    deleteHistoryRecord,
    clearHistory,
    resetDraft,
    clearLocalData,
  };
});
