import { defineStore } from 'pinia';
import { computed, onScopeDispose, ref, watch } from 'vue';
import * as endpoints from '@/api/endpoints';
import type {
  ScheduleResponse,
  TermConfig,
  TermMeta,
  TimeSlot,
  UnscheduledCourse,
  WeekStartDay,
} from '@/api/types';
import {
  buildScheduleResponseFromLocalTerms,
  getPresetTimeSlots,
  LOCAL_SCHOOL_ID,
  sanitizeLocalTermConfig,
} from '@/domain/localTermPresets';
import { schoolHasCapability } from '@/domain/schoolDefaults';
import {
  buildLargeSectionInfo,
  compareCourses,
  compareCoursesByClock,
  computeTermWeekDelta,
  detectCurrentTermAndWeek,
  formatDateOnly,
  getPartnerWeekShiftForWeekday,
  getTermWeekInfo,
  getWeekDates,
  mergeCoupleDisplayCourses,
  mergeCoursesForTerm,
  parseDateOnly,
  PRIMARY_COUPLE_TONES,
  resolveCourseClockRange,
  type CourseClockRange,
  type DisplayCourse,
  type LargeSectionInfo,
} from '@/domain/scheduleEngine';
import { isEncryptedCredential } from '@/utils/credentialCrypto';
import { getAccountDisplayName } from '@/utils/accountDisplay';
import { formatApiError } from '@/utils/errorMessage';
import {
  readAccountSection,
  removeAccountSection,
  writeAccountSection,
  type BootSnapshotCourse,
  type BootSnapshotRow,
  type LocalTermsStoredSection,
  type ScheduleBootSnapshot,
} from '@/platform/localDataStore';
import { isLocalAccount, useAuthStore, type StoredAccount } from './auth';
import { useCoupleSpaceStore } from './coupleSpace';
import { useCustomCoursesStore } from './customCourses';
import { useSettingsStore } from './settings';

export type ScheduleViewType = 'weekView' | 'dayView' | 'semesterView';
export type WeekSelection = number | 'all';

export const SCHEDULE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function clearAccountScheduleCache(accountId: string): void {
  if (!accountId) return;
  removeAccountSection(accountId, 'scheduleCache');
}

function clearAccountScheduleView(accountId: string): void {
  removeAccountSection(accountId, 'scheduleView');
}

const FALLBACK_TIME_SLOTS: TimeSlot[] = getPresetTimeSlots('standard10').timeSlots;

function readSavedView(accountId: string): ScheduleViewType {
  const raw = readAccountSection<unknown>(accountId, 'scheduleView', null);
  if (raw === 'dayView' || raw === 'semesterView' || raw === 'weekView') return raw;
  return 'weekView';
}

interface StoredScheduleCache {
  data?: ScheduleResponse;
  selectedTermId?: string;
  cachedAt?: number;
}

export function isScheduleCacheStale(
  cache: StoredScheduleCache | null,
  todayStr: string,
  nowMs = Date.now()
): boolean {
  if (!cache?.data || !Array.isArray(cache.data.terms) || cache.data.terms.length === 0) {
    return true;
  }
  if (
    !cache.cachedAt ||
    !Number.isFinite(cache.cachedAt) ||
    nowMs - cache.cachedAt > SCHEDULE_CACHE_MAX_AGE_MS
  ) {
    return true;
  }
  const activeId =
    cache.data.currentTermId ||
    cache.data.activeTermId ||
    cache.selectedTermId ||
    cache.data.terms[0].termId;
  const termCfg = cache.data.terms.find((t) => t.termId === activeId) || cache.data.terms[0];
  const startDt = parseDateOnly(termCfg?.startDate);
  const todayDt = parseDateOnly(todayStr);
  if (startDt && todayDt) {
    const weeks = Math.max(1, Number(termCfg?.totalWeeks || 20));
    const startUtc = Date.UTC(startDt.getFullYear(), startDt.getMonth(), startDt.getDate());
    const todayUtc = Date.UTC(todayDt.getFullYear(), todayDt.getMonth(), todayDt.getDate());
    if (todayUtc - startUtc >= weeks * 7 * 86_400_000) {
      return true;
    }
  }
  return false;
}

function readScheduleCache(accountId: string): StoredScheduleCache | null {
  if (!accountId) return null;
  try {
    const parsed = readAccountSection<StoredScheduleCache | null>(accountId, 'scheduleCache', null);
    if (
      parsed?.data &&
      typeof parsed.data === 'object' &&
      Array.isArray(parsed.data.terms) &&
      Array.isArray(parsed.data.courses)
    ) {
      return parsed;
    }
  } catch {
    // Ignore corrupt cache
  }
  return null;
}

function writeScheduleCache(
  accountId: string,
  data: ScheduleResponse | null,
  selectedTermId: string,
  cachedAt = Date.now()
): void {
  if (!accountId) return;
  writeAccountSection(accountId, 'scheduleCache', {
    data,
    selectedTermId,
    cachedAt,
  });
}

function readLocalTerms(accountId: string): LocalTermsStoredSection | null {
  if (!accountId) return null;
  const raw = readAccountSection<LocalTermsStoredSection | null>(accountId, 'localTerms', null);
  if (!raw || !Array.isArray(raw.terms)) return null;
  const terms: TermConfig[] = [];
  const seen = new Set<string>();
  for (const item of raw.terms) {
    const clean = sanitizeLocalTermConfig(item);
    if (!clean || seen.has(clean.termId)) continue;
    seen.add(clean.termId);
    terms.push(clean);
  }
  if (terms.length === 0) return null;
  const currentTermId =
    typeof raw.currentTermId === 'string' && terms.some((t) => t.termId === raw.currentTermId)
      ? raw.currentTermId
      : terms[0]!.termId;
  return {
    currentTermId,
    terms,
  };
}

function writeLocalTerms(accountId: string, state: LocalTermsStoredSection): void {
  if (!accountId) return;
  writeAccountSection(accountId, 'localTerms', state);
}

function timeSlotsDiffer(a: TimeSlot[], b: TimeSlot[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    const s1 = a[i]!;
    const s2 = b[i]!;
    if (s1.section !== s2.section || s1.start !== s2.start || s1.end !== s2.end) {
      return true;
    }
  }
  return false;
}

function resolvePartnerTermConfig(
  primaryTerm: TermConfig | null,
  primaryTermId: string,
  partnerData: ScheduleResponse | null
): TermConfig | null {
  const terms = partnerData?.terms || [];
  if (terms.length === 0) return null;

  if (primaryTermId) {
    const exact = terms.find((t) => t.termId === primaryTermId);
    if (exact) return exact;
  }

  const primaryStart = parseDateOnly(primaryTerm?.startDate);
  if (primaryStart) {
    const MAX_DIFF_MS = 60 * 24 * 60 * 60 * 1000;
    let bestTerm: TermConfig | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const candidate of terms) {
      const candidateStart = parseDateOnly(candidate.startDate);
      if (!candidateStart) continue;
      const diff = Math.abs(candidateStart.getTime() - primaryStart.getTime());
      if (diff <= MAX_DIFF_MS && diff < bestDiff) {
        bestDiff = diff;
        bestTerm = candidate;
      }
    }
    if (bestTerm) return bestTerm;
  }

  if (!primaryTermId && !primaryStart) {
    const activeId = partnerData?.activeTermId || partnerData?.currentTermId || '';
    if (activeId) {
      const fallback = terms.find((t) => t.termId === activeId);
      if (fallback) return fallback;
    }
    return terms[0] || null;
  }
  return null;
}

export const useScheduleStore = defineStore('schedule', () => {
  const authStore = useAuthStore();
  const coupleStore = useCoupleSpaceStore();
  const customStore = useCustomCoursesStore();
  const settingsStore = useSettingsStore();

  const scheduleData = ref<ScheduleResponse | null>(null);
  const partnerScheduleData = ref<ScheduleResponse | null>(null);
  const partnerAccountId = ref<string>('');
  const remoteTerms = ref<TermMeta[]>([]);
  const remoteCurrentTermId = ref<string>('');
  const selectedTermId = ref<string>('');
  const selectedWeek = ref<WeekSelection>(1);
  const todayStr = ref<string>(formatDateOnly(new Date()));
  const selectedDate = ref<string>(todayStr.value);
  const viewType = ref<ScheduleViewType>(readSavedView(authStore.activeAccountId));
  const selectedCourseId = ref<string>('');
  const loading = ref<boolean>(false);
  const partnerLoading = ref<boolean>(false);
  const switchingTermId = ref<string>('');
  const error = ref<string>('');
  const localTermsRevision = ref(0);
  let termsPromise: Promise<TermMeta[]> | null = null;
  let refreshSeq = 0;
  let partnerRefreshSeq = 0;
  let lastCachedAt = 0;
  let lastBootSnapshotKey = '';
  const BOOT_SNAPSHOT_THROTTLE_MS = 250;
  let lastBootSyncAt = 0;
  let bootSyncTimer: number | null = null;
  let bootSyncPending = false;
  let partnerInFlight: { accountId: string; promise: Promise<void> } | null = null;
  let midnightTimer: number | null = null;

  function clearBootSyncTimer(): void {
    if (bootSyncTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(bootSyncTimer);
      bootSyncTimer = null;
    }
    bootSyncPending = false;
  }

  function syncTodayStr(): void {
    const prevToday = todayStr.value;
    const nextToday = formatDateOnly(new Date());
    if (nextToday !== prevToday) {
      todayStr.value = nextToday;
      if (selectedDate.value === prevToday) {
        selectedDate.value = nextToday;
      }
    }
  }

  function scheduleNextMidnightTick(): void {
    if (typeof window === 'undefined') return;
    if (midnightTimer !== null) {
      window.clearTimeout(midnightTimer);
      midnightTimer = null;
    }
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
    const delayMs = Math.max(1000, nextMidnight.getTime() - now.getTime());
    midnightTimer = window.setTimeout(() => {
      syncTodayStr();
      scheduleNextMidnightTick();
    }, delayMs);
  }

  if (typeof window !== 'undefined') {
    scheduleNextMidnightTick();
    const onVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncTodayStr();
      } else if (document.visibilityState === 'hidden' && bootSyncPending) {
        flushBootSnapshotNow();
      }
    };
    const onPageHide = () => {
      if (bootSyncPending) {
        flushBootSnapshotNow();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    window.addEventListener('pagehide', onPageHide);
    onScopeDispose(() => {
      clearBootSyncTimer();
      if (midnightTimer !== null) {
        window.clearTimeout(midnightTimer);
        midnightTimer = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      window.removeEventListener('pagehide', onPageHide);
    });
  }

  const activeSchoolSundayFirst = computed<boolean>(
    () => !authStore.isLocalActive && authStore.currentSchool?.weekStartDay === 7
  );

  function fallbackSundayFirstForAccount(account?: StoredAccount | null): boolean {
    if (!account || isLocalAccount(account) || !account.school) return false;
    return authStore.schools.find((s) => s.id === account.school)?.weekStartDay === 7;
  }

  function resolveTermSundayFirst(
    term: TermConfig | null | undefined,
    fallbackSundayFirst: boolean
  ): boolean {
    if (term?.weekStartDay === 7) return true;
    if (term?.weekStartDay === 1) return false;
    return fallbackSundayFirst;
  }

  function isLocalAccountId(accountId: string): boolean {
    if (!accountId) return false;
    if (accountId.startsWith(`${LOCAL_SCHOOL_ID}:`)) return true;
    return isLocalAccount(authStore.accounts.find((a) => a.id === accountId));
  }

  function readAccountScheduleSnapshot(accountId: string): StoredScheduleCache | null {
    if (!accountId) return null;
    if (isLocalAccountId(accountId)) {
      const localState = readLocalTerms(accountId);
      if (!localState) return null;
      return {
        data: buildScheduleResponseFromLocalTerms(localState),
        selectedTermId: localState.currentTermId,
        cachedAt: 0,
      };
    }
    return readScheduleCache(accountId);
  }

  function persistCache(cachedAt = lastCachedAt || Date.now()): void {
    if (authStore.isLocalActive) return;
    lastCachedAt = cachedAt;
    writeScheduleCache(authStore.activeAccountId, scheduleData.value, selectedTermId.value, cachedAt);
  }

  function hydrateFromCache(): boolean {
    const parsed = readAccountScheduleSnapshot(authStore.activeAccountId);
    if (!parsed?.data) return false;
    applyScheduleResponse(parsed.data, parsed.selectedTermId, {
      persist: false,
      cachedAt: Number.isFinite(parsed.cachedAt) ? Number(parsed.cachedAt) : 0,
    });
    return true;
  }

  function hydratePartnerFromCache(targetId: string): boolean {
    if (!targetId) {
      partnerAccountId.value = '';
      partnerScheduleData.value = null;
      return false;
    }
    const parsed = readAccountScheduleSnapshot(targetId);
    partnerAccountId.value = targetId;
    partnerScheduleData.value = parsed?.data ?? null;
    return Boolean(parsed?.data);
  }

  function isCacheStale(accountId = authStore.activeAccountId): boolean {
    if (!accountId || isLocalAccountId(accountId)) return false;
    return isScheduleCacheStale(readScheduleCache(accountId), todayStr.value);
  }

  async function refreshPartner(opts?: {
    scope?: 'term' | 'all';
    force?: boolean;
  }): Promise<void> {
    const partner = coupleStore.activePartnerAccount;
    if (!partner) {
      partnerAccountId.value = '';
      partnerScheduleData.value = null;
      return;
    }
    if (isLocalAccount(partner)) {
      hydratePartnerFromCache(partner.id);
      return;
    }
    const schoolMeta = authStore.schools.find((s) => s.id === partner.school);
    if (schoolMeta && !schoolHasCapability(schoolMeta, 'schedule')) {
      return;
    }
    if (!isEncryptedCredential(partner.encryptedCredential)) return;
    if (schoolMeta?.requiresCaptcha && !partner.sessionToken) return;

    const targetId = partner.id;
    if (!opts?.force && partnerInFlight && partnerInFlight.accountId === targetId) {
      return partnerInFlight.promise;
    }

    const seq = ++partnerRefreshSeq;
    partnerLoading.value = true;
    let reqPromise: Promise<void> | null = null;
    reqPromise = (async () => {
      try {
        const res = await endpoints.getSchedule({
          scope: opts?.scope ?? 'all',
          refresh: opts?.force,
          token: partner.sessionToken || undefined,
          credential: partner.encryptedCredential,
          onSessionRefreshed: (nextToken, nextExpiresAt) => {
            authStore.updateAccountSession(targetId, nextToken, nextExpiresAt);
          },
        });
        if (seq !== partnerRefreshSeq || coupleStore.activePartnerAccount?.id !== targetId) return;
        partnerAccountId.value = targetId;
        partnerScheduleData.value = res;
        const detected = detectCurrentTermAndWeek(
          res.terms || [],
          res.activeTermId || res.currentTermId,
          todayStr.value,
          fallbackSundayFirstForAccount(partner)
        );
        writeScheduleCache(targetId, res, detected.termId, Date.now());
      } catch {
        // Keep existing partner cache and never fail primary refresh
      } finally {
        if (seq === partnerRefreshSeq) {
          partnerLoading.value = false;
        }
        if (partnerInFlight?.promise === reqPromise) {
          partnerInFlight = null;
        }
      }
    })();

    partnerInFlight = { accountId: targetId, promise: reqPromise };
    return reqPromise;
  }

  function syncPartnerForActiveAccount(opts?: { skipRemote?: boolean }): void {
    const partner = coupleStore.activePartnerAccount;
    if (!partner) {
      partnerRefreshSeq += 1;
      partnerInFlight = null;
      partnerLoading.value = false;
      partnerAccountId.value = '';
      partnerScheduleData.value = null;
      if (selectedCourseId.value.startsWith('couple:')) {
        selectedCourseId.value = '';
      }
      return;
    }
    const hasCache = hydratePartnerFromCache(partner.id);
    if (opts?.skipRemote || isLocalAccount(partner)) return;
    if (partnerInFlight?.accountId === partner.id) return;
    if (!hasCache || settingsStore.autoUpdate || isCacheStale(partner.id)) {
      void refreshPartner({ scope: 'all' });
    }
  }

  function mergeScheduleData(
    existing: ScheduleResponse,
    incoming: ScheduleResponse,
    preferredTermId?: string
  ): ScheduleResponse {
    const incomingTerms = incoming.terms || [];
    const replacedIds = new Set<string>(incomingTerms.map((t) => t.termId).filter(Boolean));
    if (preferredTermId) {
      replacedIds.add(preferredTermId);
    }
    const mergedTerms = [
      ...(existing.terms || []).filter((t) => !replacedIds.has(t.termId)),
      ...incomingTerms,
    ];
    const mergedCourses = [
      ...(existing.courses || []).filter((c) => !replacedIds.has(c.termId)),
      ...(incoming.courses || []),
    ];
    const mergedUnscheduled = [
      ...(existing.unscheduledCourses || []).filter((u) => !replacedIds.has(u.termId)),
      ...(incoming.unscheduledCourses || []),
    ];
    return {
      currentTermId: incoming.currentTermId || existing.currentTermId,
      activeTermId: incoming.activeTermId || existing.activeTermId,
      availableTerms:
        incoming.availableTerms && incoming.availableTerms.length > 0
          ? incoming.availableTerms
          : existing.availableTerms,
      terms: mergedTerms,
      courses: mergedCourses,
      unscheduledCourses: mergedUnscheduled,
    };
  }

  function applyScheduleResponse(
    data: ScheduleResponse,
    preferredTermId?: string,
    opts?: { persist?: boolean; merge?: boolean; cachedAt?: number }
  ): void {
    const nextData =
      opts?.merge && scheduleData.value
        ? mergeScheduleData(scheduleData.value, data, preferredTermId)
        : data;
    if (
      scheduleData.value &&
      (!preferredTermId || preferredTermId === selectedTermId.value)
    ) {
      try {
        if (JSON.stringify(scheduleData.value) === JSON.stringify(nextData)) {
          lastCachedAt = opts?.cachedAt ?? Date.now();
          if (opts?.persist !== false) {
            persistCache(lastCachedAt);
          }
          return;
        }
      } catch {
        // Fall through to full replacement if serialization fails
      }
    }
    scheduleData.value = nextData;
    const prevTermId = selectedTermId.value;
    const prevWeek = selectedWeek.value;
    const preservedTerm =
      !preferredTermId && prevTermId
        ? (nextData.terms || []).find((t) => t.termId === prevTermId)
        : undefined;
    if (preservedTerm) {
      const maxWk = Math.max(1, preservedTerm.totalWeeks || 20);
      selectedTermId.value = prevTermId;
      if (prevWeek !== 'all' && !(typeof prevWeek === 'number' && prevWeek >= 1 && prevWeek <= maxWk)) {
        const detected = detectCurrentTermAndWeek(
          nextData.terms || [],
          prevTermId,
          todayStr.value,
          activeSchoolSundayFirst.value
        );
        selectedWeek.value = detected.week > 0 ? detected.week : 1;
      }
    } else {
      const detected = detectCurrentTermAndWeek(
        nextData.terms || [],
        preferredTermId || nextData.activeTermId || nextData.currentTermId,
        todayStr.value,
        activeSchoolSundayFirst.value
      );
      selectedTermId.value = detected.termId;
      selectedWeek.value = detected.week > 0 ? detected.week : 1;
    }
    lastCachedAt = opts?.cachedAt ?? Date.now();
    if (opts?.persist !== false) {
      persistCache(lastCachedAt);
    }
  }

  async function refresh(opts?: {
    termId?: string;
    scope?: 'term' | 'all';
    force?: boolean;
    merge?: boolean;
    includePartner?: boolean;
  }): Promise<void> {
    if (!authStore.isLoggedIn || !authStore.hasCapability('schedule')) return;
    const reqAccountId = authStore.activeAccountId;
    const seq = ++refreshSeq;
    loading.value = true;
    error.value = '';
    if (opts?.includePartner !== false && coupleStore.isActivePrimary) {
      void refreshPartner({ scope: 'all', force: opts?.force });
    }
    try {
      const res = await endpoints.getSchedule({
        termId: opts?.termId,
        scope: opts?.scope ?? 'all',
        refresh: opts?.force,
      });
      if (seq !== refreshSeq || authStore.activeAccountId !== reqAccountId) return;
      applyScheduleResponse(res, opts?.termId, {
        merge: opts?.merge,
        cachedAt: Date.now(),
      });
    } catch (err) {
      if (seq === refreshSeq && authStore.activeAccountId === reqAccountId) {
        error.value = formatApiError(err);
      }
      throw err;
    } finally {
      if (seq === refreshSeq) {
        loading.value = false;
      }
    }
  }

  async function switchTerm(termId: string): Promise<void> {
    if (!termId) return;
    const reqAccountId = authStore.activeAccountId;
    const prevTermId = selectedTermId.value;
    const prevWeek = selectedWeek.value;
    const hasTermConfig = scheduleData.value?.terms?.some((t) => t.termId === termId);
    if (authStore.isLocalActive && !hasTermConfig) {
      return;
    }
    selectedTermId.value = termId;
    selectedCourseId.value = '';
    if (hasTermConfig) {
      refreshSeq += 1;
      loading.value = false;
      switchingTermId.value = '';
      const detected = detectCurrentTermAndWeek(
        scheduleData.value!.terms,
        termId,
        todayStr.value,
        activeSchoolSundayFirst.value
      );
      selectedWeek.value = detected.week > 0 ? detected.week : 1;
      if (!authStore.isLocalActive) {
        persistCache(lastCachedAt || Date.now());
      }
      return;
    }
    switchingTermId.value = termId;
    try {
      await refresh({ termId, scope: 'term', merge: true, includePartner: false });
    } catch (err) {
      if (authStore.activeAccountId === reqAccountId && selectedTermId.value === termId) {
        selectedTermId.value = prevTermId;
        selectedWeek.value = prevWeek;
      }
      throw err;
    } finally {
      if (switchingTermId.value === termId) {
        switchingTermId.value = '';
      }
    }
  }

  function setView(view: ScheduleViewType): void {
    viewType.value = view;
    writeAccountSection(authStore.activeAccountId, 'scheduleView', view);
  }

  function resetView(): void {
    viewType.value = 'weekView';
    clearAccountScheduleView(authStore.activeAccountId);
  }

  function setWeek(week: WeekSelection): void {
    selectedWeek.value = week;
  }

  function setDate(dateStr: string): void {
    selectedDate.value = dateStr;
  }

  function shiftDay(deltaDays: number): void {
    const [y, m, d] = selectedDate.value.split('-').map(Number);
    const dt = y && m && d ? new Date(y, m - 1, d) : new Date();
    dt.setDate(dt.getDate() + deltaDays);
    selectedDate.value = formatDateOnly(dt);
  }

  const effectiveTermId = computed<string>(
    () =>
      selectedTermId.value ||
      scheduleData.value?.activeTermId ||
      scheduleData.value?.currentTermId ||
      scheduleData.value?.terms?.[0]?.termId ||
      remoteCurrentTermId.value ||
      remoteTerms.value[0]?.termId ||
      ''
  );

  const availableTerms = computed<TermMeta[]>(() => {
    const avail = scheduleData.value?.availableTerms;
    if (avail && avail.length > 0) return avail;
    const termList = scheduleData.value?.terms || [];
    if (termList.length > 0) {
      return termList.map((t) => ({
        termId: t.termId,
        name: t.name || t.termId,
      }));
    }
    return remoteTerms.value;
  });

  async function ensureTermsLoaded(): Promise<TermMeta[]> {
    if (availableTerms.value.length > 0) return availableTerms.value;
    if (!authStore.isLoggedIn || !authStore.hasCapability('terms')) {
      return availableTerms.value;
    }
    const reqAccountId = authStore.activeAccountId;
    if (!termsPromise) {
      const pending = endpoints
        .getTerms()
        .then((res) => {
          if (authStore.activeAccountId === reqAccountId) {
            remoteCurrentTermId.value = res.currentTermId || '';
            remoteTerms.value = Array.isArray(res.terms) ? res.terms : [];
          }
          return availableTerms.value;
        })
        .catch(() => availableTerms.value)
        .finally(() => {
          if (termsPromise === pending) {
            termsPromise = null;
          }
        });
      termsPromise = pending;
    }
    return termsPromise;
  }

  const activeTermConfig = computed<TermConfig | null>(() => {
    const terms = scheduleData.value?.terms || [];
    return terms.find((t) => t.termId === effectiveTermId.value) || terms[0] || null;
  });

  const isActiveTermLoading = computed<boolean>(() => {
    if (!loading.value) return false;
    if (!scheduleData.value) return true;
    const targetId = effectiveTermId.value;
    if (!targetId) return true;
    return !scheduleData.value.terms.some((t) => t.termId === targetId);
  });

  const currentTermAndWeek = computed(() =>
    detectCurrentTermAndWeek(
      scheduleData.value?.terms || [],
      scheduleData.value?.currentTermId,
      todayStr.value,
      activeSchoolSundayFirst.value
    )
  );

  const currentTermId = computed<string>(
    () =>
      scheduleData.value?.currentTermId ||
      remoteCurrentTermId.value ||
      currentTermAndWeek.value.termId ||
      ''
  );

  const totalWeeks = computed<number>(() => Math.max(1, activeTermConfig.value?.totalWeeks || 20));

  const partnerTermConfig = computed<TermConfig | null>(() => {
    if (!coupleStore.isActivePrimary || !partnerScheduleData.value) return null;
    return resolvePartnerTermConfig(
      activeTermConfig.value,
      effectiveTermId.value,
      partnerScheduleData.value
    );
  });

  const isCrossSchoolCouple = computed<boolean>(() => {
    if (
      !coupleStore.isActivePrimary ||
      !coupleStore.primaryAccount ||
      !coupleStore.activePartnerAccount
    ) {
      return false;
    }
    if (coupleStore.primaryAccount.school !== coupleStore.activePartnerAccount.school) {
      return true;
    }
    if (
      isLocalAccount(coupleStore.primaryAccount) &&
      isLocalAccount(coupleStore.activePartnerAccount) &&
      activeTermConfig.value &&
      partnerTermConfig.value
    ) {
      return timeSlotsDiffer(
        activeTermConfig.value.timeSlots || [],
        partnerTermConfig.value.timeSlots || []
      );
    }
    return false;
  });

  const partnerTimeSlots = computed<TimeSlot[]>(() =>
    coupleStore.isActivePrimary ? partnerTermConfig.value?.timeSlots || [] : []
  );

  const timeSlots = computed<TimeSlot[]>(() => {
    const rawSlots = activeTermConfig.value?.timeSlots;
    const baseSlots = rawSlots && rawSlots.length > 0 ? rawSlots : FALLBACK_TIME_SLOTS;
    if (isCrossSchoolCouple.value) return baseSlots;
    const partnerSlots = coupleStore.isActivePrimary ? partnerTermConfig.value?.timeSlots : undefined;
    if (!partnerSlots?.length) return baseSlots;
    const maxBaseSec = baseSlots.reduce((acc, s) => Math.max(acc, s.section), 0);
    const extras = partnerSlots.filter((s) => s.section > maxBaseSec);
    if (!extras.length) return baseSlots;
    return [...baseSlots, ...extras].sort((a, b) => a.section - b.section);
  });

  function getCourseTimeRange(course: DisplayCourse): CourseClockRange | null {
    return resolveCourseClockRange(course, timeSlots.value, partnerTimeSlots.value);
  }

  const largeSectionInfo = computed<LargeSectionInfo>(() =>
    buildLargeSectionInfo(activeTermConfig.value?.mergeableSections, timeSlots.value)
  );

  const primaryMergedCourses = computed<DisplayCourse[]>(() => {
    const termId = effectiveTermId.value;
    if (!termId) return [];
    const customList = customStore.getForTerm(authStore.activeAccountId, termId);
    const coupleActive = coupleStore.isActivePrimary;
    const base = mergeCoursesForTerm(scheduleData.value?.courses || [], customList, termId, {
      tonePalette: coupleActive ? PRIMARY_COUPLE_TONES : undefined,
    });
    if (!coupleActive) return base;
    const primaryName = coupleStore.primaryAccount
      ? getAccountDisplayName(coupleStore.primaryAccount)
      : '';
    return base.map((course) => ({
      ...course,
      ownerRole: 'primary',
      ownerAccountId: authStore.activeAccountId,
      ownerName: primaryName,
    }));
  });

  const isSundayFirst = computed<boolean>(() =>
    resolveTermSundayFirst(activeTermConfig.value, activeSchoolSundayFirst.value)
  );
  const weekStartDay = computed<WeekStartDay>(() => (isSundayFirst.value ? 7 : 1));
  const partnerIsSundayFirst = computed<boolean>(() =>
    resolveTermSundayFirst(
      partnerTermConfig.value,
      fallbackSundayFirstForAccount(coupleStore.activePartnerAccount)
    )
  );

  const partnerWeekDelta = computed<number>(() =>
    computeTermWeekDelta(
      activeTermConfig.value,
      partnerTermConfig.value,
      isSundayFirst.value,
      partnerIsSundayFirst.value
    )
  );

  const partnerMergedCourses = computed<DisplayCourse[]>(() => {
    const partner = coupleStore.activePartnerAccount;
    const termCfg = partnerTermConfig.value;
    const data = partnerScheduleData.value;
    if (!coupleStore.isActivePrimary || !partner || !termCfg || !data) return [];
    if (partnerAccountId.value && partnerAccountId.value !== partner.id) return [];

    const ownerName = getAccountDisplayName(partner);

    const customList = customStore.getForTerm(partner.id, termCfg.termId);
    const list = mergeCoursesForTerm(data.courses || [], customList, termCfg.termId, {
      tonePalette: ['couple'],
    });
    return list.map((course) => ({
      ...course,
      rawId: course.id,
      id: `couple:${partner.id}:${course.id}`,
      tone: 'couple',
      ownerRole: 'secondary',
      ownerAccountId: partner.id,
      ownerName,
    }));
  });

  const coupleDisplayPair = computed<{ primary: DisplayCourse[]; partner: DisplayCourse[] }>(() => {
    if (
      !coupleStore.isActivePrimary ||
      partnerMergedCourses.value.length === 0 ||
      isCrossSchoolCouple.value
    ) {
      return { primary: primaryMergedCourses.value, partner: partnerMergedCourses.value };
    }
    return mergeCoupleDisplayCourses(
      primaryMergedCourses.value,
      partnerMergedCourses.value,
      partnerWeekDelta.value,
      isSundayFirst.value,
      partnerIsSundayFirst.value
    );
  });

  const mergedCourses = computed<DisplayCourse[]>(() => {
    const { primary, partner } = coupleDisplayPair.value;
    if (!coupleStore.isActivePrimary || partner.length === 0) {
      return primary;
    }
    return [...primary, ...partner].sort(
      (a, b) =>
        compareCourses(a, b) ||
        (a.ownerRole === 'secondary' ? 1 : 0) - (b.ownerRole === 'secondary' ? 1 : 0)
    );
  });

  const weekCourses = computed<DisplayCourse[]>(() => {
    if (selectedWeek.value === 'all') return mergedCourses.value;
    const w = selectedWeek.value;
    const { primary, partner } = coupleDisplayPair.value;
    const primaryList = primary.filter((c) => c.weeks.includes(w));
    if (!coupleStore.isActivePrimary || partner.length === 0) {
      return primaryList;
    }
    const partnerList = partner.filter((c) => {
      const shift = getPartnerWeekShiftForWeekday(
        c.weekday,
        partnerWeekDelta.value,
        isSundayFirst.value,
        partnerIsSundayFirst.value
      );
      const partnerWeek = w + shift;
      return partnerWeek >= 1 && c.weeks.includes(partnerWeek);
    });
    return [...primaryList, ...partnerList];
  });

  const weekDates = computed(() => {
    const w = typeof selectedWeek.value === 'number' ? selectedWeek.value : currentTermAndWeek.value.week;
    return getWeekDates(activeTermConfig.value, w, isSundayFirst.value);
  });

  const dayWeekInfo = computed(() =>
    getTermWeekInfo(activeTermConfig.value, selectedDate.value, isSundayFirst.value)
  );

  const dayCourses = computed<DisplayCourse[]>(() => {
    const info = dayWeekInfo.value;
    const { primary, partner } = coupleDisplayPair.value;
    const primaryList =
      !info || info.outOfRange
        ? []
        : primary.filter((c) => c.weekday === info.dayOfWeek && c.weeks.includes(info.week));
    if (!coupleStore.isActivePrimary || partner.length === 0) {
      return primaryList;
    }
    const partnerInfo = partnerTermConfig.value?.startDate
      ? getTermWeekInfo(
          partnerTermConfig.value,
          selectedDate.value,
          partnerIsSundayFirst.value
        )
      : info;
    const partnerList =
      !partnerInfo || partnerInfo.outOfRange
        ? []
        : partner.filter(
            (c) => c.weekday === partnerInfo.dayOfWeek && c.weeks.includes(partnerInfo.week)
          );
    return [...primaryList, ...partnerList].sort((a, b) =>
      isCrossSchoolCouple.value
        ? compareCoursesByClock(a, b, timeSlots.value, partnerTimeSlots.value)
        : compareCourses(a, b) ||
          (a.ownerRole === 'secondary' ? 1 : 0) - (b.ownerRole === 'secondary' ? 1 : 0)
    );
  });

  function hasCourseOnDate(dateStr: string): boolean {
    const { primary, partner } = coupleDisplayPair.value;
    const primaryInfo = getTermWeekInfo(activeTermConfig.value, dateStr, isSundayFirst.value);
    if (
      primaryInfo &&
      !primaryInfo.outOfRange &&
      primary.some(
        (c) => c.weekday === primaryInfo.dayOfWeek && c.weeks.includes(primaryInfo.week)
      )
    ) {
      return true;
    }
    if (!coupleStore.isActivePrimary || partner.length === 0) {
      return false;
    }
    const partnerInfo = partnerTermConfig.value?.startDate
      ? getTermWeekInfo(
          partnerTermConfig.value,
          dateStr,
          partnerIsSundayFirst.value
        )
      : primaryInfo;
    return Boolean(
      partnerInfo &&
        !partnerInfo.outOfRange &&
        partner.some(
          (c) => c.weekday === partnerInfo.dayOfWeek && c.weeks.includes(partnerInfo.week)
        )
    );
  }

  const unscheduledCourses = computed<UnscheduledCourse[]>(() => {
    const termId = effectiveTermId.value;
    const list = scheduleData.value?.unscheduledCourses || [];
    if (!termId) return list;
    return list.filter((item) => !item.termId || item.termId === termId);
  });

  const selectedCourse = computed<DisplayCourse | null>(() => {
    if (!selectedCourseId.value) return null;
    return mergedCourses.value.find((c) => c.id === selectedCourseId.value) || null;
  });

  const localTerms = computed<TermConfig[]>(() =>
    authStore.isLocalActive ? scheduleData.value?.terms || [] : []
  );

  function getLocalTermsState(accountId = authStore.activeAccountId): LocalTermsStoredSection {
    void localTermsRevision.value;
    if (!accountId || !isLocalAccountId(accountId)) {
      return { currentTermId: '', terms: [] };
    }
    return readLocalTerms(accountId) || { currentTermId: '', terms: [] };
  }

  function saveLocalTerms(
    terms: TermConfig[],
    preferredCurrentTermId?: string,
    targetAccountId = authStore.activeAccountId
  ): boolean {
    if (!targetAccountId || !isLocalAccountId(targetAccountId)) return false;
    const cleaned: TermConfig[] = [];
    const seenIds = new Set<string>();
    for (const raw of terms) {
      const clean = sanitizeLocalTermConfig(raw);
      if (!clean || seenIds.has(clean.termId)) continue;
      seenIds.add(clean.termId);
      cleaned.push(clean);
    }
    if (cleaned.length === 0) return false;

    const currentId =
      preferredCurrentTermId && cleaned.some((t) => t.termId === preferredCurrentTermId)
        ? preferredCurrentTermId
        : cleaned[0]!.termId;
    const nextState: LocalTermsStoredSection = {
      currentTermId: currentId,
      terms: cleaned,
    };
    writeLocalTerms(targetAccountId, nextState);
    localTermsRevision.value += 1;

    if (targetAccountId === authStore.activeAccountId) {
      const projected = buildScheduleResponseFromLocalTerms(nextState);
      const preferredViewTerm =
        selectedTermId.value && cleaned.some((t) => t.termId === selectedTermId.value)
          ? selectedTermId.value
          : currentId;
      applyScheduleResponse(projected, preferredViewTerm, {
        persist: false,
        cachedAt: 0,
      });
    } else if (coupleStore.activePartnerAccount?.id === targetAccountId) {
      hydratePartnerFromCache(targetAccountId);
    }
    return true;
  }

  function upsertLocalTerm(
    term: TermConfig,
    opts?: { setAsCurrent?: boolean; accountId?: string }
  ): boolean {
    const targetAccountId = opts?.accountId || authStore.activeAccountId;
    if (!targetAccountId || !isLocalAccountId(targetAccountId)) return false;
    const clean = sanitizeLocalTermConfig(term);
    if (!clean) return false;
    const existingState = readLocalTerms(targetAccountId);
    const prevTerms = existingState?.terms || [];
    const idx = prevTerms.findIndex((t) => t.termId === clean.termId);
    const nextTerms = [...prevTerms];
    if (idx >= 0) {
      nextTerms[idx] = clean;
    } else {
      nextTerms.push(clean);
    }
    const nextCurrentId = opts?.setAsCurrent
      ? clean.termId
      : existingState?.currentTermId || clean.termId;
    const ok = saveLocalTerms(nextTerms, nextCurrentId, targetAccountId);
    if (ok && targetAccountId === authStore.activeAccountId && (opts?.setAsCurrent || idx < 0)) {
      selectedTermId.value = clean.termId;
      const detected = detectCurrentTermAndWeek(nextTerms, clean.termId, todayStr.value);
      selectedWeek.value = detected.week > 0 ? detected.week : 1;
    }
    return ok;
  }

  function deleteLocalTerm(termId: string, accountId = authStore.activeAccountId): boolean {
    const trimmedId = termId.trim();
    if (!accountId || !trimmedId || !isLocalAccountId(accountId)) return false;
    const existingState = readLocalTerms(accountId);
    if (!existingState || existingState.terms.length <= 1) return false;
    const remaining = existingState.terms.filter((t) => t.termId !== trimmedId);
    if (remaining.length === existingState.terms.length || remaining.length === 0) return false;
    const nextCurrentId =
      existingState.currentTermId === trimmedId
        ? remaining[0]!.termId
        : existingState.currentTermId;
    if (accountId === authStore.activeAccountId && selectedTermId.value === trimmedId) {
      selectedTermId.value = nextCurrentId;
    }
    const ok = saveLocalTerms(remaining, nextCurrentId, accountId);
    if (ok) {
      customStore.clearTerm(accountId, trimmedId);
    }
    return ok;
  }

  function setCurrentLocalTerm(termId: string, accountId = authStore.activeAccountId): boolean {
    if (!accountId || !isLocalAccountId(accountId)) return false;
    const existingState = readLocalTerms(accountId);
    if (!existingState || !existingState.terms.some((t) => t.termId === termId)) return false;
    const ok = saveLocalTerms(existingState.terms, termId, accountId);
    if (ok && accountId === authStore.activeAccountId) {
      selectedTermId.value = termId;
      const detected = detectCurrentTermAndWeek(existingState.terms, termId, todayStr.value);
      selectedWeek.value = detected.week > 0 ? detected.week : 1;
    }
    return ok;
  }

  function buildBootSnapshot(): ScheduleBootSnapshot | null {
    const accountId = authStore.activeAccountId;
    if (!accountId) return null;
    if (!scheduleData.value && mergedCourses.value.length === 0) return null;

    const termId = effectiveTermId.value;
    const termCfg = activeTermConfig.value;
    const termMeta = availableTerms.value.find((t) => t.termId === termId);
    const termName = termMeta?.name || termCfg?.name || termId;

    const useLargeSection =
      settingsStore.largeSection && largeSectionInfo.value.groups.length > 0;
    const rows: BootSnapshotRow[] = useLargeSection
      ? largeSectionInfo.value.groups.map((g, idx) => ({
          lb: g.name || String(idx + 1),
          ...(g.startTime ? { st: g.startTime } : {}),
          ...(g.endTime ? { et: g.endTime } : {}),
          secs: [...g.sections],
        }))
      : timeSlots.value.map((slot) => ({
          lb: String(slot.section),
          ...(slot.start ? { st: slot.start } : {}),
          ...(slot.end ? { et: slot.end } : {}),
          secs: [slot.section],
        }));

    const courses: BootSnapshotCourse[] = mergedCourses.value.map((c) => {
      let weeks = [...c.weeks];
      if (c.ownerRole === 'secondary') {
        const shift = getPartnerWeekShiftForWeekday(
          c.weekday,
          partnerWeekDelta.value,
          isSundayFirst.value,
          partnerIsSundayFirst.value
        );
        if (shift !== 0) {
          weeks = weeks.map((wk) => wk - shift).filter((wk) => wk > 0);
        }
      }
      const entry: BootSnapshotCourse = {
        n: c.name,
        d: c.weekday,
        s: [...c.sections],
        w: weeks,
        c: c.tone,
      };
      if (c.location) entry.l = c.location;
      if (c.teacher) entry.t = c.teacher;
      if (c.isSharedWithPartner) entry.p = 2;
      else if (c.ownerRole === 'secondary') entry.p = 1;
      return entry;
    });

    return {
      v: 1,
      termId,
      termName,
      startDate: termCfg?.startDate || '',
      ...(isSundayFirst.value ? { weekStartDay: 7 as const } : {}),
      totalWeeks: totalWeeks.value,
      view: viewType.value,
      selectedWeek: selectedWeek.value,
      showWeekend: settingsStore.showWeekend,
      showGridLines: settingsStore.showGridLines,
      showSectionTime: settingsStore.showSectionTime,
      showTeacher: settingsStore.showTeacher,
      largeSection: settingsStore.largeSection,
      rows,
      courses,
    };
  }

  function syncBootSnapshot(): boolean {
    const accountId = authStore.activeAccountId;
    if (!accountId) return false;
    const snapshot = buildBootSnapshot();
    if (!snapshot) return false;
    try {
      const nextJson = JSON.stringify(snapshot);
      const cacheKey = `${accountId}:${nextJson}`;
      if (cacheKey === lastBootSnapshotKey) return true;
      lastBootSnapshotKey = cacheKey;
      writeAccountSection(accountId, 'bootSnapshot', snapshot);
    } catch {
      // Ignore storage errors when persisting boot snapshot
    }
    return true;
  }

  function flushBootSnapshotNow(): void {
    clearBootSyncTimer();
    if (syncBootSnapshot()) {
      lastBootSyncAt = Date.now();
    }
  }

  function scheduleSyncBootSnapshot(): void {
    if (typeof window === 'undefined') {
      syncBootSnapshot();
      return;
    }
    const now = Date.now();
    const elapsed = lastBootSyncAt > 0 ? now - lastBootSyncAt : BOOT_SNAPSHOT_THROTTLE_MS;
    if (elapsed >= BOOT_SNAPSHOT_THROTTLE_MS) {
      flushBootSnapshotNow();
      return;
    }
    bootSyncPending = true;
    if (bootSyncTimer === null) {
      const remaining = Math.max(16, BOOT_SNAPSHOT_THROTTLE_MS - elapsed);
      bootSyncTimer = window.setTimeout(() => {
        bootSyncTimer = null;
        if (bootSyncPending) {
          flushBootSnapshotNow();
        }
      }, remaining);
    }
  }

  function clearLocalSchedule(): void {
    if (authStore.isLocalActive) return;
    clearBootSyncTimer();
    lastBootSyncAt = 0;
    clearAccountScheduleCache(authStore.activeAccountId);
    lastBootSnapshotKey = '';
    removeAccountSection(authStore.activeAccountId, 'bootSnapshot');
    scheduleData.value = null;
    selectedTermId.value = '';
    switchingTermId.value = '';
    selectedWeek.value = 1;
    selectedDate.value = todayStr.value;
    selectedCourseId.value = '';
    lastCachedAt = 0;
    error.value = '';
  }

  function reset(): void {
    refreshSeq += 1;
    partnerRefreshSeq += 1;
    clearBootSyncTimer();
    lastBootSyncAt = 0;
    partnerInFlight = null;
    loading.value = false;
    partnerLoading.value = false;
    switchingTermId.value = '';
    lastBootSnapshotKey = '';
    termsPromise = null;
    scheduleData.value = null;
    partnerScheduleData.value = null;
    partnerAccountId.value = '';
    remoteTerms.value = [];
    remoteCurrentTermId.value = '';
    selectedTermId.value = '';
    selectedWeek.value = 1;
    selectedDate.value = todayStr.value;
    selectedCourseId.value = '';
    lastCachedAt = 0;
    error.value = '';
  }

  function loadForAccount(opts?: { skipPartnerRemote?: boolean }): boolean {
    reset();
    localTermsRevision.value += 1;
    viewType.value = readSavedView(authStore.activeAccountId);
    const hasCache = hydrateFromCache();
    syncPartnerForActiveAccount({ skipRemote: opts?.skipPartnerRemote });
    return hasCache;
  }

  watch(
    () => coupleStore.activePartnerAccount?.id ?? '',
    (nextId, prevId) => {
      if (nextId !== prevId) {
        syncPartnerForActiveAccount();
      }
    }
  );

  watch(
    () => [
      authStore.activeAccountId,
      effectiveTermId.value,
      selectedWeek.value,
      viewType.value,
      activeTermConfig.value,
      isSundayFirst.value,
      partnerIsSundayFirst.value,
      partnerWeekDelta.value,
      mergedCourses.value,
      settingsStore.showWeekend,
      settingsStore.showGridLines,
      settingsStore.showSectionTime,
      settingsStore.showTeacher,
      settingsStore.largeSection,
    ],
    () => {
      scheduleSyncBootSnapshot();
    },
    { flush: 'post', immediate: true }
  );

  return {
    scheduleData,
    partnerScheduleData,
    todayStr,
    selectedTermId,
    selectedWeek,
    selectedDate,
    viewType,
    selectedCourseId,
    loading,
    partnerLoading,
    switchingTermId,
    isActiveTermLoading,
    error,
    effectiveTermId,
    availableTerms,
    activeTermConfig,
    weekStartDay,
    isSundayFirst,
    partnerIsSundayFirst,
    partnerTermConfig,
    isCrossSchoolCouple,
    partnerTimeSlots,
    getCourseTimeRange,
    currentTermAndWeek,
    currentTermId,
    totalWeeks,
    timeSlots,
    largeSectionInfo,
    mergedCourses,
    weekCourses,
    weekDates,
    dayWeekInfo,
    dayCourses,
    unscheduledCourses,
    selectedCourse,
    localTerms,
    hasCourseOnDate,
    getLocalTermsState,
    saveLocalTerms,
    upsertLocalTerm,
    deleteLocalTerm,
    setCurrentLocalTerm,
    hydrateFromCache,
    isCacheStale,
    loadForAccount,
    syncPartnerForActiveAccount,
    clearLocalSchedule,
    ensureTermsLoaded,
    refresh,
    refreshPartner,
    switchTerm,
    setView,
    resetView,
    setWeek,
    setDate,
    shiftDay,
    reset,
  };
});
